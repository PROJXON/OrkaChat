import { ApiError, api } from "../live.js";

export function openSwitchState({ chats, keys, learnNames, notify, isLocked, refresh }) {
  const isSettled = (chat) => chat.encrypted === chat.claimed && chat.switches.length === chat.switch_count;

  async function learnSwitches(chat) {
    try {
      const { switches } = await keys();
      const show = async (state) => {
        const { log } = state;
        const encrypted = switches.isOnAfter(state);
        if (chat.channel) await learnNames(log.map((s) => s.by));
        const ahead = log.length - chat.switches.length;
        if (chat.encrypted !== null && (ahead < 0 || (ahead === 0 && encrypted === chat.encrypted))) return;
        Object.assign(chat, { switches: log, encrypted });
        notify(chat.id);
      };
      const saved = await switches.read(chat.id);
      if (saved.starts !== null || chat.claimed) await show(saved);
      if (saved.starts === null && chat.claimed && !chat.switch_count && chat.covered > 0) await switches.keepStart(chat.id);
      if (!isSettled(chat)) await show(await switches.sync(chat.id, chat.other?.id));
    } catch (err) {
      console.error("could not check a chat's encryption:", err);
    }
  }

  async function change(id, work) {
    if (isLocked()) throw new ApiError(403, "device_locked");
    try {
      await work((await keys()).switches);
    } finally {
      await refresh().catch((err) => console.error("could not refresh the conversations:", err));
      await learnSwitches(chats.get(id));
    }
  }

  return {
    isSettled,
    learnSwitches,
    actions: {
      askToTurnOff: (id) => change(id, (switches) => switches.ask(id)),
      turnEncryption: (id, on) =>
        change(id, async (switches) => {
          await switches.change(id, on);
          const chat = chats.get(id);
          Object.assign(chat, { claimed: on, switch_count: chat.switches.length + 1 });
        }),
      dropAsk: (id) => change(id, () => api(`/conversations/${id}/decline`, { method: "POST", body: {} })),
    },
  };
}
