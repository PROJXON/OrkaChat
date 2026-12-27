import { el, icon, listNote } from "./dom.js";
import { matches, personParts } from "./people.js";

const SUGGESTED = 6;

export function memberPicker({ open, emptyText, onChange }) {
  const chosen = new Map();
  const chips = el("div", { class: "picked", role: "group", "aria-label": "Chosen people", hidden: true });
  const input = el("input", { class: "ok-input", type: "search", placeholder: "Add people by name or email", "aria-label": "Add people by name or email", autocomplete: "off", input: suggest, keydown: onKey });
  const suggestions = el("div", { class: "share-found", role: "group", "aria-label": "People you can add", hidden: true });

  function suggest() {
    const wanted = input.value.trim().toLowerCase();
    suggestions.hidden = !wanted;
    if (!wanted) return;
    const rows = open()
      .filter((p) => !chosen.has(p.id) && matches(p, wanted))
      .slice(0, SUGGESTED)
      .map((p) => el("button", { type: "button", class: "nav-item convo", click: () => choose(p) }, ...personParts(p)));
    if (rows.length) return suggestions.replaceChildren(...rows);
    const none = listNote(emptyText());
    none.setAttribute("role", "status");
    suggestions.replaceChildren(none);
  }

  function render() {
    chips.hidden = !chosen.size;
    chips.replaceChildren(...[...chosen.values()].map((p) => el("button", { type: "button", class: "ok-btn sm tonal", "aria-label": `Remove ${p.name}`, click: () => drop(p.id) }, el("span", {}, p.name), icon("close"))));
    onChange(chosen.size > 0);
    suggest();
  }

  function choose(person) {
    chosen.set(person.id, person);
    input.value = "";
    render();
    input.focus();
  }

  function drop(personId) {
    chosen.delete(personId);
    render();
    input.focus();
  }

  function clear() {
    chosen.clear();
    input.value = "";
    render();
  }

  function onKey(e) {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      suggestions.querySelector("button")?.click();
    } else if (e.key === "Backspace" && !input.value && chosen.size) drop([...chosen.keys()].at(-1));
  }

  return { node: el("div", { class: "share-add" }, chips, input, suggestions), chosen, suggest, render, clear };
}
