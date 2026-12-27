const SVG = "http://www.w3.org/2000/svg";
const DAY = 24 * 60 * 60 * 1000;

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const shortFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const longFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === "function") node.addEventListener(key, value);
    else if (value === true) node.setAttribute(key, "");
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

export function icon(name, size = "") {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", `ok-ico ${size}`);
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

export const avatar = (name) => el("span", { class: "ok-av", "aria-hidden": "true" }, name.slice(0, 2).toUpperCase());

export const iconUrl = (id, version) => `/api/channels/${id}/icon?v=${encodeURIComponent(version)}`;

export function showIcon(face, id, name, version) {
  const wanted = version ?? "";
  if ((face.dataset.icon ?? "") === wanted) return face;
  const initials = () => {
    face.classList.remove("square");
    face.replaceChildren(name.slice(0, 2).toUpperCase());
  };
  face.dataset.icon = wanted;
  if (!version) initials();
  else {
    face.classList.add("square");
    face.replaceChildren(el("img", { src: iconUrl(id, version), alt: "", error: initials }));
  }
  return face;
}

export const smallButton = (label, kind, click, { about, disabled } = {}) => el("button", { type: "button", class: `ok-btn sm ${kind}`, "aria-label": about && `${label}: ${about}`, disabled, click }, label);

export const errorLine = (tag = "p") => el(tag, { class: "error", role: "alert", hidden: true });

export function showError(line, text) {
  line.textContent = text;
  line.hidden = !text;
}

export const listNote = (...parts) => el("p", { class: "list-note" }, ...parts);
export const retryNote = (text, click) => listNote(`${text} `, smallButton("Try again", "tonal", click));
export const retryError = (text, click) => el("div", { class: "error boxed", role: "alert" }, icon("info", "s18"), text, smallButton("Try again", "outlined", click));
export const emptyNote = (name, text) => el("div", { class: "ok-empty" }, el("span", {}, icon(name, "s20")), el("p", {}, text));
export const loader = (label) => el("div", { class: "loading" }, el("span", { class: "ok-loader lg", role: "img", "aria-label": label }));

export async function fillList(list, title, read) {
  try {
    list.replaceChildren(...(await read()));
  } catch (err) {
    console.error(`could not load ${title}:`, err);
    list.replaceChildren(retryError(`${title} couldn't be loaded.`, () => fillList(list, title, read)));
  }
}

export const countText =(count) => (count > 99 ? "99+" : String(count));

export function arrange(parent, nodes) {
  if (nodes.length === parent.childNodes.length && nodes.every((n, i) => n === parent.childNodes[i])) return;
  const focused = parent.contains(document.activeElement) ? document.activeElement : null;
  parent.replaceChildren(...nodes);
  if (focused?.isConnected) focused.focus({ preventScroll: true });
}

function daysAgo(time) {
  const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
  return Math.round((midnight(Date.now()) - midnight(time)) / DAY);
}

export const clock = (time) => timeFormat.format(time);

export function when(time) {
  const days = daysAgo(time);
  if (days <= 0) return clock(time);
  return (days < 7 ? weekdayFormat : shortFormat).format(time);
}

export function dayName(time) {
  const days = daysAgo(time);
  if (days <= 0) return "Today";
  return days === 1 ? "Yesterday" : longFormat.format(time);
}
