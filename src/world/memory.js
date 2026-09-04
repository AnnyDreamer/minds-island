import * as THREE from 'three';
import { weightsOf, parts, mixHex } from '../emotions.js';

const loader = new THREE.TextureLoader();

/** 一颗记忆球：里面是那一刻的画面，外面是那一刻的情绪 */
export function createOrb(moment) {
  const w = weightsOf(moment);
  const emo = parts(w);
  const color = new THREE.Color(mixHex(w));
  const g = new THREE.Group();

  const tex = loader.load(moment.thumb);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  // 球面 UV 默认会把画面绕一整圈，正面只剩被拉伸的一条。
  // 把中间约 1/3 圈重映射成整张图，正面就是一张完整的画面。
  const coreGeo = new THREE.SphereGeometry(0.30, 30, 22);
  remapUV(coreGeo, 3.0, 1.75);

  const core = new THREE.Mesh(
    coreGeo,
    new THREE.MeshStandardMaterial({
      map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.24,
      roughness: 0.3, metalness: 0.0,
    })
  );
  core.userData.momentId = moment.id;
  g.add(core);

  // 情绪外壳：一种情绪就是纯色，几种情绪就从上到下化开
  const shellMat = new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0.20,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide,
  });
  if (emo.length > 1) {
    shellMat.color.set('#ffffff');
    shellMat.map = gradientTexture(emo);
  } else {
    shellMat.color.copy(color);
  }
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.39, 26, 18), shellMat);
  shell.raycast = () => {};
  g.add(shell);

  // 视频记忆多一圈标记
  if (moment.kind === 'video') {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.012, 6, 40),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    ring.rotation.x = Math.PI / 2.4;
    ring.raycast = () => {};
    g.add(ring);
  }

  g.userData.momentId = moment.id;
  g.userData.pick = core;
  return g;
}

/**
 * 把几种情绪按权重烧成一条纵向渐变，主情绪在上。
 * 只在每种颜色的「权重区间中点」打一个 stop，边界自己化开 ——
 * 硬分界会让球看起来像个色卡，柔和过渡才像一段说不清的情绪。
 */
function gradientTexture(emo) {
  const H = 64;
  const c = document.createElement('canvas');
  c.width = 1; c.height = H;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, H);

  let cum = 0;
  grad.addColorStop(0, emo[0].color);
  for (const p of emo) {
    grad.addColorStop(Math.min(1, cum + p.weight / 2), p.color);
    cum += p.weight;
  }
  grad.addColorStop(1, emo[emo.length - 1].color);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1, H);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// three 的球体：u = 0.25 才是朝向 +Z 的正面，不是 0.5
const FRONT_U = 0.25;
function remapUV(geo, kx, ky) {
  const uv = geo.attributes.uv;
  const clamp = v => Math.min(1, Math.max(0, v));
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i,
      clamp((uv.getX(i) - FRONT_U) * kx + 0.5),
      clamp((uv.getY(i) - 0.5) * ky + 0.5));
  }
  uv.needsUpdate = true;
}
