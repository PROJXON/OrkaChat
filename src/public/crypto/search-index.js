import { api } from "../live.js";
import { done, openVault } from "./vault.js";

const PREFIX = "orkachat-search-";
const BLOCK = 200;

const chatRecord = (id) => `chat:${id}`;
const cardRecord = (id) => `card:${id}`;
const listRecord = (name) => `list:${name}`;
const blocksOf =(id) => `block:${id}:`;

export const fold = (text) => ` ${(text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")}`;
export const wordsOf = (text) => fold(text).split(" ").filter(Boolean);
export const matches = (folded, words) => words.every((w) => folded.includes(` ${w}`));

const savers = new Map();
let ended = false;

export async function clearIndexes(keptUser = null) {
  ended ||= !keptUser;
  const kept = keptUser && PREFIX + keptUser;
  const found = (await indexedDB.databases()).map((d) => d.name).filter((name) => name.startsWith(PREFIX) && name !== kept);
  await Promise.all(found.map((name) => done(indexedDB.deleteDatabase(name))));
}

export function savedFor(userId) {
  if (!savers.has(userId)) savers.set(userId, openSaved(userId));
  return savers.get(userId);
}

function openSaved(userId) {
  let opening = null;
  const closed = () => (opening = null);
  const open = () =>
    (opening ??= openVault(PREFIX + userId, closed).catch((err) => {
      opening = null;
      throw err;
    }));

  async function put(records) {
    if (ended) return;
    const vault = await open();
    if (!ended) await vault.put(records);
  }

  return {
    getCard: async (id) => (await open()).get(cardRecord(id)),
    putCards: (cards) => put(Object.fromEntries(cards.map(([id, card]) => [cardRecord(id), card]))),

    async getList(name) {
      try {
        return await (await open()).get(listRecord(name));
      } catch (err) {
        console.error("could not read a saved list:", err);
        return null;
      }
    },

    putList: (name, list) => put({ [listRecord(name)]: list }).catch((err) => console.error("could not save a list:", err)),
  };
}

export function openIndex(userId) {
  const loaded = new Map();
  const checked = new Set();
  let opening = null;

  const closed = () => {
    opening = null;
    loaded.clear();
    checked.clear();
  };

  const open = () =>
    (opening ??= openVault(PREFIX + userId, closed).catch((err) => {
      opening = null;
      throw err;
    }));

  async function progressOf(vault, chat, hasKey) {
    const progress = (await vault.get(chatRecord(chat.id))) ?? { at: 0, keyless: {} };
    if (checked.has(chat.id)) return progress;
    const epochs = Object.keys(progress.keyless).map(Number);
    if (epochs.length && (await hasKey(chat.id, Math.max(...epochs)))) {
      progress.at = Math.min(...Object.values(progress.keyless));
      progress.keyless = {};
    }
    checked.add(chat.id);
    return progress;
  }

  async function takePage(vault, chat, progress, messages, read) {
    const blocks = {};
    for (const message of messages) {
      if (!message.encrypted) continue;
      const record = blocksOf(chat.id) + Math.floor(message.seq / BLOCK);
      blocks[record] ??= (await vault.get(record)) ?? {};
      delete blocks[record][message.id];
      if (message.deleted || message.epoch in progress.keyless) continue;
      const { content, keyless } = await read(chat.id, message, chat.other?.id);
      if (keyless) progress.keyless[message.epoch] = progress.at;
      if (typeof content?.text !== "string") continue;
      const { sender_id, sent_at } = message;
      blocks[record][message.id] = { sender_id, sent_at, text: content.text };
    }
    return blocks;
  }

  async function load(vault, id) {
    const stamp = (await vault.get(chatRecord(id)))?.stamp;
    if (!stamp) return [];
    const known = loaded.get(id);
    if (known?.stamp === stamp) return known.items;
    const blocks = await Promise.all((await vault.list(blocksOf(id))).map((record) => vault.get(record)));
    const items = blocks.flatMap((block) => Object.entries(block ?? {}).map(([messageId, item]) => ({ ...item, id: messageId, chat_id: id, folded: fold(item.text) })));
    loaded.set(id, { stamp, items });
    return items;
  }

  return {
    async keep(ids) {
      const vault = await open();
      const kept = new Set(ids);
      for (const record of await vault.list(chatRecord(""))) {
        const id = record.slice(chatRecord("").length);
        if (kept.has(id)) continue;
        loaded.delete(id);
        await vault.drop(record, blocksOf(id));
      }
    },

    async update(chat, { read, hasKey }) {
      const vault = await open();
      return navigator.locks.request(`${PREFIX}${userId}-${chat.id}`, async () => {
        const progress = await progressOf(vault, chat, hasKey);
        if ((progress.cleared ?? 0) < chat.cleared) {
          loaded.delete(chat.id);
          await vault.drop(chatRecord(chat.id), blocksOf(chat.id));
          Object.assign(progress, { at: chat.cleared, keyless: {}, cleared: chat.cleared });
        }
        if (progress.at >= chat.covered) return false;
        for (let more = true; more; ) {
          const page = await api(`/conversations/${chat.id}/messages?after=${progress.at}`);
          if (!progress.at && !page.messages.length) return false;
          const blocks = await takePage(vault, chat, progress, page.messages, read);
          more = page.more;
          progress.at = more ? page.messages.at(-1).change_seq : Math.max(progress.at, page.last_seq);
          progress.stamp = crypto.randomUUID();
          await vault.put({ ...blocks, [chatRecord(chat.id)]: progress });
        }
        return true;
      });
    },

    async find(words, ids) {
      const vault = await open();
      const lists = await Promise.all(ids.map((id) => load(vault, id)));
      return lists.flat().filter((item) => matches(item.folded, words));
    },
  };
}
