// LOC-F2a 回归: 对话模型可用性判定 + 保存 Provider 后的选用流程(Windows scripts/__tests__/model-route.test.mjs 12 例的深开鸿对应)。
// 纯逻辑: 不起界面、不连内核; api 用假的替身(记下调用的路径与请求体、按需返回回执或抛异常)。
// 另有一条「绑定」测试: tests/model-route.ts 必须与 entry 源码 model/ModelRoute.ets 的函数文本一字不差(宿主机跑; 设备上没有 tsx)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  hasChatModel, shouldSelectAfterSave, needsModelSetup, isModelSetupError, saveProviderThenSelect, providerSavedHint,
  ApiError, ApiLike, ModelReq, ProviderUpsertReq, ProviderInput, SaveResult, SavedHintStrings,
} from './model-route.ts';

/** 2026-12-09 深开鸿虚拟机本地内核上实测到的原文(Windows 代码路径相同)。 */
const LIVE_ERROR = 'Error: provider: failed after 6 attempts (): Error: fetch failed invalid URL: TypeError: Invalid URL - the provider endpoint was unreachable (network/DNS)';

const EMPTY_MODELS = ['', '   '];
const NAMED_MODELS = ['fake-m', '  deepseek-chat  '];

test('hasChatModel:/api/state 的 model 为空串 / 空白 = 没有可用的对话模型;非空 = 有', () => {
  for (const m of EMPTY_MODELS) assert.equal(hasChatModel(m), false, `model=${JSON.stringify(m)} 应判为没有`);
  for (const m of NAMED_MODELS) assert.equal(hasChatModel(m), true, `model=${JSON.stringify(m)} 应判为有`);
});

test('shouldSelectAfterSave:保存 Provider 后只在当前没有可用对话模型时选用它;已有模型时不动用户的选择', () => {
  for (const m of EMPTY_MODELS) assert.equal(shouldSelectAfterSave(m), true, `model=${JSON.stringify(m)} 应选用`);
  for (const m of NAMED_MODELS) assert.equal(shouldSelectAfterSave(m), false, `model=${JSON.stringify(m)} 不应改动`);
});

test('needsModelSetup:还没从内核读到 model 时不拦不提示;读到且为空才提示去配置', () => {
  assert.equal(needsModelSetup(false, ''), false, '内核未就绪 / 未读到:不算没配置');
  assert.equal(needsModelSetup(false, 'x'), false);
  assert.equal(needsModelSetup(true, ''), true, '读到空 model = 还没有配置模型服务');
  assert.equal(needsModelSetup(true, '   '), true);
  assert.equal(needsModelSetup(true, 'x'), false);
});

test('isModelSetupError:实测原文与内核的「地址无效 / 端点不可达」措辞算模型没配置好;密钥、限流、工具错误都不算', () => {
  const yes = [
    LIVE_ERROR, LIVE_ERROR.replace(/^Error: /, ''),
    'Error: provider: fetch failed invalid URL: TypeError: Invalid URL',
    'provider: failed after 6 attempts (https://x/v1): fetch failed - the provider endpoint was unreachable (network/DNS)',
  ];
  for (const m of yes) assert.equal(isModelSetupError(m), true, `应判为模型没配置好:${m}`);
  const no = [
    'provider: failed after 6 attempts (https://api.example.com/v4): HTTP 401 (unauthorized): {"error":"invalid api key"}',
    'provider: failed after 6 attempts (https://api.example.com/v4): HTTP 402 (payment required): balance exhausted',
    'provider: failed after 6 attempts: HTTP 429 (rate limited): limit resets at 16:06',
    'provider: failed after 6 attempts: HTTP 500 (internal server error)',
    'EACCES: permission denied, open C/demo/out.txt',
    'web_fetch: Invalid URL: nope', // 与 provider 无关的 Invalid URL(工具自己的地址)不算
    '',
  ];
  for (const m of no) assert.equal(isModelSetupError(m), false, `不应判为模型没配置好:${m}`);
});

/** 记录调用顺序的 api 替身: save / state / set 是三步各自的回执(函数 → 抛异常;否则 → 返回该回执)。 */
interface FakeOpts { save?: object; state?: object; set?: object }
function fakeApi(o: FakeOpts = {}): ApiLike & { calls: (string | object)[][] } {
  const calls: (string | object)[][] = [];
  const reply = async (path: string, body: object | null, r: object | undefined): Promise<object> => {
    calls.push(body === null ? [path] : [path, body]);
    if (typeof r === 'function') { throw (r as () => Error)(); }
    if (path === '/api/state') { return r ?? { model: '', chatProvider: '' }; }
    return r ?? { ok: true };
  };
  const api: ApiLike & { calls: (string | object)[][] } = {
    calls,
    getJson: <T>(_path: string): Promise<T> => reply('/api/state', null, o.state) as Promise<T>,
    postJson: <T>(path: string, body: object | null): Promise<T> => reply(path, body, path === '/api/providers' ? o.save : o.set) as Promise<T>,
  };
  return api;
}
const FORM: ProviderInput = { name: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: 'sk-test-0000' };
const kinds = (b: { calls: (string | object)[][] }): string[] => b.calls.map((c) => c[0] as string);
const INPUT_NOKEY: ProviderInput = { name: '  zhipu  ', baseUrl: FORM.baseUrl, model: 'glm-5', apiKey: '' };

test('saveProviderThenSelect:保存失败 → 原样返回错误,不读状态、不选用', async () => {
  const b = fakeApi({ save: { error: 'baseUrl must start with http:// or https://', code: 'BAD_REQUEST' } });
  const r: SaveResult = await saveProviderThenSelect(b, FORM);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'baseUrl must start with http:// or https://');
  assert.equal(r.selected, false);
  assert.equal(r.selectError, '');
  assert.deepEqual(kinds(b), ['/api/providers']);
});

test('saveProviderThenSelect:保存抛异常(HTTP 400)→ 错误 = HTTP 状态: 原文', async () => {
  const b = fakeApi({ save: (() => { throw new ApiError(400, 'baseUrl must start with http:// or https://'); }) as unknown as object });
  const r = await saveProviderThenSelect(b, FORM);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'HTTP 400: baseUrl must start with http:// or https://');
  assert.deepEqual(kinds(b), ['/api/providers']);
});

test('saveProviderThenSelect:回执 ok 不为 true 且没有 error → 错误取 code;两者都没有 = unknown', async () => {
  const b = fakeApi({ save: { code: 'BAD_REQUEST' } });
  assert.equal((await saveProviderThenSelect(b, FORM)).error, 'BAD_REQUEST');
  const b2 = fakeApi({ save: {} });
  assert.equal((await saveProviderThenSelect(b2, FORM)).error, 'unknown');
});

test('saveProviderThenSelect:全新环境(当前没有可用模型)→ 保存 → 读状态 → 选用刚保存的这个,顺序固定', async () => {
  const b = fakeApi({ state: { providers: [{ name: 'deepseek', model: 'deepseek-chat', baseUrl: FORM.baseUrl, hasKey: true }], model: '', chatProvider: '' }, set: { ok: true, model: 'deepseek-chat' } });
  const r = await saveProviderThenSelect(b, FORM);
  assert.equal(r.ok, true);
  assert.equal(r.name, 'deepseek');
  assert.equal(r.model, 'deepseek-chat');
  assert.equal(r.selected, true);
  assert.equal(r.selectError, '');
  const wantBody: ProviderUpsertReq = { name: 'deepseek', baseUrl: FORM.baseUrl, model: 'deepseek-chat', apiKey: 'sk-test-0000' };
  const wantReq: ModelReq = { name: 'deepseek' };
  assert.deepEqual(b.calls, [['/api/providers', wantBody], ['/api/state'], ['/api/model', wantReq]]);
});

test('saveProviderThenSelect:已有可用模型 → 只保存,不调 /api/model,当前模型原样带回', async () => {
  const b = fakeApi({ state: { providers: [], model: 'gpt-x', chatProvider: 'openai' } });
  const r = await saveProviderThenSelect(b, FORM);
  assert.equal(r.ok, true);
  assert.equal(r.name, 'deepseek');
  assert.equal(r.model, 'gpt-x');
  assert.equal(r.selected, false);
  assert.equal(r.selectError, '');
  assert.deepEqual(kinds(b), ['/api/providers', '/api/state']);
});

test('saveProviderThenSelect:该选用但 /api/model 拒绝 → Provider 算已保存,带上没选上的原因', async () => {
  const b = fakeApi({ set: { error: 'unknown provider "deepseek"', code: 'BAD_REQUEST' } });
  const r = await saveProviderThenSelect(b, FORM);
  assert.equal(r.ok, true);
  assert.equal(r.name, 'deepseek');
  assert.equal(r.model, '');
  assert.equal(r.selected, false);
  assert.equal(r.selectError, 'unknown provider "deepseek"');
  assert.deepEqual(kinds(b), ['/api/providers', '/api/state', '/api/model']);
});

test('saveProviderThenSelect:保存后读不到状态(getJson 抛异常)→ 无法确认是否已有模型,不擅自改动路由', async () => {
  const b = fakeApi({ state: (() => { throw new ApiError(503, 'kernel busy'); }) as unknown as object });
  const r = await saveProviderThenSelect(b, FORM);
  assert.equal(r.ok, true);
  assert.equal(r.selected, false);
  assert.equal(r.selectError, 'HTTP 503: kernel busy');
  assert.deepEqual(kinds(b), ['/api/providers', '/api/state']);
});

test('saveProviderThenSelect:空密钥不上传(保留已存密钥);名字两端空白按内核保存后的名字选用', async () => {
  const noKey = fakeApi({ set: { ok: true, model: 'glm-5' } });
  await saveProviderThenSelect(noKey, INPUT_NOKEY);
  const wantBody: ProviderUpsertReq = { name: 'zhipu', baseUrl: FORM.baseUrl, model: 'glm-5' };
  const wantReq: ModelReq = { name: 'zhipu' };
  assert.deepEqual(noKey.calls, [['/api/providers', wantBody], ['/api/state'], ['/api/model', wantReq]]);
  const bridgeless = await saveProviderThenSelect(null, FORM);
  assert.equal(bridgeless.ok, false);
  assert.equal(bridgeless.error, 'api unavailable');
  assert.equal(bridgeless.selected, false);
});

const S: SavedHintStrings = { savedAndSelected: '已保存并选用 {n}', saved: '已保存 {n}(密钥已写入 runtime,不回显)', modelKept: '当前模型保持不变', savedSelectFailed: '已保存 {n},但选用失败:{e}。可在顶栏的模型菜单里手动选择' };

test('providerSavedHint:选用 / 保持原模型 / 没选上 三种结果各说各的,都点名 Provider;选用的那句就是「已保存并选用 <名字>」', () => {
  assert.equal(providerSavedHint({ ok: true, error: '', name: 'deepseek', model: 'deepseek-chat', selected: true, selectError: '' }, S), '已保存并选用 deepseek');
  assert.equal(providerSavedHint({ ok: true, error: '', name: 'deepseek', model: 'gpt-x', selected: false, selectError: '' }, S), '已保存 deepseek(密钥已写入 runtime,不回显) · 当前模型保持不变');
  assert.equal(providerSavedHint({ ok: true, error: '', name: 'deepseek', model: '', selected: false, selectError: 'boom' }, S), '已保存 deepseek,但选用失败:boom。可在顶栏的模型菜单里手动选择');
  const rs: SaveResult[] = [
    { ok: true, error: '', name: 'deepseek', model: 'deepseek-chat', selected: true, selectError: '' },
    { ok: true, error: '', name: 'deepseek', model: 'gpt-x', selected: false, selectError: '' },
    { ok: true, error: '', name: 'deepseek', model: '', selected: false, selectError: 'boom' },
  ];
  for (const r of rs) {
    assert.ok(providerSavedHint(r, S).includes('deepseek'), `结果没点名 Provider: ${providerSavedHint(r, S)}`);
  }
});

test('I18n.ets:模型服务的提示文案 zh / en 都有,两种语言各写各的(本棒不包含错误卡 §5.4 的键)', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'entry', 'src', 'main', 'ets', 'model', 'I18n.ets'), 'utf8');
  const has = (k: string, v: string): boolean => src.includes("'" + k + "': '" + v + "'");
  const zh: [string, string][] = [
    ['tb.modelUnset', '未选择模型'], ['comp.noModel', '还没有配置模型服务'], ['comp.goSetup', '去配置'],
    ['set.savedAndSelected', '已保存并选用 {n}'], ['set.modelKept', '当前模型保持不变'],
    ['set.savedSelectFailed', '已保存 {n},但选用失败:{e}。可在顶栏的模型菜单里手动选择'],
  ];
  const en: [string, string][] = [
    ['tb.modelUnset', 'No model selected'], ['comp.noModel', 'No model service configured yet'], ['comp.goSetup', 'Set up'],
    ['set.savedAndSelected', 'Saved and selected {n}'], ['set.modelKept', 'The current model is unchanged'],
    ['set.savedSelectFailed', 'Saved {n}, but it could not be selected: {e}. Pick it from the model menu in the toolbar'],
  ];
  for (const [k, v] of zh) assert.ok(has(k, v), 'zh 缺 / 不符: ' + k);
  for (const [k, v] of en) assert.ok(has(k, v), 'en 缺 / 不符: ' + k);
  for (const [k] of zh) assert.notEqual(zh.find((p) => p[0] === k)?.[1], en.find((p) => p[0] === k)?.[1], k + ' 中英是同一份文案');
});

// ---- 绑定: tests/model-route.ts 与 entry 源码 model/ModelRoute.ets 的函数文本一字不差 ----
const here = dirname(fileURLToPath(import.meta.url));
const read = (...p: string[]): string => readFileSync(join(here, ...p), 'utf8').replace(/\r\n/g, '\n');

/** 函数文本: 从以 export async function <名>( / export function <名>( / function <名>( 开头的那一行起, 到之后第一行恰好是 } 为止 */
function fnText(src: string, name: string): string {
  const lines = src.split('\n');
  const heads = ['export async function ' + name + '(', 'export function ' + name + '(', 'function ' + name + '('];
  const start = lines.findIndex((l) => heads.some((h) => l.startsWith(h)));
  assert.ok(start >= 0, '找不到函数 ' + name);
  const end = lines.findIndex((l, i) => i > start && l === '}');
  assert.ok(end > start, '函数 ' + name + ' 没有收尾的 }');
  return lines.slice(start, end + 1).join('\n');
}

test('绑定:tests/model-route.ts 与 entry 的 model/ModelRoute.ets 九个函数的文本一字不差', () => {
  const a = read('model-route.ts');
  const b = read('..', 'entry', 'src', 'main', 'ets', 'model', 'ModelRoute.ets');
  const names = ['hasChatModel', 'shouldSelectAfterSave', 'needsModelSetup', 'isModelSetupError', 'errorText', 'exceptionText', 'result', 'saveProviderThenSelect', 'providerSavedHint'];
  for (const n of names) {
    const ta = fnText(a, n);
    const tb = fnText(b, n);
    assert.ok(ta.length > 0, n + ' 在 tests/model-route.ts 里是空的');
    assert.equal(ta, tb, n + ' 的函数文本两边不一致(改了 ModelRoute.ets 就要同步改 tests/model-route.ts)');
  }
  // 三个 interface 也逐字相同(去首尾空白后比较)
  for (const n of ['ProviderInput', 'SaveResult', 'SavedHintStrings']) {
    const pick = (src: string): string => {
      const lines = src.split('\n');
      const start = lines.findIndex((l) => l === 'export interface ' + n + ' {');
      assert.ok(start >= 0, '找不到 interface ' + n);
      const end = lines.findIndex((l, i) => i > start && l === '}');
      return lines.slice(start, end + 1).join('\n');
    };
    assert.equal(pick(a), pick(b), n + ' 的 interface 文本两边不一致');
  }
});
