import * as THREE from 'three';
import { ISLANDS, EMOTIONS, ISLAND_MAP, WORLD,
         registerIsland, ISLAND_PALETTE, isBuiltin } from './config.js';
import { listMoments, addMoment, removeMoment, uid, isDegraded } from './store.js';
import { fileToMoment, textThumb } from './media.js';
import { createWorld } from './world/scene.js';
import { Island } from './world/island.js';
import { BLUEPRINTS, BLUEPRINT_MAP, STAGE_AT, blueprintFor, stageFor } from './world/buildings.js';
import { renderGallery } from './world/gallery.js';
import { Bridges } from './world/bridges.js';
import { TERRAINS, terrainFor } from './world/terrains.js';
import { seasonAt } from './world/seasons.js';
import { Courier } from './world/courier.js';
import { classify, hasKey, getConfig, setConfig,
         PROVIDERS, providerById, NEW_ISLAND } from './ai.js';
import { getBlueprint, setBlueprint as savePref,
         getTerrain, setTerrain as saveTerrain,
         getLastPick, setLastPick,
         getIslands as savedIslands, saveIsland } from './prefs.js';
import { createOrb } from './world/memory.js';
import { toWeights, weightsOf, normalize, dominant, parts, mixHex,
         withAdded, withRemoved } from './emotions.js';

const $ = s => document.querySelector(s);
const world = createWorld($('#stage'));

// ── 造岛 ───────────────────────────────────────────────
// 上次长出来的岛先认回来，再一起造 —— 它们和内置那五座之后就没有区别了
savedIslands().forEach(registerIsland);

const islands = new Map();
ISLANDS.forEach((def, i) => {
  const isl = new Island({ ...def, blueprint: getBlueprint(def.id), terrain: getTerrain(def.id) }, i, ISLANDS.length);
  isl.halo.raycast = isl.label.raycast = () => {};
  world.scene.add(isl.group);
  islands.set(def.id, isl);
});

let moments = [];

// ── 岛与岛之间的光桥：两座岛都攒够记忆才浮现 ──────────
const bridges = new Bridges(islands);
world.scene.add(bridges.group);
let bridgeReady = false;      // 开局already架好的那些不弹提示
bridges.onLink = (a, b, spec) => {
  if (!bridgeReady || playing || timeT < 0.999) return;
  toast(`${spec.emoji} ${ISLAND_MAP[a].name} 和 ${ISLAND_MAP[b].name} 之间通了${spec.name}`);
};

// 记忆先到总部，认出归属再飞向那座岛
const courier = new Courier(world.scene);

// ── 相机漫游 ───────────────────────────────────────────
let fly = null;

/** 把半径 need 的东西完整装进画面所需的距离 —— 竖屏水平视野窄，这里是关键 */
function fitDistance(need) {
  const cam = world.camera;
  const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
  return need / (tan * Math.min(1, cam.aspect));
}

/** 全景机位：随窗口比例变，竖屏会更高更远 */
function overviewShot() {
  const d = fitDistance(33) * 1.03;
  const pitch = world.camera.aspect < 0.8 ? 0.60 : 0.40;
  return {
    pos: new THREE.Vector3(0, d * Math.sin(pitch), d * Math.cos(pitch)),
    tgt: new THREE.Vector3(0, 0, 0),
  };
}

function flyTo(pos, tgt, dur = 1.15) {
  fly = {
    fromP: world.camera.position.clone(), toP: pos.clone(),
    fromT: world.controls.target.clone(), toT: tgt.clone(),
    t: 0, dur,
  };
}
function focusIsland(isl) {
  const p = isl.group.position;
  const dir = new THREE.Vector3(p.x, 0, p.z).normalize();
  const s = isl.landTarget;                  // 岛长大了，机位就退远一点
  const narrow = world.camera.aspect < 0.8;
  const d = Math.max(9, fitDistance(4.7 * s) * 1.12);
  const pitch = narrow ? 0.40 : 0.45;
  const flat = d * Math.cos(pitch);
  flyTo(
    new THREE.Vector3(p.x + dir.x * flat, p.y + d * Math.sin(pitch), p.z + dir.z * flat),
    new THREE.Vector3(p.x, p.y + (narrow ? 0.5 : 1.2) * s, p.z)
  );
}
let focusedId = null;

/** 窄到装不下一圈岛的屏幕（手机竖屏） */
const isNarrow = () => world.camera.aspect < 0.8 || innerWidth < 640;

/** 进入某座岛的专注模式：其余岛屿和总部让路，可以绕着它转一圈 */
function enterFocus(id) {
  const isl = islands.get(id);
  if (!isl) return;
  focusedId = id;
  for (const [k, o] of islands) o.setDim(k !== id);
  world.hq.userData.dim = true;
  focusIsland(isl);
  markActive(id);
  $('#btn-reset').textContent = '退出';
  $('#btn-blueprint').hidden = false;
  $('#hint').textContent = '点击记忆球打开 · N 记一句 / V 说一句 · 右上角「图纸」换它长成什么样 · Esc 退出';
}

function exitFocus() {
  focusedId = null;
  for (const o of islands.values()) o.setDim(false);
  world.hq.userData.dim = false;
  const o = overviewShot();
  flyTo(o.pos, o.tgt);
  markActive(null);
  $('#btn-reset').textContent = '全景';
  $('#btn-blueprint').hidden = true;
  $('#hint').textContent = '拖拽旋转 · 滚轮缩放 · 点击岛屿单独查看 · 点击记忆球打开 · N 记一句 / V 说一句';
}

$('#btn-reset').onclick = exitFocus;

// ── 净屏：藏起所有 HUD，只留画面，方便截图和录屏 ────────
// 退出的按钮本身留在右上角，只是全透明 —— 画面里看不见，鼠标挪过去就显形
let cleanMode = false;
function setClean(on) {
  cleanMode = on;
  document.body.classList.toggle('clean', on);
  $('#btn-clean').textContent = on ? '退出净屏' : '净屏';
  $('#btn-clean').title = on
    ? '退出净屏（Esc 或 H）'
    : '藏起所有界面，方便截图录像（Esc 或 H 退出）';
  if (on) {
    closeModals();
    toast('净屏 · Esc 或 H 退出，鼠标移到右上角也行', 1500);
  }
}
$('#btn-clean').onclick = () => setClean(!cleanMode);

// 转屏或改窗口后，重新取景
world.onResize(() => {
  if (focusedId) focusIsland(islands.get(focusedId));
  else { const o = overviewShot(); flyTo(o.pos, o.tgt, 0.35); }
});

world.onTick((t, dt) => {
  for (const isl of islands.values()) isl.update(t, dt, world.camera);
  courier.update(t, dt, world.camera);
  bridges.update(t, dt);   // 端点贴着岛缘，所以得排在岛屿更新之后

  // 专注时锁住这座岛：它上下浮动，镜头跟着浮，不然绕圈会飘
  if (focusedId && !fly) {
    const isl = islands.get(focusedId);
    const want = isl.group.position.y + 1.2 * isl.landTarget;
    const dy = want - world.controls.target.y;
    if (Math.abs(dy) > 1e-4) {
      world.controls.target.y += dy;
      world.camera.position.y += dy;
    }
  }

  if (fly) {
    fly.t = Math.min(1, fly.t + dt / fly.dur);
    const k = 1 - Math.pow(1 - fly.t, 3);
    world.camera.position.lerpVectors(fly.fromP, fly.toP, k);
    world.controls.target.lerpVectors(fly.fromT, fly.toT, k);
    if (fly.t >= 1) fly = null;
  }
});

// ── 点击拾取 ───────────────────────────────────────────
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let downAt = null;

$('#stage').addEventListener('pointerdown', e => { downAt = { x: e.clientX, y: e.clientY }; });
$('#stage').addEventListener('pointerup', e => {
  if (!downAt || recording) return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
  downAt = null;
  if (moved > 6) return; // 拖动视角，不算点击

  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, world.camera);
  const hits = ray.intersectObjects([...islands.values()].map(i => i.group), true);
  if (!hits.length) return;

  const obj = hits[0].object;
  if (obj.userData.momentId) { openMoment(obj.userData.momentId); return; }

  let n = obj;
  while (n && !n.userData.island) n = n.parent;
  if (n) enterFocus(n.userData.island.def.id);
});

// ── 渲染一座岛的记忆球 ─────────────────────────────────
function renderIsland(id, animateLast = false) {
  const isl = islands.get(id);
  const mine = moments.filter(m => m.islandId === id);
  isl.clearOrbs();
  mine.forEach((m, i) => isl.attach(createOrb(m), i));
  if (!animateLast) isl.orbs.forEach(o => { o.userData.orbit.born = -99; o.scale.setScalar(1); });
  isl.refresh(mine);
}

function renderAll() {
  for (const id of islands.keys()) renderIsland(id);
  paintHUD();
  paintTimeline();
}

// ── HUD ────────────────────────────────────────────────
function paintHUD() {
  const nb = bridges.recount();
  $('#stat').textContent =
    `${moments.length} 个瞬间 · ${ISLANDS.length} 座岛屿` + (nb ? ` · ${nb} 条路` : '');
  $('#hud-islands').innerHTML = ISLANDS.map(d => {
    const n = moments.filter(m => m.islandId === d.id).length;
    return `<button class="isl" data-id="${d.id}" style="color:${d.color}">
      <span class="swatch"></span>
      <span><span class="nm">${d.emoji} ${d.name}</span><br><span class="ct">${n ? n + ' 个瞬间' : d.motto}</span></span>
    </button>`;
  }).join('');
  $('#hud-islands').querySelectorAll('.isl').forEach(b => {
    b.onclick = () => enterFocus(b.dataset.id);
  });
}
function markActive(id) {
  $('#hud-islands').querySelectorAll('.isl').forEach(b => b.classList.toggle('on', b.dataset.id === id));
}


// ── 图纸图鉴 ───────────────────────────────────────────
// 挑这座岛最后要长成什么样。选中即生效，岛上立刻按当前记忆数改到对应那一阶。

function bpCard(bp, n, chosenId) {
  const st = stageFor(n);
  const next = STAGE_AT[st + 1];
  const steps = bp.stages.map((s, k) => `
    <span class="bp-step${k <= st ? ' reached' : ''}${k === st ? ' now' : ''}" title="${STAGE_AT[k]} 个瞬间：${s.name}">
      <i><img data-bp="${bp.id}" data-k="${k}" alt="" hidden></i><u>${s.name}</u>
    </span>`).join('');
  const now = next === undefined
    ? `已经长到头了 —— <b>${bp.stages[st].name}</b>`
    : `现在是<b>${bp.stages[st].name}</b> · 再 <b>${next - n}</b> 个瞬间长成${bp.stages[st + 1].name}`;
  return `<button class="bp${bp.id === chosenId ? ' on' : ''}" data-bp="${bp.id}">
    <span class="bp-hero"><img data-bp="${bp.id}" data-k="3" alt="" hidden><span class="ph">${bp.emoji}</span></span>
    <span class="bp-name">${bp.emoji} ${bp.name}</span>
    <span class="bp-tag">${bp.tag}</span>
    <span class="bp-steps">${steps}</span>
    <span class="bp-now">${now}</span>
  </button>`;
}

/** 缩略图是现渲的，渲好一张就填一张 —— 面板先开，图后到 */
function fillThumb(bpId, k, url) {
  for (const img of $('#g-grid').querySelectorAll(`img[data-bp="${bpId}"][data-k="${k}"]`)) {
    img.src = url;
    img.hidden = false;
    const ph = img.parentElement.parentElement.querySelector('.ph');
    if (ph) ph.style.display = 'none';
  }
}

function paintGallery() {
  if (!focusedId) return;
  const def = ISLAND_MAP[focusedId];
  const isl = islands.get(focusedId);
  const n = moments.filter(m => m.islandId === focusedId).length;
  const chosen = blueprintFor(focusedId, isl.blueprintId).id;

  $('#g-title').textContent = `${def.emoji} ${def.name} 的图纸`;
  paintTerrains(terrainFor(isl.terrainId).id);
  $('#g-grid').innerHTML = BLUEPRINTS.map(bp => bpCard(bp, n, chosen)).join('');
  for (const b of $('#g-grid').querySelectorAll('.bp')) {
    b.onclick = () => chooseBlueprint(b.dataset.bp);
  }
  // 已经渲过的立刻回填，没渲过的逐张补上
  renderGallery(fillThumb);
}

function paintTerrains(cur) {
  $('#g-terrain').innerHTML = TERRAINS.map(t => `
    <button class="tr${t.id === cur ? ' on' : ''}" data-tr="${t.id}" title="${t.tag}">
      <span class="tr-em">${t.emoji}</span>
      <span class="tr-nm">${t.name}</span>
      <span class="tr-tag">${t.tag}</span>
    </button>`).join('');
  for (const b of $('#g-terrain').querySelectorAll('.tr'))
    b.onclick = () => chooseTerrain(b.dataset.tr);
}

/**
 * 换地貌：地表、岩体、草木的颜色和形态全变了，没法像换图纸那样局部重来，
 * 所以整座岛拆了重建。地形种子是定死的，重建出来还是同一座岛的轮廓。
 */
function chooseTerrain(tid) {
  const id = focusedId;
  if (!id) return;
  const old = islands.get(id);
  if (terrainFor(old.terrainId).id === tid) return;

  saveTerrain(id, tid);
  const i = ISLANDS.findIndex(d => d.id === id);
  old.dispose();
  const isl = new Island(
    { ...ISLANDS[i], blueprint: getBlueprint(id), terrain: tid }, i, ISLANDS.length);
  isl.halo.raycast = isl.label.raycast = () => {};
  world.scene.add(isl.group);
  islands.set(id, isl);

  renderIsland(id);
  if (moments.length) applyTime(timeT);        // 时间轴停在哪，重建完还停在哪
  for (const [k, o] of islands) o.setDim(k !== id);
  focusIsland(isl);
  isl.pulse();
  paintGallery();
  toast(`${ISLAND_MAP[id].name}换成「${terrainFor(tid).name}」`);
}

function chooseBlueprint(bpId) {
  const isl = islands.get(focusedId);
  if (!isl || !isl.setBlueprint(bpId)) return;
  savePref(focusedId, bpId);
  paintGallery();
  toast(`${ISLAND_MAP[focusedId].name}改用「${BLUEPRINT_MAP[bpId].name}」图纸`);
}

$('#btn-blueprint').onclick = () => {
  if (!focusedId) return;
  paintGallery();
  openModal('#modal-gallery');
};

let toastTimer;
function toast(msg, ms = 2200) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ── 新增瞬间 ───────────────────────────────────────────
// editingId 不为空时，这张表单改的是一颗已经在岛上的球。
const lastPick = getLastPick();
let form = {
  editingId: null,
  auto: true,        // 归属交给它自己认；点岛胶囊指定一座就关掉

  islandId: lastPick?.islandId && ISLAND_MAP[lastPick.islandId] ? lastPick.islandId : ISLANDS[0].id,
  emotions: lastPick?.emotions ? normalize(lastPick.emotions) : { joy: 1 },
  file: null,
};

function buildPills() {
  $('#pick-island').innerHTML = ISLANDS.map(d =>
    `<button class="pill" data-v="${d.id}" style="color:${d.color}"><span>${d.emoji} ${d.name}</span></button>`).join('');
  $('#pick-emotion').innerHTML = EMOTIONS.map(e =>
    `<button class="pill" data-v="${e.id}" style="color:${e.color}"><span>${e.name}</span><b class="pct"></b></button>`).join('');

  syncPills = bindPills('#pick-island', v => form.islandId = v, () => form.islandId);

  // 情绪是可以叠加的：再点一下就把这种情绪也掺进来，点已选中的取消掉
  $('#pick-emotion').querySelectorAll('.pill').forEach(p => {
    p.onclick = () => {
      const id = p.dataset.v;
      form.emotions = form.emotions[id] ? withRemoved(form.emotions, id) : withAdded(form.emotions, id);
      paintEmotions();
    };
  });
  bindWeightDrag();
  paintEmotions();
}
let syncPills = () => {};
function bindPills(sel, set, get) {
  const root = $(sel);
  const sync = () => root.querySelectorAll('.pill').forEach(p => p.classList.toggle('on', p.dataset.v === get()));
  root.querySelectorAll('.pill').forEach(p => { p.onclick = () => { set(p.dataset.v); sync(); }; });
  sync();
  return sync;
}

// ── 情绪配比 ───────────────────────────────────────────
// 选中两种以上情绪时，下面出现一条按权重分段的色条，拖动分界就能调比例。
// 这条色条画出来的就是记忆球外壳待会儿的样子。
const EMO_MIN = 0.08;   // 一段最窄留这么多，不然手柄会叠在一起抓不住

function paintEmotions() {
  const w = form.emotions;
  const ps = parts(w);

  $('#pick-emotion').querySelectorAll('.pill').forEach(p => {
    const v = w[p.dataset.v];
    p.classList.toggle('on', !!v);
    p.querySelector('.pct').textContent = v && ps.length > 1 ? `${Math.round(v * 100)}%` : '';
  });

  const bar = $('#emo-bar');
  bar.hidden = ps.length < 2;
  if (bar.hidden) { bar.innerHTML = ''; return; }

  let cum = 0;
  bar.innerHTML = ps.map((p, i) => {
    const left = cum * 100;
    cum += p.weight;
    const seg = `<i class="emo-seg" style="left:${left}%;width:${p.weight * 100}%;background:${p.color}">` +
                `<em>${p.name}</em></i>`;
    // 最后一段右边就是色条尽头，没有可拖的分界
    const grip = i < ps.length - 1
      ? `<b class="emo-grip" style="left:${cum * 100}%" data-i="${i}"></b>` : '';
    return seg + grip;
  }).join('');
}

function bindWeightDrag() {
  const bar = $('#emo-bar');
  let drag = null;

  bar.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.emo-grip');
    if (!grip) return;
    drag = { i: +grip.dataset.i, ids: parts(form.emotions).map(p => p.id) };
    bar.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  bar.addEventListener('pointermove', e => {
    if (!drag) return;
    const r = bar.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));

    // 用「累计边界」来算：拖的是第 i 条分界，只改它两边那两段，
    // 其余段的宽度一点都不动 —— 直接改权重的话会牵连所有段。
    const w = form.emotions, ids = drag.ids;
    const cum = [];
    let acc = 0;
    for (const id of ids) { acc += w[id]; cum.push(acc); }

    const lo = (drag.i > 0 ? cum[drag.i - 1] : 0) + EMO_MIN;
    const hi = cum[drag.i + 1] - EMO_MIN;
    if (lo > hi) return;
    cum[drag.i] = Math.min(hi, Math.max(lo, x));

    const next = {};
    let prev = 0;
    ids.forEach((id, k) => { next[id] = cum[k] - prev; prev = cum[k]; });
    form.emotions = normalize(next);
    paintEmotions();
  });

  const end = e => { if (drag) { bar.releasePointerCapture(e.pointerId); drag = null; } };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
}

// 「＋」不再直接掀起整张表单：先展开速记条，一句话就够的时候不用填六个字段
$('#btn-add').onclick = () => openQuick();

const today = () => new Date().toISOString().slice(0, 10);

/**
 * 打开完整表单。不给参数就是新增（岛和情绪沿用上次），
 * 给一条已有的记忆就是改它 —— 两种情况共用同一张表单和同一条保存路径。
 */
function openAdd(m = null, seed = null) {
  form.editingId = m?.id || null;
  form.islandId = m?.islandId || focusedId || form.islandId;
  form.emotions = m ? weightsOf(m) : normalize(form.emotions);
  form.file = m?.blob ? { kind: m.kind, mime: m.mime, blob: m.blob, thumb: m.thumb } : null;

  $('#add-title').textContent = m ? '改一改这一刻' : '记下这一刻';
  $('#btn-save').textContent = m ? '保存修改' : '点亮岛屿';
  $('#in-title').value = m?.title === '无题的一刻' ? '' : (m?.title || seed?.title || '');
  $('#in-text').value = m?.text || seed?.text || '';
  $('#in-date').value = m?.date || today();

  if (form.file) {
    $('#prev-img').src = form.file.thumb;
    drop.querySelector('.drop-empty').hidden = true;
    drop.querySelector('.drop-preview').hidden = false;
  } else {
    clearFile();
  }
  syncPills();
  paintEmotions();
  openModal('#modal-add');
  setTimeout(() => $('#in-title').focus(), 60);
}

// 文件选择 / 拖拽
const drop = $('#drop'), fileInput = $('#in-file');
drop.onclick = e => { if (e.target.id !== 'btn-clear-file') fileInput.click(); };
fileInput.onchange = () => fileInput.files[0] && takeFile(fileInput.files[0]);
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) takeFile(f); });
$('#btn-clear-file').onclick = e => { e.stopPropagation(); clearFile(); };

async function takeFile(file) {
  if (!/^(image|video)\//.test(file.type)) return toast('只支持图片或视频');
  if (file.size > 220 * 1024 * 1024) return toast('文件太大了（>220MB）');
  toast('正在读取…');
  try {
    form.file = await fileToMoment(file);
    $('#prev-img').src = form.file.thumb;
    drop.querySelector('.drop-empty').hidden = true;
    drop.querySelector('.drop-preview').hidden = false;
  } catch (err) {
    console.error(err);
    toast('这个文件读不出来，换一个试试');
  }
}
function clearFile() {
  form.file = null;
  fileInput.value = '';
  drop.querySelector('.drop-empty').hidden = false;
  drop.querySelector('.drop-preview').hidden = true;
}

$('#btn-save').onclick = async () => {
  const title = $('#in-title').value.trim();
  const text = $('#in-text').value.trim();
  const file = form.file;
  if (!title && !text && !file) return toast('至少写点什么，或放一张图');

  const prev = form.editingId ? moments.find(x => x.id === form.editingId) : null;
  await commitMoment(makeMoment({
    islandId: form.islandId, emotions: form.emotions,
    title, text, date: $('#in-date').value, file,
  }, prev), prev);

  closeModals();
  resetForm();
  toast(prev ? '改好了' : `${ISLAND_MAP[form.islandId].name} 被点亮了一点`);
};

/**
 * 把一份「表单的样子」变成一条能存的记忆。
 * 传了 base 就是在原地改：id、createdAt 都留着，那颗球还是那颗球。
 */
function makeMoment({ islandId, emotions, title, text, date, file }, base = null) {
  const w = normalize(emotions);
  const ps = parts(w);
  const t = title.trim();
  return {
    id: base?.id || uid(),
    islandId,
    emotions: w,
    emotion: dominant(w),   // 主情绪单独存一份，只读 emotion 的老代码照常能跑
    title: t || '无题的一刻',
    text: text.trim(),
    date: date || base?.date || today(),
    createdAt: base?.createdAt ?? Date.now(),
    kind: file ? file.kind : 'text',
    mime: file ? file.mime : '',
    blob: file ? file.blob : null,
    // 没有图的记忆，贴图是用文字和情绪色现画的，所以改了字就得重画
    thumb: file ? file.thumb
      : textThumb(text.trim(), t, ps[0].color, ps[ps.length - 1].color),
  };
}

/**
 * 世界长出一座新岛。
 *
 * ISLANDS / ISLAND_MAP 是活的引用，registerIsland 一 push，
 * 侧栏、图纸、桥、表单里的岛屿列表全都立刻看得见它 —— 不用一处处去通知。
 * 代价是环上多了一格，所有岛都得挪一格：位置只改目标，挪的动作 Island.update() 缓着做。
 */
function growIsland({ name, emoji, motto }) {
  const used = new Set(ISLANDS.map(d => d.color.toLowerCase()));
  const color = ISLAND_PALETTE.find(c => !used.has(c.toLowerCase())) || ISLAND_PALETTE[0];
  const def = { id: `isl-${uid()}`, name, emoji, color, motto, grown: true };

  registerIsland(def);
  saveIsland(def);

  const i = ISLANDS.length - 1;
  const isl = new Island({ ...def }, i, ISLANDS.length);
  isl.halo.raycast = isl.label.raycast = () => {};
  world.scene.add(isl.group);
  islands.set(def.id, isl);

  // 整圈重排：新来的挤进环里，其他岛让出一格
  let k = 0;
  for (const o of islands.values()) o.setSlot(k++, ISLANDS.length);

  bridges.addIsland(def.id);
  paintHUD();
  buildPills();
  return def;
}

/** 存下来，并让岛上那颗球跟着变。prev 有值就是改，没有就是新长一颗 */
async function commitMoment(m, prev = null, orb = null) {
  await addMoment(m);   // put 本身就是 upsert，改和加是同一条路
  setLastPick(m.islandId, m.emotions);
  flag.set('mind-islands:seeded', '1');

  if (prev) {
    const i = moments.findIndex(x => x.id === m.id);
    if (i >= 0) moments[i] = m; else moments.push(m);
    renderIsland(prev.islandId);
    if (m.islandId !== prev.islandId) renderIsland(m.islandId);   // 改岛了，两边都得重排
  } else {
    moments.push(m);
    const isl = islands.get(m.islandId);
    const mine = moments.filter(x => x.islandId === m.islandId);
    if (!orb) isl.attach(createOrb(m), mine.length - 1);   // 信使已经把球送到位了，别再造一颗
    isl.refresh(mine);
    isl.pulse();
  }

  paintHUD();
  stopPlay();
  timeT = 1;
  paintTimeline();
  if (focusedId !== m.islandId) enterFocus(m.islandId);
}

function resetForm() {
  form.editingId = null;
  form.file = null;
  $('#in-title').value = '';
  $('#in-text').value = '';
  clearFile();
  // 情绪配比故意不重置：连着记的几条往往情绪相近，省一次重调
}

// ── 速记：一句话一颗球 ─────────────────────────────────
// 完整表单问六件事，但绝大多数时候只有一句话要记。
// 岛和情绪沿用上次（或当前专注的那座岛），敲完回车球就落地了，
// 剩下的图、日期、情绪配比，事后点开那颗球再补。
const quick = {
  root: $('#quick'), input: $('#q-in'), island: $('#q-island'),
  emo: $('#q-emo'), dot: $('#q-emo .q-dot'), voice: $('#q-voice'),
  more: $('#q-more'), pop: $('#q-pop'),
};

const quickOpen = () => !quick.root.hidden;

function paintQuick() {
  const isl = ISLAND_MAP[form.islandId];
  const auto = form.auto && hasKey();
  // 交给它自己认的时候，胶囊上不写岛名 —— 写了就等于替它先答了
  quick.island.textContent = auto ? '✦ 自动归岛' : `${isl.emoji} ${isl.name}`;
  quick.island.style.color = auto ? 'var(--accent)' : isl.color;
  quick.island.title = auto
    ? '这一刻属于哪座岛，交给它自己认（点这里可以指定）'
    : '落到哪座岛';

  const ps = parts(form.emotions);
  quick.dot.style.background = mixHex(form.emotions);
  quick.dot.style.color = ps[0].color;          // 光晕跟着主情绪走
  quick.emo.title = `当时是什么情绪 · 现在是 ${ps.map(p => p.name).join(' + ')}`;
}

function openQuick() {
  if (focusedId) form.islandId = focusedId;     // 正看着哪座岛，就默认记给它
  $('#btn-add').hidden = true;
  quick.root.hidden = false;
  document.body.classList.add('quick');
  paintQuick();
  quick.input.focus();
}

function closeQuick() {
  if (listening) recog.stop();
  closePop();
  quick.root.hidden = true;
  $('#btn-add').hidden = false;
  document.body.classList.remove('quick');
}

/** 一句话拆成标题和正文：短句整句就是标题，长句在第一个停顿处断开 */
function splitQuick(s) {
  const chars = [...s];
  if (chars.length <= 16) return { title: s, text: '' };
  const m = s.match(/^([\s\S]{4,18}?)[，。！？；、,.!?;\n]/);
  return { title: m ? m[1] : chars.slice(0, 16).join(''), text: s };
}

// 正飞在半路、还没进 moments 的球，按岛计数
const flights = new Map();
/** 加减在途数，返回加之前的值 —— 正好是这颗球该坐的那一格 */
function inFlight(id, d = 0) {
  const n = flights.get(id) || 0;
  if (d) flights.set(id, Math.max(0, n + d));
  return n;
}

/**
 * 记一条。球先到中央总部浮着，认出它属于哪座岛，再飞过去。
 *
 * 没配 AI（或者你自己指定了岛）就当场定归属，球只是不在总部停留 ——
 * 「记忆先进总部再分到岛上」本来就是这个世界的设定，不是给 AI 加的动画。
 */
async function quickSubmit() {
  if (listening) recog.stop();
  const raw = quick.input.value.trim();
  if (!raw) return closeQuick();
  quick.input.value = '';

  const auto = form.auto && hasKey();
  const { title, text } = splitQuick(raw);
  const guess = { islandId: form.islandId, emotions: form.emotions, title, text };

  // 先造球、先起飞。认出来之前它就在总部上空浮着
  const orb = createOrb(makeMoment({ ...guess, date: today(), file: null }));
  const job = courier.send(orb);
  if (auto) quick.island.textContent = '✦ 认一认…';

  let picked = guess;
  if (auto) {
    try {
      const out = await classify(raw);
      if (out) {
        let id = out.islandId;
        if (id === NEW_ISLAND && out.newIsland) {
          const born = growIsland(out.newIsland);
          id = born.id;
          toast(`这一刻哪座岛都装不下 —— ${born.emoji} ${born.name}升起来了`, 4200);
        } else if (id === NEW_ISLAND || !ISLAND_MAP[id]) {
          id = guess.islandId;      // 说要新岛却没起好名字：退回原来那座
        }
        picked = {
          islandId: id,
          emotions: out.emotions || guess.emotions,
          title: out.title || title,
          text,
        };
      }
    } catch (e) {
      console.warn('[心灵岛屿] 认不出来，先按上次那座放着。', e);
      toast(`${e.message || '认不出来'} —— 先放在${ISLAND_MAP[guess.islandId].name}`, 4200);
    }
  }

  const m = makeMoment({ ...picked, date: today(), file: null });
  const isl = islands.get(m.islandId);

  // 情绪被改过：飞过去的得是颜色对的那颗球
  const flying = picked.emotions === guess.emotions ? orb : courier.swap(job, createOrb(m));

  // 前一颗还在飞、还没入库时，座位得把在途的那些也数上，不然两颗球会叠在一格里
  const seat = moments.filter(x => x.islandId === m.islandId).length + inFlight(m.islandId, +1);

  // 认出来了才知道飞去哪。球飞的这一秒里镜头也跟过去
  enterFocus(m.islandId);
  job.flyTo(isl.group.position, () => {
    inFlight(m.islandId, -1);
    // 拾取命中的是里面那颗 core，两处的 id 都得对上，否则点了打不开
    flying.userData.momentId = m.id;
    if (flying.userData.pick) flying.userData.pick.userData.momentId = m.id;
    isl.attach(flying, seat);
    flying.userData.orbit.born = -99;   // 已经飞过来了，不用再演一次从天上掉下来
    commitMoment(m, null, flying).catch(e => console.error('[心灵岛屿] 存不下这一刻', e));
    toast(`${ISLAND_MAP[m.islandId].name} 被点亮了一点`);
  });

  form.islandId = m.islandId;
  form.emotions = picked.emotions;
  paintQuick();
}

/** 从速记条转进完整表单，已经打的字一起带过去 */
function quickMore() {
  const raw = quick.input.value.trim();
  quick.input.value = '';
  closeQuick();
  openAdd(null, raw ? splitQuick(raw) : null);
}

function closePop() { quick.pop.hidden = true; quick.pop.dataset.kind = ''; }

function openPop(kind) {
  if (!quick.pop.hidden && quick.pop.dataset.kind === kind) return closePop();
  quick.pop.dataset.kind = kind;
  quick.pop.hidden = false;
  quick.island.classList.toggle('on', kind === 'island');
  quick.emo.classList.toggle('on', kind === 'emotion');

  quick.pop.innerHTML = kind === 'island'
    ? (hasKey() ? pillHTML('__auto__', '✦ 让它自己认', 'var(--accent)', form.auto) : '') +
      ISLANDS.map(d => pillHTML(d.id, `${d.emoji} ${d.name}`, d.color, !form.auto && d.id === form.islandId)).join('') +
      (hasKey() ? '' : '<p class="q-note">想让它自己认岛，先在右上角「AI」里填一个 API key。</p>')
    : EMOTIONS.map(e => pillHTML(e.id, e.name, e.color, !!form.emotions[e.id])).join('') +
      '<p class="q-note">点一种就换成它；几种情绪化在一起要调配比，去 <b data-more>完整表单</b>。</p>';
}
const pillHTML = (v, label, color, on) =>
  `<button class="pill${on ? ' on' : ''}" data-v="${v}" style="color:${color}"><span>${label}</span></button>`;

quick.island.onclick = () => openPop('island');
quick.emo.onclick = () => openPop('emotion');
quick.more.onclick = quickMore;

quick.pop.onclick = e => {
  if (e.target.closest('[data-more]')) return quickMore();
  const b = e.target.closest('.pill');
  if (!b) return;
  if (quick.pop.dataset.kind === 'island') {
    if (b.dataset.v === '__auto__') {
      form.auto = true;
    } else {
      form.auto = false;
      form.islandId = b.dataset.v;
      if (focusedId) enterFocus(form.islandId);  // 已经在看某座岛，就顺手飞过去
    }
  } else {
    form.emotions = { [b.dataset.v]: 1 };
  }
  paintQuick();
  closePop();
  quick.input.focus();
};

quick.input.onkeydown = e => {
  if (e.key === 'Enter') { e.preventDefault(); quickSubmit(); }
};

// ── 语音速记：说一句，也是一颗球 ───────────────────────
// 打字是理性的，说话是带着情绪的 —— 记一刻这件事本来就更适合说出来。
//
// 默认走 Chrome 139+ 的本地识别（processLocally）：音频和转写都不出这台机器，
// 和「记忆存在本地」是同一条原则。本地包装不上才退到浏览器的在线识别，
// 退的时候一定要说出来 —— 这句话经过了谁，用户有权知道。
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const VOICE_LANG = document.documentElement.lang || 'zh-CN';
const SILENCE_MS = 4000;   // 说完停这么久就自动收工，不用再点一次

let recog = null, listening = false, silenceTimer = 0, voiceBase = '';

if (SR) quick.voice.hidden = false;   // Firefox 没有，就当没这个按钮

/** 本地语言包够不够用；不够就问一次要不要装，答案记下来不再问 */
async function wantLocal() {
  if (typeof SR.available !== 'function') return false;   // 老浏览器只有云端一条路
  try {
    let st = await SR.available({ langs: [VOICE_LANG], processLocally: true });
    if (st === 'available') return true;
    if (st === 'downloading') { toast('本地语音包还在下，这次先用在线识别'); return false; }
    if (st !== 'downloadable') return false;

    if (flag.get('mind-islands:voice-local') === 'no') return false;
    const ok = await ask({
      title: '把耳朵装在本机上',
      body: '装一个本地语音包，<b>约 60MB</b>。装完以后你说的话在这台机器上就地转成文字，' +
            '<b>音频不会发给任何人</b>。<br><br>' +
            '现在不装的话，这次会用浏览器自带的在线识别 —— 那条路音频要经过浏览器厂商的服务器。',
      yes: '装上', no: '这次先在线',
    });
    if (!ok) { flag.set('mind-islands:voice-local', 'no'); return false; }

    toast('正在装本地语音包，第一次要等一会儿…', 4000);
    return await SR.install({ langs: [VOICE_LANG], quality: 'dictation' });
  } catch (e) {
    console.warn('[心灵岛屿] 问不到本地语音包的状态，走在线识别。', e);
    return false;
  }
}

function armSilence() {
  clearTimeout(silenceTimer);
  silenceTimer = setTimeout(() => listening && recog.stop(), SILENCE_MS);
}

async function startVoice() {
  if (!SR || listening) return;
  const local = await wantLocal();

  recog = new SR();
  recog.lang = VOICE_LANG;
  recog.continuous = true;      // 说一整段不会被中途切断
  recog.interimResults = true;  // 边说边往输入框里落字
  if ('processLocally' in recog) recog.processLocally = local;

  // 接着已经打的字往下说，不覆盖
  voiceBase = quick.input.value ? quick.input.value.replace(/\s*$/, '') + ' ' : '';

  recog.onstart = () => {
    listening = true;
    quick.voice.classList.add('rec');
    quick.root.classList.add('listening');
    quick.input.placeholder = local ? '在听…（这台机器上就地转写）' : '在听…（在线识别）';
    armSilence();
  };

  recog.onresult = e => {
    // continuous 模式下 results 是累积的，整段重建最稳
    let done = '', saying = '';
    for (const r of e.results) (r.isFinal ? done += r[0].transcript : saying += r[0].transcript);
    quick.input.value = (voiceBase + done + saying).trim().slice(0, 80);
    armSilence();
  };

  recog.onerror = e => {
    const said = {
      'no-speech': '没听见声音',
      'not-allowed': '浏览器不让用麦克风，去地址栏左边的图标里放行',
      'service-not-allowed': '这个环境不给用语音识别',
      'audio-capture': '找不到麦克风',
      'network': '在线识别连不上网',
    }[e.error];
    if (said) toast(said);
    else if (e.error !== 'aborted') toast(`语音出错了：${e.error}`);
  };

  recog.onend = stopVoice;

  try { recog.start(); }
  catch (e) { console.warn('[心灵岛屿] 语音起不来。', e); stopVoice(); }
}

function stopVoice() {
  clearTimeout(silenceTimer);
  listening = false;
  quick.voice.classList.remove('rec');
  quick.root.classList.remove('listening');
  quick.input.placeholder = '一句话，回车就是一颗球…';
  // 说完把光标交回输入框：看一眼、改个错字，再回车
  if (quickOpen()) quick.input.focus();
}

const toggleVoice = () => (listening ? recog.stop() : startVoice());
quick.voice.onclick = toggleVoice;
// 点到速记条外面就收起来，但别把「＋」自己的点击也算进去
addEventListener('pointerdown', e => {
  if (!quickOpen() || quick.root.contains(e.target)) return;
  if (document.querySelector('.modal.open')) return;
  if (quick.input.value.trim()) return closePop();   // 打了一半的字不轻易丢
  closeQuick();
});

// ── 查看瞬间 ───────────────────────────────────────────
let viewingId = null, viewURL = null;

function openMoment(id) {
  const m = moments.find(x => x.id === id);
  if (!m) return;
  viewingId = id;

  const isl = ISLAND_MAP[m.islandId], ps = parts(weightsOf(m));
  typeInto($('#v-title'), m.title);
  $('#v-meta').innerHTML =
    `<span class="tag" style="color:${isl.color}">${isl.emoji} ${isl.name}</span>` +
    ps.map(p => `<span class="tag" style="color:${p.color}">${p.name}` +
      (ps.length > 1 ? ` ${Math.round(p.weight * 100)}%` : '') + `</span>`).join('') +
    `<span class="tag" style="color:var(--muted)">${m.date}</span>`;

  const body = $('#v-body');
  if (viewURL) { URL.revokeObjectURL(viewURL); viewURL = null; }

  if (m.blob) {
    viewURL = URL.createObjectURL(m.blob);
    body.innerHTML = m.kind === 'video'
      ? `<video src="${viewURL}" controls playsinline autoplay muted></video>`
      : `<img src="${viewURL}" alt="">`;
    if (m.text) body.insertAdjacentHTML('beforeend', `<p style="margin-top:14px">${escapeHTML(m.text)}</p>`);
  } else {
    body.innerHTML = `<p>${escapeHTML(m.text || '（只留下了一个标题）')}</p>`;
  }
  openModal('#modal-view');
}

// 「改一改」：把这颗球的现状原样铺回表单，改完还是这颗球
$('#btn-edit').onclick = () => {
  const m = moments.find(x => x.id === viewingId);
  if (!m) return;
  closeModals();
  openAdd(m);
};

$('#btn-delete').onclick = async () => {
  if (!viewingId) return;
  const m = moments.find(x => x.id === viewingId);
  await removeMoment(viewingId);
  moments = moments.filter(x => x.id !== viewingId);
  flag.set('mind-islands:seeded', '1');
  renderIsland(m.islandId);
  paintHUD();
  timeT = 1;
  paintTimeline();
  closeModals();
  toast('那段记忆被送走了');
};

function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ── 弹窗控制 ───────────────────────────────────────────

/**
 * 打字机：一个字一个字敲出来，后面跟着方块光标，敲完撤掉。
 * 标点后面多停一拍 —— 匀速打出来像机器，顿一下才像有人在敲。
 */
const typers = new WeakMap();
function typeInto(el, text, speed = 34) {
  clearInterval(typers.get(el));
  const chars = [...String(text)];
  el.textContent = '';
  el.classList.add('typing');

  let i = 0, wait = 0;
  const id = setInterval(() => {
    if (wait > 0) { wait--; return; }
    el.textContent += chars[i];
    if ('，。！？、；：… '.includes(chars[i])) wait = 3;
    if (++i >= chars.length) {
      clearInterval(id);
      typers.delete(el);
      el.classList.remove('typing');
    }
  }, speed);
  typers.set(el, id);
}

function openModal(sel) { $(sel).classList.add('open'); }
function closeModals() {
  document.querySelectorAll('.modal').forEach(m => m.classList.remove('open'));
  const v = $('#v-body').querySelector('video');
  if (v) v.pause();
  viewingId = null;
  answer(false);   // 关掉就等于「不了」：Esc、点外面、按 × 都算
}

/**
 * 问一句。
 *
 * 浏览器自带的 confirm 是个灰盒子，和这个世界一点关系都没有 ——
 * 而且它会把整个页面停住：球停在半空，星星不转了，像世界死了一下。
 * 换成自己的面板以后，问「要不要放九颗球进来」的时候，那九颗球就摆在上面浮着，
 * 你是在看着东西做决定，不是在读一行系统提示。
 *
 * 关掉即「不了」—— 所以 Promise 一定会落地，不会把调用方挂在那儿。
 */
let askResolve = null;
function answer(v) {
  const r = askResolve;
  askResolve = null;
  if (r) r(v);
}

function ask({ title, body, yes = '好', no = '不了', orbs = null }) {
  answer(false);                       // 上一问还挂着就先结掉，别串台
  typeInto($('#ask-title'), title);
  $('#ask-body').innerHTML = body;
  $('#ask-yes').textContent = yes;
  $('#ask-no').textContent = no;

  const box = $('#ask-orbs');
  box.hidden = !orbs || !orbs.length;
  box.innerHTML = orbs ? orbs.map(orbChip).join('') : '';

  openModal('#modal-ask');
  $('#ask-yes').focus();
  return new Promise(res => { askResolve = res; });
}

$('#ask-yes').onclick = () => { const r = askResolve; askResolve = null; closeModals(); r && r(true); };
$('#ask-no').onclick = closeModals;

/**
 * 一颗摆在纸上的记忆球。配色跟 3D 里那颗走同一套：
 * 一种情绪是纯色，几种情绪从上到下化开，主情绪在上 ——
 * 每种色只在自己权重区间的中点打一个 stop，边界自己糊开，
 * 硬分界会让球看着像色卡。和 world/memory.js 的 gradientTexture 是同一份算法。
 */
function orbChip(m, i) {
  const w = weightsOf(m);
  const ps = parts(w);
  let skin = ps[0].color;
  if (ps.length > 1) {
    const stops = [`${ps[0].color} 0%`];
    let cum = 0;
    for (const p of ps) {
      stops.push(`${p.color} ${Math.round(Math.min(1, cum + p.weight / 2) * 100)}%`);
      cum += p.weight;
    }
    stops.push(`${ps[ps.length - 1].color} 100%`);
    skin = `linear-gradient(180deg, ${stops.join(', ')})`;
  }
  const n = parseInt(mixHex(w).slice(1), 16);
  const halo = `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  return `<i class="orb" style="--skin:${skin}; --halo:${halo}; --i:${i}"` +
         ` title="${escapeHTML(m.title)}"><b>${escapeHTML(m.title)}</b></i>`;
}
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModals);
document.querySelectorAll('.modal').forEach(m => {
  m.addEventListener('pointerdown', e => { if (e.target === m) closeModals(); });
});
addEventListener('keydown', e => {
  const inField = e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]');
  const modalOpen = document.querySelector('.modal.open');

  if (e.key === 'Escape') {
    if (modalOpen) closeModals();
    else if (listening) recog.stop();       // 正在听：先停下来，别把说了一半的话也收走
    else if (quickOpen()) closeQuick();     // 速记条是有焦点的东西，先收它
    else if (cleanMode) setClean(false);    // 净屏排在专注模式前面：先还我界面，再谈退不退岛
    else if (focusedId) exitFocus();
    return;
  }
  // 表单里 Cmd/Ctrl + Enter 直接保存，不用把手挪回鼠标
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && modalOpen?.id === 'modal-add') {
    e.preventDefault();
    $('#btn-save').click();
    return;
  }
  if (inField || modalOpen) return;

  // N 唤起速记条，V 直接开口说，H 开关净屏
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openQuick(); }
  if ((e.key === 'v' || e.key === 'V') && SR) { e.preventDefault(); openQuick(); startVoice(); }
  if (e.key === 'h' || e.key === 'H') setClean(!cleanMode);
});

// ── 时间轴：按「事情发生的日期」回放整座世界的生长 ─────
const tl = {
  play: $('#tl-play'), track: $('#tl-track'), fill: $('#tl-fill'),
  knob: $('#tl-knob'), marks: $('#tl-marks'), date: $('#tl-date'),
  now: $('#tl-now'), root: $('#timeline'),
};
let timeT = 1;          // 0 = 最早的一刻，1 = 现在
let playing = false;
let playRAF = 0;

/** 记忆落在时间轴上的位置：优先用用户填的日期，缺失才退回录入时间 */
function momentTime(m) {
  const t = Date.parse(m.date);
  return Number.isNaN(t) ? m.createdAt : t;
}

function timeRange() {
  if (moments.length < 2) return null;
  let min = Infinity, max = -Infinity;
  for (const m of moments) {
    const t = momentTime(m);
    if (t < min) min = t;
    if (t > max) max = t;
  }
  return max > min ? { min, max } : null;
}

function fmtDate(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 各岛的记忆列表缓存：回放时每帧 filter 五次是白费力气 */
let byIsland = new Map();
function rebuildIndex() {
  byIsland = new Map();
  for (const d of ISLANDS) byIsland.set(d.id, moments.filter(m => m.islandId === d.id));
}

/** 把世界拨到 t（0..1）那一刻 */
/**
 * 换季。传时间轴当前停的那一刻，不传就是今天。
 * 回放的时候这个函数每帧都被调，所以按「哪一天」设闸 ——
 * 同一天算出来的季节一模一样，没必要重算 shader 的 uniform。
 */
// ── 荒：很久没去的岛，光会淡下去 ─────────────────────
// 这个世界到现在为止只会长、不会退，但心不是这样的 ——
// 很久不去的热爱会荒。荒不是惩罚：它只动颜色和光，草木一棵都不少，
// 而且一条新记忆就能让整座岛亮回来。
const WITHER_FROM = 30 * 864e5;    // 一个月没有新的，开始褪色
const WITHER_FULL = 120 * 864e5;   // 四个月，荒透

/** 截至 asOf 这一刻，这座岛荒了多少。空岛不算荒 —— 它还没开始 */
function witherOf(list, asOf) {
  if (!list || !list.length) return 0;
  let last = -Infinity;
  for (const m of list) { const t = momentTime(m); if (t > last) last = t; }
  const idle = asOf - last;
  return Math.max(0, Math.min(1, (idle - WITHER_FROM) / (WITHER_FULL - WITHER_FROM)));
}

/** 和季节一样跟着时间轴走：回放到那一天，那时荒着的岛就是荒的 */
function applyWither(asOf = Date.now()) {
  for (const isl of islands.values()) isl.setWither(witherOf(isl.moments, asOf));
}

let seasonDay = null, season = null;
function applySeason(t = Date.now()) {
  const day = Math.floor(t / 864e5);
  if (day !== seasonDay) {
    seasonDay = day;
    season = seasonAt(t, WORLD.southern);
  }
  return season;
}

function applyTime(t, animate = false) {
  timeT = Math.max(0, Math.min(1, t));
  const r = timeRange();
  // 记忆少到拉不出一条时间轴时，季节和荒照样得算 —— 只有一条五年前的记忆，那座岛也是荒的
  if (!r) { applySeason(); applyWither(); paintCounts(null); return; }
  const cut = r.min + (r.max - r.min) * timeT;

  // 时间轴的右端是「最后一条记忆的日期」，不是今天。
  // 但停在这一端时按钮写着「现在」—— 那就得是真的现在，
  // 否则最后一条记忆停在一月，你会永远看见冬天，也永远等不到岛荒。
  const asOf = timeT > 0.999 ? Math.max(cut, Date.now()) : cut;

  // 只有可见的球数真的变了，才去重算材质、成长度和 DOM。
  // 录制时这个函数每帧都被调，不设这道闸会明显掉帧。
  let dirty = false;
  for (const [id, isl] of islands) {
    const all = byIsland.get(id) || [];
    let count = 0;
    for (let i = 0; i < isl.orbs.length; i++) {
      const on = !!all[i] && momentTime(all[i]) <= cut;
      if (isl.orbs[i].visible !== on) isl.orbs[i].visible = on;
      if (on) count++;
    }
    if (isl._tlSeen !== count) {
      if (animate && isl._tlSeen !== undefined && count > isl._tlSeen) isl.pulse();
      isl._tlSeen = count;
      isl.refresh(all.slice(0, count));
      dirty = true;
    }
  }

  applySeason(asOf);
  applyWither(asOf);

  // 进度条是纯样式，每帧改无所谓；文字和计数只在变化时写
  tl.fill.style.width = `${timeT * 100}%`;
  tl.knob.style.left = `${timeT * 100}%`;
  const ds = fmtDate(asOf);
  const withSeason = `${ds} · ${season.name}`;   // 时间轴上带一个季节：日期之外，还知道那天冷不冷
  if (tl.date.textContent !== withSeason) tl.date.textContent = withSeason;
  if (dirty) paintCounts(timeT < 0.999 ? ds : null);
}

/**
 * 荒了的岛在侧栏说的话。说「上一次是三个月前」，不说「三个月没记了」——
 * 前者是陈述，后者是指责。这个装置不该让人有负罪感。
 */
function sinceLast(list) {
  let last = -Infinity;
  for (const m of list) { const t = momentTime(m); if (t > last) last = t; }
  const days = Math.floor((Date.now() - last) / 864e5);
  if (days >= 365) return `上一次是 ${Math.floor(days / 365)} 年前`;
  if (days >= 60) return `上一次是 ${Math.round(days / 30)} 个月前`;
  return `上一次是 ${days} 天前`;
}

/** 侧栏和顶部的数字：回放时显示「截至那一刻」的数量 */
function paintCounts(asOf) {
  let total = 0;
  for (const btn of $('#hud-islands').querySelectorAll('.isl')) {
    const isl = islands.get(btn.dataset.id);
    const n = isl.moments.length;
    total += n;
    const d = ISLAND_MAP[btn.dataset.id];
    const ago = n && isl.wither > 0.08 ? sinceLast(isl.moments) : null;
    btn.classList.toggle('faded', !!ago);
    btn.querySelector('.ct').textContent =
      ago || (n ? `${n} 个瞬间` : (asOf ? '还没有故事' : d.motto));
  }
  const nb = bridges.recount();
  const bt = nb ? ` · ${nb} 条路` : '';
  $('#stat').textContent = asOf
    ? `${total} 个瞬间 · 截至 ${asOf}${bt}`
    : `${moments.length} 个瞬间 · ${ISLANDS.length} 座岛屿${bt}`;
}

function paintTimeline() {
  rebuildIndex();
  for (const isl of islands.values()) isl._tlSeen = undefined;
  const r = timeRange();
  tl.root.hidden = !r;
  $('#hint').hidden = !!r;
  if (!r) return;
  const span = r.max - r.min;
  tl.marks.innerHTML = moments.map(m => {
    const p = ((momentTime(m) - r.min) / span) * 100;
    const c = mixHex(weightsOf(m));
    return `<i style="left:${p}%;color:${c}"></i>`;
  }).join('');
  applyTime(timeT);
}

function stopPlay() {
  playing = false;
  cancelAnimationFrame(playRAF);
  tl.play.textContent = '▶';
  tl.play.classList.remove('on');
}

function startPlay() {
  if (!timeRange()) return;
  playing = true;
  tl.play.textContent = '❚❚';
  tl.play.classList.add('on');
  if (timeT >= 0.999) applyTime(0);
  for (const isl of islands.values()) isl._tlSeen = undefined;

  const DUR = 15000;
  let last = performance.now();
  const step = now => {
    if (!playing) return;
    const dt = now - last; last = now;
    applyTime(timeT + dt / DUR, true);
    if (timeT >= 1) { stopPlay(); return; }
    playRAF = requestAnimationFrame(step);
  };
  playRAF = requestAnimationFrame(step);
}

tl.play.onclick = () => (playing ? stopPlay() : startPlay());
tl.now.onclick = () => { stopPlay(); applyTime(1); };

let scrubbing = false;
const scrubTo = e => {
  const box = tl.track.getBoundingClientRect();
  applyTime((e.clientX - box.left) / box.width);
};
tl.track.addEventListener('pointerdown', e => {
  stopPlay();
  scrubbing = true;
  tl.track.setPointerCapture(e.pointerId);
  scrubTo(e);
});
tl.track.addEventListener('pointermove', e => { if (scrubbing) scrubTo(e); });
tl.track.addEventListener('pointerup', e => {
  scrubbing = false;
  tl.track.releasePointerCapture(e.pointerId);
});
tl.track.addEventListener('keydown', e => {
  const d = { ArrowLeft: -0.02, ArrowRight: 0.02, Home: -1, End: 1 }[e.key];
  if (d === undefined) return;
  e.preventDefault();
  stopPlay();
  applyTime(Math.abs(d) === 1 ? (d + 1) / 2 : timeT + d);
});

// ── 把一次回放录成视频 ─────────────────────────────────
// VP8 编码比 VP9 快很多，这种低多边形画面看不出差别，优先它免得掉帧
const MIMES = [
  'video/webm;codecs=vp8',
  'video/webm;codecs=vp9',
  'video/webm',
  'video/mp4',
];
const pickMime = () =>
  typeof MediaRecorder === 'undefined'
    ? null
    : MIMES.find(m => MediaRecorder.isTypeSupported(m)) || null;

const rec = {
  overlay: $('#rec-overlay'), label: $('#rec-label'),
  fill: $('#rec-fill'), stop: $('#rec-stop'), btn: $('#tl-rec'),
};
let recording = false;
let abortRec = null;

const LEAD = 1000;    // 开头的静帧
const BODY = 15000;   // 回放本体
const TAIL = 1800;    // 结尾停一下

async function recordPlayback() {
  const range = timeRange();
  if (!range) return toast('至少要有两条不同日期的记忆');
  const mime = pickMime();
  if (!mime) return toast('这个浏览器不能录制，用 Chrome 或 Edge 试试');

  stopPlay();
  if (focusedId) exitFocus();
  recording = true;
  rec.btn.disabled = true;
  rec.overlay.hidden = false;
  rec.fill.style.width = '0%';
  rec.label.textContent = '正在录制回放…';

  const src = world.renderer.domElement;
  const W = Math.min(1280, src.width) & ~1;          // 编码器要偶数边长；再高就开始掉帧了
  const H = Math.round((W * src.height) / src.width) & ~1;
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const ctx = out.getContext('2d');
  if (import.meta.env.DEV) window.__recCanvas = out;   // 调试：看一眼实际输出的帧

  // 相机交给运镜，录制期间不让用户干扰
  world.controls.enabled = false;
  const camBack = {
    pos: world.camera.position.clone(),
    tgt: world.controls.target.clone(),
  };
  const a0 = Math.atan2(camBack.pos.z, camBack.pos.x);

  let progress = 0;
  let dateText = fmtDate(range.min);
  let countText = '0 个瞬间';

  const flyCam = p => {
    const a = a0 + p * 1.9;                  // 绕行约 110°
    const r = 66 - p * 15;
    const y = 28 - p * 11;
    world.camera.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    world.controls.target.set(0, 0, 0);
    world.camera.lookAt(0, 0, 0);
  };
  flyCam(0);

  // 每帧把 3D 画面搬到离屏画布上，再盖一层字幕
  const paintFrame = () => {
    ctx.drawImage(src, 0, 0, W, H);
    const k = H / 900;
    const F = (w, px) => `${w} ${Math.round(px * k)}px system-ui, -apple-system, "PingFang SC", sans-serif`;

    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,.94)';
    ctx.font = F(600, 30);
    ctx.fillText('心灵岛屿', 44 * k, 62 * k);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.font = F(400, 19);
    ctx.fillText(countText, 44 * k, 94 * k);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,.88)';
    ctx.font = F(500, 34);
    ctx.fillText(dateText, W - 44 * k, H - 52 * k);
    ctx.restore();

    const bh = Math.max(3, 4 * k);
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.fillRect(0, H - bh, W, bh);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(0, H - bh, W * progress, bh);
  };
  const offAfter = world.onAfterRender(paintFrame);

  const stream = out.captureStream(30);
  const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const chunks = [];
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);

  const done = new Promise(resolve => { mr.onstop = resolve; });
  mr.start();

  const t0 = performance.now();
  let cancelled = false;
  abortRec = () => { cancelled = true; };

  await new Promise(resolve => {
    const step = () => {
      if (cancelled) return resolve();
      const el = performance.now() - t0;
      const total = LEAD + BODY + TAIL;
      progress = Math.min(1, el / total);
      rec.fill.style.width = `${progress * 100}%`;

      const p = Math.max(0, Math.min(1, (el - LEAD) / BODY));
      applyTime(p, true);
      flyCam(p);
      if (tl.date.textContent !== dateText) {
        dateText = tl.date.textContent;
        let n = 0;
        for (const isl of islands.values()) n += isl.moments.length;
        countText = `${n} 个瞬间`;
      }

      if (el >= total) return resolve();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  mr.stop();
  await done;
  offAfter();
  stream.getTracks().forEach(t => t.stop());

  // 收拾现场
  world.controls.enabled = true;
  world.camera.position.copy(camBack.pos);
  world.controls.target.copy(camBack.tgt);
  applyTime(1);
  recording = false;
  abortRec = null;
  rec.btn.disabled = false;
  rec.overlay.hidden = true;

  if (cancelled || !chunks.length) return toast('录制已取消');

  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  const blob = new Blob(chunks, { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `心灵岛屿-${fmtDate(Date.now())}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
  toast(`已保存 ${(blob.size / 1048576).toFixed(1)}MB 的回放视频`);
}

rec.btn.onclick = () => { if (!recording) recordPlayback(); };
rec.stop.onclick = () => abortRec && abortRec();

// ── 示例数据 ───────────────────────────────────────────
// 第二列写成权重表：真实的瞬间很少只有一种情绪，
// 示例数据本身就该把这件事演出来。
const SAMPLES = [
  ['family', { joy: .75, sadness: .25 }, '外婆家的夏天', '院子里的葡萄架，风扇转得很慢，她给我剥了一整碗虾。', '2019-07-21'],
  ['family', { sadness: .7, joy: .3 }, '搬家那天的空房间', '所有东西都搬走了，房间比记忆里小很多。', '2021-03-08'],
  ['friendship', 'joy', '第一次通宵聊天', '凌晨四点，我们在天台上说以后一定要住在同一个城市。', '2020-11-02'],
  ['friendship', { sadness: .65, joy: .35 }, '她去了很远的地方', '送机那天没敢回头看。', '2023-09-14'],
  ['passion', { joy: .6, fear: .4 }, '第一次跑完十公里', '最后两公里全靠一句「再撑一下」。', '2024-05-19'],
  ['passion', { fear: .7, joy: .3 }, '上台前的三分钟', '手心全是汗，但灯亮起来的那一刻就好了。', '2024-12-01'],
  ['honesty', { anger: .5, sadness: .3, joy: .2 }, '我承认那次是我错了', '道歉比想象中难，但说出口以后整个人轻了。', '2022-06-30'],
  ['goofball', 'joy', '在超市笑到蹲下', '因为一包写错字的薯片，笑了整整十分钟。', '2025-01-11'],
  ['goofball', { disgust: .8, joy: .2 }, '第一次吃折耳根', '我再也不要相信任何人的推荐了。', '2023-04-05'],
];

async function seedSamples() {
  for (const [islandId, emo, title, text, date] of SAMPLES) {
    const w = toWeights(emo);
    const ps = parts(w);
    const m = {
      id: uid(), islandId, emotions: w, emotion: dominant(w), title, text, date,
      createdAt: Date.now() + Math.random(), kind: 'text', mime: '', blob: null,
      thumb: textThumb(text, title, ps[0].color, ps[ps.length - 1].color),
    };
    await addMoment(m);
    moments.push(m);
  }
  renderAll();
}

/**
 * 配「让它自己认岛」。三家的 key 都存在本机，请求从浏览器直连服务商 ——
 * 所以这套只适合自己用；要发给别人，key 得挪到一层后端代理后面去。
 */
let aiDraft = null;

$('#btn-ai').onclick = () => {
  aiDraft = getConfig();
  paintAIForm();
  openModal('#modal-ai');
};

function paintAIForm() {
  const p = providerById(aiDraft.provider);
  $('#ai-provider').innerHTML = PROVIDERS.map(d =>
    `<button class="pill${d.id === p.id ? ' on' : ''}" data-v="${d.id}" style="color:var(--accent)">` +
    `<span>${d.name}</span></button>`).join('');
  $('#ai-provider').querySelectorAll('.pill').forEach(b => {
    b.onclick = () => {
      const next = providerById(b.dataset.v);
      // 换了一家，模型名跟着换成那家的默认（自己改过的除外）
      if (aiDraft.model === providerById(aiDraft.provider).model) aiDraft.model = next.model;
      aiDraft.provider = next.id;
      aiDraft.key = '';        // 一家的 key 在另一家不好使，别留着让人以为还配着
      $('#ai-key').value = '';
      paintAIForm();
    };
  });
  $('#ai-where').textContent = `在 ${p.where} 拿`;
  $('#ai-key').value = aiDraft.key;
  $('#ai-model').value = aiDraft.model;
}

$('#btn-ai-save').onclick = () => {
  const key = $('#ai-key').value.trim();
  if (!key) return toast('先粘一个 key');
  setConfig({
    provider: aiDraft.provider,
    key,
    model: $('#ai-model').value.trim() || providerById(aiDraft.provider).model,
  });
  paintAI();
  paintQuick();
  closeModals();
  toast('好了 —— 往后记一条，它自己认岛');
};

$('#btn-ai-clear').onclick = () => {
  setConfig(null);
  paintAI();
  paintQuick();
  closeModals();
  toast('已经删掉了，回到自己选岛');
};

function paintAI() {
  const on = hasKey();
  $('#btn-ai').textContent = on ? 'AI ✦' : 'AI';
  $('#btn-ai').style.color = on ? 'var(--accent)' : '';
  $('#btn-ai').title = on
    ? `${providerById(getConfig().provider).name} 正在替你认岛`
    : '让它自己认岛：配一个 API key';
}

$('#btn-sample').onclick = async () => {
  const preview = SAMPLES.map(([islandId, emo, title]) => ({ islandId, emotions: toWeights(emo), title }));
  const ok = await ask({
    title: '放九颗球进来',
    orbs: preview,
    body: moments.length
      ? `这九个瞬间会<b>加在</b>你现有的 ${moments.length} 条记忆上，分头飞去五座岛。原来的一条都不动。`
      : '九个瞬间，分头飞去五座岛 —— 先有点东西可看，你再往上写自己的。',
    yes: '放进来', no: '不了',
  });
  if (!ok) return;
  await seedSamples();
  toast('示例记忆已注入');
};

// localStorage 在某些环境下会直接抛错，包一层
const flag = {
  get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* 无所谓 */ } },
};

// 开发期调试出口（生产构建会被摇掉）
if (import.meta.env.DEV) {
  window.__mind = {
    world, islands, openMoment, focusIsland, enterFocus, exitFocus, applyTime, recordPlayback,
    get moments() { return moments; },
    get timeT() { return timeT; },
    /** 调试用：往某座岛灌 n 条记忆 */
    async seed(islandId, n, emotion = 'joy') {
      for (let i = 0; i < n; i++) {
        const a = EMOTIONS[i % EMOTIONS.length].id;
        const b = EMOTIONS[(i + 2) % EMOTIONS.length].id;
        const w = toWeights(emotion === 'mix' ? { [a]: .6, [b]: .4 } : emotion);
        const ps = parts(w);
        const m = {
          id: uid(), islandId, emotions: w, emotion: dominant(w),
          title: `瞬间 ${i}`, text: `第 ${i} 个被记住的时刻`,
          date: new Date(Date.now() - (n - i) * 30 * 864e5).toISOString().slice(0, 10),
          createdAt: Date.now() + i, kind: 'text', mime: '', blob: null,
          thumb: textThumb(`第 ${i} 个被记住的时刻`, `瞬间 ${i}`,
            ps[0].color, ps[ps.length - 1].color),
        };
        await addMoment(m);
        moments.push(m);
      }
      renderAll();
      return moments.length;
    },
  };
}

// ── 起飞 ───────────────────────────────────────────────
(async function boot() {
  buildPills();
  const o0 = overviewShot();
  world.camera.position.copy(o0.pos);
  world.controls.target.copy(o0.tgt);
  try { moments = await listMoments(); }
  catch (e) { console.error(e); }

  // 空岛什么都说明不了：第一次打开先放一组示例，删掉就不再回来
  const firstRun = !moments.length && !flag.get('mind-islands:seeded');
  if (firstRun) { await seedSamples(); flag.set('mind-islands:seeded', '1'); }
  else renderAll();

  // 竖屏塞不下一整圈岛，直接进单座岛的视角，用底部列表切换
  if (isNarrow()) {
    const first = ISLANDS.find(d => moments.some(m => m.islandId === d.id)) || ISLANDS[0];
    enterFocus(first.id);
  }

  applySeason();   // 开局按今天上色；之后交给时间轴
  applyWither();
  paintAI();

  // 开局就该架好的桥先标记掉，不然一进来弹一串「架起了桥」
  bridges.recount();
  bridgeReady = true;

  setTimeout(() => {
    if (firstRun) toast('这些是示例记忆，点开可以删掉，换成你自己的');
    else if (isDegraded()) toast('这个环境存不了本地数据，记录只在本次有效');
  }, 1800);
  setTimeout(() => $('#boot').classList.add('gone'), 500);
  setTimeout(() => $('#boot').remove(), 1400);
})();
