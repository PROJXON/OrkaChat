import { api } from "../live.js";
import { verify } from "./engine.js";
import { fromBase64 } from "./vault.js";

const ASK = "ask switch";
const SWITCH = "switch";

const encoder = new TextEncoder();
const recordOf = (id) => `switches:${id}`;
const isOnAfter = (log) => log.at(-1)?.encrypted ?? true;
const isOnAt = (log, seq) => isOnAfter(log.filter((s) => s.seq < seq));

function isSigned(action, { user_id, public_key, payload, signature }, id, { number, encrypted }) {
  if (!verify(fromBase64(public_key), encoder.encode(`OrkaChat ${action} 1\n${user_id}\n${payload}`), fromBase64(signature))) return false;
  return payload === JSON.stringify({ conversation_id: id, number, encrypted });
}

export function openSwitches(userId, { vault, withEngine, sign }, contacts, onContactChange) {
  const read = async (id) => (await vault.get(recordOf(id))) ?? [];

  function isValid(id, change, log, otherId) {
    const { signer, asker } = change;
    if (change.number !== log.length + 1 || change.encrypted === isOnAfter(log) || change.seq < (log.at(-1)?.seq ?? 0)) return false;
    if (!isSigned(SWITCH, signer, id, change)) return false;
    if (!otherId) return true;
    const pair = [userId, otherId];
    if (!pair.includes(signer.user_id)) return false;
    if (change.encrypted) return true;
    return !!asker && asker.user_id !== signer.user_id && pair.includes(asker.user_id) && isSigned(ASK, asker, id, change);
  }

  async function sync(id, otherId) {
    const { switches } = await api(`/conversations/${id}/switches`);
    return withEngine(async () => {
      const log = await read(id);
      const signers = [];
      for (const change of switches.slice(log.length)) {
        if (!isValid(id, change, log, otherId)) throw new Error("a change of encryption is not signed by the right people");
        const { encrypted, seq, at, signer, asker } = change;
        log.push({ encrypted, seq, at, by: signer.user_id });
        signers.push(signer);
        if (asker) signers.push(asker);
      }
      if (!signers.length) return log;
      const people = await contacts.review(signers);
      await vault.put({ ...people, [recordOf(id)]: log });
      if (Object.keys(people).length) onContactChange();
      return log;
    });
  }

  const post = (id, action, name, encrypted) =>
    withEngine(async (ctx) => {
      const number = (await read(id)).length + 1;
      await api(`/conversations/${id}/${action}`, { method: "POST", body: sign(ctx, name, { conversation_id: id, number, encrypted }) });
    });

  return {
    read,
    sync,
    isOnAfter,
    isOn: async (id) => isOnAfter(await read(id)),
    wasOff: async (id, seq, otherId) => !isOnAt(await read(id), seq) || !isOnAt(await sync(id, otherId), seq),
    ask: (id) => post(id, "ask", ASK, false),
    change: (id, encrypted) => post(id, "switch", SWITCH, encrypted),
  };
}
