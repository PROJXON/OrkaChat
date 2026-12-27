import { api } from "../live.js";

const PEOPLE = "person:";
const GROUPS = 6;
const GROUP_BYTES = 5;
const GROUP_DIGITS = 5;

const encoder = new TextEncoder();

const keyOf = (device) => `${device.id}:${device.public_key}`;
const recordOf = (personId) => `${PEOPLE}${personId}`;

async function codeOf(personId, devices) {
  const lines = devices.map(keyOf).sort();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-512", encoder.encode(`OrkaChat person code 1\n${personId}\n${lines.join("\n")}`)));
  return Array.from({ length: GROUPS }, (_, i) => {
    const number = hash.subarray(i * GROUP_BYTES, (i + 1) * GROUP_BYTES).reduce((n, byte) => n * 256 + byte, 0);
    return String(number % 10 ** GROUP_DIGITS).padStart(GROUP_DIGITS, "0");
  });
}

export function openContacts(userId, { vault, withEngine }) {
  async function review(devices) {
    const seen = new Map();
    for (const device of devices) {
      if (device.user_id === userId) continue;
      seen.set(device.user_id, (seen.get(device.user_id) ?? new Set()).add(keyOf(device)));
    }
    const records = {};
    for (const [personId, current] of seen) {
      const keys = [...current];
      const old = await vault.get(recordOf(personId));
      if (!old) {
        records[recordOf(personId)] = { known: keys, verified: null, changes: [] };
        continue;
      }
      const added = keys.filter((key) => !old.known.includes(key));
      const uncovered = !!old.verified && keys.some((key) => !old.verified.includes(key));
      if (!added.length && !uncovered) continue;
      records[recordOf(personId)] = { known: [...old.known, ...added], verified: uncovered ? null : old.verified, changes: [...old.changes, Date.now()] };
    }
    return records;
  }

  return {
    review,

    async check() {
      const { devices } = await api("/keys");
      return withEngine(async () => {
        const records = await review(devices);
        if (Object.keys(records).length) await vault.put(records);
        const ids = await vault.list(PEOPLE);
        return Promise.all(ids.map(async (id) => [id.slice(PEOPLE.length), await vault.get(id)]));
      });
    },

    async compare(personId, devices) {
      const of = (id) => devices.filter((d) => d.user_id === id);
      const theirs = of(personId);
      if (!theirs.length) return null;
      const halves = await Promise.all([userId, personId].sort().map((id) => codeOf(id, of(id))));
      return { groups: halves.flat(), mine: of(userId).length, theirs: theirs.length, keys: theirs.map(keyOf) };
    },

    verify: (personId, keys) =>
      withEngine(async () => {
        const old = (await vault.get(recordOf(personId))) ?? { known: [], changes: [] };
        await vault.put({ [recordOf(personId)]: { ...old, known: [...new Set([...old.known, ...keys])], verified: keys } });
      }),
  };
}
