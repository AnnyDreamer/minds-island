// 岛与岛之间的交通线。
//
// 养大一座岛，和养出一段关系，是两件事。这一层管的是后者：
// 两座岛都攒够记忆，它们之间才通上路 —— 只把一座岛喂得再满，路也不会出现。
//
// 每对岛通的东西不一样：公路、铁路、缆车、过山车。类型按岛对固定分配，
// 不随机跳，所以「家庭岛到淘气岛是过山车」这件事是稳定的、认得住的。
//
// 路不存任何数据，强度完全由两座岛当前的记忆数推出来，
// 所以时间轴往回拖，路会自己退回去、车会自己变少。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, tint } from './terrain.js';

const SEG = 46;        // 曲线采样段数
const MIN_LINK = 2;    // 两座岛都至少这么多条记忆，路才开始出现
const FULL_AT = 7;     // 到这么多条时路最热闹

const ASPHALT = [0.17, 0.17, 0.21];
const KERB    = [0.55, 0.56, 0.64];
const STEEL   = [0.52, 0.54, 0.62];
const BALLAST = [0.26, 0.24, 0.26];
const CABLE   = [0.42, 0.44, 0.52];
const RAILING = [0.62, 0.40, 0.34];

/**
 * 四种线路。
 * sag 下垂多深，wave 上下起伏几个来回（只有过山车有），
 * decks 是沿曲线铺的带子：[横向偏移, 垂直偏移, 半宽, 颜色]
 */
const SPEC = {
  road: {
    name: '公路', emoji: '🛣️', sag: 0.22, wave: 0, cars: 4, speed: 0.055, both: true,
    decks: [[0, 0, 0.62, ASPHALT], [-0.62, 0.05, 0.05, KERB], [0.62, 0.05, 0.05, KERB]],
    ride: 'car', lift: 0.13, lane: 0.26,
  },
  rail: {
    name: '铁路', emoji: '🚂', sag: 0.20, wave: 0, cars: 1, speed: 0.038, both: false,
    decks: [[0, -0.04, 0.46, BALLAST], [-0.26, 0.03, 0.055, STEEL], [0.26, 0.03, 0.055, STEEL]],
    ride: 'train', lift: 0.14, lane: 0,
  },
  cable: {
    name: '缆车', emoji: '🚡', sag: 0.38, wave: 0, cars: 4, speed: 0.028, both: true,
    decks: [[-0.16, 0, 0.035, CABLE], [0.16, 0, 0.035, CABLE]],
    ride: 'gondola', lift: -0.26, lane: 0.16,   // 挂杆顶端正好落在缆索上
  },
  coaster: {
    name: '过山车', emoji: '🎢', sag: 0.14, wave: 0.075, cars: 2, speed: 0.10, both: false,
    decks: [[0, 0, 0.30, RAILING], [-0.30, 0.09, 0.04, STEEL], [0.30, 0.09, 0.04, STEEL]],
    ride: 'coaster', lift: 0.12, lane: 0,
  },
};
const TYPES = Object.keys(SPEC);

// ── 跑在上面的东西 ──────────────────────────────────────
// 都用发光材质：远看就是原来那串流动的光点，近看才是具体的车。

const box = (w, h, d, x, y, z) => {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g;
};
const glue = (parts) => mergeGeometries(parts);
const lit = c => [c[0] * 2.1, c[1] * 2.1, c[2] * 2.1];

function carGeo(c) {
  const body = lit(c), glass = [2.6, 2.4, 1.6];
  return glue([
    tint(box(0.30, 0.12, 0.20, 0, 0.10, 0).toNonIndexed(), ...body),
    tint(box(0.17, 0.10, 0.17, -0.01, 0.21, 0).toNonIndexed(), ...glass),
    tint(box(0.05, 0.05, 0.22, 0.16, 0.10, 0).toNonIndexed(), 3.0, 2.8, 2.2),
  ]);
}

function trainGeo(c) {
  const body = lit(c), glass = [2.4, 2.2, 1.5];
  const parts = [
    tint(box(0.40, 0.20, 0.24, 0.30, 0.14, 0).toNonIndexed(), ...body),
    tint(box(0.14, 0.14, 0.14, 0.44, 0.31, 0).toNonIndexed(), ...lit(c)),
    tint(box(0.06, 0.06, 0.24, 0.52, 0.14, 0).toNonIndexed(), 3.2, 3.0, 2.4),
  ];
  for (const x of [-0.10, -0.56]) {
    parts.push(tint(box(0.38, 0.17, 0.22, x, 0.13, 0).toNonIndexed(), ...body));
    parts.push(tint(box(0.30, 0.07, 0.23, x, 0.17, 0).toNonIndexed(), ...glass));
  }
  return glue(parts);
}

function gondolaGeo(c) {
  return glue([
    tint(box(0.035, 0.26, 0.035, 0, 0.13, 0).toNonIndexed(), 0.6, 0.62, 0.7),
    tint(box(0.24, 0.22, 0.24, 0, -0.10, 0).toNonIndexed(), ...lit(c)),
    tint(box(0.26, 0.08, 0.26, 0, 0.01, 0).toNonIndexed(), 2.2, 2.1, 1.6),
  ]);
}

function coasterGeo(c) {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const x = 0.16 - i * 0.20;
    parts.push(tint(box(0.17, 0.13, 0.19, x, 0.10, 0).toNonIndexed(), ...lit(c)));
    // 举着手的小人
    parts.push(tint(box(0.06, 0.07, 0.06, x, 0.21, 0).toNonIndexed(), 2.4, 2.0, 1.7));
  }
  return glue(parts);
}

const RIDES = { car: carGeo, train: trainGeo, gondola: gondolaGeo, coaster: coasterGeo };

export class Bridges {
  /**
   * @param {Map<string, Island>} islands 岛屿表本身（不是快照）——
   *   换地貌会把某座岛整个重建，这里每帧从表里取，才不会攥着失效的旧对象。
   */
  constructor(islands) {
    this.islands = islands;
    this.group = new THREE.Group();
    this.links = [];
    this.onLink = null;

    // 材质是所有路共用的，所以强度不能靠 opacity 表达（那会让所有路一起淡）。
    // 改成路自己「长宽」出来：刚通时是窄窄一条，越走越密才铺满。
    this.deckMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.85, metalness: 0.15,
      flatShading: true, side: THREE.DoubleSide,
    });
    this.rideMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

    const ids = [...islands.keys()];
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++)
        // 类型按下标定死，同一对岛永远通同一种东西
        this.links.push(this.makeLink(ids[i], ids[j], TYPES[(i * 7 + j * 3) % TYPES.length]));

    this._A = new THREE.Vector3();
    this._B = new THREE.Vector3();
    this._C = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._t = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._q = new THREE.Vector3();
    // 曲线采样点缓存，几何和载具都从这里取，一帧只算一次
    this._pts = Array.from({ length: SEG + 1 }, () => new THREE.Vector3());
  }

  /**
   * 世界长出一座新岛：给它和每一座老岛都补一条路。
   * 类型仍然按下标定死，所以同一对岛通的永远是同一种东西。
   */
  addIsland(id) {
    if (!this.islands.has(id)) return;
    const others = [...this.islands.keys()].filter(x => x !== id);
    const base = this.links.length;
    others.forEach((other, k) => {
      this.links.push(this.makeLink(other, id, TYPES[(base + k * 3) % TYPES.length]));
    });
  }

  /** 一条沿曲线铺开的带子：SEG+1 个截面，每个两个顶点，拓扑固定只更新位置 */
  makeDeck(color) {
    const n = SEG + 1;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    const col = new Float32Array(n * 2 * 3);
    for (let i = 0; i < n * 2; i++) {
      col[i * 3] = color[0]; col[i * 3 + 1] = color[1]; col[i * 3 + 2] = color[2];
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const idx = [];
    for (let i = 0; i < SEG; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    geo.setIndex(idx);
    return geo;
  }

  makeLink(ida, idb, type) {
    const spec = SPEC[type];
    const ca = this.islands.get(ida).baseColor;
    const cb = this.islands.get(idb).baseColor;

    const decks = spec.decks.map(([side, up, hw, color]) => {
      const geo = this.makeDeck(color);
      const mesh = new THREE.Mesh(geo, this.deckMat);
      mesh.raycast = () => {};
      mesh.visible = false;
      this.group.add(mesh);
      return { geo, mesh, side, up, hw };
    });

    // 载具颜色：一半用这头岛的色，一半用那头的，一眼看得出是谁通向谁
    const rides = [];
    for (let k = 0; k < spec.cars; k++) {
      const c = (spec.both && k % 2) ? cb : ca;
      const mesh = new THREE.Mesh(RIDES[spec.ride]([c.r, c.g, c.b]), this.rideMat);
      mesh.raycast = () => {};
      mesh.visible = false;
      // 双向的线路里，奇数号往回开
      mesh.userData.back = spec.both && k % 2 === 1;
      mesh.userData.at = k / spec.cars;
      this.group.add(mesh);
      rides.push(mesh);
    }

    return { ida, idb, type, spec, decks, rides, strength: 0, shown: 0, was: false };
  }

  /**
   * 只重算强度，不动几何。HUD 要立刻拿到路数时单独调，
   * 不然得等下一帧 update 跑完才对得上。
   */
  recount() {
    for (const L of this.links) {
      const ia = this.islands.get(L.ida), ib = this.islands.get(L.idb);
      if (!ia || !ib) continue;
      // 取小的那个 —— 一段关系由弱的那一头决定，把一座岛喂再满也没用
      const m = Math.min(ia.moments.length, ib.moments.length);
      L.strength = m < MIN_LINK ? 0 : Math.min(1, (m - MIN_LINK + 1) / (FULL_AT - MIN_LINK + 1));
      if (L.strength > 0 && !L.was && this.onLink) this.onLink(L.ida, L.idb, L.spec);
      L.was = L.strength > 0;
    }
    return this.count;
  }

  /** 曲线上取一点。过山车在这里多叠一段上下起伏。 */
  _at(u, A, B, C, wave, dist, out) {
    const v = 1 - u, a = v * v, b = 2 * v * u, c = u * u;
    out.set(
      a * A.x + b * C.x + c * B.x,
      a * A.y + b * C.y + c * B.y,
      a * A.z + b * C.z + c * B.z
    );
    // 两端压平，免得车刚上路就腾空
    if (wave) out.y += Math.sin(u * Math.PI * 5) * dist * wave * Math.sin(u * Math.PI);
    return out;
  }

  update(t, dt) {
    const { _A: A, _B: B, _C: C, _d: d, _up: UP, _t: TAN, _s: SIDE, _p: P, _q: Q } = this;
    this.recount();

    for (const L of this.links) {
      const ia = this.islands.get(L.ida), ib = this.islands.get(L.idb);
      if (!ia || !ib) continue;

      L.shown += (L.strength - L.shown) * Math.min(1, dt * 2.2);

      // 专注某座岛时其余的会被缩走，那些路跟着一起消失
      const vis = L.shown > 0.012 && ia.group.visible && ib.group.visible;
      if (!vis) {
        for (const dk of L.decks) dk.mesh.visible = false;
        for (const r of L.rides) r.visible = false;
        continue;
      }

      // 端点贴着岛缘，而不是岛心 —— 岛长大时路也跟着往外挪
      A.copy(ia.group.position);
      B.copy(ib.group.position);
      d.copy(B).sub(A).normalize();
      A.addScaledVector(d, R * ia.land.scale.x * 0.94);
      B.addScaledVector(d, -R * ib.land.scale.x * 0.94);

      // 控制点：往下垂，同时往外推一点，绕开中央的大脑总部
      const dist = A.distanceTo(B);
      const spec = L.spec;
      C.copy(A).add(B).multiplyScalar(0.5);
      d.set(C.x, 0, C.z);
      if (d.lengthSq() > 0.04) d.normalize(); else d.set(0, 0, 1);
      C.addScaledVector(d, dist * 0.10);
      C.y -= dist * spec.sag;

      // 采样一遍，几何和载具共用
      for (let i = 0; i <= SEG; i++) this._at(i / SEG, A, B, C, spec.wave, dist, this._pts[i]);

      // 铺带子
      // 路面随强度变宽，最窄也有 4 成，一通车就看得见
      const grow = 0.4 + 0.6 * L.shown;
      for (const dk of L.decks) {
        dk.mesh.visible = true;
        const hw = dk.hw * grow;
        const arr = dk.geo.attributes.position.array;
        for (let i = 0; i <= SEG; i++) {
          const p = this._pts[i];
          TAN.copy(this._pts[Math.min(SEG, i + 1)]).sub(this._pts[Math.max(0, i - 1)]).normalize();
          SIDE.crossVectors(TAN, UP).normalize();
          const cx = p.x + SIDE.x * dk.side, cy = p.y + dk.up, cz = p.z + SIDE.z * dk.side;
          const j = i * 6;
          arr[j]     = cx + SIDE.x * hw; arr[j + 1] = cy; arr[j + 2] = cz + SIDE.z * hw;
          arr[j + 3] = cx - SIDE.x * hw; arr[j + 4] = cy; arr[j + 5] = cz - SIDE.z * hw;
        }
        dk.geo.attributes.position.needsUpdate = true;
        // 材质是 flatShading，着色器自己按面算法线，这里不用 computeVertexNormals
      }

      // 跑在上面的东西：强度越高，路上越热闹
      const live = Math.max(1, Math.round(spec.cars * L.shown));
      L.rides.forEach((r, k) => {
        r.visible = k < live;
        if (!r.visible) return;
        r.userData.at = (r.userData.at + spec.speed * dt) % 1;
        const u = r.userData.back ? 1 - r.userData.at : r.userData.at;
        this._at(u, A, B, C, spec.wave, dist, P);
        // 朝向：看着前方一点点的地方
        const ahead = r.userData.back ? Math.max(0, u - 0.02) : Math.min(1, u + 0.02);
        this._at(ahead, A, B, C, spec.wave, dist, Q);
        TAN.copy(Q).sub(P).normalize();
        SIDE.crossVectors(TAN, UP).normalize();
        r.position.copy(P).addScaledVector(SIDE, r.userData.back ? -spec.lane : spec.lane);
        r.position.y += spec.lift;
        r.lookAt(Q.x, Q.y + spec.lift, Q.z);
        r.rotateY(-Math.PI / 2);   // 车头朝 +X，转过来对上切线
      });

    }
  }

  /** 当前已经通了的路有几条 */
  get count() {
    return this.links.filter(L => L.strength > 0).length;
  }

  /** 某两座岛之间通的是什么，给 UI 用 */
  specOf(ida, idb) {
    const L = this.links.find(l =>
      (l.ida === ida && l.idb === idb) || (l.ida === idb && l.idb === ida));
    return L ? L.spec : null;
  }
}
