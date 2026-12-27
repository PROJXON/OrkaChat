import { ensurePerson } from "../people";
import type { Deps } from "./config";
import { sameOrigin } from "./oauth";
import { passCookie, passSession, signInWithPass, tokenSession } from "./session";

const PART = /^[\w-]{43}$/;

export async function widgetPass(req: Request, deps: Deps): Promise<Response> {
  if (!sameOrigin(req, deps)) return Response.json({ error: "refused" }, { status: 403 });
  const { cfg } = deps;
  const { pass } = ((await req.json().catch(() => null)) ?? {}) as { pass?: unknown };
  if (typeof pass !== "string" || !PART.test(pass)) return Response.json({ error: "bad_pass" }, { status: 400 });
  const res = await deps
    .fetch(`${cfg.externalApi}/chat/redeem`, {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.peopleKey}`, "content-type": "application/json" },
      body: JSON.stringify({ pass }),
    })
    .catch(() => null);
  if (res?.status === 410) return Response.json({ error: "used_pass" }, { status: 410 });
  const { handle } = ((res?.ok ? await res.json().catch(() => null) : null) ?? {}) as { handle?: unknown };
  if (typeof handle !== "string" || !PART.test(handle)) {
    console.error("widget pass refused:", res?.status ?? "OrkaAuth can't be reached");
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
  const live = await passSession(deps, handle);
  if (typeof live !== "object") return Response.json({ error: "unavailable" }, { status: 503 });
  const known = await ensurePerson(deps, live.sub);
  if (known !== "active") return Response.json({ error: known }, { status: known === "inactive" ? 403 : 503 });
  const headers = new Headers();
  for (const c of signInWithPass(cfg, handle)) headers.append("set-cookie", c);
  return Response.json({ user: live.sub }, { headers });
}

export async function ariaPass(req: Request, deps: Deps): Promise<Response> {
  if (!sameOrigin(req, deps)) return Response.json({ error: "refused" }, { status: 403 });
  const session = await tokenSession(req, deps);
  if (!session) return Response.json({ error: "signed_out" }, { status: 401 });
  const res = await deps
    .fetch(`${deps.cfg.adminApi}/session/aria-pass`, { method: "POST", headers: { authorization: `Bearer ${session.accessToken}` } })
    .catch(() => null);
  const { pass } = ((res?.ok ? await res.json().catch(() => null) : null) ?? {}) as { pass?: unknown };
  const headers = new Headers();
  for (const c of session.setCookies) headers.append("set-cookie", c);
  if (typeof pass === "string") return Response.json({ pass }, { headers });
  console.error("aria pass refused:", res?.status ?? "OrkaAuth can't be reached");
  return Response.json({ error: "aria_unavailable" }, { status: 503, headers });
}

export const widgetSignOut = (req: Request, deps: Deps): Response =>
  sameOrigin(req, deps) ? new Response(null, { status: 204, headers: { "set-cookie": passCookie(deps.cfg, "") } }) : Response.json({ error: "refused" }, { status: 403 });
