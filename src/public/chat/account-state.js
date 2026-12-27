import { api } from "../live.js";

export function openAccount({ userId, chats, keys, notify, onUsable, onUnlocked }) {
  let account = null;
  let checking = null;
  let checkAgain = false;
  let people = new Map();
  const tabs = new BroadcastChannel(`orkachat-${userId}`);

  function check() {
    checkAgain = true;
    checking ??= (async () => {
      while (checkAgain) {
        checkAgain = false;
        const crypto = await keys();
        const wasLocked = account?.locked;
        account = await crypto.history.state();
        if (!account.locked) {
          crypto.backUp();
          onUsable();
        }
        if (wasLocked && !account.locked) {
          onUnlocked();
          tabs.postMessage("unlocked");
        }
        notify();
        refreshPeople();
      }
    })().finally(() => {
      checking = null;
    });
    return checking;
  }

  const refresh = () => void check().catch((err) => console.error("could not check this device:", err));

  async function checkPeople() {
    if (!account || account.locked) return;
    people = new Map(await (await keys()).contacts.check());
    notify();
  }

  const refreshPeople = () => void checkPeople().catch((err) => console.error("could not check people's keys:", err));

  function contactChanged() {
    refreshPeople();
    tabs.postMessage("people");
  }

  async function withHistory(work) {
    const result = await work((await keys()).history);
    await check();
    return result;
  }

  tabs.onmessage = refresh;

  return {
    refresh,
    refreshPeople,
    contactChanged,
    isLocked: () => !!account?.locked,
    isUnlocked: () => account?.locked === false,

    get current() {
      return account;
    },

    actions: {
      confirmUrl: async () => `/auth/step-up?device=${(await keys()).history.deviceId}`,
      checkAccount: check,
      unlock: (pin) => withHistory((history) => history.unlock(pin, account)),
      setPin: (pin) => withHistory((history) => history.setPin(pin)),
      askDevice: () => withHistory((history) => history.ask()),
      askLinked: async () => (await keys()).history.askLinked(),
      approveDevice: (code) => withHistory((history) => history.approve(account.asks, code)),
      startFresh: () => withHistory((history) => history.startFresh()),

      async devices() {
        const { deviceId } = (await keys()).history;
        const { devices } = await api("/devices");
        return devices.map((d) => ({ ...d, here: d.id === deviceId }));
      },

      removeDevice: async (id) => void (await (await keys()).removeDevice(id)),
      person: (id) => people.get(id) ?? null,
      compare: async (id) => (await keys()).compare(id, chats.get(id).other.id),

      async verify(personId, verified) {
        await (await keys()).contacts.verify(personId, verified);
        tabs.postMessage("people");
        await checkPeople();
      },
    },
  };
}
