import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  PROVIDER_PRESETS, DETECT_ORDER, DEMO_KEY_MARKERS,
  candidatesForKey, chatModels, hasModelListShape, hostOf, isLoopbackHost, isProbeAllowed, keyPageFor,
  modelsUrl, normalizeBaseUrl, parseModelIds, parseProbeInput, parseUrl, pickDefaultModel, presetOf, presetLabel,
  providerInputOf, providerNameAccepted, providerNameOfHost, PROVIDER_NAME_PATTERN, providerSetupReducer, initialState, patchState,
  evPick, evKey, evBaseUrl, evName, evModel, evProbeStart, evProbeDone, evReset,
  probeOk, probeFail, chooseProbeResult, type ProviderId, type ProbeResult, type ProbeResultFor, type ProviderSetupState, type PresetId,
} from './provider-presets.ts'

// LOC-F3m(2026-12-13):配置模型服务的预设表、纯函数与表单状态机 —— Windows packages/contracts/src/provider-presets.ts(ui/apple-design @ 1d08821;KEY2 的转写函数来自 1f6a412;
// KEY3 2026-12-18:表单自己按内核的规矩拦,预设里写进内核的名称都是内核收得下的)的深开鸿侧。
// 这里跑的是 tests/provider-presets.ts(与 model/ProviderPresets.ets 一字不差, 见最后一条);与 Windows 那份逐项相减在 locf3m-presets-diff.test.ts。
// 样例密钥一律在运行时用不是凭据的零件拼;不连任何服务商。
/* ---- 现场拼的样例密钥(零件是重复字符,不是任何一家的真实密钥) ---- */
const ZHIPU_KEY = '0'.repeat(32) + '.' + 'A'.repeat(16)
const HEX_KEY = 'sk-' + '0'.repeat(32)
const OR_KEY = 'sk-or-v1-' + '0'.repeat(8)
const GENERIC_KEY = 'sk-' + 'a'.repeat(24)
const PROJ_KEY = 'sk-proj-' + 'a'.repeat(24)
const here = dirname(fileURLToPath(import.meta.url))
const lf = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')

/* ================= 1. 表的内容逐项钉死 ================= */
// OKEY5(2026-12-31):表里多了魔搭 / 硅基流动两家,智谱的兜底改成免费的 glm-4.7-flash;「免费」的字段(free / freeModels)在 provider-free.test.ts 里钉。
const EXPECTED_ROWS = [
  ['zhipu', 'Zhipu-GLM', 'https://open.bigmodel.cn/api/paas/v4', 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys'],
  ['modelscope', 'ModelScope', 'https://api-inference.modelscope.cn/v1', 'https://www.modelscope.cn/my/myaccesstoken'],
  ['siliconflow', 'SiliconFlow', 'https://api.siliconflow.cn/v1', 'https://cloud.siliconflow.cn/account/ak'],
  ['zhipu-coding', 'Zhipu-GLM-Coding', 'https://open.bigmodel.cn/api/coding/paas/v4', 'https://bigmodel.cn/coding-plan/personal/overview'],
  ['deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', 'https://platform.deepseek.com/api_keys'],
  ['kimi', 'Kimi', 'https://api.moonshot.cn/v1', 'https://platform.moonshot.cn/console/api-keys'],
  ['qwen', 'Qwen', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'https://bailian.console.aliyun.com/?apiKey=1'],
  ['doubao', 'Doubao', 'https://ark.cn-beijing.volces.com/api/v3', 'https://www.volcengine.com/console/ark/region:ark+cn-beijing/apiKey'],
  ['openai', 'OpenAI', 'https://api.openai.com/v1', 'https://platform.openai.com/api-keys'],
  ['openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/keys'],
]
const EXPECTED_LABELS: Array<[string, string, string, string[], string[]]> = [
  ['zhipu', '智谱 GLM', 'Zhipu GLM', ['glm'], ['glm-4.7-flash']],
  ['modelscope', '魔搭', 'ModelScope', ['glm', 'qwen', 'deepseek', 'kimi', 'minimax'], ['ZhipuAI/GLM-4.7-Flash']],
  ['siliconflow', '硅基流动', 'SiliconFlow', [], ['THUDM/GLM-Z1-9B-0414']],
  ['zhipu-coding', '智谱 GLM 编程套餐', 'Zhipu GLM Coding Plan', ['glm'], ['glm-5.4']],
  ['deepseek', 'DeepSeek', 'DeepSeek', ['deepseek'], ['deepseek-v4-pro', 'deepseek-flash']],
  ['kimi', 'Kimi', 'Kimi', ['kimi', 'moonshot'], []],
  ['qwen', '通义千问', 'Qwen', ['qwen', 'qwq'], []],
  ['doubao', '豆包', 'Doubao', ['doubao', 'seed'], []],
  ['openai', 'OpenAI', 'OpenAI', ['gpt', 'o1', 'o3', 'o4', 'codex'], []],
  ['openrouter', 'OpenRouter', 'OpenRouter', [], []],
]
const EXPECTED_SHAPES: Array<[string, string | null]> = [
  ['zhipu', '^[0-9a-f]{32}\\.[A-Za-z0-9]{16}$'],
  ['modelscope', null],
  ['siliconflow', null],
  ['zhipu-coding', '^[0-9a-f]{32}\\.[A-Za-z0-9]{16}$'],
  ['deepseek', '^sk-[0-9a-f]{32}$'],
  ['kimi', '^sk-[A-Za-z0-9]{20,}$'],
  ['qwen', '^sk-[0-9a-f]{32}$'],
  ['doubao', null],
  ['openai', '^sk-(proj-)?[A-Za-z0-9_-]{20,}$'],
  ['openrouter', '^sk-or-v1-'],
]

test('LOC-F3m 预设表: id / name / baseUrl / keyPage 逐项(与 Windows 相同;OKEY5 起免费的四家在卡片里、不在 chips 里)', () => {
  assert.deepEqual(PROVIDER_PRESETS.map((p) => [p.id, p.name, p.baseUrl, p.keyPage]), EXPECTED_ROWS)
})
test('LOC-F3m 预设表: 界面名 / 自家模型字样 / 兜底模型', () => {
  assert.deepEqual(PROVIDER_PRESETS.map((p) => [p.id, p.labelZh, p.labelEn, p.family, p.fallbackModels]), EXPECTED_LABELS)
})
test('LOC-F3m 预设表: 密钥形状', () => {
  assert.deepEqual(PROVIDER_PRESETS.map((p) => [p.id, p.keyShape === null ? null : p.keyShape.pattern.source]), EXPECTED_SHAPES)
})
test('LOC-F3m 识别顺序: 智谱两家排最前, 编程套餐在标准之前(套餐密钥走标准地址会按量扣费;魔搭 / 硅基流动没有密钥形状, 排在智谱两家之后只为与表序一致)', () => {
  assert.deepEqual(DETECT_ORDER, ['zhipu-coding', 'zhipu', 'modelscope', 'siliconflow', 'deepseek', 'openrouter', 'kimi', 'qwen', 'doubao', 'openai'])
  assert.equal(DETECT_ORDER.indexOf('zhipu-coding'), 0)
  assert.equal(DETECT_ORDER.indexOf('zhipu'), 1)
})
test('LOC-F3m 预设的界面名随语言变, 写进内核的 name 不变;「自定义」与不认识的 id 没有预设、没有密钥页', () => {
  const z = presetOf('zhipu')
  assert.ok(z !== undefined)
  assert.deepEqual([presetLabel(z, 'zh'), presetLabel(z, 'en'), z.name], ['智谱 GLM', 'Zhipu GLM', 'Zhipu-GLM'], '给人看的是 label,写进内核的是去掉空格的那一个(KEY3)')
  assert.equal(presetOf('custom'), undefined)
  assert.equal(presetOf(null), undefined)
  assert.equal(presetOf('nope' as PresetId), undefined)
  assert.equal(keyPageFor('custom'), null)
  assert.equal(keyPageFor('nope'), null)
  assert.equal(keyPageFor(42), null)
  assert.equal(keyPageFor(null), null)
  assert.equal(keyPageFor('../../x'), null)
  assert.equal(keyPageFor('zhipu'), 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys')
})

/* ================= 2. 表的自洽 ================= */
const SAMPLES: Record<string, () => string> = {
  zhipu: () => ZHIPU_KEY, 'zhipu-coding': () => ZHIPU_KEY, deepseek: () => HEX_KEY, kimi: () => GENERIC_KEY,
  qwen: () => HEX_KEY, openai: () => PROJ_KEY, openrouter: () => OR_KEY,
}
test('LOC-F3m 表的自洽: id 不重复、恰好铺满识别顺序;name 是 ASCII;baseUrl 与 keyPage 都是 https、baseUrl 以 /vN 结尾', () => {
  const ids = PROVIDER_PRESETS.map((p) => p.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual([...DETECT_ORDER].sort(), [...ids].sort())
  for (const p of PROVIDER_PRESETS) {
    assert.match(p.name, /^[\x20-\x7e]+$/, `${p.id} name is not ASCII`)
    assert.match(p.baseUrl, /^https:\/\/\S+$/, `${p.id} baseUrl`)
    assert.match(p.baseUrl, /\/v\d+$/, `${p.id} baseUrl does not end with /vN`)
    assert.match(p.keyPage, /^https:\/\/\S+$/, `${p.id} keyPage`)
    assert.equal(new Set(p.fallbackModels).size, p.fallbackModels.length, `${p.id} fallback`)
  }
})
test('LOC-F3m 表的自洽: 设了形状的预设, 形状认自己的样例、不认空串;豆包不设形状', () => {
  assert.equal(presetOf('doubao')?.keyShape ?? null, null)
  for (const id of Object.keys(SAMPLES)) {
    const shape = presetOf(id as PresetId)?.keyShape
    assert.ok(shape !== null && shape !== undefined, `${id} has no shape`)
    assert.ok(shape.pattern instanceof RegExp, `${id} shape is not a RegExp`)
    assert.equal(shape.pattern.test(SAMPLES[id]!()), true, `${id} shape does not match its own sample`)
    assert.equal(shape.pattern.test(''), false, `${id} shape matches the empty string`)
  }
  assert.deepEqual(DEMO_KEY_MARKERS, { ok: 'demo-ok-', auth: 'demo-auth-', down: 'demo-down-' })
})

/* ================= 3. 地址 ================= */
test('LOC-F3m 模型列表的地址: 以 /vN 结尾 → {base}/models, 否则 → {base}/v1/models', () => {
  assert.deepEqual([modelsUrl('https://api.deepseek.com'), modelsUrl('https://api.deepseek.com/v1'), modelsUrl('https://ark.cn-beijing.volces.com/api/v3/'), modelsUrl('https://x.com/v2/')],
    ['https://api.deepseek.com/v1/models', 'https://api.deepseek.com/v1/models', 'https://ark.cn-beijing.volces.com/api/v3/models', 'https://x.com/v2/models'])
})
const NORMALIZE_ROWS: Array<[string, string]> = [
  ['  https://api.deepseek.com/v1/  ', 'https://api.deepseek.com/v1'], ['api.deepseek.com', 'https://api.deepseek.com'], ['api.deepseek.com/v1///', 'https://api.deepseek.com/v1'],
  ['   ', ''], ['http://127.0.0.1:5099', 'http://127.0.0.1:5099'],
  // KEY4:没写协议时本机地址补 http://(本地模型服务都是 http);「主机:端口」按没写协议算;别的补 https://
  ['127.0.0.1:11434/v1', 'http://127.0.0.1:11434/v1'], ['localhost:11434/v1', 'http://localhost:11434/v1'], ['LOCALHOST:11434/v1', 'http://LOCALHOST:11434/v1'],
  ['[::1]:8080/v1', 'http://[::1]:8080/v1'], ['localhost', 'http://localhost'], ['https://127.0.0.1:5099/v1', 'https://127.0.0.1:5099/v1'],
  ['example.com:8443/v1', 'https://example.com:8443/v1'], ['192.168.1.5:8000/v1', 'https://192.168.1.5:8000/v1'],
]
test('LOC-F3m 地址规范化: 去首尾空白与末尾的斜杠;没写协议时本机地址补 http://、别的补 https://(KEY4);空串仍是空串', () => {
  for (const [input, want] of NORMALIZE_ROWS) assert.equal(normalizeBaseUrl(input), want, JSON.stringify(input))
})
test('LOC-F3m 守卫: 只许 https, 或 http 且主机是本机;其余一律不许把密钥发过去', () => {
  for (const h of ['localhost', '127.0.0.1', '[::1]']) assert.equal(isLoopbackHost(h), true, h)
  for (const h of ['localhost.example.com', '127.0.0.2', '0.0.0.0', '[::]', 'localhost.', '127.1']) assert.equal(isLoopbackHost(h), false, h)
  const allowed = ['https://api.deepseek.com/v1', 'https://example.invalid/v1', 'http://127.0.0.1:5099/v1', 'http://localhost:11434', 'http://[::1]:8080/v1', 'HTTPS://EXAMPLE.COM/V1', '  http://127.0.0.1:5099/v1  ']
  const denied = ['', 'http://example.invalid/v1', 'http://192.168.1.5:8000/v1', 'http://10.0.0.1/v1', 'http://localhost.example.com/v1', 'http://127.0.0.1.example.com/v1', 'ftp://x/y', 'file:///etc/passwd',
    'javascript:alert(1)', 'not a url', 'http://', 'https://', '://x', 'data:text/plain,x', 'ws://127.0.0.1/x']
  for (const u of allowed) assert.equal(isProbeAllowed(u), true, `应许: ${u}`)
  for (const u of denied) assert.equal(isProbeAllowed(u), false, `应拒: ${u}`)
})
test('LOC-F3m 守卫: 用户名密码、末尾带点的名字一律不许;缩写的 IPv4 按原样当主机名、不算本机(KEY4 起与 Windows 同一条规矩;判严不会把密钥多发出去)', () => {
  for (const u of ['https://user:pass@example.com/v1', 'http://127.1:5099/v1', 'http://0x7f.0.0.1/v1', 'http://localhost.:5099/v1', 'https://exa mple.com/v1']) assert.equal(isProbeAllowed(u), false, u)
  // 拆不开的地址取不到主机名;缩写的 IPv4 按原样当主机名(不去规范化成 127.0.0.1, 所以也不算本机)
  assert.deepEqual([hostOf('https://user:pass@example.com/v1'), hostOf('http://localhost.:5099/v1'), hostOf('http://127.1:5099/v1')], ['', '', '127.1:5099'])
})
test('LOC-F3m 地址的主机名(带非默认端口);不是合法地址时是空串', () => {
  assert.deepEqual([hostOf('https://api.deepseek.com/v1'), hostOf('http://127.0.0.1:5099/v1'), hostOf('https://x.com:443/v1'), hostOf('http://a:80'), hostOf('not a url'), hostOf('https://user:pass@x.com/')],
    ['api.deepseek.com', '127.0.0.1:5099', 'x.com', 'a', '', ''])
  // KEY4:只认 http 与 https —— 以前 ftp://x/v1 解析得出主机名, 表单放行、内核才拒
  assert.deepEqual([hostOf('ftp://x/v1'), hostOf('ws://x/v1'), hostOf('HTTP://API.EXAMPLE.COM/v1'), hostOf('https://a_b.example/v1?x=1#f')],
    ['', '', 'api.example.com', 'a_b.example'])
})
test('LOC-F3m 探测输入的守卫: 地址与密钥先裁到 300 字符;不许的地址、空密钥都不探测;过了守卫给回规范化之后的地址', () => {
  const ok = parseProbeInput(' api.deepseek.com/v1/ ', '  ' + HEX_KEY + '  ')
  assert.deepEqual([ok.ok, ok.code, ok.error, ok.baseUrl, ok.apiKey], [true, '', '', 'https://api.deepseek.com/v1', HEX_KEY])
  const unsafe = parseProbeInput('http://192.168.1.5:8000/v1', HEX_KEY)
  assert.deepEqual([unsafe.ok, unsafe.code, unsafe.error, unsafe.baseUrl, unsafe.apiKey], [false, 'BAD_REQUEST', 'address not allowed', '', ''])
  const noKey = parseProbeInput('https://api.deepseek.com/v1', '   ')
  assert.deepEqual([noKey.ok, noKey.code, noKey.error], [false, 'BAD_REQUEST', 'api key required'])
  // 地址恰好留 300 个字符('https://api.deepseek.com/' 25 + 275 个 a;末尾不是斜杠, 规范化不再变短)
  assert.equal(parseProbeInput('https://api.deepseek.com/' + 'a'.repeat(400), HEX_KEY).baseUrl, 'https://api.deepseek.com/' + 'a'.repeat(275))
  assert.equal(parseProbeInput('https://api.deepseek.com/v1', 'k'.repeat(500)).apiKey.length, 300)
  assert.deepEqual([parseProbeInput(42, 'k').ok, parseProbeInput('https://a.com', 42).ok], [false, false])
})

/* ================= 4. 模型列表 ================= */
test('LOC-F3m 认得的模型列表形状(可以是空列表), 与认不出的分开', () => {
  for (const j of [[], { data: [] }, { models: [] }, { data: [{ id: 'a' }] }, ['a'], { models: [{ name: 'a' }] }]) assert.equal(hasModelListShape(j as Object), true, JSON.stringify(j))
  for (const j of [null, 42, 'str', {}, { data: 'no' }, { items: [] }]) assert.equal(hasModelListShape(j as Object), false, JSON.stringify(j))
})
test('LOC-F3m 从几种列表形状里取模型 ID: 去重、去空、去掉首尾空白;认不出 → []', () => {
  assert.deepEqual(parseModelIds({ data: [{ id: 'b' }, { id: ' a ' }, { id: 'a' }, { id: ' ' }, { foo: 1 }] } as Object), ['b', 'a'])
  assert.deepEqual(parseModelIds(['x', 'y', 'x', ''] as Object), ['x', 'y'])
  assert.deepEqual(parseModelIds({ models: [{ name: 'm1' }, { id: 'm2' }, { other: 1 }] } as Object), ['m1', 'm2'])
  // 顶层数组里的对象只认 id, 不认 name
  assert.deepEqual(parseModelIds([{ name: 'm1' }] as Object), [])
  assert.deepEqual(parseModelIds({ data: [{ id: 7 }] } as Object), [])
  assert.deepEqual(parseModelIds(null as Object), [])
  assert.deepEqual(parseModelIds(42 as Object), [])
})
test('LOC-F3m 滤掉非对话模型;「自家字样」的排前面(大小写不计), 其余保持服务商给的顺序', () => {
  assert.deepEqual(chatModels(['kimi-k2', 'x', 'moonshot-v1'], ['kimi', 'moonshot']), ['kimi-k2', 'moonshot-v1', 'x'])
  assert.deepEqual(chatModels(['b', 'a']), ['b', 'a'])
  assert.deepEqual(chatModels(['GLM-Z', 'q'], ['glm']), ['GLM-Z', 'q'])
  assert.deepEqual(chatModels(['text-embedding-3-small', 'whisper-1', 'dall-e-3', 'tts-1', 'GPT-4o', 'o3-mini', 'CogView-3', 'qwen-tts', 'deepseek-chat']),
    ['GPT-4o', 'o3-mini', 'deepseek-chat'])
  assert.deepEqual(chatModels(['z', 'glm-1'], ['glm']), ['glm-1', 'z'])
})
test('LOC-F3m 默认选哪个(OKEY5 起): 免费的那个优先(这家 freeModels 的规则认得出就选它), 否则列表的第一个;拿不到列表时用兜底的第一个;没有预设 / 都没有 = 空', () => {
  assert.deepEqual([
    pickDefaultModel(['a', 'b'], presetOf('kimi')),                                            // 列表里没有免费的 → 第一个
    pickDefaultModel(['paid-x', 'ZhipuAI/GLM-4.7-Flash', 'paid-y'], presetOf('modelscope')),  // 规则命中 → 免费的那个
    pickDefaultModel(['a', 'b'], undefined),                                                    // 自定义 / 没选 → 第一个
    pickDefaultModel([], presetOf('zhipu')),                                                    // 兜底(OKEY5 起是免费的 flash)
    pickDefaultModel([], presetOf('kimi')),                                                     // 没有兜底
    pickDefaultModel([], undefined),
  ], ['a', 'ZhipuAI/GLM-4.7-Flash', 'a', 'glm-4.7-flash', '', ''])
})
test('LOC-F3m 按密钥形状找候选, 按识别顺序排;同形状的几家都在;演示标记之后的形状才算;认不出 → []', () => {
  assert.deepEqual(candidatesForKey(ZHIPU_KEY), ['zhipu-coding', 'zhipu'])
  assert.deepEqual(candidatesForKey(HEX_KEY), ['deepseek', 'qwen'])
  assert.deepEqual(candidatesForKey(OR_KEY), ['openrouter'])
  assert.deepEqual(candidatesForKey(PROJ_KEY), ['openai'])
  assert.deepEqual(candidatesForKey('demo-ok-' + HEX_KEY), ['deepseek', 'qwen'])
  assert.deepEqual(candidatesForKey('demo-auth-' + ZHIPU_KEY), ['zhipu-coding', 'zhipu'])
  // 宽形状只在没有任何定长形状匹配时才当候选
  assert.deepEqual(candidatesForKey(GENERIC_KEY), ['kimi', 'openai'])
  assert.deepEqual(candidatesForKey('uuid-8-4-4-4-12'), [])
  assert.deepEqual(candidatesForKey(''), [])
})

/* ================= 5. 探测结果 ================= */
test('LOC-F3m 探测结果: 成功带模型列表、没有原因;失败带原因与状态码(没有 = 0)、没有列表', () => {
  assert.deepEqual(probeOk(['a']), { ok: true, models: ['a'], reason: null, status: 0 })
  assert.deepEqual(probeFail('auth', 401), { ok: false, models: [], reason: 'auth', status: 401 })
  assert.deepEqual(probeFail('network'), { ok: false, models: [], reason: 'network', status: 0 })
})
test('LOC-F3m 候选里取哪一个: 用户指明的那一个;自动识别时按识别顺序取第一个成功的(都不成功 = 排在最前的那个的结果)', () => {
  const r = (id: ProviderId, result: ProbeResult): ProbeResultFor => ({ id, result })
  assert.deepEqual(chooseProbeResult('qwen', [r('deepseek', probeOk(['a'])), r('qwen', probeFail('auth', 401))]), r('qwen', probeFail('auth', 401)))
  assert.deepEqual(chooseProbeResult(null, [r('qwen', probeFail('auth', 401)), r('deepseek', probeOk(['a']))]), r('deepseek', probeOk(['a'])))
  assert.deepEqual(chooseProbeResult(null, [r('kimi', probeOk(['a'])), r('zhipu', probeFail('auth', 401)), r('openrouter', probeOk(['b']))]), r('openrouter', probeOk(['b'])), '排在最前的智谱失败了, 就取识别顺序里下一个成功的')
  assert.deepEqual(chooseProbeResult(null, [r('kimi', probeFail('http', 500)), r('zhipu', probeFail('auth', 401))]), r('zhipu', probeFail('auth', 401)), '都不成功 = 排在最前的那个的结果')
  assert.deepEqual(chooseProbeResult(null, [r('custom', probeOk(['a'])), r('deepseek', probeOk(['b']))]), r('deepseek', probeOk(['b'])))
  assert.equal(chooseProbeResult(null, []), undefined)
})

/* ================= 6. 表单状态机 ================= */
const run = (...events: Array<Parameters<typeof providerSetupReducer>[1]>): ProviderSetupState => events.reduce((s, e) => providerSetupReducer(s, e), initialState())
const done = (s: ProviderSetupState, results: Array<[ProviderId, ProbeResult]>): ProviderSetupState => {
  assert.ok(s.probe !== null, '这一步应当有进行中的探测')
  return providerSetupReducer(s, evProbeDone(s.probe.key, s.pickedId, results.map(([id, result]) => ({ id, result }))))
}
const statusTuple = (s: ProviderSetupState): Array<string | number> => [s.status.kind, s.status.id, s.status.host, s.status.count]

test('LOC-F3m 状态机: 没选服务商时粘贴密钥 → 按形状找候选、按识别顺序排、是自动识别', () => {
  const s = providerSetupReducer(run(evKey(ZHIPU_KEY)), evProbeStart())
  assert.deepEqual([s.probe.key, s.probe.pickedId, s.probe.auto], [ZHIPU_KEY, null, true])
  assert.deepEqual(s.probe.targets, [{ id: 'zhipu-coding', baseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4' }, { id: 'zhipu', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' }])
  assert.equal(s.status.kind, 'checking')
})
test('LOC-F3m 状态机: 用户亲手选了服务商 → 只探它自己;之后不会自动换成别家', () => {
  const s = run(evKey(ZHIPU_KEY), evPick('kimi'), evProbeStart())
  assert.deepEqual([s.probe.pickedId, s.probe.auto, s.probe.targets.map((t) => t.id)], ['kimi', false, ['kimi']])
  const after = done(s, [['kimi', probeFail('auth', 401)]])
  assert.deepEqual([after.pickedId, statusTuple(after)], ['kimi', ['rejected', 'kimi', '', 0]])
})
test('LOC-F3m 状态机: 密钥框里已有密钥时点 chip 立刻探测;密钥框是空的时点 chip 不探测', () => {
  const withKey = run(evKey(HEX_KEY), evPick('deepseek'))
  assert.deepEqual([withKey.probe.targets.map((t) => t.id), withKey.name, withKey.baseUrl], [['deepseek'], 'DeepSeek', 'https://api.deepseek.com/v1'])
  const noKey = run(evPick('deepseek'))
  assert.deepEqual([noKey.probe, noKey.status.kind, noKey.pickedId, noKey.name], [null, 'idle', 'deepseek', 'DeepSeek'])
})
test('LOC-F3m 状态机: 自动识别按识别顺序取第一个成功的, 并选中那一家、取它的名字与地址', () => {
  const s = done(run(evKey(ZHIPU_KEY), evProbeStart()), [['zhipu', probeOk(['glm-4', 'x'])], ['zhipu-coding', probeOk(['glm-coding'])]])
  assert.deepEqual([s.pickedId, s.name, s.nameEdited, s.baseUrl, s.models, s.model, s.status.kind, s.status.count],
    ['zhipu-coding', 'Zhipu-GLM-Coding', false, 'https://open.bigmodel.cn/api/coding/paas/v4', ['glm-coding'], 'glm-coding', 'ok', 1])
})
test('LOC-F3m 状态机: 只回来一部分候选的结果也能定;第一个拒了就顺到下一个', () => {
  const s = done(run(evKey(ZHIPU_KEY), evProbeStart()), [['zhipu-coding', probeFail('auth', 401)]])
  assert.deepEqual(statusTuple(s), ['unrecognized', '', '', 0], '自动识别失败了: 不替用户选, 请他选')
  const t = done(run(evKey(ZHIPU_KEY), evProbeStart()), [['zhipu', probeOk(['glm-x'])], ['zhipu-coding', probeFail('auth', 401)]])
  assert.deepEqual([t.pickedId, t.models], ['zhipu', ['glm-x']])
})
test('LOC-F3m 状态机: 自动识别全都失败 → 不替用户选, 请他选;认不出的密钥直接说明并什么都不探', () => {
  const all = done(run(evKey(ZHIPU_KEY), evProbeStart()), [['zhipu', probeFail('auth', 401)], ['zhipu-coding', probeFail('auth', 403)]])
  assert.deepEqual([all.pickedId, statusTuple(all), all.models], [null, ['unrecognized', '', '', 0], []])
  const unknown = run(evKey('uuid-8-4-4-4-12'), evProbeStart())
  assert.deepEqual([unknown.probe, statusTuple(unknown)], [null, ['unrecognized', '', '', 0]])
})
test('LOC-F3m 状态机: 选了「自定义」但地址还空着 → 仍按密钥形状识别;填了地址 → 只探这个地址;地址不许探测 → 不探并说明是哪个主机', () => {
  const noUrl = run(evPick('custom'), evKey(ZHIPU_KEY), evProbeStart())
  assert.deepEqual([noUrl.probe.auto, noUrl.probe.targets.map((t) => t.id)], [true, ['zhipu-coding', 'zhipu']])
  const withUrl = run(evPick('custom'), evKey(ZHIPU_KEY), evBaseUrl('http://127.0.0.1:5099/v1'), evProbeStart())
  assert.deepEqual([withUrl.probe.auto, withUrl.probe.targets], [false, [{ id: 'custom', baseUrl: 'http://127.0.0.1:5099/v1' }]])
  const unsafe = run(evPick('custom'), evKey(ZHIPU_KEY), evBaseUrl('http://192.168.1.5:8000/v1'), evProbeStart())
  assert.deepEqual([unsafe.probe, statusTuple(unsafe)], [null, ['unsafe', '', '192.168.1.5:8000', 0]])
})
test('LOC-F3m 状态机: 探测期间密钥或服务商变了 → 旧结果一律丢弃', () => {
  const s = run(evKey(ZHIPU_KEY), evProbeStart())
  const staleKey = providerSetupReducer(s, evProbeDone('another-key', null, [{ id: 'zhipu', result: probeOk(['a']) }]))
  assert.equal(staleKey, s)
  const stalePick = providerSetupReducer(s, evProbeDone(ZHIPU_KEY, 'kimi', [{ id: 'zhipu', result: probeOk(['a']) }]))
  assert.equal(stalePick, s)
  assert.equal(providerSetupReducer(run(evKey(ZHIPU_KEY)), evProbeDone(ZHIPU_KEY, null, [{ id: 'zhipu', result: probeOk(['a']) }])).status.kind, 'idle')
})
test('LOC-F3m 状态机: 探测失败 → 模型变成可手填的框, 预填兜底;没有兜底就空着;用户手填过的不被覆盖', () => {
  const withFallback = done(run(evPick('zhipu'), evKey('0'.repeat(8)), evProbeStart()), [['zhipu', probeFail('network')]])
  // 兜底 = 预设 fallbackModels 的第一个(OKEY5 起智谱的兜底是免费的 glm-4.7-flash)
  assert.deepEqual([withFallback.models, withFallback.model, statusTuple(withFallback)], [[], 'glm-4.7-flash', ['unreachable', 'zhipu', '', 0]])
  const noFallback = done(run(evPick('kimi'), evKey('0'.repeat(8)), evProbeStart()), [['kimi', probeFail('http', 500)]])
  assert.deepEqual([noFallback.models, noFallback.model, noFallback.status.kind], [[], '', 'unreachable'])
  const typed = done(run(evPick('zhipu'), evKey('0'.repeat(8)), evModel('my-model'), evProbeStart()), [['zhipu', probeFail('auth', 401)]])
  assert.deepEqual([typed.model, typed.modelEdited, typed.status.kind], ['my-model', true, 'rejected'])
})
test('LOC-F3m 状态机: 用户选过模型且它还在新列表里 → 不替换;列表为空时用兜底;没选过时列表里免费的优先(OKEY5)', () => {
  const kept = done(run(evPick('deepseek'), evKey(HEX_KEY), evModel('deepseek-flash'), evProbeStart()), [['deepseek', probeOk(['deepseek-v4-pro', 'deepseek-flash'])]])
  assert.deepEqual([kept.model, kept.modelEdited, kept.models], ['deepseek-flash', true, ['deepseek-v4-pro', 'deepseek-flash']])
  const empty = done(run(evPick('zhipu'), evKey('0'.repeat(8)), evProbeStart()), [['zhipu', probeOk([])]])
  assert.deepEqual([empty.models, empty.model, empty.status.kind, empty.status.count], [[], 'glm-4.7-flash', 'ok', 0])
  const notInList = done(run(evPick('deepseek'), evKey(HEX_KEY), evModel('gone'), evProbeStart()), [['deepseek', probeOk(['deepseek-chat'])]])
  assert.deepEqual([notInList.model, notInList.modelEdited], ['deepseek-chat', false])
  // 没选过:列表里有这家免费的 → 选免费的, 不是列表的第一个;没有「免费」字段的(编程套餐)→ 还是列表的第一个
  const freeFirst = done(run(evPick('zhipu'), evKey('0'.repeat(8)), evProbeStart()), [['zhipu', probeOk(['glm-5.4', 'glm-4.7-flash'])]])
  assert.deepEqual([freeFirst.model, freeFirst.modelEdited], ['glm-4.7-flash', false])
  const paidFirst = done(run(evPick('zhipu-coding'), evKey(ZHIPU_KEY), evProbeStart()), [['zhipu-coding', probeOk(['glm-5.4', 'glm-4.7-flash'])]])
  assert.deepEqual([paidFirst.model, paidFirst.modelEdited], ['glm-5.4', false])
})
test('LOC-F3m 状态机: 自定义的名字跟着地址的主机走(转写成内核收得下的样子, KEY2), 用户改过之后就不再跟着;换一家 = 丢掉上一家的列表, 取新预设的名字与地址', () => {
  const s = run(evPick('custom'), evBaseUrl('http://127.0.0.1:5099/v1'))
  assert.deepEqual([s.name, s.nameEdited], ['127-0-0-1-5099', false])
  const edited = run(...editedEvents())
  assert.deepEqual([edited.name, edited.nameEdited], ['My Server', true])
  const switched = run(evPick('deepseek'), evKey(HEX_KEY), evModel('deepseek-flash'), evPick('kimi'))
  assert.deepEqual([switched.pickedId, switched.name, switched.baseUrl, switched.models, switched.model, switched.modelEdited], ['kimi', 'Kimi', 'https://api.moonshot.cn/v1', [], 'deepseek-flash', true])
  // 清空名称之后又改地址 = 回到跟着主机走(与 Windows 的 cleared 那一支相同)
  assert.equal(run(evPick('custom'), evBaseUrl('http://127.0.0.1:5099/v1'), evName('My Server'), evName(''), evBaseUrl('http://127.0.0.1:5098/v1')).name, '127-0-0-1-5098')
})
function editedEvents(): Array<Parameters<typeof providerSetupReducer>[1]> {
  return [evPick('custom'), evBaseUrl('http://127.0.0.1:5099/v1'), evName('My Server'), evBaseUrl('http://127.0.0.1:6000/v1')]
}
/* ---- KEY2(2026-12-17, 两端共有的缺陷):自定义接口地址的默认名称存不进去 ----
 * 没有转写的时候默认名称就是主机名(127.0.0.1:5099), 而内核只认字母、数字、下划线、连字符 —— 保存必被拒(invalid provider name;
 * 取证机上实测撞到的, Windows 同一份逻辑同病)。Windows 先修(packages/contracts/src/provider-presets.ts, ui/apple-design @ 1f6a412), 这里照着镜像。 */
/** 内核对服务商名的规矩, 原样抄自内核仓库 packages/kernel/src/config.ts:261(saveProvider) */
const KERNEL_PROVIDER_NAME = /^[a-zA-Z0-9_-]+$/
const NAME_ROWS: Array<[string, string]> = [
  ['127.0.0.1:5099', '127-0-0-1-5099'], ['api.example.com', 'api-example-com'], ['localhost:11434', 'localhost-11434'],
  ['[::1]:8080', '1-8080'], ['my_host-1', 'my_host-1'], ['', 'custom'], ['...', 'custom'],
  ['a..b', 'a-b'], ['[::1]', '1'], ['.example', 'example'], ['example.', 'example'], [':8080:', '8080'],
  ['My_Host-1', 'My_Host-1'], ['a.-b', 'a--b'], ['a b', 'a-b'], ['---', 'custom'], [':::', 'custom'], ['   ', 'custom'],
]
test('LOC-F3m KEY2: 主机名 → 内核收得下的服务商名(别的字符每连续一段换成一个「-」, 去掉首尾的「-」, 空的用 custom)', () => {
  for (const [host, want] of NAME_ROWS) assert.equal(providerNameOfHost(host), want, host)
})
test('LOC-F3m KEY2: 与 Windows 的 providerNameOfHost 是同一个函数(读 Windows 基准的源码)', () => {
  const win = lf('G:/hmh-desktop-wtA7/packages/contracts/src/provider-presets.ts')
  const mine = lf(join(here, 'provider-presets.ts'))
  const body = (src: string): string => {
    const at = src.indexOf('export function providerNameOfHost(host: string): string {')
    assert.ok(at > 0, '找不到 providerNameOfHost')
    return src.slice(at, src.indexOf('\n}\n', at) + 3).replace(/\r\n/g, '\n')
  }
  assert.equal(body(win).split('\n')[1], '  const slug = host.replace(/[^A-Za-z0-9_-]+/g, \'-\').replace(/^-+|-+$/g, \'\');')
  assert.equal(body(win).split('\n')[2], '  return slug === \'\' ? \'custom\' : slug;')
  assert.equal(body(mine).replace(/;$/, '').replace(/;\n/g, '\n'), body(win).replace(/;$/, '').replace(/;\n/g, '\n'), '两边的函数体只有行尾分号的差别')
  assert.ok(win.includes('name: state.nameEdited ? state.name : autoNameOf(event.value),'), 'Windows 的 baseUrl 这一支:自动名称经 autoNameOf(KEY3)')
  const bodyOf = (src: string, head: string): string => {
    const at = src.indexOf(head)
    assert.ok(at > 0, `找不到 ${head}`)
    return src.slice(at, src.indexOf('\n}\n', at) + 3)
  }
  const strip = (s: string): string => s.replace(/;$/, '').replace(/;\n/g, '\n')
  const head3 = 'export function providerNameAccepted(name: string): boolean {'
  assert.equal(strip(bodyOf(mine, head3)), strip(bodyOf(win, head3)), 'providerNameAccepted 两边是同一个函数体(只有行尾分号的差别)')
  assert.ok(win.includes('export const PROVIDER_NAME_PATTERN = /^[a-zA-Z0-9_-]+$/;'), 'Windows 的 PROVIDER_NAME_PATTERN 原文')
  assert.ok(win.includes("if (!providerNameAccepted(name) || hostOf(baseUrl) === '' || model === '') return null;"), 'Windows 的 providerInputOf:名称不合规矩、地址解析不出主机名 → null')
  assert.ok(mine.includes("if (!providerNameAccepted(name) || hostOf(baseUrl) === '' || model === '') {"), '深开鸿的 providerInputOf:同样两道拦挡')
})
/** 「选自定义 → 填地址 → 填密钥(探测认出两个模型)」走完之后的表单状态 */
const customProbed = (address: string): ProviderSetupState => done(
  run(evPick('custom'), evBaseUrl(address), evKey('k'), evProbeStart()),
  [['custom', probeOk(['local-chat', 'local-vision'])]],
)
test('LOC-F3m KEY2: 走完「自定义 → 地址 → 密钥(认出模型)」之后, 要保存的名称是转写过的主机名, 且内核收得下', () => {
  const rows: Array<[string, string]> = [
    ['http://127.0.0.1:5099/v1', '127-0-0-1-5099'], ['https://api.example.com/v1', 'api-example-com'],
    ['http://localhost:11434/v1', 'localhost-11434'], ['http://[::1]:8080/v1', '1-8080'],
  ]
  for (const [address, want] of rows) {
    const input = providerInputOf(customProbed(address))
    assert.deepEqual(input, { name: want, baseUrl: address, model: 'local-chat', apiKey: 'k' })
    assert.match(input!.name, KERNEL_PROVIDER_NAME, `${address}: 内核不收这个名称`)
  }
})
test('LOC-F3m KEY2: 用户自己改过的名称原样保留(不转写;首尾的「-」内核收得下, 只有这样才分得清)', () => {
  const edited = run(evPick('custom'), evBaseUrl('http://127.0.0.1:5099/v1'), evName('-my-local-'), evBaseUrl('http://127.0.0.1:5098/v1'))
  assert.equal(edited.name, '-my-local-')
  const host = providerInputOf(run(evPick('custom'), evBaseUrl('example.invalid/v1/'), evModel(' m ')))
  assert.deepEqual([host!.name, host!.baseUrl, host!.model], ['example-invalid', 'https://example.invalid/v1', 'm'])
})
test('LOC-F3m 状态机: 探测进行中再点探测不重复;密钥是空的点探测什么都不做;密钥去掉首尾空白;改密钥让上一次的列表与结论作废', () => {
  const s = run(evKey(ZHIPU_KEY), evProbeStart())
  assert.equal(providerSetupReducer(s, evProbeStart()), s)
  assert.deepEqual(run(evKey('   '), evProbeStart()).status.kind, 'idle')
  assert.equal(run(evKey('  ' + ZHIPU_KEY + '  ')).apiKey, ZHIPU_KEY)
  assert.deepEqual(run(evPick('deepseek'), evKey(HEX_KEY), evProbeStart(), evProbeDone(HEX_KEY, 'deepseek', [{ id: 'deepseek', result: probeOk(['a', 'b']) }]), evKey(HEX_KEY + 'x')).models, [])
})
test('LOC-F3m 状态机: 没有变化的事件不改状态;reset 回到初始;保存前的四项(空的不能保存, 密钥留空 = 保留已存密钥)', () => {
  const s = run(evPick('deepseek'), evKey(HEX_KEY), evModel('deepseek-chat'))
  assert.equal(providerSetupReducer(s, evPick('deepseek')), s)
  assert.equal(providerSetupReducer(s, evKey(HEX_KEY)), s)
  assert.equal(providerSetupReducer(s, evModel('deepseek-chat')), s)
  assert.deepEqual(providerSetupReducer(s, evReset()), initialState())
  assert.deepEqual(providerInputOf(s), { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: HEX_KEY })
  assert.equal(providerInputOf(run(evPick('deepseek'))), null, '模型是空的 → 还不能保存')
  assert.deepEqual(providerInputOf(patchState(s, { apiKey: ' ' })), { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: '' })
  assert.deepEqual([patchState(s, {}).apiKey, patchState(s, { name: 'X' }).name, patchState(s, { models: ['q'] }).models, patchState(s, { probe: null }).probe], [HEX_KEY, 'X', ['q'], null])
})

/* ================= 绑定 ================= */
test('绑定:tests/provider-presets.ts 与 model/ProviderPresets.ets 一字不差', () => {
  assert.equal(lf(join(here, 'provider-presets.ts')), lf(join(here, '..', 'entry', 'src', 'main', 'ets', 'model', 'ProviderPresets.ets')))
})

/* ================= KEY3 的镜像(2026-12-18):表单自己按内核的规矩拦 ================= */
test('LOC-F3m KEY3: 内核收得下的名称 —— PROVIDER_NAME_PATTERN 与内核是同一条正则;providerNameAccepted 的几种输入', () => {
  assert.equal(PROVIDER_NAME_PATTERN.source, '^[a-zA-Z0-9_-]+$', '与内核 config.ts:261 的那条逐字相同')
  for (const ok of ['a', 'glm', 'my_host-1', '127-0-0-1-5099', 'Zhipu-GLM', 'Zhipu-GLM-Coding']) {
    assert.equal(providerNameAccepted(ok), true, ok)
    assert.match(ok, KERNEL_PROVIDER_NAME, `${ok}: 内核应当收`)
  }
  for (const bad of ['', 'my.local', 'my local', 'a:b', '中文名', 'a/b', ' x', 'x ']) {
    assert.equal(providerNameAccepted(bad), false, JSON.stringify(bad))
  }
})
test('LOC-F3m KEY3: 预设表里写进内核的名称,内核个个都收(带空格的「Zhipu GLM」以前存不进去;与 Windows 同一处一起改)', () => {
  for (const p of PROVIDER_PRESETS) assert.match(p.name, KERNEL_PROVIDER_NAME, `${p.id}: 内核不收「${p.name}」`)
  assert.deepEqual(PROVIDER_PRESETS.filter((p) => p.id === 'zhipu' || p.id === 'zhipu-coding').map((p) => [p.id, p.name, p.labelZh, p.labelEn]),
    [['zhipu', 'Zhipu-GLM', '智谱 GLM', 'Zhipu GLM'], ['zhipu-coding', 'Zhipu-GLM-Coding', '智谱 GLM 编程套餐', 'Zhipu GLM Coding Plan']], '名称变了, 界面上的两种文字没变')
})
test('LOC-F3m KEY3: 用户手填的名称不合内核的规矩 → 还不能保存;改成合法的就恢复(以前要送到内核才被拒)', () => {
  const ready = customProbed('http://127.0.0.1:5099/v1')
  for (const bad of ['my.local', 'my local', 'a:b']) {
    const s = providerSetupReducer(ready, evName(bad))
    assert.equal(s.name, bad, '用户填的名称原样留着(不替用户改)')
    assert.equal(providerInputOf(s), null, `${bad}: 内核收不下, 不能保存`)
  }
  const fixed = providerSetupReducer(ready, evName('my_local-1'))
  assert.deepEqual(providerInputOf(fixed), { name: 'my_local-1', baseUrl: 'http://127.0.0.1:5099/v1', model: 'local-chat', apiKey: 'k' })
  assert.equal(providerInputOf(providerSetupReducer(ready, evName(''))), null, '名称框空着(用户正在输入):不能保存')
})
test('LOC-F3m KEY3: 接口地址解析不出主机名 → 自动名称留空、不能保存(手填了模型、填了密钥也不行);改对了就恢复', () => {
  for (const bad of ['not a url', 'http://', 'http:', 'https://a%20b']) {
    const s = run(evPick('custom'), evKey(HEX_KEY), evBaseUrl(bad), evModel('m'))
    assert.deepEqual([s.baseUrl, s.name, s.nameEdited], [bad, '', false], bad)
    assert.equal(providerInputOf(s), null, `${bad}: 地址看不懂, 不能保存`)
    assert.equal(hostOf(normalizeBaseUrl(bad)), '', `${bad}: 主机名应当是空串`)
  }
  const fixed = providerSetupReducer(run(evPick('custom'), evKey(HEX_KEY), evBaseUrl('not a url'), evModel('m')), evBaseUrl('http://127.0.0.1:5099/v1'))
  assert.deepEqual(providerInputOf(fixed), { name: '127-0-0-1-5099', baseUrl: 'http://127.0.0.1:5099/v1', model: 'm', apiKey: HEX_KEY })
  // 用户手填了合法的名称而地址看不懂:两道拦挡各管各的, 这时靠的是地址这一道(自动名称为空时是名称那一道顺带挡住的, 分不清)
  const named = run(evPick('custom'), evKey(HEX_KEY), evName('my-local'), evBaseUrl('not a url'), evModel('m'))
  assert.deepEqual([named.name, named.nameEdited, named.baseUrl], ['my-local', true, 'not a url'])
  assert.equal(providerInputOf(named), null, '地址看不懂:名称合法也不能保存')
})
test('LOC-F3m KEY3: 逐字敲地址时,解析得出主机名之前自动名称一直是空(不落成 custom;parseUrl 比 Windows 的解析器严,「http://1」这边主机名就是 1)', () => {
  const typed = ['h', 'ht', 'htt', 'http', 'http:', 'http:/', 'http://', 'http://1', 'http://127.0.0.1:5099/v1']
  assert.deepEqual(typed.map((v) => run(evPick('custom'), evBaseUrl(v)).name), ['h', 'ht', 'htt', 'http', '', '', '', '1', '127-0-0-1-5099'])
})

/* ================= KEY4 的镜像(2026-12-18):两端用同一条正则解析地址;少写协议时系统替用户补 ================= */
test('LOC-F3m KEY4: parseUrl 只认 http 与 https;主机只认字母数字 . - _ 组成的名字或方括号里的 IPv6;默认端口不算进主机名', () => {
  assert.deepEqual(parseUrl('https://api.example.com:8443/v1'), { protocol: 'https:', hostname: 'api.example.com', host: 'api.example.com:8443' })
  assert.deepEqual(parseUrl('HTTP://LOCALHOST:80/v1'), { protocol: 'http:', hostname: 'localhost', host: 'localhost' }, '默认端口不算进主机名')
  assert.deepEqual(parseUrl('  https://a_b.example/v1  '), { protocol: 'https:', hostname: 'a_b.example', host: 'a_b.example' }, '首尾空白不要')
  assert.deepEqual(parseUrl('http://[::1]:11434/v1'), { protocol: 'http:', hostname: '[::1]', host: '[::1]:11434' })
  assert.deepEqual([hostOf('http://127.1:5099/v1'), isProbeAllowed('http://127.1:5099/v1')], ['127.1:5099', false], '缩写的 IPv4 按普通名字算:收得下, 但不算本机')
  for (const bad of ['ftp://x/v1', 'ws://x/v1', 'file:///etc/passwd', 'javascript:alert(1)', 'http://', 'http:', 'http://{/v1', 'http://a..b/v1', 'http://example.com./v1', 'https://user:pass@host/v1', 'https://例子.中国/v1', 'https://not a url', 'https://a%20b/', 'http://[', 'localhost:11434/v1', '']) {
    assert.equal(parseUrl(bad), null, `${bad}: 应当拆不开`)
    assert.equal(hostOf(bad), '', bad)
    assert.equal(isProbeAllowed(bad), false, `${bad}: 不许把密钥发过去`)
  }
})
test('LOC-F3m KEY4: 没写协议的本机地址 —— 自动名称是主机名的转写、认得出是本机、能保存(以前被补成 https:// 探测必失败;localhost:11434/v1 更是「看不懂」)', () => {
  const rows: Array<[string, string, string]> = [
    ['127.0.0.1:5099/v1', 'http://127.0.0.1:5099/v1', '127-0-0-1-5099'], ['localhost:11434/v1', 'http://localhost:11434/v1', 'localhost-11434'], ['[::1]:8080/v1', 'http://[::1]:8080/v1', '1-8080'],
  ]
  for (const [typed, baseUrl, name] of rows) {
    const s = run(evPick('custom'), evKey(HEX_KEY), evBaseUrl(typed), evModel('m'))
    assert.deepEqual([s.baseUrl, s.name, providerInputOf(s)], [typed, name, { name: name, baseUrl: baseUrl, model: 'm', apiKey: HEX_KEY }], typed)
    assert.equal(isProbeAllowed(normalizeBaseUrl(typed)), true, `${typed}: 本机地址, 许探测`)
  }
  assert.deepEqual([normalizeBaseUrl('example.com:8443/v1'), run(evPick('custom'), evBaseUrl('example.com:8443/v1')).name], ['https://example.com:8443/v1', 'example-com-8443'], '别的主机:端口:补 https://(以前被当成协议, 看不懂)')
  assert.equal(normalizeBaseUrl('192.168.1.5:8000/v1'), 'https://192.168.1.5:8000/v1', '局域网地址没写协议:补的是 https://')
  assert.equal(isProbeAllowed('http://192.168.1.5:8000/v1'), false, '写了 http 的局域网地址照旧不许探测')
})
test('LOC-F3m KEY4: 协议不是 http / https 的地址以前解析得出主机名(表单放行、内核才拒);现在表单自己拦下', () => {
  for (const bad of ['ftp://x/v1', 'ws://x/v1']) {
    const s = run(evPick('custom'), evKey(HEX_KEY), evBaseUrl(bad), evModel('m'))
    assert.deepEqual([s.name, s.nameEdited, providerInputOf(s)], ['', false, null], bad)
  }
  // 用户手填了合法的名称而协议不对:照样不能保存(靠的是地址这一道)
  assert.equal(providerInputOf(run(evPick('custom'), evKey(HEX_KEY), evName('my-local'), evBaseUrl('ftp://x/v1'), evModel('m'))), null)
})
test('LOC-F3m KEY4: 与 Windows 是同一条正则、同一个补协议的规矩(读 Windows 基准的源码)', () => {
  const win = lf('G:/hmh-desktop-wtA7/packages/contracts/src/provider-presets.ts')
  const mine = lf(join(here, 'provider-presets.ts'))
  const slash = (s: string): string => s.replace(/\\\//g, '/')
  // Windows 那份是 TypeScript,带 noUncheckedIndexedAccess,下标后面多一个非空断言「!」(m[1]!、[0]!):比之前去掉, 别的逐字比
  const flat = (s: string): string => slash(s).replace(/([\w\])])!(?=[.;,)\[])/g, '$1').replace(/\s+/g, ' ')
  for (const re of [
    '^(?:\\[[0-9A-Fa-f:.]+\\]|[A-Za-z0-9_.-]+):\\d+(?:[/?#]|$)',
    '^[a-zA-Z][a-zA-Z0-9+.-]*:',
    '^([a-zA-Z][a-zA-Z0-9+.-]*)://(\\[[0-9A-Fa-f:.]+\\]|[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*)(?::([0-9]+))?(?:[/?#][^\\s]*)?$',
  ]) {
    assert.ok(flat(win).includes(`/${re}/`), `Windows 里没有这条正则: ${re}`)
    assert.ok(flat(mine).includes(`/${re}/`), `深开鸿里没有这条正则: ${re}`)
  }
  for (const fragment of [
    'const scheme = m[1].toLowerCase()',
    "if (scheme !== 'http' && scheme !== 'https')",
    'const hostname = m[2].toLowerCase()',
    "const defaultPort = scheme === 'http' ? '80' : '443'",
    "const port = m[3] !== undefined && m[3] !== '' && m[3] !== defaultPort ? `:${m[3]}` : ''",
    "return `${isLoopbackHost(hostPartOf(trimmed)) ? 'http' : 'https'}://${trimmed}`",
    'if (SCHEME.test(trimmed) && !HOST_PORT.test(trimmed))',
    "return address.split(/[/?#]/)[0].replace(/:\\d+$/, '').toLowerCase()",
  ]) {
    assert.ok(flat(win).includes(fragment), `Windows 里没有这一句: ${fragment}`)
    assert.ok(flat(mine).includes(fragment), `深开鸿里没有这一句: ${fragment}`)
  }
  assert.ok(mine.includes('return { protocol: `${scheme}:`, hostname: hostname, host: `${hostname}${port}` }'), '深开鸿的对象字面量不写简写')
  assert.ok(win.includes('return { protocol: `${scheme}:`, hostname, host: `${hostname}${port}` };'), 'Windows 的对象字面量写简写')
  assert.ok(!win.includes('readableHost'), 'Windows 的 readableHost 已随 KEY4 删掉')
})

/* ================= 设备编译的教训(2026-12-17:F3m 第一次临时编译报了 17 条 ArkTS 错, 这一条在本文件) ================= */
test('LOC-F3m ArkTS: 回调直接返回对象字面量时必须写明返回类型(arkts-no-untyped-obj-literals;宿主机测试不查这一条, 设备编译才报)', () => {
  const src = lf(join(here, 'provider-presets.ts'))
  assert.ok(src.includes("candidates.map((id: ProviderId): ProbeTarget => ({ id: id, baseUrl: presetOf(id)?.baseUrl ?? '' }))"), 'planProbe 里按密钥形状挑候选那一句要带参数类型与返回类型')
  // 整份文件里不许再有「(…) => ({ … })」这种没写返回类型的写法(写了返回类型之后 => 前面是类型名, 不是右括号)
  assert.equal([...src.matchAll(/\)\s*=>\s*\(\s*\{/g)].length, 0, '有箭头函数直接返回对象字面量却没写返回类型')
})
