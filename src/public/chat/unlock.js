import { codeOf } from "../live.js";
import { pinInput } from "./account.js";
import { formDialog } from "./dialogs.js";
import { el, errorLine, showError } from "./dom.js";
import { linkRow } from "./unlock-link.js";

const card = (title, ...children) => el("div", { class: "ok-card fields" }, el("h2", {}, title), ...children);
const triesText = (tries) => `${tries} ${tries === 1 ? "try" : "tries"} left before the PIN is locked.`;

function freshDialog(store) {
  formDialog({
    title: "Start fresh?",
    body: [
      el("p", {}, "You can chat again right away, but your old messages will show as unavailable here."),
      el("p", {}, "Your current recovery PIN stops working, and your other devices are locked until you unlock them again."),
    ],
    action: "Start fresh",
    busy: "Starting…",
    async onSubmit() {
      try {
        await store.startFresh();
        return "";
      } catch (err) {
        console.error("could not start fresh:", err);
        store.checkAccount().catch(() => {});
        return codeOf(err) === "mfa_required" ? "Too much time has passed. Close this and confirm it's you again." : "That didn't work. Try again.";
      }
    },
  });
}

export function unlockView(store, unconfirmed, linked) {
  const linkCard = linked.length ? card("Already unlocked in this browser?", ...linked.map((origin) => linkRow(store, origin))) : null;
  const node = el("section", { class: "page-in", "aria-label": "Unlock your messages" });
  let shown = "";
  let code = null;

  function confirmStep() {
    const problem = errorLine();
    if (unconfirmed) showError(problem, "We couldn't confirm it's you. Try again with a new code.");
    const go = el("button", { type: "button", class: "ok-btn filled", click: leave }, "Confirm it's me");

    async function leave() {
      go.disabled = true;
      try {
        location.assign(await store.confirmUrl());
      } catch (err) {
        console.error("could not start the check:", err);
        showError(problem, "That didn't work. Try again.");
        go.disabled = false;
      }
    }

    return [card("Confirm it's you", el("p", {}, "This browser can't read your messages yet. Enter a code from your authenticator app first. Then use your recovery PIN or another device."), problem, el("div", {}, go))];
  }

  function pinCard(pin) {
    if (pin.state === "none") return card("Recovery PIN", el("p", {}, "You haven't set a recovery PIN."));
    if (pin.state === "locked") return card("Recovery PIN", el("p", {}, "Your PIN is locked after too many wrong tries. Use another device instead."));
    const { input, node: label } = pinInput("Recovery PIN", "current-password");
    const problem = errorLine();
    const go = el("button", { type: "submit", class: "ok-btn filled" }, "Unlock");

    async function unlock(e) {
      e.preventDefault();
      if (go.disabled) return;
      go.disabled = true;
      go.textContent = "Unlocking…";
      showError(problem, "");
      try {
        await store.unlock(input.value);
      } catch (err) {
        console.error("could not unlock:", err);
        const wrong = codeOf(err) === "wrong_pin";
        await store.checkAccount().catch(() => {});
        showError(problem, wrong ? `Wrong PIN. ${triesText(store.account.pin.tries)}` : "That didn't work. Try again.");
        go.textContent = "Unlock";
        go.disabled = false;
      }
    }

    return card("Recovery PIN", el("form", { class: "fields", submit: unlock }, label, problem, el("div", {}, go)));
  }

  function deviceCard(others) {
    if (!others) return null;
    const body = el("div", { class: "fields" });
    const problem = errorLine();
    const ask = el("button", { type: "button", class: "ok-btn filled", click: start }, "Show a code");

    function showCode() {
      body.replaceChildren(
        el("p", {}, "Open OrkaChat on a device where you can read your messages. Choose Review there and type this code:"),
        el("p", { class: "code" }, code),
        el("p", { role: "status" }, "Waiting for your other device…"),
      );
    }

    async function start() {
      ask.disabled = true;
      showError(problem, "");
      try {
        code = await store.askDevice();
        showCode();
      } catch (err) {
        console.error("could not ask another device:", err);
        showError(problem, "That didn't work. Try again.");
        ask.disabled = false;
        store.checkAccount().catch(() => {});
      }
    }

    if (code) showCode();
    else body.append(el("p", {}, "Approve this browser from a device where you already use OrkaChat."), problem, el("div", {}, ask));
    return card("Use another device", body);
  }

  function render() {
    const { account } = store;
    if (!account?.locked) return;
    const next = account.verified ? `unlock ${account.id} ${account.pin.state} ${account.others > 0}` : "confirm";
    if (next === shown) return;
    shown = next;
    if (!account.verified) code = null;
    const steps = account.verified
      ? [
          pinCard(account.pin),
          deviceCard(account.others),
          card("No PIN and no other device?", el("p", {}, "Start fresh. Your old messages can't be read here any more."), el("div", {}, el("button", { type: "button", class: "ok-btn danger", click: () => freshDialog(store) }, "Start fresh"))),
        ]
      : confirmStep();
    node.replaceChildren(el("h1", {}, "Unlock your messages"), ...[linkCard, ...steps].filter(Boolean));
  }

  const unsubscribe = store.subscribe(render);
  render();
  return { node, close: unsubscribe };
}
