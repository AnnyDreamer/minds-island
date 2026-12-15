// IndexedDB：元数据 + 原始媒体 Blob 都存在本地，刷新不丢。
// 拿不到数据库时（比如用 file:// 直接打开、或浏览器禁了站点数据）
// 退到内存，页面照常能玩，只是刷新后清零。
const DB_NAME = 'mind-islands';
const DB_VER = 1;
const STORE = 'moments';

// 桌面版的另一扇窗口只接收变更通知，记录仍从本地数据库读取。
const changes = globalThis.location?.protocol === 'islands:'
  ? new BroadcastChannel('mind-islands:changes') : null;
const mem = new Map();
let dbPromise = null;
let degraded = false;

export const isDegraded = () => degraded;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VER); }
    catch (e) { reject(e); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: 'id' });
        s.createIndex('islandId', 'islandId');
        s.createIndex('createdAt', 'createdAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  }).catch(err => {
    degraded = true;
    console.warn('[心灵岛屿] 本地数据库不可用，这次的记录只留在内存里。', err);
    return null;
  });
  return dbPromise;
}

async function withStore(mode, fn) {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let out;
    try { out = fn(store); } catch (e) { reject(e); return; }
    t.oncomplete = () => {
      if (mode === 'readwrite') changes?.postMessage('changed');
      resolve(out && 'result' in out ? out.result : out);
    };
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }).catch(err => {
    degraded = true;
    console.warn('[心灵岛屿] 写本地数据库失败，改用内存。', err);
    return null;
  });
}

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export async function listMoments() {
  const rows = await withStore('readonly', s => s.getAll());
  const src = rows || [...mem.values()];
  return src.sort((a, b) => a.createdAt - b.createdAt);
}

export async function addMoment(m) {
  const ok = await withStore('readwrite', s => s.put(m));
  if (ok === null) mem.set(m.id, m);
  return m;
}

export async function removeMoment(id) {
  const ok = await withStore('readwrite', s => s.delete(id));
  if (ok === null) mem.delete(id);
}

export async function clearAll() {
  const ok = await withStore('readwrite', s => s.clear());
  if (ok === null) mem.clear();
}
