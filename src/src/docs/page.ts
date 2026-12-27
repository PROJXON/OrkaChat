import { esc, helpPage, type Viewer } from "../shell";
import { sections } from "./content";

export function docsPage(viewer: Viewer, chat: string): string {
  const items = sections(chat);
  const contents = items.map((s) => `<a href="#${s.id}">${esc(s.title)}</a>`).join("");
  const cards = items
    .map((s) => `<section class="ok-card" id="${s.id}"><div class="card-head"><h2>${esc(s.title)}</h2></div><div class="docs-body">${s.body}</div></section>`)
    .join("");
  return helpPage(viewer, "docs", `<div class="docs"><nav class="docs-toc" aria-label="Docs contents"><p class="ok-kicker">On this page</p>${contents}</nav><div class="docs-main">${cards}</div></div>`);
}
