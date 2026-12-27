import { ariaMark } from "./aria-mark";
import { canAdmin, type Role } from "./auth/session";
import { icon, type IconName, SPRITE } from "./icons";
import type { Person } from "./people";

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const head = ({ attrs = "", view = "list", title = "OrkaChat" } = {}): string =>
  `<!doctype html><html lang="en" data-theme="light" data-view="${view}"${attrs}><head>` +
  '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  `<title>${title}</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/select-pill.css"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/mobile-nav.css"><link rel="stylesheet" href="/feedback.css">` +
  '<script src="/ui.js"></script><script src="/tips.js" defer></script></head>';

const themeButton = (theme: string, label: string, name: IconName): string =>
  `<button type="button" role="radio" aria-checked="false" data-theme-set="${theme}" aria-label="${label}" data-tip="${label}">${icon(name)}</button>`;

const THEMES = `<div class="tswitch" role="radiogroup" aria-label="Theme">${themeButton("light", "Light", "sun")}${themeButton("hybrid", "Hybrid", "sun-moon")}${themeButton("dark", "Dark", "moon")}</div>`;

export interface Viewer {
  person: Person;
  role: Role;
  docs: boolean;
  portal: string;
  aria?: string;
  linked?: readonly string[];
}

export type HelpPage = "faq" | "docs";

const ACCOUNT: readonly (readonly [string, string, IconName])[] = [
  ["/", "OrkaAuth home", "home"],
  ["/account/password", "Change password", "lock"],
  ["/account/mfa", "Two-factor", "admin"],
  ["/account/devices", "Devices", "phone"],
  ["/account/agreements", "My agreements", "policy"],
];

const VERSION = "V1.0";

const SEP = '<span class="pb-sep" aria-hidden="true"></span>';

const tools = ({ aria }: Viewer): string =>
  `${THEMES}${SEP}<a class="iconbtn" href="/#/" aria-label="Team chat" data-tip="Team chat">${icon("comment", "s18")}</a>` +
  `<button type="button" class="iconbtn" id="aria-open" ${aria ? `data-aria-url="${esc(aria)}" aria-label="Aria"` : 'data-soon="Aria is coming soon." aria-label="Aria (coming soon)"'} data-tip="Aria">${ariaMark(20)}</button>${SEP}`;

const CRUMBS =
  `<nav class="crumb-trail" aria-label="Location"><a class="crumb" id="crumb-up" href="/#/" hidden>${icon("comment", "s14")}<span>Chats</span></a>${icon("chev-right", "s12")}` +
  `<span class="crumb cur" aria-current="page"><svg class="ok-ico s14" aria-hidden="true"><use id="crumb-icon" href="#i-comment"/></svg><span id="crumb">Chats</span></span></nav>`;

const FOOT =
  `<div class="side-foot"><button type="button" class="info" data-open="about" aria-label="About OrkaChat" data-tip="About OrkaChat">${icon("info")}</button>` +
  `<button type="button" class="fb" data-feedback="${VERSION}">${icon("bug")}<span>Feedback</span></button>` +
  `<button type="button" class="ver" data-open="about" aria-label="About OrkaChat, version ${VERSION}">${VERSION}</button></div>` +
  `<button type="button" class="about-bar" data-open="about" aria-label="About OrkaChat, version ${VERSION}">${icon("info")}</button>`;

const outside = (portal: string, path: string, label: string, name?: IconName): string =>
  `<a href="${esc(portal + path)}" target="_blank" rel="noopener noreferrer">${name ? icon(name) : ""}${label}</a>`;

function about(portal: string): string {
  const legal = [
    outside(portal, "/terms", "Terms"),
    outside(portal, "/privacy", "Privacy"),
    outside(portal, "/cookies", "Cookies"),
    '<button type="button" data-soon="Cookie settings are coming soon.">Cookie settings</button>',
  ].join('<span aria-hidden="true">·</span>');
  return (
    `<dialog class="ok-popout framed about" id="about" aria-labelledby="about-title"><header>${icon("comment", "s32")}<h2 id="about-title">About OrkaChat</h2></header>` +
    '<div class="body"><p>OrkaChat is team chat for the Orka apps: direct messages, groups and channels. Admins and owners also manage channels, Drive folders and reports.</p>' +
    `<p class="ok-muted">OrkaChat version ${VERSION.slice(1)}</p><nav class="legal" aria-label="Legal">${legal}</nav></div>` +
    '<footer><form method="dialog"><button class="ok-btn outlined">Close</button></form></footer></dialog>'
  );
}

const ROLES: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };

const profileButton = ({ person: { name } }: Viewer): string =>
  `<button type="button" class="profile-oval" popovertarget="profile" aria-label="Profile: ${esc(name)}"><span class="ok-av" aria-hidden="true">${esc(name.slice(0, 2).toUpperCase())}</span><span class="nm">${esc(name)}</span>${icon("down", "s14")}</button>`;

const profileMenu = ({ person, role, portal }: Viewer): string =>
  `<div class="ok-menu" id="profile" popover><div class="ok-menu-who"><b>${esc(person.name)}</b><span>${esc(person.email)}</span><span>${ROLES[role]}</span></div><div class="menu-theme on-phone">${THEMES}</div><hr>` +
  `${!canAdmin(role) ? "" : `<a href="/#/admin">${icon("admin")}Admin</a>`}<a href="/#/settings">${icon("settings")}Settings</a><hr>` +
  `<div class="ok-menu-kick">OrkaAuth account</div>${ACCOUNT.map(([path, label, name]) => outside(portal, path, label, name)).join("")}<hr>` +
  `<button type="button" role="switch" aria-checked="false" data-pref="system">${icon("sun-moon")}Match system theme</button><button type="button" role="switch" aria-checked="false" data-pref="a11y">${icon("view")}Accessibility mode</button><hr>` +
  `${outside(portal, "/privacy", "Terms &amp; privacy", "policy")}<form method="post" action="/auth/logout"><button>${icon("sign-out")}Sign out</button></form></div>`;

const ADMIN_LINK = `<a class="nav-item" id="admin-link" href="/#/admin" aria-label="Admin">${icon("admin")}<span class="lbl">Admin</span></a>`;

const ADMIN = '<section class="page-in" id="admin" aria-labelledby="admin-title" hidden><h1 id="admin-title">Admin</h1></section>';

const CHANNELS = '<section class="page-in" id="channels" aria-labelledby="channels-title" hidden><h1 id="channels-title">Channels</h1></section>';

const CHATS_LINK = `<div class="sidenav-top" id="chats-link" hidden><a class="nav-item" href="/#/" aria-label="Chats">${icon("comment")}<span class="lbl">Chats</span></a></div>`;

const HELP: Record<HelpPage, readonly [label: string, name: IconName]> = { faq: ["FAQs", "help"], docs: ["Developer docs", "doc"] };

function helpLink(page: HelpPage, here?: HelpPage): string {
  const [label, name] = HELP[page];
  return `<a class="nav-item" href="/${page}" aria-label="${label}"${page === here ? ' aria-current="page"' : ""}>${icon(name)}<span class="lbl">${label}</span></a>`;
}

const helpCrumb = (page: HelpPage): string =>
  `<nav class="crumb-trail" aria-label="Location"><span class="crumb cur" aria-current="page">${icon(HELP[page][1], "s14")}<span>${HELP[page][0]}</span></span></nav>`;

const phoneTab = (view: string, label: string, name: IconName): string =>
  `<a href="/#/${view === "list" ? "" : view}" data-tab="${view}"><span class="tab-ico">${icon(name, "s20")}${view === "list" ? '<span class="tab-n" id="tab-unread" hidden></span>' : ""}</span><span class="tab-lbl">${label}</span></a>`;

const phoneTabs = (here?: HelpPage): string =>
  `<button type="button" class="side-scrim" data-show="" aria-label="Close the menu"></button><nav class="tabbar" aria-label="Main pages">${phoneTab("list", "Chats", "comment")}${phoneTab("channels", "Channels", "channel")}${phoneTab("settings", "Settings", "settings")}` +
  `<button type="button" data-show="open" data-tab="more" aria-expanded="false"${here ? ' aria-current="page"' : ""}><span class="tab-ico">${icon("more", "s20")}</span><span class="tab-lbl">More</span></button></nav>`;

const PHONE_TOOLS = `<div class="nav-tools on-phone"><button type="button" data-press="aria-open">${ariaMark(20)}Aria</button></div>`;

function shell(viewer: Viewer, main: string, here?: HelpPage): string {
  return (
    `${head(here && { view: "help", title: `${HELP[here][0]} · OrkaChat` })}<body>${SPRITE}<a class="skip" href="#main">Skip to content</a><div class="app">` +
    `<nav class="sidenav" id="side" aria-label="OrkaChat"><div class="brand-mark">${icon("comment", "s24")}<span class="brand-name">Orka<span class="nm2">Chat</span></span>` +
    `<button type="button" class="rail-btn" data-side aria-label="Collapse or expand the side panel">${icon("rail-close")}${icon("rail-open")}</button></div>` +
    `<div class="chats" id="chats">${here ? CHATS_LINK : ""}</div><div class="sidenav-foot"><div class="nav-group" role="group" aria-label="System"><div class="ok-kicker" aria-hidden="true">System</div>${!canAdmin(viewer.role) ? "" : ADMIN_LINK}<a class="nav-item in-tabs" id="settings-link" href="/#/settings" aria-label="Settings">${icon("settings")}<span class="lbl">Settings</span></a></div><div class="nav-group" role="group" aria-label="Help"><div class="ok-kicker" aria-hidden="true">Help</div>${helpLink("faq", here)}${viewer.docs ? helpLink("docs", here) : ""}</div>${PHONE_TOOLS}${FOOT}</div></nav>${phoneTabs(here)}` +
    `<header class="topnav"><span class="phone-brand on-phone">${icon("comment")}<span class="brand-name">Orka<span class="nm2">Chat</span></span></span>${here ? helpCrumb(here) : CRUMBS}<div id="status"></div>` +
    `<div class="top-cluster">${tools(viewer)}${profileButton(viewer)}</div></header>${profileMenu(viewer)}${main}</div>${about(viewer.portal)}<script src="/feedback.js"></script><script type="module" src="${here ? "/help.js" : "/chat/page.js"}"></script></body></html>`
  );
}

const settings = ({ person, role, portal }: Viewer): string =>
  `<section class="page-in" id="settings" aria-labelledby="settings-title" hidden><h1 id="settings-title">Settings</h1>` +
  `<div class="ok-card"><div class="card-head"><h2>Appearance</h2></div><div class="set-row"><div><b>Theme</b><small>Saved in this browser</small></div>${THEMES}</div></div>` +
  `<div class="ok-card"><div class="card-head"><h2>Encrypted messages</h2></div><div class="set-row"><div><b>Recovery PIN</b><small>Brings your messages back on a new device</small></div><button type="button" class="ok-btn sm outlined" id="pin-button" hidden></button></div></div>` +
  `<div class="ok-card" id="alerts"><div class="card-head"><h2>Alerts</h2></div></div>` +
  `<div class="ok-card" id="hidden-chats"><div class="card-head"><h2>Hidden</h2></div></div>` +
  `<div class="ok-card" id="devices"><div class="card-head"><h2>Your devices</h2></div></div>` +
  `<div class="ok-card"><div class="card-head"><h2>Account</h2></div><div class="set-row"><div><b>${esc(person.name)}</b><small>${esc(person.email)} · ${ROLES[role]}</small></div>` +
  `<a class="ok-btn sm outlined" href="${esc(portal)}/">Open OrkaAuth</a></div></div></section>`;

const linkedTo = ({ linked = [] }: Viewer): string => ` data-linked="${esc(linked.join(" "))}"`;

export const linkPage = (viewer: Viewer): string =>
  `${head({ title: "Unlock messages · OrkaChat" })}<body>${SPRITE}<main class="gate" id="link" data-user="${esc(viewer.person.id)}"${linkedTo(viewer)}>` +
  `<section class="ok-card">${icon("lock", "s32")}<p id="link-text" role="status">Unlocking your messages…</p></section></main><script type="module" src="/chat/link.js"></script></body></html>`;

export const homePage = (viewer: Viewer): string =>
  shell(
    viewer,
    `<main class="pane page" id="main" tabindex="-1" data-user="${esc(viewer.person.id)}"${linkedTo(viewer)}>` +
      `<section class="empty" id="empty">${icon("comment", "s32")}<h1 id="empty-title">Loading…</h1><button type="button" class="ok-btn filled" id="empty-new">${icon("add")}New conversation</button></section>` +
      `<div class="page" id="conversation" hidden></div><div class="page" id="unlock" hidden></div>${CHANNELS}${settings(viewer)}${!canAdmin(viewer.role) ? "" : ADMIN}</main>`,
  );

export const helpPage = (viewer: Viewer, here: HelpPage, body: string): string =>
  shell(viewer, `<main class="pane page" id="main" tabindex="-1" data-user="${esc(viewer.person.id)}"><div class="page-in"><h1>${HELP[here][0]}</h1>${body}</div></main>`, here);

export const widgetPage = (host: string, theme: string, mini: boolean): string =>
  `${head({ attrs: ` data-host="${esc(host)}" data-host-theme="${theme}"` })}<body>${SPRITE}<main class="dock" id="dock"${mini ? ' data-mini=""' : ""}><header class="dock-bar">` +
  `<button type="button" class="dock-toggle" id="dock-toggle" aria-label="Team chat" aria-expanded="${!mini}" aria-controls="dock-body">${icon("comment")}<b>Team chat</b><span class="badge" id="dock-unread" hidden></span>${icon("down")}</button>` +
  `<button type="button" class="iconbtn" id="dock-settings" aria-label="Settings" data-tip="Settings" hidden>${icon("settings")}</button>` +
  `<a class="iconbtn" href="/" target="_blank" rel="noopener" aria-label="Open OrkaChat in a new tab" data-tip="Open in a new tab">${icon("open")}</a>` +
  `<button type="button" class="iconbtn" id="dock-close" aria-label="Close Team chat" data-tip="Close">${icon("close")}</button></header>` +
  `<div class="dock-body" id="dock-body"></div></main><div id="windows"></div><script type="module" src="/chat/dock.js"></script></body></html>`;

export const gatePage = (message: string): string =>
  `${head()}<body>${SPRITE}<main class="gate"><section class="ok-card">${icon("comment", "s32")}<p>${esc(message)}</p></section></main></body></html>`;

export function html(body: string, status = 200, cookies: readonly string[] = []): Response {
  const headers = new Headers({ "content-type": "text/html; charset=utf-8" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(body, { status, headers });
}
