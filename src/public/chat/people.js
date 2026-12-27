import { savedFor } from "../crypto/search-index.js";
import { api, explainer } from "../live.js";
import { framedDialog } from "./dialogs.js";
import { avatar, el, errorLine, icon, listNote, retryNote, showError } from "./dom.js";

const SHOWN = 50;

const problemOf = explainer(
  {
    not_found: "This person can't be reached on OrkaChat any more.",
    too_fast: "That was too quick. Wait a moment and try again.",
  },
  "The conversation couldn't be opened. Try again.",
);

export const matches = (person, wanted) => person.name.toLowerCase().includes(wanted) || !!person.email?.toLowerCase().includes(wanted);

export const personParts = ({ name, email }) => [avatar(name), el("span", { class: "lbl" }, el("b", {}, name), el("span", { class: "preview" }, email))];

export function shortList(found, rowOf) {
  const rows = found.slice(0, SHOWN).map((item) => rowOf(item));
  if (!rows.length) rows.push(listNote("No one found"));
  if (found.length > SHOWN) rows.push(listNote("Type more of the name to narrow this down"));
  return rows;
}

export function loadPeople(userId) {
  const saved = savedFor(userId);
  const fresh = api("/people").then(({ people }) => {
    saved.putList("people", people);
    return people;
  });
  return { saved: saved.getList("people"), fresh };
}

export function peopleSearch(userId, rowOf, isListed = () => true) {
  let people = null;

  const search = el("input", { class: "ok-input", type: "search", placeholder: "Name or email", "aria-label": "Search people by name or email", autocomplete: "off", input: () => render() });
  const results = el("div", { class: "people" });

  function render() {
    if (!people) return;
    const wanted = search.value.trim().toLowerCase();
    const found = people.filter((p) => isListed(p) && matches(p, wanted));
    results.replaceChildren(...shortList(found, (p) => rowOf(p, personParts(p))));
  }

  async function load() {
    results.replaceChildren(listNote("Loading…"));
    const { saved, fresh } = loadPeople(userId);
    saved.then((found) => {
      if (people || !found) return;
      people = found;
      render();
    });
    try {
      const found = await fresh;
      const isSame = JSON.stringify(found) === JSON.stringify(people);
      people = found;
      if (!isSame) render();
    } catch (err) {
      console.error("could not load people:", err);
      if (!people) results.replaceChildren(retryNote("People couldn't be loaded.", load));
    }
  }

  load();
  return { search, results };
}

export function findPerson(store, onOpen, onGroup) {
  let busy = false;

  const problem = errorLine();
  const { search, results } = peopleSearch(store.userId, (person, parts) => el("button", { type: "button", class: "nav-item convo", click: () => pick(person) }, ...parts));
  const group = el("button", { type: "button", class: "ok-btn outlined", click: startGroup }, icon("people"), "New group");
  const dialog = framedDialog(document.body, "New conversation", el("div", { class: "body" }, group, search, problem, results));

  function startGroup() {
    dialog.close();
    onGroup();
  }

  async function pick(person) {
    if (busy) return;
    busy = true;
    showError(problem, "");
    try {
      const id = await store.start(person.id);
      if (!dialog.open) return;
      dialog.close();
      onOpen(id);
    } catch (err) {
      console.error("could not start a conversation:", err);
      showError(problem, problemOf(err));
    } finally {
      busy = false;
    }
  }

  search.focus();
}
