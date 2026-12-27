import { formDialog } from "./dialogs.js";
import { el, icon } from "./dom.js";
import { EMOJI } from "./entries.js";

const EDGE = 8;
const GAP = 4;

function readersOf(chat) {
  if (chat?.channel) return "everyone in the channel";
  return chat?.group ? "everyone in the group" : "both of you";
}

export function confirmDelete(parent, store, id, messageId, onDone) {
  formDialog({
    parent,
    title: "Delete this message?",
    body: [el("p", {}, `It disappears for ${readersOf(store.chats.get(id))} and can't be brought back.`)],
    action: "Delete",
    busy: "Deleting…",
    kind: "danger",
    onDone,
    async onSubmit() {
      try {
        await store.remove(id, messageId);
        return "";
      } catch (err) {
        console.error("could not delete a message:", err);
        return "The message couldn't be deleted. Try again.";
      }
    },
  });
}

export function openAt(menu, parent, anchor) {
  parent.append(menu);
  menu.showPopover();
  const box = anchor.getBoundingClientRect();
  const below = box.bottom + GAP;
  const top = below + menu.offsetHeight > innerHeight - EDGE ? box.top - GAP - menu.offsetHeight : below;
  menu.style.top = `${Math.max(EDGE, top)}px`;
  const area = anchor.closest(".dock")?.getBoundingClientRect() ?? { left: 0, right: innerWidth };
  menu.style.left = `${Math.max(area.left + EDGE, Math.min(box.left, area.right - menu.offsetWidth - EDGE))}px`;
  menu.querySelector("button").focus({ preventScroll: true });
}

export function openMenu(parent, anchor, { picked = [], onReact, actions, label = "Message actions" }) {
  const choose = (work) => () => {
    menu.hidePopover();
    work();
  };
  const reactions =
    onReact &&
    el(
      "div",
      { class: "emoji", role: "group", "aria-label": "React" },
      ...EMOJI.map((e) => el("button", { type: "button", "aria-label": `React with ${e}`, "aria-pressed": String(picked.includes(e)), click: choose(() => onReact(e)) }, e)),
    );
  const menu = el(
    "div",
    {
      class: "ok-menu message-menu",
      popover: "auto",
      "aria-label": label,
      toggle: (e) => e.newState === "closed" && menu.remove(),
      keydown: (e) => e.key === "Escape" && e.stopPropagation(),
    },
    reactions,
    ...actions.map((action) => el("button", { type: "button", click: choose(action.run) }, icon(action.name), action.label)),
  );
  openAt(menu, parent, anchor);
}
