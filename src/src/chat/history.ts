import type { Deps } from "../auth/config";
import { isSigned, signedPayload, tellContacts, tellDevices } from "./devices";
import { isTooFast, pinOf } from "./objects";
import type { PinState } from "./pin-object";
import { countOf, fail, isBase64, isCount, isUuid, readJson } from "./request";

const CODE_MAX_AGE_MS = 5 * 60 * 1000;
const CLOCK_SKEW_MS = 60 * 1000;
const VERIFIED_FOR_MS = 15 * 60 * 1000;
const MAX_KEYS_BYTES = 1024 * 1024;
const MAX_KEYS = 50;
const KEY_PAGE = 100;
const MAX_GRANT_CHARS = 1024;
const SECRET_CHARS = 44;

const isSecret = (v: unknown): v is string => isBase64(v) && v.length === SECRET_CHARS;
const isShort = (v: unknown): v is string => isBase64(v) && v.length <= MAX_GRANT_CHARS;

interface KeyDraft {
  conversation_id: string;
  epoch: number;
  data: string;
}

function isKey(value: unknown): value is KeyDraft {
  const { conversation_id, epoch, data } = (value ?? {}) as Record<string, unknown>;
  return isUuid(conversation_id) && isCount(epoch) && isBase64(data);
}

export async function askVerification(db: D1Database, userId: string, deviceId: string): Promise<boolean> {
  const { meta } = await db.prepare("UPDATE devices SET verify_asked_at = ? WHERE id = ? AND user_id = ?").bind(Date.now(), deviceId, userId).run();
  return meta.changes > 0;
}

export async function confirmDevice(db: D1Database, userId: string, deviceId: string, codeAt: number): Promise<boolean> {
  const now = Date.now();
  if (now - codeAt > CODE_MAX_AGE_MS || codeAt > now + CLOCK_SKEW_MS) return false;
  const { meta } = await db.prepare("UPDATE OR IGNORE devices SET verified_at = ?3 WHERE id = ?1 AND user_id = ?2 AND verify_asked_at < ?3").bind(deviceId, userId, codeAt).run();
  return meta.changes > 0;
}

const isVerified = async (db: D1Database, userId: string, deviceId: string): Promise<boolean> =>
  !!(await db
    .prepare("SELECT 1 FROM devices WHERE id = ? AND user_id = ? AND verified_at > ?")
    .bind(deviceId, userId, Date.now() - VERIFIED_FOR_MS)
    .first());

const historyIdOf = (db: D1Database, userId: string): Promise<string | null> => db.prepare("SELECT id FROM histories WHERE user_id = ?").bind(userId).first<string>("id");

async function state(url: URL, deps: Deps, userId: string): Promise<Response> {
  const deviceId = url.searchParams.get("device");
  if (!isUuid(deviceId)) return fail("invalid");
  const since = Date.now() - VERIFIED_FOR_MS;
  const [device, asks] = (await deps.db.batch([
    deps.db
      .prepare(
        `SELECT d.admitted_at IS NOT NULL AS admitted, COALESCE(d.verified_at, 0) > ?3 AS verified, d.grant_data, h.id AS history_id, COALESCE(h.has_pin, 0) AS has_pin,
           (SELECT COUNT(*) FROM devices o WHERE o.user_id = ?2 AND o.id <> ?1 AND o.admitted_at IS NOT NULL) AS others
         FROM devices d LEFT JOIN histories h ON h.user_id = d.user_id WHERE d.id = ?1 AND d.user_id = ?2`,
      )
      .bind(deviceId, userId, since),
    deps.db.prepare("SELECT id, code_check FROM devices WHERE user_id = ?2 AND id <> ?1 AND code_check IS NOT NULL AND verified_at > ?3").bind(deviceId, userId, since),
  ])) as [D1Result<{ admitted: number; verified: number; grant_data: string | null; history_id: string | null; has_pin: number; others: number }>, D1Result<{ id: string; code_check: string }>];
  const found = device.results[0];
  if (!found) return fail("not_found");
  const pin: PinState = found.history_id ? await pinOf(deps.objects, userId).state(found.history_id) : { state: "none" };
  const hasPin = pin.state === "set" ? 1 : 0;
  if (found.has_pin !== hasPin) await deps.db.prepare("UPDATE histories SET has_pin = ? WHERE user_id = ? AND id = ?").bind(hasPin, userId, found.history_id).run();
  return Response.json({ id: found.history_id, admitted: !!found.admitted, verified: !!found.verified, others: found.others, grant: found.grant_data, asks: asks.results, pin });
}

async function unlock(input: Record<string, unknown>, deviceId: string, deps: Deps, userId: string): Promise<Response> {
  if (!isSecret(input.proof)) return fail("invalid");
  const historyId = await historyIdOf(deps.db, userId);
  if (!historyId) return fail("no_pin");
  const guess = await pinOf(deps.objects, userId).guess(historyId, input.proof);
  if (!guess.ok) return fail(guess.error);
  await deps.db.prepare("UPDATE devices SET admitted_at = COALESCE(admitted_at, ?), code_check = NULL WHERE id = ? AND user_id = ?").bind(Date.now(), deviceId, userId).run();
  await tellDevices(deps, userId);
  await tellContacts(deps, userId);
  return Response.json({ share: guess.share, wrapped: guess.wrapped });
}

async function ask(input: Record<string, unknown>, deviceId: string, deps: Deps, userId: string): Promise<Response> {
  if (!isSecret(input.code_check)) return fail("invalid");
  await deps.db.prepare("UPDATE devices SET code_check = ?, grant_data = NULL WHERE id = ? AND user_id = ?").bind(input.code_check, deviceId, userId).run();
  if (input.linked !== true) await tellDevices(deps, userId);
  return Response.json({});
}

async function fresh(input: Record<string, unknown>, deviceId: string, deps: Deps, userId: string): Promise<Response> {
  if (!isUuid(input.id)) return fail("invalid");
  const { db } = deps;
  const now = Date.now();
  await db.batch([
    db.prepare("DELETE FROM history_keys WHERE history_id = (SELECT id FROM histories WHERE user_id = ?)").bind(userId),
    db.prepare("INSERT INTO histories (user_id, id, created_at) VALUES (?1, ?2, ?3) ON CONFLICT (user_id) DO UPDATE SET id = excluded.id, created_at = excluded.created_at").bind(userId, input.id, now),
    db.prepare("UPDATE devices SET admitted_at = CASE WHEN id = ?2 THEN ?3 END, code_check = NULL, grant_data = NULL WHERE user_id = ?1").bind(userId, deviceId, now),
  ]);
  await tellDevices(deps, userId);
  await tellContacts(deps, userId);
  return Response.json({});
}

async function create(input: Record<string, unknown>, deps: Deps, userId: string): Promise<Response> {
  if (!isUuid(input.id)) return fail("invalid");
  await deps.db.prepare("INSERT INTO histories (user_id, id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(userId, input.id, Date.now()).run();
  return Response.json({});
}

async function saveKeys(input: Record<string, unknown>, deps: Deps, userId: string): Promise<Response> {
  const { history_id, keys } = input;
  if (!isUuid(history_id) || !Array.isArray(keys) || keys.length > MAX_KEYS || !keys.every(isKey)) return fail("invalid");
  if ((await historyIdOf(deps.db, userId)) !== history_id) return fail("history_changed");
  await deps.db
    .prepare(
      `INSERT OR IGNORE INTO history_keys (history_id, conversation_id, epoch, data)
       SELECT h.id, c.id, k.value ->> 'epoch', k.value ->> 'data' FROM json_each(?3) k
       JOIN histories h ON h.user_id = ?1 AND h.id = ?2
       JOIN conversations c ON c.id = k.value ->> 'conversation_id' AND c.epoch >= k.value ->> 'epoch'
       JOIN members m ON m.conversation_id = c.id AND m.user_id = ?1`,
    )
    .bind(userId, history_id, JSON.stringify(keys))
    .run();
  return Response.json({});
}

async function setPin(input: Record<string, unknown>, deps: Deps, userId: string): Promise<Response> {
  const { history_id, salt, wrapped, proof, share } = input;
  if (!isUuid(history_id) || !isShort(salt) || !isShort(wrapped) || !isSecret(proof) || !isSecret(share)) return fail("invalid");
  if ((await historyIdOf(deps.db, userId)) !== history_id) return fail("history_changed");
  await pinOf(deps.objects, userId).set(history_id, { salt, wrapped, proof, share });
  await tellDevices(deps, userId);
  return Response.json({});
}

async function approve(input: Record<string, unknown>, deps: Deps, userId: string): Promise<Response> {
  const { target, code_check, grant, linked } = input;
  if (!isUuid(target) || !isSecret(code_check) || !isShort(grant)) return fail("invalid");
  const now = Date.now();
  const { meta } = await deps.db
    .prepare(
      `UPDATE devices SET grant_data = ?4, code_check = NULL, admitted_at = COALESCE(admitted_at, ?5)
       WHERE id = ?1 AND user_id = ?2 AND code_check = ?3 AND (?7 = 1 OR verified_at > ?6)`,
    )
    .bind(target, userId, code_check, grant, now, now - VERIFIED_FOR_MS, linked === true ? 1 : 0)
    .run();
  if (!meta.changes) return fail("not_found");
  await tellDevices(deps, userId);
  await tellContacts(deps, userId);
  return Response.json({});
}

const FROM_NEW_DEVICE = new Map([
  ["unlock", unlock],
  ["ask", ask],
  ["fresh", fresh],
]);

const FROM_KNOWN_DEVICE = new Map([
  ["create", create],
  ["keys", saveKeys],
  ["pin", setPin],
  ["approve", approve],
]);

export async function historyApi(req: Request, url: URL, deps: Deps, userId: string): Promise<Response> {
  const action = url.pathname.slice("/api/history/".length);
  if (req.method === "GET") return action ? fail("not_found") : state(url, deps, userId);
  const forNew = FROM_NEW_DEVICE.get(action);
  const forKnown = FROM_KNOWN_DEVICE.get(action);
  if (req.method !== "POST" || (!forNew && !forKnown)) return fail("not_found");
  const input = await readJson(req, action === "keys" ? MAX_KEYS_BYTES : undefined);
  if (input instanceof Response) return input;
  const deviceId = input.device_id;
  if (!isUuid(deviceId)) return fail("invalid");
  if (action !== "keys" && (await isTooFast(deps.objects, userId))) return fail("too_fast");
  if (forNew) return (action === "ask" && input.linked === true) || (await isVerified(deps.db, userId, deviceId)) ? forNew(input, deviceId, deps, userId) : fail("mfa_required");
  const payload = await signedPayload(input, action, deviceId, deps.db, userId);
  return payload instanceof Response ? payload : forKnown!(payload, deps, userId);
}

export async function readHistory(url: URL, deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const from = countOf(url.searchParams.get("from"));
  const deviceId = url.searchParams.get("device");
  const signature = url.searchParams.get("signature");
  if (from === null || !isUuid(deviceId) || !isBase64(signature)) return fail("invalid");
  const signed = await isSigned(deps.db, userId, deviceId, signature, `OrkaChat read keys 1\n${userId}\n${conversationId}`);
  if (!signed) return fail(signed === null ? "device_locked" : "refused");
  const historyId = await historyIdOf(deps.db, userId);
  const { results } = await deps.db
    .prepare("SELECT epoch, data FROM history_keys WHERE history_id = ? AND conversation_id = ? AND epoch <= ? ORDER BY epoch DESC LIMIT ?")
    .bind(historyId ?? "", conversationId, from, KEY_PAGE + 1)
    .all<{ epoch: number; data: string }>();
  return Response.json({ history_id: historyId, keys: results.slice(0, KEY_PAGE), more: results.length > KEY_PAGE });
}
