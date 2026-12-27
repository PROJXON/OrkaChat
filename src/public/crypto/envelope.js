import { verify } from "./engine.js";
import { epochRecord } from "./history.js";
import { readRoster } from "./roster.js";
import { fromBase64, join, toBase64 } from "./vault.js";

const NONCE_BYTES = 12;
const SIGNATURE_BYTES = 64;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

const contextOf = (kind, id, epoch, deviceId, messageId) => encoder.encode(`OrkaChat ${kind} 1\n${id}\n${epoch}\n${deviceId}\n${messageId}\n`);
const importKey = (key, use) => crypto.subtle.importKey("raw", fromBase64(key), "AES-GCM", false, [use]);

export function openEnvelopes(vault) {
  async function seal({ engine, device }, kind, id, epoch, messageId, content) {
    const { key } = await vault.get(epochRecord(id, epoch));
    const context = contextOf(kind, id, epoch, device.id, messageId);
    const iv = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
    const plain = encoder.encode(JSON.stringify(content));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: context }, await importKey(key, "encrypt"), plain));
    return toBase64(join(iv, engine.sign(join(context, iv, data)), data));
  }

  async function authorOf(id, message, { devices, left }) {
    if (!left) return devices.find((d) => d.id === message.sender_device_id && d.user_id === message.sender_id);
    const device = (await readRoster(vault, id))[message.sender_device_id];
    return device?.user_id === message.sender_id ? device : null;
  }

  async function unseal(kind, id, message, epoch) {
    const { key } = epoch;
    const author = await authorOf(id, message, epoch);
    if (!author) throw new Error("the sender was not in the group");
    const body = fromBase64(message.body);
    const iv = body.subarray(0, NONCE_BYTES);
    const signature = body.subarray(NONCE_BYTES, NONCE_BYTES + SIGNATURE_BYTES);
    const data = body.subarray(NONCE_BYTES + SIGNATURE_BYTES);
    const context = contextOf(kind, id, message.epoch, message.sender_device_id, message.id);
    if (!verify(fromBase64(author.public_key), join(context, iv, data), signature)) throw new Error("the signature is wrong");
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: context }, await importKey(key, "decrypt"), data);
    return JSON.parse(decoder.decode(plain));
  }

  return { seal, unseal };
}
