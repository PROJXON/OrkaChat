import { toBase64 } from "./vault.js";

export const rosterRecord = (id) => `roster:${id}`;
export const deviceOf = (identity) => identity.slice(identity.lastIndexOf(":") + 1);
export const readRoster = async (vault, id) => (await vault.get(rosterRecord(id))) ?? {};

export async function rosterFrom(vault, id, epochs) {
  const devices = epochs.filter((e) => e.left).flatMap((e) => [...e.devices, ...e.left]);
  if (!devices.length) return {};
  const roster = await readRoster(vault, id);
  for (const { id: deviceId, user_id, public_key } of devices) roster[deviceId] ??= { user_id, public_key };
  return { [rosterRecord(id)]: roster };
}

export function addMembers(roster, members, devices) {
  const listed = new Map(devices.map((d) => [d.id, d]));
  const added = [];
  for (const { identity, public_key } of members) {
    const id = deviceOf(identity);
    const device = listed.get(id) ?? roster[id];
    if (!device || `${device.user_id}:${id}` !== identity || device.public_key !== toBase64(public_key)) throw new Error("a device in the channel is not registered");
    roster[id] = { user_id: device.user_id, public_key: device.public_key };
    added.push({ id, ...roster[id] });
  }
  return added;
}
