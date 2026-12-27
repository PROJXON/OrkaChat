import { inboxOf } from "../chat/objects";
import { fail, isId, isUuid, isUuidList, parseObject, readBytes } from "../chat/request";
import { syncPeople } from "../people";
import type { Deps } from "./config";

const MAX_BYTES = 64 * 1024;
const MAX_SESSIONS = 1000;
const MAX_AGE_MS = 5 * 60 * 1000;
const REMEMBER_MS = 60 * 60 * 1000;
const ACCESS_ENDED = new Set(["user.disabled", "user.signed_out_everywhere", "user.offboarded", "role.revoked"]);

const encoder = new TextEncoder();

async function isSigned(secret: string, signature: string | null, text: string): Promise<boolean> {
  const [, given] = /^v1=([0-9a-f]{64})$/.exec(signature ?? "") ?? [];
  if (!secret || !given) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const mac = Uint8Array.from(given.match(/../g)!, (pair) => parseInt(pair, 16));
  return crypto.subtle.verify("HMAC", key, mac, encoder.encode(text));
}

function isRecent(timestamp: string | null): boolean {
  return /^\d{1,12}$/.test(timestamp ?? "") && Math.abs(Date.now() - Number(timestamp) * 1000) <= MAX_AGE_MS;
}

export async function notice(req: Request, deps: Deps): Promise<Response> {
  const id = req.headers.get("orkaauth-webhook-id");
  const timestamp = req.headers.get("orkaauth-webhook-timestamp");
  const body = await readBytes(req, MAX_BYTES);
  if (body instanceof Response) return body;
  const text = await body.text();
  if (!isUuid(id) || !isRecent(timestamp) || !(await isSigned(deps.cfg.webhookSecret, req.headers.get("orkaauth-webhook-signature"), `${id}.${timestamp}.${text}`))) {
    console.error("OrkaAuth notice refused:", deps.cfg.webhookSecret ? "forged, old or malformed" : "ORKAAUTH_WEBHOOK_SECRET is not set");
    return fail("refused");
  }
  const event = parseObject(text);
  if (event instanceof Response) return event;
  if (event.id !== id) return fail("invalid");
  if (await deps.db.prepare("SELECT 1 FROM notices WHERE id = ?").bind(id).first()) return Response.json({ ok: true });

  const { user_id, session_ids } = (event.data ?? {}) as { user_id?: unknown; session_ids?: unknown };
  const isSessionEnd = event.type === "session.ended";
  if (isSessionEnd || ACCESS_ENDED.has(String(event.type))) {
    if (!isId(user_id)) return fail("invalid");
    await inboxOf(deps.objects, user_id).disconnect(isSessionEnd && isUuidList(session_ids, MAX_SESSIONS) ? session_ids : undefined);
  }
  if (event.type === "people.changed" && !(await syncPeople(deps))) return fail("unavailable");
  const now = Date.now();
  await deps.db.batch([
    deps.db.prepare("INSERT OR IGNORE INTO notices (id, at) VALUES (?, ?)").bind(id, now),
    deps.db.prepare("DELETE FROM notices WHERE at < ?").bind(now - REMEMBER_MS),
  ]);
  return Response.json({ ok: true });
}
