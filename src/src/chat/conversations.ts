import { allHavePins } from "./access";
import { type Message, type MessageRow, toMessage } from "./store";

export interface Conversation {
  id: string;
  kind: "direct" | "group" | "channel";
  encrypted: boolean;
  switches: number;
  asked_by: string | null;
  last_seq: number;
  read_seq: number;
  unread: number;
  alerts: "all" | "mentions" | "none";
  hidden: boolean;
  nickname: string | null;
  cleared: number;
  in_drive: boolean;
  blocked: boolean;
  other: { id: string; name: string; photo_url: string | null; active: boolean } | null;
  latest: Message | null;
  epoch: number;
  group: Group | null;
  channel: { name: string; description: string; icon: string | null; full_history: boolean; joined_at: number; members: number; archived: boolean; moderator: boolean; posting: "everyone" | "moderators"; muted_until: number | null } | null;
}

interface Group {
  name: string;
  owner_id: string | null;
  members_add: boolean;
  full_history: boolean;
  joined_at: number;
  members: { id: string; name: string; reachable: boolean }[];
  former: { id: string; name: string }[];
}

interface ConversationRow {
  id: string;
  kind: Conversation["kind"];
  encrypted: number;
  switches: number;
  asked_by: string | null;
  last_seq: number;
  read_seq: number;
  unread: number;
  alerts: Conversation["alerts"];
  hidden: number;
  nickname: string | null;
  from_seq: number;
  description: string;
  icon: string | null;
  in_drive: number;
  blocked: number;
  other_id: string | null;
  other_name: string;
  other_photo_url: string | null;
  other_active: number;
  latest: string | null;
  epoch: number;
  name: string;
  owner_id: string | null;
  members_add: number;
  full_history: number;
  joined_at: number;
  members: string | null;
  former: string | null;
  member_count: number;
  archived_at: number | null;
  moderator: number;
  posting: "everyone" | "moderators";
  muted_until: number | null;
}

const UNREAD = `(SELECT COUNT(*) FROM (
  SELECT 1 FROM messages x
  WHERE x.conversation_id = m.conversation_id AND x.seq > MAX(m.read_seq, m.from_seq) AND x.sender_id <> m.user_id AND x.deleted_at IS NULL
  LIMIT 100)) AS unread`;

const CONVERSATIONS = `
  SELECT c.id, c.kind, c.encrypted, a.user_id AS asked_by, (SELECT COUNT(*) FROM switches w WHERE w.conversation_id = c.id) AS switches, c.last_seq, m.read_seq, m.alerts, m.hidden, m.nickname, m.from_seq, c.description, c.icon, ${UNREAD},
    (c.encrypted = 0 AND EXISTS (SELECT 1 FROM folder_access s WHERE s.conversation_id = c.id AND s.user_id = m.user_id AND s.permission_id IS NOT NULL)) AS in_drive,
    EXISTS (SELECT 1 FROM blocks b WHERE b.user_id = m.user_id AND b.blocked_id = u.id) AS blocked,
    u.id AS other_id, u.name AS other_name, u.photo_url AS other_photo_url, u.active AS other_active,
    (SELECT json_object('id', l.id, 'conversation_id', l.conversation_id, 'seq', l.seq, 'change_seq', l.change_seq, 'sender_id', l.sender_id,
       'sender_device_id', l.sender_device_id, 'epoch', l.epoch,
       'encrypted', l.encrypted, 'body', l.body, 'details', l.details, 'sent_at', l.sent_at, 'edited_at', l.edited_at, 'deleted_at', l.deleted_at)
     FROM messages l WHERE l.conversation_id = c.id AND l.seq > m.from_seq AND l.deleted_at IS NULL ORDER BY l.seq DESC LIMIT 1) AS latest,
    c.epoch, c.name, c.owner_id, c.members_add, c.full_history, m.joined_at,
    CASE WHEN c.kind = 'group' THEN (
      SELECT json_group_array(json_object('id', p.id, 'name', p.name,
        'reachable', EXISTS (SELECT 1 FROM devices d WHERE d.user_id = p.id AND d.admitted_at IS NOT NULL)))
      FROM members g JOIN users p ON p.id = g.user_id WHERE g.conversation_id = c.id) END AS members,
    CASE WHEN c.kind = 'group' THEN (
      SELECT json_group_array(json_object('id', p.id, 'name', p.name))
      FROM former_members g JOIN users p ON p.id = g.user_id WHERE g.conversation_id = c.id) END AS former,
    CASE WHEN c.kind = 'channel' THEN (SELECT COUNT(*) FROM members g WHERE g.conversation_id = c.id) ELSE 0 END AS member_count, c.archived_at,
    m.moderator, c.posting, (SELECT b.muted_until FROM channel_limits b WHERE b.conversation_id = c.id AND b.user_id = m.user_id) AS muted_until
  FROM members m
  JOIN conversations c ON c.id = m.conversation_id
  LEFT JOIN members o ON c.kind = 'direct' AND o.conversation_id = c.id AND o.user_id <> m.user_id
  LEFT JOIN users u ON u.id = o.user_id
  LEFT JOIN switch_asks a ON a.conversation_id = c.id
  WHERE m.user_id = ?1`;

function toGroup({ name, owner_id, members_add, full_history, joined_at, members, former }: ConversationRow): Group | null {
  if (members === null || former === null) return null;
  const people = JSON.parse(members) as { id: string; name: string; reachable: number }[];
  return {
    name,
    owner_id,
    members_add: !!members_add,
    full_history: !!full_history,
    joined_at,
    members: people.map((p) => ({ ...p, reachable: !!p.reachable })),
    former: JSON.parse(former) as Group["former"],
  };
}

const toConversation = (r: ConversationRow): Conversation => ({
  id: r.id,
  kind: r.kind,
  encrypted: !!r.encrypted,
  switches: r.switches,
  asked_by: r.asked_by,
  last_seq: r.last_seq,
  read_seq: r.read_seq,
  unread: r.unread,
  alerts: r.alerts,
  hidden: !!r.hidden,
  nickname: r.nickname,
  cleared: r.kind === "direct" ? r.from_seq : 0,
  in_drive: !!r.in_drive,
  blocked: !!r.blocked,
  other: r.other_id === null ? null : { id: r.other_id, name: r.other_name, photo_url: r.other_photo_url, active: !!r.other_active },
  latest: r.latest === null ? null : toMessage(JSON.parse(r.latest) as MessageRow),
  epoch: r.epoch,
  group: toGroup(r),
  channel:
    r.kind === "channel"
      ? { name: r.name, description: r.description, icon: r.icon, full_history: !!r.full_history, joined_at: r.joined_at, members: r.member_count, archived: r.archived_at !== null, moderator: !!r.moderator, posting: r.posting, muted_until: r.muted_until }
      : null,
});

export async function listConversations(db: D1Database, userId: string): Promise<Conversation[]> {
  const { results } = await db
    .prepare(
      `${CONVERSATIONS} AND (c.kind <> 'direct' OR (c.last_seq > 0
         AND (m.from_seq = 0 OR EXISTS (SELECT 1 FROM messages x WHERE x.conversation_id = c.id AND x.seq > m.from_seq))))`,
    )
    .bind(userId)
    .all<ConversationRow>();
  return results.map(toConversation).sort((a, b) => (b.latest?.sent_at ?? 0) - (a.latest?.sent_at ?? 0));
}

export async function getConversation(db: D1Database, userId: string, id: string): Promise<Conversation | null> {
  const row = await db.prepare(`${CONVERSATIONS} AND c.id = ?2`).bind(userId, id).first<ConversationRow>();
  return row && toConversation(row);
}

export async function startDirect(db: D1Database, userId: string, otherId: string): Promise<Conversation> {
  const key = [userId, otherId].sort().join(":");
  const people = JSON.stringify([userId, otherId]);
  const [, , , found] = await db.batch<ConversationRow>([
    db
      .prepare(
        `INSERT INTO conversations (id, kind, encrypted, starts_encrypted, direct_key, created_at)
         SELECT ?1, 'direct', s.ready, s.ready, ?2, ?3 FROM (SELECT ${allHavePins("?4")} AS ready) s WHERE true
         ON CONFLICT (direct_key) DO NOTHING`,
      )
      .bind(crypto.randomUUID(), key, Date.now(), people),
    db
      .prepare(
        `UPDATE conversations SET encrypted = 0, starts_encrypted = 0
         WHERE direct_key = ?1 AND encrypted = 1 AND last_seq = 0 AND NOT ${allHavePins("?2")}
           AND NOT EXISTS (SELECT 1 FROM switches WHERE conversation_id = conversations.id)`,
      )
      .bind(key, people),
    db
      .prepare(
        `INSERT INTO members (conversation_id, user_id)
         SELECT c.id, p.value FROM conversations c, json_each(?) p WHERE c.direct_key = ?
         ON CONFLICT DO NOTHING`,
      )
      .bind(people, key),
    db.prepare(`${CONVERSATIONS} AND c.direct_key = ?2`).bind(userId, key),
  ]);
  const row = found?.results[0];
  if (!row) throw new Error("the direct conversation was not saved");
  return toConversation(row);
}

interface Marked {
  was: { read_seq: number; from_seq: number };
  state: { read_seq: number; unread: number };
}

export async function markRead(db: D1Database, conversationId: string, userId: string, seq: number): Promise<Marked | null> {
  const [before, , after] = (await db.batch([
    db.prepare("SELECT read_seq, from_seq FROM members WHERE conversation_id = ? AND user_id = ?").bind(conversationId, userId),
    db
      .prepare(
        `UPDATE members SET read_seq = MAX(read_seq, MIN(?1, (SELECT last_seq FROM conversations WHERE id = ?2)))
         WHERE conversation_id = ?2 AND user_id = ?3`,
      )
      .bind(seq, conversationId, userId),
    db.prepare(`SELECT m.read_seq, ${UNREAD} FROM members m WHERE m.conversation_id = ? AND m.user_id = ?`).bind(conversationId, userId),
  ])) as [D1Result<Marked["was"]>, D1Result, D1Result<Marked["state"]>];
  const was = before.results[0];
  const state = after.results[0];
  return was && state ? { was, state } : null;
}
