// 心灵岛屿的世界设定：改这里就能换成你自己的岛屿与情绪
export const ISLANDS = [
  { id: 'family',     name: '家庭岛',  emoji: '🏠', color: '#f2a25c', motto: '被爱着的证据' },
  { id: 'friendship', name: '友谊岛',  emoji: '🤝', color: '#5fb8e8', motto: '有人陪着你走' },
  { id: 'passion',    name: '热爱岛',  emoji: '🔥', color: '#e8615f', motto: '不为什么也想做的事' },
  { id: 'honesty',    name: '诚实岛',  emoji: '🕯️', color: '#9b8ce8', motto: '对自己说了真话' },
  { id: 'goofball',   name: '淘气岛',  emoji: '🎈', color: '#63d29a', motto: '笑到肚子疼的时刻' },
];

export const EMOTIONS = [
  { id: 'joy',      name: '乐乐', color: '#ffd93d' },
  { id: 'sadness',  name: '忧忧', color: '#4a90e2' },
  { id: 'anger',    name: '怒怒', color: '#ff5c4d' },
  { id: 'fear',     name: '怕怕', color: '#a685e2' },
  { id: 'disgust',  name: '厌厌', color: '#7ed957' },
];

export const ISLAND_MAP  = Object.fromEntries(ISLANDS.map(i => [i.id, i]));
export const EMOTION_MAP = Object.fromEntries(EMOTIONS.map(e => [e.id, e]));

// 世界参数
export const WORLD = {
  ringRadius: 26,      // 岛屿环绕总部的半径
  orbRingRadius: 3.90, // 第一圈记忆球贴着岛缘转
  orbRingStep: 0.62,   // 每满一圈，下一圈往外推这么多
  orbPerRing: 8,       // 最内圈放几颗
  orbRingGrow: 4,      // 外圈周长更长，每往外一圈多放几颗
};
