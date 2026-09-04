import * as THREE from 'three';
import { ISLANDS, EMOTIONS, ISLAND_MAP } from './config.js';
import { listMoments, addMoment, removeMoment, uid, isDegraded } from './store.js';
import { fileToMoment, textThumb } from './media.js';
import { createWorld } from './world/scene.js';
import { Island } from './world/island.js';
import { BLUEPRINTS, BLUEPRINT_MAP, STAGE_AT, blueprintFor, stageFor } from './world/buildings.js';
import { renderGallery } from './world/gallery.js';
import { Bridges } from './world/bridges.js';
import { TERRAINS, terrainFor } from './world/terrains.js';
import { getBlueprint, setBlueprint as savePref,
         getTerrain, setTerrain as saveTerrain } from './prefs.js';
import { createOrb } from './world/memory.js';
import { toWeights, weightsOf, normalize, dominant, parts, mixHex,
         withAdded, withRemoved } from './emotions.js';

const $ = s => document.querySelector(s);
const world = createWorld($('#stage'));

// ── 造岛 ───────────────────────────────────────────────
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
  $('#hint').textContent = '绕着它拖一圈 · 点击记忆球打开 · 右上角「图纸」换它长成什么样 · Esc 退出';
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
  $('#hint').textContent = '拖拽旋转 · 滚轮缩放 · 点击岛屿单独查看 · 点击记忆球打开';
}

$('#btn-reset').onclick = exitFocus;

// 转屏或改窗口后，重新取景
world.onResize(() => {
  if (focusedId) focusIsland(islands.get(focusedId));
  else { const o = overviewShot(); flyTo(o.pos, o.tgt, 0.35); }
});

world.onTick((t, dt) => {
  for (const isl of islands.values()) isl.update(t, dt, world.camera);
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
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// ── 新增瞬间 ───────────────────────────────────────────
let form = { islandId: ISLANDS[0].id, emotions: { joy: 1 }, file: null };

function buildPills() {
  $('#pick-island').innerHTML = ISLANDS.map(d =>
    `<button class="pill" data-v="${d.id}" style="color:${d.color}"><span>${d.emoji} ${d.name}</span></button>`).join('');
  $('#pick-emotion').innerHTML = EMOTIONS.map(e =>
    `<button class="pill" data-v="${e.id}" style="color:${e.color}"><span>${e.name}</span><b class="pct"></b></button>`).join('');

  bindPills('#pick-island', v => form.islandId = v, () => form.islandId);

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
function bindPills(sel, set, get) {
  const root = $(sel);
  const sync = () => root.querySelectorAll('.pill').forEach(p => p.classList.toggle('on', p.dataset.v === get()));
  root.querySelectorAll('.pill').forEach(p => { p.onclick = () => { set(p.dataset.v); sync(); }; });
  sync();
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

$('#btn-add').onclick = () => {
  $('#in-date').value = new Date().toISOString().slice(0, 10);
  openModal('#modal-add');
};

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
  if (!title && !text && !form.file) return toast('至少写点什么，或放一张图');

  const w = normalize(form.emotions);
  const ps = parts(w);
  const m = {
    id: uid(),
    islandId: form.islandId,
    emotions: w,
    emotion: dominant(w),   // 主情绪单独存一份，只读 emotion 的老代码照常能跑
    title: title || '无题的一刻',
    text,
    date: $('#in-date').value || new Date().toISOString().slice(0, 10),
    createdAt: Date.now(),
    kind: form.file ? form.file.kind : 'text',
    mime: form.file ? form.file.mime : '',
    blob: form.file ? form.file.blob : null,
    thumb: form.file ? form.file.thumb
      : textThumb(text, title, ps[0].color, ps[ps.length - 1].color),
  };

  await addMoment(m);
  moments.push(m);

  const isl = islands.get(m.islandId);
  const mine = moments.filter(x => x.islandId === m.islandId);
  isl.attach(createOrb(m), mine.length - 1);
  isl.refresh(mine);
  isl.pulse();
  paintHUD();
  stopPlay();
  timeT = 1;
  paintTimeline();
  enterFocus(m.islandId);

  closeModals();
  resetForm();
  toast(`${ISLAND_MAP[m.islandId].name} 被点亮了一点`);
};

function resetForm() {
  $('#in-title').value = '';
  $('#in-text').value = '';
  clearFile();
  // 情绪配比故意不重置：连着记的几条往往情绪相近，省一次重调
}

// ── 查看瞬间 ───────────────────────────────────────────
let viewingId = null, viewURL = null;

function openMoment(id) {
  const m = moments.find(x => x.id === id);
  if (!m) return;
  viewingId = id;

  const isl = ISLAND_MAP[m.islandId], ps = parts(weightsOf(m));
  $('#v-title').textContent = m.title;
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
function openModal(sel) { $(sel).classList.add('open'); }
function closeModals() {
  document.querySelectorAll('.modal').forEach(m => m.classList.remove('open'));
  const v = $('#v-body').querySelector('video');
  if (v) v.pause();
  viewingId = null;
}
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModals);
document.querySelectorAll('.modal').forEach(m => {
  m.addEventListener('pointerdown', e => { if (e.target === m) closeModals(); });
});
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const open = document.querySelector('.modal.open');
  if (open) closeModals();
  else if (focusedId) exitFocus();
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
function applyTime(t, animate = false) {
  timeT = Math.max(0, Math.min(1, t));
  const r = timeRange();
  if (!r) return;
  const cut = r.min + (r.max - r.min) * timeT;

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

  // 进度条是纯样式，每帧改无所谓；文字和计数只在变化时写
  tl.fill.style.width = `${timeT * 100}%`;
  tl.knob.style.left = `${timeT * 100}%`;
  const ds = fmtDate(cut);
  if (tl.date.textContent !== ds) tl.date.textContent = ds;
  if (dirty) paintCounts(timeT < 0.999 ? ds : null);
}

/** 侧栏和顶部的数字：回放时显示「截至那一刻」的数量 */
function paintCounts(asOf) {
  let total = 0;
  for (const btn of $('#hud-islands').querySelectorAll('.isl')) {
    const isl = islands.get(btn.dataset.id);
    const n = isl.moments.length;
    total += n;
    const d = ISLAND_MAP[btn.dataset.id];
    btn.querySelector('.ct').textContent = n ? `${n} 个瞬间` : (asOf ? '还没有故事' : d.motto);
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

$('#btn-sample').onclick = async () => {
  if (moments.length && !confirm('会在现有记忆上追加 9 条示例，继续吗？')) return;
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
