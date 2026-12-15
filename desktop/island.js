import * as THREE from 'three';
import { Island } from '../src/world/island.js';
import { ISLANDS } from '../src/config.js';
import { getBlueprint, getTerrain, getIslands } from '../src/prefs.js';
import { mixHex, weightsOf } from '../src/emotions.js';
import { listMoments } from '../src/store.js';

const api = window.companion;
const definitions = [...ISLANDS, ...getIslands()];
const canvas = document.querySelector('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 60);
camera.position.set(0, 7, 19);
camera.lookAt(0, -0.35, 0);
function resize() {
  const h = 5 * innerHeight / innerWidth;
  camera.top = h;
  camera.bottom = -h;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
resize();
window.addEventListener('resize', resize);
scene.add(new THREE.HemisphereLight(0xdceaff, 0x655484, 1.1));
const key = new THREE.DirectionalLight(0xffe7cf, 1.8);
key.position.set(4, 7, 4);
const rim = new THREE.DirectionalLight(0x93caff, 2);
rim.position.set(-4, 2, -4);
scene.add(key, rim);

let island, selected, generation = 0;
async function select(id) {
  const token = ++generation;
  selected = id;
  const holiday = id === 'christmas';
  const def = definitions.find(d => d.id === id) || definitions[0];
  const moments = (await listMoments()).filter(m => m.islandId === def.id);
  if (token !== generation) return;
  island?.dispose();
  island = new Island({ ...def,
    blueprint: holiday ? 'christmas' : getBlueprint(def.id),
    terrain: holiday ? 'snow' : getTerrain(def.id),
  }, definitions.indexOf(def), definitions.length);
  island.home.set(0, 0, 0);
  island.group.position.set(0, 0, 0);
  island.angle = Math.PI / 2;
  island.label.visible = false;
  // 缩短岩体，给树冠和悬浮动画留出空间。
  island.rock.scale.y = 0.43;
  island.refresh(moments);
  island.landTarget = 1;
  // 桌面只展示最近八颗球的颜色，不贴私人照片或文字。
  const recent = moments.slice(-8);
  recent.forEach((m, i) => {
    const color = mixHex(weightsOf(m));
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 10),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.34, roughness: 0.23 }));
    island.attach(orb, i);
    orb.userData.orbit.offset = i * Math.PI * 2 / recent.length;
    orb.userData.orbit.born -= 2;
  });
  scene.add(island.group);
}

let last = 0;
function animate(now) {
  requestAnimationFrame(animate);
  if (!island || document.hidden || now - last < 64) return;
  const t = now / 1000;
  island.update(t, Math.min(0.1, (now - last) / 1000), camera);
  last = now;
  island.group.position.y *= 0.32;
  island.group.rotation.y += Math.sin(t * 0.19) * 0.24;
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);

let drag;
canvas.onpointerdown = e => {
  if (e.button !== 0) return;
  drag = { x: e.screenX, y: e.screenY, left: window.screenX, top: window.screenY };
  e.preventDefault();
};
window.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.screenX - drag.x, dy = e.screenY - drag.y;
  if (Math.hypot(dx, dy) > 3) api.move(drag.left + dx, drag.top + dy);
});
window.addEventListener('pointerup', () => { drag = null; });
window.addEventListener('pointercancel', () => { drag = null; });
canvas.ondblclick = () => api.open();
canvas.oncontextmenu = e => { e.preventDefault(); api.menu(); };
window.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'i') {
    e.preventDefault();
    api.togglePassthrough();
  }
});
api.onSelect(select);
api.ready(definitions.map(({ id, name }) => ({ id, name })));
window.addEventListener('storage', e => {
  if (e.key !== 'mind-islands.prefs') return;
  // 速记会更新最近一次选择，不需要为此重建整个场景。
  const before = JSON.parse(e.oldValue || '{}'), after = JSON.parse(e.newValue || '{}');
  if (['islands', 'terrains', 'blueprints'].some(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]))) {
    location.reload();
  }
});
let refresh;
new BroadcastChannel('mind-islands:changes').onmessage = () => {
  clearTimeout(refresh);
  refresh = setTimeout(() => select(selected), 120);
};
const hint = document.querySelector('aside');
hint.classList.add('show');
setTimeout(() => hint.classList.remove('show'), 4200);
