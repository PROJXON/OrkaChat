import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";

const TRIES = 10;
const NONCE_BYTES = 12;
const MIN_PEPPER_CHARS = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

type PinRow = { history_id: string; salt: string; wrapped: string | null; iv: ArrayBuffer | null; sealed: ArrayBuffer | null; tries: number };

interface NewPin {
  salt: string;
  wrapped: string;
  proof: string;
  share: string;
}

export type PinState = { state: "none" } | { state: "locked" } | { state: "set"; salt: string; tries: number };
type Guess = { ok: true; share: string; wrapped: string } | { ok: false; error: "no_pin" | "pin_locked" | "wrong_pin" };

export class PinObject extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS pin (one INTEGER PRIMARY KEY CHECK (one = 1), history_id TEXT NOT NULL, salt TEXT NOT NULL, wrapped TEXT, iv BLOB, sealed BLOB, tries INTEGER NOT NULL)",
    );
  }

  async state(historyId: string): Promise<PinState> {
    const row = this.row(historyId);
    if (!row) return { state: "none" };
    return row.sealed && row.tries > 0 ? { state: "set", salt: row.salt, tries: row.tries } : { state: "locked" };
  }

  async set(historyId: string, { salt, wrapped, proof, share }: NewPin): Promise<void> {
    const iv = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
    const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await this.sealingKey(proof), encoder.encode(share));
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO pin (one, history_id, salt, wrapped, iv, sealed, tries) VALUES (1, ?, ?, ?, ?, ?, ?)",
      historyId,
      salt,
      wrapped,
      iv.buffer as ArrayBuffer,
      sealed,
      TRIES,
    );
  }

  async guess(historyId: string, proof: string): Promise<Guess> {
    const key = await this.sealingKey(proof);
    const { sql } = this.ctx.storage;
    const row = this.row(historyId);
    if (!row) return { ok: false, error: "no_pin" };
    const { wrapped, iv, sealed } = row;
    if (!wrapped || !iv || !sealed || row.tries <= 0) return { ok: false, error: "pin_locked" };
    sql.exec("UPDATE pin SET tries = tries - 1");
    try {
      const share = decoder.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, sealed));
      sql.exec("UPDATE pin SET tries = ? WHERE sealed IS NOT NULL AND salt = ?", TRIES, row.salt);
      return { ok: true, share, wrapped };
    } catch {
      if (row.tries > 1) return { ok: false, error: "wrong_pin" };
      sql.exec("UPDATE pin SET wrapped = NULL, iv = NULL, sealed = NULL WHERE salt = ?", row.salt);
      return { ok: false, error: "pin_locked" };
    }
  }

  private row(historyId: string): PinRow | undefined {
    return this.ctx.storage.sql.exec<PinRow>("SELECT history_id, salt, wrapped, iv, sealed, tries FROM pin WHERE history_id = ?", historyId).toArray()[0];
  }

  private async sealingKey(proof: string): Promise<CryptoKey> {
    const pepper = this.env.PIN_PEPPER?.trim() ?? "";
    if (pepper.length < MIN_PEPPER_CHARS) throw new Error(`PIN_PEPPER must be set to at least ${MIN_PEPPER_CHARS} random characters`);
    const secret = await crypto.subtle.importKey("raw", encoder.encode(`${pepper}\n${proof}`), "HKDF", false, ["deriveKey"]);
    const how = { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: encoder.encode("OrkaChat pin share 1") };
    return crypto.subtle.deriveKey(how, secret, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
}
