import { savedFor } from "../crypto/search-index.js";
import { api, explainer } from "../live.js";
import { audience, rulePicker } from "./admin.js";
import { framedForm } from "./dialogs.js";
import { el, emptyNote, errorLine, fillList, icon, showError, smallButton } from "./dom.js";
import { confirm } from "./group-dialogs.js";

const FOLDER = /^https:\/\/drive\.google\.com\/\S*\/folders\/([\w-]{10,100})/;

const PROBLEMS = {
  invalid: "This can't be used. Choose a Drive folder that isn't in OrkaChat's own Shared Drive.",
  not_found: "This folder isn't in the list any more.",
  not_yours: "Only admins can do that.",
  too_fast: "That was too quick. Wait a moment and try again.",
  unavailable: "Google Drive can't be reached. Try again.",
};

const problemOf = explainer(PROBLEMS);
const titleOf = ({ id, name }) => name ?? `Folder ${id}`;

function folderForm({ options, folder, isListed, onSave }) {
  const link = el("input", { class: "ok-input", type: "url", required: true, autocomplete: "off", placeholder: "https://drive.google.com/drive/folders/…" });
  const picker = rulePicker(options, folder?.rules);
  framedForm({
    wide: true,
    title: folder ? titleOf(folder) : "Add a Drive folder",
    body: [
      !folder && el("div", { class: "fields" }, el("label", {}, "Folder link", link)),
      el("div", {}, el("b", {}, "Who can find its files"), el("p", {}, "They see file names, types and owners, even without access in Google Drive. Subfolders are included.")),
      ...picker.nodes,
    ].filter(Boolean),
    action: folder ? "Save" : "Add folder",
    busy: folder ? "Saving…" : "Adding…",
    async onSubmit() {
      const id = folder?.id ?? FOLDER.exec(link.value.trim())?.[1];
      if (!id) return "Paste the folder's link from Google Drive.";
      if (!folder && isListed(id)) return "This folder is already in the list.";
      const missing = picker.problem();
      if (missing) return missing;
      try {
        await onSave({ id, rules: picker.chosen() });
        return "";
      } catch (err) {
        console.error("could not save the Drive folder:", err);
        return problemOf(err);
      }
    },
  });
  if (!folder) link.focus();
}

export function driveAdmin(userId) {
  const saved = savedFor(userId);
  let folders = [];
  let isLoaded = false;

  const problem = errorLine();
  const steps = el("div");
  const list = el("div", { class: "devices" });
  const add = el("button", { type: "button", class: "ok-btn sm filled", hidden: true, click: () => edit(null) }, icon("add"), "Add folder");
  const node = el("div", { class: "ok-card" }, el("div", { class: "card-head set-row" }, el("h2", {}, "Drive folders"), add), steps, problem, list);

  async function save(path, body) {
    await api(path, { method: "POST", body });
    await load();
  }

  async function edit(folder) {
    showError(problem, "");
    try {
      const options = await api("/channels/options");
      folderForm({ options, folder, isListed: (id) => folders.some((f) => f.id === id), onSave: (settings) => save("/drive/folders", settings) });
    } catch (err) {
      console.error("could not load who can see a folder:", err);
      showError(problem, problemOf(err));
    }
  }

  const askRemove = (folder) =>
    confirm(document.body, `Remove ${titleOf(folder)}?`, "People can't tag its files any more, and cards for them turn into plain links. Nothing changes in Google Drive.", "Remove", () => save("/drive/folders/remove", { id: folder.id }), problemOf);

  function guide(account) {
    if (!account) return [el("p", {}, "Google Drive isn't set up on the server yet.")];
    return [
      el("p", {}, "People can tag files from these folders in their messages. To make a folder available:"),
      el(
        "ol",
        { class: "steps" },
        el("li", {}, "In Google Drive, open the folder's Share window."),
        el("li", {}, "Add ", el("b", {}, account), " as a Viewer."),
        el("li", {}, "Copy the folder's link and add it here."),
      ),
    ];
  }

  function row(folder, account) {
    const title = titleOf(folder);
    const act = (label, kind, click) => smallButton(label, kind, click, { about: title });
    return el(
      "div",
      { class: "set-row" },
      el(
        "div",
        {},
        el("b", {}, title),
        el("small", {}, audience(folder.rules)),
        !folder.can_open && account && el("p", { class: "error" }, `OrkaChat can't open this folder. Share it with ${account} as a Viewer.`),
      ),
      el(
        "div",
        { class: "row-actions" },
        el("a", { class: "ok-btn sm outlined", href: `https://drive.google.com/drive/folders/${folder.id}`, target: "_blank", rel: "noopener noreferrer", "aria-label": `Open in Drive: ${title}` }, "Open in Drive"),
        account && act("Edit", "outlined", () => edit(folder)),
        act("Remove", "danger", () => askRemove(folder)),
      ),
    );
  }

  function rowsOf(found) {
    folders = found.folders;
    add.hidden = !found.account;
    steps.replaceChildren(...guide(found.account));
    return folders.length ? folders.map((f) => row(f, found.account)) : [emptyNote("folder", "No Drive folders yet")];
  }

  async function load() {
    const early = isLoaded ? null : saved.getList("folders");
    early?.then((found) => {
      if (found && !isLoaded) list.replaceChildren(...rowsOf(found));
    });
    await fillList(list, "Drive folders", async () => {
      const found = await api("/drive/folders");
      isLoaded = true;
      saved.putList("folders", found);
      return rowsOf(found);
    });
  }

  return { node, load };
}
