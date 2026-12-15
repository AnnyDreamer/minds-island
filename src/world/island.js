import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD, EMOTION_MAP } from '../config.js';
import { weightsOf } from '../emotions.js';
import { makeEdge, makeSurface, makeTopGeometry, makeRockGeometry } from './terrain.js';
import { makeGrowth, makeGrowthTop, makeCrags, makeMotes, makePond, scatter } from './props.js';
import { makeStructures, makeLandmarkStages, stageFor } from './buildings.js';
import { terrainFor } from './terrains.js';

const _tmp = new THREE.Vector3();

/**
 * 岩体材质：自发光按高度衰减。
 * 不这么做的话记忆一多，整个倒锥都会亮起来，像个蛋筒。
 */
function rockMaterial(color = '#655d7d') {
  const mat = new THREE.MeshStandardMaterial({
    color, vertexColors: true,
    roughness: 0.96, metalness: 0.02, flatShading: true,
    emissive: '#000000', emissiveIntensity: 0,
  });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vGlowFade;')
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvGlowFade = smoothstep(-2.6, 0.15, position.y);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlowFade;')
      .replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlowFade * vGlowFade;');
  };
  return mat;
}

/**
 * 草木材质：树、藤蔓、石头。颜色是造几何时就烧进顶点色的（props.js 的 tint()），
 * 这里只负责一件事 —— 岛荒了以后把它们往冷灰里退。
 *
 * 这里曾经还按季节给叶子换色。拿掉了 —— 树四季长青。原因在 seasons.js：
 * 共用一个材质就没法在着色器里分清谁是叶子、谁是茅草屋顶，只能猜。
 *
 * 建筑不走这条材质，走下面的 structMaterial()。
 */
const _ash = new THREE.Color(), _ash2 = new THREE.Color();

function floraMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true,
  });
  const uni = { uWither: { value: 0 } };
  mat.userData.wither = uni;

  mat.onBeforeCompile = shader => {
    shader.uniforms.uWither = uni.uWither;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWither;')
      .replace('#include <color_fragment>', `
      #ifdef USE_COLOR
        vec3 leafCol = vColor;
        // 荒了：整棵树往冷灰里退 —— 不是变暗，是颜色淡出去。
        // 退到 0.5 就停：留得住一点绿，看着是「这曾经是绿的，现在淡了」，
        // 退满了只剩一片灰，说的是「这里什么都没有过」—— 那不是同一句话。
        if (uWither > 0.001) {
          float ash = dot(leafCol, vec3(0.34, 0.50, 0.16));
          leafCol = mix(leafCol, vec3(ash * 0.92, ash * 0.95, ash * 1.07), uWither * 0.50);
        }
        diffuseColor.rgb *= leafCol;
      #endif
      `);
  };
  return mat;
}

/**
 * 建筑材质：和草木分开的一层皮。
 *
 * 分开是因为它们本来就不是一回事。荒是「人不来了」，草木会跟着淡下去，
 * 房子不会 —— 木头还是木色，红瓦还是红瓦，只是没人推那扇门了。
 * 「人走了，房子还在」比「连房子一起褪成灰」说得准。
 *
 * 顺带修掉一个共用材质白捡的毛病：荒岛上建筑和树被推成同一个冷灰，
 * 只剩亮度差，一眼分不出哪个是房子哪个是树。
 * 建筑的光（窗户、灯）归 glowMat 管，那一层该灭还是灭。
 */
function structMaterial() {
  return new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true,
  });
}

/** 第 i 颗记忆球落在第几圈、圈里第几格（外圈容量更大） */
function ringSlot(i) {
  const per = WORLD.orbPerRing || 8;
  const grow = WORLD.orbRingGrow || 0;
  let ring = 0, base = 0;
  while (ring < 64) {
    const cap = Math.max(1, per + ring * grow);
    if (i < base + cap) return { ring, slot: i - base, cap };
    base += cap;
    ring++;
  }
  return { ring: 63, slot: 0, cap: 1 };
}

export function rnd(seed) {
  let s = seed;
  return () => (s = (s * 9301 + 49297) % 233280) / 233280;
}

export class Island {
  constructor(def, index, total) {
    this.def = def;
    this.index = index;
    this.moments = [];
    this.orbs = [];
    this.baseColor = new THREE.Color(def.color);
    this.blueprintId = def.blueprint || null;   // 这座岛选的图纸，null = 用默认那张
    this.terrainId = def.terrain || null;       // 这座岛选的地貌，null = 草原
    this.terrain = terrainFor(this.terrainId);
    this.ground = new THREE.Color(this.terrain.ground);
    this.tint = this.baseColor.clone();
    this._pulse = 0;

    this.home = new THREE.Vector3();
    this.setSlot(index, total);

    this.group = new THREE.Group();
    this.group.position.copy(this.home);
    this.group.rotation.y = -this.angle;
    this.group.userData.island = this;

    // 岛屿本体单独一层：记忆越多，这一层整体长大
    this.land = new THREE.Group();
    this.land.userData.island = this;
    this.group.add(this.land);
    this.landTarget = 1;
    this.dimTarget = 1;      // 专注某座岛时，其余的缩走
    this.wither = 0;         // 荒度：很久没有新记忆，这座岛的光会淡下去
    this._moteFade = 1;

    this.build();
  }

  /** 把一个会转的部件挂进场景：外层摆枢轴，内层每帧自转 */
  _mountSpinner(sp) {
    const outer = new THREE.Group();
    outer.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
    outer.rotation.y = sp.yaw || 0;
    outer.visible = false;
    const inner = new THREE.Group();
    if (sp.solid) inner.add(new THREE.Mesh(sp.solid, this.structMat));
    if (sp.glow) {
      const g = new THREE.Mesh(sp.glow, this.glowMat);
      g.raycast = () => {};
      inner.add(g);
    }
    outer.add(inner);
    this.land.add(outer);
    const rec = { outer, inner, axis: sp.axis, speed: sp.speed };
    this.spins.push(rec);
    return rec;
  }

  /**
   * 中央地标 + 周边建筑 —— 这座岛上唯一由「图纸」决定的部分。
   * 单独成一段，所以换图纸时只重建这些，地表、草木、记忆球都不动。
   *
   * 用的是独立的随机流（不是 build() 里那条），这样反复换图纸再换回来，
   * 建筑的朝向和细节还是同一个样子，不会每次都抖一下。
   */
  buildBlueprint() {
    const rand = rnd(9000 + this.index * 137);
    const bp = this.blueprintId;
    const struct = makeStructures(this.def.id, bp, rand, this.surfaceY, this.lots);

    // 四个阶段一次造好，记忆攒够了整座换掉
    this.stages = makeLandmarkStages(this.def.id, bp, rand, this.surfaceY).map(st => {
      const pair = { solid: null, glow: null, spins: [] };
      if (st.solid) {
        pair.solid = new THREE.Mesh(st.solid, this.structMat);
        pair.solid.visible = false;
        pair.solid.userData.island = this;
        this.land.add(pair.solid);
      }
      if (st.glow) {
        pair.glow = new THREE.Mesh(st.glow, this.glowMat);
        pair.glow.visible = false;
        pair.glow.raycast = () => {};
        this.land.add(pair.glow);
      }
      for (const sp of st.spinners) pair.spins.push(this._mountSpinner(sp));
      if (pair.solid) pair.solid.rotation.y = st.yaw;
      if (pair.glow) pair.glow.rotation.y = st.yaw;
      pair.labelHeight = st.labelHeight;
      return pair;
    });
    this._stage = -1;

    // 周边建筑：每 2.5 条记忆盖起一座
    this.structSeq = struct;
    if (struct.solidGeo) {
      this.structures = new THREE.Mesh(struct.solidGeo, this.structMat);
      this.structures.geometry.setDrawRange(0, 0);
      this.structures.userData.island = this;
      this.land.add(this.structures);
    }
    if (struct.glowGeo) {
      this.structGlow = new THREE.Mesh(struct.glowGeo, this.glowMat);
      this.structGlow.geometry.setDrawRange(0, 0);
      this.structGlow.raycast = () => {};
      this.land.add(this.structGlow);
    }
    // 周边建筑里的转动件（比如风车），跟着它那一座一起解锁
    this.structSpins = (struct.spinners || []).map(sp => {
      const rec = this._mountSpinner(sp);
      rec.unit = sp.unit;
      return rec;
    });
  }

  /**
   * 颗粒层每帧的动静。
   * 不漂移的（萤火虫）沿用原来那套：整体上下浮 + 慢慢转。
   * 会漂移的（雪往下、余烬往上、浮尘横着走）逐点挪，出了范围绕回来，
   * 60 个点，每帧改一次 Float32Array，便宜得可以忽略。
   */
  driftMotes(t, dt) {
    const m = this.terrain.motes;
    const mat = this.motes.material;
    mat.opacity = (m.opacity[0] + Math.sin(t * 1.6 + this.phase) * m.opacity[1]) * this._moteFade;

    if (!m.drift) {
      this.motes.position.y = Math.sin(t * 0.55 + this.phase) * 0.16;
      this.motes.rotation.y = t * 0.045;
      return;
    }
    // 整体左右飘一点，看起来像有风
    this.motes.position.x = Math.sin(t * 0.7 + this.phase) * m.sway;

    const p = this.motes.geometry.attributes.position.array;
    const [dx, dy, dz] = m.drift;
    const loY = this.moteLo, spanY = this.moteSpan;
    const loXZ = -this.moteR, spanXZ = this.moteR * 2;
    const wrap = (v, lo, span) => (v < lo ? v + span : v > lo + span ? v - span : v);

    for (let i = 0; i < this.moteCount; i++) {
      const j = i * 3;
      p[j]     = wrap(p[j] + dx * dt, loXZ, spanXZ);
      p[j + 1] = wrap(p[j + 1] + dy * dt, loY, spanY);
      p[j + 2] = wrap(p[j + 2] + dz * dt, loXZ, spanXZ);
    }
    this.motes.geometry.attributes.position.needsUpdate = true;
  }

  /** 拆掉当前图纸造出来的一切，几何要显式 dispose，否则换几次就吃满显存 */
  clearBlueprint() {
    const drop = m => {
      if (!m) return;
      if (m.parent) m.parent.remove(m);
      if (m.geometry) m.geometry.dispose();
    };
    const dropSpin = rec => {
      if (!rec) return;
      for (const c of rec.inner.children) if (c.geometry) c.geometry.dispose();
      if (rec.outer.parent) rec.outer.parent.remove(rec.outer);
      const i = this.spins.indexOf(rec);
      if (i >= 0) this.spins.splice(i, 1);
    };
    for (const pair of this.stages || []) {
      drop(pair.solid);
      drop(pair.glow);
      pair.spins.forEach(dropSpin);
    }
    (this.structSpins || []).forEach(dropSpin);
    drop(this.structures);
    drop(this.structGlow);
    this.stages = [];
    this.structSpins = [];
    this.structures = null;
    this.structGlow = null;
  }

  /**
   * 拆掉整座岛。换地貌改的是地表、岩体、草木的颜色和形态，
   * 不像换图纸那样能局部重来，所以整座重建 —— 地形种子是定死的，
   * 重建出来还是同一座岛的轮廓，只是换了层皮。
   */
  dispose() {
    this.clearBlueprint();
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); }
    });
    if (this.group.parent) this.group.parent.remove(this.group);
  }

  /** 换一张图纸。岛上已有的记忆不动，只是这座岛照着新图纸重新长一遍。 */
  setBlueprint(id) {
    if (id === this.blueprintId) return false;
    this.blueprintId = id;
    this.clearBlueprint();
    this.buildBlueprint();
    this.refresh(this.moments);
    this.pulse();
    return true;
  }

  build() {
    const rand = rnd(1000 + this.index * 137);
    const edge = makeEdge(rand);
    const surfaceY = makeSurface(rand);
    this.surfaceY = surfaceY;

    // 先给建筑挑地方，草木再绕开它们长
    const lots = scatter(rand, surfaceY, 5, 0.92, 1.15, 2.35);
    this.lots = lots;

    // ── 地表：顶点色只管明暗与土质，情绪色由 material.color 相乘
    this.topMat = new THREE.MeshStandardMaterial({
      color: this.ground.clone().lerp(this.baseColor, this.terrain.tintMix), vertexColors: true,
      roughness: 0.84, metalness: 0.03, flatShading: true,
      emissive: this.baseColor.clone(), emissiveIntensity: 0.05,
    });
    this.top = new THREE.Mesh(makeTopGeometry(edge, surfaceY, this.terrain).toNonIndexed(), this.topMat);
    this.land.add(this.top);

    // ── 草和花：和地表同材质，但按记忆数逐件长出来
    const gt = makeGrowthTop(rand, surfaceY, lots, this.terrain);
    this.growthTop = new THREE.Mesh(gt.geo, this.topMat);
    this.growthTopSeq = gt;
    this.growthTop.geometry.setDrawRange(0, 0);
    this.land.add(this.growthTop);

    // ── 岩体 + 崖壁碎石
    this.rock = new THREE.Mesh(
      mergeGeometries([
        makeRockGeometry(edge, rand, this.terrain).toNonIndexed(),
        makeCrags(rand, edge),
      ]),
      rockMaterial(this.terrain.rock)
    );
    this.land.add(this.rock);

    const floraMat = floraMaterial();
    this.floraMat = floraMat;
    this.structMat = structMaterial();

    // ── 树、石、藤蔓：记忆越多，长出来的越多
    const gr = makeGrowth(rand, surfaceY, edge, lots, this.terrain);
    this.growth = new THREE.Mesh(gr.geo, floraMat);
    this.growthSeq = gr;
    this.growth.geometry.setDrawRange(0, 0);
    this.land.add(this.growth);

    // ── 飘在岛上的颗粒：萤火虫 / 雪 / 余烬 / 浮尘 / 水汽
    const mo = this.terrain.motes;
    const ff = makeMotes(rand, surfaceY);
    this.motes = new THREE.Points(ff.geo, new THREE.PointsMaterial({
      color: mo.color ? new THREE.Color(mo.color) : this.baseColor.clone(),
      size: mo.size, sizeAttenuation: true,
      transparent: true, opacity: 0, depthWrite: false,
      // 雪是实心的白点，走加法混合会糊成一片光
      blending: mo.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.motes.geometry.setDrawRange(0, 0);
    this.moteCount = ff.count;
    this.moteLo = ff.loY;
    this.moteSpan = ff.spanY;
    this.moteR = ff.radius;
    this.motes.raycast = () => {};
    this.land.add(this.motes);

    // ── 亮着的部分：窗、火、灯、气球、摩天轮的吊舱
    const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.glowMat = glowMat;

    // 会转的部件（旋转木马、摩天轮、风车叶片）单独挂一层，
    // 外层摆枢轴位置和朝向，内层每帧自转
    this.spins = [];

    // ── 中央地标 + 周边建筑：这两样都由图纸决定，单独成段，换图纸时整段重来
    this.buildBlueprint();

    // ── 水塘
    const pondGeo = makePond(surfaceY.pond);
    if (pondGeo) {
      this.pond = new THREE.Mesh(pondGeo, new THREE.MeshStandardMaterial({
        color: this.baseColor.clone().multiplyScalar(0.42),
        roughness: 0.12, metalness: 0.25,
        transparent: true, opacity: 0.86,
        emissive: this.baseColor.clone(), emissiveIntensity: 0.12,
      }));
      this.land.add(this.pond);
    }

    this.haloMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: this.baseColor.clone() },
        uStrength: { value: 0.0 },
      },
      vertexShader: `
        varying float vR;
        varying float vAng;
        varying float vFacing;
        void main(){
          vR = length(position.xy);
          vAng = atan(position.y, position.x);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          // 圆盘法线（局部 +Z，转到世界）与视线的夹角：平视时该淡下去
          vec3 nrm = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
          vFacing = abs(dot(nrm, normalize(cameraPosition - wp.xyz)));
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor; uniform float uStrength;
        varying float vR;
        varying float vAng;
        varying float vFacing;
        void main(){
          // 跟着海岸线起伏，别是一个完美的圆
          float wob = 1.0 + 0.075 * sin(vAng * 3.0) + 0.045 * sin(vAng * 5.0);
          float inner = 3.36 * wob, outer = 4.55 * wob;
          float a = 1.0 - smoothstep(inner, outer, vR);   // 向外化开
          a *= smoothstep(inner - 0.30, inner, vR);        // 内侧也 softer，不留硬边
          a *= smoothstep(0.10, 0.60, vFacing);            // 平视时几乎看不到，不再是一条亮边
          gl_FragColor = vec4(uColor, a * a * uStrength);
        }
      `,
    });
    this.halo = new THREE.Mesh(new THREE.RingGeometry(3.0, 4.6, 80), this.haloMat);
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.position.y = 0.30;
    this.land.add(this.halo);

    this.label = makeLabel(this.def);
    this.label.position.y = 3.7;
    this.group.add(this.label);

    for (const m of [this.rock, this.top, this.growth, this.growthTop]) {
      m.userData.island = this;
    }
  }

  attach(orb, momentIndex) {
    // 排成贴着岛缘的扁平环带：外圈周长更长就多放几颗，
    // 高度只轻微错开。堆得高会把岛裹成一团球云。
    const { ring, slot, cap } = ringSlot(momentIndex);
    orb.userData.orbit = {
      radius: WORLD.orbRingRadius + ring * WORLD.orbRingStep,
      speed: 0.125 + ring * 0.016,
      offset: (slot / cap) * Math.PI * 2 + ring * 0.4,
      y: 0.95 + ring * 0.22 + Math.sin(momentIndex * 2.3) * 0.12,
      bob: 0.08 + (momentIndex % 3) * 0.03,
      born: performance.now() / 1000,
    };
    this.group.add(orb);
    this.orbs.push(orb);
  }

  clearOrbs() {
    for (const o of this.orbs) {
      this.group.remove(o);
      o.traverse(n => {
        if (n.geometry) n.geometry.dispose();
        if (n.material) { if (n.material.map) n.material.map.dispose(); n.material.dispose(); }
      });
    }
    this.orbs = [];
  }

  /** 把这座岛所有记忆的情绪色混成「一抹色彩」，染到岛上 */
  refresh(moments) {
    this.moments = moments;
    const n = moments.length;
    const mixed = this.baseColor.clone();

    if (n) {
      // 每条记忆按自己的情绪权重投票：一条「六成开心四成难过」的记忆，
      // 就往这座岛的底色里投六成黄、四成蓝。
      const acc = new THREE.Color(0, 0, 0);
      const _c = new THREE.Color();
      moments.forEach(m => {
        const w = weightsOf(m);
        for (const id in w) {
          acc.add(_c.set(EMOTION_MAP[id].color).multiplyScalar(w[id]));
        }
      });
      acc.multiplyScalar(1 / n);
      mixed.lerp(acc, Math.min(0.62, 0.16 + n * 0.055));
    }
    this.tint = mixed;

    this.topMat.emissive.copy(mixed);
    this._topGlow = n ? Math.min(0.13, 0.03 + n * 0.013) : 0.025;

    // 记忆供能：岛上长出多少草木，由记忆数决定
    const grow = (mesh, seq, base, per) => {
      const k = Math.max(0, Math.min(seq.units, Math.round(base + n * per)));
      mesh.geometry.setDrawRange(0, seq.offsets[k]);
    };
    grow(this.growth, this.growthSeq, 3, 1.5);
    grow(this.growthTop, this.growthTopSeq, 16, 5.5);

    // 记忆越多，整座岛越大（update 里平滑长过去）
    this.landTarget = 1 + Math.min(0.85, n * 0.046);

    // 中央地标进化到第几代
    const st = stageFor(n);
    if (st !== this._stage) {
      this.stages.forEach((pair, i) => {
        const on = i === st;
        if (pair.solid) pair.solid.visible = on;
        if (pair.glow) pair.glow.visible = on;
        for (const sp of pair.spins) sp.outer.visible = on;
      });
      this._stage = st;
    }

    // 周边建筑：慢慢盖起来
    const built = Math.max(0, Math.min(this.structSeq.units, Math.floor(n * 0.4)));
    if (this.structures) this.structures.geometry.setDrawRange(0, this.structSeq.solidOff[built]);
    if (this.structGlow) this.structGlow.geometry.setDrawRange(0, this.structSeq.glowOff[built]);
    for (const sp of this.structSpins) sp.outer.visible = sp.unit < built;

    // 雪和余烬一开始就该有，不像萤火虫要等记忆攒够
    const mo = this.terrain.motes;
    const flies = mo.always
      ? this.moteCount
      : Math.max(0, Math.min(this.moteCount, Math.round((n - 3) * 7)));
    this.motes.geometry.setDrawRange(0, flies);
    // 球多了就整体缩小，不然岛会被裹住
    this._orbScale = n > 12 ? Math.max(0.60, 1 - (n - 12) * 0.017) : 1;
    if (!mo.color) this._moteTint = mixed.clone().lerp(new THREE.Color('#ffffff'), 0.35);

    this.rock.material.emissive.copy(mixed);
    this._rockGlow = n ? Math.min(0.07, n * 0.008) : 0;

    if (this.pond) {
      this.pond.material.color.copy(mixed).multiplyScalar(0.42);
      this.pond.material.emissive.copy(mixed);
    }

    this.haloMat.uniforms.uColor.value.copy(mixed);
    this._haloGlow = n ? Math.min(0.22, 0.07 + n * 0.018) : 0;

    this.paintWither();   // 情绪色刷完，最后按荒度褪一道

    // 拖时间轴时 refresh 会被高频调用，标签纹理只在数字真的变了才重画
    if (this._labelN !== n) {
      this._labelN = n;
      this.label.material.map.dispose();
      this.label.material.map = makeLabelTexture(this.def, n);
      this.label.material.needsUpdate = true;
    }
  }

  /**
   * 荒度 0..1：很久没有新记忆的岛，光会慢慢淡下去。
   *
   * 这不是惩罚，是提醒 —— 一条新记忆就能让它整座亮回来。
   * 所以荒只动颜色和光，不动已经长出来的草木：记忆还在，岛还在，只是没人来了。
   */
  setWither(k) {
    const w = Math.max(0, Math.min(1, k || 0));
    if (Math.abs(w - this.wither) < 0.004) return;
    this.wither = w;
    this.paintWither();
  }

  /** 把情绪色算出来的那套，按荒度褪一道再刷上去 */
  paintWither() {
    const w = this.wither;
    const mixed = this.tint;

    // 地表：往冷灰退。不是压暗 —— 压暗只会脏，退色才像是「光走了」
    this.topMat.color.copy(this.ground).lerp(mixed, this.terrain.tintMix);
    if (w > 0.001) {
      const c = this.topMat.color;
      const ash = c.r * 0.34 + c.g * 0.50 + c.b * 0.16;
      this.topMat.color.lerp(_ash.setRGB(ash * 0.92, ash * 0.95, ash * 1.07), w * 0.72);
    }
    this.topMat.emissiveIntensity = this._topGlow * (1 - w * 0.85);

    // 岩体不再由内往外透光，边缘那圈柔光也淡下去
    this.rock.material.emissiveIntensity = this._rockGlow * (1 - w * 0.9);
    this._haloBase = this._haloGlow * (1 - w * 0.88);
    this.haloMat.uniforms.uStrength.value = this._haloBase;

    this.floraMat.userData.wither.uWither.value = w;

    // 萤火虫熄了，变成飘着的尘 —— 冷、大、暗。
    // 这层颗粒本来就在，不用再造一层雾：你的萤火虫灭了变成灰，比凭空起雾说得更准。
    const mo = this.terrain.motes;
    const mm = this.motes.material;
    if (this._moteTint) {
      mm.color.copy(this._moteTint);
      if (w > 0.001) mm.color.lerp(_ash.setRGB(0.62, 0.64, 0.70), w * 0.85);
    } else if (w > 0.001) {
      mm.color.copy(_ash.set(mo.color)).lerp(_ash2.setRGB(0.62, 0.64, 0.70), w * 0.7);
    }
    mm.size = mo.size * (1 + w * 0.85);
    this._moteFade = 1 - w * 0.55;
  }

  pulse() { this._pulse = 1.0; }

  /**
   * 这座岛在环上的第几格、一共几格。
   * 世界长出一座新岛时所有岛都要挪一格 —— 只改目标，挪的动作交给 update()。
   */
  setSlot(index, total) {
    const a = (index / total) * Math.PI * 2 - Math.PI / 2;
    this.angle = a;
    this.home.set(
      Math.cos(a) * WORLD.ringRadius,
      Math.sin(index * 2.1) * 2.6,
      Math.sin(a) * WORLD.ringRadius
    );
    this.phase = index * 1.37;
  }

  /** 专注模式下让路：整组缩到看不见 */
  setDim(on) { this.dimTarget = on ? 0.001 : 1; }

  update(t, dt, camera) {
    const d = this.group.scale.x + (this.dimTarget - this.group.scale.x) * Math.min(1, dt * 4.5);
    this.group.scale.setScalar(d);
    this.group.visible = d > 0.02;
    if (!this.group.visible) return;

    // 让位：环上重排过就缓着挪过去，不瞬移
    const p = this.group.position, k = Math.min(1, dt * 2.2);
    p.x += (this.home.x - p.x) * k;
    p.z += (this.home.z - p.z) * k;
    p.y = this.home.y + Math.sin(t * 0.45 + this.phase) * 0.55;

    // 转向也走最短那条弧，别为了几度绕一整圈
    let da = -this.angle - this.group.rotation.y;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.abs(da) > 1e-4) this.group.rotation.y += da * k;
    this.group.rotation.y = -this.angle + Math.sin(t * 0.12 + this.phase) * 0.05;

    // 竖屏视野窄，标签按原尺寸会占掉半个屏幕
    if (camera) {
      const lk = camera.aspect < 0.8 ? 0.66 : camera.aspect < 1.15 ? 0.84 : 1;
      this.label.scale.set(5.4 * lk, 1.35 * lk, 1);
    }

    // 岛屿长大：不突变，慢慢撑开
    const S = this.land.scale.x + (this.landTarget - this.land.scale.x) * Math.min(1, dt * 1.8);
    this.land.scale.setScalar(S);
    this.label.position.y = (this.stages[this._stage]?.labelHeight ?? 3.7) * S;
    // 旋转木马转起来，摩天轮转起来，风车也转起来
    for (const sp of this.spins) {
      if (sp.outer.visible) sp.inner.rotation[sp.axis] += dt * sp.speed;
    }

    if (this.motes.geometry.drawRange.count > 0) this.driftMotes(t, dt);

    // 新记忆落地时，地表光环荡开一圈
    if (this._pulse > 0) {
      this._pulse = Math.max(0, this._pulse - dt * 0.85);
      const k = this._pulse * this._pulse;
      this.halo.scale.setScalar(1 + k * 0.22);
      this.haloMat.uniforms.uStrength.value = this._haloBase + k * 0.42;
    }

    for (const o of this.orbs) {
      const ob = o.userData.orbit;
      const a = t * ob.speed + ob.offset;
      o.position.set(
        Math.cos(a) * ob.radius * S,
        (ob.y + Math.sin(t * 0.9 + ob.offset) * ob.bob) * S,
        Math.sin(a) * ob.radius * S
      );
      const sk = this._orbScale || 1;
      const age = performance.now() / 1000 - ob.born;
      if (age < 1.6) {
        const k = 1 - Math.pow(1 - Math.min(1, age / 1.6), 3);
        o.position.y += (14 * S - ob.y * S) * (1 - k);
        o.scale.setScalar((0.2 + 0.8 * k) * sk);
      } else if (Math.abs(o.scale.x - sk) > 1e-3) {
        o.scale.setScalar(sk);
      }
      // 记忆球的画面只画在正面，让它始终转向观察者
      if (camera) o.lookAt(camera.getWorldPosition(_tmp));
    }
  }
}

// ── 标签 ────────────────────────────────────────────────
function makeLabelTexture(def, count) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 128);

  const label = count ? `${def.emoji} ${def.name} · ${count}` : `${def.emoji} ${def.name}`;
  ctx.font = '600 44px system-ui, -apple-system, "PingFang SC", sans-serif';
  const w = ctx.measureText(label).width + 54;

  roundRect(ctx, (512 - w) / 2, 32, w, 64, 32);
  ctx.fillStyle = 'rgba(6,8,20,.86)';
  ctx.fill();
  ctx.strokeStyle = def.color + 'cc';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(label, 256, 65);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLabel(def) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeLabelTexture(def, 0), transparent: true, depthWrite: false, depthTest: false,
  }));
  sprite.scale.set(5.4, 1.35, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
