import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tint } from './terrain.js';

// 低多边形调色板：顶点色，材质本身是白的
const WOOD = [0.56, 0.38, 0.25];
const DARKWOOD = [0.38, 0.26, 0.18];
const STONE = [0.64, 0.62, 0.68];
const DARKSTONE = [0.44, 0.43, 0.52];
const METAL = [0.56, 0.57, 0.64];
const CLOTH = [0.86, 0.83, 0.76];
const ROOF_R = [0.62, 0.27, 0.23];
const ROOF_B = [0.28, 0.40, 0.62];
const GLOW_WARM = [2.6, 2.0, 0.95];
const GLOW_PINK = [2.3, 0.85, 1.5];
const GLOW_CYAN = [0.9, 2.0, 2.4];
const STRAW = [0.80, 0.68, 0.34];
const LEAF = [0.36, 0.58, 0.32];
const SNOW = [0.92, 0.94, 0.98];
const CARROT = [0.88, 0.48, 0.20];
const GLASS = [0.35, 0.85, 0.95];
const ROOF_G = [0.30, 0.46, 0.34];

const bag = () => ({ solid: [], glow: [], spin: null });
const put = (b, geo, c, isGlow) =>
  (isGlow ? b.glow : b.solid).push(tint(geo.index ? geo.toNonIndexed() : geo, c[0], c[1], c[2]));

/** 声明这座建筑有个会转的部件：绕 axis 轴、以 pivot 为中心 */
const spins = (b, axis, speed, pivot) => (b.spin = { solid: [], glow: [], axis, speed, pivot });
const putSpin = (sp, geo, c, isGlow) =>
  (isGlow ? sp.glow : sp.solid).push(tint(geo.toNonIndexed(), c[0], c[1], c[2]));

const box = (w, h, d, x, y, z) => {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g;
};
const cyl = (rt, rb, h, seg, x, y, z) => {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.translate(x, y, z); return g;
};
const cone = (r, h, seg, x, y, z) => {
  const g = new THREE.ConeGeometry(r, h, seg); g.translate(x, y, z); return g;
};
const sph = (r, seg, x, y, z) => {
  const g = new THREE.SphereGeometry(r, seg, Math.max(3, seg >> 1)); g.translate(x, y, z); return g;
};
/** 半球，圆顶用 */
const dome = (r, seg, x, y, z) => {
  const g = new THREE.SphereGeometry(r, seg, Math.max(3, seg >> 1), 0, Math.PI * 2, 0, Math.PI / 2);
  g.translate(x, y, z); return g;
};

// ── 小件 ────────────────────────────────────────────────

function fence(rand) {
  const b = bag(), n = 6, gap = 0.24;
  for (let i = 0; i < n; i++) {
    put(b, box(0.05, 0.32 + rand() * 0.05, 0.05, (i - (n - 1) / 2) * gap, 0.16, 0), WOOD);
  }
  put(b, box(n * gap, 0.04, 0.032, 0, 0.26, 0), WOOD);
  put(b, box(n * gap, 0.04, 0.032, 0, 0.14, 0), WOOD);
  return b;
}

function bench(rand) {
  const b = bag();
  put(b, box(0.62, 0.05, 0.22, 0, 0.20, 0), WOOD);
  put(b, box(0.62, 0.22, 0.045, 0, 0.33, -0.09), WOOD);
  for (const x of [-0.25, 0.25]) {
    put(b, box(0.05, 0.20, 0.05, x, 0.10, -0.07), DARKWOOD);
    put(b, box(0.05, 0.20, 0.05, x, 0.10, 0.07), DARKWOOD);
  }
  return b;
}

function lamp(rand) {
  const b = bag();
  put(b, cyl(0.03, 0.05, 0.90, 6, 0, 0.45, 0), METAL);
  put(b, cyl(0.14, 0.10, 0.10, 6, 0, 0.94, 0), DARKSTONE);
  put(b, cone(0.13, 0.12, 6, 0, 1.04, 0), METAL);
  const bulb = new THREE.IcosahedronGeometry(0.075, 1); bulb.translate(0, 0.90, 0);
  put(b, bulb, GLOW_WARM, true);
  return b;
}

function tent(rand) {
  const b = bag();
  const t = new THREE.ConeGeometry(0.42, 0.55, 4);
  t.rotateY(Math.PI / 4); t.translate(0, 0.275, 0);
  put(b, t, CLOTH);
  put(b, box(0.16, 0.26, 0.02, 0, 0.13, 0.30), DARKWOOD);
  put(b, cyl(0.012, 0.012, 0.70, 4, 0, 0.35, 0), WOOD);
  return b;
}

function hut(rand) {
  const b = bag();
  const w = 0.56 + rand() * 0.16;
  put(b, box(w, 0.42, w * 0.86, 0, 0.21, 0), CLOTH);
  const roof = new THREE.ConeGeometry(w * 0.92, 0.34, 4);
  roof.rotateY(Math.PI / 4); roof.translate(0, 0.59, 0);
  put(b, roof, rand() > 0.5 ? ROOF_R : ROOF_B);
  put(b, box(0.14, 0.24, 0.14, w * 0.28, 0.68, -w * 0.2), DARKSTONE);
  put(b, box(0.15, 0.13, 0.02, 0, 0.24, w * 0.44), GLOW_WARM, true);
  return b;
}

function swing(rand) {
  const b = bag();
  for (const x of [-0.32, 0.32]) {
    const p = new THREE.CylinderGeometry(0.03, 0.038, 0.78, 5);
    p.rotateZ(x > 0 ? -0.16 : 0.16); p.translate(x, 0.39, 0);
    put(b, p, WOOD);
  }
  put(b, box(0.76, 0.05, 0.05, 0, 0.77, 0), WOOD);
  for (const x of [-0.10, 0.10]) put(b, box(0.014, 0.42, 0.014, x, 0.55, 0), METAL);
  put(b, box(0.30, 0.035, 0.13, 0, 0.33, 0), DARKWOOD);
  return b;
}

function seesaw(rand) {
  const b = bag();
  put(b, cone(0.13, 0.26, 5, 0, 0.13, 0), DARKSTONE);
  const plank = new THREE.BoxGeometry(0.94, 0.045, 0.15);
  plank.rotateZ(0.17); plank.translate(0, 0.30, 0);
  put(b, plank, [0.75, 0.45, 0.30]);
  put(b, box(0.10, 0.09, 0.16, -0.40, 0.30, 0), ROOF_R);
  put(b, box(0.10, 0.09, 0.16, 0.40, 0.44, 0), ROOF_B);
  return b;
}

function banner(rand) {
  const b = bag();
  for (const x of [-0.45, 0.45]) put(b, cyl(0.018, 0.024, 0.72, 5, x, 0.36, 0), WOOD);
  const cols = [[2.2, 0.9, 0.6], [2.0, 1.9, 0.7], [0.8, 1.9, 2.2], [2.1, 1.0, 1.9]];
  for (let i = 0; i < 6; i++) {
    const x = -0.36 + i * 0.145;
    const f = new THREE.ConeGeometry(0.055, 0.13, 3);
    f.rotateX(Math.PI); f.translate(x, 0.60 - Math.abs(i - 2.5) * 0.018, 0);
    put(b, f, cols[i % cols.length], true);
  }
  return b;
}

function bridge(rand) {
  const b = bag();
  const N = 7;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1) - 0.5;
    const y = 0.28 - t * t * 0.9;
    const p = new THREE.BoxGeometry(0.17, 0.04, 0.46);
    p.rotateZ(-t * 0.9); p.translate(t * 1.05, y, 0);
    put(b, p, WOOD);
  }
  for (const z of [-0.22, 0.22]) {
    for (let i = 0; i < N; i += 2) {
      const t = i / (N - 1) - 0.5;
      put(b, box(0.03, 0.20, 0.03, t * 1.05, 0.28 - t * t * 0.9 + 0.10, z), DARKWOOD);
    }
  }
  return b;
}

function windmill(rand) {
  const b = bag();
  put(b, cyl(0.20, 0.30, 0.90, 8, 0, 0.45, 0), CLOTH);
  put(b, cone(0.30, 0.26, 8, 0, 1.03, 0), ROOF_R);
  put(b, cyl(0.04, 0.04, 0.12, 6, 0, 0.72, 0.30), DARKWOOD);

  const sp = spins(b, 'z', 0.55, [0, 0.72, 0.36]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.35;
    const blade = new THREE.BoxGeometry(0.44, 0.11, 0.02);
    blade.translate(0.24, 0, 0);
    blade.rotateZ(a);
    blade.translate(0, 0.72, 0.36);
    putSpin(sp, blade, CLOTH);
  }
  return b;
}

function tower(rand) {
  const b = bag();
  put(b, cyl(0.20, 0.28, 1.05, 8, 0, 0.52, 0), STONE);
  put(b, cyl(0.30, 0.30, 0.10, 8, 0, 1.10, 0), DARKSTONE);
  put(b, cyl(0.19, 0.19, 0.28, 8, 0, 1.29, 0), STONE);
  put(b, cone(0.29, 0.34, 8, 0, 1.60, 0), ROOF_B);
  const win = new THREE.BoxGeometry(0.10, 0.14, 0.03);
  win.translate(0, 1.29, 0.19);
  put(b, win, GLOW_WARM, true);
  return b;
}

function treehouse(rand) {
  const b = bag();
  put(b, cyl(0.12, 0.18, 0.85, 6, 0, 0.42, 0), DARKWOOD);
  put(b, box(0.62, 0.06, 0.56, 0, 0.86, 0), WOOD);
  put(b, box(0.50, 0.34, 0.44, 0, 1.05, 0), CLOTH);
  const roof = new THREE.ConeGeometry(0.46, 0.26, 4);
  roof.rotateY(Math.PI / 4); roof.translate(0, 1.34, 0);
  put(b, roof, ROOF_R);
  for (let i = 0; i < 4; i++) {
    put(b, box(0.22, 0.03, 0.03, 0.16, 0.16 + i * 0.18, 0.14), WOOD);
  }
  put(b, box(0.13, 0.12, 0.02, 0, 1.05, 0.225), GLOW_WARM, true);
  const foliage = new THREE.IcosahedronGeometry(0.42, 0);
  foliage.scale(1.3, 0.8, 1.3); foliage.translate(0.05, 1.52, 0);
  put(b, foliage, [0.34, 0.62, 0.36]);
  return b;
}

function pier(rand) {
  const b = bag();
  put(b, box(0.34, 0.05, 1.30, 0, 0.30, 0), WOOD);
  for (let i = 0; i < 4; i++) {
    const z = -0.55 + i * 0.37;
    for (const x of [-0.13, 0.13]) put(b, cyl(0.028, 0.034, 0.34, 5, x, 0.13, z), DARKWOOD);
  }
  put(b, box(0.05, 0.42, 0.05, -0.13, 0.50, -0.58), WOOD);
  put(b, box(0.05, 0.42, 0.05, 0.13, 0.50, -0.58), WOOD);
  return b;
}

function arch(rand) {
  const b = bag();
  for (const x of [-0.38, 0.38]) put(b, cyl(0.09, 0.12, 0.86, 6, x, 0.43, 0), STONE);
  const N = 7;
  for (let i = 0; i < N; i++) {
    const a = Math.PI * (i / (N - 1));
    const s = new THREE.BoxGeometry(0.15, 0.14, 0.20);
    s.rotateZ(-a + Math.PI / 2);
    s.translate(Math.cos(a) * 0.38, 0.86 + Math.sin(a) * 0.34, 0);
    put(b, s, STONE);
  }
  return b;
}

function campfire(rand) {
  const b = bag();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const log = new THREE.CylinderGeometry(0.035, 0.045, 0.46, 4);
    log.rotateZ(0.42); log.rotateY(a);
    log.translate(Math.cos(a) * 0.10, 0.18, Math.sin(a) * 0.10);
    put(b, log, WOOD);
  }
  const fire = new THREE.ConeGeometry(0.17, 0.42, 6);
  fire.translate(0, 0.34, 0);
  put(b, fire, [2.8, 1.5, 0.4], true);
  for (const sx of [-0.62, 0.62]) {
    const st = new THREE.IcosahedronGeometry(0.20, 0);
    st.scale(1.2, 0.7, 1.1); st.translate(sx, 0.08, rand() * 0.2 - 0.1);
    put(b, st, DARKSTONE);
  }
  return b;
}

function flagpole(rand) {
  const b = bag();
  put(b, cyl(0.026, 0.032, 1.5, 6, 0, 0.75, 0), METAL);
  const flag = new THREE.ConeGeometry(0.30, 0.62, 3);
  flag.rotateZ(-Math.PI / 2); flag.scale(1, 1, 0.08);
  flag.translate(0.32, 1.28, 0);
  put(b, flag, [2.2, 0.7, 0.5], true);
  put(b, cyl(0.22, 0.28, 0.12, 8, 0, 0.06, 0), DARKSTONE);
  return b;
}

function balloon(rand) {
  const b = bag();
  put(b, cyl(0.05, 0.06, 0.26, 5, 0, 0.13, 0), WOOD);
  const str = new THREE.CylinderGeometry(0.008, 0.008, 1.05, 3);
  str.rotateZ(-0.22); str.translate(0.12, 0.75, 0);
  put(b, str, [0.7, 0.7, 0.7]);
  const ball = new THREE.IcosahedronGeometry(0.26, 1);
  ball.scale(1, 1.18, 1); ball.translate(0.24, 1.42, 0);
  put(b, ball, GLOW_PINK, true);
  put(b, cone(0.05, 0.09, 4, 0.24, 1.18, 0), [1.6, 0.6, 0.9], true);
  return b;
}

function cairn(rand) {
  const b = bag();
  let y = 0;
  for (let i = 0; i < 4; i++) {
    const r = 0.26 - i * 0.05;
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.scale(1.2, 0.62, 1.1); g.rotateY(rand() * 3);
    g.translate((rand() - 0.5) * 0.08, y + r * 0.4, (rand() - 0.5) * 0.08);
    put(b, g, STONE);
    y += r * 0.85;
  }
  return b;
}

// ── 大件 ────────────────────────────────────────────────

function carousel(rand) {
  const b = bag();
  put(b, cyl(0.62, 0.66, 0.12, 12, 0, 0.06, 0), DARKSTONE);
  put(b, cyl(0.58, 0.58, 0.05, 12, 0, 0.14, 0), CLOTH);

  const sp = spins(b, 'y', 0.42, [0, 0, 0]);
  putSpin(sp, cyl(0.05, 0.05, 0.72, 8, 0, 0.50, 0), METAL);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * 0.44, z = Math.sin(a) * 0.44;
    putSpin(sp, cyl(0.018, 0.018, 0.50, 5, x, 0.40, z), METAL);
    const horse = new THREE.BoxGeometry(0.20, 0.13, 0.09);
    horse.rotateY(-a);
    horse.translate(x, 0.34, z);
    putSpin(sp, horse, i % 2 ? ROOF_R : ROOF_B);
  }
  const top = new THREE.ConeGeometry(0.74, 0.30, 12);
  top.translate(0, 0.98, 0);
  putSpin(sp, top, ROOF_R);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const l = new THREE.IcosahedronGeometry(0.046, 0);
    l.translate(Math.cos(a) * 0.70, 0.84, Math.sin(a) * 0.70);
    putSpin(sp, l, i % 2 ? [1.40, 1.05, 0.50] : [1.30, 0.52, 0.86], true);
  }
  return b;
}

function ferris(rand) {
  const b = bag();
  const Rr = 0.86;
  for (const s of [-1, 1]) {
    const leg = new THREE.CylinderGeometry(0.035, 0.05, 1.16, 5);
    leg.rotateZ(s * 0.34); leg.translate(s * 0.20, 0.55, 0);
    put(b, leg, METAL);
  }
  put(b, cyl(0.05, 0.05, 0.24, 6, 0, 1.06, 0), METAL);

  const sp = spins(b, 'z', 0.20, [0, 1.06, 0]);
  for (const z of [-0.10, 0.10]) {
    const ring = new THREE.TorusGeometry(Rr, 0.028, 5, 26);
    ring.translate(0, 1.06, z);
    putSpin(sp, ring, METAL);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const spoke = new THREE.CylinderGeometry(0.016, 0.016, Rr, 4);
    spoke.rotateZ(Math.PI / 2 - a);
    spoke.translate(Math.cos(a) * Rr / 2, 1.06 + Math.sin(a) * Rr / 2, 0);
    putSpin(sp, spoke, METAL);
    const cab = new THREE.BoxGeometry(0.17, 0.15, 0.20);
    cab.translate(Math.cos(a) * Rr, 1.06 + Math.sin(a) * Rr - 0.11, 0);
    putSpin(sp, cab, i % 3 === 0 ? [1.30, 0.52, 0.88] : (i % 3 === 1 ? [1.35, 1.05, 0.52] : [0.55, 1.15, 1.35]), true);
  }
  return b;
}

function castle(rand) {
  const b = bag();
  const WR = 1.12;                    // 城墙半径

  // 城墙八段，带城垛
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const cx = Math.cos(a) * WR, cz = Math.sin(a) * WR;
    const w = new THREE.BoxGeometry(0.90, 0.40, 0.17);
    w.rotateY(-a);
    w.translate(cx, 0.20, cz);
    put(b, w, STONE);
    for (let k = -1; k <= 1; k++) {
      const m = new THREE.BoxGeometry(0.15, 0.13, 0.19);
      m.rotateY(-a);
      m.translate(cx - Math.sin(a) * k * 0.30, 0.46, cz + Math.cos(a) * k * 0.30);
      put(b, m, DARKSTONE);
    }
  }

  // 四座角塔
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = Math.cos(a) * WR * 1.04, z = Math.sin(a) * WR * 1.04;
    put(b, cyl(0.185, 0.215, 0.88, 8, x, 0.44, z), STONE);
    put(b, cyl(0.25, 0.25, 0.07, 8, x, 0.91, z), DARKSTONE);
    put(b, cone(0.26, 0.36, 8, x, 1.13, z), ROOF_B);
    put(b, box(0.08, 0.11, 0.03, x, 0.56, z + 0.20), GLOW_WARM, true);
  }

  // 主楼
  put(b, box(0.80, 1.00, 0.68, 0, 0.50, 0), STONE);
  const roof = new THREE.ConeGeometry(0.66, 0.42, 4);
  roof.rotateY(Math.PI / 4);
  roof.translate(0, 1.21, 0);
  put(b, roof, ROOF_B);
  for (let i = 0; i < 6; i++) {
    put(b, box(0.10, 0.11, 0.10, -0.33 + i * 0.13, 1.05, 0.34), DARKSTONE);
  }
  put(b, box(0.17, 0.21, 0.03, 0, 0.60, 0.345), GLOW_WARM, true);
  put(b, box(0.17, 0.21, 0.03, 0, 0.60, -0.345), GLOW_WARM, true);

  // 大门与旗
  put(b, box(0.28, 0.36, 0.06, 0, 0.18, WR + 0.02), DARKWOOD);
  put(b, cyl(0.013, 0.013, 0.36, 4, 0, 1.55, 0), METAL);
  const flag = new THREE.ConeGeometry(0.11, 0.24, 3);
  flag.rotateZ(-Math.PI / 2);
  flag.scale(1, 1, 0.1);
  flag.translate(0.12, 1.62, 0);
  put(b, flag, GLOW_PINK, true);
  return b;
}

function lighthouse(rand) {
  const b = bag();
  put(b, cyl(0.30, 0.38, 0.14, 10, 0, 0.07, 0), DARKSTONE);
  for (let i = 0; i < 5; i++) {
    const rt = 0.26 - i * 0.033, rb = 0.30 - i * 0.033;
    put(b, cyl(rt, rb, 0.24, 10, 0, 0.16 + i * 0.24, 0),
      i % 2 ? CLOTH : ROOF_R);
  }
  put(b, cyl(0.24, 0.24, 0.06, 10, 0, 1.35, 0), DARKSTONE);
  const lantern = new THREE.CylinderGeometry(0.15, 0.15, 0.22, 8);
  lantern.translate(0, 1.49, 0);
  put(b, lantern, GLOW_WARM, true);
  put(b, cone(0.21, 0.20, 8, 0, 1.70, 0), DARKSTONE);
  return b;
}

// ── 周边建筑线：中小件，大件留给中央地标去进化 ──────────
// ── 新零件 ──────────────────────────────────────────────
// 都用上面那三个原语拼，不引外部模型：合得进那条顶点流，
// 才能继续走 drawRange 零重建的解锁机制。

function well(rand) {
  const b = bag();
  put(b, cyl(0.26, 0.28, 0.26, 10, 0, 0.13, 0), STONE);
  put(b, cyl(0.21, 0.21, 0.04, 10, 0, 0.27, 0), DARKSTONE);
  for (const x of [-0.22, 0.22]) put(b, box(0.05, 0.52, 0.05, x, 0.52, 0), WOOD);
  put(b, box(0.54, 0.05, 0.05, 0, 0.76, 0), DARKWOOD);
  put(b, cone(0.36, 0.22, 4, 0, 0.90, 0), ROOF_R);
  put(b, box(0.13, 0.13, 0.13, 0, 0.44, 0), DARKWOOD);
  return b;
}

function signpost(rand) {
  const b = bag();
  put(b, cyl(0.035, 0.045, 0.72, 6, 0, 0.36, 0), DARKWOOD);
  for (const [len, y, rot] of [[0.30, 0.56, 0.4], [-0.26, 0.42, -0.7], [0.24, 0.28, 1.9]]) {
    const g = new THREE.BoxGeometry(Math.abs(len), 0.10, 0.028);
    g.translate(len / 2, 0, 0);
    g.rotateY(rot);
    g.translate(0, y, 0);
    put(b, g, WOOD);
  }
  return b;
}

function haystack(rand) {
  const b = bag();
  put(b, cyl(0.30, 0.42, 0.44, 9, 0, 0.22, 0), STRAW);
  put(b, cone(0.34, 0.36, 9, 0, 0.61, 0), STRAW);
  put(b, box(0.035, 0.30, 0.035, 0.02, 0.86, 0), DARKWOOD);
  return b;
}

function boat(rand) {
  const b = bag();
  put(b, box(0.64, 0.16, 0.26, 0, 0.10, 0), WOOD);
  put(b, box(0.44, 0.10, 0.20, 0.05, 0.22, 0), DARKWOOD);
  put(b, cyl(0.022, 0.022, 0.62, 6, -0.08, 0.48, 0), DARKWOOD);
  const sail = new THREE.BoxGeometry(0.02, 0.38, 0.30);
  sail.translate(-0.06, 0.56, 0.14);
  put(b, sail, CLOTH);
  return b;
}

function cactus(rand) {
  const b = bag();
  put(b, cyl(0.12, 0.14, 0.78, 8, 0, 0.39, 0), LEAF);
  for (const [x, y, h] of [[0.21, 0.50, 0.26], [-0.20, 0.36, 0.20]]) {
    const arm = new THREE.CylinderGeometry(0.055, 0.06, 0.24, 6);
    arm.rotateZ(Math.PI / 2);
    arm.translate(x * 0.62, y, 0);
    put(b, arm, LEAF);
    put(b, cyl(0.055, 0.06, h, 6, x, y + h / 2 - 0.02, 0), LEAF);
  }
  return b;
}

function snowman(rand) {
  const b = bag();
  put(b, sph(0.22, 8, 0, 0.22, 0), SNOW);
  put(b, sph(0.16, 8, 0, 0.53, 0), SNOW);
  put(b, sph(0.115, 8, 0, 0.76, 0), SNOW);
  put(b, cyl(0.10, 0.10, 0.02, 8, 0, 0.855, 0), DARKSTONE);
  put(b, cyl(0.07, 0.07, 0.14, 8, 0, 0.93, 0), DARKSTONE);
  const nose = new THREE.ConeGeometry(0.028, 0.13, 5);
  nose.rotateX(Math.PI / 2);
  nose.translate(0, 0.78, 0.13);
  put(b, nose, CARROT);
  for (const s of [-1, 1]) {
    const arm = new THREE.BoxGeometry(0.24, 0.022, 0.022);
    arm.translate(s * 0.26, 0.57, 0);
    put(b, arm, DARKWOOD);
  }
  return b;
}

function gazebo(rand) {
  const b = bag();
  put(b, cyl(0.46, 0.50, 0.10, 6, 0, 0.05, 0), DARKSTONE);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    put(b, box(0.05, 0.56, 0.05, Math.cos(a) * 0.38, 0.38, Math.sin(a) * 0.38), WOOD);
  }
  put(b, cyl(0.44, 0.44, 0.05, 6, 0, 0.68, 0), DARKWOOD);
  put(b, cone(0.56, 0.34, 6, 0, 0.87, 0), ROOF_G);
  put(b, cyl(0.05, 0.05, 0.10, 6, 0, 1.08, 0), METAL);
  const lamp = new THREE.BoxGeometry(0.10, 0.10, 0.10);
  lamp.translate(0, 0.60, 0);
  put(b, lamp, GLOW_WARM, true);
  return b;
}

function statue(rand) {
  const b = bag();
  put(b, box(0.44, 0.14, 0.44, 0, 0.07, 0), DARKSTONE);
  put(b, box(0.30, 0.36, 0.30, 0, 0.32, 0), STONE);
  put(b, cyl(0.11, 0.15, 0.44, 8, 0, 0.72, 0), CLOTH);
  put(b, sph(0.10, 8, 0, 1.01, 0), CLOTH);
  const arm = new THREE.BoxGeometry(0.07, 0.32, 0.07);
  arm.rotateZ(-0.55);
  arm.translate(0.17, 0.88, 0);
  put(b, arm, CLOTH);
  return b;
}

/** 水车：轮子绕 z 轴转，所以整座是横着摆的 */
function waterwheel(rand) {
  const b = bag();
  for (const z of [-0.22, 0.22]) {
    put(b, box(0.07, 0.64, 0.07, -0.34, 0.32, z), DARKWOOD);
    put(b, box(0.07, 0.64, 0.07, 0.34, 0.32, z), DARKWOOD);
    put(b, box(0.82, 0.07, 0.07, 0, 0.64, z), WOOD);
  }
  const axle = new THREE.CylinderGeometry(0.045, 0.045, 0.52, 8);
  axle.rotateX(Math.PI / 2);
  axle.translate(0, 0.64, 0);
  put(b, axle, METAL);

  const sp = spins(b, 'z', 0.7, [0, 0.64, 0]);
  const R = 0.42;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const spoke = new THREE.BoxGeometry(R, 0.05, 0.30);
    spoke.translate(R / 2, 0, 0);
    spoke.rotateZ(a);
    spoke.translate(0, 0.64, 0);
    putSpin(sp, spoke, WOOD);
    const pad = new THREE.BoxGeometry(0.06, 0.17, 0.34);
    pad.translate(R, 0, 0);
    pad.rotateZ(a);
    pad.translate(0, 0.64, 0);
    putSpin(sp, pad, DARKWOOD);
  }
  return b;
}

// ── 大件：能当终极形态的 ────────────────────────────────

function pagoda(rand) {
  const b = bag();
  put(b, cyl(0.46, 0.54, 0.16, 8, 0, 0.08, 0), DARKSTONE);
  for (const [rt, rb, y] of [[0.38, 0.44, 0.16], [0.30, 0.35, 0.68], [0.23, 0.27, 1.20]]) {
    put(b, cyl(rt, rb, 0.40, 8, 0, y + 0.20, 0), CLOTH);
    put(b, cone(rb + 0.24, 0.20, 8, 0, y + 0.50, 0), ROOF_R);
    const win = new THREE.BoxGeometry(0.10, 0.16, 0.03);
    win.translate(0, y + 0.22, rt + 0.005);
    put(b, win, GLOW_WARM, true);
  }
  put(b, cyl(0.035, 0.05, 0.30, 6, 0, 1.92, 0), METAL);
  put(b, cone(0.09, 0.16, 6, 0, 2.12, 0), GLOW_WARM, true);
  return b;
}

function greenhouse(rand) {
  const b = bag();
  put(b, box(1.04, 0.12, 0.74, 0, 0.06, 0), DARKSTONE);
  for (const [x, z] of [[-0.48, -0.33], [0.48, -0.33], [-0.48, 0.33], [0.48, 0.33]])
    put(b, box(0.06, 0.58, 0.06, x, 0.41, z), METAL);
  put(b, box(0.94, 0.52, 0.64, 0, 0.38, 0), GLASS, true);
  for (const s of [-1, 1]) {
    const p = new THREE.BoxGeometry(1.02, 0.04, 0.44);
    p.rotateX(s * 0.62);
    p.translate(0, 0.79, s * 0.17);
    put(b, p, GLASS, true);
  }
  put(b, box(0.04, 0.30, 0.04, 0, 0.94, 0), METAL);
  const door = new THREE.BoxGeometry(0.20, 0.34, 0.03);
  door.translate(0, 0.29, 0.33);
  put(b, door, DARKWOOD);
  return b;
}

function observatory(rand) {
  const b = bag();
  put(b, cyl(0.40, 0.48, 1.06, 10, 0, 0.53, 0), STONE);
  put(b, cyl(0.51, 0.51, 0.09, 10, 0, 1.10, 0), DARKSTONE);
  put(b, dome(0.44, 12, 0, 1.14, 0), CLOTH);
  const slit = new THREE.BoxGeometry(0.10, 0.46, 0.46);
  slit.translate(0, 1.30, 0.20);
  put(b, slit, GLOW_CYAN, true);
  const door = new THREE.BoxGeometry(0.17, 0.32, 0.03);
  door.translate(0, 0.16, 0.42);
  put(b, door, GLOW_WARM, true);
  return b;
}

// 圣诞奇遇。所有零件朝 +Z，装到岛上时一起转向专注镜头。
const RED = [2.6, 0.036, 0.065], GOLD = [3, 1.45, 0.09];
const FUR = [2.6, 2.5, 2.3], INK = [0.028, 0.018, 0.035];
const MINT = [0.045, 1.36, 0.85];

function santa() {
  const b = bag();
  function oval(color, x, y, z, w, h, d, tilt = 0) {
    const g = sph(1, 12, 0, 0, 0);
    g.scale(w, h, d).rotateZ(tilt).translate(x, y, z);
    put(b, g, color);
  }
  for (const s of [-1, 1]) {
    oval(INK, s * 0.19, 0.13, 0.065, 0.17, 0.14, 0.23);
    put(b, cyl(0.13, 0.13, 0.23, 8, s * 0.19, 0.26, 0), RED);
  }
  oval(RED, 0, 0.67, 0, 0.5, 0.54, 0.44);
  put(b, cyl(0.49, 0.47, 0.12, 16, 0, 0.38, 0).scale(1, 1, 0.89), FUR);
  put(b, cyl(0.51, 0.5, 0.13, 16, 0, 0.61, 0).scale(1, 1, 0.89), INK);
  put(b, box(0.21, 0.17, 0.05, 0, 0.61, 0.45), GOLD);
  put(b, box(0.12, 0.08, 0.05, 0, 0.61, 0.46), INK);
  // 一只手举起来打招呼
  oval(RED, -0.5, 1, 0, 0.16, 0.33, 0.17, 0.86);
  oval(FUR, -0.68, 1.16, 0, 0.17, 0.08, 0.17, 0.6);
  oval(RED, -0.74, 1.31, 0, 0.14, 0.18, 0.14, 0.32);
  oval(RED, -0.62, 1.31, 0.06, 0.07, 0.09, 0.07);
  oval(RED, 0.46, 0.82, 0, 0.16, 0.31, 0.17, 0.45);
  oval(FUR, 0.55, 0.64, 0, 0.17, 0.08, 0.17, 0.45);
  oval(RED, 0.6, 0.52, 0, 0.14, 0.15, 0.14);

  oval(FUR, 0, 1.29, -0.06, 0.48, 0.48, 0.42);
  oval([2.5, 1.18, 0.67], 0, 1.39, 0.12, 0.43, 0.39, 0.37);
  oval(FUR, 0, 1.08, 0.31, 0.41, 0.32, 0.22);
  oval(INK, 0, 1.13, 0.525, 0.075, 0.066, 0.025);
  for (const s of [-1, 1]) {
    oval(INK, s * 0.158, 1.46, 0.462, 0.041, 0.058, 0.033);
    oval(FUR, s * 0.16, 1.557, 0.437, 0.085, 0.027, 0.03, -s * 0.17);
    oval([2.6, 0.35, 0.29], s * 0.285, 1.35, 0.393, 0.076, 0.045, 0.038);
    oval(FUR, s * 0.145, 1.22, 0.508, 0.19, 0.084, 0.08, -s * 0.27);
  }
  oval([2.7, 0.58, 0.34], 0, 1.33, 0.51, 0.11, 0.085, 0.095);
  put(b, cyl(0.19, 0.46, 0.4, 16, 0, 0, 0).rotateZ(-0.29).translate(0.06, 1.84, 0), RED);
  oval(RED, 0.28, 1.94, 0, 0.32, 0.15, 0.17, -0.48);
  put(b, cyl(0.46, 0.5, 0.16, 16, 0, 1.65, 0), FUR);
  oval(FUR, 0.55, 1.77, 0, 0.15, 0.15, 0.15);
  return b;
}

function christmasTree() {
  const b = bag();
  put(b, cyl(0.15, 0.19, 0.85, 9, 0, 0.425, 0), DARKWOOD);
  for (let i = 0; i < 4; i++) {
    const r = 1.08 - i * 0.19, y = 0.68 + i * 0.53, h = 1.38 - i * 0.12;
    put(b, cone(r, h, 16, 0, y + h / 2, 0), [0.026, 0.43 + i * 0.13, 0.23 + i * 0.035]);
    // 灯串沿着枝叶垂成弧形，彩球挂在每段弧的两端
    const count = (9 - i) * 5;
    for (let j = 0; j < count; j++) {
      const a = j * Math.PI * 2 / count + i * 0.53;
      const dy = 0.105 + 0.16 * Math.cos(j * Math.PI / 5) ** 2;
      const d = r * (1 - dy / h) + 0.025;
      const ball = j % 5 === 0;
      const bulb = sph(ball ? 0.094 : 0.035, ball ? 8 : 5, d * Math.sin(a), y + dy, d * Math.cos(a));
      put(b, bulb, ball ? [RED, GOLD, MINT][(j / 5 + i) % 3] : [2.5, 1.26, 0.32], !ball);
    }
  }
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI / 5, r = i % 2 ? 0.15 : 0.33;
    const x = Math.sin(a) * r, y = Math.cos(a) * r;
    if (i === 0) star.moveTo(x, y); else star.lineTo(x, y);
  }
  star.closePath();
  const topper = new THREE.ExtrudeGeometry(star, { depth: 0.08, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 1 });
  b.glow.push(tint(topper.translate(0, 3.49, -0.04), 3, 1.32, 0.12));
  return b;
}

function presents() {
  const b = bag();
  function gift(x, y, z, w, h, angle, paper, ribbon) {
    const place = (g, color) => put(b, g.rotateY(angle).translate(x, y, z), color);
    place(box(w, h, w, 0, h / 2, 0), paper);
    place(box(w * 1.06, h * 0.22, w * 1.06, 0, h * 0.89, 0), paper);
    for (const side of [-1, 1]) {
      place(box(w * 1.08, h * 1.02, w * 0.17, 0, h * 0.51, 0).rotateY(side === 1 ? Math.PI / 2 : 0), ribbon);
      const loop = new THREE.TorusGeometry(w * 0.14, w * 0.035, 5, 10);
      place(loop.scale(1, 0.55, 1).rotateZ(side * 0.48).translate(side * w * 0.14, h + w * 0.105, 0), ribbon);
    }
  }
  gift(0, 0, 0, 0.62, 0.54, -0.13, RED, GOLD);
  gift(0, 0.55, 0, 0.41, 0.33, 0.19, GOLD, RED);
  gift(0.59, 0, 0.07, 0.42, 0.64, 0.12, MINT, FUR);
  gift(-0.49, 0, 0.22, 0.36, 0.35, -0.24, [0.54, 0.21, 1.6], GOLD);
  gift(0.22, 0, 0.53, 0.37, 0.28, 0.15, FUR, RED);
  return b;
}

// 让礼物和靴子落在同一片平整的积雪上，雪坡下沿伸入起伏的岛面。
function snowbank() {
  const b = bag();
  put(b, cyl(1.72, 1.87, 0.18, 24, 0, -0.09, 0).scale(1, 1, 0.87), [1.18, 1.32, 1.5]);
  put(b, cyl(1.87, 1.45, 0.75, 24, 0, -0.555, 0).scale(1, 1, 0.87), SNOW);
  return b;
}

function christmasStage(name, scale, extras = []) {
  const items = [
    [snowbank, 1, 0, 0], [christmasTree, 1, 0.33, -0.3], [santa, 1, -0.89, 0.45, 0.18],
    [presents, 1, 0.6, 0.68], ...extras,
  ];
  return { name, height: 3.85 * scale, items: items.map(([part, size, x, z, yaw = 0]) =>
    [part, size * scale, x * scale, z * scale, yaw]) };
}

// ── 零件表：图鉴和图纸都从这里取件 ─────────────────────
export const PARTS = {
  santa, christmasTree, presents,
  fence, bench, lamp, tent, hut, swing, seesaw, banner, bridge, windmill,
  tower, treehouse, pier, arch, campfire, flagpole, balloon, cairn,
  carousel, ferris, castle, lighthouse,
  well, signpost, haystack, boat, cactus, snowman, gazebo, statue, waterwheel,
  pagoda, greenhouse, observatory,
};

/**
 * 图纸库：一张图纸就是一条完整的成长线。
 * 用户先挑这座岛最后要长成什么样，记忆再推着它一阶一阶长过去 ——
 * 选的是目标，攒的是过程。
 *
 * stages[k].items 每一项是 [零件, 缩放, x, z, 转角]
 * side 是周边会盖起来的中小件（每 2.5 条记忆一座，最多 5 座）
 */
export const BLUEPRINTS = [
  {
    id: 'christmas', name: '圣诞奇遇', emoji: '🎄', baseLift: 0.12, yaw: Math.PI / 2,
    tag: '圣诞老人带来一堆礼物，树上的星星亮了',
    side: [lamp, snowman, hut, lamp, snowman],
    stages: [
      christmasStage('树下的礼物', 0.91),
      christmasStage('雪人来访', 1, [[snowman, 1.15, 1.56, -0.17]]),
      christmasStage('礼物成堆', 1.08, [[snowman, 1.2, 1.56, -0.17], [presents, 0.82, -1.15, -0.6, Math.PI]]),
      christmasStage('圣诞之夜', 1.16, [[snowman, 1.2, 1.56, -0.17], [presents, 0.82, -1.15, -0.6, Math.PI], [lamp, 1.7, -1.52, -0.93], [lamp, 1.7, 1.36, -1.1]]),
    ],
  },
  {
    id: 'castle', name: '城堡', emoji: '🏰',
    tag: '从一顶帐篷起家，最后立起城墙和四座角塔',
    side: [fence, hut, well, statue, windmill],
    stages: [
      { name: '帐篷', items: [[tent, 1.0, 0, 0]] },
      { name: '小屋', items: [[hut, 1.15, 0, 0], [fence, 1.0, 0, 0.95]] },
      { name: '大宅', items: [[hut, 1.7, -0.35, 0], [hut, 1.0, 0.95, 0.35], [fence, 1.3, 0, 1.35], [lamp, 0.8, 0.9, -0.55]] },
      { name: '城堡', items: [[castle, 1.2, 0, 0], [lamp, 0.85, 1.65, 0.95]] },
    ],
  },
  {
    id: 'treetop', name: '树屋群', emoji: '🌳',
    tag: '一堆篝火慢慢聚起人，最后连成吊桥相通的树上village',
    side: [bench, tent, lamp, bridge, banner],
    stages: [
      { name: '篝火', items: [[campfire, 1.0, 0, 0]] },
      { name: '火堆旁', items: [[campfire, 1.1, 0, 0], [bench, 1.0, -0.85, 0.3], [bench, 1.0, 0.85, -0.2]] },
      { name: '树屋', items: [[treehouse, 1.25, 0, 0], [campfire, 0.9, 1.05, 0.5], [bench, 0.9, -0.95, 0.4]] },
      { name: '树屋群', items: [[treehouse, 1.6, -0.25, 0], [treehouse, 1.0, 1.5, 0.65], [bridge, 1.05, 0.3, -1.4], [banner, 1.0, -1.35, 0.95]] },
    ],
  },
  {
    id: 'lighthouse', name: '灯塔', emoji: '🗼',
    tag: '一根旗杆立在崖边，最后是彻夜亮着的灯塔',
    side: [banner, boat, pier, tent, gazebo],
    stages: [
      { name: '旗杆', items: [[flagpole, 1.0, 0, 0]] },
      { name: '码头', items: [[flagpole, 1.1, -0.5, 0], [pier, 0.9, 0.75, 0.2]] },
      { name: '瞭望塔', items: [[tower, 1.35, 0, 0], [flagpole, 0.9, 1.05, 0.6]] },
      { name: '灯塔', items: [[lighthouse, 1.5, 0, 0], [pier, 1.1, 1.5, 0.55], [banner, 1.0, -1.35, 0.75]] },
    ],
  },
  {
    id: 'clocktower', name: '钟楼广场', emoji: '🔔',
    tag: '一盏灯照亮拱门，最后是能听见钟声的广场',
    side: [lamp, bench, arch, statue, gazebo],
    stages: [
      { name: '一盏灯', items: [[lamp, 1.0, 0, 0]] },
      { name: '拱门', items: [[arch, 1.0, 0, 0], [lamp, 0.9, -0.95, 0.4]] },
      { name: '钟楼', items: [[tower, 1.4, 0, 0], [arch, 0.95, 0, 1.35], [lamp, 0.85, 1.15, 0.5]] },
      { name: '钟楼广场', items: [[tower, 1.75, 0, 0], [arch, 1.1, 0, 1.75], [arch, 0.95, 0, -1.7, Math.PI], [lamp, 0.9, -1.45, 0.65], [bench, 1.0, 1.35, 0.85]] },
    ],
  },
  {
    id: 'ferris', name: '摩天轮', emoji: '🎡',
    tag: '一只气球飘起来，最后转成整座游乐园',
    side: [seesaw, banner, swing, tent, lamp],
    stages: [
      { name: '气球', items: [[balloon, 1.0, 0, 0]] },
      { name: '跷跷板', items: [[seesaw, 1.1, 0, 0], [balloon, 0.9, 0.85, -0.6]] },
      { name: '旋转木马', items: [[carousel, 1.2, 0, 0], [balloon, 0.9, 1.35, 0.5]] },
      { name: '摩天轮', items: [[ferris, 1.4, -0.15, 0, 0.62], [carousel, 0.9, 1.65, 0.8], [banner, 1.0, -1.45, 0.9]] },
    ],
  },
  {
    id: 'windmill', name: '风车村', emoji: '🌾',
    tag: '一圈栅栏围出田，最后风车整天在转',
    side: [fence, haystack, waterwheel, hut, well],
    stages: [
      { name: '栅栏', items: [[fence, 1.2, 0, 0]] },
      { name: '农舍', items: [[hut, 1.1, -0.3, 0], [fence, 1.2, 0.2, 1.1]] },
      { name: '风车', items: [[windmill, 1.35, 0, 0], [hut, 0.95, 1.3, 0.6], [fence, 1.1, -0.4, 1.3]] },
      { name: '风车村', items: [[windmill, 1.6, -0.5, -0.2], [windmill, 1.0, 1.45, 0.75], [hut, 1.05, 0.35, 1.3], [bridge, 1.0, -1.5, 1.1], [fence, 1.2, 0.9, -1.35]] },
    ],
  },
  {
    id: 'harbor', name: '港湾', emoji: '⚓',
    tag: '一小截栈桥伸进水里，最后成了会靠船的港',
    side: [pier, boat, banner, waterwheel, lamp],
    stages: [
      { name: '栈桥', items: [[pier, 1.0, 0, 0]] },
      { name: '旗与桥', items: [[pier, 1.15, 0.2, 0], [flagpole, 0.95, -1.0, 0.35]] },
      { name: '瞭望港', items: [[pier, 1.2, 0.55, 0.2], [tower, 1.2, -0.85, -0.3], [banner, 0.9, 0.6, -1.2]] },
      { name: '港湾', items: [[pier, 1.35, 0.75, 0.35], [pier, 1.0, -0.2, -1.35, 1.1], [hut, 1.15, -1.3, 0.35], [banner, 1.0, 0.85, -1.3], [lamp, 0.85, -0.35, 1.25]] },
    ],
  },
  {
    id: 'camp', name: '营地', emoji: '🏕️',
    tag: '一堆火过了夜，最后扎成整片能住下人的营地',
    side: [tent, campfire, signpost, bench, well],
    stages: [
      { name: '篝火', items: [[campfire, 1.0, 0, 0]] },
      { name: '第一顶帐篷', items: [[tent, 1.15, -0.65, 0.15], [campfire, 0.95, 0.75, -0.25]] },
      { name: '营区', items: [[tent, 1.3, -0.8, 0.2], [tent, 0.95, 0.85, 0.55], [campfire, 1.0, 0.15, -0.95], [bench, 0.9, -0.15, 1.2]] },
      { name: '营地', items: [[tent, 1.45, -1.0, 0.25], [tent, 1.05, 0.95, 0.7], [treehouse, 1.1, 0.35, -1.35], [campfire, 1.05, -0.1, 0.05], [banner, 0.95, 1.5, -0.6]] },
    ],
  },
  {
    id: 'playground', name: '秋千园', emoji: '🎠',
    tag: '一架秋千吱呀响，最后是转不停的木马和彩旗',
    side: [swing, seesaw, balloon, gazebo, lamp],
    stages: [
      { name: '秋千', items: [[swing, 1.1, 0, 0]] },
      { name: '跷跷板', items: [[swing, 1.15, -0.7, 0.1], [seesaw, 1.0, 0.85, -0.3]] },
      { name: '木马', items: [[carousel, 1.15, 0, 0], [swing, 1.0, 1.5, 0.6]] },
      { name: '秋千园', items: [[carousel, 1.35, -0.2, 0], [swing, 1.05, 1.55, 0.7], [seesaw, 1.0, -0.35, -1.5], [banner, 0.95, 1.2, -1.15], [balloon, 0.9, -1.55, 0.85]] },
    ],
  },
  {
    id: 'stones', name: '石阵', emoji: '🗿',
    tag: '一堆玛尼石垒起来，最后围成沉默的石阵',
    side: [cairn, arch, statue, signpost, lamp],
    stages: [
      { name: '石堆', items: [[cairn, 1.1, 0, 0]] },
      { name: '石与门', items: [[cairn, 1.2, -0.55, 0.2], [arch, 0.95, 0.75, -0.25]] },
      { name: '石径', items: [[cairn, 1.3, -0.7, 0.25], [cairn, 0.9, 0.9, 0.6], [arch, 1.05, 0.1, -1.15]] },
      { name: '石阵', items: [[cairn, 1.4, -0.85, 0.3], [cairn, 1.0, 1.05, 0.65], [cairn, 0.85, 0.1, 1.45], [arch, 1.15, 0.15, -1.35], [lamp, 0.9, -1.4, -0.75]] },
    ],
  },
  {
    id: 'pagoda', name: '塔院', emoji: '🏯',
    tag: '一盏石灯照着小径，最后是一层层挑檐的塔',
    side: [lamp, arch, statue, fence, bench],
    stages: [
      { name: '石灯', items: [[lamp, 1.05, 0, 0]] },
      { name: '山门', items: [[arch, 1.05, 0, 0], [lamp, 0.9, -0.9, 0.4]] },
      { name: '塔', items: [[pagoda, 0.85, 0, 0], [lamp, 0.85, 1.15, 0.5]] },
      { name: '塔院', items: [[pagoda, 1.05, 0, 0], [arch, 1.1, 0, 1.6], [statue, 0.9, -1.35, 0.7], [lamp, 0.85, 1.3, -0.6]] },
    ],
  },
  {
    id: 'greenhouse', name: '温室园', emoji: '🪴',
    tag: '一圈栅栏围出菜畦，最后是整夜透着光的玻璃暖房',
    side: [fence, haystack, well, bench, signpost],
    stages: [
      { name: '菜畦', items: [[fence, 1.25, 0, 0]] },
      { name: '水井', items: [[well, 1.0, 0, 0], [fence, 1.15, 0.1, 1.05]] },
      { name: '暖房', items: [[greenhouse, 1.1, 0, 0], [well, 0.85, 1.3, 0.55]] },
      { name: '温室园', items: [[greenhouse, 1.3, -0.15, 0], [well, 0.9, 1.45, 0.6], [haystack, 0.95, 0.2, -1.4], [fence, 1.15, -1.4, 0.9]] },
    ],
  },
  {
    id: 'observatory', name: '天文台', emoji: '🔭',
    tag: '一根旗杆指着夜空，最后是能推开圆顶看星星的台',
    side: [lamp, signpost, statue, fence, tower],
    stages: [
      { name: '旗杆', items: [[flagpole, 1.0, 0, 0]] },
      { name: '观星石', items: [[cairn, 1.15, 0, 0], [flagpole, 0.95, -0.95, 0.35]] },
      { name: '瞭望塔', items: [[tower, 1.3, 0, 0], [cairn, 0.9, 1.2, 0.55]] },
      { name: '天文台', items: [[observatory, 1.35, 0, 0], [arch, 1.0, 0, 1.7], [lamp, 0.9, -1.45, 0.7], [statue, 0.85, 1.4, -0.75]] },
    ],
  },
];

export const BLUEPRINT_MAP = Object.fromEntries(BLUEPRINTS.map(b => [b.id, b]));

/** 五座默认岛屿开局各用哪张图纸（用户没挑之前的样子，和改造前一致） */
export const DEFAULT_BLUEPRINT = {
  family: 'castle', friendship: 'treetop', passion: 'lighthouse',
  honesty: 'clocktower', goofball: 'ferris',
};

const FALLBACK_BP = BLUEPRINT_MAP.castle;

/** 岛屿 id + 用户的选择 → 那张图纸 */
export function blueprintFor(islandId, chosen) {
  if (BLUEPRINT_MAP[chosen]) return BLUEPRINT_MAP[chosen];
  if (islandId === 'family' && new Date().getMonth() === 11) return BLUEPRINT_MAP.christmas;
  return BLUEPRINT_MAP[DEFAULT_BLUEPRINT[islandId]] || FALLBACK_BP;
}

/** 记忆数 → 地标处在第几阶段 */
export const STAGE_AT = [0, 3, 8, 15];
export function stageFor(n) {
  let k = 0;
  for (let i = 0; i < STAGE_AT.length; i++) if (n >= STAGE_AT[i]) k = i;
  return k;
}

/**
 * 生成中央地标的全部阶段。四座建筑一次造好，
 * 之后只切 visible，记忆攒够了整座换掉。
 */
export function makeLandmarkStages(islandId, chosen, rand, surfaceY) {
  const bp = blueprintFor(islandId, chosen);
  const y0 = surfaceY(0, 0) + (bp.baseLift || 0);
  return bp.stages.map(({ items, height }) => {
    const solid = [], glow = [], spinners = [];
    for (const [fn, sc, x, z, rot = 0] of items) {
      const b = fn(rand);
      const place = parts => {
        const g = mergeGeometries(parts);
        g.scale(sc, sc, sc);
        if (rot) g.rotateY(rot);
        g.translate(x, y0, z);
        return g;
      };
      if (b.solid.length) solid.push(place(b.solid));
      if (b.glow.length) glow.push(place(b.glow));
      if (b.spin) spinners.push(liftSpinner(b.spin, sc, x, y0, z, rot));
    }
    return {
      yaw: bp.yaw || 0,
      labelHeight: height ? y0 + height + 0.85 : 3.7,
      solid: solid.length ? mergeGeometries(solid) : null,
      glow: glow.length ? mergeGeometries(glow) : null,
      spinners,
    };
  });
}

/**
 * 会转的部件要绕自己的枢轴转，所以把几何平移到以枢轴为原点，
 * 枢轴本身的位置交给外层 Group 去摆。
 */
export function liftSpinner(spin, sc, x, y0, z, yaw = 0) {
  const [px, py, pz] = spin.pivot;
  const lift = parts => {
    const g = mergeGeometries(parts);
    g.translate(-px, -py, -pz);
    g.scale(sc, sc, sc);
    return g;
  };
  // 建筑整体转过 yaw，枢轴的位置也要跟着转（转轴本身交给外层 Group）
  const sx = px * sc, sy = py * sc, sz = pz * sc;
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  return {
    solid: spin.solid.length ? lift(spin.solid) : null,
    glow: spin.glow.length ? lift(spin.glow) : null,
    axis: spin.axis,
    speed: spin.speed,
    yaw,
    pos: [x + sx * c + sz * sn, y0 + sy, z - sx * sn + sz * c],
  };
}

/**
 * 按解锁顺序生成这座岛的建筑，返回可用 drawRange 逐个"建成"的几何。
 * solid 和 glow 是两条并行的偏移表，解锁到第 k 个建筑时一起推进。
 */
export function makeStructures(islandId, chosen, rand, surfaceY, spots) {
  const line = blueprintFor(islandId, chosen).side;
  const solidParts = [], glowParts = [], spinners = [];
  const solidOff = [0], glowOff = [0];
  let sa = 0, ga = 0, units = 0;

  for (let i = 0; i < line.length && i < spots.length; i++) {
    const b = line[i](rand);
    const [x, z] = spots[i];
    const y = surfaceY(x, z) - 0.02;
    const rot = rand() * Math.PI * 2;

    const place = geo => {
      geo.rotateY(rot);
      geo.translate(x, y, z);
      return geo;
    };

    const solid = place(mergeGeometries(b.solid));
    solidParts.push(solid);
    sa += solid.attributes.position.count;

    if (b.glow.length) {
      const glow = place(mergeGeometries(b.glow));
      glowParts.push(glow);
      ga += glow.attributes.position.count;
    }
    if (b.spin) {
      const sp = liftSpinner(b.spin, 1, x, y, z);
      sp.geo = null;
      const [px, py, pz] = b.spin.pivot;
      sp.pos = [x, y, z];
      // 建筑整体绕 rot 转过，枢轴也要跟着转
      sp.pos = [
        x + (px * Math.cos(rot) + pz * Math.sin(rot)),
        y + py,
        z + (-px * Math.sin(rot) + pz * Math.cos(rot)),
      ];
      sp.yaw = rot;
      sp.unit = units;
      spinners.push(sp);
    }
    solidOff.push(sa);
    glowOff.push(ga);
    units++;
  }

  return {
    solidGeo: solidParts.length ? mergeGeometries(solidParts) : null,
    glowGeo: glowParts.length ? mergeGeometries(glowParts) : null,
    solidOff, glowOff, units, spinners,
  };
}
