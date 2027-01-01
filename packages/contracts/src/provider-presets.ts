/**
 * 配置模型服务(KEY1):选服务商 → 粘贴密钥 → 保存。
 * 预设表、模型列表的解析 / 过滤 / 默认项、探测目标的排法与表单状态机都在这里。
 * 纯数据 + 纯函数:不碰 DOM、不发请求。主进程(探测前的地址守卫、密钥页外开)与渲染进程(表单)共用。
 * 表里的地址与依据由监督者核实(2026-12-13),不要凭印象改。
 */

export type PresetId = 'zhipu' | 'modelscope' | 'siliconflow' | 'zhipu-coding' | 'deepseek' | 'kimi' | 'qwen' | 'doubao' | 'openai' | 'openrouter';
/** 「自定义」不是预设:接口地址由用户填。 */
export type ProviderId = PresetId | 'custom';

export interface ProviderPreset {
  readonly id: PresetId;
  /** 写进内核的 provider 名:稳定、ASCII、与界面语言无关;内核只收字母、数字、下划线、连字符(见 PROVIDER_NAME_PATTERN),所以不用空格。 */
  readonly name: string;
  readonly labelZh: string;
  readonly labelEn: string;
  /** OpenAI 兼容接口地址。 */
  readonly baseUrl: string;
  /** 创建密钥的页面(渲染进程只能按 id 请求外开,不能传 URL)。 */
  readonly keyPage: string;
  /**
   * 密钥形状:只用来给自动识别排候选,不作校验。
   * broad = 「sk- 开头、后面至少 20 位」这类通用形状:任何定长密钥都满足,只在 没有 定长形状匹配时才当候选。
   */
  readonly keyShape: { readonly pattern: RegExp; readonly broad: boolean } | null;
  /** 自家模型字样(小写):命中的排在列表前面;空 = 不排。 */
  readonly family: readonly string[];
  /** 拉不到模型列表时才用的兜底模型;空 = 让用户手填。 */
  readonly fallbackModels: readonly string[];
  /** 这家有可以免费用的模型 / 额度(KEY5;内容监督者 2026-12-31 核实)。没写 = 不免费。 */
  readonly free?: boolean;
  /** 「免费开始」卡片上的一句话(KEY5)。 */
  readonly freeNoteZh?: string;
  readonly freeNoteEn?: string;
  /**
   * 免费模型的 id,同时是偏好顺序(KEY5):拉到的列表里按这个顺序找第一个在列表里的当默认(不分大小写);
   * 以「:」开头的条目 = 「id 以它结尾」的规则(OpenRouter 的 `:free`)。
   */
  readonly freeModels?: readonly string[];
}

/** 界面上 chips 的顺序(「自定义」排在最后,不是预设)。 */
export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    // 标准密钥页与地址出自官方文档 docs.bigmodel.cn/cn/api/introduction;官方文档目录里没有「查询模型列表」接口,
    // 所以很可能拉不到列表 → 兜底免费的 glm-4.7-flash(KEY5;收费的 glm-5.4 仍在内核里可用,用户在模型框里手填即可)。
    // 免费:官方文档 docs.bigmodel.cn/cn/guide/models/free/ 下 GLM-4.7-Flash、GLM-4.5-Flash 都免费。核实 2026-12-31。
    id: 'zhipu', name: 'Zhipu-GLM', labelZh: '智谱 GLM', labelEn: 'Zhipu GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4', keyPage: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    keyShape: { pattern: /^[0-9a-f]{32}\.[A-Za-z0-9]{16}$/, broad: false },
    family: ['glm'], fallbackModels: ['glm-4.7-flash'],
    free: true, freeNoteZh: 'GLM-4.7-Flash 等模型长期免费', freeNoteEn: 'GLM-4.7-Flash and other models are free',
    freeModels: ['glm-4.7-flash', 'glm-4.5-flash'],
  },
  {
    // 魔搭 ModelScope:GET https://api-inference.modelscope.cn/v1/models 不带密钥返回 200(112 个模型);
    // 密钥页 https://www.modelscope.cn/my/myaccesstoken。免费额度是每日总额(以官网为准),卡片上不写具体数字。
    // 密钥没有固定形状 → 不设。核实 2026-12-31。
    id: 'modelscope', name: 'ModelScope', labelZh: '魔搭', labelEn: 'ModelScope',
    baseUrl: 'https://api-inference.modelscope.cn/v1', keyPage: 'https://www.modelscope.cn/my/myaccesstoken',
    keyShape: null,
    family: ['glm', 'qwen', 'deepseek', 'kimi', 'minimax'], fallbackModels: ['ZhipuAI/GLM-4.7-Flash'],
    free: true, freeNoteZh: '上百个模型免费调用,有每日额度', freeNoteEn: 'Over a hundred models, free within a daily quota',
    freeModels: ['ZhipuAI/GLM-5.2', 'Qwen/Qwen3.8-27B', 'ZhipuAI/GLM-4.7-Flash', 'deepseek-ai/DeepSeek-V4.1-Flash-1214'],
  },
  {
    // 硅基流动:官方价格页 www.siliconflow.cn/pricing 标为免费的对话模型是 THUDM/GLM-Z1-9B-0414、tencent/Hunyuan-MT-7B;
    // /v1/models 不带密钥 401;密钥页 https://cloud.siliconflow.cn/account/ak。密钥没有固定形状 → 不设。核实 2026-12-31。
    id: 'siliconflow', name: 'SiliconFlow', labelZh: '硅基流动', labelEn: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1', keyPage: 'https://cloud.siliconflow.cn/account/ak',
    keyShape: null,
    family: [], fallbackModels: ['THUDM/GLM-Z1-9B-0414'],
    free: true, freeNoteZh: '部分小模型免费', freeNoteEn: 'Some small models are free',
    freeModels: ['THUDM/GLM-Z1-9B-0414', 'tencent/Hunyuan-MT-7B'],
  },
  {
    // 编程套餐密钥在 bigmodel.cn/coding-plan/personal/overview,地址 /api/coding/paas/v4。官方文档
    // docs.bigmodel.cn/cn/coding-plan/notice/api-key-management:个人套餐 / 团队套餐 / 标准 API 的密钥互不通用。核实 2026-12-13。
    id: 'zhipu-coding', name: 'Zhipu-GLM-Coding', labelZh: '智谱 GLM 编程套餐', labelEn: 'Zhipu GLM Coding Plan',
    baseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4', keyPage: 'https://bigmodel.cn/coding-plan/personal/overview',
    keyShape: { pattern: /^[0-9a-f]{32}\.[A-Za-z0-9]{16}$/, broad: false },
    family: ['glm'], fallbackModels: ['glm-5.4'],
  },
  {
    // 官方「List Models」GET /models,示例响应里的模型是 deepseek-flash、deepseek-v4-pro。核实 2026-12-13。
    id: 'deepseek', name: 'DeepSeek', labelZh: 'DeepSeek', labelEn: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1', keyPage: 'https://platform.deepseek.com/api_keys',
    keyShape: { pattern: /^sk-[0-9a-f]{32}$/, broad: false },
    family: ['deepseek'], fallbackModels: ['deepseek-v4-pro', 'deepseek-flash'],
  },
  {
    // platform.moonshot.cn/console/api-keys 会跳到 platform.kimi.com/console/api-keys;/v1/models 存在。核实 2026-12-13。
    id: 'kimi', name: 'Kimi', labelZh: 'Kimi', labelEn: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1', keyPage: 'https://platform.moonshot.cn/console/api-keys',
    keyShape: { pattern: /^sk-[A-Za-z0-9]{20,}$/, broad: true },
    family: ['kimi', 'moonshot'], fallbackModels: [],
  },
  {
    // 阿里云百炼:/compatible-mode/v1/models 存在;密钥页是大模型服务平台百炼控制台。核实 2026-12-13。
    // 新用户每个模型有免费额度(官方活动页说法;KEY5)。没有「一直免费」的模型 → freeModels 留空。
    id: 'qwen', name: 'Qwen', labelZh: '通义千问', labelEn: 'Qwen',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', keyPage: 'https://bailian.console.aliyun.com/?apiKey=1',
    keyShape: { pattern: /^sk-[0-9a-f]{32}$/, broad: false },
    family: ['qwen', 'qwq'], fallbackModels: [],
    free: true, freeNoteZh: '新用户每个模型有免费额度', freeNoteEn: 'New accounts get free quota per model', freeModels: [],
  },
  {
    // 火山方舟:密钥页 www.volcengine.com/console/ark/region:ark+cn-beijing/apiKey(网传的 experience/ark?apikey=1 是体验页);/api/v3/models 存在。
    // 方舟密钥是 UUID 形状,与别家分不开 → 不设形状。核实 2026-12-13。
    id: 'doubao', name: 'Doubao', labelZh: '豆包', labelEn: 'Doubao',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', keyPage: 'https://www.volcengine.com/console/ark/region:ark+cn-beijing/apiKey',
    keyShape: null,
    family: ['doubao', 'seed'], fallbackModels: [],
  },
  {
    // /v1/models 与 platform.openai.com/api-keys 出自公开文档;监督者这台机器的网络直连不到,没有从本机验证过。登记 2026-12-13。
    id: 'openai', name: 'OpenAI', labelZh: 'OpenAI', labelEn: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1', keyPage: 'https://platform.openai.com/api-keys',
    keyShape: { pattern: /^sk-(proj-)?[A-Za-z0-9_-]{20,}$/, broad: true },
    family: ['gpt', 'o1', 'o3', 'o4', 'codex'], fallbackModels: [],
  },
  {
    // /api/v1/models 不带密钥也返回 200 + data[].id;openrouter.ai/keys 存在。列表里各家模型都有 → 不排。核实 2026-12-13。
    id: 'openrouter', name: 'OpenRouter', labelZh: 'OpenRouter', labelEn: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1', keyPage: 'https://openrouter.ai/keys',
    keyShape: { pattern: /^sk-or-v1-/, broad: false },
    family: [], fallbackModels: [],
    // 免费:带 :free 后缀的模型(KEY5;核实 2026-12-31)
    free: true, freeNoteZh: '带 :free 后缀的模型免费', freeNoteEn: 'Models with a :free suffix are free',
    freeModels: [':free'],
  },
];

/**
 * 自动识别的顺序(没选服务商、按密钥形状找到几个候选时)。
 * 智谱两家排最前,而且编程套餐在标准之前:智谱官方文档写明三类密钥互不通用(套餐密钥只认 /api/coding/paas/v4,
 * 标准密钥只认 /api/paas/v4);历史兼容密钥两个地址都认,但走标准地址会按量扣费 —— 先取套餐地址才不会把套餐密钥的计费走错。
 * 魔搭、硅基流动没有密钥形状,实际不会被自动选中;排在这里只是与表序一致(KEY5)。
 */
export const DETECT_ORDER: readonly PresetId[] = ['zhipu-coding', 'zhipu', 'modelscope', 'siliconflow', 'deepseek', 'openrouter', 'kimi', 'qwen', 'doubao', 'openai'];

/** 「免费开始」卡片的顺序(KEY5):写死,不从表序推导。 */
export const FREE_CARD_ORDER: readonly PresetId[] = ['zhipu', 'modelscope', 'siliconflow', 'openrouter'];

/** 「免费开始」的几张卡片(顺序见 FREE_CARD_ORDER)。 */
export function freePresets(): ProviderPreset[] {
  return FREE_CARD_ORDER.flatMap((id) => { const p = presetOf(id); return p === undefined ? [] : [p]; });
}

/** 演示密钥的标记(假主机模式):标记决定替身怎么答,标记之后的形状决定它是哪一家的。 */
export const DEMO_KEY_MARKERS = { ok: 'demo-ok-', auth: 'demo-auth-', down: 'demo-down-' } as const;
const DEMO_KEY_MARKER = /^demo-(?:ok|auth|down)-/;

export function presetOf(id: ProviderId | null | undefined): ProviderPreset | undefined {
  if (id === null || id === undefined || id === 'custom') return undefined;
  return PROVIDER_PRESETS.find((p) => p.id === id);
}

/** 预设的界面名(与写进内核的 name 分开:label 随语言变,name 不变)。 */
export function presetLabel(preset: ProviderPreset, locale: 'zh' | 'en'): string {
  return locale === 'en' ? preset.labelEn : preset.labelZh;
}

/** 创建密钥的页面:只认预设表里的 id;别的(包括「自定义」、路径、URL)一律 null。 */
export function keyPageFor(id: unknown): string | null {
  return typeof id === 'string' ? presetOf(id as ProviderId)?.keyPage ?? null : null;
}

export function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

/** 地址拆开后的几段:protocol 带冒号(小写)、hostname(IPv6 带方括号)、host = 主机名 + 非默认端口。 */
export interface ParsedUrl {
  readonly protocol: string;
  readonly hostname: string;
  readonly host: string;
}

/**
 * 按「协议://主机[:端口][/路径]」拆开;拆不开 = null。只认 http 与 https;主机只认字母、数字、下划线、连字符组成的名字
 * (段与段之间一个点)或方括号里的 IPv6。
 * 不用运行时的 URL 解析器:Chromium 与 Node 对 https://not a url 这类地址的结论不一样(前者收下、把空格编成 %20,后者判无效),
 * 深开鸿那边的表单状态机也没有同一个解析器 —— 两端用同一条正则,结论才一样。
 * 不认用户名密码、国际化域名(要写 punycode)、末尾带点的名字:这些一律算「接口地址看不懂」,探测守卫里算「不许探测」
 * (判严不会把密钥多发出去)。缩写的 IPv4(如 127.1)按普通名字算:收得下,但不算本机地址。
 */
const PARSED_URL = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)(?::([0-9]+))?(?:[/?#][^\s]*)?$/;

export function parseUrl(raw: string): ParsedUrl | null {
  const m = PARSED_URL.exec(raw.trim());
  if (m === null) return null;
  const scheme = m[1]!.toLowerCase();
  if (scheme !== 'http' && scheme !== 'https') return null;
  const hostname = m[2]!.toLowerCase();
  const defaultPort = scheme === 'http' ? '80' : '443';
  const port = m[3] !== undefined && m[3] !== '' && m[3] !== defaultPort ? `:${m[3]}` : '';
  return { protocol: `${scheme}:`, hostname, host: `${hostname}${port}` };
}

/** 「主机:端口」开头(后面是路径 / 查询 / 片段,或到头了):看着像带了协议,其实只是没写协议。 */
const HOST_PORT = /^(?:\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9_.-]+):\d+(?:[/?#]|$)/;
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/** 地址里主机那一段:「主机[:端口]」里端口之前的部分(方括号里的 IPv6 连方括号一起),小写。 */
function hostPartOf(address: string): string {
  return address.split(/[/?#]/)[0]!.replace(/:\d+$/, '').toLowerCase();
}

/**
 * 去首尾空白、去末尾的 `/`、补协议;空串仍是空串。补协议的规矩(复杂留给系统,用户少写一点):
 *  - 写了协议的(`https://…`、`http://…`)原样;
 *  - 没写协议的补协议 —— 本机地址(localhost、127.0.0.1、[::1])补 `http://`(本地模型服务都是 http),别的补 `https://`;
 *  - `localhost:11434/v1`、`127.0.0.1:11434/v1` 这种「主机:端口」看着像带了协议,按没写协议算。
 */
export function normalizeBaseUrl(s: string): string {
  const trimmed = s.trim().replace(/\/+$/, '');
  if (trimmed === '') return '';
  if (SCHEME.test(trimmed) && !HOST_PORT.test(trimmed)) return trimmed;
  return `${isLoopbackHost(hostPartOf(trimmed)) ? 'http' : 'https'}://${trimmed}`;
}

/** 可以把密钥发到这个地址吗:只许 https,或 http 且主机是本机(本地模型服务);地址拆不开的不发。 */
export function isProbeAllowed(baseUrl: string): boolean {
  const url = parseUrl(baseUrl);
  if (url === null) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && isLoopbackHost(url.hostname);
}

/** 地址的主机名(带端口);不是合法地址时是空串。 */
export function hostOf(baseUrl: string): string {
  const url = parseUrl(baseUrl);
  return url === null ? '' : url.host;
}

/** 把地址的主机名转写成内核收得下的服务商名(packages/kernel/src/config.ts:261 只认字母、数字、下划线、连字符):
 *  主机名里别的字符每连续一段换成一个「-」,去掉首尾的「-」;转完是空的就用 custom。 */
export function providerNameOfHost(host: string): string {
  const slug = host.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return slug === '' ? 'custom' : slug;
}

/** 内核对服务商名的规矩(packages/kernel/src/config.ts:261):只认字母、数字、下划线、连字符。 */
export const PROVIDER_NAME_PATTERN = /^[a-zA-Z0-9_-]+$/;

/** 这个名称内核收得下吗(非空,且只含字母、数字、下划线、连字符)。 */
export function providerNameAccepted(name: string): boolean {
  return PROVIDER_NAME_PATTERN.test(name);
}

/**
 * 模型列表的地址。与内核拼 chat/completions 用同一条规则(内核 packages/kernel/src/provider.ts 的 endpoint(),
 * 这里只引用、不 import):以 /vN 结尾 → {base}/models;否则 → {base}/v1/models。
 */
export function modelsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  return /\/v\d+$/.test(base) ? `${base}/models` : `${base}/v1/models`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function modelList(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (isRecord(json) && Array.isArray(json.data)) return json.data;
  if (isRecord(json) && Array.isArray(json.models)) return json.models;
  return null;
}

/** 是不是认得的模型列表形状(可以是空列表);probeModels 用它区分「空列表」与「认不出」。 */
export function hasModelListShape(json: unknown): boolean {
  return modelList(json) !== null;
}

/** 从 {data:[{id}]} / [{id}] / ["id"] / {models:[{id|name}]} 里取模型 ID:去重、去空;认不出 → []。 */
export function parseModelIds(json: unknown): string[] {
  const list = modelList(json);
  if (list === null) return [];
  const byName = !Array.isArray(json);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const id = typeof item === 'string' ? item
      : isRecord(item) && typeof item.id === 'string' ? item.id
        : byName && isRecord(item) && typeof item.name === 'string' ? item.name : '';
    const trimmed = id.trim();
    if (trimmed === '' || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/** 明显不是对话模型的字样(id 里出现就滤掉;大小写不计)。 */
const NON_CHAT = ['embedding', 'rerank', 'whisper', 'tts', 'audio', 'asr', 'speech', 'image', 'cogview', 'cogvideo', 'video', 'realtime', 'moderation', 'moderat', 'transcribe', 'dall-e', 'img'];

/** 去掉非对话模型;「自家字样」的排前面,其余保持服务商给的顺序。 */
export function chatModels(ids: readonly string[], family: readonly string[] = []): string[] {
  const chat = ids.filter((id) => { const low = id.toLowerCase(); return !NON_CHAT.some((word) => low.includes(word)); });
  if (family.length === 0) return chat;
  const own = family.map((f) => f.toLowerCase());
  const isOwn = (id: string): boolean => { const low = id.toLowerCase(); return own.some((f) => low.includes(f)); };
  return [...chat.filter(isOwn), ...chat.filter((id) => !isOwn(id))];
}

/** 免费规则的命中:不以「:」开头的条目 = 整个 id 相同;以「:」开头的 = id 以它结尾。不分大小写。 */
const matchesFreeRule = (rule: string, modelId: string): boolean => {
  const id = modelId.toLowerCase();
  const want = rule.toLowerCase();
  return rule.startsWith(':') ? id.endsWith(want) : id === want;
};

/** 这个模型算不算这家预设的免费模型(按 freeModels 的规则;预设没有 freeModels = 都不算)。 */
export function isFreeModel(preset: Pick<ProviderPreset, 'freeModels'>, modelId: string): boolean {
  return (preset.freeModels ?? []).some((rule) => matchesFreeRule(rule, modelId));
}

/**
 * 状态行要不要写「默认 …(免费)」(KEY5):探测成功、模型还是系统选的那一个(用户没在模型框里改过)、而且是所选服务商的免费模型。
 * 用户换成别的模型之后就不写了 —— 那已经不是「默认」。
 */
export function defaultModelIsFree(s: ProviderSetupState): boolean {
  if (s.status.kind !== 'ok' || s.modelEdited || s.pickedId === null || s.model === '') return false;
  const preset = presetOf(s.pickedId);
  return preset !== undefined && isFreeModel(preset, s.model);
}

/**
 * 默认选哪个(KEY5 起三段):先 freeModels —— 按它的顺序找第一个在列表里的(「:xxx」= 第一个以 xxx 结尾的);
 * 再 自家字样排在前面的第一个;最后 兜底的第一个;都没有 = 空(让用户手填)。列表为空时直接给兜底的第一个。
 * 没设 freeModels 的预设:结果与从前相同。非对话模型先滤掉。
 */
export function pickDefaultModel(models: readonly string[], preset: Pick<ProviderPreset, 'family' | 'freeModels' | 'fallbackModels'>): string {
  const chat = chatModels(models, preset.family);
  for (const rule of preset.freeModels ?? []) {
    const hit = chat.find((m) => matchesFreeRule(rule, m));
    if (hit !== undefined) return hit;
  }
  return chat[0] ?? preset.fallbackModels[0] ?? '';
}

/** 按密钥形状找候选,按识别顺序排;认不出 → []。 */
export function candidatesForKey(key: string): PresetId[] {
  const shape = key.trim().replace(DEMO_KEY_MARKER, '');
  const matching = (broad: boolean): PresetId[] => DETECT_ORDER.filter((id) => {
    const s = presetOf(id)?.keyShape;
    return s !== null && s !== undefined && s.broad === broad && s.pattern.test(shape);
  });
  const strict = matching(false);
  return strict.length > 0 ? strict : matching(true);
}

/* ---- 探测 ---- */

export type ProbeFailReason = 'auth' | 'http' | 'network' | 'timeout' | 'shape';
export type ProbeResult = { ok: true; models: string[] } | { ok: false; status?: number; reason: ProbeFailReason };
export type ProbeFn = (baseUrl: string, apiKey: string) => Promise<ProbeResult>;
export interface ProbeTarget { readonly id: ProviderId; readonly baseUrl: string }
export interface ProbeResultFor { readonly id: ProviderId; readonly result: ProbeResult }

/** 探测输入的守卫(主进程 IPC 与识别流程共用):地址规范化后不在白名单里、或密钥为空 = 不探测。 */
export function parseProbeInput(input: unknown): { ok: true; baseUrl: string; apiKey: string } | { ok: false; code: string; error: string } {
  const rec = isRecord(input) ? input : {};
  const baseUrl = normalizeBaseUrl(typeof rec.baseUrl === 'string' ? rec.baseUrl.slice(0, 300) : '');
  const apiKey = typeof rec.apiKey === 'string' ? rec.apiKey.trim().slice(0, 300) : '';
  if (!isProbeAllowed(baseUrl)) return { ok: false, code: 'BAD_REQUEST', error: 'address not allowed' };
  if (apiKey === '') return { ok: false, code: 'BAD_REQUEST', error: 'api key required' };
  return { ok: true, baseUrl, apiKey };
}

/* ---- 表单状态机 ---- */

/** 状态行说的对象:某一家预设,或自定义地址的主机。 */
export type ProbeSubject = { readonly kind: 'preset'; readonly id: PresetId } | { readonly kind: 'custom'; readonly host: string };

export type ProbeStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'ok'; readonly subject: ProbeSubject; readonly count: number }
  | { readonly kind: 'rejected'; readonly subject: ProbeSubject }
  | { readonly kind: 'unreachable'; readonly subject: ProbeSubject }
  | { readonly kind: 'unrecognized' }
  | { readonly kind: 'unsafe'; readonly host: string };

export interface ProviderSetupState {
  /** null = 还没选服务商。 */
  readonly pickedId: ProviderId | null;
  /** 选服务商的来路(KEY5):'free' = 点的是「免费开始」的卡片;null = 别的(chip、自动识别)。只用来展示 / 埋点。 */
  readonly pickedVia: 'free' | null;
  readonly apiKey: string;
  readonly name: string;
  /** 名称是用户改过的:不再跟着接口地址自动取主机名。 */
  readonly nameEdited: boolean;
  /** 接口地址(用户输入的原样;预设 = 预设地址)。 */
  readonly baseUrl: string;
  readonly model: string;
  /** 模型是用户在文本框里手填的:探测失败时不被兜底覆盖。 */
  readonly modelEdited: boolean;
  /** 探测成功后的列表(已过滤排序);空 = 文本框。 */
  readonly models: readonly string[];
  /** 进行中的探测(目标都回来后由一次 probe/done 交回);结果的归属凭 key / pickedId 判定,对不上的一律丢弃。 */
  readonly probe: { readonly key: string; readonly pickedId: ProviderId | null; readonly auto: boolean; readonly targets: readonly ProbeTarget[] } | null;
  readonly status: ProbeStatus;
}

export type ProviderSetupEvent =
  | { type: 'pick'; id: ProviderId; via?: 'free' }
  | { type: 'key'; value: string }
  | { type: 'baseUrl'; value: string }
  | { type: 'name'; value: string }
  | { type: 'model'; value: string }
  | { type: 'probe/start' }
  | { type: 'probe/done'; key: string; pickedId: ProviderId | null; results: readonly ProbeResultFor[] }
  | { type: 'reset' };

export const INITIAL_PROVIDER_SETUP: ProviderSetupState = {
  pickedId: null, pickedVia: null, apiKey: '', name: '', nameEdited: false, baseUrl: '', model: '', modelEdited: false, models: [], probe: null, status: { kind: 'idle' },
};

const IDLE: ProbeStatus = { kind: 'idle' };
const CHECKING: ProbeStatus = { kind: 'checking' };
const UNRECOGNIZED: ProbeStatus = { kind: 'unrecognized' };
/** 「自定义」地址(不是预设)挑默认模型时用:不排、没有免费规则、没有兜底。 */
const NO_PRESET: Pick<ProviderPreset, 'family' | 'freeModels' | 'fallbackModels'> = { family: [], freeModels: [], fallbackModels: [] };

/** 保存时要写进内核的四项;名称不合内核的规矩、地址解析不出主机名、模型为空 = 还不能保存(密钥留空 = 保留已存密钥)。 */
export interface ProviderSetupInput { readonly name: string; readonly baseUrl: string; readonly model: string; readonly apiKey: string }
export function providerInputOf(s: ProviderSetupState): ProviderSetupInput | null {
  const name = s.name.trim();
  const baseUrl = normalizeBaseUrl(s.baseUrl);
  const model = s.model.trim();
  // 名称不合内核的规矩、地址解析不出主机名:都不是能保存的,表单这一侧就拦下(以前要送到内核才被拒)
  if (!providerNameAccepted(name) || hostOf(baseUrl) === '' || model === '') return null;
  return { name, baseUrl, model, apiKey: s.apiKey.trim() };
}

/** 这一次探测要打哪些地址;auto = 目标来自密钥形状(用户没指明服务商)。 */
function planProbe(pickedId: ProviderId | null, key: string, baseUrl: string):
  | { readonly targets: readonly ProbeTarget[]; readonly auto: boolean }
  | { readonly none: 'unrecognized' }
  | { readonly none: 'unsafe'; readonly host: string } {
  const typed = baseUrl.trim();
  // 用户亲手选了预设、没改地址:只探测它自己的接口地址
  const preset = presetOf(pickedId);
  if (preset !== undefined && (typed === '' || normalizeBaseUrl(typed) === preset.baseUrl)) {
    return { targets: [{ id: preset.id, baseUrl: preset.baseUrl }], auto: false };
  }
  if (typed !== '') {
    const url = normalizeBaseUrl(typed);
    if (!isProbeAllowed(url)) return { none: 'unsafe', host: hostOf(url) };
    return { targets: [{ id: pickedId ?? 'custom', baseUrl: url }], auto: false };
  }
  // 没选服务商,或选了「自定义」但接口地址还空着:按密钥形状找候选
  const candidates = candidatesForKey(key);
  if (candidates.length === 0) return { none: 'unrecognized' };
  return { targets: candidates.map((id) => ({ id, baseUrl: presetOf(id)?.baseUrl ?? '' })), auto: true };
}

function startProbe(s: ProviderSetupState): ProviderSetupState {
  const key = s.apiKey.trim();
  if (key === '') return { ...s, probe: null, status: IDLE };
  const plan = planProbe(s.pickedId, key, s.baseUrl);
  if ('none' in plan) return { ...s, probe: null, status: plan.none === 'unrecognized' ? UNRECOGNIZED : { kind: 'unsafe', host: plan.host } };
  return { ...s, probe: { key, pickedId: s.pickedId, auto: plan.auto, targets: plan.targets }, status: CHECKING };
}

/** 候选里取哪一个:用户指明的那一个;自动识别时按识别顺序取第一个成功的(都不成功 = 排在最前的那个的结果)。 */
export function chooseProbeResult(pickedId: ProviderId | null, results: readonly ProbeResultFor[]): ProbeResultFor | undefined {
  if (results.length === 0) return undefined;
  const named = pickedId === null ? undefined : results.find((r) => r.id === pickedId);
  if (named !== undefined) return named;
  const rank = (id: ProviderId): number => { const i = DETECT_ORDER.indexOf(id as PresetId); return i < 0 ? DETECT_ORDER.length : i; };
  const ordered = [...results].sort((a, b) => rank(a.id) - rank(b.id));
  return ordered.find((r) => r.result.ok) ?? ordered[0];
}

function subjectOf(id: ProviderId, baseUrl: string): ProbeSubject {
  const preset = presetOf(id);
  return preset !== undefined ? { kind: 'preset', id: preset.id } : { kind: 'custom', host: hostOf(baseUrl) };
}

function finishProbe(s: ProviderSetupState, probe: NonNullable<ProviderSetupState['probe']>, results: readonly ProbeResultFor[]): ProviderSetupState {
  const chosen = chooseProbeResult(probe.pickedId, results);
  const rest: ProviderSetupState = { ...s, probe: null };
  if (chosen === undefined) return { ...rest, status: IDLE };
  const target = probe.targets.find((t) => t.id === chosen.id);
  const subject = subjectOf(chosen.id, target?.baseUrl ?? '');
  const preset = presetOf(chosen.id);
  const family = preset?.family ?? [];
  const picker = preset ?? NO_PRESET;
  if (chosen.result.ok) {
    const models = chatModels(chosen.result.models, family);
    // 用户已经选过模型(下拉里选的 / 手填的)且它还在新列表里:不替换;否则默认选:先免费的,再列表第一个,拿不到列表用兜底
    const keep = rest.modelEdited && models.includes(rest.model);
    const auto = probe.auto && preset !== undefined;
    return {
      ...rest,
      pickedId: auto ? preset.id : rest.pickedId,
      pickedVia: auto ? null : rest.pickedVia,
      name: auto ? preset.name : rest.name,
      nameEdited: auto ? false : rest.nameEdited,
      baseUrl: auto ? preset.baseUrl : rest.baseUrl,
      models, model: keep ? rest.model : pickDefaultModel(models, picker), modelEdited: keep,
      status: { kind: 'ok', subject, count: models.length },
    };
  }
  // 自动识别(用户没指明服务商)失败:不替用户选,请他选
  if (probe.auto) return { ...rest, status: UNRECOGNIZED };
  return {
    ...rest,
    models: [],
    model: rest.modelEdited ? rest.model : pickDefaultModel([], picker),
    status: chosen.result.reason === 'auth' ? { kind: 'rejected', subject } : { kind: 'unreachable', subject },
  };
}

/** 自动名称跟着地址的主机名走;地址还解析不出主机名时留空(不落成 custom,免得看不懂的地址显得能保存)。 */
function autoNameOf(baseUrl: string): string {
  const host = hostOf(normalizeBaseUrl(baseUrl));
  return host === '' ? '' : providerNameOfHost(host);
}

/** 表单状态机:React 组件只派发事件。纯函数,不发请求。 */
export function providerSetupReducer(state: ProviderSetupState, event: ProviderSetupEvent): ProviderSetupState {
  switch (event.type) {
    case 'reset':
      return INITIAL_PROVIDER_SETUP;
    case 'pick': {
      // 同一家:表单别的都不动,只把来路记成「从卡片来的」(自动识别选中的那一家,再点它的卡片就是这种情况)
      if (event.id === state.pickedId) return event.via === 'free' && state.pickedVia !== 'free' ? { ...state, pickedVia: 'free' } : state;
      const preset = presetOf(event.id);
      return startProbe({
        ...INITIAL_PROVIDER_SETUP,
        pickedId: event.id,
        pickedVia: event.via === 'free' ? 'free' : null,
        apiKey: state.apiKey,
        model: state.modelEdited ? state.model : '',
        modelEdited: state.modelEdited,
        name: preset?.name ?? '',
        baseUrl: preset?.baseUrl ?? '',
      });
    }
    case 'key': {
      const apiKey = event.value.trim();
      if (apiKey === state.apiKey) return state;
      // 密钥变了:上一把密钥探出来的列表与结论都不再作数
      return { ...state, apiKey, models: [], probe: null, status: IDLE };
    }
    case 'baseUrl': {
      if (event.value === state.baseUrl) return state;
      return {
        ...state, baseUrl: event.value, models: [], probe: null, status: IDLE,
        name: state.nameEdited ? state.name : autoNameOf(event.value),
      };
    }
    case 'name':
      return event.value === state.name ? state : { ...state, name: event.value, nameEdited: event.value.trim() !== '' };
    case 'model':
      return event.value === state.model ? state : { ...state, model: event.value, modelEdited: true };
    case 'probe/start':
      if (state.probe !== null) return state;
      return startProbe(state);
    case 'probe/done': {
      const probe = state.probe;
      // 过期的结果(探测期间密钥或服务商变了)一律丢弃
      if (probe === null || event.key !== probe.key || event.pickedId !== probe.pickedId) return state;
      return finishProbe(state, probe, event.results);
    }
  }
}
