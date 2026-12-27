import { ApiError, api } from "../live.js";
import { openContacts } from "./contacts.js";
import { openDevice } from "./device.js";
import { openEnvelopes } from "./envelope.js";
import { chatRecord, ghosts, openEpochs } from "./epochs.js";
import { epochRecord, openHistory } from "./history.js";
import { openLinks } from "./links.js";
import { openSwitches } from "./switches.js";
import { toBase64 } from "./vault.js";

export const UNREADABLE = "This message can't be read on this device";

const TRIES = 4;
const RETRY = new Set(["stale_epoch", "not_in_group", "devices_changed"]);

const plainOf = (kind, { text, ...details }) => (kind === "message" ? { body: text, details } : { body: JSON.stringify(details) });
const contentOf = (kind, { body, details }) => (kind === "message" ? { text: body, ...details } : JSON.parse(body));

export async function openMessages(userId, onContactChange) {
  const opened = await openDevice(userId);
  const { vault, withEngine, sign } = opened;
  const history = openHistory(userId, opened);
  const contacts = openContacts(userId, opened);
  const links = openLinks(opened);
  const switches = openSwitches(userId, opened, contacts, onContactChange);
  const { seal, unseal } = openEnvelopes(vault);
  const { sync, update } = openEpochs({ userId, vault, sign, contacts, onContactChange });

  const backUp = () => {
    links.flush().catch((err) => console.error("could not share earlier message keys yet:", err));
    history.flush().catch((err) => console.error("could not back up message keys yet:", err));
  };

  async function epochOf(id, epoch) {
    const known = await vault.get(epochRecord(id, epoch));
    if (known) return known;
    await withEngine(async (ctx) => {
      const chat = await vault.get(chatRecord(id));
      if (!chat || chat.epoch < epoch) await sync(ctx, id);
    });
    backUp();
    const synced = await vault.get(epochRecord(id, epoch));
    if (synced) return synced;
    await history.restore(id, epoch);
    const restored = await vault.get(epochRecord(id, epoch));
    if (restored || !(await vault.get(chatRecord(id)))?.full) return restored;
    await links.restore(id, epoch);
    return vault.get(epochRecord(id, epoch));
  }

  const isListed = (member, devices) => devices.some((d) => `${d.user_id}:${d.id}` === member.identity && d.public_key === toBase64(member.public_key));

  const settle = (id, devices) =>
    withEngine(async (ctx) => {
      for (let i = 0; i < TRIES; i++) {
        const synced = await sync(ctx, id);
        const { chat } = synced;
        if (!chat.epoch || (chat.joined && ctx.engine.members(id).every((m) => isListed(m, devices)))) return;
        await update(ctx, id, synced);
      }
      throw new ApiError(409, "devices_changed");
    }).finally(backUp);

  const post = (kind, id, content, messageId, encrypted, request) =>
    withEngine(async (ctx) => {
      if ((await switches.isOn(id)) !== encrypted) throw new ApiError(409, "encryption_changed");
      if (!encrypted) return (await request({ encrypted, ...plainOf(kind, content) })).message;
      let refused = null;
      for (let i = 0; i < TRIES; i++) {
        let chat = await vault.get(chatRecord(id));
        if (refused || !chat?.joined) {
          const synced = await sync(ctx, id);
          chat = synced.chat;
          if (!chat.joined || refused === "devices_changed") {
            await update(ctx, id, synced);
            ({ chat } = await sync(ctx, id));
          }
          if (!chat.joined) continue;
        }
        const body = await seal(ctx, kind, id, chat.epoch, messageId, content);
        try {
          return (await request({ encrypted, body, device_id: ctx.device.id, epoch: chat.epoch })).message;
        } catch (err) {
          if (!RETRY.has(err.code)) throw err;
          refused = err.code;
        }
      }
      throw new ApiError(409, refused ?? "stale_epoch");
    }).finally(backUp);

  return {
    history,
    contacts,
    switches,
    backUp,
    removeDevice: opened.remove,

    async tend(id, epoch, changed, isChannel) {
      const known = await vault.get(chatRecord(id));
      if ((!epoch && !isChannel) || (!changed && known?.joined && known.epoch >= epoch)) return;
      await withEngine(async (ctx) => {
        const me = { ...ctx.device, user_id: userId };
        for (let i = 0; i < TRIES; i++) {
          const synced = await sync(ctx, id);
          const { chat, page } = synced;
          if (chat.joined && !page.outdated && !ghosts(ctx.engine, me, id, page).length) return;
          await update(ctx, id, synced);
        }
      }).finally(backUp);
    },

    async compare(id, personId) {
      const { devices } = await api("/keys");
      await settle(id, devices);
      return contacts.compare(personId, devices);
    },

    send: (id, content, messageId, encrypted) =>
      post("message", id, content, messageId, encrypted, (body) => api(`/conversations/${id}/messages`, { method: "POST", body: { id: messageId, files: content.files.map((f) => f.id), ...body } })),
    edit: (id, content, messageId, encrypted) => post("message", id, content, messageId, encrypted, (body) => api(`/conversations/${id}/messages/${messageId}`, { method: "PUT", body })),
    react: (id, emoji, messageId, encrypted) => post("reaction", id, { emoji }, messageId, encrypted, (body) => api(`/conversations/${id}/reactions/${messageId}`, { method: "POST", body })),

    hasKey: async (id, epoch) => !!(await epochOf(id, epoch)),

    async read(id, message, otherId, kind = "message") {
      if (message.deleted) return { deleted: true };
      if (!message.encrypted) return (await switches.wasOff(id, message.seq, otherId)) ? { content: contentOf(kind, message) } : { unreadable: true };
      const epoch = await epochOf(id, message.epoch);
      if (!epoch) return { unreadable: true, keyless: true };
      try {
        return { content: await unseal(kind, id, message, epoch) };
      } catch (err) {
        console.error("could not decrypt a message:", err);
        return { unreadable: true };
      }
    },
  };
}
