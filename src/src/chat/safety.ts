import type { Deps } from "../auth/config";
import { DIRECT_PAIRS } from "./access";
import { conversationOf, isTooFast, tell } from "./objects";
import { fail, isUuid, readJson } from "./request";
import type { Conversation } from "./conversations";

const MAX_REPORT_BYTES = 1024 * 1024;
const MAX_OPEN_REPORTS = 10;
const MAX_MESSAGES = 20;
const MAX_TEXT_CHARS = 32 * 1024;
const MAX_NOTE_CHARS = 500;
const MAX_FILES = 10;
const MAX_FILE_NAME_CHARS = 255;

interface Copied {
  id: string;
  text: string;
  files: string[];
}

export interface ReportedMessage extends Copied {
  sender_id: string;
  sent_at: number;
  checked: boolean;
}

interface Stored {
  id: string;
  sender_id: string;
  sent_at: number;
  encrypted: number;
  body: string | null;
}

const isNames = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_FILES && v.every((n) => typeof n === "string" && n.length <= MAX_FILE_NAME_CHARS);

const isCopied = (v: unknown): v is Copied => {
  const { id, text, files } = (v ?? {}) as Record<string, unknown>;
  return isUuid(id) && typeof text === "string" && text.length <= MAX_TEXT_CHARS && isNames(files);
};

export async function report(req: Request, { db, objects }: Deps, userId: string, conversationId: string): Promise<Response> {
  const input = await readJson(req, MAX_REPORT_BYTES);
  if (input instanceof Response) return input;
  const { note, messages } = input;
  if (typeof note !== "string" || note.length > MAX_NOTE_CHARS) return fail("invalid");
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES || !messages.every(isCopied)) return fail("invalid");
  if (await isTooFast(objects, userId)) return fail("too_fast");
  const [chats, stored] = (await db.batch([
    db.prepare("SELECT c.kind, c.name FROM conversations c JOIN members m ON m.conversation_id = c.id WHERE c.id = ? AND m.user_id = ?").bind(conversationId, userId),
    db
      .prepare(
        `SELECT x.id, x.sender_id, x.sent_at, x.encrypted, x.body FROM messages x JOIN members m ON m.conversation_id = x.conversation_id AND m.user_id = ?2
         WHERE x.conversation_id = ?1 AND x.seq > m.from_seq AND x.id IN (SELECT value FROM json_each(?3)) ORDER BY x.seq`,
      )
      .bind(conversationId, userId, JSON.stringify(messages.map((m) => m.id))),
  ])) as [D1Result<{ kind: Conversation["kind"]; name: string | null }>, D1Result<Stored>];
  const chat = chats.results[0];
  if (!chat || stored.results.length !== messages.length) return fail("not_found");
  const given = new Map(messages.map((m) => [m.id, m]));
  const copy = stored.results.map(({ id, sender_id, sent_at, encrypted, body }): ReportedMessage => {
    const { text, files } = given.get(id)!;
    return { id, sender_id, sent_at, text, files, checked: !encrypted && body === text };
  });
  const { meta } = await db
    .prepare(
      `INSERT INTO reports (id, at, reporter_id, conversation_id, kind, name, note, messages)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE (SELECT COUNT(*) FROM reports WHERE reporter_id = ?3) < ${MAX_OPEN_REPORTS}`,
    )
    .bind(crypto.randomUUID(), Date.now(), userId, conversationId, chat.kind, chat.name, note.trim(), JSON.stringify(copy))
    .run();
  return meta.changes ? Response.json({}) : fail("too_many");
}

export async function saveBlock(req: Request, { db, objects }: Deps, userId: string, conversationId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const { blocked } = input;
  if (typeof blocked !== "boolean") return fail("invalid");
  if (await isTooFast(objects, userId)) return fail("too_fast");
  const otherId = await db
    .prepare(`SELECT o.user_id FROM ${DIRECT_PAIRS} WHERE c.id = ? AND m.user_id = ?`)
    .bind(conversationId, userId)
    .first<string>("user_id");
  if (!otherId) return fail("not_found");
  await db
    .prepare(blocked ? "INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?, ?)" : "DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?")
    .bind(userId, otherId)
    .run();
  await conversationOf(objects, conversationId).forget();
  if (blocked) {
    await tell(objects, [otherId], { type: "presence", user_id: userId, online: false });
    await tell(objects, [userId], { type: "presence", user_id: otherId, online: false });
  }
  await tell(objects, [userId], { type: "alerts" });
  return Response.json({ blocked });
}

export const isWarned = async (db: D1Database, userId: string): Promise<boolean> =>
  (await db.prepare("SELECT warned_at FROM users WHERE id = ?").bind(userId).first<number>("warned_at")) !== null;

export async function dismissWarning({ db, objects }: Deps, userId: string): Promise<Response> {
  if (await isTooFast(objects, userId)) return fail("too_fast");
  await db.prepare("UPDATE users SET warned_at = NULL WHERE id = ?").bind(userId).run();
  await tell(objects, [userId], { type: "alerts" });
  return Response.json({});
}
