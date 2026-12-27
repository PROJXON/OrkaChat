import type { Deps } from "./auth/config";
import { dropMisfits, type Rule } from "./chat/channels";
import { dropInactive } from "./chat/groups";
import { forgetChats } from "./chat/objects";

const TRAIT_BATCH = 5000;
const MIN_LOSS = 5;

export interface Person {
  id: string;
  orkahr_id: string | null;
  email: string;
  name: string;
  photo_url: string | null;
  active: number;
}

type Listed = Omit<Person, "active">;
type Trait = [userId: string, kind: Rule["kind"], value: string];

interface Fetched {
  people: Listed[];
  traits: Map<string, Trait[]>;
}

const COLUMNS = "id, orkahr_id, email, name, photo_url, active";

export const getPerson = (db: D1Database, id: string): Promise<(Person & { suspended_at: number | null }) | null> =>
  db.prepare(`SELECT ${COLUMNS}, suspended_at FROM users WHERE id = ?`).bind(id).first<Person & { suspended_at: number | null }>();

export async function listPeople(db: D1Database, exceptId: string): Promise<Pick<Person, "id" | "name" | "email">[]> {
  const { results } = await db.prepare("SELECT id, name, email FROM users WHERE active = 1 AND id <> ? ORDER BY name COLLATE NOCASE").bind(exceptId).all<Pick<Person, "id" | "name" | "email">>();
  return results;
}

function parseListed(v: unknown): Listed | null {
  const p = (v ?? {}) as { id?: unknown; email?: unknown; name?: unknown; photoUrl?: unknown; orkahrId?: unknown };
  if (typeof p.id !== "string" || !p.id || typeof p.email !== "string") return null;
  return {
    id: p.id,
    orkahr_id: typeof p.orkahrId === "string" ? p.orkahrId : null,
    email: p.email,
    name: (typeof p.name === "string" && p.name.trim()) || p.email,
    photo_url: typeof p.photoUrl === "string" && p.photoUrl.startsWith("https://") ? p.photoUrl : null,
  };
}

function unlessTooMany<T>(lost: T[], total: number, what: string): T[] {
  if (lost.length < MIN_LOSS || lost.length <= total / 2) return lost;
  console.error(`people sync kept ${what}: OrkaAuth's list is missing ${lost.length} of ${total}`);
  return [];
}

const isTexts =(v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string" && x);

function parseTraits(v: unknown): [string, Trait[]][] {
  const { id, apps, departments, roles } = v as { id: string; apps?: unknown; departments?: unknown; roles?: unknown };
  if (!isTexts(apps) || !isTexts(departments) || !isTexts(roles)) return [];
  const of = (kind: Rule["kind"], values: string[]) => values.map((value): Trait => [id, kind, value]);
  return [[id, [...of("app", apps), ...of("department", departments), ...of("role", roles)]]];
}

async function fetchItems({ cfg, fetch }: Deps, path: string): Promise<{ items: unknown; status: number | string }> {
  const res = await fetch(`${cfg.externalApi}/${path}`, { headers: { authorization: `Bearer ${cfg.peopleKey}` } }).catch(() => null);
  const body = (res?.ok ? await res.json().catch(() => null) : null) as { items?: unknown } | null;
  return { items: body?.items, status: res?.status ?? "OrkaAuth can't be reached" };
}

async function fetchPeople(deps: Deps): Promise<Fetched | null> {
  const { items: listed, status } = await fetchItems(deps, "people");
  const items: unknown[] = Array.isArray(listed) ? listed : [];
  const people = items.map(parseListed);
  if (people.length && people.every((p) => p !== null)) {
    const traits = new Map(items.flatMap(parseTraits));
    if (traits.size < people.length) console.error("OrkaAuth sent no departments, roles or apps for", people.length - traits.size, "people");
    return { people, traits };
  }
  console.error("people sync failed:", status, `${people.length} people`);
  return null;
}

export async function orgGroups(deps: Deps): Promise<string[] | null> {
  const { items, status } = await fetchItems(deps, "org-groups");
  if (isTexts(items)) return items;
  console.error("could not load org groups:", status);
  return null;
}

export async function syncPeople(deps: Deps): Promise<boolean> {
  const fetched = await fetchPeople(deps);
  if (!fetched) return false;
  await forgetChatsOf(deps, await savePeople(deps, fetched.people));
  await saveTraits(deps.db, fetched.traits);
  await dropInactive(deps);
  await dropMisfits(deps);
  return true;
}

async function saveTraits(db: D1Database, traits: Fetched["traits"]): Promise<void> {
  const { results } = await db.prepare("SELECT user_id, kind, value FROM traits").all<{ user_id: string; kind: Rule["kind"]; value: string }>();
  const stored = new Set(results.filter((t) => traits.has(t.user_id)).map((t) => JSON.stringify([t.user_id, t.kind, t.value])));
  const wanted = new Set([...traits.values()].flat().map((t) => JSON.stringify(t)));
  const save = async (sql: string, rows: string[]) => {
    for (let i = 0; i < rows.length; i += TRAIT_BATCH) await db.prepare(sql).bind(`[${rows.slice(i, i + TRAIT_BATCH).join(",")}]`).run();
  };
  await save(
    "INSERT OR IGNORE INTO traits (user_id, kind, value) SELECT value ->> 0, value ->> 1, value ->> 2 FROM json_each(?)",
    [...wanted].filter((t) => !stored.has(t)),
  );
  await save(
    "DELETE FROM traits WHERE (user_id, kind, value) IN (SELECT value ->> 0, value ->> 1, value ->> 2 FROM json_each(?))",
    unlessTooMany([...stored].filter((t) => !wanted.has(t)), stored.size, "old departments, roles and apps"),
  );
}

async function forgetChatsOf({ db, objects }: Deps, userIds: string[]): Promise<void> {
  if (!userIds.length) return;
  const { results } = await db.prepare("SELECT DISTINCT conversation_id AS id FROM members WHERE user_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(userIds)).all<{ id: string }>();
  await forgetChats(
    objects,
    results.map((r) => r.id),
  );
}

async function savePeople(deps: Deps, people: Listed[]): Promise<string[]> {
  const { results } = await deps.db.prepare(`SELECT ${COLUMNS} FROM users`).all<Person>();
  const stored = new Map(results.map((p) => [p.id, p]));
  const changed = people.filter((p) => {
    const old = stored.get(p.id);
    return !old?.active || (Object.keys(p) as (keyof Listed)[]).some((k) => p[k] !== old[k]);
  });
  const listed = new Set(people.map((p) => p.id));
  const active = results.filter((p) => p.active);
  const gone = unlessTooMany(active.filter((p) => !listed.has(p.id)).map((p) => p.id), active.length, "missing people");
  if (!changed.length && !gone.length) return [];
  const json = JSON.stringify(changed);
  await deps.db.batch([
    deps.db
      .prepare("UPDATE users SET orkahr_id = NULL WHERE id IN (SELECT value ->> 'id' FROM json_each(?1)) OR orkahr_id IN (SELECT value ->> 'orkahr_id' FROM json_each(?1))")
      .bind(json),
    deps.db
      .prepare(
        `INSERT INTO users (${COLUMNS})
         SELECT value ->> 'id', value ->> 'orkahr_id', value ->> 'email', value ->> 'name', value ->> 'photo_url', 1 FROM json_each(?) WHERE true
         ON CONFLICT (id) DO UPDATE SET orkahr_id = excluded.orkahr_id, email = excluded.email, name = excluded.name, photo_url = excluded.photo_url, active = 1`,
      )
      .bind(json),
    deps.db.prepare("UPDATE users SET active = 0 WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(gone)),
  ]);
  return [...gone, ...changed.filter((p) => stored.get(p.id)?.active === 0).map((p) => p.id)];
}

export async function ensurePerson(deps: Deps, id: string): Promise<"active" | "inactive" | "unavailable"> {
  if ((await getPerson(deps.db, id))?.active) return "active";
  if (!(await syncPeople(deps))) return "unavailable";
  return (await getPerson(deps.db, id))?.active ? "active" : "inactive";
}
