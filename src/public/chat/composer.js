import { explainer } from "../live.js";
import { el, errorLine, icon, showError } from "./dom.js";
import { tagFile } from "./drive.js";
import { openEditor } from "./editor.js";
import { pickEmoji } from "./emoji-picker.js";
import { ACCEPTED, fileChips, pickProblem, toDrafts } from "./files.js";
import { EVERYONE, openMentions } from "./mentions.js";
import { openMarkdownBox } from "./markdown-box.js";
import { excerptOf, personName } from "./message-view.js";
import { joinMarkdown, splitMarkdown } from "./rich.js";

const MAX_CHARS = 8000;
const MAX_MARKDOWN_BYTES = 22_000;
const MAX_MENTIONS = 50;
const BLANK = { text: "", format: [] };

const problemOf = explainer(
  {
    encryption_changed: "Not saved, because encryption in this chat changed since the message was sent.",
    archived: "Not saved. This channel is archived.",
    not_found: "Not saved. The message was deleted.",
    too_fast: "Not saved. That was too quick, so wait a moment and try again.",
    too_large: "Not saved. The message is too long.",
    muted: "Not saved. You're muted in this channel.",
    read_only: "Not saved. Only moderators can post in this channel.",
    device_locked: "Not saved. Unlock your messages in this browser first.",
  },
  "The change couldn't be saved. Try again.",
);

export const touch = matchMedia("(pointer: coarse)");

export function openComposer(store, chat, name, onSent) {
  let editing = null;
  let saving = false;

  const listId = `mentions-${chat.id}`;
  const editor = openEditor({ label: `Message to ${name}`, listId, onInput, onKey, onMove: () => mentions.suggest(), onLeave: () => mentions.close() });
  const mentions = openMentions({ store, chat, editor, listId, onPerson: (person) => (editing ?? chat).mentions.push(person) });
  const sendButton = el("button", { type: "submit", class: "send", "aria-label": "Send" }, icon("send"));
  const picker = el("input", { type: "file", multiple: true, accept: ACCEPTED, hidden: true, change: onPick });
  const attach = el("button", { type: "button", class: "iconbtn", "aria-label": "Attach files", "data-tip": "Attach files", click: () => picker.click() }, icon("attach"));
  const tag = el("button", { type: "button", class: "iconbtn", "aria-label": "Tag a Drive file or folder", "data-tip": "Tag a Drive file or folder", click: () => tagFile(node, addLink) }, icon("folder"));
  const emoji = el("button", { type: "button", class: "iconbtn", "aria-label": "Emoji", "aria-haspopup": "true", "data-tip": "Emoji", pointerdown: (e) => e.preventDefault(), click: () => pickEmoji(node, emoji, addEmoji) }, icon("emoji"));
  const box = openMarkdownBox({ onInput, onClose: () => editor.focus(), onError: (text) => fail(text) });
  editor.toolbar.append(emoji, box.button, attach, tag);
  const chips = el("div", { class: "files", role: "group", "aria-label": "Attached files", hidden: true });
  const form = el("form", { class: "composer", submit: onSubmit }, editor.toolbar, box.node, picker, editor.input, sendButton);
  const bannerTitle = el("b");
  const bannerText = el("span", { class: "quote-text" });
  const banner = el("div", { class: "composing", hidden: true }, el("div", {}, bannerTitle, bannerText), el("button", { type: "button", class: "iconbtn", "aria-label": "Cancel", "data-tip": "Cancel", click: cancel }, icon("close")));
  const problem = errorLine();
  const node = el("div", { class: "compose" }, mentions.node, problem, banner, chips, form);

  const fail = (text) => showError(problem, text);

  const read = () => joinMarkdown(editor.read(), box.read());

  const isEmpty = () => !read().text &&!(editing ?? chat).files.length;

  function onPick() {
    const picked = [...picker.files];
    picker.value = "";
    const text = pickProblem(picked, chat.files.length);
    fail(text);
    if (text) return;
    chat.files = [...chat.files, ...toDrafts(picked)];
    render();
    editor.focus();
  }

  function addLink(link) {
    if (saving) return;
    editor.focus();
    const gap = /\S$/.test(editor.caret()?.before ?? "") ? " " : "";
    editor.insert(`${gap}${link} `);
  }

  function addEmoji(picked) {
    if (saving) return;
    editor.focus();
    editor.insert(picked);
  }

  function lock(on) {
    editor.lock(on);
    box.lock(on);
    emoji.disabled = on;
  }

  function lengthProblem() {
    const content = read();
    if (box.read()) return new TextEncoder().encode(JSON.stringify(content)).length > MAX_MARKDOWN_BYTES ? "That Markdown is too long for one message. Shorten it, or send it in parts." : "";
    const extra = content.text.length - MAX_CHARS;
    return extra > 0 ? `That's ${extra} characters too long. Shorten it, or send it in parts.` : "";
  }

  function dropFile(file) {
    chat.files = chat.files.filter((f) => f !== file);
    fail("");
    render();
    editor.focus();
  }

  function checkSend() {
    sendButton.disabled = saving || isEmpty();
  }

  function write(content) {
    const { typed, markdown } = splitMarkdown(content);
    editor.write(typed);
    box.write(markdown);
    checkSend();
  }

  function onInput() {
    if (!editing) {
      chat.draft = read();
      if (chat.draft.text) store.tellTyping(chat.id);
    }
    fail("");
    checkSend();
    mentions.suggest();
  }

  function onKey(e) {
    if (e.isComposing) return;
    if (!e.shiftKey && mentions.onKey(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key === "Escape" && (editing || chat.reply)) {
      e.stopPropagation();
      cancel();
      return;
    }
    if (e.key !== "Enter" || e.shiftKey || touch.matches) return;
    e.preventDefault();
    form.requestSubmit();
  }

  function contentOf({ mentions, reply_to, files }) {
    const { text, format } = read();
    const isForAll = !chat.other && /(?:^|\s)@everyone(?![\w-])/.test(editor.read().text);
    const named = [...new Map([...(isForAll ? [EVERYONE] : []), ...mentions].map((m) => [m.id, m])).values()].filter((m) => text.includes(`@${m.name}`));
    return { text, format, reply_to, mentions: named.slice(0, MAX_MENTIONS), files };
  }

  function onSubmit(e) {
    e.preventDefault();
    if (saving || isEmpty()) return;
    mentions.close();
    const tooLong = lengthProblem();
    fail(tooLong);
    if (tooLong) return;
    if (editing) return save();
    const content = contentOf({ mentions: chat.mentions, reply_to: chat.reply, files: chat.files });
    Object.assign(chat, { draft: BLANK, reply: null, mentions: [], files: [] });
    write(BLANK);
    onSent();
    store.send(chat.id, content);
    editor.focus();
  }

  async function save() {
    const content = contentOf(editing);
    if (content.text === editing.text && JSON.stringify(content.format) === JSON.stringify(editing.format)) return cancel();
    saving = true;
    lock(true);
    checkSend();
    try {
      await store.edit(chat.id, editing.id, content);
      saving = false;
      lock(false);
      cancel();
    } catch (err) {
      console.error("could not edit a message:", err);
      fail(problemOf(err));
    }
    saving = false;
    lock(false);
    checkSend();
  }

  function cancel() {
    if (saving) return;
    if (editing) {
      editing = null;
      write(chat.draft);
    } else chat.reply = null;
    fail("");
    render();
    editor.focus();
  }

  function render() {
    const isGone = (id) => chat.entries.get(id)?.message.deleted;
    if (editing && !saving && isGone(editing.id)) {
      editing = null;
      write(chat.draft);
      fail("The message you were editing was deleted.");
    }
    if (chat.reply && isGone(chat.reply)) chat.reply = null;
    editor.hint(chat.encrypted === false ? "Write a message (not encrypted)" : "Write a message");
    attach.hidden = !!editing || chat.encrypted === null;
    chips.hidden = !!editing || !chat.files.length;
    chips.replaceChildren(...fileChips(chat.files, dropFile));
    sendButton.disabled = saving || isEmpty();
    sendButton.setAttribute("aria-label", editing ? "Save" : "Send");
    const target = chat.entries.get(editing?.id ?? chat.reply);
    banner.hidden = !target;
    if (!target) return;
    const { sender_id } = target.message;
    bannerTitle.textContent = editing ? "Edit message" : `Reply to ${sender_id === store.userId ? "yourself" : personName(store, chat, sender_id)}`;
    bannerText.textContent = excerptOf(target);
  }

  write(chat.draft);

  return {
    node,
    fail,
    render,
    focus: editor.focus,
    close: editor.close,

    reply(id) {
      if (saving) return;
      if (editing) {
        editing = null;
        write(chat.draft);
      }
      chat.reply = id;
      render();
      editor.focus();
    },

    edit({ message, content }) {
      if (saving) return;
      mentions.close();
      fail("");
      editing = { ...content, id: message.id, mentions: [...content.mentions] };
      write(content);
      render();
      editor.focus();
    },
  };
}
