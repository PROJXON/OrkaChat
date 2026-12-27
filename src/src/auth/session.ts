import { isUuid } from "../chat/request";
import { getPerson, type Person } from "../people";
import type { Config, Deps } from "./config";
import { type Claims, TokenError, verifyAccessToken } from "./token";

const REFRESH_MAX_AGE = 12 * 60 * 60;

export interface TokenReply {
  access_token: string;
  refresh_token: string;
  id_token?: string;
  expires_in: number;
}

export type Role = "owner" | "admin" | "member";

export const OWNER_GROUP = "OrkaChat-Owner";
export const ADMIN_GROUP = "OrkaChat-Admin";
export const DEV_GROUP = "OrkaChat-Dev";

export const canAdmin = (role: Role): boolean => role !== "member";

interface Authed {
  person: Person;
  role: Role;
  docs: boolean;
  sessionId: string;
  setCookies: string[];
}

type Gate = "signed_out" | "inactive" | "suspended" | "unavailable";

export const cookieNames = (secure: boolean) => {
  const p = secure ? "__Host-" : "";
  return { access: `${p}oc_at`, refresh: `${p}oc_rt`, pass: `${p}oc_pass`, oauth: `${p}oc_oauth`, stepUp: `${p}oc_stepup` };
};

export function readCookies(req: Request): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return out;
}

export const setCookie = (name: string, value: string, maxAge: number, secure: boolean): string =>
  `${name}=${value}; HttpOnly; ${secure ? "Secure; " : ""}SameSite=Lax; Path=/; Max-Age=${maxAge}`;

function isTokenReply(v: unknown): v is TokenReply {
  const t = v as TokenReply;
  return !!t && typeof t.access_token === "string" && typeof t.refresh_token === "string" && typeof t.expires_in === "number";
}

export async function tokenRequest(deps: Deps, params: Record<string, string>): Promise<{ status: number; tokens: TokenReply | null }> {
  const res = await deps.fetch(`${deps.cfg.issuer}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...params, client_id: deps.cfg.clientId }),
  });
  if (!res.ok) {
    console.error("token request failed:", res.status);
    return { status: res.status, tokens: null };
  }
  const body: unknown = await res.json().catch(() => null);
  return { status: res.status, tokens: isTokenReply(body) ? body : null };
}

function tokenCookies(cfg: Config, t: TokenReply): string[] {
  const n = cookieNames(cfg.secure);
  return [setCookie(n.access, t.access_token, t.expires_in, cfg.secure), setCookie(n.refresh, t.refresh_token, t.refresh_token ? REFRESH_MAX_AGE : 0, cfg.secure)];
}

export const passCookie =(cfg: Config, handle: string): string => setCookie(cookieNames(cfg.secure).pass, handle, handle ? REFRESH_MAX_AGE : 0, cfg.secure);

const NO_TOKENS: TokenReply = { access_token: "", refresh_token: "", expires_in: 0 };

export const signInWithTokens = (cfg: Config, t: TokenReply): string[] => [...tokenCookies(cfg, t), passCookie(cfg, "")];
export const signInWithPass = (cfg: Config, handle: string): string[] => [...tokenCookies(cfg, NO_TOKENS), passCookie(cfg, handle)];
export const clearSession = (cfg: Config): string[] => signInWithPass(cfg, "");

async function checked(deps: Deps, token: string): Promise<Claims | null> {
  try {
    return await verifyAccessToken(token, deps.cfg, deps.jwks);
  } catch (err) {
    if (err instanceof TokenError) return null;
    throw err;
  }
}

interface TokenSession {
  claims: Claims;
  accessToken: string;
  setCookies: string[];
}

export async function tokenSession(req: Request, deps: Deps): Promise<TokenSession | null> {
  const n = cookieNames(deps.cfg.secure);
  const cookies = readCookies(req);
  const access = cookies.get(n.access);
  if (access) {
    const claims = await checked(deps, access);
    if (claims) return { claims, accessToken: access, setCookies: [] };
  }
  const refresh = cookies.get(n.refresh);
  if (!refresh) return null;
  const { status, tokens } = await tokenRequest(deps, { grant_type: "refresh_token", refresh_token: refresh });
  if (status === 429 || status >= 500) throw new Error(`OrkaAuth can't renew a session right now: ${status}`);
  if (!tokens) return null;
  const claims = await checked(deps, tokens.access_token);
  return claims ? { claims, accessToken: tokens.access_token, setCookies: tokenCookies(deps.cfg, tokens) } : null;
}

interface LiveSession {
  sub: string;
  groups: string[];
  session_id: string;
}

async function askSession(deps: Deps, path: "session" | "chat-session", credential: string): Promise<LiveSession | "ended" | "unknown"> {
  try {
    const res = await deps.fetch(`${deps.cfg.adminApi}/${path}`, { headers: { authorization: `Bearer ${credential}` } });
    if (res.status === 401 || res.status === 403) return "ended";
    const session = res.status === 200 ? ((await res.json()) as LiveSession | null) : null;
    if (session && typeof session.sub === "string" && isUuid(session.session_id) && Array.isArray(session.groups)) return session;
    console.error("OrkaAuth couldn't check a session:", res.status);
    return "unknown";
  } catch (err) {
    console.error("OrkaAuth couldn't check a session:", err);
    return "unknown";
  }
}

export const passSession = (deps: Deps, handle: string) => askSession(deps, "chat-session", handle);

const roleOf = (groups: string[]): Role => (groups.includes(OWNER_GROUP) ? "owner" : groups.includes(ADMIN_GROUP) ? "admin" : "member");

const canReadDocs = (groups: string[]): boolean => canAdmin(roleOf(groups)) || groups.includes(DEV_GROUP);

const MAX_HOLDERS = 1000;
const holders = new Map<string, string>();

function remember(handle: string, sub: string): void {
  if (holders.size >= MAX_HOLDERS && !holders.has(handle)) holders.clear();
  holders.set(handle, sub);
}

export function startEarly<T>(work: Promise<T>): Promise<T> {
  work.catch(() => undefined);
  return work;
}

async function admit(deps: Deps, expected: string | null, asking: Promise<LiveSession | "ended" | "unknown">, setCookies: string[]): Promise<Authed | Gate> {
  const early = expected === null ? null : startEarly(getPerson(deps.db, expected));
  const live = await asking;
  if (live === "ended") return "signed_out";
  if (live === "unknown") return "unavailable";
  if (!live.groups.length) return "inactive";
  const person = await (early && live.sub === expected ? early : getPerson(deps.db, live.sub));
  if (!person?.active) return "inactive";
  return person.suspended_at === null ? { person, role: roleOf(live.groups), docs: canReadDocs(live.groups), sessionId: live.session_id, setCookies } : "suspended";
}

export interface Check {
  expected: string | null;
  result: Promise<Authed | Gate>;
  setCookies: string[];
}

async function checkToken(req: Request, deps: Deps): Promise<Check> {
  const session = await tokenSession(req, deps);
  if (!session) return { expected: null, result: Promise.resolve("signed_out"), setCookies: [] };
  const { sub } = session.claims;
  const { setCookies } = session;
  return { expected: sub, result: admit(deps, sub, askSession(deps, "session", session.accessToken), setCookies), setCookies };
}

async function checkPass(req: Request, deps: Deps, handle: string, expected: string | null): Promise<Authed | Gate> {
  const asking = passSession(deps, handle).then((live) => {
    if (typeof live === "object") remember(handle, live.sub);
    else if (live === "ended") holders.delete(handle);
    return live;
  });
  const result = await admit(deps, expected, asking, []);
  return result === "signed_out" ? (await checkToken(req, deps)).result : result;
}

export async function startCheck(req: Request, deps: Deps): Promise<Check> {
  const handle = readCookies(req).get(cookieNames(deps.cfg.secure).pass);
  if (!handle) return checkToken(req, deps);
  const expected = holders.get(handle) ?? null;
  return { expected, result: checkPass(req, deps, handle, expected), setCookies: [] };
}

export const authorizeUser = async (req: Request, deps: Deps): Promise<Authed | Gate> => (await startCheck(req, deps)).result;
