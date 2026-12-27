import { formDialog } from "./dialogs.js";
import { el, smallButton } from "./dom.js";

const MIN_PIN = 12;
const MIN_DIFFERENT = 6;
const RUNS = ["01234567890123456789", "98765432109876543210", "abcdefghijklmnopqrstuvwxyz"];

function pinProblem(pin, again) {
  const text = pin.trim();
  if (text.length < MIN_PIN) return `Use at least ${MIN_PIN} characters.`;
  if (new Set(text).size < MIN_DIFFERENT || RUNS.some((run) => run.includes(text.toLowerCase()))) return "That PIN is too easy to guess. Mix it up more.";
  return text === again.trim() ? "" : "The two PINs don't match.";
}

export const pinInput = (label, autocomplete) => {
  const input = el("input", { class: "ok-input", type: "password", autocomplete, required: true, maxlength: "128" });
  return { input, node: el("label", {}, label, input) };
};

export function pinDialog(store) {
  const first = store.account.pin.state === "none";
  const pin = pinInput("Recovery PIN", "new-password");
  const again = pinInput("Repeat the PIN", "new-password");
  formDialog({
    title: first ? "Set your recovery PIN" : "Choose a new recovery PIN",
    body: [
      el("p", {}, "Your messages are encrypted, and only your devices can read them. This PIN brings them back on a new device."),
      el("p", {}, el("b", {}, "If you forget the PIN and lose all your devices, your old messages are gone. "), "Nobody can recover them, not even an admin. Keep the PIN in a password manager."),
      el("p", {}, `Use at least ${MIN_PIN} characters. Letters and numbers both work.`),
    ],
    field: [pin.node, again.node],
    action: "Save PIN",
    busy: "Saving…",
    later: first ? "Not now" : "Cancel",
    async onSubmit() {
      const problem = pinProblem(pin.input.value, again.input.value);
      if (problem) return problem;
      try {
        await store.setPin(pin.input.value);
        return "";
      } catch (err) {
        console.error("could not save the recovery PIN:", err);
        return "The PIN couldn't be saved. Try again.";
      }
    },
  });
}

function approveDialog(store) {
  const input = el("input", { class: "ok-input code", autocomplete: "off", spellcheck: "false", required: true, placeholder: "XXXX XXXX XXXX XXXX" });
  formDialog({
    title: "Approve your new device",
    body: [
      el("p", {}, "Type the code shown on your new device. It then gets all your messages."),
      el("p", {}, "Only do this if you are setting up a device right now. Never use a code someone sent you."),
    ],
    field: [el("label", {}, "Code", input)],
    action: "Approve",
    busy: "Approving…",
    async onSubmit() {
      try {
        return (await store.approveDevice(input.value)) ? "" : "That code doesn't match. Check it on your new device.";
      } catch (err) {
        console.error("could not approve a device:", err);
        return "The device couldn't be approved. Ask again on the new device.";
      }
    },
  });
}

export function lockedNotice(store, link = {}) {
  const node = el(
    "div",
    { class: "notice", role: "status", hidden: true },
    el("span", {}, "This browser can't read your encrypted messages yet. Chats that aren't encrypted still work."),
    el("a", { class: "ok-btn sm tonal", href: "/#/unlock", ...link }, "Unlock"),
  );
  const render = () => {
    node.hidden = !store.account?.locked;
  };
  store.subscribe(render);
  render();
  return node;
}

export function accountNotice(store) {
  const node = el("div", { class: "notice", role: "status", hidden: true });
  let shown = "";

  const say = (text, label, click) => node.replaceChildren(el("span", {}, text), smallButton(label, "tonal", click));

  function render() {
    const { account } = store;
    const next = !account || account.locked ? "" : account.asks.length ? "ask" : account.pin.state === "set" ? "" : account.pin.state;
    if (next === shown) return;
    shown = next;
    node.hidden = !next;
    if (next === "ask") say("A new device is asking for your messages.", "Review", () => approveDialog(store));
    else if (next === "locked") say("Your recovery PIN was locked after too many wrong tries.", "Set a new PIN", () => pinDialog(store));
    else if (next) say("Set a recovery PIN so you don't lose your messages.", "Set PIN", () => pinDialog(store));
  }

  store.subscribe(render);
  render();
  return node;
}
