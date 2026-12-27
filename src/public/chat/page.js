import { accountNotice, lockedNotice, pinDialog } from "./account.js";
import { alertNotice, alertSettings } from "./alert-settings.js";
import { ariaPanel } from "./aria.js";
import { channelAdmin } from "./admin.js";
import { driveAdmin } from "./admin-drive.js";
import { peopleAdmin } from "./admin-people.js";
import { limitsAdmin, logAdmin, reportsAdmin } from "./admin-reports.js";
import { channelHub, hiddenChats } from "./channels.js";
import { openChatSettings } from "./chat-settings.js";
import { openConversation } from "./conversation.js";
import { deviceList } from "./devices.js";
import { countText, el } from "./dom.js";
import { newGroup } from "./group-dialogs.js";
import { conversationList, nameOf } from "./list.js";
import { findPerson } from "./people.js";
import { warningNotice } from "./safety.js";
import { onSignOut } from "./sign-out.js";
import { connectionStatus, endedCard, hasEnded } from "./status.js";
import { statusPicker } from "./status-picker.js";
import { openStore } from "./store.js";
import { unlockView } from "./unlock.js";

const CHAT = /^#\/chat\/([0-9a-f-]{36})(\/settings)?$/;
const MESSAGE = /^#\/chat\/([0-9a-f-]{36})\/at\/([0-9a-f-]{36})$/;
const UNLOCK = ["#/unlock", "#/unconfirmed"];
const PIN_OFFERED ="orkachat-pin-offered";
const CRUMBS = { list: ["Chats", "comment"], channels: ["Channels", "channel"], settings: ["Settings", "settings"], admin: ["Admin", "admin"], unlock: ["Unlock messages", "lock"] };

const root = document.documentElement;
const byId = (id) => document.getElementById(id);
const main = byId("main");
const aria = ariaPanel(byId("aria-open"));
const store = openStore(main.dataset.user, (id) => open(id));

let target = null;
const open = (id, messageId = null) => {
  target = messageId && { id, messageId };
  if (location.hash === `#/chat/${id}`) route();
  else location.hash = `#/chat/${id}`;
};
const openSettings = (id) => {
  location.hash = `#/chat/${id}/settings`;
};
const find = () => findPerson(store, open, () => newGroup(store, open));

const list = conversationList(store, { onOpen: open, onNew: find, onChannels: () => (location.hash = "#/channels"), onSettings: openSettings });
const hub = channelHub(store, open);
const devices = deviceList(store);
const log = logAdmin();
const limits = limitsAdmin(store.userId, log.load);
const reports = reportsAdmin(store.userId, () => {
  limits.load();
  log.load();
});
const adminCards = byId("admin") ? [reports, limits, peopleAdmin(), channelAdmin(), driveAdmin(store.userId), log] : [];
const admin = {
  load() {
    for (const card of adminCards) card.load();
  },
};
const pages = { "#/channels": ["channels", hub], "#/settings": ["settings", devices], ...(adminCards.length && { "#/admin": ["admin", admin] }) };
const unconfirmed =location.hash === "#/unconfirmed";
let conversation = null;
let unlocking = null;
let isFinding = location.hash === "#/new";
const [, sentChat, sentMessage] = MESSAGE.exec(location.hash) ?? [];
if (sentChat) target = { id: sentChat, messageId: sentMessage };
if (isFinding || sentChat) history.replaceState(null, "", sentChat ? `#/chat/${sentChat}` : "#/");

function lock() {
  if (unlocking) return;
  unlocking = unlockView(store, unconfirmed, main.dataset.linked.split(" ").filter(Boolean));
  byId("unlock").replaceChildren(unlocking.node);
  if (UNLOCK.includes(location.hash)) route();
}

function unlock() {
  unlocking.close();
  unlocking = null;
  byId("unlock").replaceChildren();
  if (!UNLOCK.includes(location.hash)) return;
  history.replaceState(null, "", "#/");
  route();
}

function offerPin() {
  const { pin } = store.account;
  byId("pin-button").textContent = pin.state === "set" ? "Change PIN" : "Set PIN";
  byId("pin-button").hidden = false;
  if (pin.state !== "none" || sessionStorage.getItem(PIN_OFFERED)) return;
  sessionStorage.setItem(PIN_OFFERED, "1");
  pinDialog(store);
}

function show(view) {
  root.dataset.view = view;
  byId("unlock").hidden = view !== "unlock";
  byId("empty").hidden = view !== "list";
  byId("conversation").hidden = view !== "chat";
  for (const [name] of Object.values(pages)) {
    byId(name).hidden = view !== name;
    if (view === name) byId(`${name}-link`).setAttribute("aria-current", "page");
    else byId(`${name}-link`).removeAttribute("aria-current");
  }
  for (const tab of document.querySelectorAll(".tabbar [data-tab]")) {
    const own = ["list", "channels", "settings"].includes(view) ? view : "more";
    if (tab.dataset.tab === own) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  showCrumbs();
}

function showCrumbs() {
  const { view } = root.dataset;
  byId("tab-unread").textContent = countText(store.unread);
  byId("tab-unread").hidden = !store.unread;
  const chat = view === "chat" && store.chats.get(CHAT.exec(location.hash)?.[1]);
  const [page, pageIcon] = CRUMBS[view] ?? CRUMBS.list;
  const chatIcon = chat && (chat.channel ? "channel" : chat.group ? "people" : "comment");
  byId("crumb-up").hidden = !chat;
  byId("crumb").textContent = chat ? nameOf(chat) : page;
  byId("crumb-icon").setAttribute("href", `#i-${chatIcon || pageIcon}`);
  document.title = `${page} · OrkaChat`;
}

function route() {
  const [, id = null, isSettings] = CHAT.exec(location.hash) ?? [];
  if (id && !store.chats.has(id)) {
    if (store.ready) location.replace("#/");
    return;
  }
  if (id && id === conversation?.id && !isSettings === !conversation.isSettings) return jump();
  conversation?.close();
  conversation = null;
  const [name, content] = pages[location.hash] ?? [unlocking && UNLOCK.includes(location.hash) ? "unlock" : "list"];
  show(id ? "chat" : name);
  if (isSettings) conversation = openChatSettings(byId("conversation"), store, id, { onBack: () => open(id), onOpen: open });
  else if (id) conversation = openConversation(byId("conversation"), store, id, { onSettings: () => openSettings(id) });
  else content?.load();
  list.select(id);
  jump();
}

function jump() {
  if (target && target.id === conversation?.id && !conversation.isSettings) conversation.jump(target.messageId);
  target = null;
}

function end() {
  unsubscribe();
  removeEventListener("hashchange", route);
  conversation?.close();
  unlocking?.close();
  document.body.replaceChildren(document.querySelector("body>.sprite"), el("main", { class: "gate" }, endedCard(store)));
}

function changed() {
  if (hasEnded(store)) return end();
  if (store.account?.locked) lock();
  else if (unlocking) unlock();
  if (store.account?.locked === false) offerPin();
  if (isFinding && store.ready && store.account) {
    isFinding = false;
    find();
  }
  showCrumbs();
  byId("empty-title").textContent = store.listed().length ? "Choose a conversation" : store.ready ? "No conversations yet" : "Loading…";
  if (conversation && !store.chats.has(conversation.id)) return location.replace("#/");
  if (!conversation && CHAT.test(location.hash)) route();
}

byId("chats").append(statusPicker(store), lockedNotice(store), warningNotice(store), accountNotice(store), alertNotice(false), list.node);
byId("alerts").append(alertSettings(store));
byId("channels").append(hub.node);
byId("hidden-chats").append(hiddenChats(store));
byId("devices").append(devices.node);
for (const card of adminCards) byId("admin").append(card.node);
byId("pin-button").addEventListener("click", () => pinDialog(store));
byId("status").append(connectionStatus(store));
byId("empty-new").addEventListener("click", find);
document.querySelector(".skip").addEventListener("click", (e) => {
  e.preventDefault();
  main.focus();
});
onSignOut(() => [store.search.forget(), aria.leave()]);
byId("profile").addEventListener("click", (e) => {
  if (e.target.closest('a[href^="/#"]')) byId("profile").hidePopover();
});
addEventListener("hashchange", route);
const unsubscribe = store.subscribe(changed);
changed();
route();
