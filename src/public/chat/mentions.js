import { avatar, el, icon } from "./dom.js";
import { detailsOf, fileIcon, linkTo, searchDrive } from "./drive.js";

const SHOWN = 6;
const TAGS_SHOWN = 4;
const FILES_SHOWN = 5;
const MIN_FILE_CHARS = 2;
const TYPE_PAUSE_MS = 500;
const MENTION = /(?:^|\s)@([^\n@]{0,40})$/;

export const EVERYONE = { id: "everyone", name: "everyone" };

export const isMentioned = ({ id, name }, userId, orgGroups) => id === userId || (id === EVERYONE.id && name === EVERYONE.name) || (id === `group:${name}` && orgGroups.has(name));

export const groupTag = ({ name, people }) => ({ id: `group:${name}`, name, detail: `Org group · ${people} ${people === 1 ? "person" : "people"} here` });

export function openMentions({ store, chat, editor, listId, onPerson }) {
  let asked = null;
  let found = [];
  let current = 0;
  let timer = 0;

  const ghost = () => el("div", { class: "ghost" }, el("i"), el("span", {}, el("i"), el("i")));
  const ghosts = el("div", { "aria-hidden": "true" }, ghost(), ghost(), ghost());
  const loading = el("div", { class: "searching", hidden: true, pointerdown: (e) => e.preventDefault() }, el("p", { role: "status" }, el("span", { class: "ok-loader", "aria-hidden": "true" }), "Searching Drive"), ghosts);
  const list = el("div", { class: "mentions", id: listId, role: "listbox", "aria-label": "People, org groups, files and folders to tag", hidden: true }, loading);

  function close() {
    clearTimeout(timer);
    asked = null;
    showList([]);
  }

  const described = (face, name, detail) => [face, el("span", { class: "tagged" }, name, el("small", {}, detail))];

  function optionParts({ person, file }) {
    if (file) return described(fileIcon(file), file.name, detailsOf(file));
    return person.detail ? described(icon("people"), person.name, person.detail) : [avatar(person.name), person.name];
  }

  function showList(people, files = [], at = 0, isLoading = false) {
    found = [...people.map((person) => ({ person })), ...files.map((file) => ({ file }))];
    current = at < found.length ? at : 0;
    list.hidden = !found.length && !isLoading;
    loading.hidden = !isLoading;
    ghosts.hidden = files.length > 0;
    while (list.firstChild !== loading) list.firstChild.remove();
    loading.before(
      ...found.map((item, i) => el("button", { type: "button", role: "option", id: `${listId}-${i}`, tabindex: "-1", pointerdown: (e) => e.preventDefault(), click: () => pick(item) }, ...optionParts(item))),
    );
    mark();
  }

  function mark() {
    const options = [...list.children].slice(0, found.length);
    options.forEach((option, i) => option.setAttribute("aria-selected", String(i === current)));
    options[current]?.scrollIntoView({ block: "nearest" });
    if (found.length) editor.input.setAttribute("aria-activedescendant", `${listId}-${current}`);
    else editor.input.removeAttribute("aria-activedescendant");
  }

  async function suggest() {
    clearTimeout(timer);
    const caret = editor.caret();
    const typed = caret && MENTION.exec(caret.before);
    if (!typed) return close();
    const start = caret.offset - typed[1].length - 1;
    if (asked?.start !== start || asked.node !== caret.node) asked = { start, node: caret.node, people: Promise.all([store.membersOf(chat.id), store.tagsOf(chat.id)]), files: [], none: null };
    const ask = asked;
    if (ask.dismissed) return;
    let people;
    let tags;
    try {
      [people, tags] = await ask.people;
    } catch (err) {
      console.error("could not load the people in this chat:", err);
      if (asked === ask) close();
      return;
    }
    const now = editor.caret();
    if (asked !== ask || ask.dismissed || now?.node !== caret.node || now.offset !== caret.offset) return;
    const wanted = typed[1].toLowerCase();
    const isMatch = (p) => ` ${p.name.toLowerCase()}`.includes(` ${wanted}`);
    const matches = [...people.filter(isMatch).slice(0, SHOWN), ...tags.filter(isMatch).slice(0, TAGS_SHOWN)];
    ask.files = ask.files.filter((f) => f.name.toLowerCase().includes(wanted.trim()));
    ask.typed = typed[1];
    const isPerson = [...people, ...tags].some((p) => `${wanted} `.startsWith(`${p.name.toLowerCase()} `));
    const isSearching = !isPerson && wanted.trim().length >= MIN_FILE_CHARS && !(ask.none && wanted.startsWith(ask.none));
    showList(matches, ask.files, 0, isSearching);
    if (isSearching) timer = setTimeout(() => findFiles(ask, typed[1], matches), TYPE_PAUSE_MS);
  }

  async function findFiles(ask, typed, matches) {
    let files = [];
    try {
      files = await searchDrive(typed.trim());
    } catch (err) {
      console.error("could not search Drive files:", err);
    }
    if (!files.length) ask.none = typed.trimEnd().toLowerCase();
    if (asked !== ask || ask.dismissed || ask.typed !== typed) return;
    const now = editor.caret();
    if (now?.node !== ask.node || MENTION.exec(now.before)?.[1] !== typed) return close();
    ask.files = files.slice(0, FILES_SHOWN);
    showList(matches, ask.files, current);
  }

  function pick({ person, file }) {
    const back = (editor.caret()?.offset ?? asked.start) - asked.start;
    if (person) onPerson({ id: person.id, name: person.name });
    close();
    editor.insert(person ? `@${person.name} ` : `${linkTo(file)} `, back);
    editor.focus();
  }

  function onKey(e) {
    if (list.hidden) return false;
    if (e.key === "Escape") {
      clearTimeout(timer);
      asked.dismissed = true;
      showList([]);
    } else if (!found.length) return false;
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      current = (current + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length;
      mark();
    } else if (e.key === "Enter" || e.key === "Tab") pick(found[current]);
    else return false;
    return true;
  }

  return { node: list, suggest, close, onKey };
}
