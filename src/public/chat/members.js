import { api } from "../live.js";
import { audience, editChannel } from "./admin.js";
import { channelProblem } from "./channels.js";
import { framedDialog } from "./dialogs.js";
import { avatar, el, errorLine, icon, listNote, retryNote, showError, smallButton } from "./dom.js";
import { confirm, groupProblem } from "./group-dialogs.js";
import { memberPicker } from "./member-picker.js";
import { openMenu } from "./message-menu.js";
import { canModerate, moderatorActions, untilText } from "./moderation.js";
import { matches, shortList } from "./people.js";

const SEARCH_FROM = 10;

export function manageMembers(parent, store, chat) {
  const { id } = chat;
  const isChannel = !!chat.channel;
  const explain = isChannel ? channelProblem : groupProblem;
  let people = null;
  let found = null;
  let rules = null;
  let count = chat.channel?.members;
  let drawn = null;

  const problem = errorLine();
  const picker = memberPicker({ open, emptyText, onChange });
  const note = el("p", { hidden: true }, (chat.group ?? chat.channel).full_history ? "They'll be able to read everything sent here so far." : "They'll only see messages sent after you add them.");

  const search = el("input", { class: "ok-input", type: "search", placeholder: "Find a member", "aria-label": "Find a member", autocomplete: "off", hidden: true, input: () => render() });
  const list = el("div", { class: "share-list" }, listNote("Loading…"));
  const banned = el("div", { class: "share-list" });
  const bannedPart = el("section", { hidden: true }, el("h3", {}, "Banned"), banned);
  const general = el("div", { class: "share-row" });
  const current = el("div", { class: "share-parts" }, el("section", {}, el("h3", {}, "People with access"), search, list), bannedPart, el("section", {}, el("h3", {}, "General access"), general));

  const cancel = el("button", { type: "button", class: "ok-btn text", hidden: true, click: clear }, "Cancel");
  const done = el("button", { type: "button", class: "ok-btn filled", click: finish }, "Done");
  const name = (chat.group ?? chat.channel).name;
  const dialog = framedDialog(parent, `Members of “${name}”`, el("div", { class: "body" }, picker.node, note, current), el("footer", {}, problem, cancel, done));

  const canAdd = () => (isChannel ? canModerate(store, chat) && !chat.channel.archived : chat.group.owner_id === store.userId || chat.group.members_add);

  function open() {
    const allowed = isChannel ? new Set(found?.can_add) : null;
    const members = new Set(chat.group?.members.map((m) => m.id));
    return (people ?? []).filter((p) => (allowed ? allowed.has(p.id) : !members.has(p.id)));
  }

  function emptyText() {
    if (!people || (isChannel && !found)) return "Loading…";
    return isChannel ? "No one found. Only people who can join this channel are listed." : "No one found";
  }

  function onChange(isAdding) {
    note.hidden = !isAdding;
    current.hidden = isAdding;
    cancel.hidden = !isAdding;
    done.textContent = isAdding ? "Add" : "Done";
  }

  function clear() {
    showError(problem, "");
    picker.clear();
  }

  async function finish() {
    if (!picker.chosen.size) return dialog.close();
    const ids = [...picker.chosen.keys()];
    done.disabled = true;
    done.textContent = "Adding…";
    showError(problem, "");
    try {
      if (isChannel) await change("add", { user_ids: ids });
      else await store.addMembers(id, ids);
      picker.chosen.clear();
    } catch (err) {
      console.error("could not add people:", err);
      showError(problem, explain(err));
    }
    done.disabled = false;
    picker.render();
    render();
  }

  async function change(action, body) {
    await store.moderate(id, action, body);
    await load();
  }

  const askChannel = (title, text, action, step, body) => confirm(dialog, title, text, action, () => change(step, body), explain);

  function ownerActions(member) {
    const handOver = () => confirm(dialog, `Make ${member.name} the owner?`, "They'll manage the group instead of you. Only they can give it back.", "Make owner", () => store.handOver(id, member.id));
    const remove = () => confirm(dialog, `Remove ${member.name}?`, "They can't read anything sent from now on. Messages they already opened may stay on their devices.", "Remove", () => store.removeMember(id, member.id));
    return [
      { name: "admin", label: "Make owner", run: handOver },
      { name: "close", label: "Remove", run: remove },
    ];
  }

  function canChange({ id: memberId, moderator, admin }) {
    if (memberId === store.userId) return false;
    if (!isChannel) return chat.group.owner_id === store.userId;
    return canAdd() && (store.isAdmin || !(moderator || admin));
  }

  function roleOf({ id: memberId, moderator, admin }) {
    if (!isChannel) return memberId === chat.group.owner_id ? "Owner" : "Member";
    return admin ? "Admin" : moderator ? "Moderator" : "Member";
  }

  function row(member) {
    const role = roleOf(member);
    const notes = [member.email, member.admin && member.moderator && "Moderator", member.muted_until && `Muted ${untilText(member.muted_until)}`, member.reachable === false && "Can't read messages until they open OrkaChat"].filter(Boolean);
    const label = `${member.name}: ${role}. Change access`;
    const actions = () => (isChannel ? moderatorActions(store, askChannel, member) : ownerActions(member));
    const button = canChange(member) && el("button", { type: "button", class: "share-role", "aria-haspopup": "true", "aria-label": label, click: () => openMenu(dialog, button, { actions: actions(), label }) }, role, icon("down", "s14"));
    return el(
      "div",
      { class: "share-row" },
      avatar(member.name),
      el("div", {}, el("b", {}, member.id === store.userId ? `${member.name} (you)` : member.name), notes.length > 0 && el("small", {}, notes.join(" · "))),
      button || el("span", { class: "share-role" }, role),
    );
  }

  function banRow({ id: user_id, name: person }) {
    const lift = () => askChannel(`Unban ${person}?`, "They can join again if the channel is open to them.", "Unban", "unban", { user_id });
    return el("div", { class: "share-row" }, avatar(person), el("div", {}, el("b", {}, person)), smallButton("Unban", "outlined", lift, { about: person }));
  }

  async function changeRules() {
    showError(problem, "");
    try {
      await editChannel(dialog, id, load);
    } catch (err) {
      console.error("could not open the channel's settings:", err);
      showError(problem, explain(err));
    }
  }

  function renderGeneral() {
    const isOpen = isChannel && rules?.length === 0;
    const text = !isChannel ? "Only people added here can open this group" : !rules ? "Admins choose who can find and join this channel" : isOpen ? "Anyone who uses OrkaChat can find and join" : audience(rules);
    general.replaceChildren(
      el("span", { class: "ok-av", "aria-hidden": "true" }, icon(isOpen ? "people" : "lock")),
      el("div", {}, el("b", {}, isOpen ? "Everyone" : "Restricted"), el("small", {}, text)),
      isChannel && store.isAdmin ? el("button", { type: "button", class: "ok-btn sm outlined", "aria-label": "Change who can join", click: changeRules }, "Change") : "",
    );
  }

  function render() {
    if (!dialog.isConnected) return unsubscribe();
    if (!store.chats.has(id)) return dialog.close();
    picker.node.hidden = !canAdd();
    if (isChannel && chat.channel.members !== count) {
      count = chat.channel.members;
      load();
    }
    const members = isChannel ? found?.members : chat.group.members;
    if (!members) return;
    const emails = new Map(people?.map((p) => [p.id, p.email]));
    const wanted = search.value.trim().toLowerCase();
    const all = members.map((m) => ({ ...m, email: emails.get(m.id) }));
    const next = JSON.stringify([all, wanted, canAdd(), store.isAdmin, chat.group?.owner_id, found?.banned, rules]);
    if (next === drawn) return;
    drawn = next;
    search.hidden = all.length < SEARCH_FROM;
    const shown = all.filter((m) => matches(m, wanted));
    list.replaceChildren(...shortList(shown, row));
    bannedPart.hidden = !canAdd() || !found?.banned.length;
    banned.replaceChildren(...(found?.banned ?? []).map(banRow));
    renderGeneral();
  }

  async function load() {
    try {
      const [members, listed] = await Promise.all([api(`/channels/${id}/members`), store.isAdmin ? api("/channels") : null]);
      found = members;
      rules = listed?.channels.find((c) => c.id === id)?.rules ?? null;
      render();
      picker.suggest();
    } catch (err) {
      console.error("could not load a channel's members:", err);
      found = null;
      drawn = null;
      list.replaceChildren(retryNote("Members couldn't be loaded.", load));
    }
  }

  async function loadPeople() {
    try {
      ({ people } = await api("/people"));
      render();
      picker.suggest();
    } catch (err) {
      console.error("could not load people:", err);
      showError(problem, "People couldn't be loaded. Close this and try again.");
    }
  }

  const unsubscribe = store.subscribe((changed) => changed === null && render());
  renderGeneral();
  render();
  if (isChannel) load();
  loadPeople();
}
