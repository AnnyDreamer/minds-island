// 用户对这个世界的定制选择（目前是每座岛挑了哪张图纸）。
// 数据很小又要同步读，用 localStorage 就够 —— 不去动 IndexedDB 的版本，
// 那边存的是记忆和媒体 Blob，升级版本的风险没必要冒。
//
// 隐私模式下 localStorage 会直接抛异常，所以全程 try/catch，
// 拿不到就退到内存：这一次还能正常挑图纸，只是刷新后回到默认。
const KEY = 'mind-islands.prefs';

let cache = null;

function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch (e) {
    console.warn('[心灵岛屿] 读不到本地偏好，这次的选择只留在内存里。', e);
    cache = {};
  }
  if (!cache.blueprints) cache.blueprints = {};
  if (!cache.terrains) cache.terrains = {};
  return cache;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch (e) {
    console.warn('[心灵岛屿] 偏好存不进本地。', e);
  }
}

/** 这座岛选的图纸；没挑过返回 null，由 blueprintFor() 回退到默认那张 */
export function getBlueprint(islandId) {
  return load().blueprints[islandId] || null;
}

export function setBlueprint(islandId, bpId) {
  load().blueprints[islandId] = bpId;
  save();
}

export function allBlueprints() {
  return { ...load().blueprints };
}

/** 这座岛选的地貌；没挑过返回 null，由 terrainFor() 回退到草原 */
export function getTerrain(islandId) {
  return load().terrains[islandId] || null;
}

export function setTerrain(islandId, tid) {
  load().terrains[islandId] = tid;
  save();
}

/**
 * 上一次记下这一刻时选的岛和情绪配比。
 * 速记条不问这两样，直接沿用 —— 人连着记的几条，往往落在同一座岛、
 * 带着相近的情绪；每次都从「家庭岛 + 乐乐 100%」重来才是反直觉的那一个。
 */
export function getLastPick() {
  const p = load().lastPick;
  return p && p.islandId ? p : null;
}

export function setLastPick(islandId, emotions) {
  load().lastPick = { islandId, emotions };
  save();
}

/** 这个世界自己长出来的岛（不是 config.js 里内置那五座） */
export function getIslands() {
  const list = load().islands;
  return Array.isArray(list) ? list : [];
}

export function saveIsland(def) {
  const list = getIslands();
  if (list.some(d => d.id === def.id)) return;
  list.push(def);
  load().islands = list;
  save();
}
