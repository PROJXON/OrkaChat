import { accountNotice } from "./account.js";
import { alertNotice } from "./alert-settings.js";
import { browseChannels } from "./channels.js";
import { countText, el, listNote, smallButton } from "./dom.js";
import { newGroup } from "./group-dialogs.js";
import { conversationList } from "./list.js";
import { findPerson } from "./people.js";
import { warningNotice } from "./safety.js";
import { connectionStatus, endedCard, hasEnded } from "./status.js";
import { openStore } from "./store.js";
import { widgetSettings } from "./widget-settings.js";
import { chatWindow, size } from "./window.js";

const PASS_WAIT_MS = 8000;
const THEMES = ["light", "hybrid", "dark"];

const root = document.documentElement;
const { host } = root.dataset;
const byId = (id) => document.getElementById(id);
const dock = byId("dock");
const toggle = byId("dock-toggle");
const body = byId("dock-body");
const desk = byId("windows");
const made = new Map();
const shown = new Set();
const tell = (message) => parent.postMessage({ orkaChat: message }, host);

let givePass = () => {};
let signing = null;
let leaving = false;
let refused = false;
let store = null;
let wanted = null;
let target = null;
let wantsSettings = false;

const isMini = () => "mini" in dock.dataset;

function ask(what, id, messageId = null) {
  wanted = what === "open" ? id : null;
  target = messageId;
  wantsSettings = false;
  tell({ [what]: id });
}

function openSettings(id) {
  ask("open", id);
  wantsSettings = true;
}

function askPass() {
  return new Promise((resolve) => {
    givePass = resolve;
    setTimeout(() => resolve(""), PASS_WAIT_MS);
    tell("pass");
  });
}

async function redeem(pass) {
  const res = await fetch("/widget/pass", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pass }) });
  if (res.status === 403) return { problem: "You don't have access to OrkaChat." };
  return res.ok ? await res.json() : {};
}

function start(user) {
  const open = (id, messageId) => ask("open", id, messageId);
  store = openStore(user, (id) => open(id));
  let started = false;
  let told = 0;
  const list = conversationList(store, { onOpen: open, onNew: () => findPerson(store, open, () => newGroup(store, open)), onChannels: () => browseChannels(store, open), onSettings: openSettings });
  const badge = byId("dock-unread");
  const gear = byId("dock-settings");
  gear.addEventListener("click", widgetSettings(store));

  function count() {
    const { unread } = store;
    if (unread !== told) tell({ unread });
    told = unread;
    const text = countText(unread);
    badge.textContent = text;
    badge.hidden = !unread;
    toggle.setAttribute("aria-label", unread ? `Team chat, ${text} unread` : "Team chat");
    if (started || !store.ready) return;
    started = true;
    tell("started");
  }

  const main = [warningNotice(store), accountNotice(store), alertNotice(true), list.node];
  const locked = el(
    "div",
    { class: "notice" },
    el("span", {}, "This browser can't read your messages yet. Confirm it's you to unlock them."),
    el("a", { class: "ok-btn sm tonal", href: "/", target: "_blank", rel: "noopener" }, "Unlock"),
  );

  function guard() {
    const isLocked = !!store.account?.locked;
    locked.hidden = !isLocked;
    list.node.hidden = isLocked;
    gear.hidden = isLocked;
  }

  function closeLeft() {
    for (const id of shown) if (!store.chats.has(id)) ask("close", id);
  }

  function end() {
    if (!hasEnded(store)) return;
    for (const stop of watching) stop();
    for (const id of shown) {
      made.get(id).hide();
      ask("close", id);
    }
    shown.clear();
    made.clear();
    for (const dialog of document.querySelectorAll("body>dialog[open]")) dialog.close();
    gear.hidden = true;
    badge.hidden = true;
    toggle.setAttribute("aria-label", "Team chat");
    tell({ unread: 0 });
    body.replaceChildren(el("div", { class: "gate" }, endedCard(store)));
  }

  const watching = [count, closeLeft, guard, end].map((listener) => store.subscribe(listener));
  count();
  guard();
  body.replaceChildren(connectionStatus(store), locked, ...main);
}

async function signIn() {
  refused = false;
  body.replaceChildren(listNote("Loading…"));
  let result = {};
  try {
    const pass = await askPass();
    if (pass && !leaving) result = await redeem(pass);
  } catch (err) {
    console.error("could not sign in:", err);
  }
  if (leaving) return;
  if (result.user) return start(result.user);
  refused = true;
  const again = smallButton("Try again", "tonal", () => (signing = signIn()));
  body.replaceChildren(el("p", { class: "list-note", role: "alert" }, result.problem ?? "OrkaChat couldn't sign you in."), again);
}

async function leave() {
  leaving = true;
  givePass("");
  await signing;
  await store?.search.forget();
  await fetch("/widget/sign-out", { method: "POST", keepalive: true }).catch(() => {});
  tell("signed-out");
}

function showDock(panel) {
  if (!panel || panel.mini) {
    if (body.contains(document.activeElement)) toggle.focus();
    for (const dialog of document.querySelectorAll("body>dialog[open]")) dialog.close();
  }
  dock.hidden = !panel;
  if (!panel) return;
  size(dock, panel);
  root.style.setProperty("--right", panel.right);
  root.style.setProperty("--wide", panel.width);
  toggle.setAttribute("aria-expanded", String(!panel.mini));
}

function showWindows(panels) {
  if (!store) return;
  const held = desk.contains(document.activeElement);
  for (const id of shown) {
    if (panels.some((p) => p.id === id)) continue;
    made.get(id).hide();
    shown.delete(id);
  }
  for (const id of made.keys()) if (!shown.has(id) && !store.chats.has(id)) made.delete(id);
  for (const panel of panels) {
    const { id } = panel;
    if (hasEnded(store) || !store.chats.has(id)) {
      ask("close", id);
      continue;
    }
    if (!made.has(id)) made.set(id, chatWindow(store, id, ask));
    const chat = made.get(id);
    if (!shown.has(id)) desk.append(chat.node);
    shown.add(id);
    chat.show(panel, wanted === id);
    if (wanted !== id) continue;
    wanted = null;
    if (wantsSettings) chat.settings();
    wantsSettings = false;
    if (target) chat.jump(target);
    target = null;
  }
  if (held && !desk.contains(document.activeElement)) toggle.focus();
}

addEventListener("message", (e) => {
  if (e.source !== parent || e.origin !== host) return;
  const next = e.data?.orkaChat;
  if (next === "sign-out") return void leave();
  if (!next || typeof next !== "object") return;
  if ("pass" in next) return givePass(next.pass);
  if (THEMES.includes(next.theme)) root.dataset.hostTheme = next.theme;
  window.orkaUi.apply();
  const wasMini = isMini();
  showDock(next.dock);
  if (refused && wasMini && next.dock && !next.dock.mini) signing = signIn();
  showWindows(next.windows);
});

toggle.addEventListener("click", () => tell(isMini() ? "open" : "mini"));
byId("dock-close").addEventListener("click", () => tell("close"));
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.isComposing || document.querySelector("dialog[open]")) return;
  const chat = e.target.closest("[data-chat]");
  if (chat) return void ("mini" in chat.dataset || ask("mini", chat.dataset.chat));
  if (!dock.hidden && !isMini()) tell("mini");
});

tell("ready");
signing = signIn();
