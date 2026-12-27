import type { Deps } from "../auth/config";
import { ACTIVE_MEMBERS, blockedIn, DIRECT_PAIRS, isMember } from "./access";
import { type ChatObjects, inboxOf, isTooFast, tell } from "./objects";
import { fail, readJson } from "./request";

interface Position {
  read_seq: number;
  from_seq: number;
}

const CONTACTS = `
  SELECT u.id, u.status_hidden FROM ${DIRECT_PAIRS}
  JOIN users u ON u.id = o.user_id
  WHERE m.user_id = ? AND u.active = 1 AND NOT ${blockedIn("c", "m.user_id")}`;

const isHidden = async (db: D1Database, userId: string): Promise<boolean> =>
  !!(await db.prepare("SELECT status_hidden FROM users WHERE id = ?").bind(userId).first<number>("status_hidden"));

const contactsOf = async (db: D1Database, userId: string) => (await db.prepare(CONTACTS).bind(userId).all<{ id: string; status_hidden: number }>()).results;

async function tellContacts(db: D1Database, objects: ChatObjects, userId: string, online: boolean): Promise<void> {
  const contacts = await contactsOf(db, userId);
  await tell(
    objects,
    contacts.map((c) => c.id),
    { type: "presence", user_id: userId, online },
  );
}

export async function announceOnline(db: D1Database, objects: ChatObjects, userId: string, online: boolean): Promise<void> {
  if (!(await isHidden(db, userId))) await tellContacts(db, objects, userId, online);
}

async function readStatus({ db, objects }: Deps, userId: string): Promise<Response> {
  const [hidden, contacts] = await Promise.all([isHidden(db, userId), contactsOf(db, userId)]);
  const visible = contacts.filter((c) => !c.status_hidden);
  const states = await Promise.allSettled(visible.map((c) => inboxOf(objects, c.id).isOnline()));
  const online = visible.filter((_, i) => {
    const state = states[i];
    return state?.status === "fulfilled" && state.value;
  });
  return Response.json({ hidden, online: online.map((c) => c.id) });
}

async function saveStatus(req: Request, { db, objects }: Deps, userId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const { hidden } = input;
  if (typeof hidden !== "boolean") return fail("invalid");
  const inbox = inboxOf(objects, userId);
  if (!(await inbox.takeSend())) return fail("too_fast");
  await db.prepare("UPDATE users SET status_hidden = ? WHERE id = ?").bind(hidden ? 1 : 0, userId).run();
  await tellContacts(db, objects, userId, !hidden && (await inbox.isOnline()));
  return Response.json({ hidden });
}

export async function statusApi(req: Request, deps: Deps, userId: string): Promise<Response> {
  if (req.method === "GET") return readStatus(deps, userId);
  return req.method === "POST" ? saveStatus(req, deps, userId) : fail("not_found");
}

export async function typing({ db, objects }: Deps, userId: string, conversationId: string): Promise<Response> {
  if (await isTooFast(objects, userId)) return fail("too_fast");
  const { results } = await db
    .prepare(
      `SELECT m.user_id FROM ${ACTIVE_MEMBERS} JOIN conversations c ON c.id = m.conversation_id
       WHERE m.conversation_id = ?1 AND m.user_id <> ?2 AND c.archived_at IS NULL AND NOT ${blockedIn("c", "?2")}
         AND EXISTS (SELECT 1 FROM members t JOIN users s ON s.id = t.user_id WHERE t.conversation_id = ?1 AND t.user_id = ?2 AND s.status_hidden = 0)`,
    )
    .bind(conversationId, userId)
    .all<{ user_id: string }>();
  await tell(
    objects,
    results.map((r) => r.user_id),
    { type: "typing", conversation_id: conversationId, user_id: userId },
  );
  return Response.json({});
}

export async function reads({ db }: Deps, userId: string, conversationId: string): Promise<Response> {
  const { results } = await db
    .prepare(
      `SELECT m.user_id, m.read_seq, m.from_seq FROM ${ACTIVE_MEMBERS}
       WHERE m.conversation_id = ?1 AND m.user_id <> ?2 AND u.status_hidden = 0
         AND ${isMember("?1", "?2")}
         AND m.read_seq >= (SELECT MIN(seq) FROM messages WHERE conversation_id = ?1 AND sender_id = ?2)`,
    )
    .bind(conversationId, userId)
    .all<Position & { user_id: string }>();
  return Response.json({ reads: results });
}

export async function announceRead({ db, objects }: Deps, userId: string, conversationId: string, was: Position, read_seq: number): Promise<void> {
  if (read_seq <= was.read_seq || (await isHidden(db, userId))) return;
  const { results } = await db
    .prepare(
      `SELECT DISTINCT x.sender_id FROM messages x
       JOIN members m ON m.conversation_id = x.conversation_id AND m.user_id = x.sender_id
       WHERE x.conversation_id = ?1 AND x.sender_id <> ?2 AND x.seq > ?3 AND x.seq <= ?4 AND x.deleted_at IS NULL`,
    )
    .bind(conversationId, userId, Math.max(was.read_seq, was.from_seq), read_seq)
    .all<{ sender_id: string }>();
  await tell(
    objects,
    results.map((r) => r.sender_id),
    { type: "seen", conversation_id: conversationId, user_id: userId, read_seq, from_seq: was.from_seq },
  );
}
