import type { Deps } from "../auth/config";
import { orgGroups } from "../people";
import { iconApi } from "./channel-icons";
import { archiveChannel, type ChannelError, type ChannelSettings, createChannel, dropMisfits, editChannel, joinChannel, leaveChannel, listChannels, type Rule, RULE_KINDS, ruleOptions } from "./channels";
import { nameOf } from "./group-api";
import { channelMembers, moderate, MODERATION } from "./moderation";
import { conversationOf, isTooFast, tell } from "./objects";
import { fail, isUuid, readJson } from "./request";
import { updateAccess } from "./sharing";

const MAX_RULES = 100;
const MAX_VALUE_CHARS = 200;
const MAX_DESCRIPTION_CHARS = 160;
const ICON = /^\/api\/channels\/([0-9a-f-]{36})\/icon$/;
const PATH = /^\/api\/channels\/([0-9a-f-]{36})\/(edit|archive|join|leave|add|remove|unban|mute|moderator|posting)$/;
const MEMBERS = /^\/api\/channels\/([0-9a-f-]{36})\/members$/;

function isRule(value: unknown): value is Rule {
  const { kind, value: text } = (value ?? {}) as Record<string, unknown>;
  return RULE_KINDS.some((k) => k === kind) && typeof text === "string" && text.length > 0 && text.length <= MAX_VALUE_CHARS;
}

export function parseRules(rules: unknown): Rule[] | null {
  if (!Array.isArray(rules) || rules.length > MAX_RULES || !rules.every(isRule)) return null;
  return [...new Map(rules.map(({ kind, value }) => [`${kind}:${value}`, { kind, value }])).values()];
}

function parseSettings(input: Record<string, unknown>): ChannelSettings | null {
  const name = nameOf(input.name);
  const rules = parseRules(input.rules);
  const description = typeof input.description === "string" ? input.description.trim() : null;
  if (!name || !rules || description === null || description.length > MAX_DESCRIPTION_CHARS) return null;
  return { name, description, rules };
}

async function create(input: Record<string, unknown>, deps: Deps, userId: string): Promise<Response> {
  const settings = parseSettings(input);
  if (!settings || typeof input.full_history !== "boolean") return fail("invalid");
  const id = await createChannel(deps.db, userId, { ...settings, full_history: input.full_history });
  await tell(deps.objects, [userId], { type: "group", conversation_id: id });
  return Response.json({ id });
}

async function manage(action: string, input: Record<string, unknown>, deps: Deps, userId: string, id: string): Promise<Response> {
  let error: ChannelError | null;
  if (action === "archive") {
    if (typeof input.archived !== "boolean") return fail("invalid");
    error = await archiveChannel(deps.db, userId, id, input.archived);
  } else {
    const settings = parseSettings(input);
    if (!settings) return fail("invalid");
    error = await editChannel(deps.db, userId, id, settings);
    if (!error) await dropMisfits(deps, id);
  }
  if (error) return fail(error);
  await conversationOf(deps.objects, id).announceChange(id);
  return Response.json({});
}

async function takePart(action: string, deps: Deps, userId: string, id: string): Promise<Response> {
  if (action === "leave") await leaveChannel(deps.db, id, userId);
  else {
    const error = await joinChannel(deps.db, id, userId);
    if (error) return fail(error);
  }
  await updateAccess(deps.objects, id);
  await tell(deps.objects, [userId], { type: "group", conversation_id: id });
  return Response.json({});
}

async function options(deps: Deps): Promise<Response> {
  const [known, groups] = await Promise.all([ruleOptions(deps.db), orgGroups(deps)]);
  return Response.json({ options: [...known, ...(groups ?? []).map((value): Rule => ({ kind: "department", value }))], has_groups: groups !== null });
}

export async function channelApi(req: Request, url: URL, deps: Deps, userId: string, isAdmin: boolean): Promise<Response> {
  const [, iconId] = ICON.exec(url.pathname) ?? [];
  if (isUuid(iconId)) return iconApi(req, deps, userId, isAdmin, iconId);
  if (req.method === "GET") {
    if (url.pathname === "/api/channels") return Response.json({ channels: await listChannels(deps.db, userId, isAdmin) });
    const [, channelId] = MEMBERS.exec(url.pathname) ?? [];
    if (isUuid(channelId)) return channelMembers(deps, userId, isAdmin, channelId);
    if (url.pathname !== "/api/channels/options") return fail("not_found");
    return isAdmin ? options(deps) : fail("not_yours");
  }
  const [, id, action] = PATH.exec(url.pathname) ?? [];
  const isNew = url.pathname === "/api/channels";
  if (req.method !== "POST" || (!isNew && (!isUuid(id) || !action))) return fail("not_found");
  const isOpen = action === "join" || action === "leave";
  const step = MODERATION.find((m) => m === action);
  if (!isOpen && !step && !isAdmin) return fail("not_yours");
  const input = await readJson(req);
  if (input instanceof Response) return input;
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  if (isNew) return create(input, deps, userId);
  if (step) return moderate(step, input, deps, userId, isAdmin, id!);
  return isOpen ? takePart(action, deps, userId, id!) : manage(action!, input, deps, userId, id!);
}
