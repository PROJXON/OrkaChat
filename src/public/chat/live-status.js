import { api } from "../live.js";

const TELL_EVERY = 3000;
const TYPING_FOR = 6000;
const RELOAD_AFTER = 30 * 60_000;

export function openLiveStatus({ chats, userId, messagesOf, learnNames, notify }) {
  const online = new Set();
  const changes = new Map();
  let asked = new Set();
  let loadedAt = 0;

  function setOnline(id, isOnline) {
    if (isOnline) online.add(id);
    else online.delete(id);
  }

  async function load() {
    asked = new Set([...chats.values()].map((c) => c.other?.id));
    changes.clear();
    try {
      const status = await api("/status");
      loadedAt = Date.now();
      online.clear();
      for (const id of status.online) online.add(id);
      for (const [id, isOnline] of changes) setOnline(id, isOnline);
      notify();
    } catch (err) {
      console.error("could not check who is online:", err);
    }
  }

  function addSeen(chat, { user_id, read_seq, from_seq }) {
    if (read_seq >= (chat.seen.get(user_id)?.read_seq ?? 0)) chat.seen.set(user_id, { read_seq, from_seq });
  }

  async function loadSeen(id) {
    const chat = chats.get(id);
    chat.seen = new Map();
    try {
      const { reads } = await api(`/conversations/${id}/reads`);
      for (const read of reads) addSeen(chat, read);
      if (chat.channel && reads.length) await learnNames(reads.map((r) => r.user_id));
      notify(id);
    } catch (err) {
      console.error("could not load read receipts:", err);
    }
  }

  function stopTyping(chat, id) {
    clearTimeout(chat.typing.get(id));
    return chat.typing.delete(id);
  }

  return {
    load,
    loadSeen,
    isOnline: (chat) => !!chat.other?.active && online.has(chat.other.id),

    loadNew() {
      if ([...chats.values()].some((c) => c.other && !asked.has(c.other.id))) load();
    },

    reload(isRoutine) {
      if (!isRoutine || Date.now() - loadedAt > RELOAD_AFTER) load();
      for (const chat of chats.values()) if (chat.seen) loadSeen(chat.id);
    },

    onPresence(id, isOnline) {
      changes.set(id, isOnline);
      setOnline(id, isOnline);
      for (const chat of chats.values()) if (chat.other?.id === id) notify(chat.id);
    },

    async onSeen(id, read) {
      const chat = chats.get(id);
      if (!chat?.seen) return;
      addSeen(chat, read);
      if (chat.channel) await learnNames([read.user_id]);
      notify(id);
    },

    async onTyping(id, person) {
      const chat = chats.get(id);
      if (!chat) return;
      stopTyping(chat, person);
      const timer = setTimeout(() => {
        stopTyping(chat, person);
        notify(id);
      }, TYPING_FOR);
      chat.typing.set(person, timer);
      if (chat.channel) await learnNames([person]);
      notify(id);
    },

    onMessages(chat, messages) {
      for (const m of messages) if (m.seq === m.change_seq) stopTyping(chat, m.sender_id);
    },

    tellTyping(id) {
      const chat = chats.get(id);
      if (Date.now() - chat.told_at < TELL_EVERY) return;
      chat.told_at = Date.now();
      api(`/conversations/${id}/typing`, { method: "POST" }).catch((err) => console.error("could not show that you're typing:", err));
    },

    seenBy(chat) {
      if (!chat.seen?.size) return null;
      const readers = [...chat.seen];
      for (const { message } of messagesOf(chat).toReversed()) {
        if (message.sender_id !== userId) continue;
        const people = readers.filter(([, r]) => r.from_seq < message.seq && message.seq <= r.read_seq).map(([id]) => id);
        if (people.length) return { id: message.id, people };
      }
      return null;
    },
  };
}
