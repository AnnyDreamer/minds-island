import * as THREE from 'three';
import { DEFAULT_TERRAIN } from './terrains.js';

export const R = 3.4;          // 岛屿地表半径
export const EDGE_SEG = 64;    // 边缘细分：地表与岩体共用，接缝才严丝合缝
const TOP_RINGS = 10;          // 地表同心环层数

// 岩体剖面 [半径系数, 高度]，从地表边缘一路收到水滴状的尖端
const PROFILE = [
  [1.000, 0.00], [0.998, -0.30], [0.980, -0.70], [0.930, -1.35],
  [0.860, -2.10], [0.770, -2.95], [0.660, -3.90], [0.535, -4.95],
  [0.405, -6.05], [0.275, -7.20], [0.150, -8.35], [0.060, -9.20],
];
const BOTTOM_Y = -10.1;

/** 不规则海岸线：三层正弦叠加，返回每个角度上的半径系数 */
export function makeEdge(rand) {
  const p1 = rand() * 9, p2 = rand() * 9, p3 = rand() * 9;
  const edge = [];
  for (let i = 0; i < EDGE_SEG; i++) {
    const th = (i / EDGE_SEG) * Math.PI * 2;
    edge.push(1
      + Math.sin(th * 3 + p1) * 0.090
      + Math.sin(th * 5 - p2) * 0.055
      + Math.sin(th * 8 + p3) * 0.030
      + Math.sin(th * 13 - p1) * 0.014);
  }
  return edge;
}

/** 地表高度场：中央缓丘 + 起伏，到边缘归零 */
export function makeSurface(rand) {
  const h1 = rand() * 9, h2 = rand() * 9;
  const pondAt = rand() > 0.45
    ? { x: (rand() - 0.5) * 2.6, z: (rand() - 0.5) * 2.6, r: 0.75 + rand() * 0.45 }
    : null;

  const base = (x, z) => {
    const d = Math.min(1, Math.hypot(x, z) / R);
    const bumps =
      Math.sin(x * 0.95 + h1) * Math.cos(z * 0.85 + h2) * 0.30 +
      Math.sin(x * 2.1 - h2) * 0.10 +
      Math.cos(z * 2.4 + h1) * 0.09;
    const mound = 0.42 * Math.max(0, 1 - d * 1.15);
    return (bumps + mound) * (1 - Math.pow(d, 2.6));
  };

  // 水塘处压出一个盆地
  const surfaceY = (x, z) => {
    let y = base(x, z);
    if (pondAt) {
      const d = Math.hypot(x - pondAt.x, z - pondAt.z) / pondAt.r;
      if (d < 1.5) y -= 0.26 * Math.pow(Math.max(0, 1 - d / 1.5), 1.6);
    }
    return y;
  };
  surfaceY.pond = pondAt ? { ...pondAt, y: base(pondAt.x, pondAt.z) - 0.17 } : null;
  return surfaceY;
}

/**
 * 地表：同心环网格。顶点色只存明暗与土质变化，
 * 岛屿的情绪色由 material.color 相乘上去。
 */
export function makeTopGeometry(edge, surfaceY, tr = DEFAULT_TERRAIN) {
  const [t0, t1, t2] = tr.top, [s0, s1, s2] = tr.soil;
  const pos = [], col = [], idx = [];
  const EPS = 0.12;

  const push = (x, y, z, t) => {
    pos.push(x, y, z);
    // 坡度越陡越接近裸土，边缘也露土
    const dx = (surfaceY(x + EPS, z) - surfaceY(x - EPS, z)) / (2 * EPS);
    const dz = (surfaceY(x, z + EPS) - surfaceY(x, z - EPS)) / (2 * EPS);
    const soil = Math.min(1, Math.hypot(dx, dz) * 0.55 + Math.pow(t, 8) * 0.75);
    const light = 0.64 + y * 0.34;
    col.push(
      light * (1 + soil * s0) * t0,
      light * (1 + soil * s1) * t1,
      light * (1 + soil * s2) * t2
    );
  };

  push(0, surfaceY(0, 0), 0, 0);
  for (let ri = 1; ri <= TOP_RINGS; ri++) {
    const t = ri / TOP_RINGS;
    for (let si = 0; si < EDGE_SEG; si++) {
      const th = (si / EDGE_SEG) * Math.PI * 2;
      const rad = R * t * edge[si];
      const x = Math.cos(th) * rad, z = Math.sin(th) * rad;
      push(x, surfaceY(x, z) * (1 - Math.pow(t, 3.2)), z, t);
    }
  }

  for (let si = 0; si < EDGE_SEG; si++) {
    idx.push(0, 1 + ((si + 1) % EDGE_SEG), 1 + si);
  }
  for (let ri = 1; ri < TOP_RINGS; ri++) {
    const inner = 1 + (ri - 1) * EDGE_SEG, outer = 1 + ri * EDGE_SEG;
    for (let si = 0; si < EDGE_SEG; si++) {
      const s2 = (si + 1) % EDGE_SEG;
      const A = inner + si, B = inner + s2, C = outer + si, D = outer + s2;
      idx.push(A, D, C, A, B, D);
    }
  }
  return assemble(pos, col, idx);
}

/** 岩体：按剖面逐层收窄，层间加角向噪声，顶部一圈土壤断层 */
export function makeRockGeometry(edge, rand, tr = DEFAULT_TERRAIN) {
  const [r0, r1, r2] = tr.rockSoil;
  const pos = [], col = [], idx = [];
  const n1 = rand() * 9, n2 = rand() * 9, n3 = rand() * 9;
  const rings = [];

  for (let li = 0; li < PROFILE.length; li++) {
    const [k, y] = PROFILE[li];
    const start = pos.length / 3;
    for (let si = 0; si < EDGE_SEG; si++) {
      const th = (si / EDGE_SEG) * Math.PI * 2;
      // 某些层整体外凸一点，堆出台阶和裂隙，别是一个光滑的圆锥
      const bulge = 1 + Math.sin(li * 1.65 + n1) * 0.052 + Math.sin(li * 3.1 - n3) * 0.026;
      const wobble = li === 0 ? 1
        : bulge * (1
            + Math.sin(th * 4 + n1 + li * 0.9) * 0.085
            + Math.sin(th * 7 - n2 + li * 1.7) * 0.055
            + Math.sin(th * 11 + n3 - li * 1.1) * 0.030);
      const rad = R * k * edge[si] * wobble;
      pos.push(Math.cos(th) * rad, y, Math.sin(th) * rad);

      const depth = -y / -BOTTOM_Y;                    // 0 顶 → 1 尖端
      const shade = 0.30 + 0.60 * Math.pow(1 - depth, 1.9);
      const soil = Math.max(0, 1 - depth * 7);          // 顶部一圈泥土色
      col.push(
        shade * (1 + soil * r0),
        shade * (1 + soil * r1),
        shade * 1.06 * (1 + soil * r2)
      );
    }
    rings.push(start);
  }

  for (let li = 0; li < rings.length - 1; li++) {
    const up = rings[li], down = rings[li + 1];
    for (let si = 0; si < EDGE_SEG; si++) {
      const s2 = (si + 1) % EDGE_SEG;
      const A = up + si, B = up + s2, C = down + si, D = down + s2;
      idx.push(A, D, C, A, B, D);
    }
  }

  const tip = pos.length / 3;
  pos.push(0, BOTTOM_Y, 0);
  col.push(0.20, 0.19, 0.25);
  const last = rings[rings.length - 1];
  for (let si = 0; si < EDGE_SEG; si++) {
    idx.push(tip, last + si, last + ((si + 1) % EDGE_SEG));
  }
  return assemble(pos, col, idx);
}

/** 半径在给定深度上的近似值，用来把碎石和藤蔓贴到崖壁上 */
export function radiusAt(edge, si, y) {
  for (let i = 0; i < PROFILE.length - 1; i++) {
    const [k1, y1] = PROFILE[i], [k2, y2] = PROFILE[i + 1];
    if (y <= y1 && y >= y2) {
      const t = (y1 - y) / (y1 - y2);
      return R * (k1 + (k2 - k1) * t) * edge[si];
    }
  }
  return R * edge[si] * 0.05;
}

export function assemble(pos, col, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function tint(geo, r, g, b) {
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = r; arr[i * 3 + 1] = g; arr[i * 3 + 2] = b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}
