import { el, errorLine, showError } from "./dom.js";

const CLOSED_CHECK_MS = 500;
const FAILED = "That didn't work. Try again.";
const PROBLEMS = {
  blocked: "Your browser blocked the new window. Allow pop-ups for this page, then try again.",
  closed: "The other window closed or needs you to sign in. Finish there, then try again.",
  locked: "Your messages aren't unlocked there either. Use another way below.",
  other_user: "Someone else is signed in there. Use another way below.",
};

function unlockFrom(store, origin) {
  const page = window.open(`${origin}/link`, "_blank", "popup,width=480,height=420");
  if (!page) return Promise.resolve("blocked");
  return new Promise((resolve) => {
    const watch = setInterval(() => page.closed && finish("closed"), CLOSED_CHECK_MS);

    function finish(result) {
      clearInterval(watch);
      removeEventListener("message", hear);
      if (result !== "closed") page.close();
      resolve(result);
    }

    async function hear(e) {
      if (e.source !== page || e.origin !== origin) return;
      const said = e.data?.orkaLink;
      if (said !== "ready") return finish(said);
      try {
        page.postMessage({ orkaLink: { user: store.userId, ...(await store.askLinked()) } }, origin);
      } catch (err) {
        console.error("could not ask the other address:", err);
        finish("failed");
      }
    }

    addEventListener("message", hear);
  });
}

export function linkRow(store, origin) {
  const problem = errorLine();
  const go = el("button", { type: "button", class: "ok-btn filled", click: start }, "Unlock");

  async function start() {
    go.disabled = true;
    go.textContent = "Unlocking…";
    showError(problem, "");
    try {
      const result = await unlockFrom(store, origin);
      if (result === "done") await store.checkAccount();
      if (store.account.locked) showError(problem, PROBLEMS[result] ?? FAILED);
    } catch (err) {
      console.error("could not unlock from the other address:", err);
      showError(problem, FAILED);
    }
    go.textContent = "Unlock";
    go.disabled = false;
  }

  return el("div", { class: "fields" }, el("p", {}, `If you can read your messages at ${new URL(origin).host} in this browser, unlock them here too. You don't need a PIN or a code.`), problem, el("div", {}, go));
}
