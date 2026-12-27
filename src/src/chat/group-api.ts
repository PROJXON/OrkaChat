import type { Deps } from "../auth/config";
import { signedPayload } from "./devices";
import { createGroup, MAX_MEMBERS, membersOf } from "./groups";
import { readLinks, saveLink } from "./keys";
import { conversationOf, type GroupChange, isTooFast, tell } from "./objects";
import { countOf, fail, isBase64, isCount, isId, isUuid, readJson } from "./request";
import { getConversation } from "./conversations";

const MAX_NAME_CHARS = 80;
const MAX_LINK_BYTES = 256 * 1024;

const isIdList = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.length < MAX_MEMBERS && v.every(isId) && new Set(v).size === v.length;

export function nameOf(v: unknown): string | null {
  const name = typeof v === "string" ? v.trim() : "";
  return name && name.length <= MAX_NAME_CHARS ? name : null;
}

export async function startGroup(input: Record<string, unknown>, deps: Deps, userId: string): Promise<Response> {
  const { user_ids, full_history } = input;
  const name = nameOf(input.name);
  if (!name || !isIdList(user_ids) || user_ids.includes(userId) || typeof full_history !== "boolean") return fail("invalid");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  const id = await createGroup(deps.db, userId, { name, user_ids, full_history });
  await tell(deps.objects, await membersOf(deps.db, id), { type: "group", conversation_id: id });
  return Response.json({ conversation: await getConversation(deps.db, userId, id) });
}

function parseChange(action: string, input: Record<string, unknown>): GroupChange | null {
  const { user_id, user_ids, members_add } = input;
  if (action === "add") return isIdList(user_ids) ? { type: "add", user_ids } : null;
  if (action === "remove") return isId(user_id) ? { type: "remove", user_id } : null;
  if (action === "hand-over") return isId(user_id) ? { type: "hand_over", user_id } : null;
  const name = nameOf(input.name);
  return name && typeof members_add === "boolean" ? { type: "edit", name, members_add } : null;
}

export async function groupChange(req: Request, deps: Deps, userId: string, conversationId: string, action: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const change = parseChange(action, input);
  if (!change) return fail("invalid");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  const error = await conversationOf(deps.objects, conversationId).changeGroup(conversationId, userId, change);
  return error ? fail(error) : Response.json({});
}

export async function links(url: URL, deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const from = countOf(url.searchParams.get("from"));
  if (from === null) return fail("invalid");
  return Response.json({ links: await readLinks(deps.db, conversationId, userId, from) });
}

export async function link(req: Request, deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const input = await readJson(req, MAX_LINK_BYTES);
  if (input instanceof Response) return input;
  if (!isUuid(input.device_id)) return fail("invalid");
  const payload = await signedPayload(input, "link", input.device_id, deps.db, userId);
  if (payload instanceof Response) return payload;
  const { conversation_id, epoch, data } = payload;
  if (conversation_id !== conversationId || !isCount(epoch) || epoch < 2 || !isBase64(data)) return fail("invalid");
  const current = await saveLink(deps.db, conversationId, userId, { epoch, data });
  if (current === null) return fail("not_found");
  await tell(deps.objects, await membersOf(deps.db, conversationId), { type: "epoch", conversation_id: conversationId, epoch: current });
  return Response.json({});
}
