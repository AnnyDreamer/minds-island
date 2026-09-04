// 地貌：同一套高度场，换一层皮。
//
// 只改颜色和岛上长什么，不动高度场 —— 岛的轮廓是它的身份，
// 换地貌不该把一座岛换成另一座岛。
//
// top/soil 直接喂给地表顶点色：基色是 top 的 RGB 比例，
// 坡越陡 soil 的偏移吃得越重（陡坡露土，缓坡是草）。
export const TERRAINS = [
  {
    id: 'meadow', name: '草原', emoji: '🌿',
    tag: '草绿的缓坡，阔叶树、野花和萤火虫',
    ground: '#86a267', rock: '#655d7d',
    top: [0.86, 1.16, 0.78], soil: [0.34, -0.10, -0.36],
    rockSoil: [0.55, -0.10, -0.42],
    conifer: 0.58, leaf: [1, 1, 1], flower: 1, extra: null,
  },
  {
    id: 'sand', name: '沙洲', emoji: '🏖️',
    tag: '晒白的沙，稀疏的树，石头缝里冒仙人掌',
    ground: '#cdb478', rock: '#7d6a53',
    top: [1.18, 1.04, 0.74], soil: [0.16, 0.02, -0.14],
    rockSoil: [0.40, 0.02, -0.30],
    conifer: 0.18, leaf: [1.18, 0.94, 0.52], flower: 0.35, extra: 'cactus',
  },
  {
    id: 'snow', name: '雪原', emoji: '❄️',
    tag: '冷白偏蓝的雪坡，成片的针叶林，偶尔有人堆了个雪人',
    ground: '#c6d2e4', rock: '#59607a',
    top: [1.04, 1.12, 1.26], soil: [0.14, -0.02, -0.16],
    rockSoil: [0.30, -0.04, -0.20],
    conifer: 0.9, leaf: [0.60, 0.82, 0.76], flower: 0.2, extra: 'snowman',
  },
  {
    id: 'ember', name: '赤土', emoji: '🜂',
    tag: '烧过一遍的红褐土，树剩得不多，颜色都压着',
    ground: '#a06a4e', rock: '#6b4038',
    top: [1.20, 0.80, 0.62], soil: [0.22, -0.12, -0.18],
    rockSoil: [0.48, -0.14, -0.36],
    conifer: 0.3, leaf: [0.98, 0.70, 0.40], flower: 0.3, extra: null,
  },
  {
    id: 'marsh', name: '湿地', emoji: '🌾',
    tag: '青灰的水汽地，树冠压得低，花反而开得最多',
    ground: '#6f9384', rock: '#4d5f66',
    top: [0.78, 1.06, 0.94], soil: [0.20, -0.06, -0.26],
    rockSoil: [0.42, -0.08, -0.38],
    conifer: 0.22, leaf: [0.70, 1.02, 0.82], flower: 1.35, extra: null,
  },
];

export const TERRAIN_MAP = Object.fromEntries(TERRAINS.map(t => [t.id, t]));
export const DEFAULT_TERRAIN = TERRAINS[0];

/** 用户选的地貌；没挑过就是草原（和改造前一模一样） */
export const terrainFor = id => TERRAIN_MAP[id] || DEFAULT_TERRAIN;
