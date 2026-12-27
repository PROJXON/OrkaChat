import { api } from "../live.js";
import { channelProblem, countMembers } from "./channels.js";
import { framedForm } from "./dialogs.js";
import { el, emptyNote, errorLine, fillList, icon, showError, smallButton } from "./dom.js";
import { check, confirm, nameInput } from "./group-dialogs.js";
import { iconPicker } from "./icon-picker.js";

const KINDS = [
  ["department", "Org groups", "Org group"],
  ["role", "Roles", "Role"],
  ["app", "Apps", "App"],
];

const valuesOf = (rules, kind) => rules.filter((r) => r.kind === kind).map((r) => r.value);

export function audience(rules) {
  const parts = KINDS.map(([kind, label]) => [label, valuesOf(rules, kind)]).filter(([, values]) => values.length);
  return parts.length ? parts.map(([label, values]) => `${label}: ${values.join(", ")}`).join(" · ") : "Open to everyone";
}

export function rulePicker({ options, has_groups }, rules) {
  const rows = KINDS.flatMap(([kind, , single]) => {
    const chosen = valuesOf(rules ?? [], kind);
    const values = [...new Set([...valuesOf(options, kind), ...chosen])].sort((a, b) => a.localeCompare(b));
    return values.map((value) => {
      const { input, node } = check(value, chosen.includes(value));
      node.append(el("small", {}, single));
      return { input, node, rule: { kind, value } };
    });
  });

  const choice = (label, note, checked) => {
    const input = el("input", { type: "radio", name: "audience", required: true, checked, change: refresh });
    return { input, node: el("label", { class: "ok-check choice" }, input, el("span", {}, el("b", {}, label), el("small", {}, note))) };
  };
  const everyone = choice("Everyone", "Anyone who uses OrkaChat", rules?.length === 0);
  const some = choice("Specific people", "Only the groups, roles or apps you choose", rules?.length > 0);

  const search = el("input", { class: "ok-input", type: "search", placeholder: "Search org groups, roles and apps", "aria-label": "Search org groups, roles and apps", autocomplete: "off", input: filter, keydown: onKey });
  const picked = el("div", { class: "picked", role: "group", "aria-label": "Chosen" });
  const none = el("p", { class: "list-note", role: "status", hidden: true }, "Nothing matches");
  const list = el("div", { class: "pick-list", role: "group", "aria-label": "Org groups, roles and apps", change: refresh }, ...rows.map((r) => r.node), none);
  const warning = !has_groups && el("p", { class: "error" }, "Org groups couldn't be loaded from OrkaAuth, so some may be missing here.");
  const chooser = el("div", { class: "chooser" }, el("p", {}, "Within one type, any match is enough. If you mix types, people must match every type."), warning, search, picked, list);

  const chosenRows = () => rows.filter((r) => r.input.checked);

  function filter() {
    const wanted = search.value.trim().toLowerCase();
    for (const { node, rule } of rows) node.hidden = !rule.value.toLowerCase().includes(wanted);
    none.hidden = rows.some((r) => !r.node.hidden);
  }

  function onKey(e) {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    const match = search.value.trim() && rows.find((r) => !r.node.hidden && !r.input.checked);
    if (!match) return;
    match.input.checked = true;
    search.value = "";
    filter();
    refresh();
  }

  function drop({ input }) {
    input.checked = false;
    refresh();
    search.focus();
  }

  function refresh() {
    chooser.hidden = !some.input.checked;
    const chosen = chosenRows();
    picked.hidden = !chosen.length;
    picked.replaceChildren(...chosen.map((r) => el("button", { type: "button", class: "ok-btn sm tonal", "aria-label": `Remove ${r.rule.value}`, click: () => drop(r) }, el("span", {}, r.rule.value), icon("close"))));
  }

  filter();
  refresh();
  return {
    nodes: [el("div", { class: "choices", role: "radiogroup", "aria-label": "Who gets access" }, everyone.node, some.node), chooser],
    chosen: () => (some.input.checked ? chosenRows().map((r) => r.rule) : []),
    problem: () => (some.input.checked && !chosenRows().length ? "Choose at least one group, role or app, or pick Everyone." : ""),
  };
}

export async function editChannel(parent, id, onSaved = () => {}) {
  const [{ channels }, options] = await Promise.all([api("/channels"), api("/channels/options")]);
  const channel = channels.find((c) => c.id === id);
  if (!channel) throw new Error("the channel is gone");
  channelForm({ parent, options, channel, onSaved });
}

function channelForm({ parent, options, channel, onSaved }) {
  let id = channel?.id;
  const name = nameInput(channel?.name);
  const description = el("input", { class: "ok-input", maxlength: "160", autocomplete: "off", placeholder: "What this channel is for", value: channel?.description });
  const picture = iconPicker(channel);
  const history = check("New members can read earlier messages");
  const picker = rulePicker(options, channel?.rules);
  framedForm({
    parent,
    wide: true,
    title: channel ? "Edit channel" : "New channel",
    body: [
      el("div", { class: "fields" }, el("label", {}, "Channel name", name), el("label", {}, "Description", description)),
      el("div", {}, el("b", {}, "Icon"), picture.node),
      ...(channel
        ? []
        : [
            history.node,
            el("p", {}, "This gives new members the same keys as everyone else, which is somewhat less secure. It can't be changed later. If it's off, they only see messages sent after they join."),
          ]),
      el("div", {}, el("b", {}, "Who can join"), channel && el("p", {}, "Members who no longer match are removed.")),
      ...picker.nodes,
    ],
    action: channel ? "Save" : "Create channel",
    busy: channel ? "Saving…" : "Creating…",
    async onSubmit() {
      if (!name.value.trim()) return "Give the channel a name.";
      const missing = picker.problem();
      if (missing) return missing;
      const settings = { name: name.value, description: description.value, rules: picker.chosen() };
      try {
        if (id) await api(`/channels/${id}/edit`, { method: "POST", body: settings });
        else ({ id } = await api("/channels", { method: "POST", body: { ...settings, full_history: history.input.checked } }));
        history.input.disabled = true;
        await picture.save(id);
        onSaved();
        return "";
      } catch (err) {
        console.error("could not save the channel:", err);
        if (id) onSaved();
        return channelProblem(err);
      }
    },
  });
  name.focus();
}

export function channelAdmin() {
  const problem = errorLine();
  const list = el("div", { class: "devices" });
  const node = el(
    "div",
    { class: "ok-card" },
    el("div", { class: "card-head set-row" }, el("h2", {}, "Channels"), el("button", { type: "button", class: "ok-btn sm filled", click: () => edit(null) }, icon("add"), "New channel")),
    problem,
    list,
  );

  async function save(path, body) {
    await api(path, { method: "POST", body });
    await load();
  }

  async function edit(channel) {
    showError(problem, "");
    try {
      const options = await api("/channels/options");
      channelForm({ options, channel, onSaved: load });
    } catch (err) {
      console.error("could not load who can join:", err);
      showError(problem, channelProblem(err));
    }
  }

  function askArchive({ id, name, archived }) {
    const text = archived ? "Members can send messages again, and people can join." : "Nobody can send messages or join any more. Members can still read it, and you can restore it later.";
    confirm(document.body, `${archived ? "Restore" : "Archive"} ${name}?`, text, archived ? "Restore" : "Archive", () => save(`/channels/${id}/archive`, { archived: !archived }), channelProblem);
  }

  function row(channel) {
    const { name, description, members, full_history, archived, rules } = channel;
    const act = (label, kind, click) => smallButton(label, kind, click, { about: name });
    const notes = [archived && "Archived", countMembers(members), full_history ? "New members see earlier messages" : "New members see later messages only"];
    return el(
      "div",
      { class: "set-row" },
      el("div", {}, el("b", {}, name), description && el("div", {}, el("small", {}, description)), el("small", {}, notes.filter(Boolean).join(" · ")), el("div", {}, el("small", {}, audience(rules)))),
      el("div", { class: "row-actions" }, act("Edit", "outlined", () => edit(channel)), archived ? act("Restore", "outlined", () => askArchive(channel)) : act("Archive", "danger", () => askArchive(channel))),
    );
  }

  const load = () =>
    fillList(list, "Channels", async () => {
      const { channels } = await api("/channels");
      return channels.length ? channels.map(row) : [emptyNote("channel", "No channels yet")];
    });

  return { node, load };
}
