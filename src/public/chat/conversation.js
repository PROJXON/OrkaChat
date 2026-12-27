import { openComposer, touch } from "./composer.js";
import { arrange, avatar, dayName, el, icon, loader, retryError, showIcon, smallButton } from "./dom.js";
import { driveCards } from "./drive.js";
import { encryptionButton, encryptionDialog } from "./encryption.js";
import { fileList } from "./files.js";
import { nameOf } from "./list.js";
import { manageMembers } from "./members.js";
import { confirmDelete, openMenu } from "./message-menu.js";
import { messageRow, noticeRow, pendingRow, personName, securedLine, seenText, typingText } from "./message-view.js";
import { canModerate, isMuted, postingBlock } from "./moderation.js";
import { reportDialog } from "./safety.js";
import { showStatus, statusText } from "./status-picker.js";
import { openAsk, switchText } from "./switching.js";

const NEAR_BOTTOM = 80;
const NEAR_TOP = 200;
const FLASH_MS = 1600;
const MAX_TIMER_MS = 2 ** 31 - 2;

export function openConversation(parent, store, id, { focused = true, onSettings }) {
  const chat = store.chats.get(id);
  const name = nameOf(chat);
  const cache = new Map();
  let stick = true;
  let unmuting = 0;

  const loading = loader("Loading messages");
  const failed = retryError("Messages couldn't be loaded.", () => store.loadOlder(id));
  const older = el("button", { type: "button", class: "ok-btn sm outlined older", click: () => store.loadOlder(id) }, "Load older messages");
  const hint = el("p", { class: "loading" }, `Say hello to ${name}`);
  const thread = el("div", { class: "thread", role: "log", "aria-label": `Messages with ${name}`, tabindex: "0", scroll: onScroll });

  const composer = openComposer(store, chat, name, () => {
    stick = true;
  });
  const gone = el("p", { class: "note", hidden: true });
  const info = (comparing) => encryptionDialog(node, store, chat, comparing);
  const about = encryptionButton(store, chat, () => info());
  const shared = chat.group ?? chat.channel;
  const members = shared && el("button", { type: "button", class: "iconbtn info", "aria-label": "Members", "data-tip": "Members", click: () => manageMembers(node, store, chat) }, icon("people"));
  const settings = el("button", { type: "button", class: "iconbtn info", "aria-label": "Chat settings", "data-tip": "Chat settings", click: onSettings }, icon("settings"));
  const title = el("h1", {}, name);
  const back = el("a", { class: "iconbtn on-phone", href: "/#/", "aria-label": "Back to conversations" }, icon("left"));
  const face = avatar(name);
  const presence = el("span", { class: "ok-sr" });
  const typing = el("p", { class: "typing", "aria-live": "polite" });
  const secured = securedLine();
  const node = el("section", { class: "chat", "aria-label": `Conversation with ${name}` }, el("header", { class: "chat-head" }, back, face, title, presence, members, about.node, settings), secured, thread, el("div", { class: "composer-wrap" }, typing, composer.node, gone));

  function cached(key, sources, make) {
    const old = cache.get(key);
    if (old?.sources.length === sources.length && sources.every((s, i) => s === old.sources[i])) return old.node;
    const made = { sources, node: make() };
    cache.set(key, made);
    return made.node;
  }

  const isActive = () => chat.other?.active !== false && !chat.channel?.archived;
  const canPost = () => isActive() && !postingBlock(store, chat);

  function blockedText() {
    if (isActive()) return postingBlock(store, chat);
    return chat.channel ? "This channel is archived. You can still read it." : `${name} no longer has access to OrkaChat.`;
  }

  function awaitUnmute() {
    clearTimeout(unmuting);
    const left = (chat.channel?.muted_until ?? 0) - Date.now();
    if (left > 0 && left < MAX_TIMER_MS) unmuting = setTimeout(render, left + 1);
  }

  async function onJump(messageId, button) {
    stick = false;
    button?.setAttribute("aria-busy", "true");
    const isShown = await store.reach(id, messageId);
    button?.removeAttribute("aria-busy");
    if (!thread.isConnected) return;
    const row = isShown && thread.querySelector(`[data-id="${messageId}"]`);
    if (!row) {
      thread.scrollTop = 0;
      return;
    }
    stick = false;
    row.scrollIntoView({ block: "center" });
    row.classList.add("flash");
    setTimeout(() => row.classList.remove("flash"), FLASH_MS);
  }

  function onReact(messageId, emoji) {
    composer.fail("");
    store.react(id, messageId, emoji).catch((err) => {
      console.error("could not save a reaction:", err);
      composer.fail("The reaction couldn't be saved. Try again.");
    });
  }

  const onReply = ({ message }) => composer.reply(message.id);

  function onPick({ message, reactions }, button) {
    openMenu(node, button, { picked: reactions.get(store.userId)?.emoji ?? [], onReact: (emoji) => onReact(message.id, emoji), actions: [] });
  }

  const canDelete = ({ message }) => message.sender_id === store.userId || canModerate(store, chat);
  const canReport = ({ message, content }) => !!content && message.sender_id !== store.userId;

  function onMenu(entry, button) {
    const { message, content } = entry;
    const mine = message.sender_id === store.userId;
    const actions = [];
    if (content && canPost() && mine && message.encrypted === chat.encrypted) actions.push({ name: "edit", label: "Edit", run: () => composer.edit(entry) });
    if (canReport(entry)) actions.push({ name: "flag", label: "Report", run: () => reportDialog(node, store, chat, entry) });
    if (canDelete(entry)) actions.push({ name: "trash", label: "Delete", run: () => confirmDelete(node, store, id, message.id, composer.focus) });
    openMenu(node, button, { actions });
  }

  function entryRow(entry) {
    const replyTo = entry.content?.reply_to;
    const quote = replyTo ? store.quoted(chat, replyTo) : null;
    const active = isActive() && !isMuted(chat) && !chat.blocked;
    const canReply = canPost();
    const hasMenu = canDelete(entry) || canReport(entry);
    const inDrive = chat.in_drive && chat.encrypted === false;
    const sources = [entry, quote, active, canReply, hasMenu, personName(store, chat, entry.message.sender_id), inDrive, !!entry.content?.mentions.some(store.isMe)];
    return cached(entry.message.id, sources, () => {
      const files = fileList(node, id, entry.content?.files ?? [], inDrive);
      const cards = driveCards(store.userId, entry.content?.text ?? "", () => stick && toBottom());
      return messageRow(store, chat, entry, { quote, files, cards, active, canReply, hasMenu, onJump, onReact, onPick, onReply, onMenu });
    });
  }

  const unsentRow = (p) => pendingRow(p, name, !!chat.group, { onRetry: () => store.send(id, p.content, p.id), onDiscard: () => store.discard(id, p.id) });

  const changeRow = () => noticeRow(`${name}'s encryption keys changed because a device was added. Verify them again to be sure it's theirs.`, smallButton("Verify", "outlined", () => info(true)));

  function notices(since) {
    const keys = (store.person(chat.other?.id)?.changes ?? []).map((at) => ({ at, key: `keys:${at}`, source: at, make: changeRow }));
    const switches = chat.switches.map((change, i) => {
      const text = switchText(store, chat, change);
      return { at: change.at, key: `switch:${i}`, source: text, make: () => noticeRow(text) };
    });
    return [...keys, ...switches].filter(({ at }) => at >= since).sort((a, b) => a.at - b.at);
  }

  function timeline() {
    const messages = chat.loaded ? store.messagesOf(chat).map((entry) => ({ at: entry.message.sent_at, entry })) : [];
    const since = chat.more || !chat.loaded ? (messages[0]?.at ?? Infinity) : 0;
    const changes = notices(since);
    const out = [];
    for (const item of messages) {
      while (changes[0]?.at < item.at) out.push(changes.shift());
      out.push(item);
    }
    return [...out, ...changes];
  }

  function rows() {
    if (!chat.loaded && !chat.pending.size) return [chat.failed ? failed : loading];
    const out = chat.failed ? [failed] : chat.more ? [older] : [];
    let day = null;
    const seen = store.seenBy(chat);
    for (const { at, entry, key, source, make } of timeline()) {
      const next = dayName(at);
      if (next !== day) out.push(cached(`day:${next}`, [next], () => el("div", { class: "day" }, next)));
      day = next;
      out.push(entry ? entryRow(entry) : cached(key, [source], make));
      if (!entry || entry.message.id !== seen?.id) continue;
      const text = seenText(store, chat, seen.people);
      out.push(cached("seen", [text], () => el("div", { class: "seen", "aria-live": "off" }, text)));
    }
    const ask = openAsk(node, store, chat);
    if (ask) out.push(cached("ask", [ask.text], () => noticeRow(ask.text, ...ask.buttons())));
    for (const p of chat.pending.values()) out.push(cached(p.id, [p], () => unsentRow(p)));
    return out.length ? out : [hint];
  }

  const toBottom = () => {
    thread.scrollTop = thread.scrollHeight;
  };

  function read() {
    if (stick && chat.loaded && document.visibilityState === "visible") store.markRead(id);
  }

  function render() {
    const active = canPost();
    composer.node.hidden = !active;
    gone.hidden = active;
    gone.textContent = active ? "" : blockedText();
    awaitUnmute();
    title.textContent = nameOf(chat);
    showIcon(face, id, nameOf(chat), chat.channel?.icon);
    const status = store.statusOf(chat);
    showStatus(face, status);
    presence.textContent = statusText(status);
    const typed = active ? typingText(store, chat) : "";
    if (typing.textContent !== typed) typing.textContent = typed;
    about.render();
    secured.hidden = chat.encrypted !== true;
    composer.render();
    older.disabled = !!chat.loading;
    const anchor = stick ? null : [...thread.querySelectorAll(".line")].find((n) => n.offsetTop + n.offsetHeight > thread.scrollTop);
    const offset = anchor ? anchor.offsetTop - thread.scrollTop : 0;
    const held = thread.contains(document.activeElement) ? document.activeElement : null;
    const heldId = held?.closest("[data-id]")?.dataset.id;
    arrange(thread, rows());
    if (heldId && !held.isConnected) {
      const row = thread.querySelector(`[data-id="${heldId}"]`);
      (row?.querySelector(`[data-act="${held.dataset.act}"]`) ?? row?.querySelector('[data-act="menu"]'))?.focus({ preventScroll: true });
    }
    if (stick) toBottom();
    else {
      const kept = anchor?.isConnected ? anchor : anchor?.dataset.id && thread.querySelector(`[data-id="${anchor.dataset.id}"]`);
      if (kept) thread.scrollTop = kept.offsetTop - offset;
    }
    read();
    fill();
  }

  function fill() {
    if (chat.loaded && chat.more && !chat.failed && !chat.loading && thread.scrollTop < NEAR_TOP) store.loadOlder(id);
  }

  function onScroll() {
    stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < NEAR_BOTTOM;
    read();
    fill();
  }

  parent.replaceChildren(node);
  const unsubscribe = store.subscribe((changed) => (changed === null || changed === id) && render());
  const resized = new ResizeObserver(() => stick && toBottom());
  resized.observe(thread);
  document.addEventListener("visibilitychange", read);
  if (!chat.loaded) store.loadOlder(id);
  store.loadSeen(id);
  render();
  const focus = () => !touch.matches && composer.focus();
  if (focused) focus();

  return {
    id,
    focus,
    jump: (messageId) => onJump(messageId),
    close() {
      unsubscribe();
      resized.disconnect();
      clearTimeout(unmuting);
      composer.close();
      document.removeEventListener("visibilitychange", read);
      node.remove();
    },
  };
}
