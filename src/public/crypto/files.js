import { fromBase64, join, toBase64 } from "./vault.js";

const KEY_BYTES = 32;
const NONCE_BYTES = 12;

const encoder = new TextEncoder();
const contextOf = (id) => encoder.encode(`OrkaChat file 1\n${id}\n`);
const importKey = (key, use) => crypto.subtle.importKey("raw", key, "AES-GCM", false, [use]);

export async function sealFile(id, plain) {
  const key = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: contextOf(id) }, await importKey(key, "encrypt"), plain);
  return { key: toBase64(key), sealed: join(iv, new Uint8Array(data)) };
}

export async function unsealFile(id, key, sealed) {
  const iv = sealed.subarray(0, NONCE_BYTES);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: contextOf(id) }, await importKey(fromBase64(key), "decrypt"), sealed.subarray(NONCE_BYTES));
}
