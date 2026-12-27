import { el, errorLine, icon, showError } from "./dom.js";
import { openAt } from "./message-menu.js";

const STATUSES = {
  available: ["Available"],
  busy: ["Busy"],
  dnd: ["Do not disturb", "No alerts or sound"],
  away: ["Away"],
  offline: ["Appear offline", "Also hides typing and read"],
};

export const statusText = (status) => STATUSES[status]?.[0] ?? "";

export function showStatus(face, status) {
  face.classList.toggle("online", !!status);
  if (status) face.dataset.status = status;
  else delete face.dataset.status;
}

const dot = (status) => el("i", { class: "status-dot", "data-status": status, "aria-hidden": "true" });

export function statusPicker(store) {
  const mark = dot();
  const label = el("span", { class: "lbl" });
  const button = el("button", { type: "button", class: "status-pick", "aria-haspopup": "menu", "data-tip": "Your status", click: open }, mark, label, icon("down", "s14"));
  const problem = errorLine();
  const node = el("div", { class: "status-bar" }, button, problem);
  let saving = null;

  async function choose(status) {
    if (saving) return;
    saving = status;
    showError(problem, "");
    render();
    try {
      await store.setStatus(status);
    } catch (err) {
      console.error("could not save your status:", err);
      showError(problem, "Your status couldn't be saved. Try again.");
    }
    saving = null;
    render();
  }

  function open() {
    const items = Object.entries(STATUSES).map(([status, [name, note]]) =>
      el(
        "button",
        {
          type: "button",
          role: "menuitemradio",
          "aria-checked": String(status === store.myStatus),
          click: () => {
            menu.hidePopover();
            choose(status);
          },
        },
        dot(status),
        el("span", {}, name, note && el("small", {}, note)),
      ),
    );
    const menu = el("div", { class: "ok-menu status-menu", role: "menu", popover: "auto", "aria-label": "Your status", toggle: (e) => e.newState === "closed" && menu.remove(), keydown: onKey }, ...items);

    function onKey(e) {
      if (e.key === "Escape") return e.stopPropagation();
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      items.at((items.indexOf(document.activeElement) + step) % items.length).focus();
    }

    openAt(menu, document.body, button);
  }

  function render() {
    const status = saving ?? store.myStatus;
    const text = statusText(status);
    button.disabled = !status || !!saving;
    mark.dataset.status = status ?? "offline";
    label.textContent = text || "Loading…";
    button.setAttribute("aria-label", text ? `Your status: ${text}. Change it` : "Your status");
  }

  store.subscribe((changed) => changed === null && render());
  render();
  return node;
}
