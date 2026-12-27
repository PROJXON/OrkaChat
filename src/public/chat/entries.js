import { api } from "../live.js";
import { isFile, MAX_FILES } from "./files.js";
import { cleanFormat } from "./rich.js";

export const EMOJI = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🙏", "👏", "🔥", "✅", "👀", "💯", "😄", "🤔", "👎", "🚀"];
export const MISSING = { missing: true };

const MAX_MENTIONS = 50;
const QUOTES_AT_ONCE = 50;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const messagesOf = (chat) =>
  [...chat.entries.values()].filter(({ message: m }) => !m.deleted && (!chat.more || m.seq >= chat.cursor)).sort((a, b) => a.message.seq - b.message.seq);

export function newest(chat) {
  let last = null;
  for (const e of chat.entries.values()) if (!e.message.deleted && !(last?.message.seq > e.message.seq)) last = e;
  return last;
}

export const summaryOf = ({ text, files }) => text || files.map((f) => f.name).join(", ");

export function toContent(content, encrypted) {
  if (typeof content?.text !== "string") return null;
  const { text, format, reply_to, mentions, files } = content;
  return {
    text,
    format: cleanFormat(format, text.length),
    reply_to: UUID.test(reply_to) ? reply_to : null,
    mentions: (Array.isArray(mentions) ? mentions : []).filter((m) => typeof m?.id === "string" && typeof m.name === "string" && m.name).slice(0, MAX_MENTIONS),
    files: (Array.isArray(files) ? files : [])
      .filter((f) => isFile(f, encrypted))
      .slice(0, MAX_FILES)
      .map(({ id, name, size, key, drive_id }) => (encrypted ? { id, name, size, key } : { id, name, size, drive_id })),
  };
}

function outdated(chat, message) {
  const old = chat.entries.get(message.id);
  if (!old) return false;
  const ahead = old.message.change_seq - message.change_seq;
  return ahead > 0 || (ahead === 0 && !old.retry);
}

export function place(chat, { stale, reactions = [], ...entry }) {
  const { id } = entry.message;
  const old = chat.entries.get(id);
  const merged = new Map(old?.reactions);
  let changed = false;
  for (const reaction of reactions) {
    const known = merged.get(reaction.raw.user_id);
    const ahead = known ? reaction.raw.seq - known.raw.seq : 1;
    if (ahead < 0 || (ahead === 0 && (known.emoji || !reaction.emoji))) continue;
    merged.set(reaction.raw.user_id, reaction);
    changed = true;
  }
  if (stale || outdated(chat, entry.message)) {
    if (old && changed) chat.entries.set(id, { ...old, reactions: merged });
    return;
  }
  chat.entries.set(id, { ...entry, reactions: merged });
  chat.pending.delete(id);
}

export function openEntries({ keys, learnNames, loadOlder, notify }) {
  async function decode(chat, message) {
    if (message.deleted) return {};
    const old = chat.entries.get(message.id);
    if (old?.content && message.encrypted && old.message.body === message.body) return { content: old.content };
    try {
      const result = await (await keys()).read(chat.id, message, chat.other?.id);
      if (result.unreadable) return result;
      const content = toContent(result.content, message.encrypted);
      return content ? { content } : { unreadable: true };
    } catch (err) {
      console.error("could not read a message yet:", err);
      return { retry: true };
    }
  }

  async function decodeReaction(chat, id, raw) {
    const { user_id: sender_id, device_id: sender_device_id, ...rest } = raw;
    try {
      const { content } = await (await keys()).read(chat.id, { ...rest, id, sender_id, sender_device_id }, chat.other?.id, "reaction");
      return { raw, emoji: Array.isArray(content?.emoji) ? EMOJI.filter((e) => content.emoji.includes(e)) : null };
    } catch (err) {
      console.error("could not read a reaction yet:", err);
      return { raw, emoji: null };
    }
  }

  async function open(chat, message) {
    const stale = outdated(chat, message);
    const [body, reactions] = await Promise.all([stale ? null : decode(chat, message), Promise.all(message.reactions.map((raw) => decodeReaction(chat, message.id, raw)))]);
    return { message, ...body, stale, reactions };
  }

  async function take(chat, messages, isWanted = () => true) {
    if (chat.channel) await learnNames(messages.flatMap((m) => [m.sender_id, ...m.reactions.map((r) => r.user_id)]));
    const opened = await Promise.all(messages.map((message) => open(chat, message)));
    if (!isWanted()) return;
    const last = newest(chat)?.message.id;
    for (const entry of opened) place(chat, entry);
    if (last && chat.entries.get(last).message.deleted && !chat.loaded) loadOlder(chat.id);
    notify(chat.id);
  }

  function retry(chat) {
    const again = [];
    for (const { message, retry, reactions } of chat.entries.values()) {
      const unread = [...reactions.values()].filter((r) => !r.emoji).map((r) => r.raw);
      if (retry || unread.length) again.push({ ...message, reactions: unread });
    }
    if (again.length) take(chat, again);
  }

  function reread(list) {
    for (const chat of list) {
      for (const [id, { message, reactions, unreadable }] of chat.entries) if (unreadable) chat.entries.set(id, { message, reactions, retry: true });
      retry(chat);
    }
  }

  async function loadQuotes(chat) {
    const ids = [...chat.wanted].slice(0, QUOTES_AT_ONCE);
    for (const id of ids) chat.wanted.delete(id);
    if (chat.wanted.size) loadQuotes(chat);
    try {
      const { messages } = await api(`/conversations/${chat.id}/messages?ids=${ids.join()}`);
      for (const id of ids) chat.quotes.set(id, MISSING);
      await take(chat, messages);
    } catch (err) {
      console.error("could not load the messages replied to:", err);
      for (const id of ids) chat.quotes.delete(id);
    }
  }

  function quoted(chat, id) {
    const entry = chat.entries.get(id);
    if (entry) return entry.message.deleted ? MISSING : entry;
    if (chat.quotes.has(id)) return chat.quotes.get(id);
    chat.quotes.set(id, null);
    if (!chat.wanted.size) queueMicrotask(() => loadQuotes(chat));
    chat.wanted.add(id);
    return null;
  }

  return { take, retry, reread, quoted };
}
