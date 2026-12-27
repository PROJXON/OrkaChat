import { api } from "../live.js";
import { el, errorLine, showError } from "./dom.js";
import { check } from "./group-dialogs.js";

export function statusSetting() {
  const { input, node: box } = check("Hide");
  const problem = errorLine();
  const node = el(
    "div",
    {},
    el("div", { class: "set-row" }, el("div", {}, el("b", {}, "Hide my status"), el("small", {}, "Others can't see when you're online, typing or have read a message. You still see theirs.")), box),
    problem,
  );
  input.setAttribute("aria-label", "Hide my status");
  input.disabled = true;

  input.addEventListener("change", async () => {
    const hidden = input.checked;
    input.disabled = true;
    showError(problem, "");
    try {
      await api("/status", { method: "POST", body: { hidden } });
    } catch (err) {
      console.error("could not save the status setting:", err);
      input.checked = !hidden;
      showError(problem, "The change couldn't be saved. Try again.");
    }
    input.disabled = false;
  });

  async function load() {
    showError(problem, "");
    try {
      input.checked = (await api("/status")).hidden;
      input.disabled = false;
    } catch (err) {
      console.error("could not load the status setting:", err);
      showError(problem, "This setting couldn't be loaded. Reload the page to try again.");
    }
  }

  return { node, load };
}
