import type { Deps } from "../auth/config";
import { sameOrigin } from "../auth/oauth";
import { canAdmin, type Check, type Role, startCheck, startEarly } from "../auth/session";
import { getPerson, listPeople, syncPeople } from "../people";
import { failure } from "../route";
import { saveHidden, saveLevel } from "./alerts";
import { channelApi } from "./channel-api";
import { deleteChat, saveNickname } from "./chat-removal";
import { listConversations, startDirect } from "./conversations";
import { listDevices, listKeys, removeDevice } from "./devices";
import { driveApi } from "./drive-folders";
import { filesApi } from "./files";
import { groupChange, link, links, startGroup } from "./group-api";
import { historyApi, readHistory } from "./history";
import { addDevice, claim, commit, commits } from "./key-api";
import { edit, messages, people, react, read, remove, send } from "./message-api";
import { conversationOf, inboxOf, isTooFast } from "./objects";
import { isAdminPath, reportsApi } from "./reports";
import { fail, isUuid, readJson } from "./request";
import { dismissWarning, isWarned, report, saveBlock } from "./safety";
import { searchApi } from "./search";
import { reads, statusApi, statusOf, typing } from "./status";
import { groupsIn, ownGroups } from "./store";
import { readSwitches, switchEncryption } from "./switches";

const PATH = /^\/api\/conversations\/([0-9a-f-]{36})\/([a-z-]+)(?:\/([0-9a-f-]{36}))?$/;
const ROLE_FREE_READS = /^\/api\/(?:people|keys|devices|conversations\/[0-9a-f-]{36}\/(?:messages|reads|people|commits|history|links|switches))$/;

interface Call {
  req: Request;
  url: URL;
  deps: Deps;
  userId: string;
  isAdmin: boolean;
  id: string;
}

const CHAT_ROUTES = new Map<string, (call: Call) => Promise<Response>>([
  ["GET messages", ({ url, deps, userId, id }) => messages(url, deps, userId, id)],
  ["POST messages", ({ req, deps, userId, isAdmin, id }) => send(req, deps, userId, isAdmin, id)],
  ["POST read", ({ req, deps, userId, id }) => read(req, deps, userId, id)],
  ["GET reads", ({ deps, userId, id }) => reads(deps, userId, id)],
  ["POST typing", ({ deps, userId, id }) => typing(deps, userId, id)],
  ["GET people", ({ deps, userId, id }) => people(deps, userId, id)],
  ["GET org-groups", async ({ deps, userId, id }) => Response.json({ groups: await groupsIn(deps.db, id, userId) })],
  ["POST packages", ({ req, deps, userId, id }) => claim(req, deps, userId, id)],
  ["GET commits", ({ url, deps, userId, id }) => commits(url, deps, userId, id)],
  ["POST commits", ({ req, deps, userId, id }) => commit(req, deps, userId, id)],
  ["GET history", ({ url, deps, userId, id }) => readHistory(url, deps, userId, id)],
  ["GET links", ({ url, deps, userId, id }) => links(url, deps, userId, id)],
  ["POST links", ({ req, deps, userId, id }) => link(req, deps, userId, id)],
  ["GET switches", ({ deps, userId, id }) => readSwitches(deps, userId, id)],
  ["POST ask", ({ req, deps, userId, isAdmin, id }) => switchEncryption(req, deps, userId, isAdmin, id, "ask")],
  ["POST switch", ({ req, deps, userId, isAdmin, id }) => switchEncryption(req, deps, userId, isAdmin, id, "switch")],
  ["POST decline", ({ req, deps, userId, isAdmin, id }) => switchEncryption(req, deps, userId, isAdmin, id, "decline")],
  ["POST add", ({ req, deps, userId, id }) => groupChange(req, deps, userId, id, "add")],
  ["POST remove", ({ req, deps, userId, id }) => groupChange(req, deps, userId, id, "remove")],
  ["POST hand-over", ({ req, deps, userId, id }) => groupChange(req, deps, userId, id, "hand-over")],
  ["POST edit", ({ req, deps, userId, id }) => groupChange(req, deps, userId, id, "edit")],
  ["POST alerts", ({ req, deps, userId, id }) => saveLevel(req, deps, userId, id)],
  ["POST hide", ({ req, deps, userId, id }) => saveHidden(req, deps, userId, id)],
  ["POST nickname", ({ req, deps, userId, id }) => saveNickname(req, deps, userId, id)],
  ["POST delete", ({ deps, userId, isAdmin, id }) => deleteChat(deps, userId, isAdmin, id)],
  ["POST report", ({ req, deps, userId, id }) => report(req, deps, userId, id)],
  ["POST block", ({ req, deps, userId, id }) => saveBlock(req, deps, userId, id)],
]);

const ITEM_ROUTES = new Map<string, (call: Call, itemId: string) => Promise<Response>>([
  ["PUT messages", ({ req, deps, userId, isAdmin, id }, messageId) => edit(req, deps, userId, isAdmin, id, messageId)],
  ["DELETE messages", ({ deps, userId, isAdmin, id }, messageId) => remove(deps, userId, isAdmin, id, messageId)],
  ["POST reactions", ({ req, deps, userId, id }, messageId) => react(req, deps, userId, id, messageId)],
  ["GET files", ({ req, deps, userId, isAdmin, id }, fileId) => filesApi(req, deps, userId, isAdmin, id, fileId)],
  ["PUT files", ({ req, deps, userId, isAdmin, id }, fileId) => filesApi(req, deps, userId, isAdmin, id, fileId)],
]);

async function start(req: Request, deps: Deps, userId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  if ("name" in input) return startGroup(input, deps, userId);
  const otherId = input.user_id;
  if (typeof otherId !== "string" || otherId === userId) return fail("invalid");
  if (!(await getPerson(deps.db, otherId))?.active) return fail("not_found");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  const conversation = await startDirect(deps.db, userId, otherId);
  if (!conversation.encrypted && !conversation.last_seq) await conversationOf(deps.objects, conversation.id).forget();
  return Response.json({ conversation });
}

async function syncNow(deps: Deps, userId: string, isAdmin: boolean): Promise<Response> {
  if (!isAdmin) return fail("refused");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  if (!(await syncPeople(deps))) return fail("unavailable");
  return Response.json({ count: (await listPeople(deps.db, "")).length });
}

async function overview(deps: Deps, userId: string, isAdmin: boolean | Promise<boolean>): Promise<Response> {
  const [conversations, status, warned, org_groups, is_admin] = await Promise.all([listConversations(deps.db, userId), statusOf(deps.db, userId), isWarned(deps.db, userId), ownGroups(deps.db, userId), isAdmin]);
  return Response.json({ conversations, is_admin, status, warned, org_groups });
}

async function live(req: Request, deps: Deps, userId: string, sessionId: string): Promise<Response> {
  if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    await inboxOf(deps.objects, userId).isOnline();
    return fail("upgrade_required");
  }
  if (!sameOrigin(req, deps)) return fail("refused");
  return inboxOf(deps.objects, userId).fetch(`https://inbox/?${new URLSearchParams({ user: userId, session: sessionId })}`, { headers: { upgrade: "websocket" } });
}

async function answer(req: Request, deps: Deps, userId: string, role: Role, sessionId: string): Promise<Response> {
  const url = new URL(req.url);
  const { pathname } = url;
  const isAdmin = canAdmin(role);
  switch (`${req.method} ${pathname}`) {
    case "GET /api/live":
      return live(req, deps, userId, sessionId);
    case "GET /api/people":
      return Response.json({ people: await listPeople(deps.db, userId) });
    case "POST /api/people/sync":
      return syncNow(deps, userId, isAdmin);
    case "GET /api/keys":
      return listKeys(deps.db, userId);
    case "GET /api/devices":
      return listDevices(deps.db, userId);
    case "POST /api/devices":
      return addDevice(req, deps, userId);
    case "POST /api/devices/remove":
      return removeDevice(req, deps, userId);
    case "POST /api/search":
      return searchApi(req, deps, userId);
    case "POST /api/warning/seen":
      return dismissWarning(deps, userId);
    case "GET /api/conversations":
      return overview(deps, userId, isAdmin);
    case "POST /api/conversations":
      return start(req, deps, userId);
  }
  if (pathname === "/api/status") return statusApi(req, deps, userId);
  if (pathname === "/api/history" || pathname.startsWith("/api/history/")) return historyApi(req, url, deps, userId);
  if (pathname === "/api/channels" || pathname.startsWith("/api/channels/")) return channelApi(req, url, deps, userId, isAdmin);
  if (pathname.startsWith("/api/drive/")) return driveApi(req, url, deps, userId, isAdmin);
  if (isAdminPath(pathname)) return reportsApi(req, url, deps, userId, role);
  const [, id, part, itemId] = PATH.exec(pathname) ?? [];
  if (!isUuid(id) || !part) return fail("not_found");
  const call = { req, url, deps, userId, isAdmin, id };
  const route = `${req.method} ${part}`;
  return (await (itemId ? ITEM_ROUTES.get(route)?.(call, itemId) : CHAT_ROUTES.get(route)?.(call))) ?? fail("not_found");
}

function readEarly(req: Request, deps: Deps, userId: string, result: Check["result"]): Promise<Response> | null {
  if (req.method !== "GET") return null;
  const { pathname } = new URL(req.url);
  if (pathname === "/api/conversations") return startEarly(overview(deps, userId, result.then((authed) => typeof authed !== "string" && canAdmin(authed.role))));
  return ROLE_FREE_READS.test(pathname) ? startEarly(answer(req, deps, userId, "member", "")) : null;
}

async function respond(req: Request, deps: Deps, { expected, result, setCookies }: Check): Promise<Response> {
  const early = expected === null ? null : readEarly(req, deps, expected, result);
  const authed = await result;
  if (typeof authed === "string") return fail(authed);
  const { id } = authed.person;
  const pageUser = req.headers.get("x-chat-user");
  const isOther = pageUser !== null && pageUser !== id;
  const res = isOther ? fail("signed_out") : await (early && id === expected ? early : answer(req, deps, id, authed.role, authed.sessionId));
  return authed.setCookies === setCookies ? res : withCookies(res, authed.setCookies);
}

function withCookies(res: Response, cookies: string[]): Response {
  const out = new Response(res.body, { status: res.status, headers: res.headers, webSocket: res.webSocket });
  for (const c of cookies) out.headers.append("set-cookie", c);
  return out;
}

export async function api(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== "GET" && !sameOrigin(req, deps)) return fail("refused");
  const check = await startCheck(req, deps);
  const res = await respond(req, deps, check).catch((err: unknown) => failure(req, err));
  return withCookies(res, check.setCookies);
}
