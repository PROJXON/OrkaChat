import { type Deps, loadConfig, remoteJwks } from "./auth/config";
import { notice } from "./auth/notice";
import { type Back, callback, logout, NO_ACCESS, redirect, startLogin, startStepUp, SUSPENDED, UNAVAILABLE } from "./auth/oauth";
import { ariaPass, widgetPass, widgetSignOut } from "./auth/pass";
import { clearSession, startCheck } from "./auth/session";
import { api } from "./chat/api";
import { fail } from "./chat/request";
import { docsPage } from "./docs/page";
import type { Env } from "./env";
import { faqPage } from "./faq-page";
import { gatePage, homePage, html, linkPage, type Viewer } from "./shell";
import { widget } from "./widget";

export const depsOf = (env: Env, host = ""): Deps => {
  const cfg = loadConfig(env, host);
  return { cfg, jwks: remoteJwks(cfg.issuer), fetch: (input, init) => fetch(input, init), db: env.DB, objects: env };
};

async function signedIn(req: Request, deps: Deps, page: (viewer: Viewer) => string | null, back: Back = ""): Promise<Response> {
  const { result, setCookies } = await startCheck(req, deps);
  const authed = await result;
  if (authed === "signed_out") return startLogin(deps, back);
  if (authed === "inactive") return html(gatePage(NO_ACCESS), 403, clearSession(deps.cfg));
  if (authed === "suspended") return html(gatePage(SUSPENDED), 403);
  if (authed === "unavailable") return html(gatePage(UNAVAILABLE), 503, setCookies);
  const body = page({ ...authed, portal: deps.cfg.portalUrl, aria: deps.cfg.ariaUrl, linked: deps.cfg.linked });
  return body === null ? html(gatePage(NO_DOCS), 403, authed.setCookies) : html(body, 200, authed.setCookies);
}

const NO_DOCS = "You need the OrkaChat-Dev group in OrkaAuth to open the Developer docs.";

const PAGES: Record<string, (req: Request, deps: Deps) => Promise<Response>> = {
  "/": (req, deps) => signedIn(req, deps, homePage),
  "/link": async (req, deps) => (deps.cfg.linked.length ? signedIn(req, deps, linkPage, "link") : new Response("Not found", { status: 404 })),
  "/faq": (req, deps) => signedIn(req, deps, faqPage, "faq"),
  "/docs": (req, deps) => signedIn(req, deps, (viewer) => (viewer.docs ? docsPage(viewer, new URL(deps.cfg.appUrl).origin) : null), "docs"),
};

async function health(db: D1Database): Promise<Response> {
  try {
    await db.prepare("SELECT 1 FROM users LIMIT 1").all();
    return Response.json({ ok: true });
  } catch (err) {
    console.error(err);
    return Response.json({ ok: false }, { status: 503 });
  }
}

const LIMIT_REACHED = "OrkaChat has reached its daily limit. It works again after midnight UTC.";

export function failure(req: Request, err: unknown): Response {
  console.error(err);
  if (!/free tier/i.test(String(err))) return new Response("Server error", { status: 500 });
  return req.method === "GET" && !new URL(req.url).pathname.startsWith("/api/") ? html(gatePage(LIMIT_REACHED), 503) : fail("limit_reached");
}

export async function route(req: Request, deps: Deps): Promise<Response> {
  const { pathname, host } = new URL(req.url);
  if (req.method === "GET" && pathname === "/health") return health(deps.db);
  const page = req.method === "GET" && Object.hasOwn(PAGES, pathname) ? PAGES[pathname] : undefined;
  if (page) return host === new URL(deps.cfg.appUrl).host ? page(req, deps) : redirect(new URL(pathname, deps.cfg.appUrl).toString());
  if (req.method === "GET" && pathname === "/auth/callback") return callback(req, deps);
  if (req.method === "GET" && pathname === "/auth/step-up") return startStepUp(req, deps);
  if (req.method === "GET" && pathname === "/auth/step-up/return") return startLogin(deps);
  if (req.method === "POST" && pathname === "/auth/logout") return logout(req, deps);
  if (req.method === "POST" && pathname === "/auth/notice") return notice(req, deps);
  if (req.method === "POST" && pathname === "/auth/aria-pass") return ariaPass(req, deps);
  if (req.method === "GET" && pathname === "/widget")return widget(req, deps.cfg);
  if (req.method === "POST" && pathname === "/widget/pass") return widgetPass(req, deps);
  if (req.method === "POST" && pathname === "/widget/sign-out") return widgetSignOut(req, deps);
  if (pathname.startsWith("/api/")) return api(req, deps);
  return new Response("Not found", { status: 404 });
}
