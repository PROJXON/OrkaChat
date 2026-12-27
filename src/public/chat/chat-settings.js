import { alertChoice } from "./alert-settings.js";
import { channelProblem, countMembers } from "./channels.js";
import { canManageMembers, deleteChat, editChat, isInCharge, leaveChat, membersLabel, openMembers } from "./chat-actions.js";
import { avatar, el, errorLine, icon, showError, showIcon, smallButton } from "./dom.js";
import { encryptionDialog } from "./encryption.js";
import { check, groupProblem } from "./group-dialogs.js";
import { nameOf } from "./list.js";
import { askBlock, reportDialog } from "./safety.js";
import { switchControls } from "./switching.js";

const card = (title, ...children) => el("section", { class: "ok-card" }, el("div", { class: "card-head" }, el("h2", {}, title)), el("div", { class: "devices" }, ...children));
const row = (title, note, control) => el("div", { class: "set-row" }, el("div", {}, title, note), control);

export function openChatSettings(parent, store, id, { onBack, onOpen }) {
  const chat = store.chats.get(id);
  const shared = chat.group ?? chat.channel;
  const kind = chat.channel ? "channel" : chat.group ? "group" : "chat";
  let drawn = null;

  const face = avatar(nameOf(chat));
  const title = el("h1", { tabindex: "-1" });
  const back = el("button", { type: "button", class: "iconbtn", "aria-label": "Back to the chat", "data-tip": "Back to the chat", click: onBack }, icon("left"));
  const problem = errorLine();

  const name = el("b");
  const about = el("small");
  const edit = smallButton("Edit", "outlined", change);
  const history = shared && el("p", {}, shared.full_history ? "Same key: new members can read everything sent before they joined. This is somewhat less secure." : "New members only see messages sent after they join.");

  const count = el("b");
  const members = smallButton("", "tonal", () => openMembers(node, store, chat, onOpen));
  const adding = toggle("Everyone can add people", () => chat.group.members_add, (on) => store.editGroup(id, chat.group.name, on));
  const posting = toggle("Only moderators can post", () => chat.channel.posting === "moderators", (on) => store.moderate(id, "posting", { posting: on ? "moderators" : "everyone" }));

  const encryption = el("div", { class: "devices" });
  const report = row(el("b", {}, `Report this ${kind}`), el("small", {}, "Sends OrkaChat's admins a readable copy of the latest messages."), smallButton("Report", "outlined", () => reportDialog(node, store, chat)));
  const block = smallButton("", "outlined", () => askBlock(node, store, chat));
  const blocking = chat.other && row(el("b", {}, "Direct messages from this person"), el("small", {}, "Blocking stops them. The person isn't told."), block);
  const leave = row(el("b", {}, `Leave this ${kind}`), el("small", {}, "It disappears from your list, and you get no new messages."), smallButton("Leave", "danger", () => leaveChat(node, store, chat)));
  const remove = row(
    el("b", {}, `Delete this ${kind}`),
    el("small", {}, shared ? "Erases every message and file for everyone. It can't be undone." : "Clears it for you only."),
    smallButton("Delete", "danger", () => deleteChat(node, store, chat)),
  );
  const ending = card(shared ? "Leave or delete" : "Delete", ...(shared ? [leave, remove] : [remove]));

  const node = el(
    "section",
    { class: "page-in", "aria-label": `Settings for ${nameOf(chat)}` },
    el("div", { class: "settings-head" }, back, face, title),
    problem,
    card("Details", row(name, about, edit), history),
    card("Alerts", alertChoice(store, chat)),
    card("Members", row(count, null, members), chat.group && adding.node, chat.channel && posting.node),
    card("Encryption", encryption),
    card("Safety", report, blocking),
    ending,
  );

  async function change() {
    showError(problem, "");
    try {
      await editChat(node, store, chat);
    } catch (err) {
      console.error("could not open a chat for editing:", err);
      showError(problem, "This couldn't be opened for editing. Try again.");
    }
  }

  function toggle(label, read, save) {
    const { input, node: box } = check(label);
    input.addEventListener("change", async () => {
      input.disabled = true;
      showError(problem, "");
      try {
        await save(input.checked);
      } catch (err) {
        console.error("could not save a chat's setting:", err);
        showError(problem, (chat.channel ? channelProblem : groupProblem)(err));
      }
      input.disabled = false;
      render();
    });
    return {
      node: box,
      show(isShown) {
        box.hidden = !isShown;
        if (!input.disabled) input.checked = read();
      },
    };
  }

  function renderEncryption() {
    const next = JSON.stringify([chat.encrypted, chat.asked_by, chat.covered > 0, chat.group?.owner_id, chat.channel?.archived, store.isAdmin, nameOf(chat), !!store.person(chat.other?.id)?.verified]);
    if (next === drawn) return;
    drawn = next;
    const state = chat.encrypted === null ? "Checking…" : chat.encrypted ? "This chat is encrypted" : "This chat isn't encrypted";
    encryption.replaceChildren(
      el("div", { class: "set-row" }, el("b", {}, state), el("div", { class: "row-actions" }, chat.other && chat.encrypted ? smallButton(`Verify ${nameOf(chat)}`, "outlined", () => encryptionDialog(node, store, chat, true)) : "", smallButton("How it works", "outlined", () => encryptionDialog(node, store, chat)))),
      ...(chat.encrypted === null ? [] : switchControls(node, store, chat)),
    );
  }

  function render() {
    if (!store.chats.has(id)) return;
    const inCharge = isInCharge(store, chat);
    title.textContent = nameOf(chat);
    showIcon(face, id, nameOf(chat), chat.channel?.icon);
    name.textContent = shared ? shared.name : chat.other.name;
    about.textContent = chat.channel ? [chat.channel.description, chat.channel.archived && "Archived"].filter(Boolean).join(" · ") : chat.group ? "" : chat.nickname ? `Your nickname for them: ${chat.nickname}` : "No nickname. Only you would see it.";
    edit.hidden = !inCharge;
    count.textContent = chat.other ? `You and ${nameOf(chat)}` : countMembers(chat.group ? chat.group.members.length : chat.channel.members);
    members.textContent = membersLabel(store, chat);
    if (chat.group) adding.show(inCharge);
    if (chat.channel) posting.show(canManageMembers(store, chat));
    block.textContent = chat.blocked ? "Unblock" : "Block";
    remove.hidden = !inCharge;
    renderEncryption();
  }

  parent.replaceChildren(node);
  const unsubscribe = store.subscribe((changed) => (changed === null || changed === id) && render());
  render();
  title.focus({ preventScroll: true });

  return {
    id,
    isSettings: true,
    focus: () => title.focus({ preventScroll: true }),
    close() {
      unsubscribe();
      node.remove();
    },
  };
}
