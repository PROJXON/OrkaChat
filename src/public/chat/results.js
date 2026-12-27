import { fold, matches, wordsOf } from "../crypto/search-index.js";
import { avatar, el, icon, when } from "./dom.js";

const WAIT_MS = 200;
const SHOWN = 100;
const LEAD_CHARS = 24;

function snippet(text, words) {
  for (const { 0: word, index } of text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    if (!words.some((w) => fold(word).startsWith(` ${w}`))) continue;
    return index > LEAD_CHARS ? `…${text.slice(text.lastIndexOf(" ", index - LEAD_CHARS / 2) + 1)}` : text;
  }
  return text;
}

export function messageResults(store, { onOpen, nameOf, senderOf, render }) {
  const { search } = store;
  const rows = new Map();
  let text = "";
  let words = [];
  let found = [];
  let isFresh = false;
  let sent = null;
  let timer = 0;

  const title = el("p", { class: "list-note", role: "status" });
  const askText = el("span", { class: "lbl" });
  const askButton = el("button", { type: "button", class: "nav-item ask-search", "data-tip": "Sends these words to the OrkaChat server", click: askServer }, icon("unlock"), askText);

  async function look() {
    timer = 0;
    const asked = text;
    if (!words.length) return;
    try {
      const results = await search.find(asked);
      await search.learnSenders(search.current(results, words));
      if (asked !== text) return;
      found = results;
    } catch (err) {
      console.error("could not search messages:", err);
      if (asked !== text) return;
    }
    isFresh = true;
    render();
  }

  const schedule = () => {
    if (words.length) timer ||= setTimeout(look, WAIT_MS);
  };

  async function askServer() {
    const asked = { text, state: "busy", results: [], more: false };
    sent = asked;
    render();
    try {
      const { results, more } = await search.findOpen(asked.text);
      await search.learnSenders(results);
      Object.assign(asked, { state: "done", results, more });
    } catch (err) {
      console.error("could not search unencrypted messages:", err);
      asked.state = "failed";
    }
    if (sent === asked) render();
  }

  function rowOf(result) {
    const chat = store.chats.get(result.chat_id);
    const name = nameOf(chat);
    const line = `${senderOf(store, chat, result.sender_id)}${snippet(result.text, words)}`;
    const time = when(result.sent_at);
    const key = JSON.stringify([name, line, time]);
    const old = rows.get(result.id);
    if (old?.key === key) return old.node;
    const node = el(
      "button",
      { type: "button", class: "nav-item convo", "data-tip": name, click: () => onOpen(result.chat_id, result.id) },
      avatar(name),
      el("span", { class: "lbl" }, el("b", {}, name), el("span", { class: "preview" }, line)),
      el("span", { class: "convo-side" }, el("time", {}, time)),
    );
    rows.set(result.id, { key, node });
    return node;
  }

  function titleText(count, isCut) {
    if (!isFresh || (!count && search.state === "working")) return "Searching messages…";
    if (search.state === "working") return "Messages. Still searching older ones…";
    if (search.state === "failed") return "Messages. Some couldn't be searched.";
    if (isCut) return "Messages. Only the newest are shown.";
    return count ? "Messages" : "No messages found";
  }

  function askLabel() {
    if (sent?.state === "busy") return "Searching unencrypted messages…";
    return sent?.state === "failed" ? "Couldn't search. Try again" : "Search unencrypted messages";
  }

  store.subscribe(schedule);

  return {
    set(next) {
      if (next === text) return;
      text = next;
      words = wordsOf(next);
      found = found.filter((r) => matches(r.folded, words));
      isFresh = false;
      sent = null;
      if (!words.length) {
        found = [];
        rows.clear();
        return;
      }
      search.start();
      schedule();
    },

    nodes() {
      if (!words.length) return [];
      const all = new Map([...found, ...(sent?.results ?? [])].map((r) => [r.id, r]));
      const results = search.current(all.values(), words).sort((a, b) => b.sent_at - a.sent_at);
      const label = titleText(results.length, results.length > SHOWN || !!sent?.more);
      if (title.textContent !== label) title.textContent = label;
      askText.textContent = askLabel();
      askButton.disabled = sent?.state === "busy";
      const canAsk = search.hasOpenMessages && sent?.state !== "done";
      return [title, ...results.slice(0, SHOWN).map(rowOf), ...(canAsk ? [askButton] : [])];
    },
  };
}
