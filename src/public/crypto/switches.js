import { api } from "../live.js";
import { verify } from "./engine.js";
import { fromBase64 } from "./vault.js";

const ASK = "ask switch";
const SWITCH = "switch";

const encoder = new TextEncoder();
const recordOf = (id) => `switches:${id}`;
const startRecord = (id) => `starts:${id}`;
const isOnAfter = ({ log, starts }) => log.at(-1)?.encrypted ?? starts ?? true;
const isOnAt = ({ log, starts }, seq) => isOnAfter({ log: log.filter((s) => s.seq < seq), starts });

function isSigned(action, { user_id, public_key, payload, signature }, id, { number, encrypted }) {
  if (!verify(fromBase64(public_key), encoder.encode(`OrkaChat ${action} 1\n${user_id}\n${payload}`), fromBase64(signature))) return false;
  return payload === JSON.stringify({ conversation_id: id, number, encrypted });
}

export function openSwitches(userId, { vault, withEngine, sign }, contacts, onContactChange) {
  async function read(id) {
    const log = (await vault.get(recordOf(id))) ?? [];
    return { log, starts: log.length ? !log[0].encrypted : await vault.get(startRecord(id)) };
  }

  function isValid(id, change, state, otherId) {
    const { signer, asker } = change;
    const { log } = state;
    if (change.number !== log.length + 1 || change.encrypted === isOnAfter(state) || change.seq < (log.at(-1)?.seq ?? 0)) return false;
    if (!isSigned(SWITCH, signer, id, change)) return false;
    if (!otherId) return true;
    const pair = [userId, otherId];
    if (!pair.includes(signer.user_id)) return false;
    if (change.encrypted) return true;
    return !!asker && asker.user_id !== signer.user_id && pair.includes(asker.user_id) && isSigned(ASK, asker, id, change);
  }

  async function sync(id, otherId) {
    const { switches, starts_encrypted } = await api(`/conversations/${id}/switches`);
    return withEngine(async () => {
      const known = await read(id);
      const state = { log: known.log, starts: known.starts ?? starts_encrypted };
      const { log } = state;
      const signers = [];
      for (const change of switches.slice(log.length)) {
        if (!isValid(id, change, state, otherId)) throw new Error("a change of encryption is not signed by the right people");
        const { encrypted, seq, at, signer, asker } = change;
        log.push({ encrypted, seq, at, by: signer.user_id });
        signers.push(signer);
        if (asker) signers.push(asker);
      }
      if (!signers.length) {
        if (known.starts === null && !state.starts) await vault.put({ [startRecord(id)]: false });
        return state;
      }
      const people = await contacts.review(signers);
      await vault.put({ ...people, [recordOf(id)]: log });
      if (Object.keys(people).length) onContactChange();
      return state;
    });
  }

  const post = (id, action, name, encrypted) =>
    withEngine(async (ctx) => {
      const number = (await read(id)).log.length + 1;
      await api(`/conversations/${id}/${action}`, { method: "POST", body: sign(ctx, name, { conversation_id: id, number, encrypted }) });
    });

  return {
    read,
    sync,
    isOnAfter,
    keepStart: (id) => vault.put({ [startRecord(id)]: true }),
    isOn: async (id) => isOnAfter(await read(id)),
    wasOff: async (id, seq, otherId) => !isOnAt(await read(id), seq) || !isOnAt(await sync(id, otherId), seq),
    ask: (id) => post(id, "ask", ASK, false),
    change: (id, encrypted) => post(id, "switch", SWITCH, encrypted),
  };
}
