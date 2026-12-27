import type { Deps } from "../auth/config";
import { isMember } from "./access";
import { updateAccess } from "./sharing";
import { AWAITING_KEYS } from "./store";

export const MAX_CHANNEL_MEMBERS = 1000;

export const RULE_KINDS = ["app", "department", "role"] as const;

export interface Rule {
  kind: (typeof RULE_KINDS)[number];
  value: string;
}

export interface ChannelSettings {
  name: string;
  description: string;
  rules: Rule[];
}

interface Channel extends ChannelSettings {
  id: string;
  icon: string | null;
  full_history: boolean;
  archived: boolean;
  members: number;
  joined: boolean;
  can_join: boolean;
}

export type ChannelError = "not_found" | "archived" | "too_many";

type AdminAction = "report.message_removed" | "report.closed" | "person.warned" | "person.suspended" | "person.unsuspended" | "drive_folder.added" | "drive_folder.rules_changed" | "drive_folder.removed" | "channel.created" | "channel.renamed" | "channel.description_changed" | "channel.icon_changed" | "channel.icon_removed" | "channel.rules_changed" | "channel.archived" | "channel.restored" | "channel.deleted" | "channel.encryption_on" | "channel.encryption_off"
  | "channel.people_added" | "channel.person_removed" | "channel.person_banned" | "channel.person_unbanned" | "channel.person_muted" | "channel.person_unmuted"
  | "channel.moderator_added" | "channel.moderator_removed" | "channel.posting_changed" | "channel.message_deleted";
type ChannelRow = Omit<Channel, "rules" | "full_history" | "archived" | "joined" | "can_join"> & { rules: string; full_history: number; archived: number; joined: number; can_join: number };

export const fitsRules = (table: string, key: string, id: string, user: string): string => `NOT EXISTS (
  SELECT 1 FROM ${table} r WHERE r.${key} = ${id} AND NOT EXISTS (
    SELECT 1 FROM ${table} s JOIN traits t ON t.user_id = ${user} AND t.kind = s.kind AND t.value = s.value
    WHERE s.${key} = r.${key} AND s.kind = r.kind))`;

export const fits = (channel: string, user: string): string =>
  `(${fitsRules("channel_rules", "conversation_id", channel, user)} AND NOT EXISTS (SELECT 1 FROM channel_limits b WHERE b.conversation_id = ${channel} AND b.user_id = ${user} AND b.banned = 1))`;

const RULES = `(SELECT json_group_array(json_object('kind', kind, 'value', value)) FROM channel_rules WHERE conversation_id = c.id) AS rules`;

export const logged =(db: D1Database, actorId: string, action: AdminAction, id: string | null, details: object): D1PreparedStatement =>
  db.prepare("INSERT INTO admin_log (at, actor_id, action, conversation_id, details) VALUES (?, ?, ?, ?, ?)").bind(Date.now(), actorId, action, id, JSON.stringify(details));

const addRules = (db: D1Database, id: string, rules: Rule[]): D1PreparedStatement =>
  db.prepare("INSERT INTO channel_rules (conversation_id, kind, value) SELECT ?1, value ->> 'kind', value ->> 'value' FROM json_each(?2)").bind(id, JSON.stringify(rules));

export const addMember = (db: D1Database, id: string, userId: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO members (conversation_id, user_id, read_seq, from_seq, joined_at)
       SELECT c.id, u.id, c.last_seq, CASE
         WHEN c.full_history = 1 THEN 0
         WHEN EXISTS (SELECT 1 FROM conversation_devices g JOIN devices d ON d.id = g.device_id WHERE g.conversation_id = c.id AND g.removed = 0 AND d.user_id = u.id) THEN c.last_seq
         ELSE ${AWAITING_KEYS} END, ?3
       FROM conversations c JOIN users u ON u.id = ?2 AND u.active = 1
       WHERE c.id = ?1 AND c.kind = 'channel' AND c.archived_at IS NULL AND ${fits("c.id", "u.id")}
         AND (SELECT COUNT(*) FROM members WHERE conversation_id = c.id) < ${MAX_CHANNEL_MEMBERS}
       ON CONFLICT DO NOTHING`,
    )
    .bind(id, userId, Date.now());

export const sameRules =(a: Rule[], b: Rule[]): boolean => {
  const text = (rules: Rule[]) => JSON.stringify(rules.map((r) => `${r.kind}:${r.value}`).sort());
  return text(a) === text(b);
};

export async function listChannels(db: D1Database, userId: string, isAdmin: boolean): Promise<Channel[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT c.id, c.name, c.description, c.icon, c.full_history, c.archived_at IS NOT NULL AS archived, ${RULES},
           (SELECT COUNT(*) FROM members WHERE conversation_id = c.id) AS members,
           ${isMember("c.id", "?1")} AS joined,
           (c.archived_at IS NULL AND ${fits("c.id", "?1")}) AS can_join
         FROM conversations c WHERE c.kind = 'channel')
       WHERE ?2 = 1 OR joined OR can_join ORDER BY name COLLATE NOCASE`,
    )
    .bind(userId, isAdmin ? 1 : 0)
    .all<ChannelRow>();
  return results.map((c) => ({
    ...c,
    full_history: !!c.full_history,
    archived: !!c.archived,
    joined: !!c.joined,
    can_join: !!c.can_join,
    rules: isAdmin ? (JSON.parse(c.rules) as Rule[]) : [],
  }));
}

export async function ruleOptions(db: D1Database): Promise<Rule[]> {
  const { results } = await db.prepare("SELECT DISTINCT t.kind, t.value FROM traits t JOIN users u ON u.id = t.user_id AND u.active = 1 ORDER BY t.kind, t.value").all<Rule>();
  return results;
}

export async function createChannel(db: D1Database, actorId: string, { name, description, rules, full_history }: ChannelSettings & { full_history: boolean }): Promise<string> {
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO conversations (id, kind, encrypted, created_at, name, description, full_history) VALUES (?, 'channel', 1, ?, ?, ?, ?)").bind(id, Date.now(), name, description, full_history ? 1 : 0),
    addRules(db, id, rules),
    logged(db, actorId, "channel.created", id, { name, description, rules, full_history }),
    addMember(db, id, actorId),
  ]);
  return id;
}

export async function joinChannel(db: D1Database, id: string, userId: string): Promise<ChannelError | null> {
  const [, found] = await db.batch<{ joined: number; archived: number; can_join: number }>([
    addMember(db, id, userId),
    db
      .prepare(
        `SELECT ${isMember("c.id", "?2")} AS joined,
           c.archived_at IS NOT NULL AS archived, ${fits("c.id", "?2")} AS can_join
         FROM conversations c WHERE c.id = ?1 AND c.kind = 'channel'`,
      )
      .bind(id, userId),
  ]);
  const state = found?.results[0];
  if (state?.joined) return null;
  if (!state?.can_join) return "not_found";
  return state.archived ? "archived" : "too_many";
}

export async function leaveChannel(db: D1Database, id: string, userId: string): Promise<void> {
  await db.prepare("DELETE FROM members WHERE conversation_id = ?1 AND user_id = ?2 AND EXISTS (SELECT 1 FROM conversations WHERE id = ?1 AND kind = 'channel')").bind(id, userId).run();
}

export async function editChannel(db: D1Database, actorId: string, id: string, { name, description, rules }: ChannelSettings): Promise<ChannelError | null> {
  const old = await db.prepare(`SELECT c.name, c.description, ${RULES} FROM conversations c WHERE c.id = ? AND c.kind = 'channel'`).bind(id).first<{ name: string; description: string; rules: string }>();
  if (!old) return "not_found";
  const oldRules = JSON.parse(old.rules) as Rule[];
  const changes: D1PreparedStatement[] = [];
  if (old.name !== name) {
    changes.push(db.prepare("UPDATE conversations SET name = ? WHERE id = ?").bind(name, id), logged(db, actorId, "channel.renamed", id, { from: old.name, to: name }));
  }
  if (old.description !== description) {
    changes.push(
      db.prepare("UPDATE conversations SET description = ? WHERE id = ?").bind(description, id),
      logged(db, actorId, "channel.description_changed", id, { name, from: old.description, to: description }),
    );
  }
  if (!sameRules(oldRules, rules)) {
    changes.push(
      db.prepare("DELETE FROM channel_rules WHERE conversation_id = ?").bind(id),
      addRules(db, id, rules),
      logged(db, actorId, "channel.rules_changed", id, { name, from: oldRules, to: rules }),
    );
  }
  if (changes.length) await db.batch(changes);
  return null;
}

export async function archiveChannel(db: D1Database, actorId: string, id: string, archived: boolean): Promise<ChannelError | null> {
  const old = await db.prepare("SELECT name, archived_at FROM conversations WHERE id = ? AND kind = 'channel'").bind(id).first<{ name: string; archived_at: number | null }>();
  if (!old) return "not_found";
  if ((old.archived_at !== null) === archived) return null;
  await db.batch([
    db.prepare("UPDATE conversations SET archived_at = ? WHERE id = ?").bind(archived ? Date.now() : null, id),
    logged(db, actorId, archived ? "channel.archived" : "channel.restored", id, { name: old.name }),
  ]);
  return null;
}

export async function dropMisfits({ db, objects }: Deps, id: string | null = null): Promise<void> {
  const { results } = await db
    .prepare(
      `DELETE FROM members WHERE conversation_id IN (SELECT id FROM conversations WHERE kind = 'channel' AND (?1 IS NULL OR id = ?1))
         AND (NOT EXISTS (SELECT 1 FROM users u WHERE u.id = members.user_id AND u.active = 1) OR NOT ${fits("members.conversation_id", "members.user_id")})
       RETURNING conversation_id, user_id`,
    )
    .bind(id)
    .all<{ conversation_id: string; user_id: string }>();
  const dropped = new Map<string, string[]>();
  for (const { conversation_id, user_id } of results) dropped.set(conversation_id, [...(dropped.get(conversation_id) ?? []), user_id]);
  await Promise.all([...dropped].map(([conversationId, left]) => updateAccess(objects, conversationId, left)));
}
