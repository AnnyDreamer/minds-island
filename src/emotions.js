// 一条记忆的情绪不是单选题：它是一组权重。
// 「那天既开心又难过」本来就是这个装置想说的事 —— 单色的记忆球说不出来。
//
// 存储上仍然保留 moment.emotion（权重最大的那个）当主情绪，
// 老记忆没有 emotions 字段，读出来就是 { [emotion]: 1 }，不用迁移也不会丢。
import { EMOTIONS, EMOTION_MAP } from './config.js';

const FALLBACK = EMOTIONS[0].id;
const MIN = 0.04;   // 比这还小的一份，颜色上根本看不出来，不如并掉

/** 任何写法都收敛成权重表：'joy' / { joy: 2, sadness: 1 } / 空 → 归一化后的对象 */
export function toWeights(x) {
  if (!x) return { [FALLBACK]: 1 };
  if (typeof x === 'string') return { [EMOTION_MAP[x] ? x : FALLBACK]: 1 };
  return normalize(x);
}

/** 剔掉认不出的和太小的，和归一到 1 */
export function normalize(w) {
  const kept = Object.entries(w || {})
    .filter(([id, v]) => EMOTION_MAP[id] && v > MIN);
  const sum = kept.reduce((s, [, v]) => s + v, 0);
  if (!sum) return { [FALLBACK]: 1 };
  return Object.fromEntries(kept.map(([id, v]) => [id, v / sum]));
}

/** 读一条记忆的情绪权重（老数据只有 emotion，这里补上） */
export function weightsOf(m) {
  return toWeights(m?.emotions || m?.emotion);
}

/** 权重最重的那个情绪 id —— 存回 moment.emotion，老代码照常能读 */
export function dominant(w) {
  return parts(w)[0].id;
}

/** 排好序的 [{ id, name, color, weight }]，重的在前。UI 和贴图都按这个顺序来 */
export function parts(w) {
  return Object.entries(normalize(w))
    .sort((a, b) => b[1] - a[1])
    .map(([id, weight]) => ({ ...EMOTION_MAP[id], weight }));
}

/** 按权重把几种情绪色混成一个 hex（sRGB 直接加权，够用且和 canvas 一致） */
export function mixHex(w) {
  let r = 0, g = 0, b = 0;
  for (const p of parts(w)) {
    const n = parseInt(p.color.slice(1), 16);
    r += ((n >> 16) & 255) * p.weight;
    g += ((n >> 8) & 255) * p.weight;
    b += (n & 255) * p.weight;
  }
  const hex = v => Math.round(v).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * 加进一种新情绪：新来的占 1/(n+1)，原有的按比例让出位置。
 * 从「只有乐乐」变成「乐乐+忧忧」正好是五五开，符合直觉。
 */
export function withAdded(w, id) {
  const cur = normalize(w);
  if (cur[id]) return cur;
  const n = Object.keys(cur).length;
  const share = 1 / (n + 1);
  const out = { [id]: share };
  for (const k in cur) out[k] = cur[k] * (1 - share);
  return out;
}

/** 去掉一种情绪；只剩一种时不许再减 */
export function withRemoved(w, id) {
  const cur = normalize(w);
  if (!cur[id] || Object.keys(cur).length < 2) return cur;
  const { [id]: _, ...rest } = cur;
  return normalize(rest);
}
