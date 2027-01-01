/**
 * 配置模型服务(KEY1)的预设表与判定 —— 深开鸿侧(LOC-F3m, 2026-12-13)。
 * 基准 = Windows packages/contracts/src/provider-presets.ts(ui/apple-design:KEY1 @ 1d08821,KEY2 @ 1f6a412,KEY3 与 KEY4 2026-12-18):预设表每一条、识别顺序、判定规则与它相同
 * (KEY3 起表单自己按内核的规矩拦:名称不合规矩、地址解析不出主机名的都不算能保存;预设里写进内核的名称也都是内核收得下的;
 * KEY4 起地址两端用同一条正则解析 —— 就是下面的 parseUrl, Windows 那边不再用运行时的 URL 解析器(KEY3 的 readableHost 随之删掉) ——
 * 少写协议时本机地址补 http://、别的补 https://,「主机:端口」按没写协议算)。
 * (有测试把两边的预设表逐项相减, 并拿同一串事件跑两边、逐步比状态)。纯数据 + 纯函数:不碰界面、不发请求。
 * 写法随 ArkTS 的规矩与 Windows 那份不同(没有对象展开、没有 unknown), 行为不变。
 * 与 tests/provider-presets.ts 一字不差(绑定测试盯着)。表里的地址与依据由监督者核实(2026-12-13), 不要凭印象改。
 */

export type PresetId = 'zhipu' | 'modelscope' | 'siliconflow' | 'zhipu-coding' | 'deepseek' | 'kimi' | 'qwen' | 'doubao' | 'openai' | 'openrouter'
/** 「自定义」不是预设:接口地址由用户填。 */
export type ProviderId = PresetId | 'custom'

/** 密钥形状:只用来给自动识别排候选, 不作校验。broad = 通用形状(任何定长密钥都满足), 只在没有定长形状匹配时才当候选。 */
export interface KeyShape {
  readonly pattern: RegExp
  readonly broad: boolean
}

/** 这一家的「免费」说法(OKEY5):卡片上的一句话 + 免费模型的 id。 */
export interface FreeInfo {
  readonly freeNoteZh: string     /** 卡片上的一句话 */
  readonly freeNoteEn: string
  /** 免费模型的 id;以「:」开头的条目 = 「id 以它结尾」的规则(OpenRouter 的 :free)。同时是挑默认模型的偏好顺序 */
  readonly freeModels: string[]
}

export interface ProviderPreset {
  readonly id: PresetId
  /** 写进内核的 provider 名:稳定、ASCII、与界面语言无关;内核只收字母、数字、下划线、连字符(见 PROVIDER_NAME_PATTERN),所以不用空格。 */
  readonly name: string
  readonly labelZh: string
  readonly labelEn: string
  /** OpenAI 兼容接口地址。 */
  readonly baseUrl: string
  /** 创建密钥的页面(界面只能按预设 id 取它, 不能传地址)。 */
  readonly keyPage: string
  readonly keyShape: KeyShape | null
  /** 自家模型字样(小写):命中的排在列表前面;空 = 不排。 */
  readonly family: string[]
  /** 拉不到模型列表时才用的兜底模型;空 = 让用户手填。 */
  readonly fallbackModels: string[]
  /** 这一家的「免费」说法;null = 这家没有免费的说法。 */
  readonly free: FreeInfo | null
}

function shape(pattern: RegExp, broad: boolean): KeyShape {
  return { pattern: pattern, broad: broad }
}

function preset(id: PresetId, name: string, labelZh: string, labelEn: string, baseUrl: string, keyPage: string, keyShape: KeyShape | null,
  family: string[], fallbackModels: string[], free: FreeInfo | null): ProviderPreset {
  return {
    id: id, name: name, labelZh: labelZh, labelEn: labelEn, baseUrl: baseUrl, keyPage: keyPage, keyShape: keyShape,
    family: family, fallbackModels: fallbackModels, free: free
  }
}

/** 界面上 chips 的顺序(「自定义」排在最后, 不是预设)。 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  // 标准密钥页与地址出自官方文档 docs.bigmodel.cn/cn/api/introduction;官方文档目录里没有「查询模型列表」接口,
  // 所以很可能拉不到列表 → 兜底 glm-5.4(官方示例里的模型)。核实 2026-12-13。
  // 写进内核的名称用 Zhipu-GLM / Zhipu-GLM-Coding(KEY3,与 Windows 同一处一起改):内核只收字母、数字、下划线、连字符,
  // 带空格的「Zhipu GLM」存不进去(invalid provider name);给人看的仍是 labelZh / labelEn。
  preset('zhipu', 'Zhipu-GLM', '智谱 GLM', 'Zhipu GLM', 'https://open.bigmodel.cn/api/paas/v4', 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    shape(/^[0-9a-f]{32}\.[A-Za-z0-9]{16}$/, false), ['glm'], ['glm-4.7-flash'],
    { freeNoteZh: 'GLM-4.7-Flash 等模型长期免费', freeNoteEn: 'GLM-4.7-Flash and other models are free', freeModels: ['glm-4.7-flash', 'glm-4.5-flash'] }),
  // 魔搭:GET /v1/models 不带密钥 200;密钥页 200;核实 2026-12-31。
  preset('modelscope', 'ModelScope', '魔搭', 'ModelScope', 'https://api-inference.modelscope.cn/v1', 'https://www.modelscope.cn/my/myaccesstoken', null,
    ['glm', 'qwen', 'deepseek', 'kimi', 'minimax'], ['ZhipuAI/GLM-4.7-Flash'],
    { freeNoteZh: '上百个模型免费调用,有每日额度', freeNoteEn: 'Over a hundred models, free within a daily quota', freeModels: ['ZhipuAI/GLM-5.2', 'Qwen/Qwen3.8-27B', 'ZhipuAI/GLM-4.7-Flash', 'deepseek-ai/DeepSeek-V4.1-Flash-1214'] }),
  // 硅基流动:官方价格页标为免费的是 THUDM/GLM-Z1-9B-0414、tencent/Hunyuan-MT-7B;核实 2026-12-31。
  preset('siliconflow', 'SiliconFlow', '硅基流动', 'SiliconFlow', 'https://api.siliconflow.cn/v1', 'https://cloud.siliconflow.cn/account/ak', null,
    [], ['THUDM/GLM-Z1-9B-0414'],
    { freeNoteZh: '部分小模型免费', freeNoteEn: 'Some small models are free', freeModels: ['THUDM/GLM-Z1-9B-0414', 'tencent/Hunyuan-MT-7B'] }),
  // 编程套餐密钥在 bigmodel.cn/coding-plan/personal/overview, 地址 /api/coding/paas/v4。官方文档
  // docs.bigmodel.cn/cn/coding-plan/notice/api-key-management:个人套餐 / 团队套餐 / 标准 API 的密钥互不通用。核实 2026-12-13。
  preset('zhipu-coding', 'Zhipu-GLM-Coding', '智谱 GLM 编程套餐', 'Zhipu GLM Coding Plan', 'https://open.bigmodel.cn/api/coding/paas/v4',
    'https://bigmodel.cn/coding-plan/personal/overview', shape(/^[0-9a-f]{32}\.[A-Za-z0-9]{16}$/, false), ['glm'], ['glm-5.4'], null),
  // 官方「List Models」GET /models, 示例响应里的模型是 deepseek-flash、deepseek-v4-pro。核实 2026-12-13。
  preset('deepseek', 'DeepSeek', 'DeepSeek', 'DeepSeek', 'https://api.deepseek.com/v1', 'https://platform.deepseek.com/api_keys',
    shape(/^sk-[0-9a-f]{32}$/, false), ['deepseek'], ['deepseek-v4-pro', 'deepseek-flash'], null),
  // platform.moonshot.cn/console/api-keys 会跳到 platform.kimi.com/console/api-keys;/v1/models 存在。核实 2026-12-13。
  preset('kimi', 'Kimi', 'Kimi', 'Kimi', 'https://api.moonshot.cn/v1', 'https://platform.moonshot.cn/console/api-keys',
    shape(/^sk-[A-Za-z0-9]{20,}$/, true), ['kimi', 'moonshot'], [], null),
  // 阿里云百炼:/compatible-mode/v1/models 存在;密钥页是大模型服务平台百炼控制台。核实 2026-12-13。
  preset('qwen', 'Qwen', '通义千问', 'Qwen', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'https://bailian.console.aliyun.com/?apiKey=1',
    shape(/^sk-[0-9a-f]{32}$/, false), ['qwen', 'qwq'], [],
    { freeNoteZh: '新用户每个模型有免费额度', freeNoteEn: 'New accounts get free quota per model', freeModels: [] }),
  // 火山方舟:密钥页 www.volcengine.com/console/ark/region:ark+cn-beijing/apiKey(网传的 experience/ark?apikey=1 是体验页);/api/v3/models 存在。
  // 方舟密钥是 UUID 形状, 与别家分不开 → 不设形状。核实 2026-12-13。
  preset('doubao', 'Doubao', '豆包', 'Doubao', 'https://ark.cn-beijing.volces.com/api/v3', 'https://www.volcengine.com/console/ark/region:ark+cn-beijing/apiKey',
    null, ['doubao', 'seed'], [], null),
  // /v1/models 与 platform.openai.com/api-keys 出自公开文档;监督者这台机器的网络直连不到, 没有从本机验证过。登记 2026-12-13。
  preset('openai', 'OpenAI', 'OpenAI', 'OpenAI', 'https://api.openai.com/v1', 'https://platform.openai.com/api-keys',
    shape(/^sk-(proj-)?[A-Za-z0-9_-]{20,}$/, true), ['gpt', 'o1', 'o3', 'o4', 'codex'], [], null),
  // /api/v1/models 不带密钥也返回 200 + data[].id;openrouter.ai/keys 存在。列表里各家模型都有 → 不排。核实 2026-12-13。
  preset('openrouter', 'OpenRouter', 'OpenRouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/keys',
    shape(/^sk-or-v1-/, false), [], [], { freeNoteZh: '带 :free 后缀的模型免费', freeNoteEn: 'Models with a :free suffix are free', freeModels: [':free'] }),
]

/**
 * 自动识别的顺序(没选服务商、按密钥形状找到几个候选时)。
 * 智谱两家排最前, 而且编程套餐在标准之前:智谱官方文档写明三类密钥互不通用(套餐密钥只认 /api/coding/paas/v4,
 * 标准密钥只认 /api/paas/v4);历史兼容密钥两个地址都认, 但走标准地址会按量扣费 —— 先取套餐地址才不会把套餐密钥的计费走错。
 */
export const DETECT_ORDER: PresetId[] = ['zhipu-coding', 'zhipu', 'modelscope', 'siliconflow', 'deepseek', 'openrouter', 'kimi', 'qwen', 'doubao', 'openai']

/** 「免费开始」那张卡片的顺序(固定;OKEY5)。 */
export const FREE_CARD_ORDER: PresetId[] = ['zhipu', 'modelscope', 'siliconflow', 'openrouter']

/** 「免费开始」的几张卡片:按 FREE_CARD_ORDER 取, 取不到的跳过。 */
export function freePresets(): ProviderPreset[] {
  const out: ProviderPreset[] = []
  for (const id of FREE_CARD_ORDER) {
    const p = presetOf(id)
    if (p !== undefined) {
      out.push(p)
    }
  }
  return out
}

/** 一条免费规则命不中得上这个模型 id:以「:」开头的规则 = id 以它结尾;否则 = 完全相同。 */
function matchesFreeRule(rule: string, modelId: string): boolean {
  return rule.startsWith(':') ? modelId.endsWith(rule) : modelId === rule
}

/** 这个模型在这一家算免费吗:这家没有免费的说法(preset 没有 / free 为 null)→ false;否则 freeModels 里有一条规则命中就是。 */
export function isFreeModel(preset: ProviderPreset | undefined, modelId: string): boolean {
  if (preset === undefined || preset.free === null) {
    return false
  }
  return preset.free.freeModels.some((rule: string): boolean => matchesFreeRule(rule, modelId))
}

/** 演示密钥的标记(取证机 / 假主机):标记决定替身怎么答, 标记之后的形状决定它是哪一家的。 */
export const DEMO_KEY_MARKERS: DemoKeyMarkers = { ok: 'demo-ok-', auth: 'demo-auth-', down: 'demo-down-' }
const DEMO_KEY_MARKER = /^demo-(?:ok|auth|down)-/

export interface DemoKeyMarkers {
  readonly ok: string
  readonly auth: string
  readonly down: string
}

export function presetOf(id: ProviderId | null | undefined): ProviderPreset | undefined {
  if (id === null || id === undefined || id === 'custom') {
    return undefined
  }
  return PROVIDER_PRESETS.find((p) => p.id === id)
}

/** 预设的界面名(与写进内核的 name 分开:label 随语言变, name 不变)。 */
export function presetLabel(preset: ProviderPreset, locale: string): string {
  return locale === 'en' ? preset.labelEn : preset.labelZh
}

/** 创建密钥的页面:只认预设表里的 id;别的(包括「自定义」、路径、地址)一律 null。 */
export function keyPageFor(id: Object | null | undefined): string | null {
  if (typeof id !== 'string') {
    return null
  }
  const found = PROVIDER_PRESETS.find((p) => p.id === id)
  return found !== undefined ? found.keyPage : null
}

/** 「主机:端口」开头(后面是路径 / 查询 / 片段, 或到头了):看着像带了协议, 其实只是没写协议。 */
const HOST_PORT = /^(?:\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9_.-]+):\d+(?:[\/?#]|$)/
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

/** 地址里主机那一段:「主机[:端口]」里端口之前的部分(方括号里的 IPv6 连方括号一起), 小写。 */
function hostPartOf(address: string): string {
  return address.split(/[\/?#]/)[0].replace(/:\d+$/, '').toLowerCase()
}

/**
 * 去首尾空白、去末尾的 `/`、补协议;空串仍是空串。补协议的规矩(复杂留给系统, 用户少写一点;与 Windows KEY4 是同一个函数):
 *  - 写了协议的(`https://…`、`http://…`)原样;
 *  - 没写协议的补协议 —— 本机地址(localhost、127.0.0.1、[::1])补 `http://`(本地模型服务都是 http), 别的补 `https://`;
 *  - `localhost:11434/v1`、`127.0.0.1:11434/v1` 这种「主机:端口」看着像带了协议, 按没写协议算。
 */
export function normalizeBaseUrl(s: string): string {
  const trimmed = s.trim().replace(/\/+$/, '')
  if (trimmed === '') {
    return ''
  }
  if (SCHEME.test(trimmed) && !HOST_PORT.test(trimmed)) {
    return trimmed
  }
  return `${isLoopbackHost(hostPartOf(trimmed)) ? 'http' : 'https'}://${trimmed}`
}

/** 地址拆开后的几段:protocol 带冒号(小写)、hostname(IPv6 带方括号)、host = 主机名 + 非默认端口。 */
export interface ParsedUrl {
  readonly protocol: string
  readonly hostname: string
  readonly host: string
}

/**
 * 按「协议://主机[:端口][/路径]」拆开;拆不开 = null。只认 http 与 https;主机只认字母、数字、下划线、连字符组成的名字(段与段之间一个点)
 * 或方括号里的 IPv6。与 Windows KEY4 是同一条正则 —— 两端不用各自的 URL 解析器(Chromium 与 Node 对「not a url」这种地址的结论不一样), 结论才一样。
 * 不认用户名密码、国际化域名(要写 punycode)、末尾带点的名字:这些一律算「接口地址看不懂」, 探测守卫里算「不许探测」(判严不会把密钥多发出去)。
 * 缩写的 IPv4(如 127.1)按普通名字算:收得下, 但不算本机地址。
 */
export function parseUrl(raw: string): ParsedUrl | null {
  const s = raw.trim()
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)(?::([0-9]+))?(?:[\/?#][^\s]*)?$/.exec(s)
  if (m === null) {
    return null
  }
  const scheme = m[1].toLowerCase()
  if (scheme !== 'http' && scheme !== 'https') {
    return null
  }
  const hostname = m[2].toLowerCase()
  const defaultPort = scheme === 'http' ? '80' : '443'
  const port = m[3] !== undefined && m[3] !== '' && m[3] !== defaultPort ? `:${m[3]}` : ''
  return { protocol: `${scheme}:`, hostname: hostname, host: `${hostname}${port}` }
}

export function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

/** 可以把密钥发到这个地址吗:只许 https, 或 http 且主机是本机(本地模型服务)。 */
export function isProbeAllowed(baseUrl: string): boolean {
  const url = parseUrl(baseUrl)
  if (url === null) {
    return false
  }
  if (url.protocol === 'https:') {
    return true
  }
  return url.protocol === 'http:' && isLoopbackHost(url.hostname)
}

/** 地址的主机名(带端口);不是合法地址时是空串。 */
export function hostOf(baseUrl: string): string {
  const url = parseUrl(baseUrl)
  return url !== null ? url.host : ''
}

/** 自动名称跟着地址的主机名走;地址还解析不出主机名时留空(不落成 custom,免得看不懂的地址显得能保存)。 */
function autoNameOf(baseUrl: string): string {
  const host = hostOf(normalizeBaseUrl(baseUrl))
  return host === '' ? '' : providerNameOfHost(host)
}

/** 把地址的主机名转写成内核收得下的服务商名(内核只认字母、数字、下划线、连字符 —— 与 Windows 同一函数, KEY2):
 *  主机名里别的字符每连续一段换成一个「-」,去掉首尾的「-」;转完是空的就用 custom。
 *  没有它的时候自定义地址的默认名称就是主机名(127.0.0.1:5099),保存必被内核拒掉(invalid provider name);给用户看的失败句里仍是主机名(hostOf)。 */
export function providerNameOfHost(host: string): string {
  const slug = host.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return slug === '' ? 'custom' : slug
}

/** 内核对服务商名的规矩(packages/kernel/src/config.ts:261):只认字母、数字、下划线、连字符。 */
export const PROVIDER_NAME_PATTERN: RegExp = /^[a-zA-Z0-9_-]+$/

/** 这个名称内核收得下吗(非空,且只含字母、数字、下划线、连字符)。 */
export function providerNameAccepted(name: string): boolean {
  return PROVIDER_NAME_PATTERN.test(name)
}

/** 模型列表的地址:以 /vN 结尾 → {base}/models;否则 → {base}/v1/models(与内核拼 chat/completions 用同一条规则)。 */
export function modelsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '')
  return /\/v\d+$/.test(base) ? `${base}/models` : `${base}/v1/models`
}

function isRecord(v: Object): boolean {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function modelList(json: Object): Object[] | null {
  if (Array.isArray(json)) {
    return json as Object[]
  }
  if (isRecord(json)) {
    const rec = json as Record<string, Object>
    if (Array.isArray(rec['data'])) {
      return rec['data'] as Object[]
    }
    if (Array.isArray(rec['models'])) {
      return rec['models'] as Object[]
    }
  }
  return null
}

/** 是不是认得的模型列表形状(可以是空列表):探测用它区分「空列表」与「认不出」。 */
export function hasModelListShape(json: Object): boolean {
  return modelList(json) !== null
}

/** 从 {data:[{id}]} / [{id}] / ["id"] / {models:[{id|name}]} 里取模型 ID:去重、去空;认不出 → []。 */
export function parseModelIds(json: Object): string[] {
  const list = modelList(json)
  if (list === null) {
    return []
  }
  const byName = !Array.isArray(json)
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of list) {
    let id = ''
    if (typeof item === 'string') {
      id = item
    } else if (isRecord(item)) {
      const rec = item as Record<string, Object>
      if (typeof rec['id'] === 'string') {
        id = rec['id'] as string
      } else if (byName && typeof rec['name'] === 'string') {
        id = rec['name'] as string
      }
    }
    const trimmed = id.trim()
    if (trimmed === '' || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

/** 明显不是对话模型的字样(id 里出现就滤掉;大小写不计)。 */
const NON_CHAT: string[] = ['embedding', 'rerank', 'whisper', 'tts', 'audio', 'asr', 'speech', 'image', 'cogview', 'cogvideo', 'video', 'realtime', 'moderation', 'moderat', 'transcribe', 'dall-e', 'img']

/** 去掉非对话模型;「自家字样」的排前面, 其余保持服务商给的顺序。 */
export function chatModels(ids: string[], family: string[] = []): string[] {
  const chat = ids.filter((id) => {
    const low = id.toLowerCase()
    return !NON_CHAT.some((word) => low.includes(word))
  })
  if (family.length === 0) {
    return chat
  }
  const own = family.map((f) => f.toLowerCase())
  const isOwn = (id: string): boolean => {
    const low = id.toLowerCase()
    return own.some((f) => low.includes(f))
  }
  return chat.filter(isOwn).concat(chat.filter((id) => !isOwn(id)))
}

/** 默认选哪个(与 Windows 同一顺序):先按这家免费模型的偏好顺序找第一个在对话列表里的 → 没命中取列表的第一个;
 *  列表为空用兜底的第一个;都没有 = 空(让用户手填)。 */
export function pickDefaultModel(models: string[], preset: ProviderPreset | undefined): string {
  const chat = chatModels(models, preset?.family ?? [])
  if (preset !== undefined && preset.free !== null) {
    const hit = preset.free.freeModels.find((rule: string): boolean => chat.some((id: string): boolean => matchesFreeRule(rule, id)))
    if (hit !== undefined) {
      return chat.find((id: string): boolean => matchesFreeRule(hit, id)) ?? chat[0]
    }
  }
  if (chat.length > 0) {
    return chat[0]
  }
  const fallback = preset !== undefined ? preset.fallbackModels : []
  return fallback.length > 0 ? fallback[0] : ''
}

/** 按密钥形状找候选, 按识别顺序排;认不出 → []。 */
export function candidatesForKey(key: string): PresetId[] {
  const shapeOfKey = key.trim().replace(DEMO_KEY_MARKER, '')
  const matching = (broad: boolean): PresetId[] => DETECT_ORDER.filter((id) => {
    const s = presetOf(id)?.keyShape
    return s !== null && s !== undefined && s.broad === broad && s.pattern.test(shapeOfKey)
  })
  const strict = matching(false)
  return strict.length > 0 ? strict : matching(true)
}

/* ---- 探测 ---- */

export type ProbeFailReason = 'auth' | 'http' | 'network' | 'timeout' | 'shape'
/** 探测结果:ok = 这家认了这把密钥(models = 它给的模型 ID, 原样、没过滤);不 ok 时 reason 说明是哪一种失败、status 是 HTTP 状态(没有 = 0)。 */
export interface ProbeResult {
  readonly ok: boolean
  readonly models: string[]
  readonly reason: ProbeFailReason | null
  readonly status: number
}
export interface ProbeTarget { readonly id: ProviderId; readonly baseUrl: string }
export interface ProbeResultFor { readonly id: ProviderId; readonly result: ProbeResult }

export function probeOk(models: string[]): ProbeResult {
  return { ok: true, models: models, reason: null, status: 0 }
}

export function probeFail(reason: ProbeFailReason, status: number = 0): ProbeResult {
  return { ok: false, models: [], reason: reason, status: status }
}

/** 探测输入的守卫(探测之前必过):地址规范化后不在许可范围里、或密钥为空 = 不探测。 */
export interface ProbeInputCheck { readonly ok: boolean; readonly code: string; readonly error: string; readonly baseUrl: string; readonly apiKey: string }
export function parseProbeInput(baseUrlIn: Object, apiKeyIn: Object): ProbeInputCheck {
  const baseUrl = normalizeBaseUrl(typeof baseUrlIn === 'string' ? baseUrlIn.slice(0, 300) : '')
  const apiKey = typeof apiKeyIn === 'string' ? apiKeyIn.trim().slice(0, 300) : ''
  if (!isProbeAllowed(baseUrl)) {
    return { ok: false, code: 'BAD_REQUEST', error: 'address not allowed', baseUrl: '', apiKey: '' }
  }
  if (apiKey === '') {
    return { ok: false, code: 'BAD_REQUEST', error: 'api key required', baseUrl: '', apiKey: '' }
  }
  return { ok: true, code: '', error: '', baseUrl: baseUrl, apiKey: apiKey }
}

/* ---- 表单状态机 ---- */

/** 状态行说的对象:某一家预设(id), 或自定义地址的主机(host)。 */
export interface ProbeStatus {
  /** idle 没有可说的 / checking 正在识别 / ok 认出来了(count = 模型数)/ rejected 密钥没被接受 / unreachable 没连上 / unrecognized 认不出 / unsafe 地址不许探测 */
  readonly kind: string
  readonly id: string
  readonly host: string
  readonly count: number
}

/** 进行中的探测;结果的归属凭 key / pickedId 判定, 对不上的一律丢弃。 */
export interface ProbeRun { readonly key: string; readonly pickedId: ProviderId | null; readonly auto: boolean; readonly targets: ProbeTarget[] }

export interface ProviderSetupState {
  /** null = 还没选服务商。 */
  pickedId: ProviderId | null
  /** 选服务商的来路:'free' = 点的是免费卡片;null = 其他(只用来展示)。 */
  pickedVia: 'free' | null
  apiKey: string
  name: string
  /** 名称是用户改过的:不再跟着接口地址自动取主机名。 */
  nameEdited: boolean
  /** 接口地址(用户输入的原样;预设 = 预设地址)。 */
  baseUrl: string
  model: string
  /** 模型是用户在文本框里手填的:探测失败时不被兜底覆盖。 */
  modelEdited: boolean
  /** 探测成功后的列表(已过滤排序);空 = 文本框。 */
  models: string[]
  probe: ProbeRun | null
  status: ProbeStatus
}

function statusOf(kind: string, id: string, host: string, count: number): ProbeStatus {
  return { kind: kind, id: id, host: host, count: count }
}
const idleStatus = (): ProbeStatus => statusOf('idle', '', '', 0)
const checkingStatus = (): ProbeStatus => statusOf('checking', '', '', 0)
const unrecognizedStatus = (): ProbeStatus => statusOf('unrecognized', '', '', 0)

export function initialState(): ProviderSetupState {
  return {
    pickedId: null, pickedVia: null, apiKey: '', name: '', nameEdited: false, baseUrl: '', model: '', modelEdited: false, models: [], probe: null, status: idleStatus()
  }
}

/** 改动清单:写了的项才改(undefined / 没写 = 保持原样)。ArkTS 没有对象展开, 用它代替。 */
export interface ProviderSetupPatch {
  pickedId?: ProviderId | null
  pickedVia?: 'free' | null
  apiKey?: string
  name?: string
  nameEdited?: boolean
  baseUrl?: string
  model?: string
  modelEdited?: boolean
  models?: string[]
  probe?: ProbeRun | null
  status?: ProbeStatus
}

export function patchState(s: ProviderSetupState, p: ProviderSetupPatch): ProviderSetupState {
  return {
    pickedId: p.pickedId !== undefined ? p.pickedId : s.pickedId,
    pickedVia: p.pickedVia !== undefined ? p.pickedVia : s.pickedVia,
    apiKey: p.apiKey !== undefined ? p.apiKey : s.apiKey,
    name: p.name !== undefined ? p.name : s.name,
    nameEdited: p.nameEdited !== undefined ? p.nameEdited : s.nameEdited,
    baseUrl: p.baseUrl !== undefined ? p.baseUrl : s.baseUrl,
    model: p.model !== undefined ? p.model : s.model,
    modelEdited: p.modelEdited !== undefined ? p.modelEdited : s.modelEdited,
    models: p.models !== undefined ? p.models : s.models,
    probe: p.probe !== undefined ? p.probe : s.probe,
    status: p.status !== undefined ? p.status : s.status,
  }
}

/** 保存时要写进内核的四项;名称 / 接口地址 / 模型有空的 = 还不能保存(密钥留空 = 保留已存密钥)。 */
export interface ProviderSetupInput { readonly name: string; readonly baseUrl: string; readonly model: string; readonly apiKey: string }
export function providerInputOf(s: ProviderSetupState): ProviderSetupInput | null {
  const name = s.name.trim()
  const baseUrl = normalizeBaseUrl(s.baseUrl)
  const model = s.model.trim()
  // 名称不合内核的规矩、地址解析不出主机名:都不是能保存的,表单这一侧就拦下(以前要送到内核才被拒)
  if (!providerNameAccepted(name) || hostOf(baseUrl) === '' || model === '') {
    return null
  }
  return { name: name, baseUrl: baseUrl, model: model, apiKey: s.apiKey.trim() }
}

/** 这一次探测的计划:none 为空 = targets 是要打的地址(auto = 目标来自密钥形状, 用户没指明服务商);否则是探不了的原因。 */
interface ProbePlan { readonly targets: ProbeTarget[]; readonly auto: boolean; readonly none: string; readonly host: string }

function planProbe(pickedId: ProviderId | null, key: string, baseUrl: string): ProbePlan {
  const typed = baseUrl.trim()
  // 用户亲手选了预设、没改地址:只探测它自己的接口地址
  const preset = presetOf(pickedId)
  if (preset !== undefined && (typed === '' || normalizeBaseUrl(typed) === preset.baseUrl)) {
    return { targets: [{ id: preset.id, baseUrl: preset.baseUrl }], auto: false, none: '', host: '' }
  }
  if (typed !== '') {
    const url = normalizeBaseUrl(typed)
    if (!isProbeAllowed(url)) {
      return { targets: [], auto: false, none: 'unsafe', host: hostOf(url) }
    }
    return { targets: [{ id: pickedId ?? 'custom', baseUrl: url }], auto: false, none: '', host: '' }
  }
  // 没选服务商, 或选了「自定义」但接口地址还空着:按密钥形状找候选
  const candidates = candidatesForKey(key)
  if (candidates.length === 0) {
    return { targets: [], auto: false, none: 'unrecognized', host: '' }
  }
  // 回调要写明返回类型(ArkTS: 对象字面量必须有明确的类型可对应;宿主机的测试不查这一条, 设备编译才报)
  return { targets: candidates.map((id: ProviderId): ProbeTarget => ({ id: id, baseUrl: presetOf(id)?.baseUrl ?? '' })), auto: true, none: '', host: '' }
}

function startProbe(s: ProviderSetupState): ProviderSetupState {
  const key = s.apiKey.trim()
  if (key === '') {
    return patchState(s, { probe: null, status: idleStatus() })
  }
  const plan = planProbe(s.pickedId, key, s.baseUrl)
  if (plan.none !== '') {
    return patchState(s, { probe: null, status: plan.none === 'unrecognized' ? unrecognizedStatus() : statusOf('unsafe', '', plan.host, 0) })
  }
  const run: ProbeRun = { key: key, pickedId: s.pickedId, auto: plan.auto, targets: plan.targets }
  return patchState(s, { probe: run, status: checkingStatus() })
}

/** 候选里取哪一个:用户指明的那一个;自动识别时按识别顺序取第一个成功的(都不成功 = 排在最前的那个的结果)。 */
export function chooseProbeResult(pickedId: ProviderId | null, results: ProbeResultFor[]): ProbeResultFor | undefined {
  if (results.length === 0) {
    return undefined
  }
  const named = pickedId === null ? undefined : results.find((r) => r.id === pickedId)
  if (named !== undefined) {
    return named
  }
  const rank = (id: ProviderId): number => {
    const i = DETECT_ORDER.indexOf(id as PresetId)
    return i < 0 ? DETECT_ORDER.length : i
  }
  const ordered = results.slice().sort((a, b) => rank(a.id) - rank(b.id))
  return ordered.find((r) => r.result.ok) ?? ordered[0]
}

/** 状态行说的对象写成一段状态:预设 → id;自定义 → host。 */
function subjectStatus(kind: string, id: ProviderId, baseUrl: string, count: number): ProbeStatus {
  const preset = presetOf(id)
  return preset !== undefined ? statusOf(kind, preset.id, '', count) : statusOf(kind, '', hostOf(baseUrl), count)
}

function finishProbe(s: ProviderSetupState, probe: ProbeRun, results: ProbeResultFor[]): ProviderSetupState {
  const chosen = chooseProbeResult(probe.pickedId, results)
  const rest = patchState(s, { probe: null })
  if (chosen === undefined) {
    return patchState(rest, { status: idleStatus() })
  }
  const target = probe.targets.find((t) => t.id === chosen.id)
  const targetUrl = target !== undefined ? target.baseUrl : ''
  const preset = presetOf(chosen.id)
  const family = preset !== undefined ? preset.family : []
  if (chosen.result.ok) {
    const models = chatModels(chosen.result.models, family)
    // 用户已经选过模型(下拉里选的 / 手填的)且它还在新列表里:不替换;否则默认选第一个免费的、没有免费的选第一个, 拿不到列表用兜底
    const keep = rest.modelEdited && models.includes(rest.model)
    const auto = probe.auto && preset !== undefined
    return patchState(rest, {
      pickedId: auto && preset !== undefined ? preset.id : rest.pickedId,
      name: auto && preset !== undefined ? preset.name : rest.name,
      nameEdited: auto ? false : rest.nameEdited,
      baseUrl: auto && preset !== undefined ? preset.baseUrl : rest.baseUrl,
      models: models,
      model: keep ? rest.model : pickDefaultModel(models, preset),
      modelEdited: keep,
      status: subjectStatus('ok', chosen.id, targetUrl, models.length),
    })
  }
  // 自动识别(用户没指明服务商)失败:不替用户选, 请他选
  if (probe.auto) {
    return patchState(rest, { status: unrecognizedStatus() })
  }
  return patchState(rest, {
    models: [],
    model: rest.modelEdited ? rest.model : pickDefaultModel([], preset),
    status: chosen.result.reason === 'auth' ? subjectStatus('rejected', chosen.id, targetUrl, 0) : subjectStatus('unreachable', chosen.id, targetUrl, 0),
  })
}

/** 表单事件:type 说明是哪一种, 其余各项按 type 用得上才写(用下面几个 ev… 造)。 */
export interface ProviderSetupEvent {
  readonly type: string
  readonly id?: ProviderId
  /** pick 用:选服务商的来路('free' = 点的是免费卡片) */
  readonly via?: 'free' | null
  readonly value?: string
  readonly key?: string
  readonly pickedId?: ProviderId | null
  readonly results?: ProbeResultFor[]
}
export function evPick(id: ProviderId, via: 'free' | null = null): ProviderSetupEvent {
  return { type: 'pick', id: id, via: via }
}
export function evKey(value: string): ProviderSetupEvent {
  return { type: 'key', value: value }
}
export function evBaseUrl(value: string): ProviderSetupEvent {
  return { type: 'baseUrl', value: value }
}
export function evName(value: string): ProviderSetupEvent {
  return { type: 'name', value: value }
}
export function evModel(value: string): ProviderSetupEvent {
  return { type: 'model', value: value }
}
export function evProbeStart(): ProviderSetupEvent {
  return { type: 'probe/start' }
}
export function evProbeDone(key: string, pickedId: ProviderId | null, results: ProbeResultFor[]): ProviderSetupEvent {
  return { type: 'probe/done', key: key, pickedId: pickedId, results: results }
}
export function evReset(): ProviderSetupEvent {
  return { type: 'reset' }
}

/** 表单状态机:组件只派发事件。纯函数, 不发请求。 */
export function providerSetupReducer(state: ProviderSetupState, event: ProviderSetupEvent): ProviderSetupState {
  switch (event.type) {
    case 'reset':
      return initialState()
    case 'pick': {
      const id = event.id
      if (id === undefined || id === state.pickedId) {
        return state
      }
      const preset = presetOf(id)
      return startProbe(patchState(initialState(), {
        pickedId: id,
        pickedVia: event.via === 'free' ? 'free' : null,
        apiKey: state.apiKey,
        model: state.modelEdited ? state.model : '',
        modelEdited: state.modelEdited,
        name: preset !== undefined ? preset.name : '',
        baseUrl: preset !== undefined ? preset.baseUrl : '',
      }))
    }
    case 'key': {
      const apiKey = (event.value ?? '').trim()
      if (apiKey === state.apiKey) {
        return state
      }
      // 密钥变了:上一把密钥探出来的列表与结论都不再作数
      return patchState(state, { apiKey: apiKey, models: [], probe: null, status: idleStatus() })
    }
    case 'baseUrl': {
      const value = event.value ?? ''
      if (value === state.baseUrl) {
        return state
      }
      return patchState(state, {
        baseUrl: value, models: [], probe: null, status: idleStatus(),
        name: state.nameEdited ? state.name : autoNameOf(value),
      })
    }
    case 'name': {
      const value = event.value ?? ''
      return value === state.name ? state : patchState(state, { name: value, nameEdited: value.trim() !== '' })
    }
    case 'model': {
      const value = event.value ?? ''
      return value === state.model ? state : patchState(state, { model: value, modelEdited: true })
    }
    case 'probe/start':
      if (state.probe !== null) {
        return state
      }
      return startProbe(state)
    case 'probe/done': {
      const probe = state.probe
      const key = event.key
      const results = event.results
      // 过期的结果(探测期间密钥或服务商变了)一律丢弃
      if (probe === null || key === undefined || results === undefined || key !== probe.key || event.pickedId !== probe.pickedId) {
        return state
      }
      return finishProbe(state, probe, results)
    }
    default:
      return state
  }
}
