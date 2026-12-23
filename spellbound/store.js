// The whole library is one record in IndexedDB on this device.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('spellbound', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
let db;
export async function load() {
  db = await open();
  return new Promise((ok, no) => {
    const r = db.transaction('kv').objectStore('kv').get('state');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
export function save(state) {
  return new Promise((ok, no) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(state, 'state');
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
