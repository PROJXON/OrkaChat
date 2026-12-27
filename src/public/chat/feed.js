import { api } from "../live.js";
import { messagesOf, newest } from "./entries.js";

export function openFeed({ chats, userId, listed, take, notify, liveStatus, alerts, onReceived }) {
  function setRead(id, { read_seq, unread }) {
    const chat = chats.get(id);
    if (!chat || read_seq < chat.read_seq) return;
    Object.assign(chat, { read_seq, unread });
    alerts.onRead(id, read_seq);
    notify(id);
  }

  const postRead = async (id, seq) => setRead(id, await api(`/conversations/${id}/read`, { method: "POST", body: { seq } }));

  function receive(id, messages) {
    const chat = chats.get(id);
    if (!chat) return;
    liveStatus.onMessages(chat, messages);
    let recount = false;
    for (const m of messages) {
      if (m.change_seq <= chat.covered) continue;
      chat.covered = m.change_seq;
      if (m.sender_id === userId || m.seq <= chat.read_seq) continue;
      if (m.seq === m.change_seq) chat.unread++;
      else if (m.deleted || !chat.entries.has(m.id)) recount = true;
    }
    if (recount) postRead(id, chat.read_seq).catch((err) => console.error("could not count unread messages:", err));
    const fresh = messages.filter((m) => m.seq > chat.heard && m.sender_id !== userId && !m.deleted);
    chat.heard = Math.max(chat.heard, messages.at(-1).change_seq);
    const taken = take(chat, messages);
    if (fresh.length) taken.then(() => alerts.consider(chat, fresh));
    onReceived();
  }

  function loadOlder(id) {
    const chat = chats.get(id);
    chat.failed = false;
    chat.loading ??= (async () => {
      try {
        await listed;
        const page = await api(`/conversations/${id}/messages${chat.loaded ? `?before=${chat.cursor}` : ""}`);
        await take(chat, page.messages);
        Object.assign(chat, { cursor: page.messages[0]?.seq ?? 0, more: page.more, loaded: true });
      } catch (err) {
        console.error("could not load messages:", err);
        chat.failed = true;
      }
      chat.loading = null;
      notify(id);
    })();
    return chat.loading;
  }

  return {
    setRead,
    receive,
    loadOlder,

    async reach(id, messageId) {
      const chat = chats.get(id);
      const isShown = () => chat.loaded && messagesOf(chat).some((e) => e.message.id === messageId);
      while (!isShown() && (chat.more || !chat.loaded)) {
        await loadOlder(id);
        if (chat.failed) return false;
      }
      return isShown();
    },

    async markRead(id) {
      const chat = chats.get(id);
      const seq = newest(chat)?.message.seq ?? 0;
      if (!chat.unread || seq <= chat.read_seq || seq === chat.marking) return;
      chat.marking = seq;
      try {
        await postRead(id, seq);
      } catch (err) {
        console.error("could not mark messages as read:", err);
        chat.marking = 0;
      }
    },
  };
}
