import type { Deps } from "../auth/config";
import { type DriveSettings, FOLDER_TYPE, openDrive } from "./drive";
import { CALLS_PER_RUN, type ChatObjects, conversationOf, groupsOf } from "./objects";

const MAX_CHANGES = 10;
const MAX_CALLS = 40;
const FOLDERS_PER_LIST = 50;
const MAX_FAILURES = 3;

type Drive = ReturnType<typeof openDrive>;

interface Access {
  user_id: string;
  email: string;
  permission_id: string | null;
  fits: number;
}

async function each<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  let failures = 0;
  for (const item of items) {
    try {
      await work(item);
    } catch (err) {
      console.error("could not change access to a chat's Drive folder:", err);
      if (++failures === MAX_FAILURES) return;
    }
  }
}

async function dropDirectAccess(drive: Drive, id: string): Promise<void> {
  const found = await drive.permissions(id);
  await each(found.filter((p) => p.direct), (p) => drive.unshare(id, p.id));
}

async function removeStrays(db: D1Database, drive: Drive, conversationId: string, folder: string): Promise<void> {
  const { results } = await db.prepare("SELECT permission_id FROM folder_access WHERE conversation_id = ? AND permission_id IS NOT NULL").bind(conversationId).all<{ permission_id: string }>();
  const known = new Set(results.map((r) => r.permission_id));
  const direct = (await drive.permissions(folder)).filter((p) => p.direct);
  const right = direct.filter((p) => known.has(p.id) && p.role === "writer");
  await each(direct.filter((p) => !right.includes(p)), (p) => drive.unshare(folder, p.id));
  await db
    .prepare("DELETE FROM folder_access WHERE conversation_id = ? AND (permission_id IS NULL OR permission_id NOT IN (SELECT value FROM json_each(?)))")
    .bind(conversationId, JSON.stringify(right.map((p) => p.id)))
    .run();

  const folders = [folder];
  while (folders.length) {
    const parents = folders.splice(0, FOLDERS_PER_LIST).map((id) => `'${id}' in parents`);
    const children = await drive.list(`(${parents.join(" or ")}) and trashed = false`);
    folders.push(...children.filter((c) => c.mimeType === FOLDER_TYPE).map((c) => c.id));
    await each(children.filter((c) => c.hasAugmentedPermissions), (c) => dropDirectAccess(drive, c.id));
  }
}

const folderOf = (db: D1Database, conversationId: string): Promise<string | null> =>
  db.prepare("SELECT drive_id FROM chat_folders WHERE conversation_id = ? AND encrypted = 0").bind(conversationId).first<string>("drive_id");

export async function checkFolder(db: D1Database, settings: DriveSettings, conversationId: string): Promise<void> {
  const folder = await folderOf(db, conversationId);
  if (folder) await removeStrays(db, openDrive(settings, MAX_CALLS), conversationId, folder);
}

export async function shareFolder(db: D1Database, settings: DriveSettings, conversationId: string): Promise<{ changed: string[]; hasMore: boolean }> {
  const folder = await folderOf(db, conversationId);
  if (!folder) return { changed: [], hasMore: false };
  const drive = openDrive(settings);

  const [access, members] = (await db.batch([
    db
      .prepare(
        `SELECT a.user_id, a.email, a.permission_id,
           EXISTS (SELECT 1 FROM folder_members w WHERE w.conversation_id = a.conversation_id AND w.user_id = a.user_id AND w.email = a.email) AS fits
         FROM folder_access a WHERE a.conversation_id = ? ORDER BY random()`,
      )
      .bind(conversationId),
    db.prepare("SELECT user_id, email FROM folder_members WHERE conversation_id = ? ORDER BY random()").bind(conversationId),
  ])) as [D1Result<Access>, D1Result<Pick<Access, "user_id" | "email">>];
  const kept = access.results.filter((a) => a.fits);
  const inUse = new Set(kept.map((a) => a.permission_id));
  const changed = new Set<string>();

  const leaving = access.results.filter((a) => !a.fits);
  const settled = new Set(kept.map((a) => a.user_id));
  const missing = members.results.filter((m) => !settled.has(m.user_id));
  const removals = leaving.slice(0, MAX_CHANGES);
  let done = 0;

  await each(removals, async ({ user_id, permission_id }) => {
    if (permission_id && !inUse.has(permission_id)) await drive.unshare(folder, permission_id);
    await db.prepare("DELETE FROM folder_access WHERE conversation_id = ? AND user_id = ?").bind(conversationId, user_id).run();
    changed.add(user_id);
    done++;
  });

  await each(missing.slice(0, MAX_CHANGES - removals.length), async ({ user_id, email }) => {
    const permission = await drive.share(folder, email);
    await db
      .prepare("INSERT OR REPLACE INTO folder_access (conversation_id, user_id, email, permission_id) VALUES (?, ?, ?, ?)")
      .bind(conversationId, user_id, email, permission)
      .run();
    if (permission) changed.add(user_id);
    done++;
  });
  return { changed: [...changed], hasMore: done > 0 && leaving.length + missing.length > MAX_CHANGES };
}

export const updateAccess = (objects: ChatObjects, conversationId: string, left: string[] = []): Promise<void> =>
  conversationOf(objects, conversationId)
    .shareSoon(conversationId, left)
    .catch((err: unknown) => console.error("could not update a chat's Drive access:", err));

export async function checkAccess({ db, objects }: Deps, isFull: boolean): Promise<void> {
  const { results } = await db
    .prepare(
      isFull
        ? "SELECT conversation_id FROM chat_folders WHERE encrypted = 0 ORDER BY random()"
        : `SELECT conversation_id FROM (SELECT conversation_id, user_id, email FROM folder_access EXCEPT SELECT conversation_id, user_id, email FROM folder_members)
           UNION SELECT conversation_id FROM (SELECT conversation_id, user_id, email FROM folder_members EXCEPT SELECT conversation_id, user_id, email FROM folder_access)`,
    )
    .all<{ conversation_id: string }>();
  await shareChats(
    objects,
    results.map((r) => r.conversation_id),
    isFull,
  );
}

export async function shareChats(objects: ChatObjects, ids: string[], isFull: boolean): Promise<void> {
  const calls =
    ids.length <= CALLS_PER_RUN
      ? ids.map((id) => () => conversationOf(objects, id).share(id, isFull))
      : groupsOf(ids).map(([first, group]) => () => conversationOf(objects, first).shareAll(group, isFull));
  for (const call of calls) {
    try {
      await call();
    } catch (err) {
      console.error("could not check a chat's Drive access:", err);
    }
  }
}
