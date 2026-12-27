import { el } from "./dom.js";
import { openAt } from "./message-menu.js";

const GROUPS = [
  ["Smileys", "😀 😄 😁 😅 😂 🤣 🙂 😉 😊 😇 🥰 😍 😘 😋 😜 🤪 🤗 🤭 🤫 🤔 🤨 😐 🙄 😏 😬 😌 😴 🤒 🤯 🥳 😎 🤓 😮 😳 🥺 😢 😭 😱 😤 😡"],
  ["Gestures", "👍 👎 👌 🤞 ✌️ 🤙 👈 👉 👆 👇 👋 ✋ 👏 🙌 🤝 🙏 💪 ✍️ 👀 🤷 🤦 🙋 🏃 🧠"],
  ["Hearts and symbols", "❤️ 🧡 💛 💚 💙 💜 🖤 💔 💯 🔥 ✨ ⭐ ⚡ 💥 ✅ ❌ ⚠️ ❓ ❗ 🚫 ➡️ ⬅️ 🔴 🟢"],
  ["Work", "🚀 🎉 🎯 🏆 💡 📌 📎 📝 📅 ⏰ ⏳ 📈 📉 📊 💼 💻 📱 📞 📧 📦 🔒 🔑 🔧 🐛"],
  ["Nature, food and play", "🐳 🐬 🐟 🌊 🐶 🐱 🦄 🌱 🌸 🌈 ☀️ 🌙 ☕ 🍵 🍺 🍕 🍔 🎂 🍪 🍎 ⚽ 🎮 🎵 🎁"],
];

export function pickEmoji(parent, anchor, onPick) {
  const choose = (emoji) => {
    menu.hidePopover();
    onPick(emoji);
  };
  const menu = el(
    "div",
    {
      class: "ok-menu message-menu emoji-menu",
      popover: "auto",
      "aria-label": "Emoji",
      toggle: (e) => e.newState === "closed" && menu.remove(),
      keydown: (e) => e.key === "Escape" && e.stopPropagation(),
    },
    ...GROUPS.flatMap(([name, list]) => [
      el("div", { class: "ok-menu-kick", "aria-hidden": "true" }, name),
      el("div", { class: "emoji", role: "group", "aria-label": name }, ...list.split(" ").map((e) => el("button", { type: "button", click: () => choose(e) }, e))),
    ]),
  );
  openAt(menu, parent, anchor);
}
