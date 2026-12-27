import { ACTIVE_MEMBERS, isActiveMember } from "./access";

const COMMIT_PAGE = 50;
const LINK_PAGE = 20;

export interface NewPackage {
  data: string;
  last_resort: boolean;
  expires_at: number;
}

interface NewDevice {
  id: string;
  public_key: string;
  packages: NewPackage[];
}

interface PackageStock {
  available: number;
  last_resort_expires_at: number | null;
}

interface Device {
  id: string;
  user_id: string;
  public_key: string;
}

interface Claim {
  epoch: number;
  add: (Device & { package: string })[];
  remove: Device[];
}

interface Commit {
  epoch: number;
  commit: string;
  welcome: string | null;
  added: string[];
  linked: boolean;
}

interface CommitPage {
  epoch: number;
  group_info: string | null;
  full_history: boolean;
  outdated: boolean;
  channel: boolean;
  commits: Commit[];
  devices: (Device & { allowed: number })[];
  departed: string[];
}

interface EpochLink {
  epoch: number;
  data: string;
}

type CommitRow = Omit<Commit, "added" | "linked"> & { added: string; linked: number };
type PageRow = { epoch: number; group_info: string | null; full_history: number; outdated: number };

export interface GroupState {
  epoch: number;
  joined: number;
  outdated: number;
}

const MISSING = `
  SELECT d.id, d.user_id, d.public_key FROM ${ACTIVE_MEMBERS}
  JOIN devices d ON d.user_id = m.user_id AND d.admitted_at IS NOT NULL
  WHERE m.conversation_id = ?1
    AND (SELECT kind FROM conversations WHERE id = ?1) <> 'channel'
    AND NOT EXISTS (SELECT 1 FROM conversation_devices g WHERE g.conversation_id = ?1 AND g.device_id = d.id AND g.removed = 0)
    AND EXISTS (SELECT 1 FROM key_packages k WHERE k.device_id = d.id AND k.expires_at > ?2)`;

const GONE = `
  SELECT d.id, d.user_id, d.public_key FROM conversation_devices g
  JOIN devices d ON d.id = g.device_id
  WHERE g.conversation_id = ?1 AND g.removed = 0
    AND (d.admitted_at IS NULL OR NOT ${isActiveMember("?1", "d.user_id")})`;

const OUTDATED = `(EXISTS (${MISSING}) OR EXISTS (${GONE})) AS outdated`;

const OWN = "SELECT id FROM devices WHERE id = ?1 AND user_id = ?2 AND public_key = ?3";

export async function saveDevice(db: D1Database, userId: string, name: string, { id, public_key, packages }: NewDevice): Promise<PackageStock | null> {
  const now = Date.now();
  const own = [id, userId, public_key] as const;
  const results = await db.batch<PackageStock>([
    db
      .prepare(
        `INSERT INTO devices (id, user_id, public_key, created_at, name, seen_at, admitted_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?4, CASE
           WHEN EXISTS (SELECT 1 FROM devices WHERE user_id = ?2 AND admitted_at IS NOT NULL) OR EXISTS (SELECT 1 FROM histories WHERE user_id = ?2) THEN NULL
           ELSE ?4 END
         WHERE true
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, seen_at = excluded.seen_at WHERE user_id = excluded.user_id AND public_key = excluded.public_key
         ON CONFLICT DO NOTHING`,
      )
      .bind(...own, now, name),
    db
      .prepare(`DELETE FROM key_packages WHERE device_id IN (${OWN}) AND (expires_at <= ?4 OR (last_resort = 1 AND ?5 = 1))`)
      .bind(...own, now, packages.some((p) => p.last_resort) ? 1 : 0),
    db
      .prepare(
        `INSERT INTO key_packages (device_id, data, last_resort, expires_at)
         SELECT d.id, p.value ->> 'data', p.value ->> 'last_resort', p.value ->> 'expires_at' FROM (${OWN}) d, json_each(?4) p`,
      )
      .bind(...own, JSON.stringify(packages)),
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM key_packages WHERE device_id = d.id AND last_resort = 0) AS available,
           (SELECT MAX(expires_at) FROM key_packages WHERE device_id = d.id AND last_resort = 1) AS last_resort_expires_at
         FROM (${OWN}) d`,
      )
      .bind(...own),
  ]);
  return results[3]?.results[0] ?? null;
}

export const deviceEpoch = (db: D1Database, conversationId: string, userId: string, deviceId: string): D1PreparedStatement =>
  db
    .prepare(
      `SELECT c.epoch FROM conversations c JOIN members m ON m.conversation_id = c.id
       WHERE c.id = ?1 AND m.user_id = ?2 AND EXISTS (SELECT 1 FROM devices WHERE id = ?3 AND user_id = ?2 AND admitted_at IS NOT NULL)`,
    )
    .bind(conversationId, userId, deviceId);

export async function claimPackages(db: D1Database, conversationId: string, userId: string, deviceId: string): Promise<Claim | null> {
  const now = Date.now();
  const [conversation, missing, gone] = (await db.batch([
    deviceEpoch(db, conversationId, userId, deviceId),
    db.prepare(`${MISSING} AND d.id <> ?3`).bind(conversationId, now, deviceId),
    db.prepare(GONE).bind(conversationId),
  ])) as [D1Result<{ epoch: number }>, D1Result<Device>, D1Result<Device>];
  const found = conversation.results[0];
  if (!found) return null;
  const packages = new Map<string, string>();
  if (missing.results.length) {
    const ids = JSON.stringify(missing.results.map((d) => d.id));
    const [once, lastResort] = await db.batch<{ device_id: string; data: string }>([
      db
        .prepare(
          `DELETE FROM key_packages WHERE id IN (
             SELECT MIN(id) FROM key_packages
             WHERE last_resort = 0 AND expires_at > ?1 AND device_id IN (SELECT value FROM json_each(?2)) GROUP BY device_id)
           RETURNING device_id, data`,
        )
        .bind(now, ids),
      db
        .prepare("SELECT device_id, data FROM key_packages WHERE last_resort = 1 AND expires_at > ?1 AND device_id IN (SELECT value FROM json_each(?2))")
        .bind(now, ids),
    ]);
    for (const p of [...(lastResort?.results ?? []), ...(once?.results ?? [])]) packages.set(p.device_id, p.data);
  }
  const add = missing.results.flatMap((d) => {
    const data = packages.get(d.id);
    return data === undefined ? [] : [{ ...d, package: data }];
  });
  return { epoch: found.epoch, add, remove: gone.results };
}

const devicesOf = (db: D1Database, conversationId: string): D1PreparedStatement[] => [
  db
    .prepare(
      `SELECT d.id, d.user_id, d.public_key, (d.admitted_at IS NOT NULL AND ${isActiveMember("?1", "d.user_id")}) AS allowed
       FROM devices d
       WHERE d.user_id IN (SELECT user_id FROM members WHERE conversation_id = ?1)
         OR d.id IN (SELECT device_id FROM commits WHERE conversation_id = ?1)
         OR d.id IN (SELECT a.value FROM commits c, json_each(c.added) a WHERE c.conversation_id = ?1)`,
    )
    .bind(conversationId),
];

const channelDevicesOf = (db: D1Database, conversationId: string, userId: string, after: number, joining: boolean): D1PreparedStatement[] => [
  joining
    ? db
        .prepare("SELECT id, user_id, public_key, 1 AS allowed FROM devices WHERE user_id = ?2 OR id IN (SELECT device_id FROM conversation_devices WHERE conversation_id = ?1)")
        .bind(conversationId, userId)
    : db
        .prepare(
          `SELECT id, user_id, public_key, 1 AS allowed FROM devices WHERE user_id = ?2
             OR id IN (SELECT device_id FROM commits WHERE conversation_id = ?1 AND epoch > ?3 AND epoch <= ?4)
             OR id IN (SELECT a.value FROM commits c, json_each(c.added) a WHERE c.conversation_id = ?1 AND c.epoch > ?3 AND c.epoch <= ?4)`,
        )
        .bind(conversationId, userId, after, after + COMMIT_PAGE),
  db.prepare("SELECT device_id FROM conversation_devices WHERE conversation_id = ? AND removed = 1").bind(conversationId),
];

export async function readCommits(db: D1Database, conversationId: string, userId: string, after: number, joining: boolean): Promise<CommitPage | null> {
  const channel = (await db.prepare("SELECT kind FROM conversations WHERE id = ?").bind(conversationId).first<string>("kind")) === "channel";
  const skipping = channel && joining;
  const [conversation, commits, devices, departed] = (await db.batch([
    db
      .prepare(
        `SELECT c.epoch, ${channel && !joining ? "NULL AS group_info" : "c.group_info"}, c.full_history, ${OUTDATED}
         FROM conversations c JOIN members me ON me.conversation_id = c.id WHERE c.id = ?1 AND me.user_id = ?3`,
      )
      .bind(conversationId, Date.now(), userId),
    db
      .prepare(
        `SELECT c.epoch, c.data AS "commit", c.welcome, c.added,
           EXISTS (SELECT 1 FROM epoch_links l WHERE l.conversation_id = c.conversation_id AND l.epoch = c.epoch) AS linked
         FROM commits c WHERE c.conversation_id = ? AND c.epoch > ? ORDER BY c.epoch LIMIT ?`,
      )
      .bind(conversationId, after, skipping ? 0 : COMMIT_PAGE),
    ...(channel ? channelDevicesOf(db, conversationId, userId, after, joining) : devicesOf(db, conversationId)),
  ])) as [D1Result<PageRow>, D1Result<CommitRow>, D1Result<Device & { allowed: number }>, D1Result<{ device_id: string }>?];
  const found = conversation.results[0];
  if (!found) return null;
  return {
    ...found,
    full_history: !!found.full_history,
    outdated: !!found.outdated,
    channel,
    departed: departed?.results.map((d) => d.device_id) ?? [],
    commits: commits.results.map((c) => ({ ...c, added: JSON.parse(c.added) as string[], linked: !!c.linked })),
    devices: devices.results,
  };
}

export async function saveLink(db: D1Database, conversationId: string, userId: string, { epoch, data }: EpochLink): Promise<number | null> {
  const [conversation] = await db.batch<{ epoch: number }>([
    db
      .prepare(
        `SELECT c.epoch FROM conversations c JOIN members m ON m.conversation_id = c.id
         WHERE c.id = ?1 AND m.user_id = ?2 AND c.full_history = 1 AND c.epoch >= ?3`,
      )
      .bind(conversationId, userId, epoch),
    db
      .prepare(
        `INSERT OR IGNORE INTO epoch_links (conversation_id, epoch, data)
         SELECT c.id, ?3, ?4 FROM conversations c JOIN members m ON m.conversation_id = c.id
         WHERE c.id = ?1 AND m.user_id = ?2 AND c.full_history = 1 AND c.epoch >= ?3`,
      )
      .bind(conversationId, userId, epoch, data),
  ]);
  return conversation?.results[0]?.epoch ?? null;
}

export async function readLinks(db: D1Database, conversationId: string, userId: string, from: number): Promise<EpochLink[]> {
  const { results } = await db
    .prepare(
      `SELECT l.epoch, l.data FROM epoch_links l
       JOIN conversations c ON c.id = l.conversation_id AND c.full_history = 1
       JOIN members m ON m.conversation_id = c.id AND m.user_id = ?2
       WHERE l.conversation_id = ?1 AND l.epoch <= ?3 ORDER BY l.epoch DESC LIMIT ?4`,
    )
    .bind(conversationId, userId, from, LINK_PAGE)
    .all<EpochLink>();
  return results;
}

export const groupState = (db: D1Database, conversationId: string, userId: string, deviceId: string): D1PreparedStatement =>
  db
    .prepare(
      `SELECT c.epoch,
         EXISTS (
           SELECT 1 FROM conversation_devices g JOIN devices d ON d.id = g.device_id
           WHERE g.conversation_id = c.id AND g.removed = 0 AND d.id = ?3 AND d.user_id = ?4 AND d.admitted_at IS NOT NULL) AS joined,
         ${OUTDATED}
       FROM conversations c WHERE c.id = ?1`,
    )
    .bind(conversationId, Date.now(), deviceId, userId);
