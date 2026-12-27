import type { Deps } from "../auth/config";
import { deviceName, signedPayload } from "./devices";
import { claimPackages, type NewPackage, readCommits, saveDevice } from "./keys";
import { conversationOf, isTooFast } from "./objects";
import { countOf, fail, isBase64, isCount, isUuid, isUuidList, readJson } from "./request";

const MAX_COMMIT_BYTES = 2 * 1024 * 1024;
const MAX_PACKAGE_CHARS = 4096;
const MAX_PACKAGES = 50;
const MAX_DEVICES = 5000;
const PACKAGE_LIFETIME_MS = 84 * 24 * 60 * 60 * 1000;

function isPackage(value: unknown): value is NewPackage {
  if (!value || typeof value !== "object") return false;
  const { data, last_resort, expires_at } = value as Record<string, unknown>;
  return isBase64(data) && data.length <= MAX_PACKAGE_CHARS && typeof last_resort === "boolean" && isCount(expires_at) && expires_at <= Date.now() + PACKAGE_LIFETIME_MS;
}

export async function addDevice(req: Request, deps: Deps, userId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const { id, public_key, packages } = input;
  if (!isUuid(id) || !isBase64(public_key) || public_key.length !== 44) return fail("invalid");
  if (!Array.isArray(packages) || packages.length > MAX_PACKAGES || !packages.every(isPackage)) return fail("invalid");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  const stock = await saveDevice(deps.db, userId, deviceName(req.headers.get("user-agent") ?? ""), { id, public_key, packages });
  return stock ? Response.json(stock) : fail("id_taken");
}

export async function claim(req: Request, deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  if (!isUuid(input.device_id)) return fail("invalid");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  const claimed = await claimPackages(deps.db, conversationId, userId, input.device_id);
  return claimed ? Response.json(claimed) : fail("not_found");
}

export async function commits(url: URL, deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const after = countOf(url.searchParams.get("after"), 0);
  if (after === null) return fail("invalid");
  const page = await readCommits(deps.db, conversationId, userId, after, url.searchParams.has("joining"));
  return page ? Response.json(page) : fail("not_found");
}

export async function commit(req: Request, deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const input = await readJson(req, MAX_COMMIT_BYTES);
  if (input instanceof Response) return input;
  const { device_id } = input;
  if (!isUuid(device_id)) return fail("invalid");
  const payload = await signedPayload(input, "commit", device_id, deps.db, userId);
  if (payload instanceof Response) return payload;
  const { conversation_id, epoch, commit: data, welcome, group_info, added, removed } = payload;
  if (conversation_id !== conversationId || !isCount(epoch) || !isBase64(data) || !isBase64(group_info)) return fail("invalid");
  if ((welcome !== null && !isBase64(welcome)) || !isUuidList(added, MAX_DEVICES) || !isUuidList(removed, MAX_DEVICES)) return fail("invalid");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  const result = await conversationOf(deps.objects, conversationId).commit(conversationId, userId, { device_id, epoch, commit: data, welcome, group_info, added, removed });
  return result.ok ? Response.json({ epoch: result.epoch }) : fail(result.error);
}
