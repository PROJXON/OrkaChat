import { el, icon } from "./dom.js";

const FILE_NAME = /\.(md|markdown|txt)$/i;
const MAX_FILE_BYTES = 200_000;

export function openMarkdownBox({ onInput, onClose, onError }) {
  const input = el("textarea", {
    class: "ok-textarea",
    rows: "6",
    placeholder: "Paste Markdown here, or drop a .md file",
    "aria-label": "Markdown",
    spellcheck: "false",
    input: onInput,
    paste: (e) => takeFile(e, e.clipboardData),
    drop: (e) => takeFile(e, e.dataTransfer),
  });
  const remove = el("button", { type: "button", class: "iconbtn", "aria-label": "Remove Markdown", "data-tip": "Remove Markdown", click: close }, icon("close"));
  const node = el("div", { class: "md-box", hidden: true }, input, remove);
  const button = el("button", { type: "button", class: "iconbtn md-button", "aria-label": "Add Markdown", "data-tip": "Add Markdown", "aria-pressed": "false", click: toggle }, ".md");

  function show(on) {
    node.hidden = !on;
    button.setAttribute("aria-pressed", String(on));
  }

  function close() {
    input.value = "";
    show(false);
    onInput();
    onClose();
  }

  function toggle() {
    if (!node.hidden && !input.value.trim()) return close();
    show(true);
    input.focus();
  }

  async function takeFile(e, data) {
    if (!data.files.length) return;
    e.preventDefault();
    const file = [...data.files].find((f) => FILE_NAME.test(f.name));
    if (!file) return onError("Only .md and .txt files can go in this box.");
    if (file.size > MAX_FILE_BYTES) return onError("That file is too long for one message.");
    try {
      const text = await file.text();
      if (node.hidden || input.readOnly) return;
      input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
      onInput();
    } catch (err) {
      console.error("could not read a Markdown file:", err);
      onError("That file couldn't be read. Try again.");
    }
  }

  return {
    node,
    button,
    read: () => (node.hidden ? "" : input.value.replace(/^(?:[ \t]*\n)+/, "").trimEnd()),

    write(text) {
      input.value = text;
      show(!!text);
    },

    lock(on) {
      input.readOnly = on;
      remove.disabled = on;
      button.disabled = on;
    },
  };
}
