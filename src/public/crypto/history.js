import { api } from "../live.js";
import { stretch } from "./engine.js";
import { rosterFrom } from "./roster.js";
import { fromBase64, join, toBase64 } from "./vault.js";

const EPOCHS = "epoch:";
const NONCE_BYTES = 12;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const UPLOAD = 50;
const UPLOAD_CHARS = 512 * 1024;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_CHARS = 16;
const PAINT_MS = 50;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export const epochRecord = (id, epoch) => `${EPOCHS}${id}:${epoch}`;

const random = (size) => crypto.getRandomValues(new Uint8Array(size));
const aesKey = (key, use) => crypto.subtle.importKey("raw", key, "AES-GCM", false, [use]);

async function derive(secret, purpose) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const how = { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(KEY_BYTES), info: encoder.encode(`OrkaChat ${purpose} 1`) };
  return new Uint8Array(await crypto.subtle.deriveBits(how, key, KEY_BYTES * 8));
}

export async function seal(key, context, value) {
  const iv = random(NONCE_BYTES);
  const how = { name: "AES-GCM", iv, additionalData: encoder.encode(context) };
  return toBase64(join(iv, new Uint8Array(await crypto.subtle.encrypt(how, await aesKey(key, "encrypt"), encoder.encode(JSON.stringify(value))))));
}

export async function open(key, context, text) {
  const data = fromBase64(text);
  const how = { name: "AES-GCM", iv: data.subarray(0, NONCE_BYTES), additionalData: encoder.encode(context) };
  return JSON.parse(decoder.decode(await crypto.subtle.decrypt(how, await aesKey(key, "decrypt"), data.subarray(NONCE_BYTES))));
}

async function split(secret, salt, name) {
  await new Promise((resolve) => setTimeout(resolve, PAINT_MS));
  const stretched = stretch(encoder.encode(secret), salt);
  return { proof: toBase64(await derive(stretched, `${name} proof`)), key: await derive(stretched, `${name} key`) };
}

const splitPin = (pin, salt) => split(pin.normalize("NFKC").trim(), fromBase64(salt), "pin");
const splitCode = (code, deviceId) => split(code, encoder.encode(deviceId), "approval");
const wrappingKey = (key, share) => derive(join(key, fromBase64(share)), "pin wrap");

export function openHistory(userId, { vault, withEngine, sign, deviceId }) {
  const restored = new Map();
  let asking = null;

  const keyContext = (historyId, id, epoch) => `OrkaChat history 1\n${userId}\n${historyId}\n${id}\n${epoch}`;
  const pinContext = (historyId) => `OrkaChat pin 1\n${userId}\n${historyId}`;
  const grantContext = (target) => `OrkaChat approval 1\n${userId}\n${target}`;

  const post = (action, body) => api(`/history/${action}`, { method: "POST", body: { device_id: deviceId, ...body } });

  const postSigned = (ctx, action, value) => post(action, sign(ctx, action, value));

  const adopt = async (save, { id, key }) => save({ history: { id, key }, backlog: await vault.list(EPOCHS) });

  const start = () =>
    withEngine(async (ctx) => {
      let own = await vault.get("history");
      if (!own) {
        own = { id: crypto.randomUUID(), key: toBase64(random(KEY_BYTES)) };
        await adopt(ctx.save, own);
      }
      await postSigned(ctx, "create", { id: own.id });
    });

  async function flush() {
    if (!(await vault.get("backlog"))?.length) return;
    await withEngine(async (ctx) => {
      const own = await vault.get("history");
      let backlog = (await vault.get("backlog")) ?? [];
      while (own && backlog.length) {
        const keys = [];
        let size = 0;
        for (const record of backlog.slice(0, UPLOAD)) {
          const [, conversation_id, epoch] = record.split(":");
          const data = await seal(fromBase64(own.key), keyContext(own.id, conversation_id, epoch), await vault.get(record));
          size += data.length;
          if (keys.length && size > UPLOAD_CHARS) break;
          keys.push({ conversation_id, epoch: Number(epoch), data });
        }
        await postSigned(ctx, "keys", { history_id: own.id, keys });
        backlog = backlog.slice(keys.length);
        await ctx.save({ backlog });
      }
    });
  }

  async function takeGrant(grant, historyId) {
    const { key } = asking;
    const given = await open(key, grantContext(deviceId), grant);
    if (given.id !== historyId) throw new Error("the approval is for another history");
    asking = null;
    await withEngine(({ save }) => adopt(save, given));
  }

  async function load(own, id, slot, wanted) {
    if (wanted >= slot.low && wanted <= slot.high) return;
    const signature = await withEngine(({ engine }) => toBase64(engine.sign(encoder.encode(`OrkaChat read keys 1\n${userId}\n${id}`))));
    const query = new URLSearchParams({ device: deviceId, signature });
    let from = wanted > slot.high ? wanted : slot.low - 1;
    let bottom = 0;
    do {
      const page = await api(`/conversations/${id}/history?from=${from}&${query}`);
      if (page.history_id !== own.id) return;
      const records = {};
      for (const { epoch, data } of page.keys) {
        const record = epochRecord(id, epoch);
        if (await vault.get(record)) continue;
        try {
          records[record] = await open(fromBase64(own.key), keyContext(own.id, id, epoch), data);
        } catch (err) {
          console.error("could not open a saved message key:", err);
        }
      }
      await withEngine(async () => vault.put({ ...records, ...(await rosterFrom(vault, id, Object.values(records))) }));
      bottom = page.more ? page.keys.at(-1).epoch : 0;
      from = bottom - 1;
    } while (bottom > wanted);
    if (wanted > slot.high) {
      slot.low = bottom > slot.high + 1 ? bottom : Math.min(slot.low, bottom);
      slot.high = wanted;
    } else slot.low = bottom;
  }

  async function askWith(extra) {
    const code = [...random(CODE_CHARS)].map((n) => ALPHABET[n % ALPHABET.length]).join("");
    const { proof, key } = await splitCode(code, deviceId);
    await post("ask", { code_check: proof, ...extra });
    asking = { key };
    return code;
  }

  async function grantTo(target, { proof, key }, extra) {
    await flush();
    const grant = await seal(key, grantContext(target), await vault.get("history"));
    await withEngine((ctx) => postSigned(ctx, "approve", { target, code_check: proof, grant, ...extra }));
  }

  return {
    deviceId,
    flush,

    async state() {
      const path = `/history?device=${deviceId}`;
      let found = await api(path);
      if (found.admitted && !found.id) {
        await start();
        found = await api(path);
      }
      if (asking && found.grant && found.id) await takeGrant(found.grant, found.id);
      const locked = !found.admitted || (await vault.get("history"))?.id !== found.id;
      return { ...found, locked };
    },

    async restore(id, epoch) {
      const own = await vault.get("history");
      if (!own) return;
      const name = `${own.id}:${id}`;
      const slot = restored.get(name) ?? { low: 1, high: 0, last: Promise.resolve() };
      restored.set(name, slot);
      const loading = slot.last.then(() => load(own, id, slot, epoch));
      slot.last = loading.catch(() => undefined);
      await loading;
    },

    async unlock(pin, { id, pin: { salt } }) {
      const { proof, key } = await splitPin(pin, salt);
      const { share, wrapped } = await post("unlock", { proof });
      const opened = await open(await wrappingKey(key, share), pinContext(id), wrapped);
      await withEngine(({ save }) => adopt(save, { id, key: opened }));
    },

    async setPin(pin) {
      const own = await vault.get("history");
      const salt = toBase64(random(SALT_BYTES));
      const share = toBase64(random(KEY_BYTES));
      const { proof, key } = await splitPin(pin, salt);
      const wrapped = await seal(await wrappingKey(key, share), pinContext(own.id), own.key);
      await withEngine((ctx) => postSigned(ctx, "pin", { history_id: own.id, salt, wrapped, proof, share }));
    },

    ask: async () => (await askWith()).match(/.{4}/g).join(" "),

    askLinked: async () => ({ target: deviceId, code: await askWith({ linked: true }) }),

    approveLinked: async (target, code) => grantTo(target, await splitCode(code, target), { linked: true }),

    async approve(asks, typed) {
      const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (code.length !== CODE_CHARS) return false;
      for (const { id: target, code_check } of asks) {
        const parts = await splitCode(code, target);
        if (parts.proof !== code_check) continue;
        await grantTo(target, parts);
        return true;
      }
      return false;
    },

    startFresh: () =>
      withEngine(async ({ save }) => {
        const own = { id: crypto.randomUUID(), key: toBase64(random(KEY_BYTES)) };
        await post("fresh", { id: own.id });
        await adopt(save, own);
      }),
  };
}
