import { api, explainer } from "../live.js";
import { framedDialog } from "./dialogs.js";
import { clock, dayName, el, emptyNote, errorLine, fillList, showError, smallButton } from "./dom.js";
import { confirm } from "./group-dialogs.js";
import { untilText } from "./moderation.js";

const PROBLEMS = {
  invalid: "You can't do this to yourself or to the person who sent the report.",
  not_found: "This is already done, or the chat was deleted.",
  not_yours: "Only an owner can suspend an owner or admin, or lift it.",
  too_fast: "That was too quick. Wait a moment and try again.",
};

const problemOf = explainer(PROBLEMS);
const at = (time) => `${dayName(time)}, ${clock(time)}`;
const placeOf = ({ kind, name }) => (kind === "direct" ? "Direct chat" : `${kind === "channel" ? "Channel" : "Group"}: ${name}`);
const act = (label, about, kind, click) => smallButton(label, kind, click, { about });

function card(title, read) {
  const list = el("div", { class: "devices" });
  const node = el("div", { class: "ok-card" }, el("div", { class: "card-head" }, el("h2", {}, title)), list);
  return { node, load: () => fillList(list, title, read) };
}

async function openReport(id, userId, onChange) {
  let report = await api(`/reports/${id}`);
  const body = el("div", { class: "body" });
  const close = el("button", { type: "button", class: "ok-btn filled", click: askClose }, "Close report");
  const dialog = framedDialog(document.body, "Report", body, el("footer", {}, close));
  dialog.classList.add("wide");

  async function run(action, input) {
    await api(`/reports/${id}/${action}`, { method: "POST", body: input });
    onChange();
    if (action === "close") return dialog.close();
    report = await api(`/reports/${id}`);
    render();
  }

  const ask = (title, text, label, action, input) => confirm(dialog, title, text, label, () => run(action, input), problemOf);

  function askClose() {
    ask("Close this report?", "Its copy of the messages is erased. What admins did stays in the log.", "Close report", "close", {});
  }

  function messageRow({ id: message_id, sender, sent_at, text, files, checked, removed }) {
    return el(
      "div",
      { class: "set-row" },
      el(
        "div",
        {},
        el("b", {}, sender),
        el("small", {}, [at(sent_at), !checked && "text not checked by the server", removed && "removed"].filter(Boolean).join(" · ")),
        text && el("p", { class: "report-text" }, text),
        files.length > 0 && el("small", {}, `Files: ${files.join(", ")}`),
      ),
      !removed && act("Remove message", sender, "danger", () => ask("Remove this message?", "It disappears for everyone in the chat and can't be brought back.", "Remove", "delete", { message_id })),
    );
  }

  function personRow({ id: user_id, name, suspended, in_channel }) {
    const buttons =
      user_id === userId
        ? []
        : [
            act("Warn", name, "outlined", () => ask(`Warn ${name}?`, "They get an automatic warning in OrkaChat. It doesn't say who reported them or for what.", "Send warning", "warn", { user_id })),
            in_channel && act("Remove from channel", name, "outlined", () => ask(`Remove ${name}?`, `They leave ${report.name}. They can join again while the channel is open to them.`, "Remove", "remove", { user_id, ban: false })),
            in_channel && act("Remove and ban", name, "danger", () => ask(`Ban ${name}?`, `They leave ${report.name} and can't join again until the ban is lifted.`, "Ban", "remove", { user_id, ban: true })),
            !suspended && act("Suspend", name, "danger", () => ask(`Suspend ${name}?`, "They can't use OrkaChat until an admin lifts it. Their other Orka apps keep working.", "Suspend", "suspend", { user_id })),
          ].filter(Boolean);
    return el("div", { class: "set-row" }, el("div", {}, el("b", {}, name), suspended && el("small", {}, "Suspended")), el("div", { class: "row-actions" }, ...buttons));
  }

  function render() {
    const { reporter, people, messages } = report;
    body.replaceChildren(
      el("p", {}, `${reporter} reported this. ${placeOf(report)}. ${at(report.at)}.`),
      ...(report.note ? [el("b", {}, "Their note"), el("p", { class: "report-text" }, report.note)] : []),
      el("b", {}, "Messages"),
      el("p", {}, "This is the copy the reporter's device sent. The server can't check the text of encrypted messages."),
      ...messages.map(messageRow),
      ...(people.length ? [el("b", {}, "People"), ...people.map(personRow)] : []),
    );
  }

  render();
}

export function reportsAdmin(userId, onChange) {
  const problem = errorLine();

  async function open(id) {
    showError(problem, "");
    try {
      await openReport(id, userId, () => {
        reports.load();
        onChange();
      });
    } catch (err) {
      console.error("could not open a report:", err);
      showError(problem, "The report couldn't be opened. Another admin may have closed it.");
      reports.load();
    }
  }

  const row = (r) =>
    el(
      "div",
      { class: "set-row" },
      el("div", {}, el("b", {}, placeOf(r)), el("small", {}, `From ${r.reporter} · ${r.messages === 1 ? "1 message" : `${r.messages} messages`} · ${at(r.at)}`)),
      act("Review", `${placeOf(r)}, from ${r.reporter}`, "tonal", () => open(r.id)),
    );

  const reports = card("Reports", async () => {
    const { reports: found } = await api("/reports");
    return found.length ? found.map(row) : [emptyNote("flag", "No open reports")];
  });
  reports.node.append(problem);
  return reports;
}

export function limitsAdmin(userId, onChange) {
  function describe({ kind, channel, until }) {
    if (kind === "suspended") return "Suspended from OrkaChat";
    return kind === "banned" ? `Banned from ${channel}` : `Muted in ${channel} ${untilText(until)}`;
  }

  async function lift({ user_id, conversation_id, kind }) {
    await api("/limits/lift", { method: "POST", body: { user_id, conversation_id, kind } });
    await limits.load();
    onChange();
  }

  const row = (l) =>
    el(
      "div",
      { class: "set-row" },
      el("div", {}, el("b", {}, l.person), el("small", {}, describe(l))),
      l.user_id !== userId && act("Lift", `${l.person}, ${describe(l)}`, "outlined", () => confirm(document.body, "Lift this limit?", `${l.person}: ${describe(l)}.`, "Lift", () => lift(l), problemOf)),
    );

  const limits = card("Limits", async () => {
    const { limits: found } = await api("/limits");
    return found.length ? found.map(row) : [emptyNote("ban", "Nobody is suspended, banned or muted")];
  });
  return limits;
}

const ACTIONS = {
  "report.message_removed": (d, who, chat) => `removed a reported message from ${who(d.sender_id)}${chat ? ` in ${chat}` : ""}`,
  "report.closed": (d, who) => `closed a report from ${who(d.reporter_id)}${d.name ? ` about ${d.name}` : ""}`,
  "person.warned": (d, who) => `warned ${who(d.user_id)}`,
  "person.suspended": (d, who) => `suspended ${who(d.user_id)}`,
  "person.unsuspended": (d, who) => `lifted the suspension of ${who(d.user_id)}`,
  "drive_folder.added": (d) => `added the Drive folder ${d.name ?? d.id}`,
  "drive_folder.rules_changed": (d) => `changed who can see the Drive folder ${d.name ?? d.id}`,
  "drive_folder.removed": (d) => `removed the Drive folder ${d.name ?? d.id}`,
  "channel.created": (d) => `created ${d.name}`,
  "channel.renamed": (d) => `renamed ${d.from} to ${d.to}`,
  "channel.description_changed": (d) => `changed the description of ${d.name}`,
  "channel.icon_changed": (d) => `changed the icon of ${d.name}`,
  "channel.icon_removed": (d) => `removed the icon of ${d.name}`,
  "channel.rules_changed": (d) => `changed who can join ${d.name}`,
  "channel.archived": (d) => `archived ${d.name}`,
  "channel.restored": (d) => `restored ${d.name}`,
  "channel.deleted": (d) => `deleted ${d.name}`,
  "channel.encryption_on": (d) => `turned encryption on in ${d.name}`,
  "channel.encryption_off": (d) => `turned encryption off in ${d.name}`,
  "channel.people_added": (d, who) => `added ${d.user_ids.map(who).join(", ")} to ${d.name}`,
  "channel.person_removed": (d, who) => `removed ${who(d.user_id)} from ${d.name}`,
  "channel.person_banned": (d, who) => `banned ${who(d.user_id)} from ${d.name}`,
  "channel.person_unbanned": (d, who) => `lifted the ban of ${who(d.user_id)} from ${d.name}`,
  "channel.person_muted": (d, who) => `muted ${who(d.user_id)} in ${d.name} ${untilText(d.until)}`,
  "channel.person_unmuted": (d, who) => `unmuted ${who(d.user_id)} in ${d.name}`,
  "channel.moderator_added": (d, who) => `made ${who(d.user_id)} a moderator of ${d.name}`,
  "channel.moderator_removed": (d, who) => `removed ${who(d.user_id)} as moderator of ${d.name}`,
  "channel.posting_changed": (d) => `let ${d.posting === "moderators" ? "only moderators" : "everyone"} post in ${d.name}`,
  "channel.message_deleted": (d, who, chat) => `deleted a message from ${who(d.sender_id)}${chat ? ` in ${chat}` : ""}`,
};

export function logAdmin() {
  async function page(before) {
    const { log, people, more } = await api(`/log${before ? `?before=${before}` : ""}`);
    const who = (id) => people[id] ?? "someone";
    const rows = log.map(({ actor, action, chat, details, at: time }) =>
      el("div", { class: "set-row" }, el("div", {}, el("b", {}, `${actor} ${ACTIONS[action]?.(details, who, chat) ?? action}`), el("small", {}, at(time)))),
    );
    if (!more) return rows;
    const older = el("button", { type: "button", class: "ok-btn sm outlined", click: showOlder }, "Show older");
    async function showOlder() {
      older.disabled = true;
      try {
        older.replaceWith(...(await page(log.at(-1).id)));
      } catch (err) {
        console.error("could not load older admin actions:", err);
        older.textContent = "Try again";
        older.disabled = false;
      }
    }
    return [...rows, el("div", {}, older)];
  }

  return card("Actions taken", async () => {
    const rows = await page();
    return rows.length ? rows : [emptyNote("admin", "No actions yet")];
  });
}
