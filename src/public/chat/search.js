import { clearIndexes, fold, matches, openIndex, wordsOf } from "../crypto/search-index.js";
import { api } from "../live.js";

export function openSearch({ chats, userId, keys, learnNames, isUnlocked, notify }) {
  const index = openIndex(userId);
  let started = false;
  let running = null;
  let again = false;
  let failed = false;

  async function updateAll() {
    failed = false;
    const reader = await keys();
    await index.keep(chats.keys());
    for (const chat of [...chats.values()].sort((a, b) => b.latest_at - a.latest_at)) {
      if (!started) return;
      try {
        if (await index.update(chat, reader)) notify();
      } catch (err) {
        console.error("could not prepare a chat for search:", err);
        failed = true;
      }
    }
  }

  function follow() {
    if (!started || !isUnlocked()) return;
    again = true;
    running ??= (async () => {
      while (again) {
        again = false;
        await updateAll();
      }
    })()
      .catch((err) => {
        console.error("could not prepare messages for search:", err);
        failed = true;
      })
      .finally(() => {
        running = null;
        notify();
      });
  }

  function current(results, words) {
    const out = [];
    for (const result of results) {
      const chat = chats.get(result.chat_id);
      if (!chat) continue;
      const entry = chat.entries.get(result.id);
      if (entry?.message.deleted) continue;
      const text = entry?.content?.text;
      if (text === undefined || text === result.text) out.push(result);
      else if (matches(fold(text), words)) out.push({ ...result, text });
    }
    return out;
  }

  clearIndexes(userId).catch((err) => console.error("could not clear old search indexes:", err));

  const learnSenders = (results) => {
    const ids = results.filter((r) => chats.get(r.chat_id)?.channel).map((r) => r.sender_id);
    return ids.length ? learnNames(ids) : null;
  };

  return {
    follow,
    current,
    learnSenders,

    forget() {
      started = false;
      return clearIndexes().catch((err) => console.error("could not clear the search index:", err));
    },

    start() {
      if (started && !failed) return;
      started = true;
      follow();
    },

    get state() {
      return running || !isUnlocked() ? "working" : failed ? "failed" : "ready";
    },

    get hasOpenMessages() {
      return [...chats.values()].some((chat) => chat.switches.some((s) => !s.encrypted));
    },

    find: (text) => index.find(wordsOf(text), [...chats.keys()]),

    async findOpen(text) {
      const { messages, more } = await api("/search", { method: "POST", body: { text } });
      const { read } = await keys();
      const results = [];
      for (const { conversation_id, ...message } of messages) {
        const chat = chats.get(conversation_id);
        if (!chat || message.encrypted) continue;
        const { content } = await read(chat.id, { ...message, reactions: [] }, chat.other?.id);
        if (typeof content?.text === "string") results.push({ id: message.id, chat_id: chat.id, sender_id: message.sender_id, sent_at: message.sent_at, text: content.text });
      }
      return { results, more };
    },
  };
}
