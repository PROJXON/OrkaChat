import { api } from "../live.js";

const SPREAD_MS = 2000;
const MAX_SPREAD_MS = 10_000;
const SPREAD_PER_MEMBER_MS = 10;

const spreadOf = ({ channel }) => Math.min(MAX_SPREAD_MS, Math.max(SPREAD_MS, (channel?.members ?? 0) * SPREAD_PER_MEMBER_MS));

export function memberName(chat, id) {
  if (chat.channel) return chat.names.get(id) ?? "Member";
  return [...chat.group.members, ...chat.group.former].find((p) => p.id === id)?.name ?? "Former member";
}

export function openGroups({ chats, keys, isUnlocked, refresh, reread }) {
  const waiting = new Map();

  async function settle(id, changed) {
    const isWaiting = waiting.has(id);
    waiting.set(id, changed || !!waiting.get(id));
    if (isWaiting) return;
    await new Promise((resolve) => setTimeout(resolve, Math.random() * spreadOf(chats.get(id) ?? {})));
    const wasChanged = waiting.get(id);
    waiting.delete(id);
    await tendNow(id, wasChanged);
  }

  async function tendNow(id, changed) {
    const chat = chats.get(id);
    if (!(chat?.group || chat?.channel) || !isUnlocked()) return;
    try {
      await (await keys()).tend(id, chat.epoch, changed, !!chat.channel);
    } catch (err) {
      console.error("could not update a group's keys yet:", err);
    }
    reread([chat]);
  }

  const tend = (id, { changed = false } = {}) => settle(id, changed);

  async function change(id, action, body, area = "conversations") {
    await api(`/${area}/${id}/${action}`, { method: "POST", body });
    await refresh().catch((err) => console.error("could not refresh the conversations:", err));
    tendNow(id, true);
  }

  return {
    tend,

    tendAll() {
      for (const id of chats.keys()) tend(id);
    },

    actions: {
      addMembers: (id, user_ids) => change(id, "add", { user_ids }),
      removeMember: (id, user_id) => change(id, "remove", { user_id }),
      handOver: (id, user_id) => change(id, "hand-over", { user_id }),
      joinChannel: (id) => change(id, "join", {}, "channels"),
      leaveChannel: (id) => change(id, "leave", {}, "channels"),
      moderate: (id, action, body) => change(id, action, body, "channels"),
      editGroup:(id, name, members_add) => change(id, "edit", { name, members_add }),
    },
  };
}
