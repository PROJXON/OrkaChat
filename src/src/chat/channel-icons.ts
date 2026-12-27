import type { Deps } from "../auth/config";
import { isMember } from "./access";
import { fits, logged } from "./channels";
import { openDrive } from "./drive";
import { conversationOf, isTooFast } from "./objects";
import { fail, readBytes } from "./request";

const MAX_SIDE = 128;
const MAX_BYTES = 100 * 1024;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const HEADER_BYTES = 24;
const WIDTH_AT = 16;
const HEIGHT_AT = 20;

function isIcon(data: ArrayBuffer): boolean {
  if (data.byteLength < HEADER_BYTES) return false;
  const view = new DataView(data);
  const fitsSide = (at: number) => view.getUint32(at) > 0 && view.getUint32(at) <= MAX_SIDE;
  return PNG.every((byte, i) => view.getUint8(i) === byte) && fitsSide(WIDTH_AT) && fitsSide(HEIGHT_AT);
}

async function show({ db, cfg }: Deps, userId: string, isAdmin: boolean, id: string): Promise<Response> {
  const icon = await db
    .prepare(
      `SELECT c.icon FROM conversations c WHERE c.id = ?1 AND c.kind = 'channel' AND (?3 = 1
         OR ${isMember("c.id", "?2")}
         OR (c.archived_at IS NULL AND ${fits("c.id", "?2")}))`,
    )
    .bind(id, userId, isAdmin ? 1 : 0)
    .first<string | null>("icon");
  if (!icon) return fail("not_found");
  const { body } = await openDrive(cfg).download(icon);
  return new Response(body, { headers: { "content-type": "image/png", "cache-control": "private, max-age=604800, immutable" } });
}

async function save(req: Request, { db, cfg, objects }: Deps, userId: string, id: string): Promise<Response> {
  let data: ArrayBuffer | null = null;
  if (req.method === "PUT") {
    const body = await readBytes(req, MAX_BYTES);
    if (body instanceof Response) return body;
    data = await body.arrayBuffer();
    if (!isIcon(data)) return fail("invalid");
  }
  const old = await db.prepare("SELECT name, icon FROM conversations WHERE id = ? AND kind = 'channel'").bind(id).first<{ name: string; icon: string | null }>();
  if (!old) return fail("not_found");
  if (!data && !old.icon) return Response.json({});
  const drive = openDrive(cfg);
  const icon = data && (await drive.upload(cfg.driveId, `Channel icon ${id}.png`, data, "image/png"));
  try {
    await db.batch([
      db.prepare("UPDATE conversations SET icon = ? WHERE id = ?").bind(icon, id),
      logged(db, userId, icon ? "channel.icon_changed" : "channel.icon_removed", id, { name: old.name }),
    ]);
  } catch (err) {
    if (icon) await drive.remove(icon);
    throw err;
  }
  if (old.icon) await drive.remove(old.icon).catch((err: unknown) => console.error("could not remove an old channel icon:", err));
  await conversationOf(objects, id).announceChange(id);
  return Response.json({});
}

export async function iconApi(req: Request, deps: Deps, userId: string, isAdmin: boolean, id: string): Promise<Response> {
  try {
    if (req.method === "GET") return await show(deps, userId, isAdmin, id);
    if (req.method !== "PUT" && req.method !== "DELETE") return fail("not_found");
    if (!isAdmin) return fail("not_yours");
    if (await isTooFast(deps.objects, userId)) return fail("too_fast");
    return await save(req, deps, userId, id);
  } catch (err) {
    console.error("could not use a channel icon:", err);
    return fail("unavailable");
  }
}
