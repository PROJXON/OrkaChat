import { explainer } from "../live.js";
import { formDialog, framedForm } from "./dialogs.js";
import { el } from "./dom.js";
import { peopleSearch } from "./people.js";

const MAX_NAME = 80;

const PROBLEMS = {
  not_found: "That person or group can't be reached any more.",
  not_yours: "Only the group's owner can do that now.",
  too_many: "A group can have up to 50 people.",
  invalid: "Check the group's name, and choose at most 49 people.",
  too_fast: "That was too quick. Wait a moment and try again.",
};

export const groupProblem = explainer(PROBLEMS);
export const nameInput = (value = "") => el("input", { class: "ok-input", maxlength: String(MAX_NAME), required: true, autocomplete: "off", value });

export function check(label, checked = false) {
  const input = el("input", { type: "checkbox", checked });
  return { input, node: el("label", { class: "ok-check" }, input, label) };
}

function peoplePicker(userId, first) {
  const chosen = new Set(first);
  const row = (person, parts) =>
    el("label", { class: "nav-item convo ok-check" }, el("input", { type: "checkbox", checked: chosen.has(person.id), change: (e) => (e.target.checked ? chosen.add(person.id) : chosen.delete(person.id)) }), ...parts);
  return { chosen, ...peopleSearch(userId, row) };
}

function pickDialog({ parent, title, fields, picker, action, busy, onSubmit }) {
  picker.search.addEventListener("keydown", (e) => e.key === "Enter" && e.preventDefault());
  framedForm({
    parent,
    title,
    body: [...fields, picker.search, picker.results],
    action,
    busy,
    async onSubmit() {
      if (!picker.chosen.size) return "Choose at least one person.";
      try {
        await onSubmit([...picker.chosen]);
        return "";
      } catch (err) {
        console.error("could not save the group:", err);
        return groupProblem(err);
      }
    },
  });
}

export function newGroup(store, onOpen, person = null, parent = document.body) {
  const name = nameInput();
  const history = check("New members can read earlier messages");
  pickDialog({
    parent,
    title: "New group",
    fields: [
      person && el("p", {}, `${person.name} is already chosen. Your direct chat stays as it is.`),
      el("div", { class: "fields" }, el("label", {}, "Group name", name)),
      history.node,
      el("p", {}, "This gives new members the same keys as everyone else, which is somewhat less secure. It can't be changed later. If it's off, they only see messages sent after they join."),
    ].filter(Boolean),
    picker: peoplePicker(store.userId, person && [person.id]),
    action: "Create group",
    busy: "Creating…",
    onSubmit: async (ids) => onOpen(await store.startGroup(name.value, ids, history.input.checked)),
  });
  name.focus();
}

export function confirm(parent, title, text, action, work, explain = groupProblem) {
  formDialog({
    parent,
    title,
    body: [el("p", {}, text)],
    action,
    busy: "Saving…",
    async onSubmit() {
      try {
        await work();
        return "";
      } catch (err) {
        console.error("could not save the change:", err);
        return explain(err);
      }
    },
  });
}
