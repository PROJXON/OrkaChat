import { sealFile, unsealFile } from "../crypto/files.js";
import { ApiError, userHeader } from "../live.js";
import { framedDialog } from "./dialogs.js";
import { el, errorLine, icon, showError } from "./dom.js";
import { outside } from "./drive.js";

export const MAX_FILES = 10;

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_NAME_CHARS = 255;
const MAX_TEXT_CHARS = 200_000;
const TRANSFER_WITHIN = 180_000;
const KEEP_URL_MS = 60_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const KEY = /^[A-Za-z0-9+/]{43}=$/;
const DRIVE_ID = /^[\w-]{10,200}$/;

const TYPES = new Map([
  ["pdf", { mime: "application/pdf", preview: "pdf" }],
  ["csv", { mime: "text/csv", preview: "text" }],
  ["png", { mime: "image/png", preview: "image" }],
  ["jpg", { mime: "image/jpeg", preview: "image" }],
  ["jpeg", { mime: "image/jpeg", preview: "image" }],
  ["xlsx", { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", editor: "spreadsheets" }],
  ["doc", { mime: "application/msword", editor: "document" }],
  ["docx", { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", editor: "document" }],
]);

export const ACCEPTED = [...TYPES.keys()].map((ext) => `.${ext}`).join();

const typeOf = (name) => (name.includes(".") ? TYPES.get(name.slice(name.lastIndexOf(".") + 1).toLowerCase()) : undefined);

export const isFile = (f, encrypted) =>
  UUID.test(f?.id) && (encrypted ? KEY.test(f.key) : DRIVE_ID.test(f.drive_id)) &&typeof f.name === "string" && f.name.length <= MAX_NAME_CHARS && !!typeOf(f.name) && Number.isSafeInteger(f.size) && f.size >= 0 && f.size <= MAX_BYTES;

export function pickProblem(picked, count) {
  if (count + picked.length > MAX_FILES) return `You can attach up to ${MAX_FILES} files to a message.`;
  const refused = picked.find((f) => !typeOf(f.name) || f.name.length > MAX_NAME_CHARS);
  if (refused) return `${refused.name} can't be sent. Allowed files: PDF, CSV, PNG, JPG, XLSX, DOC and DOCX.`;
  const large = picked.find((f) => f.size > MAX_BYTES);
  return large ? `${large.name} is larger than 10 MB.` : "";
}

export const toDrafts = (picked) => picked.map((file) => ({ id: null, key: null, encrypted: null, name: file.name, size: file.size, file }));

async function transfer(chatId, path, options) {
  const res = await fetch(`/api/conversations/${chatId}/files/${path}`, { ...options, headers: { ...userHeader(), ...options?.headers }, signal: AbortSignal.timeout(TRANSFER_WITHIN) });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => null))?.error ?? "unavailable");
  return res;
}

export async function uploadFiles(chatId, drafts, encrypted) {
  for (const draft of drafts) {
    if (draft.id && draft.encrypted === encrypted) continue;
    const id = crypto.randomUUID();
    const plain = await draft.file.arrayBuffer().catch(() => {
      throw new ApiError(422, "file_unreadable");
    });
    const { key, sealed } = encrypted ? await sealFile(id, plain) : { key: null, sealed: plain };
    const path = encrypted ? id : `${id}?name=${encodeURIComponent(draft.name)}`;
    await transfer(chatId, path, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: sealed });
    Object.assign(draft, { id, key, encrypted });
  }
  return drafts.map(({ id, name, size, key }) => (encrypted ? { id, name, size, key } : { id, name, size }));
}

async function openFile(chatId, { id, key, name }, isPreview) {
  const { mime, editor } = typeOf(name);
  if (!key) {
    const res = await transfer(chatId, isPreview ? `${id}?preview` : id);
    return new Blob([await res.arrayBuffer()], { type: isPreview && editor ? "application/pdf" : mime });
  }
  const res = await transfer(chatId, id);
  const plain = await unsealFile(id, key, new Uint8Array(await res.arrayBuffer()));
  return new Blob([plain], { type: mime });
}

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_URL_MS);
}

const previewOf = ({ name, key }) => typeOf(name).preview ?? (key ? undefined : "pdf");

async function preview(parent, blob, file, download) {
  const { name } = file;
  const kind = previewOf(file);
  const url = kind === "text" ? null : URL.createObjectURL(blob);
  let view;
  if (kind === "image") view = el("img", { src: url, alt: name });
  else if (kind === "pdf") view = el("iframe", { src: url, title: name });
  else {
    const text = await blob.text();
    view = el("pre", { tabindex: "0" }, text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}\n… Download the file to see the rest.` : text);
  }
  const footer = el("footer", {}, el("button", { type: "button", class: "ok-btn filled", click: download }, "Download"));
  const dialog = framedDialog(parent, name, el("div", { class: "body" }, view), footer);
  dialog.classList.add("preview");
  if (url) dialog.addEventListener("close", () => URL.revokeObjectURL(url));
}

const sizeText = (size) => (size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`);

const card = (file, ...rest) => el("div", { class: "file" }, icon("doc"), el("span", {}, file.name, el("small", {}, sizeText(file.size))), ...rest);

const button = (name, label, click) => el("button", { type: "button", class: "iconbtn", "aria-label": label, "data-tip": label, click }, icon(name));

export const fileNames = (files) => files.length > 0 && el("div", { class: "files" }, ...files.map((f) => card(f)));

export const fileChips = (files, onRemove) => files.map((f) => card(f, button("close", `Remove ${f.name}`, () => onRemove(f))));

const driveLink = (name, label, href) => outside(href, { class: "iconbtn", "aria-label": label, "data-tip": label }, icon(name));

function driveLinks({ name, drive_id }) {
  const { editor } = typeOf(name);
  return [
    editor && driveLink("edit", `Edit ${name} in Google's editor`, `https://docs.google.com/${editor}/d/${drive_id}/edit`),
    driveLink("open", `Open ${name} in Drive`, `https://drive.google.com/file/d/${drive_id}/view`),
  ];
}

function fileCard(parent, chatId, file, inDrive) {
  const problem = errorLine("span");
  const use = (work, isPreview = false) => async () => {
    for (const b of buttons) b.disabled = true;
    showError(problem, "");
    try {
      await work(await openFile(chatId, file, isPreview));
    } catch (err) {
      console.error("could not open a file:", err);
      showError(problem, "The file couldn't be opened. Try again.");
    }
    for (const b of buttons) b.disabled = false;
  };
  const download = use((blob) => save(blob, file.name));
  const buttons = [button("download", `Download ${file.name}`, download)];
  if (previewOf(file)) buttons.unshift(button("view", `Preview ${file.name}`, use((blob) => preview(parent, blob, file, typeOf(file.name).preview ? () => save(blob, file.name) : download), true)));
  return card(file, ...buttons, ...(inDrive && !file.key ? driveLinks(file) : []), problem);
}

export const fileList = (parent, chatId, files, inDrive) => files.length > 0 && el("div", { class: "files" }, ...files.map((f) => fileCard(parent, chatId, f, inDrive)));
