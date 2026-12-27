import { ApiError, api } from "../live.js";

export function openSwitchState({ chats, keys, learnNames, notify, isLocked, refresh }) {
  const isSettled = (chat) => chat.encrypted === chat.claimed && chat.switches.length === chat.switch_count;

  async function learnSwitches(chat) {
    try {
      const { switches } = await keys();
      const show = async (log) => {
        if (chat.channel) await learnNames(log.map((s) => s.by));
        if (chat.encrypted !== null && log.length <= chat.switches.length) return;
        Object.assign(chat, { switches: log, encrypted: switches.isOnAfter(log) });
        notify(chat.id);
      };
      await show(await switches.read(chat.id));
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
      turnEncryption: (id, on) => change(id, (switches) => switches.change(id, on)),
      dropAsk: (id) => change(id, () => api(`/conversations/${id}/decline`, { method: "POST", body: {} })),
    },
  };
}
