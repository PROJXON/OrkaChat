import { UNREADABLE } from "../crypto/messages.js";
import { clock, el, icon, smallButton } from "./dom.js";
import { withLinks } from "./drive.js";
import { EMOJI, MISSING, summaryOf } from "./entries.js";
import { fileNames } from "./files.js";
import { memberName } from "./groups.js";
import { nameOf } from "./list.js";
import { richText } from "./rich.js";

const EXCERPT = 200;

function problemText(code, name, isGroup) {
  if (code === "no_devices" && isGroup) return "Not sent. Nobody else in this group has opened OrkaChat yet, so the message can't be encrypted for them. Try again once someone has.";
  if (code === "no_devices") return `Not sent. ${name} hasn't opened OrkaChat yet, so the message can't be encrypted for them. Try again once they have.`;
  if (code === "encryption_changed") return "Not sent, because encryption in this chat changed or couldn't be checked. Look at the lock, then try again.";
  if (code === "archived") return "Not sent. This channel is archived.";
  if (code === "muted") return "Not sent. You're muted in this channel.";
  if (code === "read_only") return "Not sent. Only moderators can post in this channel.";
  if (code === "too_fast") return "Not sent. You're sending too quickly.";
  if (code === "too_large") return "Not sent. The message or a file is too large.";
  if (code === "file_unreadable") return "Not sent. A file was moved or changed, so attach it again.";
  if (code === "device_locked") return "Not sent. Unlock your messages in this browser first.";
  if (code === "signed_out") return "Not sent. You're signed out.";
  return "Not sent.";
}

export function personName(store, chat, id) {
  if (id === store.userId) return "You";
  return chat.group || chat.channel ? memberName(chat, id) : nameOf(chat);
}

export function seenText(store, chat, people) {
  if (chat.other) return "Seen";
  const names = people.map((id) => personName(store, chat, id));
  if (names.length === 1) return `Seen by ${names[0]}`;
  return names.length === 2 ? `Seen by ${names[0]} and ${names[1]}` : `Seen by ${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

export function typingText(store, chat) {
  const names = [...chat.typing.keys()].map((id) => personName(store, chat, id));
  if (!names.length) return "";
  if (names.length === 1) return `${names[0]} is typing…`;
  return names.length === 2 ? `${names[0]} and ${names[1]} are typing…` : "Several people are typing…";
}

export const excerptOf = (entry) => (entry.content ? summaryOf(entry.content) : UNREADABLE).slice(0, EXCERPT);

function withMentions(text, mentions, userId) {
  if (!mentions.length) return [text];
  const names = [...new Set(mentions.map((m) => m.name))].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const mine = new Set(mentions.filter((m) => m.id === userId).map((m) => `@${m.name}`));
  return text.split(new RegExp(`(@(?:${names.join("|")}))`)).map((part, i) => (i % 2 ? el("span", { class: `mention${mine.has(part) ? " you" : ""}` }, part) : part));
}

function quoteBlock(store, chat, quote, onJump) {
  if (!quote) return el("div", { class: "quote" }, "Loading…");
  if (quote === MISSING) return el("div", { class: "quote" }, "The original message isn't available");
  const { id, sender_id } = quote.message;
  const block = el(
    "button",
    { type: "button", class: "quote", "data-act": "quote", "data-tip": "Go to this message", click: () => onJump(id, block) },
    el("span", { class: "ok-sr" }, "Reply to "),
    el("b", {}, personName(store, chat, sender_id)),
    el("span", { class: "quote-text" }, excerptOf(quote)),
  );
  return block;
}

function reactionRow(store, chat, entry, active, onReact) {
  const chips = [];
  for (const emoji of EMOJI) {
    const people = [...entry.reactions].filter(([, r]) => r.emoji?.includes(emoji)).map(([id]) => id);
    if (!people.length) continue;
    const names = people.map((id) => personName(store, chat, id)).join(", ");
    const pressed = people.includes(store.userId);
    chips.push(
      el(
        "button",
        { type: "button", class: "reaction", "data-act": emoji, disabled: !active, "data-tip": names, "aria-label": `${emoji} ${people.length}: ${names}`, "aria-pressed": String(pressed), click: () => onReact(entry.message.id, emoji) },
        emoji,
        el("span", {}, String(people.length)),
      ),
    );
  }
  return chips.length > 0 && el("div", { class: "reactions" }, ...chips);
}

function actionBar(entry, { active, canReply, hasMenu, onPick, onReply, onMenu }) {
  const act = (name, label, act, run, opens = false) => {
    const button = el("button", { type: "button", class: "act", "data-act": act, "aria-haspopup": opens && "true", "aria-label": label, "data-tip": label, click: () => run(entry, button) }, icon(name));
    return button;
  };
  const canAnswer = !!entry.content && active;
  if (!canAnswer && !hasMenu) return null;
  return el(
    "div",
    { class: "acts", role: "group", "aria-label": "Message actions" },
    canAnswer && act("react", "React", "react", onPick, true),
    canAnswer && canReply && act("reply", "Reply", "reply", onReply),
    hasMenu && act("more", "More actions", "menu", onMenu, true),
  );
}

export function messageRow(store, chat, entry, { quote, files, cards, active, canReply, hasMenu, onJump, onReact, onPick, onReply, onMenu }) {
  const { message, content, retry } = entry;
  const mine = message.sender_id === store.userId;
  const shared = chat.group || chat.channel;
  const name = personName(store, chat, message.sender_id);
  const from = shared && !mine ? el("b", { class: "from" }, name) : el("span", { class: "ok-sr" }, `${name}: `);
  const plain = (piece) => withLinks(piece).flatMap((part) => (typeof part === "string" ? withMentions(part, content.mentions, store.userId) : part));
  const text = !content ? [el("p", {}, retry ? "This message can't be read yet" : UNREADABLE)] : content.text ? richText(content, plain) : [];
  const isNamed = !mine && text.some((block) => block.querySelector(".mention.you"));
  const bubble = el(
    "div",
    { class: `msg ${mine ? "me" : "them"}${content ? "" : " unreadable"}${isNamed ? " named" : ""}`, tabindex: "-1" },
    from,
    isNamed && el("span", { class: "ok-sr" }, "Mentions you. "),
    content?.reply_to && quoteBlock(store, chat, quote, onJump),
    ...text,
    files,
    cards,
    el("time", { datetime: new Date(message.sent_at).toISOString() }, `${clock(message.sent_at)}${message.edited ? " · edited" : ""}`),
    reactionRow(store, chat, entry, active, onReact),
    actionBar(entry, { active, canReply, hasMenu, onPick, onReply, onMenu }),
  );
  return el("div", { class: `line ${mine ? "mine" : ""}`, "data-id": message.id }, bubble);
}

export const noticeRow = (text, ...buttons) => el("div", { class: "key-change" }, el("span", {}, text), ...buttons);

export const securedLine = () => el("p", { class: "secured", hidden: true }, icon("lock", "s12"), el("span", {}, "Messages and files are end-to-end encrypted"));

export function pendingRow({ content, error }, name, isGroup, { onRetry, onDiscard }) {
  const bubble = el("div", { class: "msg me pending" }, ...(content.text ? richText(content) : []), fileNames(content.files), !error && el("span", { class: "sending" }, "Sending…"));
  if (!error) return el("div", { class: "line mine" }, bubble);
  const problem = el("div", { class: "error", role: "alert" }, el("span", {}, problemText(error, name, isGroup)), smallButton("Try again", "tonal", onRetry), smallButton("Discard", "outlined", onDiscard));
  return el("div", { class: "line mine failed" }, bubble, problem);
}
