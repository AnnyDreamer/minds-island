// 建筑图鉴：把每张图纸的四个阶段各渲成一张小图，
// 这样用户在挑图纸之前就能看见它长什么样，而不是对着一串名字猜。
//
// 是在浏览器里现渲的，不是预先导出的图片资源 —— 建筑本来就是代码生成的，
// renderer 用完就扔，渲完的 dataURL 缓存在内存里，一次会话只渲一遍。
import * as THREE from 'three';
import { BLUEPRINTS, makeLandmarkStages } from './buildings.js';
import { rnd } from './island.js';

const SIZE = 168;
const cache = {};
let done = false;
let inflight = null;   // 正在渲的那一轮，防止连开两次面板起两个 renderer

const frame = () => new Promise(r => requestAnimationFrame(r));

/** 地表在图鉴里是平的，makeLandmarkStages 只拿它算一个基准高度 */
const FLAT = () => 0;

function makeRig() {
  const renderer = new THREE.WebGLRenderer({
    antialias: true, alpha: true, preserveDrawingBuffer: true,
  });
  renderer.setSize(SIZE, SIZE);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  // 灯光跟主场景一路，缩略图里的建筑和岛上那座才是同一个色调
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#8fb4ff', '#1a1030', 0.95));
  const key = new THREE.DirectionalLight('#fff0d6', 1.35);
  key.position.set(3.5, 5.5, 2.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#5c7cff', 0.75);
  rim.position.set(-3.5, 2, -3);
  scene.add(rim);

  return {
    renderer, scene,
    camera: new THREE.PerspectiveCamera(38, 1, 0.05, 200),
    solid: new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true,
    }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
}

/** 把一个阶段的所有零件（含会转的那些）拼成一组 */
function assembleStage(st, rig) {
  const holder = new THREE.Group();
  if (st.solid) holder.add(new THREE.Mesh(st.solid, rig.solid));
  if (st.glow) holder.add(new THREE.Mesh(st.glow, rig.glow));
  // 摩天轮和旋转木马的轮子挂在 spinner 里，图鉴里当然也得有
  for (const sp of st.spinners || []) {
    const outer = new THREE.Group();
    outer.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
    outer.rotation.y = sp.yaw || 0;
    if (sp.solid) outer.add(new THREE.Mesh(sp.solid, rig.solid));
    if (sp.glow) outer.add(new THREE.Mesh(sp.glow, rig.glow));
    holder.add(outer);
  }
  return holder;
}

function shoot(holder, rig) {
  const box = new THREE.Box3().setFromObject(holder);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());

  // 摆到原点，再往下压一点，让建筑坐在画面偏下的位置而不是正中
  holder.position.set(-center.x, -center.y + size.y * 0.06, -center.z);

  const radius = Math.max(size.x, size.z, size.y * 0.85) * 0.5 || 1;
  const dist = (radius / Math.tan((38 * Math.PI / 180) / 2)) * 1.42;
  rig.camera.position.set(dist * 0.52, dist * 0.46, dist * 0.72);
  rig.camera.lookAt(0, 0, 0);

  rig.scene.add(holder);
  rig.renderer.render(rig.scene, rig.camera);
  const url = rig.renderer.domElement.toDataURL('image/png');
  rig.scene.remove(holder);

  holder.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  return url;
}

/**
 * 逐张渲染所有图纸的所有阶段。每渲一张让出一帧，
 * 所以面板是秒开的，图一张张浮上来，不会卡住主线程。
 *
 * @param {(bpId: string, stage: number, url: string) => void} onOne 每渲好一张就回调
 */
export async function renderGallery(onOne) {
  // 已经渲好的先立刻回填，面板不会空着
  for (const id in cache) cache[id].forEach((url, k) => url && onOne(id, k, url));
  if (done) return;
  if (inflight) return inflight.then(() => renderGallery(onOne));
  inflight = (async () => {
  const rig = makeRig();
  for (const bp of BLUEPRINTS) {
    cache[bp.id] = cache[bp.id] || [];
    const stages = makeLandmarkStages(bp.id, bp.id, rnd(9000), FLAT);
    for (let k = 0; k < stages.length; k++) {
      const url = shoot(assembleStage(stages[k], rig), rig);
      cache[bp.id][k] = url;
      onOne(bp.id, k, url);
      await frame();
    }
  }
  rig.renderer.dispose();
  rig.solid.dispose();
  rig.glow.dispose();
  done = true;
  })();
  await inflight;
  inflight = null;
}

export const galleryCache = cache;
