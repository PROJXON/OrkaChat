import { api, explainer } from "../live.js";
import { el, errorLine, showError, smallButton } from "./dom.js";

const problemOf = explainer({ too_fast: "Wait a moment, then try again.", refused: "Only admins can sync people." }, "People couldn't be synced from OrkaAuth. Try again in a minute.");

export function peopleAdmin() {
  const problem = errorLine();
  const done = el("p", { role: "status", hidden: true });
  const button = smallButton("Sync people", "filled", sync);
  const node = el(
    "div",
    { class: "ok-card" },
    el("div", { class: "card-head set-row" }, el("h2", {}, "People"), button),
    el("p", {}, "People you give access in OrkaAuth appear within a minute or so. Other changes, like names and org groups, can take 15 minutes. Sync to update everything now."),
    problem,
    done,
  );

  function load() {
    showError(problem, "");
    done.hidden = true;
  }

  async function sync() {
    load();
    button.disabled = true;
    button.textContent = "Syncing…";
    try {
      const { count } = await api("/people/sync", { method: "POST" });
      done.textContent = `Up to date: ${count} ${count === 1 ? "person" : "people"} can use OrkaChat.`;
      done.hidden = false;
    } catch (err) {
      console.error("could not sync people:", err);
      showError(problem, problemOf(err));
    } finally {
      button.disabled = false;
      button.textContent = "Sync people";
    }
  }

  return { node, load };
}
