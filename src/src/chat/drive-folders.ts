import type { Deps } from "../auth/config";
import { parseRules } from "./channel-api";
import { fitsRules, logged, type Rule, sameRules } from "./channels";
import { accountOf, type DriveFile, type DriveSettings, FOLDER_TYPE, openDrive } from "./drive";
import { isTooFast } from "./objects";
import { fail, readJson } from "./request";

const SHORTCUT_TYPE = "application/vnd.google-apps.shortcut";
const DRIVE_ID = /^[\w-]{10,100}$/;
const MAX_SUBFOLDERS = 1000;
const PARENTS_PER_QUERY = 50;
const TREE_LASTS_MS = 60 * 1000;
const MAX_CARDS = 20;
const MAX_TEXT_CHARS = 200;
const RESULTS = 20;

type Drive = ReturnType<typeof openDrive>;

interface Folder {
  id: string;
  name: string | null;
  rules: Rule[];
}

const RULES = "(SELECT json_group_array(json_object('kind', kind, 'value', value)) FROM drive_folder_rules WHERE folder_id = f.id) AS rules";

interface Tree {
  sharedDrive?: string;
  ids: string[];
}

const trees = new Map<string, Tree & { until: number }>();

const isDriveId = (v: unknown): v is string => typeof v === "string" && DRIVE_ID.test(v);

const inside = (ids: string[]): string[] => {
  const parts: string[] = [];
  for (let i = 0; i < ids.length; i += PARENTS_PER_QUERY) {
    const parents = ids.slice(i, i + PARENTS_PER_QUERY).map((id) => `'${id}' in parents`);
    parts.push(`trashed = false and (${parents.join(" or ")})`);
  }
  return parts;
};

async function treeOf(drive: Drive, root: string): Promise<Tree> {
  const known = trees.get(root);
  if (known && known.until > Date.now()) return known;
  const top = await drive.find(root);
  if (!top || top.trashed) return { ids: [] };
  const sharedDrive = top.driveId;
  const ids = new Set([root]);
  let level = [root];
  while (level.length && ids.size < MAX_SUBFOLDERS) {
    const found = await Promise.all(inside(level).map((q) => drive.list(`mimeType = '${FOLDER_TYPE}' and ${q}`, sharedDrive)));
    level = [...new Set(found.flat().map((f) => f.id))].filter((id) => !ids.has(id));
    for (const id of level) ids.add(id);
  }
  if (level.length) console.error("a taggable Drive folder has too many subfolders to search in full:", root);
  const tree = { sharedDrive, ids: [...ids] };
  trees.set(root, { ...tree, until: Date.now() + TREE_LASTS_MS });
  return tree;
}

async function treesFor(db: D1Database, drive: Drive, userId: string): Promise<Tree[]> {
  const { results } = await db
    .prepare(`SELECT f.id FROM drive_folders f WHERE ${fitsRules("drive_folder_rules", "folder_id", "f.id", "?1")}`)
    .bind(userId)
    .all<{ id: string }>();
  return Promise.all(results.map(({ id }) => treeOf(drive, id)));
}

const isTaggable = (file: DriveFile, chatDriveId: string): boolean => !file.trashed && file.driveId !== chatDriveId && file.mimeType !== SHORTCUT_TYPE;

const toCard = ({ id, name, mimeType, owners }: DriveFile) => ({ id, name, type: mimeType, owner: owners?.[0]?.displayName ?? null });

async function search({ text }: Record<string, unknown>, { db, cfg }: Deps, userId: string): Promise<Response> {
  if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT_CHARS) return fail("invalid");
  const drive = openDrive(cfg);
  const wanted = text.trim().replace(/[\\']/g, "\\$&");
  const named = `name contains '${wanted}' and mimeType != '${SHORTCUT_TYPE}'`;
  const searched = await treesFor(db, drive, userId);
  const found = await Promise.all(searched.flatMap(({ sharedDrive, ids }) => inside(ids).map((q) => drive.list(`${named} and ${q}`, sharedDrive, RESULTS))));
  const files = [...new Map(found.flat().map((f) => [f.id, f])).values()]
    .filter((f) => isTaggable(f, cfg.driveId))
    .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
  return Response.json({ files: files.slice(0, RESULTS).map(toCard) });
}

async function cards({ ids }: Record<string, unknown>, { db, cfg }: Deps, userId: string): Promise<Response> {
  if (!Array.isArray(ids) || ids.length > MAX_CARDS || !ids.every(isDriveId)) return fail("invalid");
  const drive = openDrive(cfg);
  const folders = new Set((await treesFor(db, drive, userId)).flatMap(({ ids: inTree }) => inTree));
  if (!folders.size) return Response.json({ files: [] });
  const found = await Promise.all([...new Set(ids)].map((id) => drive.find(id)));
  const allowed = found.filter((f) => f !== null).filter((f) => isTaggable(f, cfg.driveId) && (folders.has(f.id) || f.parents?.some((id) => folders.has(id))));
  return Response.json({ files: allowed.map(toCard) });
}

async function listFolders(db: D1Database, settings: DriveSettings): Promise<Response> {
  const { results } = await db.prepare(`SELECT f.id, f.name, ${RULES} FROM drive_folders f`).all<{ id: string; name: string | null; rules: string }>();
  const isReady = !!settings.driveId && !!settings.driveKey;
  const drive = isReady ? openDrive(settings) : null;
  const folders = await Promise.all(
    results.map(async ({ id, name, rules }) => {
      const found = (await drive?.find(id)) ?? null;
      return { id, name: found?.name ?? name, rules: JSON.parse(rules) as Rule[], can_open: !!found && !found.trashed && found.mimeType === FOLDER_TYPE };
    }),
  );
  folders.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  return Response.json({ account: isReady ? accountOf(settings.driveKey).email : null, folders });
}

const readFolder = async (db: D1Database, id: string): Promise<Folder | null> => {
  const found = await db.prepare(`SELECT f.id, f.name, ${RULES} FROM drive_folders f WHERE f.id = ?`).bind(id).first<{ id: string; name: string | null; rules: string }>();
  return found && { ...found, rules: JSON.parse(found.rules) as Rule[] };
};

async function saveFolder(input: Record<string, unknown>, { db, cfg }: Deps, userId: string): Promise<Response> {
  const { id } = input;
  const rules = parseRules(input.rules);
  if (!isDriveId(id) || !rules) return fail("invalid");
  const found = await openDrive(cfg).find(id);
  if (id === cfg.driveId || (found && (found.mimeType !== FOLDER_TYPE || found.driveId === cfg.driveId))) return fail("invalid");
  const old = await readFolder(db, id);
  const name = found?.name ?? old?.name ?? null;
  const changes = [
    db.prepare("INSERT INTO drive_folders (id, name) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name").bind(id, name),
    db.prepare("DELETE FROM drive_folder_rules WHERE folder_id = ?").bind(id),
    db.prepare("INSERT INTO drive_folder_rules (folder_id, kind, value) SELECT ?1, value ->> 'kind', value ->> 'value' FROM json_each(?2)").bind(id, JSON.stringify(rules)),
  ];
  if (!old) changes.push(logged(db, userId, "drive_folder.added", null, { id, name, rules }));
  else if (!sameRules(old.rules, rules)) changes.push(logged(db, userId, "drive_folder.rules_changed", null, { id, name, from: old.rules, to: rules }));
  await db.batch(changes);
  return Response.json({});
}

async function removeFolder({ id }: Record<string, unknown>, { db }: Deps, userId: string): Promise<Response> {
  if (!isDriveId(id)) return fail("invalid");
  const old = await readFolder(db, id);
  if (!old) return fail("not_found");
  await db.batch([
    db.prepare("DELETE FROM drive_folder_rules WHERE folder_id = ?").bind(id),
    db.prepare("DELETE FROM drive_folders WHERE id = ?").bind(id),
    logged(db, userId, "drive_folder.removed", null, { id, name: old.name }),
  ]);
  return Response.json({});
}

const OPEN = new Map([
  ["/api/drive/search", search],
  ["/api/drive/cards", cards],
]);

const ADMIN = new Map([
  ["/api/drive/folders", saveFolder],
  ["/api/drive/folders/remove", removeFolder],
]);

export async function driveApi(req: Request, url: URL, deps: Deps, userId: string, isAdmin: boolean): Promise<Response> {
  try {
    if (req.method === "GET") {
      if (url.pathname !== "/api/drive/folders") return fail("not_found");
      return isAdmin ? await listFolders(deps.db, deps.cfg) : fail("not_yours");
    }
    const work = OPEN.get(url.pathname) ?? ADMIN.get(url.pathname);
    if (req.method !== "POST" || !work) return fail("not_found");
    if (!isAdmin && !OPEN.has(url.pathname)) return fail("not_yours");
    const input = await readJson(req);
    if (input instanceof Response) return input;
    if (await isTooFast(deps.objects, userId)) return fail("too_fast");
    return await work(input, deps, userId);
  } catch (err) {
    console.error("could not use Google Drive:", err);
    return fail("unavailable");
  }
}
