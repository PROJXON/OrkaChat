import { editChannel } from "./admin.js";
import { askLeave, channelProblem } from "./channels.js";
import { formDialog } from "./dialogs.js";
import { el } from "./dom.js";
import { confirm, groupProblem, nameInput, newGroup } from "./group-dialogs.js";
import { nameOf } from "./list.js";
import { manageMembers } from "./members.js";
import { canModerate } from "./moderation.js";
import { askBlock, reportDialog } from "./safety.js";

export const isInCharge = (store, chat) => !!chat.other || (chat.channel ? store.isAdmin : chat.group?.owner_id === store.userId);

export function canManageMembers(store, chat) {
  if (chat.channel) return canModerate(store, chat) && !chat.channel.archived;
  return !!chat.other || isInCharge(store, chat) || !!chat.group?.members_add;
}

export const membersLabel = (store, chat) => (canManageMembers(store, chat) ? "Manage members" : "View members");

function nameDialog({ parent, title, text, label, input, save }) {
  formDialog({
    parent,
    title,
    body: text ? [el("p", {}, text)] : [],
    field: [el("label", {}, label, input)],
    action: "Save",
    busy: "Saving…",
    async onSubmit() {
      try {
        await save(input.value);
        return "";
      } catch (err) {
        console.error("could not save the name:", err);
        return groupProblem(err);
      }
    },
  });
  input.select();
}

export async function editChat(parent, store, chat) {
  if (chat.channel) return editChannel(parent, chat.id);
  if (chat.group) return nameDialog({ parent, title: "Edit group", label: "Group name", input: nameInput(chat.group.name), save: (name) => store.editGroup(chat.id, name, chat.group.members_add) });
  const input = nameInput(chat.nickname ?? "");
  input.required = false;
  nameDialog({ parent, title: "Edit nickname", text: `Only you see this name. Leave it empty to use ${chat.other.name}.`, label: "Nickname", input, save: (name) => store.setNickname(chat.id, name) });
}

export function openMembers(parent, store, chat, onOpen) {
  if (chat.other) newGroup(store, onOpen, chat.other, parent);
  else manageMembers(parent, store, chat);
}

export function leaveChat(parent, store, chat) {
  if (chat.channel) return askLeave(parent, store, chat.id, chat.channel.name, chat.channel.archived);
  const next = isInCharge(store, chat) && chat.group.members.length > 1 ? " The longest-standing member becomes the owner." : "";
  confirm(parent, `Leave ${chat.group.name}?`, `You won't get new messages, and the group disappears from your list.${next}`, "Leave", () => store.removeMember(chat.id, store.userId));
}

export function deleteChat(parent, store, chat) {
  const text = chat.other
    ? `The chat and its messages disappear for you only. ${chat.other.name} keeps their copy. If either of you writes again, the chat comes back without the old messages.`
    : "This erases every message and file for everyone in it. It can't be undone.";
  confirm(parent, `Delete ${nameOf(chat)}?`, text, chat.other ? "Delete" : "Delete for everyone", () => store.deleteChat(chat.id), chat.channel ? channelProblem : groupProblem);
}

export function menuActions(store, chat, { onOpen, onSettings, onProblem }) {
  const parent = document.body;
  const run = (work, text) => async () => {
    onProblem("");
    try {
      await work();
    } catch (err) {
      console.error("could not use a chat's menu:", err);
      onProblem(text);
    }
  };
  const inCharge = isInCharge(store, chat);
  return [
    inCharge && { name: "edit", label: "Edit", run: run(() => editChat(parent, store, chat), "The channel couldn't be opened for editing. Try again.") },
    { name: "people", label: membersLabel(store, chat), run: () => openMembers(parent, store, chat, onOpen) },
    { name: "settings", label: "Settings", run: () => onSettings(chat.id) },
    { name: "hide", label: "Hide", run: run(() => store.setHidden(chat.id, true), "The chat couldn't be hidden. Try again.") },
    { name: "flag", label: "Report", run: () => reportDialog(parent, store, chat) },
    chat.other && { name: "ban", label: chat.blocked ? "Unblock" : "Block", run: () => askBlock(parent, store, chat) },
    inCharge ? { name: "trash", label: "Delete", run: () => deleteChat(parent, store, chat) } : { name: "sign-out", label: "Leave", run: () => leaveChat(parent, store, chat) },
  ].filter(Boolean);
}
