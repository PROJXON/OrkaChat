import { openChatSettings } from "./chat-settings.js";
import { openConversation } from "./conversation.js";
import { avatar, countText, el, icon, showIcon } from "./dom.js";
import { encryptionButton, encryptionDialog } from "./encryption.js";
import { nameOf } from "./list.js";
import { connectionStatus } from "./status.js";
import { showStatus, statusText } from "./status-picker.js";

export function size(node, { right, width, mini }) {
  node.style.setProperty("--right", right);
  node.style.setProperty("--wide", width);
  node.toggleAttribute("data-mini", mini);
}

export function chatWindow(store, id, ask) {
  const chat = store.chats.get(id);
  const name = nameOf(chat);
  let view = null;

  const badge = el("span", { class: "badge", hidden: true });
  const title = el("b", {}, name);
  const face = avatar(name);
  const gear = el("button", { type: "button", class: "iconbtn info", "aria-label": `Settings for ${name}`, "data-tip": "Chat settings", click: () => (view?.isSettings ? showChat() : showSettings()) }, icon("settings"));
  const toggle = el("button", { type: "button", class: "dock-toggle", click: () => ask(view ? "mini" : "open", id) }, face, title, badge, icon("down"));
  const about = encryptionButton(store, chat, () => view && encryptionDialog(thread, store, chat));
  const thread = el("div", { class: "dock-chat" });
  const node = el(
    "section",
    { class: "dock", "data-chat": id, "aria-label": `Chat with ${name}` },
    el(
      "header",
      { class: "dock-bar" },
      toggle,
      about.node,
      gear,
      el("a", { class: "iconbtn", href: `/#/chat/${id}`, target: "_blank", rel: "noopener", "aria-label": `Open the chat with ${name} in a new tab`, "data-tip": "Open in a new tab" }, icon("open")),
      el("button", { type: "button", class: "iconbtn", "aria-label": `Close the chat with ${name}`, "data-tip": "Close", click: () => ask("close", id) }, icon("close")),
    ),
    el("div", { class: "dock-body" }, connectionStatus(store), thread),
  );

  function count() {
    const text = countText(chat.unread);
    badge.textContent = text;
    badge.hidden = !chat.unread;
    about.render();
    title.textContent = nameOf(chat);
    showIcon(face, id, nameOf(chat), chat.channel?.icon);
    const status = store.statusOf(chat);
    showStatus(face, status);
    toggle.setAttribute("aria-label", [nameOf(chat), statusText(status), chat.unread > 0 && `${text} unread`].filter(Boolean).join(", "));
  }

  function showChat(focused = true) {
    view?.close();
    view = openConversation(thread, store, id, { focused, onSettings: showSettings });
  }

  function showSettings() {
    view?.close();
    view = openChatSettings(thread, store, id, { onBack: () => showChat(), onOpen: (next) => ask("open", next) });
  }

  function shut() {
    if (view && thread.contains(document.activeElement)) toggle.focus();
    view?.close();
    view = null;
  }

  store.subscribe((changed) => (changed === null || changed === id) && count());
  count();

  return {
    node,
    show(panel, focused) {
      size(node, panel);
      toggle.setAttribute("aria-expanded", String(!panel.mini));
      if (panel.mini) shut();
      else if (!view) showChat(focused);
      else if (focused) view.focus();
    },
    settings: () => view && !view.isSettings && showSettings(),
    jump(messageId) {
      if (view?.isSettings) showChat();
      view?.jump(messageId);
    },
    hide() {
      shut();
      node.remove();
    },
  };
}
