import { ApiError, api } from "../live.js";
import { epochRecord } from "./history.js";
import { addMembers, deviceOf, readRoster, rosterRecord } from "./roster.js";
import { fromBase64, toBase64 } from "./vault.js";

export const chatRecord = (id) => `chat:${id}`;

function ownerOf(member, devices) {
  const key = toBase64(member.public_key);
  const device = devices.find((d) => `${d.user_id}:${d.id}` === member.identity && d.public_key === key);
  if (!device) throw new Error("a device in the group is not registered");
  return device;
}

export function ghosts(engine, device, id, { channel, departed, devices }) {
  if (channel) {
    const gone = new Set(departed);
    return engine
      .members(id)
      .map((m) => m.identity)
      .filter((identity) => gone.has(deviceOf(identity)) && deviceOf(identity) !== device.id);
  }
  const allowed = new Set(devices.filter((d) => d.allowed).map((d) => `${d.user_id}:${d.id}`)).add(`${device.user_id}:${device.id}`);
  return engine
    .members(id)
    .map((m) => m.identity)
    .filter((identity) => !allowed.has(identity));
}

const roster = (engine, id, devices) => engine.members(id).map((m) => ownerOf(m, devices));

export function openEpochs({ userId, vault, sign, contacts, onContactChange }) {
  function channelEpoch(engine, id, before, known, devices) {
    const members = engine.members(id);
    const added = addMembers(known, before ? members.filter((m) => !before.has(deviceOf(m.identity))) : members, devices);
    const present = new Set(members.map((m) => deviceOf(m.identity)));
    const left = [...(before ?? [])].filter((deviceId) => !present.has(deviceId)).map((deviceId) => ({ id: deviceId, ...known[deviceId] }));
    return { key: toBase64(engine.message_key(id)), devices: added, left };
  }

  function follow({ engine, device }, id, chat, change, devices, known) {
    const { pending } = chat;
    const before = known && chat.joined ? new Set(engine.members(id).map((m) => deviceOf(m.identity))) : null;
    chat.pending = null;
    chat.epoch = change.epoch;
    try {
      if (pending?.commit === change.commit) {
        if (pending.kind !== "join") engine.merge(id);
        chat.joined = true;
      } else {
        if (pending?.kind === "commit") engine.clear(id);
        else if (pending) engine.drop_group(id);
        if (chat.joined) chat.joined = engine.apply(id, fromBase64(change.commit));
        if (!chat.joined && change.added.includes(device.id)) {
          engine.join(id, fromBase64(change.welcome));
          chat.joined = true;
        }
      }
      if (chat.joined && known) return channelEpoch(engine, id, before, known, devices);
      if (chat.joined) return { key: toBase64(engine.message_key(id)), devices: roster(engine, id, devices) };
    } catch (err) {
      console.error("could not follow an encryption change:", err);
      chat.joined = false;
    }
    engine.drop_group(id);
    return null;
  }

  async function sync(ctx, id) {
    const chat = (await vault.get(chatRecord(id))) ?? { epoch: 0, joined: false, pending: null };
    for (;;) {
      const joining = !chat.joined && !chat.pending;
      const page = await api(`/conversations/${id}/commits?after=${chat.epoch}${joining ? "&joining" : ""}`);
      const records = {};
      const seen = [];
      const unlinked = [];
      chat.full ??= page.full_history;
      chat.channel ??= page.channel;
      if (joining && chat.channel) {
        chat.epoch = page.epoch;
        return { chat, page };
      }
      const known = chat.channel && page.commits.length ? await readRoster(vault, id) : null;
      for (const change of page.commits) {
        const epoch = follow(ctx, id, chat, change, page.devices, known);
        if (!epoch) continue;
        records[epochRecord(id, change.epoch)] = epoch;
        if (!known) seen.push(...epoch.devices);
        if (chat.full && !change.linked) unlinked.push(`${id}:${change.epoch}`);
      }
      if (page.commits.length) {
        const backlog = [...((await vault.get("backlog")) ?? []), ...Object.keys(records)];
        if (unlinked.length) records.links = [...((await vault.get("links")) ?? []), ...unlinked];
        if (known) records[rosterRecord(id)] = known;
        const people = await contacts.review(seen);
        await ctx.save({ ...records, ...people, backlog, [chatRecord(id)]: chat });
        if (Object.keys(people).length) onContactChange();
      }
      if (chat.epoch >= page.epoch || !page.commits.length) return { chat, page };
    }
  }

  async function update({ engine, device, save }, id, { chat, page }) {
    if (chat.pending?.kind === "commit") engine.clear(id);
    else if (chat.pending) engine.drop_group(id);
    let kind = "commit";
    let out;
    let added = [];
    let removed = [];
    const records = {};
    if (!chat.joined && chat.epoch > 0) {
      const current = page.group_info ? page : await api(`/conversations/${id}/commits?after=${chat.epoch}&joining`);
      if (current.epoch !== chat.epoch) return;
      kind = "join";
      out = engine.external_join(id, fromBase64(current.group_info));
      if (chat.channel) {
        const known = await readRoster(vault, id);
        addMembers(known, engine.members(id), current.devices);
        records[rosterRecord(id)] = known;
      } else roster(engine, id, current.devices);
    } else {
      const claim = await api(`/conversations/${id}/packages`, { method: "POST", body: { device_id: device.id } });
      if (claim.epoch !== chat.epoch) return;
      const leaving = new Set(claim.remove.map((d) => `${d.user_id}:${d.id}`));
      if (chat.joined) for (const identity of ghosts(engine, { ...device, user_id: userId }, id, page)) leaving.add(identity);
      if (!chat.joined) {
        if (!chat.channel && !claim.add.some((d) => d.user_id !== userId)) throw new ApiError(409, "no_devices");
        kind = "create";
        engine.create_group(id);
      } else if (!claim.add.length && !leaving.size) return;
      const packages = claim.add.map((d) => {
        const bytes = fromBase64(d.package);
        ownerOf(engine.package_owner(bytes), [d]);
        return bytes;
      });
      out = engine.commit(id, packages, [...leaving]);
      added = claim.add.map((d) => d.id);
      removed = [...leaving].map((identity) => identity.slice(identity.lastIndexOf(":") + 1));
    }
    const commit = toBase64(out.commit);
    const welcome = out.welcome ? toBase64(out.welcome) : null;
    const body = sign({ engine, device }, "commit", { conversation_id: id, epoch: chat.epoch, commit, welcome, group_info: toBase64(out.group_info), added, removed });
    await save({ ...records, [chatRecord(id)]: { ...chat, pending: { kind, commit } } });
    try {
      await api(`/conversations/${id}/commits`, { method: "POST", body });
    } catch (err) {
      if (err.code !== "stale_epoch" && err.code !== "devices_changed") throw err;
    }
  }

  return { sync, update };
}
