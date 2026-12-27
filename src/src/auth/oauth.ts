import { askVerification, confirmDevice } from "../chat/history";
import { isUuid } from "../chat/request";
import { ensurePerson } from "../people";
import { gatePage, html } from "../shell";
import type { Deps } from "./config";
import { authorizeUser, clearSession, cookieNames, readCookies, setCookie, signInWithTokens, type TokenReply, tokenRequest, tokenSession } from "./session";
import { type Claims, TokenError, verifyAccessToken, verifyIdToken } from "./token";

const PENDING_MAX_AGE = 600;
const FAILED = "Sign-in failed. Open OrkaChat again to retry.";
export const NO_ACCESS = "You don't have access to OrkaChat. Ask its admin.";
export const SUSPENDED = "An admin suspended your access to OrkaChat. Contact an OrkaChat admin to get it back.";
export const UNAVAILABLE = "OrkaChat can't check your sign-in right now. Try again in a minute.";

export type Back = "" | "faq" | "docs" | "link";

interface Pending {
  state: string;
  nonce: string;
  verifier: string;
  back: Back;
}

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const random = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

const challengeOf = async (verifier: string): Promise<string> => base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));

function readPending(raw: string | undefined): Pending | null {
  const [state, nonce, verifier, back] = (raw ?? "").split(".");
  return state && nonce && verifier ? { state, nonce, verifier, back: back === "faq" || back === "docs" || back === "link" ? back : "" } : null;
}

const redirectUri = (deps: Deps): string => `${deps.cfg.appUrl}auth/callback`;

export function redirect(location: string, cookies: readonly string[] = []): Response {
  const headers = new Headers({ location });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(null, { status: 303, headers });
}

export async function startLogin(deps: Deps, back: Back = ""): Promise<Response> {
  const { cfg } = deps;
  const pending: Pending = { state: random(), nonce: random(), verifier: random(), back };
  const url = new URL(`${cfg.issuer}/oauth/authorize`);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: cfg.clientId,
    redirect_uri: redirectUri(deps),
    code_challenge: await challengeOf(pending.verifier),
    code_challenge_method: "S256",
    state: pending.state,
    nonce: pending.nonce,
    scope: "openid email",
  }).toString();
  const packed = [pending.state, pending.nonce, pending.verifier, pending.back].join(".");
  return redirect(url.toString(), [setCookie(cookieNames(cfg.secure).oauth, packed, PENDING_MAX_AGE, cfg.secure)]);
}

async function exchange(deps: Deps, code: string, pending: Pending): Promise<{ tokens: TokenReply; claims: Claims } | 401 | 403 | 502> {
  const { status, tokens } = await tokenRequest(deps, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(deps),
    code_verifier: pending.verifier,
  });
  if (status === 403) return 403;
  if (!tokens?.id_token) return 502;
  try {
    const claims = await verifyAccessToken(tokens.access_token, deps.cfg, deps.jwks);
    await verifyIdToken(tokens.id_token, deps.cfg, deps.jwks, { nonce: pending.nonce, sub: claims.sub });
    return { tokens, claims };
  } catch (err) {
    if (!(err instanceof TokenError)) throw err;
    console.error("sign-in failed:", err.message);
    return 401;
  }
}

export async function callback(req: Request, deps: Deps): Promise<Response> {
  const { cfg } = deps;
  const { oauth } = cookieNames(cfg.secure);
  const done = setCookie(oauth, "", 0, cfg.secure);
  const pending = readPending(readCookies(req).get(oauth));
  const params = new URL(req.url).searchParams;
  const code = params.get("code");
  if (!pending || !code || params.get("state") !== pending.state) {
    console.error("sign-in failed:", params.get("error")?.replace(/[^\w-]/g, "").slice(0, 64) ?? (!pending ? "sign-in cookie missing" : !code ? "code missing" : "state mismatch"));
    return html(gatePage(FAILED), 400, [done]);
  }
  const signedIn = await exchange(deps, code, pending);
  if (typeof signedIn === "number") return html(gatePage(signedIn === 403 ? NO_ACCESS : FAILED), signedIn, [done]);
  const known = await ensurePerson(deps, signedIn.claims.sub);
  if (known === "unavailable") return html(gatePage(UNAVAILABLE), 503, [done]);
  if (known === "inactive") return html(gatePage(NO_ACCESS), 403, [done]);
  const cookies = [done, ...signInWithTokens(cfg, signedIn.tokens)];
  const { stepUp } = cookieNames(cfg.secure);
  const device = readCookies(req).get(stepUp);
  if (!device) return redirect(`/${pending.back}`, cookies);
  const confirmed = await confirmDevice(deps.db, signedIn.claims.sub, device, signedIn.claims.codeAt ?? 0);
  return redirect(confirmed ? "/#/unlock" : "/#/unconfirmed", [...cookies, setCookie(stepUp, "", 0, cfg.secure)]);
}

export async function startStepUp(req: Request, deps: Deps): Promise<Response> {
  const { cfg } = deps;
  const authed = await authorizeUser(req, deps);
  if (typeof authed === "string") return redirect("/");
  const device = new URL(req.url).searchParams.get("device");
  if (!isUuid(device) || !(await askVerification(deps.db, authed.person.id, device))) return redirect("/", authed.setCookies);
  const url = new URL(`${cfg.portalUrl}/stepup`);
  url.searchParams.set("return_to", `${cfg.appUrl}auth/step-up/return`);
  return redirect(url.toString(), [...authed.setCookies, setCookie(cookieNames(cfg.secure).stepUp, device, PENDING_MAX_AGE, cfg.secure)]);
}

export function sameOrigin(req: Request, deps: Deps): boolean {
  const origin = req.headers.get("origin");
  if (origin) return origin === new URL(deps.cfg.appUrl).origin;
  return req.headers.get("sec-fetch-site") === "same-origin";
}

export async function logout(req: Request, deps: Deps): Promise<Response> {
  if (!sameOrigin(req, deps)) return new Response("Refused", { status: 403 });
  const session = await tokenSession(req, deps).catch((err: unknown) => {
    console.error("could not find the session to end in OrkaAuth:", err);
    return null;
  });
  const access = session?.accessToken;
  if (access) {
    const ended = await deps.fetch(`${deps.cfg.adminApi}/session/end-current`, { method: "POST", headers: { authorization: `Bearer ${access}` } }).catch(() => null);
    if (!ended?.ok) console.error("could not end a session in OrkaAuth:", ended?.status ?? "OrkaAuth can't be reached");
  }
  return redirect(`${deps.cfg.portalUrl}/`, clearSession(deps.cfg));
}
