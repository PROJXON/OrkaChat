import { clock, dayName } from "./dom.js";

const HOUR = 60 * 60 * 1000;
const FOREVER = Number.MAX_SAFE_INTEGER;

export const canModerate = (store, chat) => !!chat.channel && (store.isAdmin || chat.channel.moderator);
export const isMuted = (chat) => (chat.channel?.muted_until ?? 0) > Date.now();

export const untilText = (until) => (until === FOREVER ? "until a moderator unmutes them" : `until ${clock(until)}, ${dayName(until)}`);

export function postingBlock(store, chat) {
  if (chat.blocked) return `You blocked ${chat.other.name}. Unblock them in the chat settings to write again.`;
  if (!chat.channel) return "";
  const { muted_until, posting } = chat.channel;
  if (isMuted(chat)) return muted_until === FOREVER ? "A moderator muted you in this channel. You can still read it." : `A moderator muted you in this channel until ${clock(muted_until)}, ${dayName(muted_until)}.`;
  return posting === "moderators" && !canModerate(store, chat) ? "Only moderators can post in this channel. You can still react to messages." : "";
}

export function moderatorActions(store, ask, { id: user_id, name, moderator, muted_until }) {
  const mute = (label, until) => ({
    name: "mute",
    label: `Mute ${label}`,
    run: () => ask(`Mute ${name}?`, `They can read the channel, but not post or react ${untilText(until)}.`, "Mute", "mute", { user_id, until }),
  });
  const actions = [];
  if (store.isAdmin) {
    actions.push(
      moderator
        ? { name: "people", label: "Make member", run: () => ask(`Remove ${name} as moderator?`, "They stay in the channel as a member.", "Remove as moderator", "moderator", { user_id, on: false }) }
        : { name: "admin", label: "Make moderator", run: () => ask(`Make ${name} a moderator?`, "They can add, mute, remove and ban people, delete messages, and choose who can post.", "Make moderator", "moderator", { user_id, on: true }) },
    );
  }
  if (muted_until) actions.push({ name: "mute", label: "Unmute", run: () => ask(`Unmute ${name}?`, "They can post and react again.", "Unmute", "mute", { user_id, until: null }) });
  else actions.push(mute("for 1 hour", Date.now() + HOUR), mute("for 24 hours", Date.now() + 24 * HOUR), mute("until unmuted", FOREVER));
  actions.push(
    { name: "close", label: "Remove", run: () => ask(`Remove ${name}?`, "They stop getting new messages. They can join again while the channel is open to them.", "Remove", "remove", { user_id, ban: false }) },
    { name: "ban", label: "Remove and ban", run: () => ask(`Ban ${name}?`, "They're removed and can't join again until a moderator lifts the ban.", "Ban", "remove", { user_id, ban: true }) },
  );
  return actions;
}
