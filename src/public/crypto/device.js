import { api } from "../live.js";
import init, { Engine } from "./engine.js";
import { fromBase64, openVault, toBase64 } from "./vault.js";

const DAY = 24 * 60 * 60 * 1000;
const PACKAGE_LIFETIME = 80 * DAY;
const RENEW_BEFORE = 40 * DAY;
const PACKAGES = 20;
const PACKAGES_LOW = 10;

const encoder = new TextEncoder();

export async function openDevice(userId) {
  const [vault] = await Promise.all([openVault(`orkachat-${userId}`), init()]);
  let loaded = null;

  const identityOf = (deviceId) => `${userId}:${deviceId}`;

  async function store(device, engine, records) {
    const next = { ...device, version: device.version + 1 };
    await vault.put({ ...records, device: next, state: toBase64(engine.state()) });
    loaded = { device: next, engine };
  }

  async function load() {
    const device = await vault.get("device");
    if (!device) {
      const id = crypto.randomUUID();
      const engine = Engine.create(identityOf(id));
      await store({ id, public_key: toBase64(engine.public_key()), version: 0 }, engine, {});
    } else if (loaded?.device.version !== device.version) {
      loaded?.engine.free();
      loaded = null;
      const state = fromBase64(await vault.get("state"));
      loaded = { device, engine: Engine.restore(identityOf(device.id), fromBase64(device.public_key), state) };
    }
    return loaded;
  }

  function withEngine(work) {
    return navigator.locks.request(`orkachat-crypto-${userId}`, async () => {
      try {
        const { device, engine } = await load();
        return await work({ device, engine, save: (records = {}) => store(loaded.device, engine, records) });
      } catch (err) {
        loaded = null;
        throw err;
      }
    });
  }

  await withEngine(async ({ device, engine, save }) => {
    const publish = (packages) => api("/devices", { method: "POST", body: { id: device.id, public_key: device.public_key, packages } });
    const make = (last_resort) => ({ data: toBase64(engine.key_package(last_resort)), last_resort, expires_at: Date.now() + PACKAGE_LIFETIME });
    const stock = await publish([]);
    const packages = [];
    if (stock.available < PACKAGES_LOW) for (let i = stock.available; i < PACKAGES; i++) packages.push(make(false));
    if ((stock.last_resort_expires_at ?? 0) < Date.now() + RENEW_BEFORE) packages.push(make(true));
    if (!packages.length) return;
    await save();
    await publish(packages);
  });

  function sign({ device, engine }, action, value) {
    const payload = JSON.stringify(value);
    return { device_id: device.id, payload, signature: toBase64(engine.sign(encoder.encode(`OrkaChat ${action} 1\n${userId}\n${payload}`))) };
  }

  return {
    vault,
    withEngine,
    sign,
    deviceId: loaded.device.id,
    remove: (target) => withEngine((ctx) => api("/devices/remove", { method: "POST", body: sign(ctx, "remove", { target }) })),
  };
}
