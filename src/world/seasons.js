// 季节：只是个叫法，树不跟着换衣服。
//
// 季节不跟着系统时间走，跟着「时间轴现在停在哪一天」走 ——
// 拖着时间轴回放，日期旁边跟着报出那天是什么季节；停在「现在」，那就是今天。
//
// 曾经这里还管着树叶的颜色：四个锚点各带一组 tint / mix，树一年年地黄了又绿。
// 拆掉了。原因不是不好看，是那套着色认不出什么是叶子 —— 树和建筑共用一个材质，
// 只能靠「绿压过蓝就是叶子」去猜，茅草屋顶、胡萝卜全被猜成叶子，
// 和树叶一起推成同一个 lum * tint：色相丢光，只剩亮度差。
// 深秋时整座岛是一个金色，建筑和树分不出来。
// 树四季长青，各自的顶点色就都留住了。

const DAY = 864e5;

/** 四个锚点，锚的是「这一季最典型的样子」，不是节气 */
export const SEASONS = [
  { id: 'winter', name: '冬', day: 20  },  // 1 月中
  { id: 'spring', name: '春', day: 105 },  // 4 月中
  { id: 'summer', name: '夏', day: 190 },  // 7 月初
  { id: 'autumn', name: '秋', day: 288 },  // 10 月中
];

/** 一年中的第几天，1..366 */
function dayOfYear(t) {
  const d = new Date(t);
  return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) -
          Date.UTC(d.getFullYear(), 0, 0)) / DAY;
}

/**
 * 某一天算哪一季：落在最近的两个锚点之间，过了一半就归后一个。
 * south = true 把日子推半年，南半球的秋天就落回三四月。
 */
export function seasonAt(t, south = false) {
  const n = SEASONS.length;
  let doy = dayOfYear(t);
  if (south) doy = (doy + 182.5) % 365;

  let i = 0;
  while (i < n && SEASONS[i].day <= doy) i++;
  const b = SEASONS[i % n];                 // 下一个锚点
  const a = SEASONS[(i - 1 + n) % n];       // 上一个（年初时绕回去年的冬）

  let span = b.day - a.day; if (span <= 0) span += 365;
  let into = doy - a.day;   if (into < 0) into += 365;
  const k = span ? Math.min(1, into / span) : 0;

  return k < 0.5 ? { id: a.id, name: a.name } : { id: b.id, name: b.name };
}
