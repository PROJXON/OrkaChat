import type { Deps } from "../auth/config";
import { blockedIn } from "./access";
import { type DriveSettings, openDrive } from "./drive";
import { conversationOf, isTooFast } from "./objects";
import { fail, readBytes } from "./request";

const SEAL_BYTES = 28;
const MAX_SEALED_BYTES = 10 * 1024 * 1024 + SEAL_BYTES;
const UNSENT_MS = 24 * 60 * 60 * 1000;
const SWEEP = 50;
const MAX_NAME_CHARS = 255;

const DOCUMENT = "application/vnd.google-apps.document";
const TYPES = new Map<string, { mime: string; google?: string }>([
  ["pdf", { mime: "application/pdf" }],
  ["csv", { mime: "text/csv" }],
  ["png", { mime: "image/png" }],
  ["jpg", { mime: "image/jpeg" }],
  ["jpeg", { mime: "image/jpeg" }],
  ["xlsx", { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", google: "application/vnd.google-apps.spreadsheet" }],
  ["doc", { mime: "application/msword", google: DOCUMENT }],
  ["docx", { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", google: DOCUMENT }],
]);

const typeOf = (name: string) => (name.includes(".") ? TYPES.get(name.slice(name.lastIndexOf(".") + 1).toLowerCase()) : undefined);

export const isFileName = (v: unknown): v is string => typeof v === "string" && v.length <= MAX_NAME_CHARS && !!typeOf(v);

export async function chatFolder(db: D1Database, settings: DriveSettings, conversationId: string, encrypted: boolean): Promise<string> {
  const flag = encrypted ? 1 : 0;
  const saved = await db.prepare("SELECT drive_id FROM chat_folders WHERE conversation_id = ? AND encrypted = ?").bind(conversationId, flag).first<{ drive_id: string }>();
  if (saved) return saved.drive_id;
  const id = await openDrive(settings).createFolder(encrypted ? `${conversationId} encrypted` : `OrkaChat files ${conversationId}`);
  await db.prepare("INSERT INTO chat_folders (conversation_id, encrypted, drive_id) VALUES (?, ?, ?)").bind(conversationId, flag, id).run();
  return id;
}

interface Standing {
  encrypted: number;
  archived_at: number | null;
  posting: string;
  moderator: number;
  muted_until: number | null;
  blocked: number;
}

async function upload(req: Request, deps: Deps, userId: string, isAdmin: boolean, conversationId: string, fileId: string): Promise<Response> {
  const name = new URL(req.url).searchParams.get("name");
  const encrypted = name === null;
  if (!encrypted && !isFileName(name)) return fail("invalid");
  const chat = await deps.db
    .prepare(
      `SELECT c.encrypted, c.archived_at, c.posting, m.moderator, l.muted_until, ${blockedIn("c", "?2")} AS blocked
       FROM conversations c JOIN members m ON m.conversation_id = c.id
       LEFT JOIN channel_limits l ON l.conversation_id = c.id AND l.user_id = m.user_id WHERE c.id = ?1 AND m.user_id = ?2`,
    )
    .bind(conversationId, userId)
    .first<Standing>();
  if (!chat) return fail("not_found");
  if (chat.blocked) return fail("refused");
  if (chat.archived_at !== null) return fail("archived");
  if ((chat.muted_until ?? 0) > Date.now()) return fail("muted");
  if (chat.posting === "moderators" && !isAdmin && !chat.moderator) return fail("read_only");
  if (!!chat.encrypted !== encrypted) return fail("encryption_changed");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  const body = await readBytes(req, encrypted ? MAX_SEALED_BYTES : MAX_SEALED_BYTES - SEAL_BYTES);
  if (body instanceof Response) return body;
  if (encrypted && body.size < SEAL_BYTES) return fail("invalid");
  if (await deps.db.prepare("SELECT 1 FROM files WHERE id = ?").bind(fileId).first()) return fail("id_taken");
  try {
    const drive = openDrive(deps.cfg);
    const folder = await conversationOf(deps.objects, conversationId).folder(conversationId, encrypted);
    const driveId = await drive.upload(folder, name ?? fileId, await body.arrayBuffer(), name === null ? undefined : typeOf(name)?.mime);
    try {
      await deps.db
        .prepare("INSERT INTO files (id, conversation_id, user_id, drive_id, expires_at, name) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(fileId, conversationId, userId, driveId, Date.now() + UNSENT_MS, name)
        .run();
    } catch (err) {
      await drive.remove(driveId);
      throw err;
    }
    return Response.json({ id: fileId });
  } catch (err) {
    console.error("could not store a file:", err);
    return fail("unavailable");
  }
}

async function download(deps: Deps, userId: string, conversationId: string, fileId: string, isPreview: boolean): Promise<Response> {
  const file = await deps.db
    .prepare(
      `SELECT f.drive_id, f.name FROM files f
       JOIN messages x ON x.id = f.message_id
       JOIN members m ON m.conversation_id = f.conversation_id
       WHERE f.id = ? AND f.conversation_id = ? AND m.user_id = ? AND x.seq > m.from_seq AND x.deleted_at IS NULL`,
    )
    .bind(fileId, conversationId, userId)
    .first<{ drive_id: string; name: string | null }>();
  if (!file) return fail("not_found");
  const google = isPreview && file.name !== null ? typeOf(file.name)?.google : undefined;
  try {
    const drive = openDrive(deps.cfg);
    const body = google ? await drive.toPdf(file.drive_id, google) : (await drive.download(file.drive_id)).body;
    return new Response(body, { headers: { "content-type": "application/octet-stream", "content-disposition": "attachment" } });
  } catch (err) {
    console.error("could not fetch a file:", err);
    return fail("unavailable");
  }
}

export async function filesApi(req: Request, deps: Deps, userId: string, isAdmin: boolean, conversationId: string, fileId: string): Promise<Response> {
  if (req.method === "PUT") return upload(req, deps, userId, isAdmin, conversationId, fileId);
  return req.method === "GET" ? download(deps, userId, conversationId, fileId, new URL(req.url).searchParams.has("preview")) : fail("not_found");
}

export async function readyFiles(db: D1Database, conversationId: string, userId: string, ids: string[], encrypted: boolean): Promise<Map<string, string> | null> {
  if (!ids.length) return new Map();
  const { results } = await db
    .prepare("SELECT id, drive_id FROM files WHERE id IN (SELECT value FROM json_each(?)) AND conversation_id = ? AND user_id = ? AND expires_at > ? AND (name IS NULL) = ?")
    .bind(JSON.stringify(ids), conversationId, userId, Date.now(), encrypted ? 1 : 0)
    .all<{ id: string; drive_id: string }>();
  return results.length === ids.length ? new Map(results.map((f) => [f.id, f.drive_id])) : null;
}

export const attachFiles = (db: D1Database, messageId: string, ids: string[]): D1PreparedStatement =>
  db.prepare("UPDATE files SET message_id = ?, expires_at = NULL WHERE id IN (SELECT value FROM json_each(?))").bind(messageId, JSON.stringify(ids));

export const releaseFiles = (db: D1Database, messageId: string): D1PreparedStatement =>
  db.prepare("UPDATE files SET message_id = NULL, expires_at = 0 WHERE message_id = ?").bind(messageId);

export async function sweepFiles(db: D1Database, settings: DriveSettings): Promise<void> {
  try {
    const { results } = await db
      .prepare("SELECT id, drive_id FROM files WHERE expires_at <= ? ORDER BY random() LIMIT ?")
      .bind(Date.now(), SWEEP)
      .all<{ id: string; drive_id: string }>();
    if (!results.length) return;
    const drive = openDrive(settings);
    for (const { id, drive_id } of results) {
      try {
        await drive.remove(drive_id);
        await db.prepare("DELETE FROM files WHERE id = ?").bind(id).run();
      } catch (err) {
        console.error("could not remove a file:", err);
      }
    }
  } catch (err) {
    console.error("could not clean up files:", err);
  }
}
