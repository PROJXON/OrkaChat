import { openMessages } from "../crypto/messages.js";
import { actAs } from "../live.js";

const { user, linked } = document.getElementById("link").dataset;
const origins = linked.split(" ");
const asker = window.opener;
let started = false;

const say = (text) => (document.getElementById("link-text").textContent = text);

async function approve(request) {
  if (request.user !== user) return "other_user";
  const { history } = await openMessages(user, () => {});
  if ((await history.state()).locked) return "locked";
  await history.approveLinked(request.target, request.code);
  return "done";
}

addEventListener("message", async (e) => {
  const request = e.data?.orkaLink;
  if (!asker || e.source !== asker || !origins.includes(e.origin) || !request || started) return;
  started = true;
  let result = "failed";
  try {
    result = await approve(request);
  } catch (err) {
    console.error("could not unlock the other address:", err);
  }
  say(result === "done" ? "Done. You can close this page." : "That didn't work. Close this page and go back to OrkaChat.");
  asker.postMessage({ orkaLink: result }, e.origin);
});

actAs(user);
if (asker) for (const origin of origins) asker.postMessage({ orkaLink: "ready" }, origin);
else say("You're signed in. Close this page, then choose Unlock again.");
