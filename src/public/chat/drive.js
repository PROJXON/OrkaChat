import { savedFor } from "../crypto/search-index.js";
import { api } from "../live.js";
import { framedDialog } from "./dialogs.js";
import { el, icon, listNote, retryNote } from "./dom.js";

const LINK = /(https:\/\/(?:drive|docs)\.google\.com\/[^\s<>"']*[^\s<>"'.,;:!?)\]])/;
const FOLDER_TYPE = "application/vnd.google-apps.folder";
const FILE_ID = /\/(?:d|folders)\/([\w-]{20,100})|[?&]id=([\w-]{20,100})/;
const MAX_CARDS = 10;
const MAX_BATCH = 20;
const BATCH_MS = 50;
const KEEP_MS = 5 * 60_000;
const TYPE_PAUSE_MS = 400;

const TYPES = new Map([
  [FOLDER_TYPE, "Folder"],
  ["application/vnd.google-apps.document", "Google Docs"],
  ["application/vnd.google-apps.spreadsheet", "Google Sheets"],
  ["application/vnd.google-apps.presentation", "Google Slides"],
  ["application/vnd.google-apps.form", "Google Forms"],
  ["application/vnd.google-apps.drawing", "Google Drawings"],
  ["application/pdf", "PDF"],
  ["text/csv", "CSV"],
  ["text/plain", "Text"],
  ["application/msword", "Word"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Word"],
  ["application/vnd.ms-excel", "Excel"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Excel"],
  ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "PowerPoint"],
]);

const KINDS = { image: "Image", video: "Video", audio: "Audio" };

const users = new Map();

function cacheOf(userId) {
  if (!users.has(userId)) users.set(userId, { known: new Map(), saved: savedFor(userId), batch: null });
  return users.get(userId);
}

export const detailsOf = ({ type, owner }) => `${TYPES.get(type) ?? KINDS[type.split("/")[0]] ?? "File"} · ${owner ?? "Shared drive"}`;

export const fileIcon = ({ type }) => icon(type === FOLDER_TYPE ? "folder" : "doc");

export const linkTo = ({ id }) => `https://drive.google.com/open?id=${id}`;

export const searchDrive = async (text) => (await api("/drive/search", { method: "POST", body: { text } })).files;

export const outside =(href, props, ...children) => el("a", { href, target: "_blank", rel: "noopener noreferrer", ...props }, ...children);

export const withLinks = (text) => text.split(LINK).map((part, i) => (i % 2 ? outside(part, {}, part) : part));

function startBatch(cache) {
  const next = { ids: [] };
  next.files = new Promise((resolve) => setTimeout(resolve, BATCH_MS)).then(async () => {
    if (cache.batch === next) cache.batch = null;
    const { files } = await api("/drive/cards", { method: "POST", body: { ids: next.ids } });
    const found = new Map(files.map((f) => [f.id, f]));
    cache.saved.putCards(next.ids.map((id) => [id, found.get(id) ?? null])).catch((err) => console.error("could not save Drive cards:", err));
    return found;
  });
  return next;
}

function lookUp(cache, id) {
  const old = cache.known.get(id);
  if (old && Date.now() - old.at < KEEP_MS) return old;
  const saved =
    old?.fresh ??
    cache.saved.getCard(id).catch((err) => {
      console.error("could not read a saved Drive card:", err);
      return null;
    });
  if (!cache.batch || cache.batch.ids.length === MAX_BATCH) cache.batch = startBatch(cache);
  cache.batch.ids.push(id);
  const fresh = cache.batch.files.then(
    (files) => files.get(id) ?? null,
    (err) => {
      console.error("could not look up a Drive file:", err);
      cache.known.delete(id);
      return saved;
    },
  );
  const entry = { at: Date.now(), saved, fresh };
  cache.known.set(id, entry);
  return entry;
}

function card(file, link) {
  const label = `Open ${file.name} in Google Drive`;
  return el("div", { class: "file" }, fileIcon(file), el("span", {}, file.name, el("small", {}, detailsOf(file))), outside(link, { class: "iconbtn", "aria-label": label, "data-tip": label }, icon("open")));
}

export function driveCards(userId, text, onShown) {
  const links = new Map();
  for (const link of text.split(LINK).filter((_, i) => i % 2)) {
    const [, inPath, inQuery] = FILE_ID.exec(link) ?? [];
    const id = inPath ?? inQuery;
    if (id && !links.has(id) && links.size < MAX_CARDS) links.set(id, link);
  }
  if (!links.size) return null;
  const node = el("div", { class: "files", hidden: true });
  const cache = cacheOf(userId);
  const urls = [...links.values()];
  const found = [...links.keys()].map((id) => lookUp(cache, id));
  let shown = "[]";

  function show(files) {
    const cards = files.flatMap((file, i) => (file ? [[file, urls[i]]] : []));
    const now = JSON.stringify(cards);
    if (now === shown) return;
    shown = now;
    node.replaceChildren(...cards.map(([file, link]) => card(file, link)));
    node.hidden = !cards.length;
    if (cards.length) onShown();
  }

  Promise.all(found.map((f) => f.saved))
    .then(show)
    .then(() => Promise.all(found.map((f) => f.fresh)))
    .then(show);
  return node;
}

export function tagFile(parent, onPick) {
  let timer = 0;
  let asked = 0;

  const input = el("input", { class: "ok-input", type: "search", maxlength: "200", placeholder: "File or folder name", "aria-label": "Search Drive files and folders by name", autocomplete: "off", input: onInput });
  const results = el("div", { class: "people", "aria-live": "polite" });
  const dialog = framedDialog(parent, "Tag a Drive file or folder", el("div", { class: "body" }, el("p", {}, "Adds a link. Nothing is copied, and only people who can see the file or folder here get its name and details. You can also type @ and its name in a message."), input, results));
  dialog.addEventListener("close", () => clearTimeout(timer));

  const note = (text) => results.replaceChildren(listNote(text));

  function pick(file) {
    dialog.close();
    onPick(linkTo(file));
  }

  const row = (file) =>
    el("button", { type: "button", class: "nav-item convo", click: () => pick(file) }, fileIcon(file), el("span", { class: "lbl" }, el("b", {}, file.name), el("span", { class: "preview" }, detailsOf(file))));

  function onInput() {
    clearTimeout(timer);
    asked++;
    if (!input.value.trim()) return results.replaceChildren();
    timer = setTimeout(search, TYPE_PAUSE_MS);
  }

  async function search() {
    const ask = ++asked;
    note("Searching…");
    try {
      const files = await searchDrive(input.value);
      if (ask !== asked) return;
      if (files.length) results.replaceChildren(...files.map(row));
      else note("Nothing found. You can only tag what's in Drive folders an admin has opened to you.");
    } catch (err) {
      console.error("could not search Drive files:", err);
      if (ask === asked) results.replaceChildren(retryNote("Drive files couldn't be searched.", search));
    }
  }

  input.focus();
}
