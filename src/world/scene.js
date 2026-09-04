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

// 大脑总部：所有岛屿共用的能量核心
function makeHeadquarters() {
  const g = new THREE.Group();

  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.9, 1),
    new THREE.MeshStandardMaterial({
      color: '#ffe9a8', emissive: '#ffbf4d', emissiveIntensity: 1.05,
      roughness: 0.35, metalness: 0.1, flatShading: true,
    })
  );
  g.add(core);

  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(2.9, 32, 32),
    new THREE.MeshBasicMaterial({
      color: '#ffcf6b', transparent: true, opacity: 0.09,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide,
    })
  );
  g.add(halo);

  const rings = [];
  for (let i = 0; i < 3; i++) {
    const r = new THREE.Mesh(
      new THREE.TorusGeometry(4.0 + i * 1.7, 0.035, 8, 96),
      new THREE.MeshBasicMaterial({
        color: i === 1 ? '#8fd4ff' : '#ffd58a',
        transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    r.rotation.x = Math.PI / 2 + (i - 1) * 0.32;
    r.rotation.z = i * 0.6;
    g.add(r); rings.push(r);
  }

  g.userData.dim = false;
  g.userData.update = (t, dt) => {
    const want = g.userData.dim ? 0.001 : 1;
    const s = g.scale.x + (want - g.scale.x) * Math.min(1, dt * 4.5);
    g.scale.setScalar(s);
    g.visible = s > 0.02;
    if (!g.visible) return;

    core.rotation.y = t * 0.15;
    core.rotation.x = Math.sin(t * 0.2) * 0.12;
    const p = 1 + Math.sin(t * 1.4) * 0.03;
    halo.scale.setScalar(p);
    rings.forEach((r, i) => { r.rotation.z += (i % 2 ? -1 : 1) * 0.0016 * (i + 1); });
  };
  return g;
}
