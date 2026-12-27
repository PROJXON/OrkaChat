import type { Deps } from "../auth/config";
import { DIRECT_PAIRS } from "./access";
import { isTooFast, tell } from "./objects";
import { fail, isBase64, isUuid, parseObject, readJson } from "./request";

const BROWSERS = [
  ["Edge", /Edg(e|A|iOS)?\//],
  ["Opera", /OPR\//],
  ["Samsung Internet", /SamsungBrowser\//],
  ["Firefox", /(Firefox|FxiOS)\//],
  ["Chrome", /(Chrome|CriOS)\//],
  ["Safari", /Safari\//],
] as const;

const SYSTEMS = [
  ["iPhone", /iPhone/],
  ["iPad", /iPad/],
  ["Android", /Android/],
  ["Windows", /Windows/],
  ["ChromeOS", /CrOS/],
  ["Mac", /Macintosh/],
  ["Linux", /Linux/],
] as const;

const encoder = new TextEncoder();

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export function deviceName(userAgent: string): string {
  const find = (list: readonly (readonly [string, RegExp])[]) => list.find(([, pattern]) => pattern.test(userAgent))?.[0];
  const system = find(SYSTEMS);
  return `${find(BROWSERS) ?? "Unknown browser"}${system ? ` on ${system}` : ""}`;
}

export async function isSigned(db: D1Database, userId: string, deviceId: string, signature: string, text: string): Promise<boolean | null> {
  const publicKey = await db.prepare("SELECT public_key FROM devices WHERE id = ? AND user_id = ? AND admitted_at IS NOT NULL").bind(deviceId, userId).first<string>("public_key");
  if (!publicKey) return null;
  const key = await crypto.subtle.importKey("raw", fromBase64(publicKey), { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify({ name: "Ed25519" }, key, fromBase64(signature), encoder.encode(text));
}

export async function signedPayload(input: Record<string, unknown>, action: string, deviceId: string, db: D1Database, userId: string): Promise<Record<string, unknown> | Response> {
  const { payload, signature } = input;
  if (typeof payload !== "string" || !isBase64(signature)) return fail("invalid");
  const signed = await isSigned(db, userId, deviceId, signature, `OrkaChat ${action} 1\n${userId}\n${payload}`);
  if (signed === null) return fail("device_locked");
  return signed ? parseObject(payload) : fail("refused");
}

export const tellDevices = (deps: Deps, userId: string): Promise<void> => tell(deps.objects,[userId], { type: "devices" });

export async function tellContacts(deps: Deps, userId: string): Promise<void> {
  const { results } = await deps.db
    .prepare(
      `SELECT DISTINCT o.user_id FROM ${DIRECT_PAIRS}
       JOIN users u ON u.id = o.user_id AND u.active = 1 WHERE m.user_id = ?`,
    )
    .bind(userId)
    .all<{ user_id: string }>();
  await tell(
    deps.objects,
    results.map((r) => r.user_id),
    { type: "keys" },
  );
}

export async function listDevices(db: D1Database, userId: string): Promise<Response> {
  const { results } = await db.prepare("SELECT id, name, created_at, seen_at FROM devices WHERE user_id = ? AND admitted_at IS NOT NULL ORDER BY COALESCE(seen_at, created_at) DESC").bind(userId).all();
  return Response.json({ devices: results });
}

export async function listKeys(db: D1Database, userId: string): Promise<Response> {
  const { results } = await db
    .prepare(
      `SELECT d.id, d.user_id, d.public_key FROM devices d WHERE d.admitted_at IS NOT NULL AND (d.user_id = ?1 OR d.user_id IN (
         SELECT o.user_id FROM ${DIRECT_PAIRS} WHERE m.user_id = ?1))`,
    )
    .bind(userId)
    .all();
  return Response.json({ devices: results });
}

export async function removeDevice(req: Request, deps: Deps, userId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const deviceId = input.device_id;
  if (!isUuid(deviceId)) return fail("invalid");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  const payload = await signedPayload(input, "remove", deviceId, deps.db, userId);
  if (payload instanceof Response) return payload;
  const { target } = payload;
  if (!isUuid(target) || target === deviceId) return fail("invalid");
  await deps.db
    .prepare("UPDATE devices SET admitted_at = NULL, verify_asked_at = NULL, verified_at = NULL, code_check = NULL, grant_data = NULL WHERE id = ? AND user_id = ?")
    .bind(target, userId)
    .run();
  await tellDevices(deps, userId);
  return Response.json({});
}
