import type { Deps } from "../auth/config";
import { ACTIVE_MEMBERS, allHavePins, isMember } from "./access";
import { conversationOf, type GroupChange, type GroupError } from "./objects";

export const MAX_MEMBERS = 50;

interface NewGroup {
  name: string;
  user_ids: string[];
  full_history: boolean;
}

interface Standing {
  owner_id: string | null;
  members_add: number;
  joined: number;
  has_target: number;
}

export async function createGroup(db: D1Database, userId: string, { name, user_ids, full_history }: NewGroup): Promise<string> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const people = JSON.stringify([userId, ...user_ids]);
  await db.batch([
    db
      .prepare(
        `INSERT INTO conversations (id, kind, encrypted, starts_encrypted, created_at, name, owner_id, full_history)
         SELECT ?1, 'group', s.ready, s.ready, ?2, ?3, ?4, ?5 FROM (SELECT ${allHavePins("?6")} AS ready) s`,
      )
      .bind(id, now, name, userId, full_history ? 1 : 0, people),
    db
      .prepare("INSERT INTO members (conversation_id, user_id, joined_at) SELECT ?1, id, ?2 FROM users WHERE active = 1 AND id IN (SELECT value FROM json_each(?3))")
      .bind(id, now, people),
  ]);
  return id;
}

async function add(db: D1Database, id: string, userIds: string[]): Promise<GroupError | null> {
  const people = JSON.stringify(userIds);
  const total = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM members WHERE conversation_id = ?1)
         + (SELECT COUNT(*) FROM json_each(?2) WHERE value NOT IN (SELECT user_id FROM members WHERE conversation_id = ?1)) AS n`,
    )
    .bind(id, people)
    .first<number>("n");
  if ((total ?? 0) > MAX_MEMBERS) return "too_many";
  await db.batch([
    db
      .prepare(
        `INSERT INTO members (conversation_id, user_id, read_seq, from_seq, joined_at)
         SELECT c.id, u.id, c.last_seq, CASE WHEN c.full_history = 1 THEN 0 ELSE c.last_seq END, ?3
         FROM conversations c JOIN users u ON u.active = 1 AND u.id IN (SELECT value FROM json_each(?2))
         WHERE c.id = ?1
         ON CONFLICT DO NOTHING`,
      )
      .bind(id, people, Date.now()),
    db.prepare("DELETE FROM former_members WHERE conversation_id = ?1 AND user_id IN (SELECT user_id FROM members WHERE conversation_id = ?1)").bind(id),
  ]);
  return null;
}

async function remove(db: D1Database, id: string, userId: string): Promise<void> {
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO former_members (conversation_id, user_id) VALUES (?, ?)").bind(id, userId),
    db.prepare("DELETE FROM members WHERE conversation_id = ? AND user_id = ?").bind(id, userId),
    db
      .prepare(
        `UPDATE conversations SET owner_id = (
           SELECT m.user_id FROM ${ACTIVE_MEMBERS}
           WHERE m.conversation_id = ?1 ORDER BY m.joined_at, m.user_id LIMIT 1)
         WHERE id = ?1 AND owner_id = ?2`,
      )
      .bind(id, userId),
  ]);
}

export async function changeGroup(db: D1Database, id: string, actorId: string | null, change: GroupChange): Promise<GroupError | null> {
  const target = "user_id" in change ? change.user_id : null;
  const found = await db
    .prepare(
      `SELECT c.owner_id, c.members_add,
         ${isMember("c.id", "?2")} AS joined,
         ${isMember("c.id", "?3")} AS has_target
       FROM conversations c WHERE c.id = ?1 AND c.kind = 'group'`,
    )
    .bind(id, actorId, target)
    .first<Standing>();
  if (!found || (actorId !== null && !found.joined) || (target !== null && !found.has_target)) return "not_found";
  const isOwner = actorId === null || actorId === found.owner_id;
  const isAllowed = isOwner || (change.type === "add" && !!found.members_add) || (change.type === "remove" && target === actorId);
  if (!isAllowed) return "not_yours";

  if (change.type === "add") return add(db, id, change.user_ids);
  if (change.type === "remove") {
    await remove(db, id, change.user_id);
    return null;
  }
  if (change.type === "edit") {
    await db.prepare("UPDATE conversations SET name = ?, members_add = ? WHERE id = ?").bind(change.name, change.members_add ? 1 : 0, id).run();
    return null;
  }
  const { meta } = await db.prepare("UPDATE conversations SET owner_id = ?2 WHERE id = ?1 AND EXISTS (SELECT 1 FROM users WHERE id = ?2 AND active = 1)").bind(id, change.user_id).run();
  return meta.changes ? null : "not_found";
}

export async function membersOf(db: D1Database, id: string): Promise<string[]> {
  const { results } = await db.prepare(`SELECT m.user_id FROM ${ACTIVE_MEMBERS} WHERE m.conversation_id = ?`).bind(id).all<{ user_id: string }>();
  return results.map((m) => m.user_id);
}

const MAX_DROPPED = 10;

export async function dropInactive({ db, objects }: Deps): Promise<void> {
  const { results } = await db
    .prepare(
      `SELECT m.conversation_id, m.user_id FROM users u JOIN members m ON m.user_id = u.id
       JOIN conversations c ON c.id = m.conversation_id AND c.kind = 'group' WHERE u.active = 0
       ORDER BY random() LIMIT ?`,
    )
    .bind(MAX_DROPPED)
    .all<{ conversation_id: string; user_id: string }>();
  for (const { conversation_id, user_id } of results) {
    try {
      await conversationOf(objects, conversation_id).changeGroup(conversation_id, null, { type: "remove", user_id });
    } catch (err) {
      console.error("could not remove a turned-off account from a group:", err);
    }
  }
}
