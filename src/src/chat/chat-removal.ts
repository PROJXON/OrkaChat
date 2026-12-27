import type { Deps } from "../auth/config";
import { isMember } from "./access";
import { logged } from "./channels";
import { type DriveSettings, openDrive } from "./drive";
import { conversationOf, type EraseError, isTooFast, tell } from "./objects";
import { fail, readJson } from "./request";

const MAX_NICKNAME_CHARS = 80;
const SWEEP = 10;

const OWNED = ["files", "chat_folders", "folder_access", "messages", "commits", "conversation_devices", "epoch_links", "history_keys", "switch_asks", "switches", "channel_rules", "channel_limits", "former_members", "members"];

export async function eraseChat(db: D1Database, id: string, userId: string, isAdmin: boolean): Promise<EraseError | null> {
  const found = await db
    .prepare(
      `SELECT c.kind, c.name, c.owner_id, ${isMember("c.id", "?2")} AS joined
       FROM conversations c WHERE c.id = ?1 AND c.kind <> 'direct'`,
    )
    .bind(id, userId)
    .first<{ kind: string; name: string; owner_id: string | null; joined: number }>();
  if (!found) return "not_found";
  const isChannel = found.kind === "channel";
  if (isChannel ? !isAdmin : found.owner_id !== userId) return found.joined ? "not_yours" : "not_found";
  await db.batch([
    db
      .prepare("INSERT OR IGNORE INTO drive_trash (drive_id) SELECT drive_id FROM chat_folders WHERE conversation_id = ?1 UNION SELECT icon FROM conversations WHERE id = ?1 AND icon IS NOT NULL")
      .bind(id),
    db.prepare("DELETE FROM message_words WHERE rowid IN (SELECT rowid FROM messages WHERE conversation_id = ?)").bind(id),
    db.prepare("DELETE FROM reactions WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?)").bind(id),
    ...OWNED.map((table) => db.prepare(`DELETE FROM ${table} WHERE conversation_id = ?`).bind(id)),
    db.prepare("UPDATE reports SET conversation_id = NULL WHERE conversation_id = ?").bind(id),
    db.prepare("UPDATE admin_log SET details = json_set(details, '$.channel_id', conversation_id), conversation_id = NULL WHERE conversation_id = ?").bind(id),
    ...(isChannel ? [logged(db, userId, "channel.deleted", null, { channel_id: id, name: found.name })] : []),
    db.prepare("DELETE FROM conversations WHERE id = ?").bind(id),
  ]);
  return null;
}

export async function sweepTrash(db: D1Database, settings: DriveSettings): Promise<void> {
  try {
    const { results } = await db.prepare("SELECT drive_id FROM drive_trash ORDER BY random() LIMIT ?").bind(SWEEP).all<{ drive_id: string }>();
    if (!results.length) return;
    const drive = openDrive(settings);
    for (const { drive_id } of results) {
      try {
        await drive.remove(drive_id);
        await db.prepare("DELETE FROM drive_trash WHERE drive_id = ?").bind(drive_id).run();
      } catch (err) {
        console.error("could not remove a deleted chat's files:", err);
      }
    }
  } catch (err) {
    console.error("could not clean up deleted chats:", err);
  }
}

export async function deleteChat({ db, objects }: Deps, userId: string, isAdmin: boolean, id: string): Promise<Response> {
  if (await isTooFast(objects, userId)) return fail("too_fast");
  const { meta } = await db
    .prepare(
      `UPDATE members SET from_seq = c.last_seq, read_seq = c.last_seq, hidden = 0 FROM conversations c
       WHERE c.id = members.conversation_id AND c.kind = 'direct' AND members.conversation_id = ? AND members.user_id = ?`,
    )
    .bind(id, userId)
    .run();
  if (meta.changes) {
    await conversationOf(objects, id).forget();
    await tell(objects, [userId], { type: "group", conversation_id: id });
    return Response.json({});
  }
  const error = await conversationOf(objects, id).erase(id, userId, isAdmin);
  return error ? fail(error) : Response.json({});
}

export async function saveNickname(req: Request, { db, objects }: Deps, userId: string, id: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const nickname = typeof input.nickname === "string" ? input.nickname.trim() : null;
  if (nickname === null || nickname.length > MAX_NICKNAME_CHARS) return fail("invalid");
  if (await isTooFast(objects, userId)) return fail("too_fast");
  const { meta } = await db
    .prepare("UPDATE members SET nickname = ?3 WHERE conversation_id = ?1 AND user_id = ?2 AND EXISTS (SELECT 1 FROM conversations WHERE id = ?1 AND kind = 'direct')")
    .bind(id, userId, nickname || null)
    .run();
  if (!meta.changes) return fail("not_found");
  await tell(objects, [userId], { type: "alerts" });
  return Response.json({ nickname: nickname || null });
}
