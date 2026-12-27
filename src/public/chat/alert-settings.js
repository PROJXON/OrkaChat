import { hasSound, permission, setSound } from "./alerts.js";
import { el, errorLine, showError } from "./dom.js";
import { check } from "./group-dialogs.js";

const HIDDEN = "orkachat-alerts-notice";
const CHANGED = "orkachat-alerts";
const LEVELS = [
  ["all", "All messages"],
  ["mentions", "Mentions only"],
  ["none", "Muted"],
];
const STATES = {
  granted: "On in this browser. Alerts for encrypted chats never show the message itself.",
  default: "Get told about new messages while an Orka app is open.",
  denied: "Blocked by this browser. Allow notifications for OrkaChat in the browser's site settings, then reload the page.",
  unsupported: "This browser can't show alerts.",
};

async function askPermission() {
  try {
    await Notification.requestPermission();
  } catch (err) {
    console.error("could not ask to show alerts:", err);
  }
  dispatchEvent(new Event(CHANGED));
}

function onPermission(render) {
  addEventListener(CHANGED, render);
  addEventListener("focus", render);
  document.addEventListener("visibilitychange", render);
  render();
}

const row = (title, note, control) => el("div", { class: "set-row" }, el("div", {}, el("b", {}, title), note), control);

const turnOnControl = (inWidget) =>
  inWidget
    ? el("a", { class: "ok-btn sm tonal", href: "/#/settings", target: "_blank", rel: "noopener" }, "Turn on")
    : el("button", { type: "button", class: "ok-btn sm tonal", click: askPermission }, "Turn on");
const canTurnOn = (state, inWidget) => state === "default" || (inWidget && state === "denied");

export function alertNotice(inWidget) {
  const turnOn = turnOnControl(inWidget);
  const node = el("div", { class: "notice", hidden: true }, el("span", {}, "Get alerts for new messages."), el("div", { class: "row-actions" }, el("button", { type: "button", class: "ok-btn sm outlined", click: hide }, "Not now"), turnOn));

  function hide() {
    localStorage.setItem(HIDDEN, "off");
    dispatchEvent(new Event(CHANGED));
  }

  onPermission(() => {
    node.hidden = !canTurnOn(permission(), inWidget) || localStorage.getItem(HIDDEN) === "off";
  });
  return node;
}

export function alertSettings(store, inWidget = false) {
  const state = el("small");
  const turnOn = turnOnControl(inWidget);
  const sound = check("Play", hasSound());
  const quiet = check("On");
  const problem = errorLine();
  let saving = false;

  sound.input.setAttribute("aria-label", "Play a sound");
  sound.input.addEventListener("change", () => setSound(sound.input.checked));
  quiet.input.setAttribute("aria-label", "Do not disturb");
  quiet.input.addEventListener("change", async () => {
    saving = true;
    quiet.input.disabled = true;
    showError(problem, "");
    try {
      await store.setQuiet(quiet.input.checked);
    } catch (err) {
      console.error("could not save Do not disturb:", err);
      showError(problem, "The change couldn't be saved. Try again.");
    }
    saving = false;
    render();
  });

  function render() {
    if (saving) return;
    quiet.input.disabled = !store.ready;
    quiet.input.checked = store.isQuiet;
  }

  onPermission(() => {
    const isOffered = canTurnOn(permission(), inWidget);
    state.textContent = STATES[isOffered ? "default" : permission()];
    turnOn.hidden = !isOffered;
  });
  store.subscribe((changed) => changed === null && render());
  render();
  return el(
    "div",
    { class: "devices" },
    row("Browser alerts", state, turnOn),
    row("Sound", el("small", {}, "Saved in this browser"), sound.node),
    row("Do not disturb", el("small", {}, "No alerts or sound on any of your devices. Unread counts still show."), quiet.node),
    problem,
  );
}

export function alertChoice(store, chat) {
  const select = el("select", { class: "ok-select", change: save }, ...LEVELS.map(([value, label]) => el("option", { value, selected: value === chat.alerts }, label)));
  const problem = errorLine();

  async function save() {
    select.disabled = true;
    showError(problem, "");
    try {
      await store.setAlerts(chat.id, select.value);
    } catch (err) {
      console.error("could not save a conversation's alerts:", err);
      select.value = chat.alerts;
      showError(problem, "The change couldn't be saved. Try again.");
    }
    select.disabled = false;
  }

  return el("div", { class: "fields" }, el("label", {}, "Alerts", select), problem);
}
