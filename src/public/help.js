import { accountNotice } from "./chat/account.js";
import { alertNotice } from "./chat/alert-settings.js";
import { ariaPanel } from "./chat/aria.js";
import { el } from "./chat/dom.js";
import { conversationList } from "./chat/list.js";
import { warningNotice } from "./chat/safety.js";
import { onSignOut } from "./chat/sign-out.js";
import { connectionStatus, endedCard, hasEnded } from "./chat/status.js";
import { openStore } from "./chat/store.js";

const COPIED_MS = 2000;

const byId = (id) => document.getElementById(id);
const go = (hash) => location.assign(`/${hash}`);
const open = (id, messageId = null) => go(`#/chat/${id}${messageId ? `/at/${messageId}` : ""}`);

const aria = ariaPanel(byId("aria-open"));
const store = openStore(byId("main").dataset.user, (id) => open(id));
const list = conversationList(store, { onOpen: open, onNew: () => go("#/new"), onChannels: () => go("#/channels"), onSettings: (id) => go(`#/chat/${id}/settings`) });
const panel = [warningNotice(store), accountNotice(store), alertNotice(false), list.node];
const chatsLink = byId("chats-link");
let isLocked = null;

function changed() {
  if (hasEnded(store)) {
    unsubscribe();
    document.body.replaceChildren(document.querySelector("body>.sprite"), el("main", { class: "gate" }, endedCard(store)));
    return;
  }
  const locked = Boolean(store.account?.locked);
  if (locked === isLocked) return;
  isLocked = locked;
  chatsLink.hidden = !locked;
  byId("chats").replaceChildren(...(locked ? [chatsLink] : panel));
}

byId("status").append(connectionStatus(store));
const unsubscribe = store.subscribe(changed);
changed();
onSignOut(() => [store.search.forget(), aria.leave()]);

document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-copy]");
  if (!button) return;
  try {
    await navigator.clipboard.writeText(button.closest("figure").querySelector("code").textContent);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Select and copy";
  }
  setTimeout(() => {
    button.textContent = "Copy";
  }, COPIED_MS);
});
