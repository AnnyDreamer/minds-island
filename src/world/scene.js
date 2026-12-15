import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export function createWorld(canvas) {
  // 竖屏的水平视野极窄，得靠加大 FOV 才装得下这一圈岛
  const fovFor = a => (a < 0.8 ? 68 : a < 1.15 ? 56 : 48);
  // 小屏 GPU 扛不住 2x 像素比叠泛光
  const dprCap = () => (Math.min(innerWidth, innerHeight) < 520 ? 1.6 : 2);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap()));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.97;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#05060f');
  scene.fog = new THREE.FogExp2('#05060f', 0.0075);

  const camera = new THREE.PerspectiveCamera(fovFor(innerWidth / innerHeight), innerWidth / innerHeight, 0.1, 600);
  camera.position.set(0, 26, 62);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 7;
  controls.maxDistance = 130;
  controls.maxPolarAngle = Math.PI * 0.86;

  // ── 灯光：冷调环境 + 一束暖顶光，低多边形靠明暗吃饭
  scene.add(new THREE.HemisphereLight('#8fb4ff', '#1a1030', 0.75));
  const key = new THREE.DirectionalLight('#fff0d6', 1.15);
  key.position.set(18, 30, 14);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#5c7cff', 0.6);
  rim.position.set(-20, 8, -18);
  scene.add(rim);

  scene.add(makeStars());
  const hq = makeHeadquarters();
  scene.add(hq);

  // ── 泛光：记忆球和光柱的「发亮」全靠它
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.42, 0.5, 0.34);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const onResize = [];
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.fov = fovFor(camera.aspect);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap()));
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    for (const fn of onResize) fn();
  });

  const clock = new THREE.Clock();
  const tickers = [];
  const afters = [];
  let t = 0;
  function loop() {
    requestAnimationFrame(loop);
    // 注意：getElapsedTime() 会顺手消费掉 delta，两个一起用 dt 会恒为 0
    const dt = Math.min(clock.getDelta(), 0.05);
    t += dt;
    hq.userData.update(t, dt);
    for (const fn of tickers) fn(t, dt);
    controls.update();
    composer.render();
    for (const fn of afters) fn();
  }
  loop();

  return {
    scene, camera, renderer, controls, composer, hq,
    onTick: fn => tickers.push(fn),
    onResize: fn => onResize.push(fn),
    // 返回取消函数：录制结束后要把抓帧的回调摘掉
    onAfterRender(fn) {
      afters.push(fn);
      return () => {
        const i = afters.indexOf(fn);
        if (i >= 0) afters.splice(i, 1);
      };
    },
  };
}

// 满天星：远处的思维背景噪音
function makeStars() {
  const N = 2600;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const r = 160 + Math.random() * 180;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    pos[i * 3 + 1] = r * Math.cos(ph) * 0.62;
    pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    c.setHSL(0.55 + Math.random() * 0.14, 0.65, 0.55 + Math.random() * 0.35);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({
    size: 1.15, sizeAttenuation: true, vertexColors: true,
    transparent: true, opacity: 0.9, depthWrite: false,
  }));
}

// 中央数据核心：所有岛屿共用的「大脑总部」。
// 一颗被外壳包住的行星建筑 —— 金属板块拼成球面，六根结构梁箍在外侧，
// 赤道一圈机架带亮着指示灯，板缝和南北极漏出里面那颗能量核。
function makeHeadquarters() {
  const g = new THREE.Group();

  const CY = '#4fe3ff';   // 主色：数据青
  const CW = '#bff2ff';   // 高光
  const CM = '#ff7ae0';   // 点缀：洋红
  const R = 2.9;          // 外壳半径

  // 加法混合的发光件都走这个：不写深度，被外壳挡住时才不会浮在前面
  const glow = (color, opacity, side = THREE.FrontSide) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false, side,
  });

  // ── 内核：一颗青色亮球。别用纯白，泛光会把整个外壳糊掉
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.85, 1),
    new THREE.MeshBasicMaterial({ color: '#5cd8f5' })
  );
  g.add(core);
  const coreGlow = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 2), glow(CY, 0.17));
  g.add(coreGlow);

  // ── 内笼：核与外壳之间的线框层，反向自转，透过板缝能瞥见
  const cage = new THREE.Mesh(new THREE.IcosahedronGeometry(2.0, 1), new THREE.MeshBasicMaterial({
    color: CY, wireframe: true, transparent: true, opacity: 0.35,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  g.add(cage);

  // ── 外壳：三条纬度带切出的金属板。板缝留着漏光，南北极空出来当数据端口。
  const shell = new THREE.Group();
  const plateMat = new THREE.MeshStandardMaterial({
    color: '#4a72ab', emissive: '#0b4066', emissiveIntensity: 0.22,
    metalness: 0.3, roughness: 0.52, flatShading: true, side: THREE.DoubleSide,
  });
  const edgeMat = new THREE.LineBasicMaterial({
    color: CY, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const bands = [
    { t0: 0.28, t1: 1.14, n: 7, off: 0 },
    { t0: 1.26, t1: 1.88, n: 9, off: 0.2 },
    { t0: 2.00, t1: 2.86, n: 7, off: 0.45 },
  ];
  for (const b of bands) {
    const step = (Math.PI * 2) / b.n;
    for (let i = 0; i < b.n; i++) {
      const geo = new THREE.SphereGeometry(R, 5, 3, b.off + i * step, step - 0.14, b.t0, b.t1 - b.t0);
      shell.add(new THREE.Mesh(geo, plateMat));
      // 描边：不勾线的话，暗板在黑底上只剩个轮廓，读不出「一块块面板」
      shell.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat));
    }
  }

  // 纬度带交界处的发光条 —— 缝是亮着的
  for (const th of [0.28, 1.14, 1.26, 1.88, 2.00, 2.86]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * Math.sin(th), 0.02, 6, 64), glow(CY, 0.55));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = R * Math.cos(th);
    shell.add(ring);
  }

  // 结构梁：六道经线箍在板外侧，这东西一上，球才像「造出来的」而不是长出来的
  const beamMat = new THREE.MeshStandardMaterial({
    color: '#a8c0dd', metalness: 0.35, roughness: 0.4, flatShading: true,
  });
  for (let i = 0; i < 6; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (i / 6) * Math.PI;
    const beam = new THREE.Mesh(new THREE.TorusGeometry(R * 1.02, 0.032, 5, 40, Math.PI), beamMat);
    beam.rotation.z = -Math.PI / 2;
    pivot.add(beam);
    shell.add(pivot);
  }
  g.add(shell);

  // ── 赤道机架带：一圈凸出来的环，外侧嵌 28 盏指示灯，轮流闪
  const belt = new THREE.Group();
  const beltRing = new THREE.Mesh(
    new THREE.TorusGeometry(R * 1.0, 0.17, 6, 56),
    new THREE.MeshStandardMaterial({ color: '#2b3f61', metalness: 0.35, roughness: 0.45, flatShading: true })
  );
  beltRing.rotation.x = Math.PI / 2;
  belt.add(beltRing);
  const lamps = [];
  const lampGeo = new THREE.BoxGeometry(0.2, 0.11, 0.07);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const m = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color: i % 7 === 3 ? CM : CW }));
    m.position.set(Math.cos(a) * R * 1.14, 0, -Math.sin(a) * R * 1.14);
    m.rotation.y = a;
    belt.add(m);
    lamps.push({ mesh: m, ph: i * 0.7 });
  }
  g.add(belt);

  // ── 扫描环：沿 Y 轴上下扫过整颗球，半径按截圆收放，像在逐层读盘
  const scan = new THREE.Mesh(new THREE.TorusGeometry(1, 0.028, 6, 64), glow(CW, 0.5));
  scan.rotation.x = Math.PI / 2;
  g.add(scan);

  // ── 外层辉光罩
  const halo = new THREE.Mesh(new THREE.SphereGeometry(3.9, 24, 20), glow(CY, 0.04, THREE.BackSide));
  g.add(halo);

  // ── 三条轨道 + 轨道上跑的数据包
  const rings = [];
  const packets = [];
  for (let i = 0; i < 3; i++) {
    const rad = 5.0 + i * 1.75;
    const orbit = new THREE.Group();
    orbit.rotation.x = Math.PI / 2 + (i - 1) * 0.32;
    orbit.rotation.z = i * 0.6;
    orbit.add(new THREE.Mesh(new THREE.TorusGeometry(rad, 0.026, 6, 96), glow(i === 1 ? CM : CY, 0.28)));

    const pktMat = new THREE.MeshBasicMaterial({ color: i === 1 ? CM : CW });
    const n = 4 + i;
    for (let k = 0; k < n; k++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), pktMat);
      orbit.add(p);
      packets.push({ mesh: p, rad, a0: (k / n) * Math.PI * 2, spd: 0.5 + i * 0.18 });
    }
    g.add(orbit); rings.push(orbit);
  }

  g.userData.dim = false;
  g.userData.update = (t, dt) => {
    const want = g.userData.dim ? 0.001 : 1;
    const s = g.scale.x + (want - g.scale.x) * Math.min(1, dt * 4.5);
    g.scale.setScalar(s);
    g.visible = s > 0.02;
    if (!g.visible) return;

    // 三层转速错开才有机械感：壳慢转、笼反转、带子再反着来
    core.scale.setScalar(1 + Math.sin(t * 1.9) * 0.07);
    coreGlow.scale.setScalar(1 + Math.sin(t * 1.9 + 0.6) * 0.09);
    cage.rotation.y = -t * 0.28;
    cage.rotation.x = t * 0.11;
    shell.rotation.y = t * 0.08;
    belt.rotation.y = -t * 0.2;
    halo.scale.setScalar(1 + Math.sin(t * 1.2) * 0.025);

    // 指示灯：一道亮波绕着赤道跑，剩下的按各自相位微闪
    for (const l of lamps) {
      const w = (Math.sin(t * 2.2 - l.ph) + 1) / 2;
      l.mesh.scale.setScalar(0.55 + w * w * 0.8);
    }

    const u = (Math.sin(t * 0.55) + 1) / 2;
    const th = 0.12 + u * (Math.PI - 0.24);
    scan.position.y = R * Math.cos(th);
    scan.scale.setScalar(R * Math.sin(th) * 1.04);

    for (const p of packets) {
      const a = p.a0 + t * p.spd;
      p.mesh.position.set(Math.cos(a) * p.rad, Math.sin(a) * p.rad, 0);
    }
    rings.forEach((r, i) => { r.rotation.z += (i % 2 ? -1 : 1) * 0.0016 * (i + 1); });
  };
  return g;
}
