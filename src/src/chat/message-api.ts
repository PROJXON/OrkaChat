import type { Deps } from "../auth/config";
import { markRead } from "./conversations";
import { parseDraft, parseReaction } from "./drafts";
import { type ChangeResult, conversationOf, type Draft, inboxOf, isTooFast } from "./objects";
import { countOf, fail, isCount, isUuid, readJson } from "./request";
import { announceRead } from "./status";
import { listMembers, readPage } from "./store";

const MAX_IDS = 50;

const changed = (result: ChangeResult): Response => (result.ok ? Response.json({ message: result.message }) : fail(result.error));

async function submit(req: Request, deps: Deps, userId: string, parse: (input: Record<string, unknown>) => Draft | Response, save: (draft: Draft) => Promise<Response>): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const draft = parse(input);
  if (draft instanceof Response) return draft;
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  return save(draft);
}

export const send = (req: Request, deps: Deps, userId: string, isAdmin: boolean, conversationId: string): Promise<Response> =>
  submit(req, deps, userId, parseDraft, async (draft) => changed(await conversationOf(deps.objects, conversationId).send(conversationId, userId, isAdmin, draft)));

export const edit = (req: Request, deps: Deps, userId: string, isAdmin: boolean, conversationId: string, messageId: string): Promise<Response> =>
  submit(
    req,
    deps,
    userId,
    (input) => parseDraft({ ...input, id: messageId }),
    async (draft) => changed(await conversationOf(deps.objects, conversationId).edit(conversationId, userId, isAdmin, draft)),
  );

export const react = (req: Request, deps: Deps, userId: string, conversationId: string, messageId: string): Promise<Response> =>
  submit(
    req,
    deps,
    userId,
    (input) => parseReaction(messageId, input),
    async (draft) => changed(await conversationOf(deps.objects, conversationId).react(conversationId, userId, draft)),
  );

export const remove = async (deps: Deps, userId: string, isAdmin: boolean, conversationId: string, messageId: string): Promise<Response> =>
  changed(await conversationOf(deps.objects, conversationId).remove(conversationId, userId, isAdmin, messageId));

export async function people(deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const members = await listMembers(deps.db, conversationId, userId);
  return members.length ? Response.json({ people: members }) : fail("not_found");
}

export async function messages(url: URL, deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const ids = url.searchParams.get("ids")?.split(",");
  if (ids) {
    if (ids.length > MAX_IDS || !ids.every(isUuid)) return fail("invalid");
    const found = await readPage(deps.db, conversationId, userId, { ids });
    return found ? Response.json(found) : fail("not_found");
  }
  const after = url.searchParams.get("after");
  const seq = countOf(after ?? url.searchParams.get("before"), Number.MAX_SAFE_INTEGER);
  if (seq === null) return fail("invalid");
  const page = await readPage(deps.db, conversationId, userId, after === null ? { before: seq } : { after: seq });
  return page ? Response.json(page) : fail("not_found");
}

export async function read(req: Request, deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const { seq } = input;
  if (!isCount(seq)) return fail("invalid");
  const marked = await markRead(deps.db, conversationId, userId, seq);
  if (!marked) return fail("not_found");
  const { was, state } = marked;
  await inboxOf(deps.objects, userId)
    .deliver({ type: "read", conversation_id: conversationId, ...state })
    .catch((err: unknown) => console.error("live delivery failed:", err));
  await announceRead(deps, userId, conversationId, was, state.read_seq).catch((err: unknown) => console.error("could not send a read receipt:", err));
  return Response.json(state);
}
