import { explainer } from "../live.js";
import { pinDialog } from "./account.js";
import { el, smallButton } from "./dom.js";
import { confirm } from "./group-dialogs.js";
import { memberName } from "./groups.js";
import { nameOf } from "./list.js";

const PROBLEMS = {
  not_yours: "You can't change this any more.",
  encryption_changed: "Encryption in this chat just changed. Close this and check the lock.",
  archived: "This channel is archived.",
  device_locked: "Unlock your messages in this browser first.",
  no_devices: "They need to open OrkaChat first, or messages can't be encrypted for them.",
  too_fast: "That was too quick. Wait a moment and try again.",
};
const OFF = "New messages can then be read by OrkaChat's server and whoever runs it. New files are shared with everyone in this chat in Google Drive. Messages and files already sent stay encrypted.";
const ON = "New messages and files can then only be read by the people in this chat. Those sent while it was off stay readable by the server, and their files stop being shared in Google Drive.";

const problemOf = explainer(PROBLEMS);

function askSwitch(parent, store, chat) {
  const on = !chat.encrypted;
  if (on && store.account?.locked === false && store.account.pin.state === "none") return pinDialog(store);
  confirm(parent, `Turn encryption ${on ? "on" : "off"}?`, on ? ON : OFF, on ? "Turn on" : "Turn off", () => store.turnEncryption(chat.id, on), problemOf);
}

const askOther = (parent, store, chat) =>
  confirm(parent, "Ask to turn encryption off?", `Nothing changes until ${nameOf(chat)} agrees. ${OFF}`, "Ask", () => store.askToTurnOff(chat.id), problemOf);

const askDrop = (parent, store, chat, mine) =>
  confirm(parent, mine ? "Cancel your request?" : "Keep encryption on?", mine ? `${nameOf(chat)} can't accept it any more.` : `${nameOf(chat)}'s request is removed.`, mine ? "Cancel request" : "Keep it on", () => store.dropAsk(chat.id), problemOf);

export function openAsk(parent, store, chat) {
  if (!chat.asked_by || !chat.encrypted) return null;
  const mine = chat.asked_by === store.userId;
  return {
    text: mine ? `You asked ${nameOf(chat)} to turn encryption off. Nothing changes until they agree.` : `${nameOf(chat)} asks to turn encryption off. Nothing changes unless you agree.`,
    buttons: () =>
      mine
        ? [smallButton("Cancel request", "outlined", () => askDrop(parent, store, chat, true))]
        : [smallButton("Turn off", "outlined", () => askSwitch(parent, store, chat)), smallButton("Keep encryption", "tonal", () => askDrop(parent, store, chat, false))],
  };
}

export function switchControls(parent, store, chat) {
  const word = chat.encrypted ? "off" : "on";
  const change = () => [smallButton(`Turn encryption ${word}`, "outlined", () => askSwitch(parent, store, chat))];
  if (chat.channel?.archived) return [el("p", {}, "This can't be changed while the channel is archived.")];
  if (chat.group) return chat.group.owner_id === store.userId ? change() : [el("p", {}, `Only the group's owner can turn encryption ${word}.`)];
  if (chat.channel) return store.isAdmin ? change() : [el("p", {}, `Only admins can turn encryption ${word}.`)];
  if (!chat.encrypted) return change();
  const ask = openAsk(parent, store, chat);
  if (ask) return [el("p", {}, ask.text), el("div", { class: "row-actions" }, ...ask.buttons())];
  if (!chat.covered || chat.other?.active === false) return [el("p", {}, "Both of you have to agree to turn encryption off.")];
  return [el("p", {}, "Both of you have to agree to turn encryption off."), smallButton("Ask to turn it off", "outlined", () => askOther(parent, store, chat))];
}

export function switchText(store, chat, { by, encrypted }) {
  const who = by === store.userId ? "You" : chat.group || chat.channel ? memberName(chat, by) : nameOf(chat);
  return encrypted
    ? `${who} turned encryption on. New messages can only be read by the people in this chat.`
    : `${who} turned encryption off. New messages can be read by OrkaChat's server. Earlier ones stay encrypted.`;
}
