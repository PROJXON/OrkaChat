import { openMessages } from "../crypto/messages.js";
import { savedFor } from "../crypto/search-index.js";
import { actAs, api, connectLive } from "../live.js";
import { openAccount } from "./account-state.js";
import { openAlerts } from "./alerts.js";
import { chatOptions } from "./chat-options.js";
import { messagesOf, newest, openEntries } from "./entries.js";
import { openFeed } from "./feed.js";
import { openGroups } from "./groups.js";
import { openLiveStatus } from "./live-status.js";
import { EVERYONE, groupTag, isMentioned } from "./mentions.js";
import { openOutbox } from "./outbox.js";
import { loadPeople } from "./people.js";
import { openSearch } from "./search.js";
import { openSwitchState } from "./switch-state.js";

const NEW_CHAT_MS = 2 * 60 * 1000;

export function openStore(userId, onOpen) {
  actAs(userId);
  const chats = new Map();
  const listeners = new Set();
  let status = "connecting";
  let ready = false;
  let isAdmin = false;
  let myStatus = null;
  let isWarned = false;
  let orgGroups = new Set();
  let opening = null;
  const names = new Map([[userId, "You"]]);
  let learning = Promise.resolve();
  const saved = savedFor(userId);
  const previews = new Map();
  let markListed;
  const listed = new Promise((resolve) => (markListed = resolve));

  const notify = (id = null) => {
    for (const listener of [...listeners]) listener(id);
  };

  const keys = () =>
    (opening ??= openMessages(userId, () => account.contactChanged()).catch((err) => {
      opening = null;
      throw err;
    }));

  function learnNames(ids) {
    learning = learning
      .then(async () => {
        const isKnown = () => ids.every((id) => names.has(id));
        if (isKnown()) return;
        const people = loadPeople(userId);
        const updated = people.fresh.then((found) => {
          for (const p of found) names.set(p.id, p.name);
        });
        updated.then(
          () => notify(),
          () => undefined,
        );
        for (const p of (await people.saved) ?? []) if (!names.has(p.id)) names.set(p.id, p.name);
        if (isKnown()) return;
        await updated;
        for (const id of ids) if (!names.has(id)) names.set(id, "Former member");
      })
      .catch((err) => console.error("could not load people's names:", err));
    return learning;
  }

  const { take, retry, reread, quoted } = openEntries({ keys, learnNames, loadOlder: (id) => feed.loadOlder(id), notify });

  const liveStatus = openLiveStatus({ chats, userId, messagesOf, learnNames, notify });

  const isMe = (mention) => isMentioned(mention, userId, orgGroups);

  const alerts = openAlerts({ chats, userId, isMe, isQuiet: () => myStatus === "dnd", onOpen });

  const search = openSearch({ chats, userId, keys, learnNames, isUnlocked: () => ready && account.isUnlocked(), notify });

  const refresh = () => live.refresh();

  const account = openAccount({
    userId,
    chats,
    keys,
    notify,
    onUsable() {
      groups.tendAll();
      search.follow();
    },
    onUnlocked: () => reread(chats.values()),
  });

  const switches = openSwitchState({ chats, keys, learnNames, notify, isLocked: account.isLocked, refresh });
  const { isSettled, learnSwitches } = switches;

  const outbox = openOutbox({ chats, userId, keys, take, notify, isLocked: account.isLocked, isSettled, learnSwitches, refresh });

  const feed = openFeed({ chats, userId, listed, take, notify, liveStatus, alerts, onReceived: () => search.follow() });

  function adopt(c, isWanted) {
    let chat = chats.get(c.id);
    if (!chat) {
      chat = { id: c.id, entries: new Map(), pending: new Map(), covered: -1, read_seq: 0, unread: 0, latest_at: 0, cursor: 0, loaded: false, more: false, failed: false, loading: null, marking: 0, draft: { text: "", format: [] }, reply: null, mentions: [], files: [], quotes: new Map(), wanted: new Set(), reacting: null, encrypted: null, switches: [], seen: null, typing: new Map(), told_at: 0, heard: c.last_seq, cleared: c.cleared, begun: false };
      chats.set(c.id, chat);
    }
    if (c.cleared > chat.cleared) {
      const wasLoaded = chat.loaded;
      chat.entries.clear();
      chat.quotes.clear();
      Object.assign(chat, { cleared: c.cleared, loaded: false, more: false, cursor: 0, reply: null });
      if (wasLoaded) feed.loadOlder(c.id);
    }
    chat.nickname = c.nickname;
    chat.other = c.other;
    chat.claimed = c.encrypted;
    chat.switch_count = c.switches;
    chat.asked_by = c.asked_by;
    chat.epoch = c.epoch;
    chat.group = c.group;
    chat.channel = c.channel;
    chat.names = names;
    chat.alerts = c.alerts;
    chat.hidden = c.hidden;
    chat.in_drive = c.in_drive;
    chat.blocked = c.blocked;
    chat.group?.members.sort((a, b) => a.name.localeCompare(b.name));
    if (c.last_seq >= chat.covered) Object.assign(chat, { covered: c.last_seq, read_seq: c.read_seq, unread: c.unread, latest_at: c.latest?.sent_at ?? 0 });
    const taken = c.latest && take(chat, [c.latest], isWanted);
    if (!isSettled(chat)) learnSwitches(chat);
    return taken;
  }

  async function adoptNew(c) {
    await adopt(c);
    const { latest } = c;
    if (c.unread && latest && latest.sender_id !== userId && Date.now() - latest.sent_at < NEW_CHAT_MS) await alerts.consider(chats.get(c.id), [latest]);
  }

  async function showSaved() {
    const found = await saved.getList("chats");
    if (ready || !found) return;
    for (const c of found) {
      if (chats.has(c.id)) continue;
      previews.set(c.id, c.latest?.id);
      adopt(c, () => !ready);
    }
    notify();
  }

  function replaceSaved(c) {
    const chat = chats.get(c.id);
    if (!chat) return;
    chat.heard = Math.max(chat.heard, c.last_seq);
    const shown = previews.get(c.id);
    if (shown !== c.latest?.id) chat.entries.delete(shown);
  }

  function recover() {
    for (const chat of chats.values()) {
      if (chat.failed) feed.loadOlder(chat.id);
      if (!isSettled(chat)) learnSwitches(chat);
      retry(chat);
    }
  }

  const groups = openGroups({ chats, keys, reread, isUnlocked: account.isUnlocked, refresh });

  const live = connectLive({
    onStatus(next, isRoutine) {
      status = next;
      if (["signed_out", "inactive", "suspended"].includes(next)) search.forget();
      if (next === "online") {
        account.refresh();
        recover();
        liveStatus.reload(isRoutine);
      }
      notify();
    },
    onConversations(conversations, admin, ownStatus, warned, groupNames) {
      orgGroups = new Set(groupNames);
      isAdmin = admin;
      isWarned = warned;
      myStatus = ownStatus;
      saved.putList("chats", conversations);
      const current = new Set(conversations.map((c) => c.id));
      for (const chat of chats.values()) {
        if (current.has(chat.id)) chat.begun = false;
        else if (!chat.begun) {
          chats.delete(chat.id);
          live.forget(chat.id);
        }
      }
      if (!ready) conversations.forEach(replaceSaved);
      for (const c of conversations) (ready && !chats.has(c.id) ? adoptNew : adopt)(c);
      ready = true;
      markListed();
      notify();
      groups.tendAll();
      search.follow();
      if (status === "online") liveStatus.loadNew();
    },
    onSeen: liveStatus.onSeen,
    onTyping: liveStatus.onTyping,
    onPresence: liveStatus.onPresence,
    onGroup: (id) => groups.tend(id, { changed: true }),
    onEpoch(id, epoch) {
      const chat = chats.get(id);
      if (!chat?.group && !chat?.channel) return;
      chat.epoch = Math.max(chat.epoch, epoch);
      groups.tend(id);
    },
    onMessages: feed.receive,
    onRead: feed.setRead,
    onDevices: account.refresh,
    onKeys: account.refreshPeople,
  });

  showSaved().catch((err) => console.error("could not show the saved chats:", err));

  async function begin(body) {
    const { conversation } = await api("/conversations", { method: "POST", body });
    adopt(conversation);
    chats.get(conversation.id).begun = true;
    live.track(conversation.id, conversation.last_seq);
    account.refreshPeople();
    if (status === "online") liveStatus.loadNew();
    notify(conversation.id);
    return conversation.id;
  }

  return {
    ...groups.actions,
    ...account.actions,
    ...switches.actions,
    ...outbox,
    ...chatOptions({ chats, notify }),
    userId,
    chats,
    search,
    messagesOf,
    newest,
    loadOlder: feed.loadOlder,
    reach: feed.reach,
    markRead: feed.markRead,
    statusOf: liveStatus.statusOf,
    seenBy: liveStatus.seenBy,
    loadSeen: liveStatus.loadSeen,
    tellTyping: liveStatus.tellTyping,

    get status() {
      return status;
    },

    get account() {
      return account.current;
    },

    get isAdmin() {
      return isAdmin;
    },

    get myStatus() {
      return myStatus;
    },

    get unread() {
      let unread = 0;
      for (const chat of chats.values()) if (chat.alerts !== "none" && !chat.hidden) unread += chat.unread;
      return unread;
    },

    async setStatus(wanted) {
      myStatus = (await api("/status", { method: "POST", body: { status: wanted } })).status;
      notify();
    },

    get isWarned() {
      return isWarned;
    },

    async dismissWarning() {
      await api("/warning/seen", { method: "POST", body: {} });
      isWarned = false;
      notify();
    },

    async deleteChat(id) {
      await api(`/conversations/${id}/delete`, { method: "POST", body: {} });
      chats.delete(id);
      live.forget(id);
      notify();
      search.follow();
    },

    get ready() {
      return ready;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    listed() {
      const at = (chat) => Math.max(newest(chat)?.message.sent_at ?? (chat.latest_at || ((chat.group ?? chat.channel)?.joined_at ?? 0)), ...[...chat.pending.values()].map((p) => p.at));
      return [...chats.values()]
        .filter((c) => c.group || c.channel || c.covered > c.cleared || c.pending.size)
        .map((chat) => ({ chat, at: at(chat) }))
        .sort((a, b) => b.at - a.at);
    },

    start: (personId) => begin({ user_id: personId }),
    startGroup: (name, user_ids, full_history) => begin({ name, user_ids, full_history }),

    quoted,
    isMe,

    async tagsOf(id) {
      if (chats.get(id).other) return [];
      const everyone = { ...EVERYONE, detail: "Everyone in this chat" };
      try {
        const { groups: found } = await api(`/conversations/${id}/org-groups`);
        return [everyone, ...found.map(groupTag)];
      } catch (err) {
        console.error("could not load the org groups in this chat:", err);
        return [everyone];
      }
    },

    async membersOf(id) {
      const { group, other, channel } = chats.get(id);
      const people = channel ? (await api(`/conversations/${id}/people`)).people : (group?.members ?? [other]);
      return people.filter((p) => p.id !== userId);
    },
  };
}
