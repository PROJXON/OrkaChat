import { el } from "./dom.js";
import { outside } from "./drive.js";

const MAX_DEPTH = 8;
const FENCE = /^ {0,3}(`{3,}|~{3,})([^`]*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
const INDENTED = /^(?: {4}|\t)/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?: +(.*))?$/;
const NEW_LIST = /^ {0,3}(?:[-*+]|1[.)]) +\S/;
const TASK = /^\[([ xX])\] +/;
const COLUMN = /^:?-+:?$/;
const SAFE_LINK = /^(?:https?:\/\/|mailto:)/i;

const INLINE = new RegExp(
  [
    /\\(?<escaped>[!-/:-@[-`{-~])/,
    /(?<!`)(?<ticks>`{1,3})(?!`)(?<code>[^]{1,2000}?)(?<!`)\k<ticks>(?!`)/,
    /(?<br><br {0,3}\/?>|\n)/,
    /<(?<auto>https?:\/\/[^\s<>]{1,2000})>/,
    /!?\[(?<label>(?:[^[\]]|!\[[^[\]]{0,300}\]\([^()]{0,1000}\)){0,1000})\]\( {0,9}<?(?<href>[^\s()<>]{1,2000}(?:\([^\s()<>]{0,200}\)[^\s()<>]{0,500})?)>?(?: {1,9}(?:"[^"]{0,300}"|'[^']{0,300}'))? {0,9}\)/,
    /(?<url>https?:\/\/[^\s<>]{0,2000}[^\s<>"'.,;:!?)\]*_~|])/,
    /\*\*\*(?=\S)(?<both>[^]{1,2000}?)(?<=\S)\*\*\*/,
    /\*\*(?=\S)(?<bold>[^]{1,2000}?)(?<=\S)\*\*(?!\*)/,
    /(?<!\w)__(?=\S)(?<bold2>[^]{1,2000}?)(?<=\S)__(?!\w)/,
    /\*(?=[^\s*])(?<italic>(?:\*\*|[^*]){1,2000}?)(?<=\S)\*(?!\*)/,
    /(?<!\w)_(?=[^\s_])(?<italic2>[^]{1,2000}?)(?<=\S)_(?!\w)/,
    /~~(?=\S)(?<strike>[^]{1,2000}?)(?<=\S)~~/,
  ]
    .map((part) => part.source)
    .join("|"),
  "g",
);

const isBlank = (line) => !line.trim();
const untab = (line) => line.replace(/^[ \t]+/, (space) => space.replaceAll("\t", "    "));
const indentOf = (line) => untab(line).search(/\S|$/);
const cellsOf = (row) => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll("\\|", "|"));

function inline(text, plain, inLink = false) {
  const out = [];
  let run = "";
  let from = 0;

  const flush = () => {
    if (run) out.push(...(inLink ? [run] : plain(run)));
    run = "";
  };
  const put = (node) => {
    flush();
    out.push(node);
  };
  const inner = (part) => inline(part, plain, inLink);

  for (const match of text.matchAll(INLINE)) {
    const { escaped, code, br, auto, label, href, url, both, bold = match.groups.bold2, italic = match.groups.italic2, strike } = match.groups;
    run += text.slice(from, match.index);
    from = match.index + match[0].length;
    const link = auto ?? url;
    if (escaped) run += escaped;
    else if (code) put(el("code", {}, code.replace(/^ (.*\S.*) $/, "$1")));
    else if (br) put(el("br"));
    else if (link) put(inLink ? link : outside(link, {}, link));
    else if (href) {
      flush();
      const shown = label ? inline(label, plain, true) : [href];
      if (inLink || !SAFE_LINK.test(href)) out.push(...shown);
      else out.push(outside(href, { "data-tip": href }, ...shown));
    } else if (both) put(el("strong", {}, el("em", {}, ...inner(both))));
    else if (bold) put(el("strong", {}, ...inner(bold)));
    else if (italic) put(el("em", {}, ...inner(italic)));
    else if (strike) put(el("s", {}, ...inner(strike)));
  }
  run += text.slice(from);
  flush();
  return out;
}

function columnsAt(lines, i) {
  if (!lines[i].includes("|") || !lines[i + 1]?.includes("-")) return null;
  const columns = cellsOf(lines[i + 1]);
  return columns.every((c) => COLUMN.test(c)) && columns.length === cellsOf(lines[i]).length ? columns : null;
}

const startsBlock = (lines, i) => [FENCE, HEADING, RULE, QUOTE, NEW_LIST].some((block) => block.test(lines[i])) || !!columnsAt(lines, i);

function nextFilled(lines, i) {
  while (i < lines.length && isBlank(lines[i])) i++;
  return i;
}

function readCode(lines, i) {
  const [, fence] = FENCE.exec(lines[i]);
  const indent = indentOf(lines[i]);
  const body = [];
  for (i++; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.length >= fence.length && line === fence[0].repeat(line.length)) break;
    body.push(lines[i].slice(Math.min(indent, lines[i].search(/[^ ]|$/))));
  }
  return [body, i + 1];
}

function readTable(lines, i, columns, plain) {
  const sides = columns.map((c) => (c.endsWith(":") ? (c.startsWith(":") ? "center" : "right") : null));
  const row = (line, tag) => {
    const cells = cellsOf(line);
    return el("tr", {}, ...sides.map((align, n) => el(tag, { align }, ...inline(cells[n] ?? "", plain))));
  };
  const head = el("thead", {}, row(lines[i], "th"));
  const rows = [];
  for (i += 2; i < lines.length && !isBlank(lines[i]) && lines[i].includes("|"); i++) rows.push(row(lines[i], "td"));
  return [el("div", { class: "md-table", tabindex: "0" }, el("table", {}, head, el("tbody", {}, ...rows))), i];
}

function readItem(lines, i, base, width) {
  const body = [ITEM.exec(untab(lines[i]))[3] ?? ""];
  for (i++; i < lines.length; ) {
    const next = nextFilled(lines, i);
    if (next === lines.length) return [body, next];
    if (indentOf(lines[next]) >= base + 2) {
      for (; i < next; i++) body.push("");
      const line = untab(lines[i++]);
      body.push(line.slice(Math.min(width, indentOf(line))));
    } else if (next === i && !isBlank(lines[i - 1]) && !startsBlock(lines, i) && !ITEM.test(untab(lines[i]))) body.push(lines[i++].trimStart());
    else return [body, next];
  }
  return [body, i];
}

function readList(lines, i, plain, depth) {
  const [, space, marker] = ITEM.exec(untab(lines[i]));
  const kind = marker.at(-1);
  const base = space.length;
  const items = [];
  while (i < lines.length && !RULE.test(lines[i])) {
    const item = ITEM.exec(untab(lines[i]));
    if (item?.[2].at(-1) !== kind) break;
    const [body, next] = readItem(lines, i, base, item[1].length + item[2].length + 1);
    const task = TASK.exec(body[0]);
    if (task) body[0] = body[0].slice(task[0].length);
    const isDone = task && task[1] !== " ";
    const box = task && el("input", { type: "checkbox", disabled: true, checked: isDone, "aria-label": isDone ? "Done" : "Not done" });
    items.push(el("li", { class: task && "task" }, box, ...blocks(body, plain, depth + 1)));
    i = next;
  }
  const start = Number.parseInt(marker, 10);
  return [Number.isNaN(start) ? el("ul", {}, ...items) : el("ol", { start }, ...items), i];
}

function readQuote(lines, i) {
  const body = [];
  for (; i < lines.length && !isBlank(lines[i]); i++) {
    if (!QUOTE.test(lines[i]) && startsBlock(lines, i)) break;
    body.push(lines[i].replace(QUOTE, ""));
  }
  return [body, i];
}

const headingOf = (level, text, plain) => el(`h${Math.min(level + 2, 6)}`, { class: `md-h${level}` }, ...inline(text, plain));

function readParagraph(lines, i, plain) {
  let text = lines[i].trimStart();
  for (i++; i < lines.length && !isBlank(lines[i]); i++) {
    const underline = UNDERLINE.exec(lines[i]);
    if (underline) return [headingOf(underline[1][0] === "=" ? 1 : 2, text.trim(), plain), i + 1];
    if (startsBlock(lines, i)) break;
    const isBroken = text.endsWith("  ") || text.endsWith("\\");
    text = `${text.endsWith("\\") ? text.slice(0, -1) : text.trimEnd()}${isBroken ? "\n" : " "}${lines[i].trimStart()}`;
  }
  return [el("p", {}, ...inline(text.trimEnd(), plain)), i];
}

const codeBlock = (body) => el("pre", { tabindex: "0" }, el("code", {}, body.join("\n")));

function blocks(lines, plain, depth) {
  if (depth > MAX_DEPTH) return [el("p", {}, ...inline(lines.join("\n"), plain))];
  const out = [];
  let i = nextFilled(lines, 0);
  while (i < lines.length) {
    const line = lines[i];
    const heading = HEADING.exec(line);
    const columns = columnsAt(lines, i);
    let node;
    if (FENCE.test(line)) {
      const [body, next] = readCode(lines, i);
      [node, i] = [codeBlock(body), next];
    } else if (heading) {
      node = headingOf(heading[1].length, (heading[2] ?? "").trim().replace(/(?:^|\s)#+$/, ""), plain);
      i++;
    } else if (RULE.test(line)) {
      node = el("hr");
      i++;
    } else if (QUOTE.test(line)) {
      const [body, next] = readQuote(lines, i);
      [node, i] = [el("blockquote", {}, ...blocks(body, plain, depth + 1)), next];
    } else if (INDENTED.test(line)) {
      const body = [];
      for (; i < lines.length && (isBlank(lines[i]) || INDENTED.test(lines[i])); i++) body.push(lines[i].replace(INDENTED, ""));
      while (isBlank(body.at(-1))) body.pop();
      node = codeBlock(body);
    } else if (columns) [node, i] = readTable(lines, i, columns, plain);
    else if (ITEM.test(line)) [node, i] = readList(lines, i, plain, depth);
    else [node, i] = readParagraph(lines, i, plain);
    out.push(node);
    i = nextFilled(lines, i);
  }
  return out;
}

export const markdownNode = (text, plain) => el("div", { class: "md" }, ...blocks(text.split("\n"), plain, 0));
