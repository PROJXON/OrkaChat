import { el } from "./dom.js";
import { markdownNode } from "./markdown.js";

const MAX_FORMAT = 200;
const MARKDOWN = "markdown";
const TAGS = { bold: "strong", italic: "em", strike: "s", code: "code" };

export const LISTS = { bullet: "ul", number: "ol" };

const isSpan = (length) => (f) =>
  (f?.type === MARKDOWN || Object.hasOwn(TAGS, f?.type) || Object.hasOwn(LISTS, f?.type)) && Number.isSafeInteger(f.start) && Number.isSafeInteger(f.end) && f.start >= 0 && f.start < f.end && f.end <= length;

export const cleanFormat = (format, length) =>
  (Array.isArray(format) ? format : [])
    .filter(isSpan(length))
    .slice(0, MAX_FORMAT)
    .map(({ type, start, end }) => ({ type, start, end }));

export function splitMarkdown({ text, format }) {
  const span = format.find((f) => f.type === MARKDOWN);
  if (!span) return { typed: { text, format }, markdown: "" };
  const typed = text.slice(0, span.start).trimEnd();
  return { typed: { text: typed, format: cleanFormat(format.filter((f) => f.type !== MARKDOWN), typed.length) }, markdown: text.slice(span.start) };
}

export function joinMarkdown({ text, format }, markdown) {
  if (!markdown) return { text, format };
  const lead = text && `${text}\n\n`;
  const whole = lead + markdown;
  return { text: whole, format: cleanFormat([{ type: MARKDOWN, start: lead.length, end: whole.length }, ...format], whole.length) };
}

export function linesOf({ text, format }) {
  let start = 0;
  return text.split("\n").map((line) => {
    const end = start + line.length;
    const list = format.find((f) => Object.hasOwn(LISTS, f.type) && f.start < end && f.end > start)?.type ?? null;
    const found = { start, end, list };
    start = end + 1;
    return found;
  });
}

export function inlineNodes({ text, format }, start, end, plain = (part) => [part]) {
  const spans = format.filter((f) => Object.hasOwn(TAGS, f.type) && f.start < end && f.end > start);
  const edges = [...new Set([start, end, ...spans.flatMap((f) => [Math.max(start, f.start), Math.min(end, f.end)])])].sort((a, b) => a - b);
  return edges.slice(1).flatMap((to, i) => {
    const from = edges[i];
    const types = new Set(spans.filter((f) => f.start <= from && f.end >= to).map((f) => f.type));
    return [...types].reduce((nodes, type) => [el(TAGS[type], {}, ...nodes)], plain(text.slice(from, to)));
  });
}

export function richText(content, plain = (part) => [part]) {
  const { typed, markdown } = splitMarkdown(content);
  return [...(typed.text ? typedBlocks(typed, plain) : []), ...(markdown ? [markdownNode(markdown, plain)] : [])];
}

function typedBlocks(content, plain) {
  const out = [];
  for (const line of linesOf(content)) {
    const last = out.at(-1);
    if (last && last.list === line.list) last.lines.push(line);
    else out.push({ list: line.list, lines: [line] });
  }
  return out.map(({ list, lines }) =>
    list
      ? el(LISTS[list], {}, ...lines.map((l) => el("li", {}, ...inlineNodes(content, l.start, l.end, plain))))
      : el("p", {}, ...inlineNodes(content, lines[0].start, lines.at(-1).end, plain)),
  );
}
