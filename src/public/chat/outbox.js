import { ApiError, api, codeOf } from "../live.js";
import { place, toContent } from "./entries.js";
import { uploadFiles } from "./files.js";

export function openOutbox({ chats, userId, keys, take, notify, isLocked, isSettled, learnSwitches, refresh }) {
  async function deliver(chat, encrypted, work) {
    try {
      if (encrypted && isLocked()) throw new ApiError(403, "device_locked");
      if (!isSettled(chat)) await learnSwitches(chat);
      if (chat.encrypted !== encrypted || chat.claimed !== encrypted) throw new ApiError(409, "encryption_changed");
      return await work(await keys());
    } catch (err) {
      if (codeOf(err) === "encryption_changed") refresh().catch((e) => console.error("could not refresh the conversations:", e));
      throw err;
    }
  }

  return {
    async send(id, content, messageId = crypto.randomUUID()) {
      const chat = chats.get(id);
      const encrypted = chat.encrypted ?? true;
      const at = chat.pending.get(messageId)?.at ?? Date.now();
      chat.pending.set(messageId, { id: messageId, content, at, error: null });
      chat.told_at = 0;
      notify(id);
      try {
        const { message, sent } = await deliver(chat, encrypted, async (crypto) => {
          const sent = { ...content, files: await uploadFiles(id, content.files, encrypted) };
          return { sent, message: await crypto.send(id, sent, messageId, encrypted) };
        });
        place(chat, { message, content: toContent({ ...sent, files: message.details?.files ?? sent.files }, encrypted) });
      } catch (err) {
        console.error("could not send a message:", err);
        if (codeOf(err) === "files_missing") for (const file of content.files) file.id = null;
        if (chat.pending.has(messageId)) chat.pending.set(messageId, { id: messageId, content, at, error: codeOf(err) });
      }
      notify(id);
    },

    async edit(id, messageId, content) {
      const chat = chats.get(id);
      const { encrypted } = chat.entries.get(messageId).message;
      const message = await deliver(chat, encrypted, (crypto) => crypto.edit(id, content, messageId, encrypted));
      place(chat, { message, content: toContent(content, encrypted) });
      notify(id);
    },

    react(id, messageId, emoji) {
      const chat = chats.get(id);
      const run = async () => {
        const mine = chat.entries.get(messageId).reactions.get(userId)?.emoji ?? [];
        const next = mine.includes(emoji) ? mine.filter((e) => e !== emoji) : [...mine, emoji];
        const encrypted = chat.encrypted ?? true;
        await take(chat, [await deliver(chat, encrypted, (crypto) => crypto.react(id, next, messageId, encrypted))]);
      };
      chat.reacting = (chat.reacting ?? Promise.resolve()).catch(() => {}).then(run);
      return chat.reacting;
    },

    discard(id, messageId) {
      chats.get(id).pending.delete(messageId);
      notify(id);
    },

    async remove(id, messageId) {
      const { message } = await api(`/conversations/${id}/messages/${messageId}`, { method: "DELETE" });
      await take(chats.get(id), [message]);
    },
  };
}
