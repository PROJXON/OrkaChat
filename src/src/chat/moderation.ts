import type { Deps } from "../auth/config";
import { ADMIN_GROUP, OWNER_GROUP } from "../auth/session";
import { ACTIVE_MEMBERS, isMember } from "./access";
import { addMember, fits, logged, MAX_CHANNEL_MEMBERS } from "./channels";
import { conversationOf, tell } from "./objects";
import { fail, isCount, isId } from "./request";
import { updateAccess } from "./sharing";

const MAX_ADDED = 50;

export const MODERATION = ["add", "remove", "unban", "mute", "moderator", "posting"] as const;
type Moderation = (typeof MODERATION)[number];

interface Channel {
  name: string;
  archived_at: number | null;
  moderator: number;
}

interface Target {
  joined: number;
  protected: number;
}

export const ADMIN = (user: string): string => `EXISTS (SELECT 1 FROM traits t WHERE t.user_id = ${user} AND t.kind = 'role' AND t.value IN ('${OWNER_GROUP}', '${ADMIN_GROUP}'))`;

const channelOf = (db: D1Database, id: string, userId: string): Promise<Channel | null> =>
  db
    .prepare("SELECT c.name, c.archived_at, m.moderator FROM conversations c JOIN members m ON m.conversation_id = c.id WHERE c.id = ? AND c.kind = 'channel' AND m.user_id = ?")
    .bind(id, userId)
    .first<Channel>();

export async function channelMembers({ db }: Deps, userId: string, isAdmin: boolean, id: string): Promise<Response> {
  const channel = await channelOf(db, id, userId);
  if (!channel) return fail("not_found");
  const canModerate = isAdmin || !!channel.moderator;
  const { results } = await db
    .prepare(
      `SELECT u.id, u.name, m.moderator, ${ADMIN("u.id")} AS admin, l.muted_until FROM ${ACTIVE_MEMBERS}
       LEFT JOIN channel_limits l ON l.conversation_id = m.conversation_id AND l.user_id = m.user_id
       WHERE m.conversation_id = ? ORDER BY u.name COLLATE NOCASE`,
    )
    .bind(id)
    .all<{ id: string; name: string; moderator: number; admin: number; muted_until: number | null }>();
  const now = Date.now();
  const members = results.map((m) => ({
    id: m.id,
    name: m.name,
    moderator: !!m.moderator,
    admin: !!m.admin,
    muted_until: canModerate && m.muted_until !== null && m.muted_until > now ? m.muted_until : null,
  }));
  if (!canModerate) return Response.json({ members, banned: [], can_add: [] });
  const [banned, open] = (await db.batch([
    db.prepare("SELECT u.id, u.name FROM channel_limits l JOIN users u ON u.id = l.user_id WHERE l.conversation_id = ? AND l.banned = 1 AND u.active = 1 ORDER BY u.name COLLATE NOCASE").bind(id),
    db
      .prepare(`SELECT u.id FROM users u WHERE u.active = 1 AND ${fits("?1", "u.id")} AND NOT ${isMember("?1", "u.id")}`)
      .bind(id),
  ])) as [D1Result<{ id: string; name: string }>, D1Result<{ id: string }>];
  return Response.json({ members, banned: banned.results, can_add: open.results.map((p) => p.id) });
}

async function add({ db, objects }: Deps, actorId: string, id: string, name: string, userIds: string[]): Promise<Response> {
  const [counted, open] = (await db.batch([
    db.prepare("SELECT COUNT(*) AS n FROM members WHERE conversation_id = ?").bind(id),
    db
      .prepare(
        `SELECT u.id FROM users u WHERE u.id IN (SELECT value FROM json_each(?2)) AND u.active = 1 AND ${fits("?1", "u.id")}
           AND NOT ${isMember("?1", "u.id")}`,
      )
      .bind(id, JSON.stringify(userIds)),
  ])) as [D1Result<{ n: number }>, D1Result<{ id: string }>];
  const added = open.results.map((p) => p.id);
  if (!added.length) return fail("not_found");
  if ((counted.results[0]?.n ?? 0) + added.length > MAX_CHANNEL_MEMBERS) return fail("too_many");
  await db.batch([...added.map((userId) => addMember(db, id, userId)), logged(db, actorId, "channel.people_added", id, { name, user_ids: added })]);
  await updateAccess(objects, id);
  await conversationOf(objects, id).announceChange(id);
  return Response.json({});
}

export const limit = (db: D1Database, id: string, userId: string, column: "banned" | "muted_until", value: number | null): D1PreparedStatement =>
  db
    .prepare(`INSERT INTO channel_limits (conversation_id, user_id, ${column}) VALUES (?, ?, ?) ON CONFLICT (conversation_id, user_id) DO UPDATE SET ${column} = excluded.${column}`)
    .bind(id, userId, value);

export async function expel({ db, objects }: Deps, actorId: string, id: string, details: { name: string | null; user_id: string }, ban: boolean): Promise<void> {
  const { user_id: userId } = details;
  await db.batch([
    db.prepare("DELETE FROM members WHERE conversation_id = ? AND user_id = ?").bind(id, userId),
    ...(ban ? [limit(db, id, userId, "banned", 1)] : []),
    logged(db, actorId, ban ? "channel.person_banned" : "channel.person_removed", id, details),
  ]);
  await updateAccess(objects, id);
  await tell(objects, [userId], { type: "group", conversation_id: id });
}

export async function moderate(action: Moderation, input: Record<string, unknown>, deps: Deps, actorId: string, isAdmin: boolean, id: string): Promise<Response> {
  const { db, objects } = deps;
  const channel = await channelOf(db, id, actorId);
  if (!channel) return fail("not_found");
  if (!isAdmin && (!channel.moderator || action === "moderator")) return fail("not_yours");
  if (channel.archived_at !== null) return fail("archived");
  const { name } = channel;

  if (action === "add") {
    const { user_ids } = input;
    if (!Array.isArray(user_ids) || !user_ids.length || user_ids.length > MAX_ADDED || !user_ids.every(isId)) return fail("invalid");
    return add(deps, actorId, id, name, [...new Set(user_ids)]);
  }

  if (action === "posting") {
    const { posting } = input;
    if (posting !== "everyone" && posting !== "moderators") return fail("invalid");
    await db.batch([db.prepare("UPDATE conversations SET posting = ? WHERE id = ?").bind(posting, id), logged(db, actorId, "channel.posting_changed", id, { name, posting })]);
    await conversationOf(objects, id).announceChange(id);
    return Response.json({});
  }

  const { user_id: userId } = input;
  if (!isId(userId) || userId === actorId) return fail("invalid");
  const target = await db
    .prepare(
      `SELECT m.user_id IS NOT NULL AS joined, (COALESCE(m.moderator, 0) = 1 OR ${ADMIN("u.id")}) AS protected
       FROM users u LEFT JOIN members m ON m.user_id = u.id AND m.conversation_id = ? WHERE u.id = ?`,
    )
    .bind(id, userId)
    .first<Target>();
  if (!target || (action !== "unban" && !target.joined)) return fail("not_found");
  if (!isAdmin && target.protected) return fail("not_yours");
  const details = { name, user_id: userId };

  if (action === "remove") {
    if (typeof input.ban !== "boolean") return fail("invalid");
    await expel(deps, actorId, id, details, input.ban);
  } else if (action === "unban") {
    await db.batch([limit(db, id, userId, "banned", 0), logged(db, actorId, "channel.person_unbanned", id, details)]);
  } else if (action === "mute") {
    const { until } = input;
    if (until !== null && !isCount(until)) return fail("invalid");
    await db.batch([limit(db, id, userId, "muted_until", until), logged(db, actorId, until === null ? "channel.person_unmuted" : "channel.person_muted", id, { ...details, until })]);
  } else {
    if (typeof input.on !== "boolean") return fail("invalid");
    await db.batch([
      db.prepare("UPDATE members SET moderator = ? WHERE conversation_id = ? AND user_id = ?").bind(input.on ? 1 : 0, id, userId),
      logged(db, actorId, input.on ? "channel.moderator_added" : "channel.moderator_removed", id, details),
    ]);
  }
  await conversationOf(objects, id).announceChange(id);
  return Response.json({});
}
