// 零件工作台（只在开发时用，不进生产构建）。
//
// 建筑是代码画出来的，所以最烦的是：写完一串坐标，得跑整个应用、点进某座岛、
// 攒够记忆，才能看见它长什么样。这一页把 PARTS 里的每个零件单拎出来，
// 可以绕着转、看背面、读顶点数 —— 加新零件的成本就从「盲写」降到「所见即所得」。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PARTS, liftSpinner } from './world/buildings.js';

// 零件的中文名，只在这一页用，不进主程序
const NAMES = {
  santa: '圣诞老人', christmasTree: '圣诞树', presents: '礼物堆',
  fence: '栅栏', bench: '长椅', lamp: '路灯', tent: '帐篷', hut: '小屋',
  swing: '秋千', seesaw: '跷跷板', banner: '彩旗', bridge: '小桥', windmill: '风车',
  tower: '瞭望塔', treehouse: '树屋', pier: '码头', arch: '拱门', campfire: '篝火',
  flagpole: '旗杆', balloon: '气球', cairn: '石堆', carousel: '旋转木马',
  ferris: '摩天轮', castle: '城堡', lighthouse: '灯塔',
};

const rnd = seed => { let s = seed; return () => (s = (s * 9301 + 49297) % 233280) / 233280; };

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#8fb4ff', '#1a1030', 0.95));
const key = new THREE.DirectionalLight('#fff0d6', 1.35);
key.position.set(3.5, 5.5, 2.5);
scene.add(key);
const rim = new THREE.DirectionalLight('#5c7cff', 0.75);
rim.position.set(-3.5, 2, -3);
scene.add(rim);

// 一块地板，好判断零件是不是踩在地上（很多坐标错都是浮空或陷进去）
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(6, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: '#2a3358', roughness: 1 })
);
floor.position.y = -0.002;
scene.add(floor);
const grid = new THREE.GridHelper(12, 24, 0x4a5588, 0x2a3358);
grid.material.transparent = true;
grid.material.opacity = 0.35;
scene.add(grid);

const solidMat = new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true,
});
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 200);
camera.position.set(3.4, 2.6, 4.4);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.set(0, 0.7, 0);

let current = null;
const spinners = [];

function clearCurrent() {
  if (!current) return;
  scene.remove(current);
  current.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  current = null;
  spinners.length = 0;
}

function show(name) {
  clearCurrent();
  const bag = PARTS[name](rnd(9000));
  const group = new THREE.Group();
  let verts = 0;

  if (bag.solid.length) {
    const g = mergeGeometries(bag.solid);
    verts += g.attributes.position.count;
    group.add(new THREE.Mesh(g, solidMat));
  }
  if (bag.glow.length) {
    const g = mergeGeometries(bag.glow);
    verts += g.attributes.position.count;
    group.add(new THREE.Mesh(g, glowMat));
  }
  // 会转的部件走另一条通道：外层摆枢轴，内层自转
  if (bag.spin) {
    const sp = liftSpinner(bag.spin, 1, 0, 0, 0, 0);
    const outer = new THREE.Group();
    outer.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
    outer.rotation.y = sp.yaw || 0;
    const inner = new THREE.Group();
    if (sp.solid) { verts += sp.solid.attributes.position.count; inner.add(new THREE.Mesh(sp.solid, solidMat)); }
    if (sp.glow) { verts += sp.glow.attributes.position.count; inner.add(new THREE.Mesh(sp.glow, glowMat)); }
    outer.add(inner);
    group.add(outer);
    spinners.push({ inner, axis: sp.axis, speed: sp.speed });
  }

  scene.add(group);
  current = group;

  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const low = box.min.y;
  document.getElementById('info').innerHTML = `
    <b>${NAMES[name] || name}</b> <code>${name}()</code>
    <span>${verts} 顶点</span>
    <span>尺寸 ${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)}</span>
    ${bag.glow.length ? '<span class="tag glow">有发光件</span>' : ''}
    ${bag.spin ? `<span class="tag spin">会转 · ${bag.spin.speed.toFixed(2)}</span>` : ''}
    ${Math.abs(low) > 0.06 ? `<span class="tag warn">底部在 y=${low.toFixed(2)}，没踩在地上</span>` : ''}
  `;
  controls.target.set(0, size.y * 0.45, 0);
  const r = Math.max(size.x, size.z, size.y * 0.9) * 0.5 || 1;
  const d = (r / Math.tan((42 * Math.PI / 180) / 2)) * 1.7;
  camera.position.set(d * 0.55, d * 0.5 + size.y * 0.2, d * 0.75);

  for (const b of document.querySelectorAll('.wb-item'))
    b.classList.toggle('on', b.dataset.name === name);
}

const names = Object.keys(PARTS);
document.getElementById('list').innerHTML = names.map(n =>
  `<button class="wb-item" data-name="${n}"><b>${NAMES[n] || n}</b><u>${n}</u></button>`
).join('') + `<p class="wb-count">${names.length} 个零件</p>`;
for (const b of document.querySelectorAll('.wb-item')) b.onclick = () => show(b.dataset.name);

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
show(names[0]);

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();   // 只调 getDelta，别碰 getElapsedTime（它会把 delta 吃掉）
  for (const s of spinners) s.inner.rotateOnAxis(s.axis, s.speed * dt);
  controls.update();
  renderer.render(scene, camera);
});
