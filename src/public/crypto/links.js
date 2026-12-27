import { api } from "../live.js";
import { epochRecord, open, seal } from "./history.js";
import { rosterFrom } from "./roster.js";
import { fromBase64 } from "./vault.js";

const contextOf = (id, epoch) => `OrkaChat epoch link 1\n${id}\n${epoch}`;

export function openLinks({ vault, withEngine, sign }) {
  const walking = new Map();

  async function flush() {
    if (!(await vault.get("links"))?.length) return;
    await withEngine(async (ctx) => {
      for (const waiting of (await vault.get("links")) ?? []) {
        const [id, text] = waiting.split(":");
        const epoch = Number(text);
        const [current, previous] = await Promise.all([vault.get(epochRecord(id, epoch)), vault.get(epochRecord(id, epoch - 1))]);
        if (!current || !previous) continue;
        const data = await seal(fromBase64(current.key), contextOf(id, epoch), current.left ? { key: previous.key, devices: current.left, left: [] } : previous);
        try {
          await api(`/conversations/${id}/links`, { method: "POST", body: sign(ctx, "link", { conversation_id: id, epoch, data }) });
        } catch (err) {
          if (err.code !== "not_found") throw err;
        }
      }
      await ctx.save({ links: [] });
    });
  }

  async function unwrap(id, epoch, known, links) {
    const records = {};
    let at = epoch;
    let current = await vault.get(epochRecord(id, at));
    for (const link of links) {
      if (link.epoch !== at || known.has(at - 1)) break;
      try {
        current = await open(fromBase64(current.key), contextOf(id, at), link.data);
      } catch (err) {
        console.error("could not open an earlier message key:", err);
        break;
      }
      at--;
      records[epochRecord(id, at)] = current;
    }
    return { at, records };
  }

  async function walk(id, run) {
    try {
      await walkTo(id, run);
    } finally {
      walking.delete(id);
    }
  }

  async function walkTo(id, run) {
    const prefix = epochRecord(id, "");
    const known = new Set((await vault.list(prefix)).map((record) => Number(record.slice(prefix.length))));
    let at = Math.min(...[...known].filter((epoch) => epoch > run.target));
    while (Number.isFinite(at) && at > Math.max(run.target, 1)) {
      if (known.has(at - 1)) {
        at--;
        continue;
      }
      const { links } = await api(`/conversations/${id}/links?from=${at}`);
      const found = await unwrap(id, at, known, links);
      const names = Object.keys(found.records);
      if (names.length) {
        await withEngine(async ({ save }) => save({ ...found.records, ...(await rosterFrom(vault, id, Object.values(found.records))), backlog: [...((await vault.get("backlog")) ?? []), ...names] }));
        at = found.at;
      } else at = Math.max(...[...known].filter((epoch) => epoch < at));
    }
  }

  return {
    flush,

    restore(id, epoch) {
      const running = walking.get(id);
      if (running) {
        running.target = Math.min(running.target, epoch);
        return running.done;
      }
      const run = { target: epoch };
      walking.set(id, run);
      run.done = walk(id, run);
      return run.done;
    },
  };
}
