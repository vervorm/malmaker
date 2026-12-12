// Laatste vormbestand bewaren in de browser (IndexedDB), zodat herladen verder gaat waar je was.
const DB = 'malmaker', OS = 'bestanden';
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(OS);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(OS, mode), st = t.objectStore(OS);
    const r = fn(st);
    t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error);
  });
}
let chain = Promise.resolve();
// na elkaar uitvoeren: lezen-aanvullen-schrijven mag niet door elkaar lopen
export function saveLast(rec) {
  chain = chain.then(async () => {
    try { const old = (await loadLast()) || {}; await tx('readwrite', (st) => st.put({ ...old, ...rec }, 'laatste')); } catch {}
  });
  return chain;
}
export async function loadLast() {
  try { return await tx('readonly', (st) => st.get('laatste')); } catch { return null; }
}
