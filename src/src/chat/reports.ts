import type { Deps } from "../auth/config";
import { canAdmin, type Role } from "../auth/session";
import { isMember } from "./access";
import { logged } from "./channels";
import { ADMIN, expel, limit } from "./moderation";
import { conversationOf, inboxOf, isTooFast, tell } from "./objects";
import { countOf, fail, isId, isUuid, readJson } from "./request";
import type { ReportedMessage } from "./safety";
import { updateAccess } from "./sharing";
import type { Conversation } from "./conversations";

const MAX_LISTED = 100;
const LOG_PAGE = 50;
const REPORT = /^\/api\/reports\/([0-9a-f-]{36})(?:\/(delete|warn|remove|suspend|close))?$/;

interface Report {
  id: string;
  at: number;
  reporter_id: string;
  conversation_id: string | null;
  kind: Conversation["kind"];
  name: string | null;
  note: string;
  messages: ReportedMessage[];
}

interface LogRow {
  id: number;
  at: number;
  actor: string;
  action: string;
  chat: string | null;
  details: string;
}

interface Reader {
  id: string;
  role: Role;
}

const MAY_SEE = "(?1 = 'owner' OR NOT EXISTS (SELECT 1 FROM json_each(r.messages) j WHERE j.value ->> 'sender_id' = ?2))";

async function findReport(db: D1Database, reader: Reader, id: string): Promise<Report | null> {
  const found = await db.prepare(`SELECT r.* FROM reports r WHERE r.id = ?3 AND ${MAY_SEE}`).bind(reader.role, reader.id, id).first<Omit<Report, "messages"> & { messages: string }>();
  return found && { ...found, messages: JSON.parse(found.messages) as ReportedMessage[] };
}

async function listReports(db: D1Database, reader: Reader): Promise<Response> {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.at, r.kind, r.name, u.name AS reporter, json_array_length(r.messages) AS messages
       FROM reports r JOIN users u ON u.id = r.reporter_id WHERE ${MAY_SEE} ORDER BY r.at LIMIT ?3`,
    )
    .bind(reader.role, reader.id, MAX_LISTED)
    .all();
  return Response.json({ reports: results });
}

async function readReport(db: D1Database, reader: Reader, id: string): Promise<Response> {
  const report = await findReport(db, reader, id);
  if (!report) return fail("not_found");
  const { reporter_id, conversation_id, messages, ...rest } = report;
  const [people, left] = (await db.batch([
    db
      .prepare(
        `SELECT u.id, u.name, u.suspended_at IS NOT NULL AS suspended,
           (?1 = 'channel' AND ${isMember("?2", "u.id")}) AS in_channel
         FROM users u WHERE u.id IN (SELECT value FROM json_each(?3)) ORDER BY u.name COLLATE NOCASE`,
      )
      .bind(report.kind, conversation_id, JSON.stringify([reporter_id, ...messages.map((m) => m.sender_id)])),
    db.prepare("SELECT id FROM messages WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(messages.map((m) => m.id))),
  ])) as [D1Result<{ id: string; name: string; suspended: number; in_channel: number }>, D1Result<{ id: string }>];
  const names = new Map(people.results.map((p) => [p.id, p.name]));
  const present = new Set(left.results.map((m) => m.id));
  return Response.json({
    ...rest,
    reporter: names.get(reporter_id),
    messages: messages.map((m) => ({ ...m, sender: names.get(m.sender_id), removed: !present.has(m.id) })),
    people: people.results.filter((p) => p.id !== reporter_id).map((p) => ({ ...p, suspended: !!p.suspended, in_channel: !!p.in_channel })),
  });
}

async function refreshAccess({ db, objects }: Deps, userId: string): Promise<void> {
  const { results } = await db
    .prepare("SELECT conversation_id FROM folder_access WHERE user_id = ?1 UNION SELECT conversation_id FROM folder_members WHERE user_id = ?1")
    .bind(userId)
    .all<{ conversation_id: string }>();
  await Promise.all(results.map((r) => updateAccess(objects, r.conversation_id)));
}

async function setSuspended(deps: Deps, actorId: string, role: Role, userId: string, suspended: boolean, details: object): Promise<Response> {
  const { db, objects } = deps;
  const target = await db.prepare(`SELECT u.suspended_at, ${ADMIN("u.id")} AS admin FROM users u WHERE u.id = ?`).bind(userId).first<{ suspended_at: number | null; admin: number }>();
  if (!target) return fail("not_found");
  if (target.admin && role !== "owner") return fail("not_yours");
  if ((target.suspended_at !== null) === suspended) return Response.json({});
  await db.batch([
    db.prepare("UPDATE users SET suspended_at = ? WHERE id = ?").bind(suspended ? Date.now() : null, userId),
    logged(db, actorId, suspended ? "person.suspended" : "person.unsuspended", null, { ...details, user_id: userId }),
  ]);
  if (suspended) await inboxOf(objects, userId).disconnect();
  await refreshAccess(deps, userId);
  return Response.json({});
}

async function handle(action: string, input: Record<string, unknown>, deps: Deps, actorId: string, role: Role, id: string): Promise<Response> {
  const { db, objects } = deps;
  const report = await findReport(db, { id: actorId, role }, id);
  if (!report) return fail("not_found");
  const { conversation_id: conversationId, reporter_id, kind, name, messages } = report;

  if (action === "close") {
    await db.batch([db.prepare("DELETE FROM reports WHERE id = ?").bind(id), logged(db, actorId, "report.closed", conversationId, { report_id: id, reporter_id, kind, name })]);
    return Response.json({});
  }

  if (action === "delete") {
    const { message_id } = input;
    if (!conversationId || !messages.some((m) => m.id === message_id)) return fail("not_found");
    const error = await conversationOf(objects, conversationId).removeReported(conversationId, actorId, message_id as string, id);
    return error ? fail(error) : Response.json({});
  }

  const { user_id: userId } = input;
  if (!isId(userId) || userId === actorId || userId === reporter_id || !messages.some((m) => m.sender_id === userId)) return fail("invalid");
  if (action === "suspend") return setSuspended(deps, actorId, role, userId, true, { report_id: id });

  if (action === "warn") {
    await db.batch([db.prepare("UPDATE users SET warned_at = ? WHERE id = ?").bind(Date.now(), userId), logged(db, actorId, "person.warned", null, { report_id: id, user_id: userId })]);
    await tell(objects, [userId], { type: "alerts" });
    return Response.json({});
  }

  if (typeof input.ban !== "boolean") return fail("invalid");
  if (!conversationId || kind !== "channel") return fail("not_found");
  await expel(deps, actorId, conversationId, { name, user_id: userId }, input.ban);
  await conversationOf(objects, conversationId).announceChange(conversationId);
  return Response.json({});
}

async function listLimits(db: D1Database): Promise<Response> {
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT id AS user_id, name AS person, 'suspended' AS kind, NULL AS conversation_id, NULL AS channel, NULL AS until FROM users WHERE suspended_at IS NOT NULL
         UNION ALL
         SELECT u.id, u.name, 'banned', c.id, c.name, NULL FROM channel_limits l JOIN users u ON u.id = l.user_id JOIN conversations c ON c.id = l.conversation_id WHERE l.banned = 1
         UNION ALL
         SELECT u.id, u.name, 'muted', c.id, c.name, l.muted_until FROM channel_limits l JOIN users u ON u.id = l.user_id JOIN conversations c ON c.id = l.conversation_id WHERE l.muted_until > ?
       ) ORDER BY person COLLATE NOCASE`,
    )
    .bind(Date.now())
    .all();
  return Response.json({ limits: results });
}

async function lift({ kind, user_id: userId, conversation_id: id }: Record<string, unknown>, deps: Deps, actorId: string, role: Role): Promise<Response> {
  const { db, objects } = deps;
  if (!isId(userId) || userId === actorId) return fail("invalid");
  if (kind === "suspended") return setSuspended(deps, actorId, role, userId, false, {});
  if (!isUuid(id) || (kind !== "banned" && kind !== "muted")) return fail("invalid");
  const found = await db
    .prepare("SELECT c.name FROM channel_limits l JOIN conversations c ON c.id = l.conversation_id WHERE l.conversation_id = ? AND l.user_id = ?")
    .bind(id, userId)
    .first<{ name: string }>();
  if (!found) return fail("not_found");
  const details = { name: found.name, user_id: userId };
  await db.batch(
    kind === "banned"
      ? [limit(db, id, userId, "banned", 0), logged(db, actorId, "channel.person_unbanned", id, details)]
      : [limit(db, id, userId, "muted_until", null), logged(db, actorId, "channel.person_unmuted", id, { ...details, until: null })],
  );
  await conversationOf(objects, id).announceChange(id);
  return Response.json({});
}

async function readLog(url: URL, db: D1Database, role: Role): Promise<Response> {
  const before = countOf(url.searchParams.get("before"), Number.MAX_SAFE_INTEGER);
  if (before === null) return fail("invalid");
  const { results } = await db
    .prepare(
      `SELECT l.id, l.at, u.name AS actor, l.action, c.name AS chat, l.details
       FROM admin_log l JOIN users u ON u.id = l.actor_id LEFT JOIN conversations c ON c.id = l.conversation_id
       WHERE l.id < ? ORDER BY l.id DESC LIMIT ?`,
    )
    .bind(before, LOG_PAGE + 1)
    .all<LogRow>();
  const page = results.slice(0, LOG_PAGE).map((r) => {
    const { reporter_id, ...details } = JSON.parse(r.details) as Record<string, unknown>;
    return { ...r, details: role === "owner" && reporter_id ? { ...details, reporter_id } : details };
  });
  const ids = page.flatMap(({ details: d }) => [d.user_id, d.sender_id, d.reporter_id, ...(Array.isArray(d.user_ids) ? (d.user_ids as unknown[]) : [])]).filter(isId);
  const people = await db
    .prepare("SELECT id, name FROM users WHERE id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify([...new Set(ids)]))
    .all<{ id: string; name: string }>();
  return Response.json({ log: page, people: Object.fromEntries(people.results.map((p) => [p.id, p.name])), more: results.length > LOG_PAGE });
}

export const isAdminPath = (pathname: string): boolean => /^\/api\/(reports|limits|log)(\/|$)/.test(pathname);

export async function reportsApi(req: Request, url: URL, deps: Deps, userId: string, role: Role): Promise<Response> {
  if (!canAdmin(role)) return fail("not_yours");
  const { pathname } = url;
  const [, id, action] = REPORT.exec(pathname) ?? [];
  if (req.method === "GET") {
    if (pathname === "/api/reports") return listReports(deps.db, { id: userId, role });
    if (pathname === "/api/limits") return listLimits(deps.db);
    if (pathname === "/api/log") return readLog(url, deps.db, role);
    return isUuid(id) && !action ? readReport(deps.db, { id: userId, role }, id) : fail("not_found");
  }
  const isLift = pathname === "/api/limits/lift";
  if (req.method !== "POST" || (!isLift && (!isUuid(id) || !action))) return fail("not_found");
  const input = await readJson(req);
  if (input instanceof Response) return input;
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  return isLift ? lift(input, deps, userId, role) : handle(action!, input, deps, userId, role, id!);
}
