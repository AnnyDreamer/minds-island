import * as THREE from 'three';

// 一条新记忆先到中央总部，被认出属于哪座岛，再飞过去。
//
// 这不是给 AI 加的动画 —— 记忆先进总部、再被分到岛上，本来就是这个世界的设定。
// 没配 AI 的时候归属是当场就定的，球只是不在总部停留，直接飞出去。
// 所以「等」这件事看起来不像加载，像它正在被认出来。

const RISE = 0.55;    // 从总部升起来
const FLY = 1.35;     // 飞向那座岛
const HOVER_Y = 7.2;  // 在总部上空浮多高

const _mid = new THREE.Vector3();
const _tmp = new THREE.Vector3();

export class Courier {
  constructor(scene) {
    this.scene = scene;
    this.jobs = [];
  }

  get busy() { return this.jobs.length > 0; }

  /**
   * 让一颗球在总部上空浮现。归属还没定就先浮着，
   * 定了以后调 job.flyTo(...) 把它送走。
   */
  send(orb) {
    orb.position.set(0, HOVER_Y, 0);
    orb.scale.setScalar(0.001);
    orb.userData.courier = true;
    this.scene.add(orb);

    const job = {
      orb, phase: 'rise', t: 0,
      from: new THREE.Vector3(), to: null, onArrive: null,
      flyTo: (target, onArrive) => {
        job.to = target.clone();
        job.onArrive = onArrive;
        if (job.phase === 'wait') { job.phase = 'fly'; job.t = 0; }
      },
      /** 认错了、或者根本没连上：让它别一直浮在那儿 */
      drop: () => { job.phase = 'gone'; },
    };
    this.jobs.push(job);
    return job;
  }

  /**
   * 换一颗球，位置和大小原样接过去。
   * 认出来之前那颗的情绪色是猜的 —— 球的颜色就是它的情绪，猜错了就得换。
   */
  swap(job, orb) {
    const old = job.orb;
    orb.position.copy(old.position);
    orb.scale.copy(old.scale);
    orb.userData.courier = true;
    this.scene.add(orb);
    this.scene.remove(old);
    old.traverse(n => {
      if (n.geometry) n.geometry.dispose();
      if (n.material) { if (n.material.map) n.material.map.dispose(); n.material.dispose(); }
    });
    job.orb = orb;
    return orb;
  }

  update(t, dt, camera) {
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      const j = this.jobs[i];
      const o = j.orb;
      j.t += dt;

      if (j.phase === 'rise') {
        const k = Math.min(1, j.t / RISE);
        const e = 1 - Math.pow(1 - k, 3);
        o.scale.setScalar(0.12 + 0.88 * e);
        o.position.y = HOVER_Y - (1 - e) * 2.2;
        if (k >= 1) {
          j.phase = j.to ? 'fly' : 'wait';
          j.t = 0;
          j.from.copy(o.position);
        }
      } else if (j.phase === 'wait') {
        // 浮着、慢慢转、轻轻呼吸 —— 它在等自己被认出来
        o.position.y = HOVER_Y + Math.sin(j.t * 1.5) * 0.22;
        o.scale.setScalar(1 + Math.sin(j.t * 2.6) * 0.05);
        if (j.to) { j.phase = 'fly'; j.t = 0; j.from.copy(o.position); }
      } else if (j.phase === 'fly') {
        const k = Math.min(1, j.t / FLY);
        const e = k * k * (3 - 2 * k);
        // 走一条抬起来的弧，不是一条直线 —— 直线看着像被扔过去的
        _mid.copy(j.from).lerp(j.to, 0.5).y += 4.5;
        const u = 1 - e;
        o.position.set(
          u * u * j.from.x + 2 * u * e * _mid.x + e * e * j.to.x,
          u * u * j.from.y + 2 * u * e * _mid.y + e * e * j.to.y,
          u * u * j.from.z + 2 * u * e * _mid.z + e * e * j.to.z
        );
        o.scale.setScalar(1 - e * 0.15);
        if (k >= 1) j.phase = 'gone';
      }

      if (j.phase === 'gone') {
        this.scene.remove(o);
        o.userData.courier = false;
        this.jobs.splice(i, 1);
        if (j.onArrive) j.onArrive();
        continue;
      }

      // 球的画面只画在正面，一路上都得朝着看的人
      if (camera) o.lookAt(camera.getWorldPosition(_tmp));
    }
  }
}
