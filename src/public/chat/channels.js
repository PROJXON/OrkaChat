import { api, explainer } from "../live.js";
import { framedDialog } from "./dialogs.js";
import { avatar, el, emptyNote, errorLine, listNote, retryError, showError, showIcon, smallButton } from "./dom.js";
import { confirm } from "./group-dialogs.js";
import { nameOf } from "./list.js";

const PROBLEMS = {
  not_found: "That channel or person can't be reached any more.",
  not_yours: "You're not allowed to do that.",
  archived: "This channel is archived.",
  too_many: "This channel is full.",
  invalid: "Check the channel's name, description and icon.",
  too_large: "This icon is too large. Choose another picture.",
  too_fast: "That was too quick. Wait a moment and try again.",
};

export const channelProblem = explainer(PROBLEMS);
export const countMembers = (count) => `${count} ${count === 1 ? "member" : "members"}`;

export function askLeave(parent, store, id, name, archived, onDone = () => {}) {
  const after = archived ? "It's archived, so you can't join it again." : "You can join again while it's open to you, but you may not see the messages sent before that.";
  const leave = async () => {
    await store.leaveChannel(id);
    onDone();
  };
  confirm(parent, `Leave ${name}?`, `You won't get new messages, and the channel disappears from your list. ${after}`, "Leave", leave, channelProblem);
}

export function channelHub(store, onOpen) {
  let channels = null;
  let joining = null;
  let drawn = null;

  const search = el("input", { class: "ok-input", type: "search", placeholder: "Search channels", "aria-label": "Search channels", autocomplete: "off", input: render });
  const problem = errorLine();
  const list = el("div", { class: "hub-list" });
  const node = el("div", { class: "hub" }, search, problem, list);

  async function join(id) {
    if (joining) return;
    joining = id;
    showError(problem, "");
    render();
    try {
      await store.joinChannel(id);
      if (node.offsetParent) onOpen(id);
    } catch (err) {
      console.error("could not join a channel:", err);
      showError(problem, channelProblem(err));
    } finally {
      joining = null;
      render();
    }
  }

  function card({ id, name, description, icon, members, archived }) {
    const joined = store.chats.has(id);
    const notes = [countMembers(members), joined && "Joined", store.chats.get(id)?.hidden && "Hidden", archived && "Archived"];
    const act = (label, kind, click, disabled = false) => smallButton(label, kind, click, { about: name, disabled });
    return el(
      "div",
      { class: "ok-card hub-card" },
      el("div", { class: "hub-head" }, showIcon(avatar(name), id, name, icon), el("div", {}, el("b", {}, name), el("small", {}, notes.filter(Boolean).join(" · ")))),
      description && el("p", {}, description),
      el(
        "div",
        { class: "row-actions" },
        ...(joined
          ? [act("Open", "tonal", () => onOpen(id)), act("Leave", "danger", () => askLeave(document.body, store, id, name, archived, load))]
          : [act(joining === id ? "Joining…" : "Join", "tonal", () => join(id), !!joining)]),
      ),
    );
  }

  function render() {
    if (!channels) return;
    const open = channels.filter((c) => c.can_join || store.chats.has(c.id));
    const wanted = search.value.trim().toLowerCase();
    const shown = open.filter((c) => `${c.name}\n${c.description}`.toLowerCase().includes(wanted));
    const next = JSON.stringify([joining, open.length, shown.map((c) => [c, store.chats.has(c.id), store.chats.get(c.id)?.hidden])]);
    if (next === drawn) return;
    drawn = next;
    list.replaceChildren(...(shown.length ? shown.map(card) : [emptyNote("channel", open.length ? "No channel matches" : "There are no channels for you yet")]));
  }

  async function load() {
    try {
      ({ channels } = await api("/channels"));
      render();
    } catch (err) {
      console.error("could not load channels:", err);
      channels = null;
      drawn = null;
      list.replaceChildren(retryError("Channels couldn't be loaded.", load));
    }
  }

  const close = store.subscribe((changed) => changed === null && render());
  list.replaceChildren(listNote("Loading…"));
  return { node, load, close };
}

export function browseChannels(store, onOpen) {
  const hub = channelHub(store, (id) => {
    dialog.close();
    onOpen(id);
  });
  const dialog = framedDialog(document.body, "Channels", el("div", { class: "body" }, hub.node));
  dialog.addEventListener("close", hub.close);
  hub.load();
}

export function hiddenChats(store) {
  const problem = errorLine();
  const list = el("div", { class: "devices" });

  async function unhide(id) {
    showError(problem, "");
    try {
      await store.setHidden(id, false);
    } catch (err) {
      console.error("could not show a chat again:", err);
      showError(problem, "The chat couldn't be shown again. Try again.");
    }
  }

  function render() {
    const hidden = [...store.chats.values()].filter((c) => c.hidden).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const row = (chat) =>
      el(
        "div",
        { class: "set-row" },
        el("div", {}, el("b", {}, nameOf(chat)), el("small", {}, chat.channel ? "Channel" : chat.group ? "Group" : "Direct chat")),
        el("button", { type: "button", class: "ok-btn sm outlined", "aria-label": `Unhide ${nameOf(chat)}`, click: () => unhide(chat.id) }, "Unhide"),
      );
    list.replaceChildren(...(hidden.length ? hidden.map(row) : [el("small", {}, "Nothing is hidden")]));
  }

  store.subscribe((changed) => changed === null && render());
  render();
  return el("div", { class: "devices" }, el("p", {}, "These chats don't show in your list or unread count, but can still send you alerts."), problem, list);
}
