import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, EDGE_SEG, tint, radiusAt } from './terrain.js';
import { DEFAULT_TERRAIN } from './terrains.js';
import { PARTS } from './buildings.js';

/**
 * 把一串零件按「解锁顺序」合成一个几何，并记下每件结束时的顶点偏移。
 * 之后 setDrawRange(0, offsets[k]) 就是「只长出前 k 件」，不用重建几何。
 */
function sequence(parts) {
  const offsets = [0];
  let acc = 0;
  for (const p of parts) { acc += p.attributes.position.count; offsets.push(acc); }
  return { geo: mergeGeometries(parts), offsets, units: parts.length };
}

/** 在地表上撒点，彼此不挨太近，避开中央地标、水塘和已有建筑 */
export function scatter(rand, surfaceY, count, maxR, minGap, innerHole, avoid = [], avoidGap = 0) {
  const pond = surfaceY.pond;
  const spots = [];
  for (let i = 0; i < count * 10 && spots.length < count; i++) {
    const th = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * R * maxR;
    const x = Math.cos(th) * rad, z = Math.sin(th) * rad;
    if (Math.hypot(x, z) < innerHole) continue;
    if (pond && Math.hypot(x - pond.x, z - pond.z) < pond.r + 0.3) continue;
    if (spots.some(s => Math.hypot(s[0] - x, s[1] - z) < minGap)) continue;
    if (avoid.some(a => Math.hypot(a[0] - x, a[1] - z) < avoidGap)) continue;
    spots.push([x, z]);
  }
  return spots;
}

// ── 单件零件 ────────────────────────────────────────────

function treeGeo(rand, x, z, surfaceY, tr = DEFAULT_TERRAIN) {
  const [lr, lg, lb] = tr.leaf;
  const scale = 0.88 + rand() * 0.75;
  const trunkH = 0.40 + rand() * 0.24;
  const t = new THREE.CylinderGeometry(0.048, 0.082, trunkH, 5);
  t.translate(0, trunkH / 2, 0);
  const brown = 0.30 + rand() * 0.12;
  const parts = [tint(t.toNonIndexed(), brown * 1.55, brown, brown * 0.70)];

  const hue = 0.62 + rand() * 0.5;
  // 针叶还是团块，由地貌决定概率：雪原几乎全是针叶，湿地几乎全是团块
  if (rand() < tr.conifer) {
    let y = trunkH * 0.70;
    for (let li = 0; li < 3; li++) {
      const r = 0.38 - li * 0.092, lh = 0.44 - li * 0.052;
      const c = new THREE.ConeGeometry(r, lh, 6);
      c.translate(0, y + lh / 2, 0);
      const s = 0.46 + li * 0.15;
      let cr = s * 0.56 * hue * lr, cg = s * 0.94 * lg, cb = s * 0.42 * hue * lb;
      if (tr.snowTop && li === 2) {          // 最顶那层压着雪
        cr += (1.25 - cr) * 0.62; cg += (1.30 - cg) * 0.62; cb += (1.38 - cb) * 0.62;
      }
      parts.push(tint(c.toNonIndexed(), cr, cg, cb));
      y += lh * 0.48;
    }
  } else {
    const clumps = 2 + Math.floor(rand() * 2);
    for (let li = 0; li < clumps; li++) {
      const r = 0.30 - li * 0.06 + rand() * 0.08;
      const c = new THREE.IcosahedronGeometry(r, 0);
      c.scale(1.15, 0.85, 1.15);
      c.rotateY(rand() * 3);
      c.translate((rand() - 0.5) * 0.22, trunkH + 0.16 + li * 0.20, (rand() - 0.5) * 0.22);
      const s = 0.50 + li * 0.13 + rand() * 0.08;
      parts.push(tint(c.toNonIndexed(), s * 0.70 * hue * lr, s * 0.96 * lg, s * 0.38 * hue * lb));
    }
  }

  const g = mergeGeometries(parts);
  g.scale(scale, scale, scale);
  g.rotateY(rand() * 3);
  g.rotateZ((rand() - 0.5) * 0.1);
  g.translate(x, surfaceY(x, z) - 0.04, z);
  return g;
}

function stoneGeo(rand, x, z, surfaceY) {
  const g = new THREE.IcosahedronGeometry(0.085 + rand() * 0.15, 0);
  g.scale(1, 0.6, 1);
  g.rotateY(rand() * 3);
  g.translate(x, surfaceY(x, z) + 0.02, z);
  const s = 0.42 + rand() * 0.16;
  return tint(g.toNonIndexed(), s, s * 0.98, s * 1.12);
}

function vineGeo(rand, edge) {
  const si = Math.floor(rand() * EDGE_SEG);
  const th = (si / EDGE_SEG) * Math.PI * 2;
  const rad = radiusAt(edge, si, -0.15) * 0.97;
  const len = 0.7 + rand() * 1.6;
  const g = new THREE.ConeGeometry(0.033, len, 4);
  g.translate(0, -len / 2, 0);
  g.rotateZ((rand() - 0.5) * 0.35);
  g.translate(Math.cos(th) * rad, -0.15, Math.sin(th) * rad);
  const k = 0.34 + rand() * 0.18;
  return tint(g.toNonIndexed(), k * 0.8, k * 1.25, k * 0.72);
}

function grassGeo(rand, x, z, surfaceY) {
  const h = 0.13 + rand() * 0.20;
  const g = new THREE.ConeGeometry(0.035 + rand() * 0.028, h, 3);
  g.translate(0, h / 2, 0);
  g.rotateZ((rand() - 0.5) * 0.55);
  g.rotateY(rand() * 3);
  g.translate(x, surfaceY(x, z), z);
  const k = 0.88 + rand() * 0.38;
  return tint(g.toNonIndexed(), k, k * 1.03, k * 0.88);
}

/** 花：颜色由岛屿的情绪混合色决定，所以走地表材质 */
function flowerGeo(rand, x, z, surfaceY) {
  const stemH = 0.14 + rand() * 0.1;
  const stem = new THREE.CylinderGeometry(0.008, 0.011, stemH, 3);
  stem.translate(0, stemH / 2, 0);
  const parts = [tint(stem.toNonIndexed(), 0.55, 0.8, 0.5)];

  const petals = 5;
  const pr = 0.045 + rand() * 0.022;
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2 + rand() * 0.3;
    const p = new THREE.CircleGeometry(pr, 5);
    p.rotateX(-Math.PI / 2 + 0.5);
    p.rotateY(a);
    p.translate(Math.cos(a) * pr * 0.9, stemH + 0.01, Math.sin(a) * pr * 0.9);
    parts.push(tint(p.toNonIndexed(), 2.0, 1.85, 1.75));   // 亮白，乘上情绪色才显色
  }
  const core = new THREE.IcosahedronGeometry(pr * 0.5, 0);
  core.translate(0, stemH + 0.025, 0);
  parts.push(tint(core.toNonIndexed(), 2.6, 2.3, 1.4));

  const g = mergeGeometries(parts);
  g.rotateY(rand() * 3);
  g.translate(x, surfaceY(x, z), z);
  return g;
}

// ── 成长序列 ────────────────────────────────────────────

/**
 * 地貌自带的小件：沙洲的仙人掌、雪原的雪人。
 * 借用建筑零件（同样是顶点色 + flatShading），所以能和树合并进同一条顶点流。
 */
function extraGeo(rand, x, z, surfaceY, name) {
  const bag = PARTS[name](rand);
  const g = mergeGeometries(bag.solid);
  const s = 0.78 + rand() * 0.5;
  g.scale(s, s, s);
  g.rotateY(rand() * 6.3);
  g.translate(x, surfaceY(x, z) - 0.02, z);
  return g;
}

/**
 * 走「树木」材质的成长物：树、石头、藤蔓，按解锁节奏交错。
 * 记忆越多，岛上长出来的越多。
 */
export function makeGrowth(rand, surfaceY, edge, avoid = [], tr = DEFAULT_TERRAIN) {
  const treeSpots = scatter(rand, surfaceY, 13, 0.93, 0.72, 2.35, avoid, 0.95);
  const stoneSpots = scatter(rand, surfaceY, 8, 0.94, 0.45, 2.05, avoid, 0.65);
  const pattern = tr.extra
    ? ['tree', 'extra', 'stone', 'tree', 'vine', 'tree', 'stone', 'extra', 'vine', 'tree']
    : ['tree', 'tree', 'stone', 'tree', 'vine', 'tree', 'stone', 'tree', 'vine', 'tree'];
  const parts = [];
  let ti = 0, si = 0, vi = 0, pi = 0;

  while (ti < treeSpots.length || si < stoneSpots.length || vi < 8) {
    const kind = pattern[pi++ % pattern.length];
    if (kind === 'tree' && ti < treeSpots.length) {
      parts.push(treeGeo(rand, treeSpots[ti][0], treeSpots[ti][1], surfaceY, tr)); ti++;
    } else if (kind === 'extra' && ti < treeSpots.length) {
      parts.push(extraGeo(rand, treeSpots[ti][0], treeSpots[ti][1], surfaceY, tr.extra)); ti++;
    } else if (kind === 'stone' && si < stoneSpots.length) {
      parts.push(stoneGeo(rand, stoneSpots[si][0], stoneSpots[si][1], surfaceY)); si++;
    } else if (kind === 'vine' && vi < 8) {
      parts.push(vineGeo(rand, edge)); vi++;
    } else if (ti < treeSpots.length) {
      parts.push(treeGeo(rand, treeSpots[ti][0], treeSpots[ti][1], surfaceY, tr)); ti++;
    } else if (si < stoneSpots.length) {
      parts.push(stoneGeo(rand, stoneSpots[si][0], stoneSpots[si][1], surfaceY)); si++;
    } else { parts.push(vineGeo(rand, edge)); vi++; }
  }
  return sequence(parts);
}

/** 走「地表」材质的成长物：草和花，跟着岛屿一起变色 */
export function makeGrowthTop(rand, surfaceY, avoid = [], tr = DEFAULT_TERRAIN) {
  const grassSpots = scatter(rand, surfaceY, 72, 0.96, 0.17, 1.90, avoid, 0.48);
  const flowerSpots = scatter(rand, surfaceY, Math.round(28 * tr.flower), 0.93, 0.24, 2.00, avoid, 0.58);
  const pattern = ['grass', 'grass', 'grass', 'flower', 'grass', 'grass', 'flower'];
  const parts = [];
  let gi = 0, fi = 0, pi = 0;

  while (gi < grassSpots.length || fi < flowerSpots.length) {
    const kind = pattern[pi++ % pattern.length];
    if (kind === 'grass' && gi < grassSpots.length) {
      parts.push(grassGeo(rand, grassSpots[gi][0], grassSpots[gi][1], surfaceY)); gi++;
    } else if (kind === 'flower' && fi < flowerSpots.length) {
      parts.push(flowerGeo(rand, flowerSpots[fi][0], flowerSpots[fi][1], surfaceY)); fi++;
    } else if (gi < grassSpots.length) {
      parts.push(grassGeo(rand, grassSpots[gi][0], grassSpots[gi][1], surfaceY)); gi++;
    } else {
      parts.push(flowerGeo(rand, flowerSpots[fi][0], flowerSpots[fi][1], surfaceY)); fi++;
    }
  }
  return sequence(parts);
}

/** 崖壁上的碎石，固定不随记忆增长 */
export function makeCrags(rand, edge) {
  const parts = [];
  const count = 9 + Math.floor(rand() * 6);
  for (let i = 0; i < count; i++) {
    const si = Math.floor(rand() * EDGE_SEG);
    const th = (si / EDGE_SEG) * Math.PI * 2;
    const y = -0.4 - rand() * 4.6;
    const rad = radiusAt(edge, si, y) * (0.86 + rand() * 0.16);
    const g = new THREE.IcosahedronGeometry(0.18 + rand() * 0.32, 0);
    g.scale(1, 0.65 + rand() * 0.7, 1);
    g.rotateY(rand() * 3);
    g.rotateZ(rand() * 0.8);
    g.translate(Math.cos(th) * rad, y, Math.sin(th) * rad);
    const s = 0.34 + rand() * 0.2;
    parts.push(tint(g.toNonIndexed(), s * 1.05, s * 0.96, s * 1.12));
  }
  return mergeGeometries(parts);
}

/** 萤火虫：记忆攒够了才会亮起来 */
/**
 * 飘在岛上的那层颗粒：草原是萤火虫，雪原是雪，赤土是余烬。
 * 会漂移的地貌（雪、余烬、浮尘）要逐点更新位置并绕回，
 * 所以这里顺带把漂移范围一起算出来交给 Island。
 */
export function makeMotes(rand, surfaceY) {
  const N = 60;
  const pos = new Float32Array(N * 3);
  let lo = Infinity, hi = -Infinity;
  const span = R * 0.95;
  for (let i = 0; i < N; i++) {
    const th = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * span;
    const x = Math.cos(th) * rad, z = Math.sin(th) * rad;
    const y = surfaceY(x, z) + 0.25 + rand() * 1.5;
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return { geo: g, count: N, loY: lo, spanY: Math.max(0.4, hi - lo), radius: span };
}

export function makePond(pond) {
  if (!pond) return null;
  const g = new THREE.CircleGeometry(pond.r, 28);
  g.rotateX(-Math.PI / 2);
  g.translate(pond.x, pond.y + 0.02, pond.z);
  return g;
}
