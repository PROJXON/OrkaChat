const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBase64(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });

async function wrappingKey(db) {
  const fresh = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const tx = db.transaction("keys", "readwrite");
  const ended = finished(tx);
  const store = tx.objectStore("keys");
  const existing = await done(store.get("wrap"));
  if (!existing) store.put(fresh, "wrap");
  await ended;
  return existing ?? fresh;
}

export async function openVault(name, onClosed) {
  const opening = indexedDB.open(name, 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore("keys");
    opening.result.createObjectStore("records");
  };
  const db = await done(opening);
  db.onversionchange = () => {
    db.close();
    onClosed?.();
  };
  const key = await wrappingKey(db);

  return {
    async get(id) {
      const record = await done(db.transaction("records").objectStore("records").get(id));
      if (!record) return null;
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: record.iv, additionalData: encoder.encode(id) }, key, record.data);
      return JSON.parse(decoder.decode(plain));
    },

    list: (prefix) => done(db.transaction("records").objectStore("records").getAllKeys(IDBKeyRange.bound(prefix, `${prefix}\uffff`))),

    async drop(...prefixes) {
      const tx = db.transaction("records", "readwrite");
      const ended = finished(tx);
      for (const prefix of prefixes) tx.objectStore("records").delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
      await ended;
    },

    async put(records) {
      const sealed = await Promise.all(
        Object.entries(records).map(async ([id, value]) => {
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(id) }, key, encoder.encode(JSON.stringify(value)));
          return [id, { iv, data }];
        }),
      );
      const tx = db.transaction("records", "readwrite", { durability: "strict" });
      const ended = finished(tx);
      for (const [id, record] of sealed) tx.objectStore("records").put(record, id);
      await ended;
    },
  };
}
