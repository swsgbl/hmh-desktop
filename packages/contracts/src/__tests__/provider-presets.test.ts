/**
 * KEY1 · 配置模型服务的预设表、纯函数与表单状态机。
 * 样例密钥一律在运行时用不是凭据的零件拼;不连任何服务商。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROVIDER_PRESETS, DETECT_ORDER, DEMO_KEY_MARKERS,
  candidatesForKey, chatModels, hasModelListShape, hostOf, isLoopbackHost, isProbeAllowed, keyPageFor,
  modelsUrl, normalizeBaseUrl, parseModelIds, parseProbeInput, parseUrl, pickDefaultModel, presetOf,
  PROVIDER_NAME_PATTERN, providerInputOf, providerNameAccepted, providerNameOfHost, providerSetupReducer,
  INITIAL_PROVIDER_SETUP,
  type ProbeResult, type ProbeResultFor, type ProviderId, type ProviderPreset, type ProviderSetupEvent, type ProviderSetupState,
} from '../index.ts';

/* ---- 现场拼的样例密钥(零件是重复字符,不是任何一家的真实密钥) ---- */
const ZHIPU_KEY = '0'.repeat(32) + '.' + 'A'.repeat(16);
const HEX_KEY = 'sk-' + '0'.repeat(32);
const OR_KEY = 'sk-or-v1-' + '0'.repeat(8);
const GENERIC_KEY = 'sk-' + 'a'.repeat(24);
const PROJ_KEY = 'sk-proj-' + 'a'.repeat(24);

/** 表驱动:一行一条测试,红了能直接看出是哪一行。 */
function table<T>(title: string, rows: ReadonlyArray<readonly [string, T]>, run: (input: T) => void): void {
  for (const [name, input] of rows) test(`${title}:${name}`, () => { run(input); });
}

/* ================= 1. 表的内容逐项钉死 ================= */

/** KEY5:表序 —— 魔搭、硅基流动排在智谱 GLM 之后、编程套餐之前(内容照抄监督者说明 K2 的表,2026-12-31 核实)。 */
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
] as const;
/** KEY5:智谱 GLM 的兜底从 glm-5.4 改成免费的 glm-4.7-flash;其余各家没动。 */
const EXPECTED_LABELS = [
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
] as const;
const EXPECTED_SHAPES = [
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
] as const;
/**
 * KEY5:免费的几家与全部增补字段(free / freeNoteZh / freeNoteEn / freeModels),照抄监督者说明 K2 的表 —— 抄错一个字符都要红。
 * 没写这些字段的预设,表里那一格是 undefined(「有」还是「没有」也钉住)。
 */
const EXPECTED_FREE = [
  ['zhipu', true, 'GLM-4.7-Flash 等模型长期免费', 'GLM-4.7-Flash and other models are free', ['glm-4.7-flash', 'glm-4.5-flash']],
  ['modelscope', true, '上百个模型免费调用,有每日额度', 'Over a hundred models, free within a daily quota', ['ZhipuAI/GLM-5.2', 'Qwen/Qwen3.8-27B', 'ZhipuAI/GLM-4.7-Flash', 'deepseek-ai/DeepSeek-V4.1-Flash-1214']],
  ['siliconflow', true, '部分小模型免费', 'Some small models are free', ['THUDM/GLM-Z1-9B-0414', 'tencent/Hunyuan-MT-7B']],
  ['zhipu-coding', undefined, undefined, undefined, undefined],
  ['deepseek', undefined, undefined, undefined, undefined],
  ['kimi', undefined, undefined, undefined, undefined],
  ['qwen', true, '新用户每个模型有免费额度', 'New accounts get free quota per model', []],
  ['doubao', undefined, undefined, undefined, undefined],
  ['openai', undefined, undefined, undefined, undefined],
  ['openrouter', true, '带 :free 后缀的模型免费', 'Models with a :free suffix are free', [':free']],
] as const;

test('preset table: id / name / baseUrl / keyPage 与 chips 的顺序逐项钉死', () => {
  assert.deepEqual(PROVIDER_PRESETS.map((p) => [p.id, p.name, p.baseUrl, p.keyPage]), EXPECTED_ROWS);
});
test('preset table: labels / family / fallback models', () => {
  assert.deepEqual(PROVIDER_PRESETS.map((p) => [p.id, p.labelZh, p.labelEn, p.family, p.fallbackModels]), EXPECTED_LABELS);
});
test('preset table: key shapes', () => {
  assert.deepEqual(PROVIDER_PRESETS.map((p) => [p.id, p.keyShape === null ? null : p.keyShape.pattern.source]), EXPECTED_SHAPES);
});
test('preset table: free / free notes / free models', () => {
  assert.deepEqual(PROVIDER_PRESETS.map((p) => [p.id, p.free, p.freeNoteZh, p.freeNoteEn, p.freeModels]), EXPECTED_FREE);
});
test('detect order: pinned', () => {
  assert.deepEqual(DETECT_ORDER, ['zhipu-coding', 'zhipu', 'modelscope', 'siliconflow', 'deepseek', 'openrouter', 'kimi', 'qwen', 'doubao', 'openai']);
});
/**
 * 智谱两家排最前、编程套餐在标准之前。套餐密钥与标准密钥互不通用(智谱官方文档
 * docs.bigmodel.cn/cn/coding-plan/notice/api-key-management);历史兼容密钥两个地址都认,但走标准地址会按量扣费,
 * 所以同形状的密钥要先取套餐地址,才不会把套餐密钥的计费走错。
 */
test('detect order: both zhipu presets come first and the coding plan comes before the standard one', () => {
  const zc = DETECT_ORDER.indexOf('zhipu-coding');
  const z = DETECT_ORDER.indexOf('zhipu');
  assert.equal(zc, 0);
  assert.equal(z, 1);
  assert.deepEqual(DETECT_ORDER.slice(0, 2), ['zhipu-coding', 'zhipu']);
});

/* ================= 2. 表的自洽 ================= */

test('table sanity: ids are unique and cover exactly the detect order', () => {
  const ids = PROVIDER_PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...DETECT_ORDER].sort(), [...ids].sort());
});
test('table sanity: name is ASCII; baseUrl is https and ends with /vN; keyPage is https', () => {
  for (const p of PROVIDER_PRESETS) {
    assert.match(p.name, /^[\x20-\x7e]+$/, `${p.id} name is not ASCII`);
    assert.match(p.baseUrl, /^https:\/\/\S+$/, `${p.id} baseUrl`);
    assert.match(p.baseUrl, /\/v\d+$/, `${p.id} baseUrl does not end with /vN`);
    assert.match(p.keyPage, /^https:\/\/\S+$/, `${p.id} keyPage`);
  }
});
/**
 * 预设的 name 原样写进内核,而表单只放行内核规矩内的名称(providerInputOf):预设名自己先合规,
 * 否则那一家在界面上永远存不了(KEY3:智谱两家的名称里原来到处是空格)。
 */
test('table sanity: every preset name is one the kernel accepts', () => {
  for (const p of PROVIDER_PRESETS) assert.equal(providerNameAccepted(p.name), true, `${p.id}: "${p.name}"`);
});
test('table sanity: fallback models have no duplicates', () => {
  for (const p of PROVIDER_PRESETS) assert.equal(new Set(p.fallbackModels).size, p.fallbackModels.length, `${p.id} fallback`);
});
/** 每个「设了形状」的预设各有一个现场拼的样例(doubao 不设形状)。 */
const SAMPLES: Readonly<Record<string, () => string>> = {
  zhipu: () => ZHIPU_KEY,
  'zhipu-coding': () => ZHIPU_KEY,
  deepseek: () => HEX_KEY,
  kimi: () => GENERIC_KEY,
  qwen: () => HEX_KEY,
  openai: () => PROJ_KEY,
  openrouter: () => OR_KEY,
};
test('table sanity: doubao has no key shape', () => {
  assert.equal(presetOf('doubao')?.keyShape ?? null, null);
});
table('key shape', [
  ['zhipu', 'zhipu'], ['zhipu-coding', 'zhipu-coding'], ['deepseek', 'deepseek'], ['kimi', 'kimi'],
  ['qwen', 'qwen'], ['openai', 'openai'], ['openrouter', 'openrouter'],
] as const, (id) => {
  const shape = presetOf(id)?.keyShape;
  assert.ok(shape !== null && shape !== undefined, `${id} has no shape`);
  assert.ok(shape.pattern instanceof RegExp, `${id} shape is not a RegExp`);
  assert.equal(shape.pattern.test(SAMPLES[id]!()), true, `${id} shape does not match its own sample`);
  assert.equal(shape.pattern.test(''), false, `${id} shape matches the empty string`);
});

/* ================= 3. modelsUrl ================= */

table('modelsUrl', [
  ['https://api.deepseek.com → /v1/models', ['https://api.deepseek.com', 'https://api.deepseek.com/v1/models']],
  ['https://api.deepseek.com/v1 → /v1/models', ['https://api.deepseek.com/v1', 'https://api.deepseek.com/v1/models']],
  ['coding plan v4 → /api/coding/paas/v4/models', ['https://open.bigmodel.cn/api/coding/paas/v4', 'https://open.bigmodel.cn/api/coding/paas/v4/models']],
  ['trailing slash stripped', ['https://api.deepseek.com/v1/', 'https://api.deepseek.com/v1/models']],
  ['surrounding whitespace stripped', ['  https://ark.cn-beijing.volces.com/api/v3  ', 'https://ark.cn-beijing.volces.com/api/v3/models']],
  ['/v10 counts as vN', ['https://example.invalid/v10', 'https://example.invalid/v10/models']],
  ['path not ending in vN gets /v1/models', ['https://example.invalid/openai', 'https://example.invalid/openai/v1/models']],
] as const, ([input, want]) => { assert.equal(modelsUrl(input), want); });

/* ================= 4. normalizeBaseUrl / parseUrl / isProbeAllowed / hostOf ================= */

table('normalizeBaseUrl', [
  ['trims', ['  https://api.deepseek.com/v1  ', 'https://api.deepseek.com/v1']],
  ['drops trailing slashes', ['https://api.deepseek.com/v1//', 'https://api.deepseek.com/v1']],
  ['adds https when no scheme', ['api.deepseek.com/v1', 'https://api.deepseek.com/v1']],
  ['keeps http for a local server', ['http://127.0.0.1:5099/v1', 'http://127.0.0.1:5099/v1']],
  ['keeps https', ['https://x.example/v1', 'https://x.example/v1']],
  ['empty stays empty', ['   ', '']],
] as const, ([input, want]) => { assert.equal(normalizeBaseUrl(input), want); });
/**
 * KEY4 · 监督者对照表(2026-12-18)的前九行,整行钉死:[输入, 规范化之后, 主机名, 密钥可不可以发]。
 * 少写协议时系统替用户补(复杂留给系统):本机地址(localhost、127.0.0.1、[::1])补 http:// —— 本地模型服务都是 http,
 * 以前被补成 https:// 探测必然失败;别的补 https://。「主机:端口」开头的(localhost:11434/v1)看着像带了协议,按没写协议算。
 */
const NINE: ReadonlyArray<readonly [string, string, string, boolean]> = [
  ['127.0.0.1:11434/v1', 'http://127.0.0.1:11434/v1', '127.0.0.1:11434', true],
  ['localhost:11434/v1', 'http://localhost:11434/v1', 'localhost:11434', true],
  ['LOCALHOST:11434/v1', 'http://LOCALHOST:11434/v1', 'localhost:11434', true],
  ['[::1]:8080/v1', 'http://[::1]:8080/v1', '[::1]:8080', true],
  ['localhost', 'http://localhost', 'localhost', true],
  ['https://127.0.0.1:5099/v1', 'https://127.0.0.1:5099/v1', '127.0.0.1:5099', true],
  ['example.com:8443/v1', 'https://example.com:8443/v1', 'example.com:8443', true],
  ['192.168.1.5:8000/v1', 'https://192.168.1.5:8000/v1', '192.168.1.5:8000', true],
  ['api.deepseek.com/v1', 'https://api.deepseek.com/v1', 'api.deepseek.com', true],
];
/** 一行四样各出一条测试(红了直接看出是哪个输入、哪一样):规范化、规范化之后的主机名、规范化之后密钥可不可以发。 */
function addressTable(title: string, rows: ReadonlyArray<readonly [string, string, string, boolean]>): void {
  for (const [address, completed, host, allowed] of rows) {
    test(`${title}:normalizeBaseUrl:${address}`, () => { assert.equal(normalizeBaseUrl(address), completed); });
    test(`${title}:hostOf:${address}`, () => { assert.equal(hostOf(completed), host); });
    test(`${title}:isProbeAllowed:${address}`, () => { assert.equal(isProbeAllowed(completed), allowed); });
  }
}
addressTable('address without its scheme', NINE);
/** 写了协议的原样(只去首尾空白、去末尾的 /):协议不是 http / https 的也原样留给后面判,这里不改写用户的地址。 */
table('normalizeBaseUrl: what has a scheme of its own stays as written, whatever the scheme', [
  ['ftp://x/v1', ['ftp://x/v1', 'ftp://x/v1']],
  ['a scheme and nothing else loses its slashes', ['http://', 'http:']],
  ['LOCALHOST alone', ['LOCALHOST', 'http://LOCALHOST']],
  ['host:port and nothing else is still "no scheme written"', ['localhost:11434', 'http://localhost:11434']],
  ['an abbreviated IPv4 address is an ordinary name (https: not this computer)', ['127.1:11434/v1', 'https://127.1:11434/v1']],
  ['whitespace and trailing slashes around a bare local address', ['  localhost:11434/v1/  ', 'http://localhost:11434/v1']],
] as const, ([input, want]) => { assert.equal(normalizeBaseUrl(input), want); });

table('isProbeAllowed', [
  ['https: yes', ['https://api.openai.com/v1', true]],
  ['https on any port: yes', ['https://proxy.example:8443/v1', true]],
  ['http + localhost: yes', ['http://localhost:11434/v1', true]],
  ['http + 127.0.0.1: yes', ['http://127.0.0.1:5099/v1', true]],
  ['http + [::1]: yes', ['http://[::1]:8080/v1', true]],
  ['http + external domain: no', ['http://api.deepseek.com/v1', false]],
  ['http + LAN address: no', ['http://192.168.1.5:8000/v1', false]],
  ['file: no', ['file:///C:/secret.json', false]],
  ['javascript: no', ['javascript:alert(1)', false]],
  ['ftp: no', ['ftp://127.0.0.1/', false]],
  ['not a URL: no', ['not a url', false]],
  ['a host with a percent-encoded space (the lenient parser\'s reading of "not a url"): no', ['https://not%20a%20url', false]],
  ['host:port without a scheme (the parser takes "localhost:" for the scheme): no', ['localhost:11434/v1', false]],
  ['empty: no', ['', false]],
  /** KEY4:两端同一条正则。收的地址按约定是规范化之后的(少写协议的先补协议),所以裸的 localhost:11434/v1 仍是不许。 */
  ['another scheme (ftp): no', ['ftp://x/v1', false]],
  ['a host that is not a host name ({): no', ['http://{/v1', false]],
  ['a host that is not a host name (a..b): no', ['http://a..b/v1', false]],
  ['user name and password in the address: no', ['https://user:pass@host/v1', false]],
  ['an abbreviated IPv4 address over http: no (an ordinary name, not this computer)', ['http://127.1/v1', false]],
] as const, ([input, want]) => { assert.equal(isProbeAllowed(input), want); });
test('isLoopbackHost: exactly localhost / 127.0.0.1 / [::1]', () => {
  for (const h of ['localhost', '127.0.0.1', '[::1]']) assert.equal(isLoopbackHost(h), true, h);
  for (const h of ['127.0.0.2', 'api.localhost', 'localhost.', '[::2]', '']) assert.equal(isLoopbackHost(h), false, h);
});
table('hostOf', [
  ['hostname', ['https://api.openai.com/v1', 'api.openai.com']],
  ['hostname with port', ['http://127.0.0.1:5099/v1', '127.0.0.1:5099']],
  ['not a URL', ['', '']],
  ['a host with a percent-encoded space', ['https://not%20a%20url', '']],
  ['host:port without a scheme', ['localhost:11434/v1', '']],
] as const, ([input, want]) => { assert.equal(hostOf(input), want); });
/**
 * 两端都拆不开的地址(KEY4,同一条正则):协议不是 http / https、主机不是主机名、只剩协议。主机名空串 —— 表单据此说
 * 「接口地址看不懂」;密钥不往外发(补不补协议都一样:补协议不改写这些地址,http:// 只掉成 http:)。
 */
const UNREADABLE: ReadonlyArray<readonly [string, string]> = [
  ['ftp', 'ftp://x/v1'], ['ws', 'ws://x/v1'], ['file', 'file:///C:/x'], ['javascript', 'javascript:alert(1)'],
  ['a brace for a host', 'http://{/v1'], ['a..b', 'http://a..b/v1'], ['a dot at the end of the name', 'http://example.com./v1'],
  ['user name and password', 'https://user:pass@host/v1'], ['a non-ASCII domain', 'https://例子.中国/v1'], ['a space', 'https://not a url'],
  ['a scheme and nothing else', 'http://'],
];
/** 每行 [说明, 地址];测试名里带上地址,红了直接看出是哪个输入。 */
function addresses(title: string, rows: ReadonlyArray<readonly [string, string]>, run: (address: string) => void): void {
  for (const [label, address] of rows) test(`${title}:${label} (${address})`, () => { run(address); });
}
addresses('hostOf: an address that cannot be read has no host', UNREADABLE, (address) => { assert.equal(hostOf(address), '', address); });
addresses('hostOf: an address that cannot be read has no host, with its scheme completed', UNREADABLE, (address) => { assert.equal(hostOf(normalizeBaseUrl(address)), '', address); });
addresses('isProbeAllowed: an address that cannot be read, with its scheme completed', UNREADABLE, (address) => { assert.equal(isProbeAllowed(normalizeBaseUrl(address)), false, address); });
table('hostOf: what counts as a host', [
  ['an abbreviated IPv4 address is an ordinary name', ['http://127.1/v1', '127.1']],
  ['the default port is not part of the host (https 443)', ['https://api.example.com:443/v1', 'api.example.com']],
  ['the default port is not part of the host (http 80)', ['http://localhost:80/v1', 'localhost']],
  ['punycode is accepted', ['https://xn--r8jz45g.xn--zckzah/v1', 'xn--r8jz45g.xn--zckzah']],
  ['upper case is folded to lower case', ['http://LOCALHOST:11434/v1', 'localhost:11434']],
  ['a path, a query and a fragment are all fine', ['https://api.example.com/v1?x=1#f', 'api.example.com']],
] as const, ([input, want]) => { assert.equal(hostOf(input), want); });
/**
 * KEY4:地址由一条正则拆开,不交给运行时的 URL 解析器 —— Chromium 把 https://not a url 收下、把空格编成 %20,
 * Node 判它无效;深开鸿那边的表单状态机没有同一个解析器。两端用同一条正则,结论才一样。只认 http 与 https;拆不开 = null。
 */
table('parseUrl', [
  ['https with a port', ['https://api.example.com:8443/v1', { protocol: 'https:', hostname: 'api.example.com', host: 'api.example.com:8443' }]],
  ['http, upper case scheme and host, default port dropped', ['HTTP://LOCALHOST:80/v1', { protocol: 'http:', hostname: 'localhost', host: 'localhost' }]],
  ['surrounding whitespace', ['  https://a_b.example/v1  ', { protocol: 'https:', hostname: 'a_b.example', host: 'a_b.example' }]],
  ['ipv6 loopback with a port keeps its brackets', ['http://[::1]:8080/v1', { protocol: 'http:', hostname: '[::1]', host: '[::1]:8080' }]],
  ['path, query and fragment', ['https://api.example.com/v1?x=1#f', { protocol: 'https:', hostname: 'api.example.com', host: 'api.example.com' }]],
  ['punycode', ['https://xn--r8jz45g.xn--zckzah/v1', { protocol: 'https:', hostname: 'xn--r8jz45g.xn--zckzah', host: 'xn--r8jz45g.xn--zckzah' }]],
  ['an abbreviated IPv4 address is an ordinary name', ['http://127.1/v1', { protocol: 'http:', hostname: '127.1', host: '127.1' }]],
  ['no path at all', ['http://localhost', { protocol: 'http:', hostname: 'localhost', host: 'localhost' }]],
] as const, ([input, want]) => { assert.deepEqual(parseUrl(input), want); });
table('parseUrl: null when the address cannot be read', [
  ['another scheme: ftp', 'ftp://x/v1'],
  ['another scheme: ws', 'ws://x/v1'],
  ['file', 'file:///C:/x'],
  ['javascript', 'javascript:alert(1)'],
  ['a host that is not a host name (a..b)', 'http://a..b/v1'],
  ['a host that is not a host name ({)', 'http://{/v1'],
  ['a name with a dot at the end', 'http://example.com./v1'],
  ['user name and password in the address', 'https://user:pass@host/v1'],
  ['a non-ASCII domain', 'https://例子.中国/v1'],
  ['a space in the address', 'https://not a url'],
  ['a host with a percent-encoded space (what a lenient parser makes of "not a url")', 'https://not%20a%20url'],
  ['a space inside the domain', 'http://exa mple.example/v1'],
  ['a scheme and nothing else', 'http://'],
  ['no scheme at all (host:port)', 'localhost:11434/v1'],
  ['not a URL', 'not a url'],
  ['empty', ''],
] as const, (input) => { assert.equal(parseUrl(input), null, input); });

/**
 * 内核对服务商名的规矩,原样抄自内核仓库 packages/kernel/src/config.ts:261(saveProvider):
 * 只认字母、数字、下划线、连字符,别的一律抛 invalid provider name(界面上的 400 保存失败)。
 */
const KERNEL_PROVIDER_NAME = /^[a-zA-Z0-9_-]+$/;

/** 主机名 → 内核收得下的服务商名:几种主机名形状各一行。 */
table('providerNameOfHost', [
  ['127.0.0.1:5099', ['127.0.0.1:5099', '127-0-0-1-5099']],
  ['api.example.com', ['api.example.com', 'api-example-com']],
  ['localhost:11434', ['localhost:11434', 'localhost-11434']],
  ['[::1]:8080', ['[::1]:8080', '1-8080']],
  ['my_host-1', ['my_host-1', 'my_host-1']],
] as const, ([host, want]) => { assert.equal(providerNameOfHost(host), want); });
table('providerNameOfHost (nothing left of the host)', [
  ['empty host', ['', 'custom']],
  ['...', ['...', 'custom']],
] as const, ([host, want]) => { assert.equal(providerNameOfHost(host), want); });
/** 规矩的后半句各一行:别的字符「每连续一段」换成一个「-」、首尾的「-」去掉。 */
table('providerNameOfHost (runs and ends)', [
  ['a run of dots becomes one dash', ['a..b', 'a-b']],
  ['brackets and colons form one run', ['[::1]', '1']],
  ['leading run dropped', ['.example', 'example']],
  ['trailing run dropped', ['example.', 'example']],
  ['both ends dropped', [':8080:', '8080']],
  ['underscore, hyphen and case kept', ['My_Host-1', 'My_Host-1']],
  ['a kept hyphen is not merged with the dash made from a dot', ['a.-b', 'a--b']],
  ['whitespace is an other character', ['a b', 'a-b']],
  ['only dashes → custom', ['---', 'custom']],
  ['only colons → custom', [':::', 'custom']],
  ['whitespace only → custom', ['   ', 'custom']],
] as const, ([host, want]) => { assert.equal(providerNameOfHost(host), want); });

/** 导出的那条规矩就是内核的那一条,一个字符都不差(上面 KERNEL_PROVIDER_NAME 是独立抄的那份)。 */
test('PROVIDER_NAME_PATTERN is the kernel rule, character for character', () => {
  assert.equal(PROVIDER_NAME_PATTERN.source, KERNEL_PROVIDER_NAME.source);
  assert.equal(PROVIDER_NAME_PATTERN.flags, '');
  assert.equal(PROVIDER_NAME_PATTERN.global, false);
});
table('providerNameAccepted', [
  ['a', ['a', true]],
  ['glm', ['glm', true]],
  ['letters, underscore, hyphen, digit', ['my_host-1', true]],
  ['an address rewritten for the kernel', ['127-0-0-1-5099', true]],
  ['upper case', ['GLM', true]],
  ['empty', ['', false]],
  ['dot', ['my.local', false]],
  ['space', ['my local', false]],
  ['colon', ['a:b', false]],
  ['non-ASCII', ['中文名', false]],
  ['slash', ['a/b', false]],
  ['leading space', [' a', false]],
] as const, ([name, want]) => { assert.equal(providerNameAccepted(name), want); });

table('keyPageFor', [
  ['preset id → its page', ['deepseek', 'https://platform.deepseek.com/api_keys']],
  ['custom → null', ['custom', null]],
  ['path traversal → null', ['../../x', null]],
  ['url → null', ['https://evil.example/', null]],
  ['non-string → null', [123, null]],
] as const, ([input, want]) => { assert.equal(keyPageFor(input), want); });

/* ================= 5. parseModelIds / chatModels / pickDefaultModel ================= */

table('parseModelIds', [
  ['{data:[{id}]}', [{ data: [{ id: 'b' }, { id: 'a' }] }, ['b', 'a']]],
  ['[{id}]', [[{ id: 'x' }, { id: 'y' }], ['x', 'y']]],
  ['["id"]', [['m1', 'm2'], ['m1', 'm2']]],
  ['{models:[{id|name}]}', [{ models: [{ id: 'a' }, { name: 'b' }] }, ['a', 'b']]],
  ['dedupes and drops blanks', [{ data: [{ id: 'a' }, { id: 'a' }, { id: ' ' }, { id: ' b ' }] }, ['a', 'b']]],
  ['empty list → []', [{ data: [] }, []]],
  ['garbage: object', [{ foo: 1 }, []]],
  ['garbage: null', [null, []]],
  ['garbage: string', ['x', []]],
  ['garbage: data is not a list', [{ data: 'x' }, []]],
] as const, ([input, want]) => { assert.deepEqual(parseModelIds(input), want); });
test('hasModelListShape: tells an empty list from an unrecognized body', () => {
  for (const ok of [{ data: [] }, [], { models: [] }]) assert.equal(hasModelListShape(ok), true);
  for (const bad of [null, 'x', {}, { data: 'x' }, { foo: [] }]) assert.equal(hasModelListShape(bad), false);
});

table('chatModels', [
  ['drops embedding', [['a-chat', 'text-embedding-3-small'], ['a-chat']]],
  ['drops rerank / whisper / tts', [['r', 'bge-reranker', 'whisper-1', 'tts-1'], ['r']]],
  ['drops audio / asr / speech', [['c', 'gpt-4o-audio', 'para-asr', 'speech-2'], ['c']]],
  ['drops image / cogview / cogvideo / video', [['c', 'image-1', 'cogview-4', 'cogvideo-3', 'sora-video'], ['c']]],
  ['drops realtime / moderation / moderat / transcribe / dall-e / img', [['c', 'realtime-1', 'omni-moderation', 'moderat-x', 'transcribe-1', 'dall-e-3', 'imgspec-1'], ['c']]],
  ['case-insensitive', [['c', 'Embedding-3'], ['c']]],
  ['glm-4.6v (vision chat model) is kept', [['glm-4.6v', 'embedding-3', 'cogview-4'], ['glm-4.6v']]],
  ['none of the family → keeps provider order', [['other/x', 'misc/y'], ['other/x', 'misc/y']]],
  ['one of the family → it goes first', [['other/x', 'glm-a'], ['glm-a', 'other/x']]],
  ['family first, rest in provider order', [['other/x', 'glm-b', 'misc/y', 'glm-a'], ['glm-b', 'glm-a', 'other/x', 'misc/y']]],
  ['all filtered → []', [['embedding-3'], []]],
  ['empty → []', [[], []]],
] as const, ([ids, want]) => { assert.deepEqual(chatModels(ids, ['glm']), want); });
test('chatModels: several family words', () => { assert.deepEqual(chatModels(['kimi-k2', 'x', 'moonshot-v1'], ['kimi', 'moonshot']), ['kimi-k2', 'moonshot-v1', 'x']); });
test('chatModels: family is optional', () => { assert.deepEqual(chatModels(['b', 'a']), ['b', 'a']); });
test('chatModels: family matching ignores case', () => { assert.deepEqual(chatModels(['GLM-Z', 'q'], ['glm']), ['GLM-Z', 'q']); });
/** KEY5 起 pickDefaultModel 收的是预设(family / freeModels / fallbackModels);没设 freeModels 的预设行为与从前相同。 */
const PLAIN = (fallback: readonly string[]): Pick<ProviderPreset, 'family' | 'freeModels' | 'fallbackModels'> => ({ family: [], freeModels: [], fallbackModels: fallback });
table('pickDefaultModel', [
  ['first of the list', [['m2', 'm1'], ['fallback-1'], 'm2']],
  ['empty list → first fallback', [[], ['fallback-1', 'fallback-2'], 'fallback-1']],
  ['nothing at all → empty', [[], [], '']],
] as const, ([models, fallback, want]) => { assert.equal(pickDefaultModel(models, PLAIN(fallback)), want); });

/* ================= 6. candidatesForKey ================= */

table('candidatesForKey', [
  ['zhipu shape → [zhipu-coding, zhipu]', [ZHIPU_KEY, ['zhipu-coding', 'zhipu']]],
  ['sk-or-v1- → [openrouter]', [OR_KEY, ['openrouter']]],
  ['sk- + 32 hex → [deepseek, qwen]', [HEX_KEY, ['deepseek', 'qwen']]],
  ['generic sk- key → the two broad shapes, kimi before openai', [GENERIC_KEY, ['kimi', 'openai']]],
  ['sk-proj- → [openai]', [PROJ_KEY, ['openai']]],
  ['demo marker + zhipu shape → [zhipu-coding, zhipu]', ['demo-ok-' + ZHIPU_KEY, ['zhipu-coding', 'zhipu']]],
  ['surrounding whitespace ignored', ['  ' + OR_KEY + '  ', ['openrouter']]],
  ['unrecognized: empty', ['', []]],
  ['unrecognized: not a key', ['hello', []]],
  ['unrecognized: too short', ['sk-abc', []]],
  ['unrecognized: demo marker with no shape', ['demo-auth-not-a-shape', []]],
] as const, ([key, want]) => { assert.deepEqual(candidatesForKey(key), want); });
test('demo key markers', () => {
  assert.deepEqual(DEMO_KEY_MARKERS, { ok: 'demo-ok-', auth: 'demo-auth-', down: 'demo-down-' });
});

/* ================= parseProbeInput ================= */

table('parseProbeInput', [
  ['https preset address', [{ baseUrl: 'https://api.deepseek.com/v1', apiKey: ' k ' }, { ok: true, baseUrl: 'https://api.deepseek.com/v1', apiKey: 'k' }]],
  ['http loopback', [{ baseUrl: 'http://127.0.0.1:5099/v1', apiKey: 'k' }, { ok: true, baseUrl: 'http://127.0.0.1:5099/v1', apiKey: 'k' }]],
  ['scheme and trailing slash normalized', [{ baseUrl: ' api.deepseek.com/v1/ ', apiKey: 'k' }, { ok: true, baseUrl: 'https://api.deepseek.com/v1', apiKey: 'k' }]],
  ['http external address → refused', [{ baseUrl: 'http://api.deepseek.com/v1', apiKey: 'k' }, { ok: false, code: 'BAD_REQUEST', error: 'address not allowed' }]],
  ['file: → refused', [{ baseUrl: 'file:///C:/x', apiKey: 'k' }, { ok: false, code: 'BAD_REQUEST', error: 'address not allowed' }]],
  ['empty address → refused', [{ baseUrl: '', apiKey: 'k' }, { ok: false, code: 'BAD_REQUEST', error: 'address not allowed' }]],
  ['empty key → refused', [{ baseUrl: 'https://api.deepseek.com/v1', apiKey: '  ' }, { ok: false, code: 'BAD_REQUEST', error: 'api key required' }]],
  ['non-object → refused', ['x', { ok: false, code: 'BAD_REQUEST', error: 'address not allowed' }]],
  /** KEY4:主进程这道守卫收到的地址少写了协议时先补协议再判 —— 本机地址补 http:// 之后可以探测(以前被补成 https://,必然连不上)。 */
  ['a local address without its scheme is completed to http and allowed', [{ baseUrl: '127.0.0.1:5099/v1', apiKey: 'k' }, { ok: true, baseUrl: 'http://127.0.0.1:5099/v1', apiKey: 'k' }]],
  ['localhost:port without its scheme', [{ baseUrl: 'localhost:11434/v1', apiKey: 'k' }, { ok: true, baseUrl: 'http://localhost:11434/v1', apiKey: 'k' }]],
  ['another address without its scheme is completed to https and allowed', [{ baseUrl: 'example.com:8443/v1', apiKey: 'k' }, { ok: true, baseUrl: 'https://example.com:8443/v1', apiKey: 'k' }]],
  ['ftp: → refused', [{ baseUrl: 'ftp://x/v1', apiKey: 'k' }, { ok: false, code: 'BAD_REQUEST', error: 'address not allowed' }]],
  ['http + an abbreviated IPv4 address → refused', [{ baseUrl: 'http://127.1/v1', apiKey: 'k' }, { ok: false, code: 'BAD_REQUEST', error: 'address not allowed' }]],
] as const, ([input, want]) => { assert.deepEqual(parseProbeInput(input), want); });

/* ================= 7. 状态机 ================= */

const OK = (models: string[]): ProbeResult => ({ ok: true, models });
const FAIL = (reason: 'auth' | 'network'): ProbeResult => ({ ok: false, reason });
const run = (...events: ProviderSetupEvent[]): ProviderSetupState => events.reduce(providerSetupReducer, INITIAL_PROVIDER_SETUP);
const started = (key: string, ...before: ProviderSetupEvent[]): ProviderSetupState => run(...before, { type: 'key', value: key }, { type: 'probe/start' });
const done = (key: string, pickedId: ProviderSetupState['pickedId'], ...results: Array<[ProviderSetupState['pickedId'], ProbeResult]>): ProviderSetupEvent =>
  ({ type: 'probe/done', key, pickedId, results: results.map(([id, result]) => ({ id: id ?? 'custom', result })) as ProbeResultFor[] });
const targetIds = (s: ProviderSetupState): string[] => (s.probe?.targets ?? []).map((t) => t.id);

test('reducer: a pasted key with no provider picked probes the shape candidates, in detect order', () => {
  const s = started(ZHIPU_KEY);
  assert.deepEqual(targetIds(s), ['zhipu-coding', 'zhipu']);
  assert.deepEqual(s.probe?.targets.map((t) => t.baseUrl), ['https://open.bigmodel.cn/api/coding/paas/v4', 'https://open.bigmodel.cn/api/paas/v4']);
  assert.equal(s.status.kind, 'checking');
});
test('reducer: a pasted key with a provider picked by hand probes that provider only (never auto-switches)', () => {
  // kimi chip + a zhipu-shaped key: still only kimi's address
  const s = started(ZHIPU_KEY, { type: 'pick', id: 'kimi' });
  assert.deepEqual(targetIds(s), ['kimi']);
  assert.deepEqual(s.probe?.targets.map((t) => t.baseUrl), ['https://api.moonshot.cn/v1']);
  const after = providerSetupReducer(s, done(ZHIPU_KEY, 'kimi', ['kimi', FAIL('auth')]));
  assert.equal(after.pickedId, 'kimi');
  assert.equal(after.status.kind, 'rejected');
});
test('reducer: picking a chip while the key box already has a key probes at once', () => {
  const s = run({ type: 'key', value: HEX_KEY }, { type: 'pick', id: 'qwen' });
  assert.deepEqual(targetIds(s), ['qwen']);
  assert.equal(s.status.kind, 'checking');
  assert.equal(s.name, 'Qwen');
  assert.equal(s.baseUrl, 'https://dashscope.aliyuncs.com/compatible-mode/v1');
});
test('reducer: picking a chip with an empty key box does not probe', () => {
  const s = run({ type: 'pick', id: 'kimi' });
  assert.equal(s.probe, null);
  assert.equal(s.status.kind, 'idle');
  assert.equal(providerInputOf(s), null);
});
test('reducer: auto detection picks the first success in detect order and selects that chip', () => {
  // both candidates answer; the standard address is listed first to show the choice follows the detect order, not the result order
  const s = providerSetupReducer(started(ZHIPU_KEY), done(ZHIPU_KEY, null, ['zhipu', OK(['glm-4'])], ['zhipu-coding', OK(['glm-5.4', 'glm-4.6v', 'embedding-3'])]));
  assert.equal(s.pickedId, 'zhipu-coding');
  assert.equal(s.name, 'Zhipu-GLM-Coding');
  assert.equal(s.baseUrl, 'https://open.bigmodel.cn/api/coding/paas/v4');
  assert.deepEqual(s.models, ['glm-5.4', 'glm-4.6v']);
  assert.equal(s.model, 'glm-5.4');
  assert.deepEqual(s.status, { kind: 'ok', subject: { kind: 'preset', id: 'zhipu-coding' }, count: 2 });
  assert.equal(s.probe, null);
});
test('reducer: a done event that covers only some candidates still settles on what came back', () => {
  const s = providerSetupReducer(started(ZHIPU_KEY), done(ZHIPU_KEY, null, ['zhipu', OK(['glm-4'])]));
  assert.equal(s.pickedId, 'zhipu');
  assert.equal(s.probe, null);
  assert.equal(s.status.kind, 'ok');
});
test('reducer: auto detection falls through to the next candidate in detect order when the first one rejects the key', () => {
  const s = providerSetupReducer(started(ZHIPU_KEY), done(ZHIPU_KEY, null, ['zhipu-coding', FAIL('auth')], ['zhipu', OK(['glm-4'])]));
  assert.equal(s.pickedId, 'zhipu');
  assert.deepEqual(s.models, ['glm-4']);
  assert.equal(s.status.kind, 'ok');
});
test('reducer: auto detection with every candidate failing asks for a provider instead of guessing', () => {
  const s = providerSetupReducer(started(ZHIPU_KEY), done(ZHIPU_KEY, null, ['zhipu-coding', FAIL('auth')], ['zhipu', FAIL('network')]));
  assert.equal(s.pickedId, null);
  assert.equal(s.probe, null);
  assert.deepEqual(s.status, { kind: 'unrecognized' });
  assert.deepEqual(s.models, []);
});
test('reducer: an unrecognized key with no provider picked says so and probes nothing', () => {
  const s = started('hello');
  assert.equal(s.probe, null);
  assert.deepEqual(s.status, { kind: 'unrecognized' });
});
test('reducer: custom with an empty address still detects by key shape', () => {
  const s = started(OR_KEY, { type: 'pick', id: 'custom' });
  assert.deepEqual(targetIds(s), ['openrouter']);
  const after = providerSetupReducer(s, done(OR_KEY, 'custom', ['openrouter', OK(['a/b', 'c/embedding'])]));
  assert.equal(after.pickedId, 'openrouter');
  assert.deepEqual(after.models, ['a/b']);
});
test('reducer: custom with an address probes that address only', () => {
  const s = run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'http://127.0.0.1:5099/v1/' }, { type: 'key', value: 'k' }, { type: 'probe/start' });
  assert.deepEqual(s.probe?.targets, [{ id: 'custom', baseUrl: 'http://127.0.0.1:5099/v1' }]);
  assert.equal(s.probe?.auto, false);
  const after = providerSetupReducer(s, done('k', 'custom', ['custom', OK(['local-chat', 'local-embedding'])]));
  assert.equal(after.pickedId, 'custom');
  assert.deepEqual(after.models, ['local-chat']);
  assert.equal(after.model, 'local-chat');
  assert.deepEqual(after.status, { kind: 'ok', subject: { kind: 'custom', host: '127.0.0.1:5099' }, count: 1 });
});
test('reducer: custom with an address the key may not be sent to does not probe and says which host', () => {
  const s = run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'http://192.168.1.5:8000/v1' }, { type: 'key', value: 'k' }, { type: 'probe/start' });
  assert.equal(s.probe, null);
  assert.deepEqual(s.status, { kind: 'unsafe', host: '192.168.1.5:8000' });
});
/** 拆不开的地址:探测这一侧本来就不发(密钥不许发过去),状态是「不安全」+ 空主机名 —— 界面据此换一句「接口地址看不懂」。 */
table('reducer: an address that cannot be read is unsafe to send the key to, and says so with an empty host', [
  ['not a url', 'not a url'],
  ['bare scheme', 'http://'],
  ['another scheme', 'ftp://x/v1'],
  ['a host that is not a host name', 'http://a..b/v1'],
] as const, (address) => {
  const s = started('k', { type: 'pick', id: 'custom' }, { type: 'baseUrl', value: address });
  assert.equal(s.probe, null, address);
  assert.deepEqual(s.status, { kind: 'unsafe', host: '' });
});
/**
 * KEY4:少写协议的地址按主机补协议 —— 本机地址补 http://,密钥可以发(本地模型服务都是 http);别的补 https://。
 * KEY3 时「host:port without a scheme」(localhost:11434/v1)那一行在上面的表里(「不安全」+ 空主机名):那是旧行为,本棒起认得出。
 */
table('reducer: an address written without its scheme is completed, and probed at the completed address', [
  ['127.0.0.1:port/v1', ['127.0.0.1:11434/v1', 'http://127.0.0.1:11434/v1']],
  ['localhost:port/v1', ['localhost:11434/v1', 'http://localhost:11434/v1']],
  ['[::1]:port/v1', ['[::1]:8080/v1', 'http://[::1]:8080/v1']],
  ['example.com:port/v1', ['example.com:8443/v1', 'https://example.com:8443/v1']],
  ['a LAN address with no scheme goes to https', ['192.168.1.5:8000/v1', 'https://192.168.1.5:8000/v1']],
] as const, ([address, completed]) => {
  const s = started('k', { type: 'pick', id: 'custom' }, { type: 'baseUrl', value: address });
  assert.deepEqual(s.probe?.targets, [{ id: 'custom', baseUrl: completed }], address);
  assert.equal(s.probe?.auto, false, address);
  assert.equal(s.status.kind, 'checking', address);
});
test('reducer: a probe result for a key that has since changed is dropped', () => {
  const s0 = started(ZHIPU_KEY);
  const changed = providerSetupReducer(s0, { type: 'key', value: HEX_KEY });
  assert.equal(changed.probe, null);
  const late = providerSetupReducer(changed, done(ZHIPU_KEY, null, ['zhipu-coding', OK(['glm-5.4'])]));
  assert.deepEqual(late, changed);
  assert.equal(late.pickedId, null);
  assert.equal(late.status.kind, 'idle');
});
test('reducer: a probe result for a provider that has since changed is dropped', () => {
  const s0 = started(ZHIPU_KEY);
  const changed = providerSetupReducer(s0, { type: 'pick', id: 'kimi' });
  const late = providerSetupReducer(changed, done(ZHIPU_KEY, null, ['zhipu-coding', OK(['glm-5.4'])]));
  assert.deepEqual(late, changed);
  assert.deepEqual(targetIds(late), ['kimi']);
});
test('reducer: a failed probe turns the model into a hand-editable field prefilled with the fallback', () => {
  const s = providerSetupReducer(started('demo-auth-x', { type: 'pick', id: 'zhipu-coding' }), done('demo-auth-x', 'zhipu-coding', ['zhipu-coding', FAIL('auth')]));
  assert.deepEqual(s.models, []);
  assert.equal(s.model, 'glm-5.4');
  assert.deepEqual(s.status, { kind: 'rejected', subject: { kind: 'preset', id: 'zhipu-coding' } });
  assert.deepEqual(providerInputOf(s), { name: 'Zhipu-GLM-Coding', baseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4', model: 'glm-5.4', apiKey: 'demo-auth-x' });
});
test('reducer: a failed probe on a preset without fallbacks leaves the model empty for the user to type', () => {
  const s = providerSetupReducer(started('some key that is long enough', { type: 'pick', id: 'kimi' }), done('some key that is long enough', 'kimi', ['kimi', FAIL('network')]));
  assert.equal(s.model, '');
  assert.deepEqual(s.status, { kind: 'unreachable', subject: { kind: 'preset', id: 'kimi' } });
  assert.equal(providerInputOf(s), null);
});
test('reducer: a failed probe does not overwrite a model the user typed', () => {
  const s = run({ type: 'pick', id: 'zhipu-coding' }, { type: 'key', value: 'demo-down-x' }, { type: 'model', value: 'glm-4.7' }, { type: 'probe/start' }, done('demo-down-x', 'zhipu-coding', ['zhipu-coding', FAIL('network')]));
  assert.equal(s.model, 'glm-4.7');
});
test('reducer: a later successful probe keeps a model the user chose when it is still in the list', () => {
  const s = run({ type: 'pick', id: 'deepseek' }, { type: 'key', value: 'k' }, { type: 'probe/start' },
    done('k', 'deepseek', ['deepseek', OK(['deepseek-v4-pro', 'deepseek-flash'])]), { type: 'model', value: 'deepseek-flash' },
    { type: 'probe/start' }, done('k', 'deepseek', ['deepseek', OK(['deepseek-v4-pro', 'deepseek-flash'])]));
  assert.equal(s.model, 'deepseek-flash');
});
test('reducer: an empty list from a successful probe falls back to the preset model', () => {
  const s = providerSetupReducer(started('k', { type: 'pick', id: 'zhipu' }), done('k', 'zhipu', ['zhipu', OK([])]));
  assert.deepEqual(s.models, []);
  // KEY5:智谱 GLM 的兜底是免费的 glm-4.7-flash(KEY1–4 时是 glm-5.4)
  assert.equal(s.model, 'glm-4.7-flash');
  assert.deepEqual(s.status, { kind: 'ok', subject: { kind: 'preset', id: 'zhipu' }, count: 0 });
});
test('reducer: custom name follows the address host in a form the kernel accepts, until the user edits it', () => {
  const typed = run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'http://127.0.0.1:5099/v1' });
  assert.equal(typed.name, '127-0-0-1-5099');
  const edited = run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'http://127.0.0.1:5099/v1' }, { type: 'name', value: 'my-local' }, { type: 'baseUrl', value: 'http://127.0.0.1:5098/v1' });
  assert.equal(edited.name, 'my-local');
  const cleared = run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'http://127.0.0.1:5099/v1' }, { type: 'name', value: 'my-local' }, { type: 'name', value: '' }, { type: 'baseUrl', value: 'http://127.0.0.1:5098/v1' });
  assert.equal(cleared.name, '127-0-0-1-5098');
});
test('reducer: a name the user typed is kept exactly, not put through the transliteration', () => {
  // 首尾的「-」内核收得下,但转写会把它去掉:只有这样的名称才分得清「原样保留」与「也转写一遍」
  const edited = run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'http://127.0.0.1:5099/v1' }, { type: 'name', value: '-my-local-' }, { type: 'baseUrl', value: 'http://127.0.0.1:5098/v1' });
  assert.equal(edited.name, '-my-local-');
});
/** 选「自定义」后把地址整个填进去,名称框的自动名称(用户没改过名称)。 */
const autoNameFor = (address: string): string => run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: address }).name;
/** 地址一个字一个字敲进去,名称框沿途的自动名称。 */
const autoNamesWhileTyping = (address: string): string[] =>
  Array.from({ length: address.length }, (_, i) => autoNameFor(address.slice(0, i + 1)));
test('reducer: the automatic name while the address is typed up to http:// (empty where there is no host yet, never custom)', () => {
  assert.deepEqual(autoNamesWhileTyping('http://'), ['h', 'ht', 'htt', 'http', '', '', '']);
});
test('reducer: the automatic name while "not a url" is typed (empty from the first space on, never custom)', () => {
  assert.deepEqual(autoNamesWhileTyping('not a url'), ['n', 'no', 'not', 'not', '', '', '', '', '']);
});
/** KEY4:「host:port without a scheme」(localhost:11434/v1)那一行移到下面「仍是主机名的转写」两张表里 —— 本棒起少写协议的地址认得出主机名。 */
table('reducer: the automatic name is empty while the address has no host in it', [
  ['http:', 'http:'],
  ['http:/', 'http:/'],
  ['http://', 'http://'],
  ['https://', 'https://'],
  ['a host that is not a host: an unclosed bracket', 'http://['],
  ['not a url', 'not a url'],
  ['another scheme', 'ftp://x/v1'],
  ['a host that is not a host name', 'http://a..b/v1'],
] as const, (address) => { assert.equal(autoNameFor(address), '', address); });
/** 地址解析得出主机名时,自动名称仍是主机名的转写(providerNameOfHost 原来的结果)。 */
table('reducer: the automatic name is still the rewritten host once the address has one', [
  ['right after the scheme', 'http://1'],
  ['ipv4 with port', 'http://127.0.0.1:5099/v1'],
  ['domain', 'https://api.example.com/v1'],
  ['localhost', 'http://localhost:11434/v1'],
  ['ipv6 loopback', 'http://[::1]:8080/v1'],
  ['no scheme', 'api.example.com/v1'],
  ['host:port without a scheme', 'localhost:11434/v1'],
  ['ipv4 with port, no scheme', '127.0.0.1:5099/v1'],
] as const, (address) => {
  const host = hostOf(normalizeBaseUrl(address));
  assert.notEqual(host, '', address);
  assert.equal(autoNameFor(address), providerNameOfHost(host));
});
/** KEY4:少写协议的本机地址,自动名称是主机名的转写 —— 期望值写死,不经 providerNameOfHost 推。 */
table('reducer: the automatic name of an address written without its scheme is its host rewritten for the kernel', [
  ['localhost:11434/v1', ['localhost:11434/v1', 'localhost-11434']],
  ['127.0.0.1:5099/v1', ['127.0.0.1:5099/v1', '127-0-0-1-5099']],
  ['LOCALHOST:11434/v1', ['LOCALHOST:11434/v1', 'localhost-11434']],
  ['[::1]:8080/v1', ['[::1]:8080/v1', '1-8080']],
] as const, ([address, want]) => { assert.equal(autoNameFor(address), want, address); });
test('reducer: a name the user typed is kept even when the address has no host in it (and the form still cannot be saved)', () => {
  const s = run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'http://127.0.0.1:5099/v1' }, { type: 'name', value: 'my_local' }, { type: 'baseUrl', value: 'not a url' });
  assert.equal(s.name, 'my_local');
  assert.equal(s.nameEdited, true);
  assert.equal(providerInputOf(s), null);
});
/** 「选自定义 → 填地址 → 填密钥(探测认出两个模型)」走完之后的表单状态。 */
const customProbed = (address: string): ProviderSetupState => run(
  { type: 'pick', id: 'custom' }, { type: 'baseUrl', value: address }, { type: 'key', value: 'k' }, { type: 'probe/start' },
  done('k', 'custom', ['custom', OK(['local-chat', 'local-vision'])]),
);
table('reducer: custom provider name is the address host rewritten for the kernel', [
  ['http://127.0.0.1:5099/v1', ['http://127.0.0.1:5099/v1', '127-0-0-1-5099']],
  ['https://api.example.com/v1', ['https://api.example.com/v1', 'api-example-com']],
  ['http://localhost:11434/v1', ['http://localhost:11434/v1', 'localhost-11434']],
  ['http://[::1]:8080/v1', ['http://[::1]:8080/v1', '1-8080']],
] as const, ([address, want]) => {
  assert.deepEqual(providerInputOf(customProbed(address)), { name: want, baseUrl: address, model: 'local-chat', apiKey: 'k' });
});
table('reducer: after custom → address → key, the name matches the kernel provider-name rule', [
  ['ipv4 with port', 'http://127.0.0.1:5099/v1'],
  ['domain', 'https://api.example.com/v1'],
  ['localhost', 'http://localhost:11434/v1'],
  ['ipv6 loopback', 'http://[::1]:8080/v1'],
] as const, (address) => {
  const input = providerInputOf(customProbed(address));
  assert.ok(input !== null, `${address}: the form cannot be saved`);
  assert.match(input.name, KERNEL_PROVIDER_NAME);
});
/** 选一家预设、粘贴密钥、探测认出模型之后的表单状态。 */
const presetProbed = (id: ProviderId): ProviderSetupState =>
  providerSetupReducer(started('k', { type: 'pick', id }), done('k', id, [id, OK(['m'])]));
/** 表单现在只放行内核规矩内的名称:十家预设(KEY5 起多了魔搭、硅基流动)各走一遍,哪一家的名称存不了这里直接点名。 */
table('reducer: after picking a preset and pasting a key, the form can be saved under the preset name', [
  ['zhipu', 'zhipu'], ['modelscope', 'modelscope'], ['siliconflow', 'siliconflow'], ['zhipu-coding', 'zhipu-coding'],
  ['deepseek', 'deepseek'], ['kimi', 'kimi'],
  ['qwen', 'qwen'], ['doubao', 'doubao'], ['openai', 'openai'], ['openrouter', 'openrouter'],
] as const, (id) => {
  const input = providerInputOf(presetProbed(id));
  assert.ok(input !== null, `${id}: the form cannot be saved`);
  assert.equal(input.name, presetOf(id)?.name);
  assert.equal(providerNameAccepted(input.name), true);
});
test('reducer: switching chips drops the previous list and takes the new preset name and address', () => {
  const s = run({ type: 'pick', id: 'deepseek' }, { type: 'key', value: 'k' }, done('k', 'deepseek', ['deepseek', OK(['deepseek-flash'])]), { type: 'pick', id: 'kimi' });
  assert.deepEqual(s.models, []);
  assert.equal(s.model, '');
  assert.equal(s.name, 'Kimi');
  assert.equal(s.baseUrl, 'https://api.moonshot.cn/v1');
  assert.deepEqual(targetIds(s), ['kimi']);
});
test('reducer: a second probe/start while one is running is a no-op', () => {
  const s0 = started(ZHIPU_KEY);
  assert.equal(providerSetupReducer(s0, { type: 'probe/start' }), s0);
});
test('reducer: probe/start with an empty key does nothing', () => {
  const s = run({ type: 'pick', id: 'kimi' }, { type: 'probe/start' });
  assert.equal(s.probe, null);
  assert.equal(s.status.kind, 'idle');
});
test('reducer: the key is trimmed', () => {
  assert.equal(run({ type: 'key', value: '  abc  ' }).apiKey, 'abc');
});
test('reducer: reset returns to the initial state', () => {
  const s = run({ type: 'pick', id: 'kimi' }, { type: 'key', value: HEX_KEY }, { type: 'reset' });
  assert.equal(s, INITIAL_PROVIDER_SETUP);
});
table('providerInputOf', [
  ['needs name, address and model', [run({ type: 'key', value: 'k' }), null]],
  ['custom needs a model', [run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'example.invalid/v1' }), null]],
  ['custom: host rewritten for the kernel, normalized address', [run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'example.invalid/v1/' }, { type: 'model', value: ' m ' }), { name: 'example-invalid', baseUrl: 'https://example.invalid/v1', model: 'm', apiKey: '' }]],
  ['empty key stays empty (keeps the stored key)', [run({ type: 'pick', id: 'openai' }, { type: 'model', value: 'gpt-x' }), { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-x', apiKey: '' }]],
] as const, ([state, want]) => { assert.deepEqual(providerInputOf(state as ProviderSetupState), want); });

const GOOD_ADDRESS = 'http://127.0.0.1:5099/v1';
const KEY = 'local-' + 'k'.repeat(20);
/** 选「自定义」、填好地址(名称自动取主机名)、手填模型:除了密钥哪样都齐的表单。 */
const customReady = (): ProviderSetupState => run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: GOOD_ADDRESS }, { type: 'model', value: 'local-chat' });
/** 用户手填一个合规的名称,然后把接口地址换成指定的那一个,再手填模型、密钥。 */
const typedAround = (address: string): ProviderSetupState =>
  run({ type: 'pick', id: 'custom' }, { type: 'name', value: 'my_local' }, { type: 'baseUrl', value: address }, { type: 'model', value: 'local-chat' }, { type: 'key', value: KEY });

/** 手填的名称内核收不下:存不了;名称改回去,又是原来那个对象。 */
table('providerInputOf: a name the kernel rejects keeps the form from being saved until it is fixed', [
  ['space', 'my local'], ['dot', 'my.local'],
] as const, (bad) => {
  const ready = customReady();
  const want = providerInputOf(ready);
  assert.deepEqual(want, { name: '127-0-0-1-5099', baseUrl: GOOD_ADDRESS, model: 'local-chat', apiKey: '' });
  const rejected = providerSetupReducer(ready, { type: 'name', value: bad });
  assert.equal(rejected.name, bad);
  assert.equal(providerInputOf(rejected), null, bad);
  const fixed = providerSetupReducer(rejected, { type: 'name', value: '127-0-0-1-5099' });
  assert.deepEqual(providerInputOf(fixed), want);
});
/**
 * 地址拆不开:存不了;地址改对之后回对象。名称是用户手填的、合规的 ——只有这样才分得清
 * 「名称那道」与「主机名那道」(自动名称在这种地址下本来就是空的,单看那种表单测不到主机名这一道)。
 * KEY4:协议不是 http / https 的(ftp://x/v1)解析得出主机名、以前表单放行、点了保存才被内核拒;现在这一道就拦下。
 */
table('providerInputOf: an address that cannot be read keeps the form from being saved until it is fixed', [
  ['not a url', 'not a url'], ['bare scheme', 'http://'], ['another scheme', 'ftp://x/v1'], ['a host that is not a host name', 'http://a..b/v1'],
] as const, (address) => {
  const typed = typedAround(address);
  assert.equal(typed.name, 'my_local');
  assert.equal(providerInputOf(typed), null, address);
  const fixed = providerSetupReducer(typed, { type: 'baseUrl', value: GOOD_ADDRESS });
  assert.deepEqual(providerInputOf(fixed), { name: 'my_local', baseUrl: GOOD_ADDRESS, model: 'local-chat', apiKey: KEY });
});
/** KEY2 之后这种表单变得可保存(自动名称落成 custom):模型、密钥手填也存不了了。 */
table('providerInputOf: an address that cannot be read, model and key typed by hand (automatic name)', [
  ['not a url', 'not a url'], ['bare scheme', 'http://'], ['another scheme', 'ftp://x/v1'], ['a host that is not a host name', 'http://a..b/v1'],
] as const, (address) => {
  const s = run({ type: 'pick', id: 'custom' }, { type: 'baseUrl', value: address }, { type: 'model', value: 'local-chat' }, { type: 'key', value: KEY });
  assert.equal(s.name, '');
  assert.equal(providerInputOf(s), null, address);
  const fixed = providerSetupReducer(s, { type: 'baseUrl', value: GOOD_ADDRESS });
  assert.deepEqual(providerInputOf(fixed), { name: '127-0-0-1-5099', baseUrl: GOOD_ADDRESS, model: 'local-chat', apiKey: KEY });
});
/**
 * KEY4:少写协议的地址补上协议之后是能保存的,写进内核的是补过的地址(本机地址补 http://)。
 * 「host:port without a scheme」(localhost:11434/v1)在 KEY3 时在上面两张「存不了」的表里:那是旧行为。
 */
table('providerInputOf: an address written without its scheme gets one, and the form can be saved', [
  ['127.0.0.1:5099/v1, name typed by hand', ['my_local', '127.0.0.1:5099/v1', { name: 'my_local', baseUrl: 'http://127.0.0.1:5099/v1', model: 'local-chat', apiKey: KEY }]],
  ['127.0.0.1:5099/v1, automatic name', ['', '127.0.0.1:5099/v1', { name: '127-0-0-1-5099', baseUrl: 'http://127.0.0.1:5099/v1', model: 'local-chat', apiKey: KEY }]],
  ['localhost:11434/v1, automatic name', ['', 'localhost:11434/v1', { name: 'localhost-11434', baseUrl: 'http://localhost:11434/v1', model: 'local-chat', apiKey: KEY }]],
  ['[::1]:8080/v1, automatic name', ['', '[::1]:8080/v1', { name: '1-8080', baseUrl: 'http://[::1]:8080/v1', model: 'local-chat', apiKey: KEY }]],
  ['example.com:8443/v1, automatic name', ['', 'example.com:8443/v1', { name: 'example-com-8443', baseUrl: 'https://example.com:8443/v1', model: 'local-chat', apiKey: KEY }]],
] as const, ([typedName, address, want]) => {
  const name: ProviderSetupEvent[] = typedName === '' ? [] : [{ type: 'name', value: typedName }];
  const s = run({ type: 'pick', id: 'custom' }, ...name, { type: 'baseUrl', value: address }, { type: 'model', value: 'local-chat' }, { type: 'key', value: KEY });
  assert.equal(s.name, want.name, address);
  assert.deepEqual(providerInputOf(s), want, address);
});
