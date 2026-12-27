import { ACTIVE_MEMBERS, isMember } from "./access";

const PAGE = 50;

export const AWAITING_KEYS = Number.MAX_SAFE_INTEGER;

export interface Details {
  reply_to: string | null;
  mentions: { id: string; name: string }[];
  files?: { id: string; name: string; size: number; drive_id?: string }[];
  format?: { type: string; start: number; end: number }[];
}

export interface Reaction {
  user_id: string;
  device_id: string | null;
  epoch: number | null;
  encrypted: boolean;
  body: string;
  seq: number;
}

export interface Message {
  id: string;
  seq: number;
  change_seq: number;
  sender_id: string;
  sender_device_id: string | null;
  epoch: number | null;
  encrypted: boolean;
  body: string | null;
  details: Details | null;
  sent_at: number;
  edited: boolean;
  deleted: boolean;
  reactions: Reaction[];
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  seq: number;
  change_seq: number;
  sender_id: string;
  sender_device_id: string | null;
  epoch: number | null;
  encrypted: number;
  body: string | null;
  details: string | null;
  sent_at: number;
  edited_at: number | null;
  deleted_at: number | null;
}

interface ReactionRow extends Omit<Reaction, "encrypted"> {
  message_id: string;
  encrypted: number;
}

interface Page {
  messages: Message[];
  last_seq: number;
  more: boolean;
}

export const MESSAGE_COLUMNS = "id, conversation_id, seq, change_seq, sender_id, sender_device_id, epoch, encrypted, body, details, sent_at, edited_at, deleted_at";

export const toMessage = (r: MessageRow, reactions: Reaction[] = []): Message => ({
  id: r.id,
  seq: r.seq,
  change_seq: r.change_seq,
  sender_id: r.sender_id,
  sender_device_id: r.sender_device_id,
  epoch: r.epoch,
  encrypted: !!r.encrypted,
  body: r.body,
  details: r.details === null ? null : (JSON.parse(r.details) as Details),
  sent_at: r.sent_at,
  edited: r.edited_at !== null,
  deleted: r.deleted_at !== null,
  reactions,
});

type Range = { before: number } | { after: number } | { ids: string[] };

function rangeOf(from: Range): [string, number | string] {
  if ("after" in from) return ["AND change_seq > ?2 ORDER BY change_seq", from.after];
  if ("ids" in from) return ["AND id IN (SELECT value FROM json_each(?2)) ORDER BY seq", JSON.stringify(from.ids)];
  return ["AND seq < ?2 AND deleted_at IS NULL ORDER BY seq DESC", from.before];
}

export async function readPage(db: D1Database, conversationId: string, userId: string, from: Range): Promise<Page | null> {
  const [range, value] = rangeOf(from);
  const source = `FROM messages WHERE conversation_id = ?1 AND seq > (SELECT from_seq FROM members WHERE conversation_id = ?1 AND user_id = ?4) ${range} LIMIT ?3`;
  const reactionsQuery = `SELECT message_id, user_id, device_id, epoch, encrypted, body, seq FROM reactions
    WHERE message_id IN (SELECT id ${source})${"after" in from ? " AND seq > ?2" : ""}`;
  const [membership, page, reacted] = (await db.batch([
    db.prepare("SELECT c.last_seq FROM members m JOIN conversations c ON c.id = m.conversation_id WHERE c.id = ? AND m.user_id = ?").bind(conversationId, userId),
    db.prepare(`SELECT ${MESSAGE_COLUMNS} ${source}`).bind(conversationId, value, PAGE + 1, userId),
    db.prepare(reactionsQuery).bind(conversationId, value, PAGE + 1, userId),
  ])) as [D1Result<{ last_seq: number }>, D1Result<MessageRow>, D1Result<ReactionRow>];
  const member = membership.results[0];
  if (!member) return null;
  const reactions = new Map<string, Reaction[]>();
  for (const { message_id, encrypted, ...r } of reacted.results) {
    const list = reactions.get(message_id) ?? [];
    list.push({ ...r, encrypted: !!encrypted });
    reactions.set(message_id, list);
  }
  const messages = page.results.slice(0, PAGE).map((r) => toMessage(r, reactions.get(r.id)));
  return { messages: "before" in from ? messages.reverse() : messages, last_seq: member.last_seq, more: page.results.length > PAGE };
}

export async function ownGroups(db: D1Database, userId: string): Promise<string[]> {
  const { results } = await db.prepare("SELECT value FROM traits WHERE user_id = ? AND kind = 'department'").bind(userId).all<{ value: string }>();
  return results.map((r) => r.value);
}

export async function groupsIn(db: D1Database, conversationId: string, userId: string): Promise<{ name: string; people: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT t.value AS name, COUNT(*) AS people FROM ${ACTIVE_MEMBERS}
       JOIN traits t ON t.user_id = m.user_id AND t.kind = 'department'
       WHERE m.conversation_id = ?1 AND m.user_id <> ?2 AND ${isMember("?1", "?2")}
       GROUP BY t.value ORDER BY t.value COLLATE NOCASE`,
    )
    .bind(conversationId, userId)
    .all<{ name: string; people: number }>();
  return results;
}

export async function listMembers(db: D1Database, conversationId: string, userId: string): Promise<{ id: string; name: string }[]> {
  const { results } = await db
    .prepare(
      `SELECT u.id, u.name FROM ${ACTIVE_MEMBERS}
       WHERE m.conversation_id = ?1 AND ${isMember("?1", "?2")}
       ORDER BY u.name`,
    )
    .bind(conversationId, userId)
    .all<{ id: string; name: string }>();
  return results;
}
