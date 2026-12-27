import type { Deps } from "../auth/config";
import { logged } from "./channels";
import { signedPayload } from "./devices";
import { conversationOf, isTooFast, type SwitchError, type SwitchStep } from "./objects";
import { fail, isCount, isUuid, readJson } from "./request";
import { blockedIn } from "./access";
import type { Conversation } from "./conversations";

const SIGNED_AS = { ask: "ask switch", switch: "switch" } as const;

interface Standing {
  kind: Conversation["kind"];
  name: string | null;
  encrypted: number;
  owner_id: string | null;
  archived_at: number | null;
  switches: number;
  asked_by: string | null;
  blocked: number;
  reachable: number;
}

interface Signer {
  id: string;
  user_id: string;
  public_key: string;
  payload: string;
  signature: string;
}

interface SwitchRow {
  number: number;
  encrypted: number;
  seq: number;
  at: number;
  signer: string;
  asker: string | null;
}

export async function changeEncryption(db: D1Database, id: string, userId: string, isAdmin: boolean, step: SwitchStep): Promise<SwitchError | null> {
  const found = await db
    .prepare(
      `SELECT c.kind, c.name, c.encrypted, c.owner_id, c.archived_at, a.user_id AS asked_by, ${blockedIn("c", "?2")} AS blocked,
         EXISTS (SELECT 1 FROM members o JOIN devices d ON d.user_id = o.user_id AND d.admitted_at IS NOT NULL WHERE o.conversation_id = c.id AND o.user_id <> ?2) AS reachable,
         (SELECT COUNT(*) FROM switches WHERE conversation_id = c.id) AS switches
       FROM conversations c JOIN members m ON m.conversation_id = c.id AND m.user_id = ?2
       LEFT JOIN switch_asks a ON a.conversation_id = c.id WHERE c.id = ?1`,
    )
    .bind(id, userId)
    .first<Standing>();
  if (!found) return "not_found";
  const forget = db.prepare("DELETE FROM switch_asks WHERE conversation_id = ?").bind(id);
  if (step.type === "decline") {
    await forget.run();
    return null;
  }
  if (found.blocked) return "refused";
  if (found.archived_at !== null) return "archived";
  if (step.number !== found.switches + 1 || !!found.encrypted === step.encrypted) return "encryption_changed";

  const isAskedByOther = found.asked_by !== null && found.asked_by !== userId;
  if (step.type === "ask") {
    if (found.kind !== "direct" || step.encrypted) return "not_yours";
    if (isAskedByOther) return "encryption_changed";
    await db
      .prepare("INSERT OR REPLACE INTO switch_asks (conversation_id, user_id, device_id, payload, signature) VALUES (?, ?, ?, ?, ?)")
      .bind(id, userId, step.device_id, step.payload, step.signature)
      .run();
    return null;
  }

  const isAllowed = { direct: step.encrypted || isAskedByOther, group: found.owner_id === userId, channel: isAdmin }[found.kind];
  if (!isAllowed) return "not_yours";
  if (step.encrypted && found.kind === "direct" && !found.reachable) return "no_devices";
  const encrypted = step.encrypted ? 1 : 0;
  const changes = [
    db
      .prepare(
        `INSERT INTO switches (conversation_id, number, encrypted, seq, at, user_id, device_id, payload, signature, ask)
         SELECT c.id, ?2, ?3, c.last_seq, ?4, ?5, ?6, ?7, ?8,
           (SELECT json_object('user_id', user_id, 'device_id', device_id, 'payload', payload, 'signature', signature) FROM switch_asks WHERE conversation_id = c.id)
         FROM conversations c WHERE c.id = ?1`,
      )
      .bind(id, step.number, encrypted, Date.now(), userId, step.device_id, step.payload, step.signature),
    db.prepare("UPDATE conversations SET encrypted = ? WHERE id = ?").bind(encrypted, id),
    forget,
  ];
  if (found.kind === "channel") changes.push(logged(db, userId, step.encrypted ? "channel.encryption_on" : "channel.encryption_off", id, { name: found.name }));
  await db.batch(changes);
  return null;
}

export async function readSwitches(deps: Deps, userId: string, conversationId: string): Promise<Response> {
  const [membership, rows] = (await deps.db.batch([
    deps.db.prepare("SELECT c.starts_encrypted FROM members m JOIN conversations c ON c.id = m.conversation_id WHERE m.conversation_id = ? AND m.user_id = ?").bind(conversationId, userId),
    deps.db
      .prepare(
        `SELECT s.number, s.encrypted, s.seq, s.at,
           json_object('id', d.id, 'user_id', s.user_id, 'public_key', d.public_key, 'payload', s.payload, 'signature', s.signature) AS signer,
           CASE WHEN a.id IS NOT NULL THEN json_object('id', a.id, 'user_id', s.ask ->> 'user_id', 'public_key', a.public_key,
             'payload', s.ask ->> 'payload', 'signature', s.ask ->> 'signature') END AS asker
         FROM switches s JOIN devices d ON d.id = s.device_id LEFT JOIN devices a ON a.id = s.ask ->> 'device_id'
         WHERE s.conversation_id = ? ORDER BY s.number`,
      )
      .bind(conversationId),
  ])) as [D1Result<{ starts_encrypted: number }>, D1Result<SwitchRow>];
  const found = membership.results[0];
  if (!found) return fail("not_found");
  const switches = rows.results.map((r) => ({
    ...r,
    encrypted: !!r.encrypted,
    signer: JSON.parse(r.signer) as Signer,
    asker: r.asker === null ? null : (JSON.parse(r.asker) as Signer),
  }));
  return Response.json({ switches, starts_encrypted: !!found.starts_encrypted });
}

async function parseStep(input: Record<string, unknown>, type: "ask" | "switch", deps: Deps, userId: string, conversationId: string): Promise<SwitchStep | Response> {
  const { device_id, payload, signature } = input;
  if (!isUuid(device_id)) return fail("invalid");
  const signed = await signedPayload(input, SIGNED_AS[type], device_id, deps.db, userId);
  if (signed instanceof Response) return signed;
  const { number, encrypted } = signed;
  if (!isCount(number) || typeof encrypted !== "boolean" || payload !== JSON.stringify({ conversation_id: conversationId, number, encrypted })) return fail("invalid");
  return { type, number, encrypted, device_id, payload, signature: signature as string };
}

export async function switchEncryption(req: Request, deps: Deps, userId: string, isAdmin: boolean, conversationId: string, type: SwitchStep["type"]): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const step = type === "decline" ? { type } : await parseStep(input, type, deps, userId, conversationId);
  if (step instanceof Response) return step;
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  const error = await conversationOf(deps.objects, conversationId).changeEncryption(conversationId, userId, isAdmin, step);
  return error ? fail(error) : Response.json({});
}
