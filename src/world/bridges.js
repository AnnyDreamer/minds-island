// 岛与岛之间的光桥。
//
// 养大一座岛，和养出一段关系，是两件事。这一层管的是后者：
// 两座岛都攒够记忆，它们之间才浮现一条桥 —— 只把一座岛喂得再满，
// 桥也不会出现。
//
// 桥不存任何数据，强度完全由两座岛当前的记忆数推出来，
// 所以时间轴往回拖的时候，桥会自己跟着退回去。
import * as THREE from 'three';
import { R } from './terrain.js';

const SEG = 30;        // 弧线采样段数
const DOTS = 14;       // 沿桥流动的光点
const MIN_LINK = 2;    // 两座岛都至少这么多条记忆，桥才开始浮现
const FULL_AT = 7;     // 到这么多条时桥最亮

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

    const ids = [...islands.keys()];
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++)
        this.links.push(this.makeLink(ids[i], ids[j]));

    this._A = new THREE.Vector3();
    this._B = new THREE.Vector3();
    this._C = new THREE.Vector3();
    this._d = new THREE.Vector3();
  }

  makeLink(ida, idb) {
    const ca = this.islands.get(ida).baseColor;
    const cb = this.islands.get(idb).baseColor;
    const n = SEG + 1;

    const mk = (count, gradient) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      const col = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const c = ca.clone().lerp(cb, gradient ? i / (count - 1) : 0.5);
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return geo;
    };

    const geo = mk(n, true);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    line.raycast = () => {};

    // 光点的颜色每帧跟着它当前走到哪儿变，所以这里先不按位置铺
    const dgeo = mk(DOTS, false);
    const dots = new THREE.Points(dgeo, new THREE.PointsMaterial({
      vertexColors: true, size: 0.3, sizeAttenuation: true,
      transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    dots.raycast = () => {};

    this.group.add(line, dots);
    return { ida, idb, line, dots, geo, dgeo, ca, cb, strength: 0, shown: 0, was: false };
  }

  /** 二次贝塞尔上取一点，写进 arr 的第 i 个位置 */
  _curve(u, A, B, C, arr, i) {
    const v = 1 - u, a = v * v, b = 2 * v * u, c = u * u;
    arr[i * 3]     = a * A.x + b * C.x + c * B.x;
    arr[i * 3 + 1] = a * A.y + b * C.y + c * B.y;
    arr[i * 3 + 2] = a * A.z + b * C.z + c * B.z;
  }

  /**
   * 只重算强度，不动几何。HUD 要立刻拿到桥数时单独调，
   * 不然得等下一帧 update 跑完才对得上。
   */
  recount() {
    for (const L of this.links) {
      const ia = this.islands.get(L.ida), ib = this.islands.get(L.idb);
      if (!ia || !ib) continue;
      // 取小的那个 —— 一段关系由弱的那一头决定，把一座岛喂再满也没用
      const m = Math.min(ia.moments.length, ib.moments.length);
      L.strength = m < MIN_LINK ? 0 : Math.min(1, (m - MIN_LINK + 1) / (FULL_AT - MIN_LINK + 1));
      if (L.strength > 0 && !L.was && this.onLink) this.onLink(L.ida, L.idb);
      L.was = L.strength > 0;
    }
    return this.count;
  }

  update(t, dt) {
    const { _A: A, _B: B, _C: C, _d: d } = this;
    this.recount();

    for (const L of this.links) {
      const ia = this.islands.get(L.ida), ib = this.islands.get(L.idb);
      if (!ia || !ib) continue;

      L.shown += (L.strength - L.shown) * Math.min(1, dt * 2.2);

      // 专注某座岛时其余的会被缩走，那些桥跟着一起消失
      const vis = L.shown > 0.012 && ia.group.visible && ib.group.visible;
      L.line.visible = L.dots.visible = vis;
      if (!vis) continue;

      // 端点贴着岛缘，而不是岛心 —— 岛长大时桥也跟着往外挪
      A.copy(ia.group.position);
      B.copy(ib.group.position);
      d.copy(B).sub(A).normalize();
      A.addScaledVector(d, R * ia.land.scale.x * 0.94);
      B.addScaledVector(d, -R * ib.land.scale.x * 0.94);

      // 控制点：往下垂成悬索，同时往外推一点，绕开中央的大脑总部
      const dist = A.distanceTo(B);
      C.copy(A).add(B).multiplyScalar(0.5);
      d.set(C.x, 0, C.z);
      if (d.lengthSq() > 0.04) d.normalize(); else d.set(0, 0, 1);
      C.addScaledVector(d, dist * 0.10);
      C.y -= dist * 0.22;

      const p = L.geo.attributes.position.array;
      for (let i = 0; i <= SEG; i++) this._curve(i / SEG, A, B, C, p, i);
      L.geo.attributes.position.needsUpdate = true;
      L.line.material.opacity = L.shown * 0.5;

      // 光点从一头流向另一头，桥越强流得越密越亮
      const dp = L.dgeo.attributes.position.array;
      const dc = L.dgeo.attributes.color.array;
      for (let k = 0; k < DOTS; k++) {
        const u = ((k / DOTS) + t * 0.055) % 1;
        this._curve(u, A, B, C, dp, k);
        const c = L.ca.clone().lerp(L.cb, u);
        dc[k * 3] = c.r; dc[k * 3 + 1] = c.g; dc[k * 3 + 2] = c.b;
      }
      L.dgeo.attributes.position.needsUpdate = true;
      L.dgeo.attributes.color.needsUpdate = true;
      L.dots.material.opacity = L.shown * 0.85;
      L.dots.material.size = 0.14 + L.shown * 0.2;
    }
  }

  /** 当前已经架起来的桥有几条 */
  get count() {
    return this.links.filter(L => L.strength > 0).length;
  }
}
