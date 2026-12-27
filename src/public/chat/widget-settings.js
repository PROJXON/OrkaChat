import { pinDialog } from "./account.js";
import { alertSettings } from "./alert-settings.js";
import { hiddenChats } from "./channels.js";
import { deviceList } from "./devices.js";
import { framedDialog } from "./dialogs.js";
import { el } from "./dom.js";
import { statusSetting } from "./sharing.js";

const card = (title, node) => el("section", { class: "ok-card" }, el("div", { class: "card-head" }, el("h2", {}, title)), node);

export function widgetSettings(store) {
  const sharing = statusSetting();
  const devices = deviceList(store);
  const pin = el("button", { type: "button", class: "ok-btn sm outlined", click: () => pinDialog(store) });
  const pinRow = el("div", { class: "set-row" }, el("div", {}, el("b", {}, "Recovery PIN"), el("small", {}, "Brings your messages back on a new device")), pin);
  const body = el(
    "div",
    { class: "body" },
    card("Encrypted messages", pinRow),
    card("Alerts", alertSettings(store, true)),
    card("Hidden", hiddenChats(store)),
    card("Live status", sharing.node),
    card("Your devices", devices.node),
  );

  function render() {
    pin.hidden = !store.account;
    pin.textContent = store.account?.pin.state === "set" ? "Change PIN" : "Set PIN";
  }

  store.subscribe(render);
  render();

  return () => {
    framedDialog(document.body, "Settings", body);
    sharing.load();
    devices.load();
  };
}
