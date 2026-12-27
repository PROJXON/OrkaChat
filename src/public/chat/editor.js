import { el, icon } from "./dom.js";
import { cleanFormat, inlineNodes, linesOf, LISTS } from "./rich.js";

const MARKS = { B: "bold", STRONG: "bold", I: "italic", EM: "italic", S: "strike", STRIKE: "strike", DEL: "strike", CODE: "code" };
const BLOCKS = new Set(["DIV", "P", "LI", "UL", "OL"]);
const HOLDER = "\u200b";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const keyHint = (keys) => (isMac ? `⌘${keys.replace("Shift+", "⇧")}` : `Ctrl+${keys}`);

const TOOLS = [
  { type: "bold", label: "Bold", keys: "B", command: "bold" },
  { type: "italic", label: "Italic", keys: "I", command: "italic" },
  { type: "strike", label: "Strikethrough", keys: "Shift+X", command: "strikeThrough" },
  { type: "code", label: "Code", keys: "E" },
  { type: "bullet", label: "Bulleted list", keys: "Shift+8", command: "insertUnorderedList" },
  { type: "number", label: "Numbered list", keys: "Shift+7", command: "insertOrderedList" },
];

const run = (command, value) => document.execCommand(command, false, value);

function readFrom(root) {
  const format = [];
  let text = "";
  let isFresh = true;
  let isPending = false;

  function flush() {
    if (isPending) text += "\n";
    isPending = false;
  }

  function edge() {
    if (!isFresh) isPending = true;
    isFresh = true;
  }

  function mark(type, start, end) {
    if (start >= end) return;
    const last = format.findLast((f) => f.type === type);
    if (last?.end === start && !Object.hasOwn(LISTS, type)) last.end = end;
    else format.push({ type, start, end });
  }

  function walk(node, types) {
    if (node.nodeType === Node.TEXT_NODE) {
      const part = node.data.replaceAll(HOLDER, "").replaceAll("\u00a0", " ");
      if (!part) return;
      flush();
      const start = text.length;
      text += part;
      isFresh = part.endsWith("\n");
      for (const type of types) mark(type, start, text.length);
      return;
    }
    if (node.nodeName === "BR") {
      flush();
      text += "\n";
      isFresh = true;
      return;
    }
    const isBlock = BLOCKS.has(node.nodeName) && node !== root;
    if (isBlock) edge();
    if (node.nodeName === "LI") flush();
    const start = text.length;
    const type = MARKS[node.nodeName];
    const inner = type && !types.includes(type) ? [...types, type] : types;
    for (const child of node.childNodes) walk(child, inner);
    if (node.nodeName === "LI") mark(node.parentNode.nodeName === "OL" ? "number" : "bullet", start, text.endsWith("\n") ? text.length - 1 : text.length);
    if (isBlock) edge();
  }

  walk(root, []);
  const trimmed = text.trim();
  const shift = text.length - text.trimStart().length;
  const moved = format.map(({ type, start, end }) => ({ type, start: Math.max(0, start - shift), end: Math.min(trimmed.length, end - shift) }));
  return { text: trimmed, format: cleanFormat(moved, trimmed.length) };
}

function nodesOf(content) {
  const out = [];
  for (const { start, end, list } of linesOf(content)) {
    const parts = start === end ? [el("br")] : inlineNodes(content, start, end);
    if (!list) out.push(el("div", {}, ...parts));
    else if (out.at(-1)?.localName === LISTS[list]) out.at(-1).append(el("li", {}, ...parts));
    else out.push(el(LISTS[list], {}, el("li", {}, ...parts)));
  }
  return out;
}

export function openEditor({ label, listId, onInput, onKey, onMove, onLeave }) {
  let isLocked = false;
  let isNew = true;

  const input = el("div", {
    class: "editor",
    contenteditable: "true",
    role: "textbox",
    "aria-multiline": "true",
    "aria-label": label,
    "aria-autocomplete": "list",
    "aria-controls": listId,
    input: changed,
    beforeinput: (e) => e.inputType === "formatUnderline" && e.preventDefault(),
    keydown: onKeyDown,
    click: onMove,
    blur: onLeave,
    paste: (e) => place(e, e.clipboardData),
    drop: (e) => place(e, e.dataTransfer),
  });
  const buttons = TOOLS.map((tool) => {
    const tip = `${tool.label} (${keyHint(tool.keys)})`;
    return el("button", { type: "button", class: "iconbtn", "aria-label": tool.label, "data-tip": tip, "aria-pressed": "false", pointerdown: (e) => e.preventDefault(), click: () => toggle(tool) }, icon(tool.type));
  });
  const toolbar = el("div", { class: "formats", role: "toolbar", "aria-label": "Formatting" }, ...buttons);

  const selected = () => {
    const selection = getSelection();
    return selection.rangeCount && input.contains(selection.anchorNode) && input.contains(selection.focusNode) ? selection.getRangeAt(0) : null;
  };

  const codeAt = (node) => (node.nodeType === Node.TEXT_NODE ? node.parentElement : node).closest(".editor code");

  function show() {
    if (!input.isConnected) return;
    const range = selected();
    TOOLS.forEach(({ command }, i) => {
      const isOn = !!range && (command ? document.queryCommandState(command) : !!codeAt(range.startContainer));
      buttons[i].setAttribute("aria-pressed", String(isOn));
    });
  }

  function changed() {
    mark();
    show();
    onInput();
  }

  function mark() {
    input.toggleAttribute("data-blank", !input.textContent.replaceAll(HOLDER, "") && !input.querySelector("li,div+div,br+br"));
  }

  function place(e, data) {
    e.preventDefault();
    const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
    if (text && !isLocked) run("insertText", text);
  }

  function putCaret(node, offset) {
    getSelection().collapse(node, offset);
  }

  function textNodesIn(range) {
    const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) if (range.intersectsNode(walker.currentNode)) found.push(walker.currentNode);
    return found;
  }

  function toggleCode() {
    const range = selected();
    if (!range) return;
    const code = codeAt(range.startContainer);
    if (range.collapsed) {
      const holder = document.createTextNode(HOLDER);
      if (code) code.after(holder);
      else range.insertNode(el("code", {}, holder));
      putCaret(holder, 1);
      return;
    }
    const { startContainer, startOffset, endContainer, endOffset } = range;
    const pieces = textNodesIn(range).flatMap((node) => {
      const from = node === startContainer ? startOffset : 0;
      const to = node === endContainer ? endOffset : node.length;
      if (from >= to) return [];
      if (to < node.length) node.splitText(to);
      return [from ? node.splitText(from) : node];
    });
    if (!pieces.length) return;
    if (code) for (const old of new Set(pieces.map(codeAt).filter(Boolean))) old.replaceWith(...old.childNodes);
    else {
      for (const piece of pieces) {
        if (codeAt(piece)) continue;
        const wrap = el("code");
        piece.replaceWith(wrap);
        wrap.append(piece);
      }
    }
    getSelection().setBaseAndExtent(pieces[0], 0, pieces.at(-1), pieces.at(-1).length);
  }

  function toggle({ command }) {
    if (isLocked) return;
    if (!selected()) focus();
    if (command) run(command);
    else toggleCode();
    changed();
  }

  function onKeyDown(e) {
    onKey(e);
    if (e.defaultPrevented || e.isComposing) return;
    if (e.key === "Enter" && e.shiftKey) {
      const range = selected();
      const from = range?.startContainer;
      if (!(from?.nodeType === Node.TEXT_NODE ? from.parentElement : from)?.closest(".editor li")) return;
      e.preventDefault();
      run("insertParagraph");
      return;
    }
    if (!(isMac ? e.metaKey : e.ctrlKey) || e.altKey) return;
    const tool = TOOLS.find(({ keys }) => e.shiftKey === keys.startsWith("Shift+") && (e.code === `Digit${keys.at(-1)}` || e.key.toUpperCase() === keys.at(-1)));
    if (!tool) return;
    e.preventDefault();
    toggle(tool);
  }

  function focus() {
    input.focus();
    if (!isNew && selected() && getSelection().anchorNode !== input) return;
    isNew = false;
    getSelection().selectAllChildren(input);
    getSelection().collapseToEnd();
  }

  const onSelection = () => {
    if (!input.isConnected) return;
    if (document.activeElement === input) show();
  };

  run("defaultParagraphSeparator", "div");
  document.addEventListener("selectionchange", onSelection);

  return {
    input,
    toolbar,
    focus,
    read: () => readFrom(input),
    close: () => document.removeEventListener("selectionchange", onSelection),

    write(content) {
      input.replaceChildren(...(content.text ? nodesOf(content) : []));
      isNew = true;
      mark();
      show();
    },

    lock(on) {
      isLocked = on;
      input.contentEditable = String(!on);
      for (const button of buttons) button.disabled = on;
    },

    hint(text) {
      input.dataset.placeholder = text;
      input.setAttribute("aria-placeholder", text);
    },

    caret() {
      const range = selected();
      if (!range?.collapsed || range.startContainer.nodeType !== Node.TEXT_NODE) return null;
      return { node: range.startContainer, offset: range.startOffset, before: range.startContainer.data.slice(0, range.startOffset).replaceAll("\u00a0", " ") };
    },

    insert(text, back = 0) {
      if (!selected()) focus();
      const range = selected();
      const { startContainer: node, startOffset: offset } = range;
      if (back) getSelection().setBaseAndExtent(node, offset - back, node, offset);
      run("insertText", text);
    },
  };
}
