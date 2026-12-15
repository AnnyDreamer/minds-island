// 让它自己认出这一刻属于哪儿。
//
// 三家都能用：Claude 走 Anthropic 官方 SDK，千问和 Kimi 走它们的 OpenAI 兼容接口。
// 两家国内的都开了 CORS（Kimi 回显 Origin，千问是 *），所以浏览器直连是通的，
// 这个纯静态的项目不用为它们加一层后端。
//
// 岛和情绪的清单是从 config.js 现读的 —— 你按 README 把五座岛换成自己的，
// 这里不用改一个字，它认的就是你的岛。
//
// 隐私：只发文字，图片和视频的 Blob 一个字节都不出这台机器。
// key 存在你自己的 localStorage 里，请求从你的浏览器直连服务商，不经过任何中间人 ——
// 代价是这套只适合自己用，要发给别人就得在前面加一层代理。

import { ISLANDS, EMOTIONS } from './config.js';

export const NEW_ISLAND = '__new__';

/**
 * 模型名是会过期的 —— Kimi 的 moonshot-v1 系列 2026 年 8 月底就停用了。
 * 所以这里的 model 只是个默认值，设置里能改；报「模型不存在」就去官方文档查当前的名字。
 */
export const PROVIDERS = [
  {
    id: 'anthropic', name: 'Claude', style: 'anthropic',
    model: 'claude-opus-5',
    where: 'console.anthropic.com',
  },
  {
    id: 'kimi', name: 'Kimi', style: 'openai',
    model: 'kimi-k3',
    base: 'https://api.moonshot.cn/v1',
    where: 'platform.moonshot.cn',
  },
  {
    id: 'qwen', name: '通义千问', style: 'openai',
    model: 'qwen3.7-plus',
    base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    where: 'bailian.console.aliyun.com',
  },
];

export const providerById = id => PROVIDERS.find(p => p.id === id) || PROVIDERS[0];

const STORE = 'mind-islands.ai';

/** { provider, key, model }；model 空着就用这家的默认 */
export function getConfig() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(STORE)); } catch (_) { /* 没有就没有 */ }
  const p = providerById(raw?.provider);
  return { provider: p.id, key: raw?.key || '', model: raw?.model || p.model };
}

export function setConfig(cfg) {
  try {
    if (cfg && cfg.key) localStorage.setItem(STORE, JSON.stringify(cfg));
    else localStorage.removeItem(STORE);
  } catch (e) {
    console.warn('[心灵岛屿] key 存不进本地。', e);
  }
}

export const hasKey = () => !!getConfig().key;

const listIslands = () =>
  ISLANDS.map(d => `- ${d.id}（${d.name}）：${d.motto}`).join('\n');
const listEmotions = () =>
  EMOTIONS.map(e => `- ${e.id}（${e.name}）`).join('\n');

const SYSTEM = () => `你在帮一个人整理他刚记下的一个瞬间，把它放进「心灵岛屿」——一个把记忆变成岛屿的地方。

这些是岛，每座岛后面那句是它收着什么样的记忆：
${listIslands()}

这些是情绪：
${listEmotions()}

四条要求：

1. islandId 一般是上面列出的其中一个。拿不准、但确实沾边，就选最贴近的那座。
2. 只有当这段记忆**真的哪座岛都装不下**时，islandId 才填 "${NEW_ISLAND}"，
   同时在 newIsland 里给出一座新岛。这个人的世界会因此多一座岛，所以要慎重 ——
   "和同事吃了顿饭" 属于友谊岛，不需要新岛；
   但 "终于把画了三年的画卖出去了"、"确诊那天" 这种，现有的岛确实收不住。
   不需要新岛时，newIsland 的三个字段都填空字符串。
3. emotions 是一组权重，加起来是 1。真实的瞬间很少只有一种情绪 ——
   一件事里如果有说不清的成分（高兴里带着舍不得、松了口气但也后怕），就给两到三种。
   只有情绪确实单纯时才给一种。
4. title 是这一刻的标题，最多 14 个字。

新岛怎么起：name 是两到四个字加上「岛」，像上面那几座一样。
emoji 一个。motto 是一句话，说清这座岛收着什么样的记忆，
语气和上面那几句一致 —— 不是定义，是一句能戳到人的话。

标题要用记的人自己的语气，像他在跟自己说话。写他说了什么、发生了什么，
不要写成第三人称的概括。比如：

  原话：今天和妈妈通了很久电话，她说院子里的桂花开了
  好的标题：妈妈说桂花开了
  不好的标题：与母亲的温馨通话

  原话：上台前手一直在抖 但灯亮起来就好了
  好的标题：灯亮起来就好了
  不好的标题：克服上台紧张`;

/**
 * OpenAI 兼容那条路只保证 json_object，不保证认 json_schema，
 * 所以结构写在 prompt 里，回来之后照样按 schema 那套校验一遍。
 */
const JSON_SPEC = () => `

只输出一个 JSON 对象，不要代码围栏，不要任何解释。结构：

{
  "islandId": ${JSON.stringify([...ISLANDS.map(d => d.id), NEW_ISLAND])} 中的一个,
  "newIsland": { "name": "", "emoji": "", "motto": "" },
  "emotions": [{ "id": ${JSON.stringify(EMOTIONS.map(e => e.id))} 中的一个, "weight": 0.0 }],
  "title": ""
}`;

/** 拿岛和情绪的清单现生成 schema —— 换了岛屿定义，约束跟着换 */
function outputFormat() {
  return {
    type: 'json_schema',
    schema: {
      type: 'object',
      properties: {
        islandId: { type: 'string', enum: [...ISLANDS.map(d => d.id), NEW_ISLAND] },
        newIsland: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            emoji: { type: 'string' },
            motto: { type: 'string' },
          },
          required: ['name', 'emoji', 'motto'],
          additionalProperties: false,
        },
        emotions: {
          type: 'array',
          minItems: 1,
          maxItems: EMOTIONS.length,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', enum: EMOTIONS.map(e => e.id) },
              weight: { type: 'number' },
            },
            required: ['id', 'weight'],
            additionalProperties: false,
          },
        },
        title: { type: 'string' },
      },
      required: ['islandId', 'newIsland', 'emotions', 'title'],
      additionalProperties: false,
    },
  };
}

let sdkPromise = null;

/** SDK 只在真用 Claude 的时候才下载 —— 用千问和 Kimi 的人一个字节都不用背 */
async function anthropicCall(text, cfg, signal) {
  if (!sdkPromise) sdkPromise = import('@anthropic-ai/sdk').then(m => m.default);
  const Anthropic = await sdkPromise;
  const client = new Anthropic({ apiKey: cfg.key, dangerouslyAllowBrowser: true });

  const r = await client.messages.create({
    model: cfg.model,
    max_tokens: 1024,
    system: SYSTEM(),
    output_config: { effort: 'low', format: outputFormat() },
    messages: [{ role: 'user', content: text }],
  }, { signal });

  if (r.stop_reason === 'refusal') return null;
  return r.content.find(b => b.type === 'text')?.text || null;
}

/** 千问 / Kimi：两家都是 OpenAI 兼容的 /chat/completions */
async function openaiCall(text, cfg, signal) {
  const p = providerById(cfg.provider);
  const res = await fetch(`${p.base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
    signal,
    body: JSON.stringify({
      model: cfg.model,
      messages: [
        { role: 'system', content: SYSTEM() + JSON_SPEC() },
        { role: 'user', content: text },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.3,
      max_tokens: 800,
    }),
  });

  if (!res.ok) {
    // 模型名过期是最常见的一种失败，把服务商自己的话原样带出来
    let why = `HTTP ${res.status}`;
    try {
      const e = await res.json();
      why = e?.error?.message || e?.message || why;
    } catch (_) { /* 连错误都不是 JSON，就用状态码 */ }
    throw new Error(`${p.name}：${why}`);
  }

  const j = await res.json();
  return j?.choices?.[0]?.message?.content || null;
}

/** 有的模型会自作主张包一层代码围栏 */
function parseJSON(raw) {
  const s = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  return JSON.parse(a >= 0 && b > a ? s.slice(a, b + 1) : s);
}

/**
 * 认一条记忆：它属于哪座岛、带着什么情绪、该叫什么。
 * 认不出来就返回 null —— 调用方自己有一套兜底，不该被这里的失败卡住。
 */
export async function classify(text, signal) {
  const cfg = getConfig();
  if (!cfg.key || !text.trim()) return null;

  const p = providerById(cfg.provider);
  const raw = p.style === 'anthropic'
    ? await anthropicCall(text.trim(), cfg, signal)
    : await openaiCall(text.trim(), cfg, signal);
  if (!raw) return null;

  const out = parseJSON(raw);

  // 不管走哪条路，回来都按同一套校验 —— json_object 那条本来就没有 schema 兜底
  const ids = new Set(ISLANDS.map(d => d.id));
  const emoIds = new Set(EMOTIONS.map(e => e.id));

  const emotions = {};
  for (const e of Array.isArray(out.emotions) ? out.emotions : []) {
    if (e && emoIds.has(e.id) && typeof e.weight === 'number' && e.weight > 0) {
      emotions[e.id] = e.weight;
    }
  }

  const ni = out.newIsland || {};
  const wantsNew = out.islandId === NEW_ISLAND;
  return {
    islandId: ids.has(out.islandId) ? out.islandId : (wantsNew ? NEW_ISLAND : null),
    // 三个字段齐了才算数：说要新岛但没起好名字的话，调用方会退回旧岛
    newIsland: wantsNew && ni.name && ni.emoji && ni.motto
      ? { name: String(ni.name).trim().slice(0, 8),
          emoji: [...String(ni.emoji).trim()][0] || '🏝️',
          motto: String(ni.motto).trim().slice(0, 24) }
      : null,
    emotions: Object.keys(emotions).length ? emotions : null,
    title: String(out.title || '').trim().slice(0, 40),
  };
}
