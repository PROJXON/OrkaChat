import { codeOf } from "../live.js";
import { framedDialog } from "./dialogs.js";
import { el, errorLine, icon, loader, showError, smallButton } from "./dom.js";
import { nameOf } from "./list.js";
import { switchControls } from "./switching.js";

const isVerified = (store, chat) => !!store.person(chat.other?.id)?.verified;
const countDevices = (count) => `${count} ${count === 1 ? "device" : "devices"}`;
const part = (name, title, ...children) => el("div", { class: "fact" }, icon(name, "s18"), el("div", {}, el("b", {}, title), ...children));
const more = (title, text) => el("details", { class: "faq" }, el("summary", {}, title, icon("down")), el("p", {}, text));

export function encryptionButton(store, chat, click) {
  const locked = icon("lock");
  const checked = icon("admin");
  const sameKey = !!(chat.group ?? chat.channel)?.full_history;
  const unlocked = icon("unlock");
  const label = el("span");
  const node = el("button", { type: "button", class: "iconbtn info", click }, locked, checked, unlocked, label);

  return {
    node,
    render() {
      const off = chat.encrypted === false;
      const verified = !off && isVerified(store, chat);
      node.hidden = chat.encrypted === null;
      locked.toggleAttribute("hidden", off || verified);
      checked.toggleAttribute("hidden", !verified);
      unlocked.toggleAttribute("hidden", !off);
      label.textContent = off ? "Not encrypted" : "";
      label.hidden = !off;
      node.classList.toggle("not-encrypted", off);
      node.dataset.tip = off ? "Not encrypted" : sameKey ? "Encrypted. New members get the same key, which is somewhat less secure" : verified ? "Encrypted and verified" : "Encrypted";
      node.setAttribute("aria-label", `${node.dataset.tip}. About encryption in the chat with ${nameOf(chat)}`);
    },
  };
}

export function encryptionDialog(parent, store, chat, comparing = false) {
  const name = nameOf(chat);
  const shared = chat.group ?? chat.channel;
  const kind = chat.channel ? "channel" : "group";
  const body = el("div", { class: "body" });
  const dialog = framedDialog(parent, "How this chat is protected", body);
  dialog.classList.add("protect");

  let shown = null;

  const stateOf = () => JSON.stringify([chat.encrypted, chat.asked_by, chat.group?.owner_id, chat.channel?.archived, store.isAdmin]);

  function retitle(text) {
    dialog.querySelector("h2").textContent = text;
    dialog.setAttribute("aria-label", text);
  }

  const aboutOff = () => [
    part("view", "Who can read it", el("p", {}, `${shared ? `The ${kind}'s members` : `You and ${name}`}, OrkaChat's server and whoever runs it. Messages sent while encryption was on stay encrypted.`)),
    part("folder", "Files", el("p", {}, "Files sent here are kept in Google Drive without encryption, so Google can read them too.")),
  ];

  function aboutPerson() {
    const verified = isVerified(store, chat);
    return [
      part("lock", "Who can read it", el("p", {}, `Only you and ${name}, on your own devices. OrkaChat's server, its admins and Google can't read the messages.`)),
      part(
        "admin",
        `Is it really ${name}?`,
        el("p", {}, verified ? `You verified ${name}. If they add a device, this is cleared and the chat tells you.` : `Compare a code with ${name} to make sure nobody else's device is in this chat.`),
        smallButton(verified ? "Compare again" : `Verify ${name}`, "tonal", showCode),
      ),
    ];
  }

  const aboutGroup = () => [
    part("lock", "Who can read it", el("p", {}, `Only the ${kind}'s members, on their own devices. OrkaChat's server, its admins and Google can't read the messages.`)),
    chat.channel && part("people", "Who can join", el("p", {}, "Admins decide who can join. Anyone who fits their choice can add themselves.")),
    shared.full_history
      ? part("add", "When someone joins", el("p", {}, "They get the same key as everyone else, so they can read everything sent before. This is somewhat less secure: one new member or device can open the whole history."))
      : part("add", "When someone joins", el("p", {}, "The keys change, and they only get messages sent after they join.")),
    part("sign-out", "When someone leaves or is removed", el("p", {}, "The keys change before the next message is sent, so they can't read anything new.")),
  ];

  function showInfo() {
    shown = stateOf();
    const controls = part("settings", "Turn encryption on or off", ...switchControls(parent, store, chat));
    if (chat.encrypted === false) {
      retitle("This chat isn't encrypted");
      body.replaceChildren(...aboutOff(), controls);
      return;
    }
    retitle("How this chat is protected");
    body.replaceChildren(
      ...(shared ? aboutGroup().filter(Boolean) : aboutPerson()),
      controls,
      el(
        "div",
        { class: "facts-more" },
        more("What the server can see", `${shared ? `The ${kind}'s name, who` : "Who"} is in the chat, who sent, edited or reacted to a message or sent a file, when, and how big it is. Also when you're online or typing, how far you have read, your alert settings, and which devices you use.`),
        more("Google Drive files", "When a Drive file is linked in a chat, the server looks it up to show it. The server then knows which file it is and who looked it up, even though it can't read the message. What you type after @ is also sent to the server and Google to search for files, unless it's a member's full name."),
        more("What encryption can't do", `It can't stop ${shared ? "members" : name} from copying what they read, or from reporting a message, which shows it to OrkaChat's admins. OrkaChat also delivers the code that does the encrypting, so you still have to trust whoever runs it.`),
      ),
    );
  }

  function showProblem(text) {
    const problem = errorLine();
    showError(problem, text);
    body.replaceChildren(problem, el("div", {}, smallButton("Try again", "tonal", showCode)));
  }

  async function showCode() {
    shown = null;
    retitle(`Verify ${name}`);
    body.replaceChildren(loader("Making the code"));
    let code;
    try {
      code = await store.compare(chat.id);
    } catch (err) {
      console.error("could not make the code:", err);
      return showProblem(codeOf(err) === "device_locked" ? "Unlock your messages in this browser first." : "The code couldn't be made. Try again.");
    }
    if (!code) return showProblem(`${name} has no device to compare with yet. Try again once they have opened OrkaChat.`);

    const match = el("button", { type: "button", class: "ok-btn filled", click: save }, "The codes match");

    async function save() {
      match.disabled = true;
      try {
        await store.verify(chat.other.id, code.keys);
        showInfo();
      } catch (err) {
        console.error("could not save the verification:", err);
        showProblem("That couldn't be saved. Try again.");
      }
    }

    body.replaceChildren(
      el("p", {}, `Call or meet ${name}, and have them open this screen in their chat with you. Read the code to each other. Don't send it in this chat.`),
      el("div", { class: "fields" }, el("p", { class: "code" }, code.groups.join(" "))),
      el("p", {}, `It covers your ${countDevices(code.mine)} and ${name}'s ${countDevices(code.theirs)}. Check that both numbers are right.`),
      el("p", {}, "If the codes differ, open this screen again on both sides. If they still differ, don't share anything private here and tell your admin."),
      el("div", {}, match),
      el("p", {}, "Each of you confirms on your own device."),
    );
  }

  const unsubscribe = store.subscribe(() => {
    if (!dialog.isConnected) unsubscribe();
    else if (shown !== null && shown !== stateOf()) showInfo();
  });
  dialog.addEventListener("close", unsubscribe);
  if (comparing) showCode();
  else showInfo();
}
