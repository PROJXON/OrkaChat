import { explainer } from "../live.js";
import { formDialog } from "./dialogs.js";
import { el } from "./dom.js";
import { confirm } from "./group-dialogs.js";

const MAX_REPORTED = 20;
const MAX_NOTE = 500;

const problemOf = explainer(
  {
    not_found: "These messages can't be reached any more.",
    too_fast: "That was too quick. Wait a moment and try again.",
    too_many: "You have 10 open reports. Send this one after an admin has closed some.",
    too_large: "These messages are too long to send together. Report a single message instead.",
  },
  "The report couldn't be sent. Try again.",
);

const copyOf = ({ message, content }) => ({ id: message.id, text: content.text, files: content.files.map((f) => f.name) });

async function latest(store, chat) {
  if (!chat.loaded) await store.loadOlder(chat.id);
  if (!chat.loaded) throw new Error("the messages did not load");
  return store
    .messagesOf(chat)
    .filter((e) => e.content)
    .slice(-MAX_REPORTED)
    .map(copyOf);
}

export function reportDialog(parent, store, chat, entry = null) {
  const note = el("textarea", { class: "ok-textarea", maxlength: String(MAX_NOTE), placeholder: "Optional" });
  const single = entry && [copyOf(entry)];
  const kind = chat.channel ? "channel" : chat.group ? "group" : "chat";
  formDialog({
    parent,
    title: single ? "Report this message?" : `Report this ${kind}?`,
    body: [
      el("p", {}, single ? "OrkaChat's admins get a readable copy of this message, even if the chat is encrypted." : `OrkaChat's admins get a readable copy of the latest ${MAX_REPORTED} messages you can read here, yours included, even if the chat is encrypted.`),
      el("p", {}, "They also see who sent it and when, the names of attached files but not the files, your name and your note. Nobody in the chat is told. If an admin's messages are in the report, only owners and other admins see it."),
    ],
    field: [el("label", {}, "What's wrong?", note)],
    action: "Send report",
    busy: "Sending…",
    async onSubmit() {
      try {
        const messages = single ?? (await latest(store, chat));
        if (!messages.length) return "There are no messages here to report.";
        await store.report(chat.id, note.value, messages);
        return "";
      } catch (err) {
        console.error("could not send a report:", err);
        return problemOf(err);
      }
    },
  });
}

export function askBlock(parent, store, chat) {
  const { name } = chat.other;
  const blocked = !chat.blocked;
  const text = blocked
    ? `${name} can't send you direct messages, and you can't write to them here. They aren't told. You still see each other in groups and channels.`
    : `${name} can send you direct messages again. Messages they tried to send before don't arrive.`;
  confirm(parent, `${blocked ? "Block" : "Unblock"} ${name}?`, text, blocked ? "Block" : "Unblock", () => store.setBlocked(chat.id, blocked));
}

export function warningNotice(store) {
  const done = el("button", { type: "button", class: "ok-btn sm tonal", click: dismiss }, "I understand");
  const node = el(
    "div",
    { class: "notice", role: "status", hidden: true },
    el("span", {}, "Warning from OrkaChat's admins: someone reported your messages, and an admin reviewed them. If it happens again, you could be removed from channels or suspended."),
    done,
  );

  async function dismiss() {
    done.disabled = true;
    try {
      await store.dismissWarning();
    } catch (err) {
      console.error("could not dismiss a warning:", err);
    }
    done.disabled = false;
  }

  const render = () => {
    node.hidden = !store.isWarned;
  };
  store.subscribe(render);
  render();
  return node;
}
