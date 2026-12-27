import { formDialog } from "./dialogs.js";
import { dayName, el, retryError } from "./dom.js";

function removeDialog(store, device, onDone) {
  formDialog({
    title: "Remove this device?",
    body: [
      el("p", {}, `${device.name} can't read new messages any more. Messages it already opened may stay on it.`),
      el("p", {}, "To use it again, you need a new authenticator code, then your recovery PIN or an approval."),
    ],
    action: "Remove",
    busy: "Removing…",
    async onSubmit() {
      try {
        await store.removeDevice(device.id);
        onDone();
        return "";
      } catch (err) {
        console.error("could not remove a device:", err);
        return "The device couldn't be removed. Try again.";
      }
    },
  });
}

export function deviceList(store) {
  const node = el("div", { class: "devices" });

  function row(device) {
    const used = device.here ? "This device" : `Last opened: ${dayName(device.seen_at ?? device.created_at)}`;
    return el(
      "div",
      { class: "set-row" },
      el("div", {}, el("b", {}, device.name), el("small", {}, `${used} · Added: ${dayName(device.created_at)}`)),
      !device.here && el("button", { type: "button", class: "ok-btn sm danger", "aria-label": `Remove ${device.name}`, click: () => removeDialog(store, device, load) }, "Remove"),
    );
  }

  async function load() {
    try {
      node.replaceChildren(...(await store.devices()).map(row));
    } catch (err) {
      console.error("could not load devices:", err);
      node.replaceChildren(retryError("Your devices couldn't be loaded.", load));
    }
  }

  return { node, load };
}
