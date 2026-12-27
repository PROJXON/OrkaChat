import { limitText } from "../live.js";
import { el, icon } from "./dom.js";

const TEXT = {
  connecting: "Connecting…",
  reconnecting: "Reconnecting…",
};

const ENDED = {
  signed_out: "You're signed out of OrkaChat.",
  inactive: "You no longer have access to OrkaChat. Ask its admin.",
  suspended: "An admin suspended your access to OrkaChat. Contact an OrkaChat admin to get it back.",
};

export const hasEnded = (store) => store.status in ENDED;

export const endedCard = ({ status }) =>
  el(
    "section",
    { class: "ok-card", role: "alert" },
    icon("comment", "s32"),
    el("p", {}, ENDED[status]),
    status === "signed_out" ? el("button", { type: "button", class: "ok-btn filled", click: () => location.reload() }, "Sign in") : "",
  );

export function connectionStatus(store) {
  const node = el("div", { class: "live-status", role: "status" });
  let shown = null;

  function render() {
    if (shown === store.status) return;
    shown = store.status;
    const isLimited = shown === "limited";
    const text = isLimited ? limitText() : TEXT[shown];
    node.hidden = !text;
    node.replaceChildren(...(text ? [isLimited ? "" : el("span", { class: "ok-loader", "aria-hidden": "true" }), el("span", {}, text)] : []));
  }

  store.subscribe(render);
  render();
  return node;
}
