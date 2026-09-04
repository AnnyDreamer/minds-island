// 地貌：同一套高度场，换一层皮。
//
// 只改颜色和岛上长什么，不动高度场 —— 岛的轮廓是它的身份，
// 换地貌不该把一座岛换成另一座岛。
//
// top/soil 直接喂给地表顶点色：基色是 top 的 RGB 比例，
// 坡越陡 soil 的偏移吃得越重（陡坡露土，缓坡是草）。
//
// tintMix 是这层皮能被情绪色染掉多少。草原本来就是绿的，染 52% 没问题；
// 雪原染 52% 就白不起来了 —— 冷白撞上暖色岛的橙，出来是一片灰扑扑的土。
// 所以越是靠颜色立身份的地貌，这个值给得越低。
//
// 代价是这些地貌上「记忆染色」这件事变弱了。补偿在别处：
// 花、颗粒、光晕、水塘用的还是纯情绪色，那本来就是它该待的地方
// —— 地表被染成一片脏橙，反而谁的颜色都看不出来。
//
// motes 是飘在岛上的那层颗粒。草原是萤火虫，雪原就该是雪。
export const TERRAINS = [
  {
    id: 'meadow', name: '草原', emoji: '🌿',
    tag: '草绿的缓坡，阔叶树、野花，夜里有萤火虫',
    ground: '#86a267', rock: '#655d7d',
    top: [0.86, 1.16, 0.78], soil: [0.34, -0.10, -0.36],
    rockSoil: [0.55, -0.10, -0.42],
    conifer: 0.58, leaf: [1, 1, 1], flower: 1, extra: null,
    tintMix: 0.52,
    // color: null = 跟着情绪色走；always: false = 记忆攒够才亮起来
    motes: { name: '萤火虫', color: null, size: 0.13, opacity: [0.45, 0.22],
             additive: true, always: false, drift: null, sway: 0 },
  },
  {
    id: 'sand', name: '沙洲', emoji: '🏖️',
    tag: '晒白的沙，稀疏的树，石头缝里冒仙人掌，风里有浮尘',
    ground: '#e2cb90', rock: '#7d6a53',
    top: [1.18, 1.04, 0.74], soil: [0.16, 0.02, -0.14],
    rockSoil: [0.40, 0.02, -0.30],
    conifer: 0.18, leaf: [1.18, 0.94, 0.52], flower: 0.35, extra: 'cactus',
    tintMix: 0.22,
    motes: { name: '浮尘', color: '#e8d9a8', size: 0.07, opacity: [0.26, 0.10],
             additive: true, always: true, drift: [0.42, 0.02, 0.18], sway: 0.12 },
  },
  {
    id: 'snow', name: '雪原', emoji: '❄️',
    tag: '冷白偏蓝的雪坡，成片针叶林，有人堆了雪人，雪一直在下',
    ground: '#dee7f6', rock: '#59607a',
    top: [1.04, 1.12, 1.26], soil: [0.14, -0.02, -0.16],
    rockSoil: [0.30, -0.04, -0.20],
    conifer: 0.9, leaf: [0.60, 0.82, 0.76], flower: 0.2, extra: 'snowman',
    snowTop: true,   // 针叶树顶上压一层雪
    tintMix: 0.10,
    // 雪不是发光的，走普通混合；一直在下，不等记忆
    motes: { name: '雪', color: '#f4f8ff', size: 0.105, opacity: [0.78, 0.10],
             additive: false, always: true, drift: [0.05, -0.52, 0.03], sway: 0.26 },
  },
  {
    id: 'ember', name: '赤土', emoji: '🜂',
    tag: '烧过一遍的红褐土，树剩得不多，余烬还在往上飘',
    ground: '#9c5f42', rock: '#6b4038',
    top: [1.20, 0.80, 0.62], soil: [0.22, -0.12, -0.18],
    rockSoil: [0.48, -0.14, -0.36],
    conifer: 0.3, leaf: [0.98, 0.70, 0.40], flower: 0.3, extra: null,
    tintMix: 0.38,
    motes: { name: '余烬', color: '#ff9a5c', size: 0.075, opacity: [0.42, 0.20],
             additive: true, always: true, drift: [0.03, 0.34, 0.02], sway: 0.18 },
  },
  {
    id: 'marsh', name: '湿地', emoji: '🌾',
    tag: '青灰的水汽地，树冠压得低，花开得最多，整天浮着雾',
    ground: '#5d8b79', rock: '#4d5f66',
    top: [0.78, 1.06, 0.94], soil: [0.20, -0.06, -0.26],
    rockSoil: [0.42, -0.08, -0.38],
    conifer: 0.22, leaf: [0.70, 1.02, 0.82], flower: 1.35, extra: null,
    tintMix: 0.18,
    motes: { name: '水汽', color: '#bfe6dd', size: 0.16, opacity: [0.18, 0.08],
             additive: true, always: true, drift: [0.10, 0.06, 0.06], sway: 0.30 },
  },
];

export const TERRAIN_MAP = Object.fromEntries(TERRAINS.map(t => [t.id, t]));
export const DEFAULT_TERRAIN = TERRAINS[0];

/** 用户选的地貌；没挑过就是草原（和改造前一模一样） */
export const terrainFor = id => TERRAIN_MAP[id] || DEFAULT_TERRAIN;
