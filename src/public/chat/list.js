import { menuActions } from "./chat-actions.js";
import { arrange, avatar, countText, el, errorLine, icon, listNote, showError, showIcon, when } from "./dom.js";
import { summaryOf } from "./entries.js";
import { memberName } from "./groups.js";
import { openMenu } from "./message-menu.js";
import { messageResults } from "./results.js";
import { showStatus, statusText } from "./status-picker.js";

const NO_NAME = "Conversation";

export const nameOf = (chat) => chat.group?.name ?? chat.channel?.name ?? chat.nickname ?? chat.other?.name ?? NO_NAME;

function senderOf(store, chat, id) {
  if (id === store.userId) return "You: ";
  return chat.group || chat.channel ? `${memberName(chat, id)}: ` : "";
}

function preview(store, chat) {
  const pending = [...chat.pending.values()].at(-1);
  if (pending) return `${pending.error ? "Not sent" : "Sending"}: ${summaryOf(pending.content)}`;
  const last = store.newest(chat);
  if (!last) return chat.latest_at ? "…" : "No messages";
  if (!last.content) return last.retry ? "Not readable yet" : "Can't be read on this device";
  return `${senderOf(store, chat, last.message.sender_id)}${summaryOf(last.content)}`;
}

export function conversationList(store, { onOpen, onNew, onChannels, onSettings }) {
  const rows = new Map();
  let current = null;

  const search = el("input", { class: "ok-input", type: "search", placeholder: "Search", "aria-label": "Search conversations and messages", maxlength: 200, autocomplete: "off", input: onSearch });
  const results = messageResults(store, { onOpen, nameOf, senderOf, render: () => render() });
  const list = el("div", { class: "sidenav-scroll" });
  const note = listNote();
  const problem = errorLine();
  const node = el(
    "div",
    { class: "chat-list" },
    el(
      "div",
      { class: "sidenav-top" },
      el("button", { type: "button", class: "ok-add", "aria-label": "New conversation", click: onNew }, icon("add"), el("span", { class: "lbl" }, "New conversation")),
      el("button", { type: "button", class: "nav-item", id: "channels-link", "aria-label": "Channels", click: onChannels }, icon("channel"), el("span", { class: "lbl" }, "Channels")),
      search,
      problem,
    ),
    list,
  );

  const onProblem = (text) => showError(problem, text);

  function withMenu(button, id) {
    const open = () => {
      const chat = store.chats.get(id);
      openMenu(document.body, more, { label: `Options for ${nameOf(chat)}`, actions: menuActions(store, chat, { onOpen, onSettings, onProblem }) });
    };
    const more = el("button", { type: "button", class: "iconbtn", "aria-haspopup": "true", "data-tip": "Options", click: open }, icon("more"));
    return { more, node: el("div", { class: "convo-row" }, button, more) };
  }

  function rowOf(chat, at) {
    let row = rows.get(chat.id);
    if (!row) {
      const parts = { face: avatar(nameOf(chat)), name: el("b"), text: el("span", { class: "preview" }), time: el("time"), badge: el("span", { class: "badge" }), locked: icon("lock", "s14"), unlocked: icon("unlock", "s14"), muted: icon("bell-off", "s14") };
      const button = el(
        "button",
        { type: "button", class: "nav-item convo", click: () => onOpen(chat.id) },
        parts.face,
        el("span", { class: "lbl" }, parts.name, parts.text),
        el("span", { class: "convo-side" }, el("span", { class: "convo-at" }, parts.muted, parts.locked, parts.unlocked, parts.time), parts.badge),
      );
      row = { button, ...withMenu(button, chat.id), ...parts };
      rows.set(chat.id, row);
    }
    const name = nameOf(chat);
    const unread = countText(chat.unread);
    const status = store.statusOf(chat);
    showIcon(row.face, chat.id, name, chat.channel?.icon);
    showStatus(row.face, status);
    row.name.textContent = name;
    row.text.textContent = preview(store, chat);
    row.time.textContent = at ? when(at) : "";
    row.muted.toggleAttribute("hidden", chat.alerts !== "none");
    row.locked.toggleAttribute("hidden", chat.encrypted !== true);
    row.unlocked.toggleAttribute("hidden", chat.encrypted !== false);
    row.badge.textContent = unread;
    row.badge.hidden = !chat.unread;
    row.more.setAttribute("aria-label", `Options for ${name}`);
    row.button.dataset.tip = name;
    row.button.classList.toggle("unread", chat.unread > 0);
    row.button.setAttribute("aria-label", [name, statusText(status), chat.encrypted === null ? "" : chat.encrypted ? "encrypted" : "not encrypted", chat.alerts === "none" ? "muted" : "", chat.unread ? `${unread} unread` : "", row.text.textContent, row.time.textContent].filter(Boolean).join(", "));
    if (chat.id === current) row.button.setAttribute("aria-current", "true");
    else row.button.removeAttribute("aria-current");
    return row.node;
  }

  function onSearch() {
    results.set(search.value.trim());
    render();
  }

  function render() {
    const wanted = search.value.trim().toLowerCase();
    const all = store.listed().filter(({ chat }) => !chat.hidden);
    const found = all.filter(({ chat }) => `${nameOf(chat)}\n${chat.other?.name ?? ""}`.toLowerCase().includes(wanted));
    note.textContent = store.ready ? (all.length ? "No conversation with that name" : "No conversations yet") : "Loading…";
    arrange(list, [...(found.length ? found.map(({ chat, at }) => rowOf(chat, at)) : [note]), ...results.nodes()]);
  }

  store.subscribe(render);
  render();

  return {
    node,
    select(id) {
      current = id;
      render();
    },
  };
}
