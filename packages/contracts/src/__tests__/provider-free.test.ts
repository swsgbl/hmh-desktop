/**
 * KEY5 · 免费开始:卡片的顺序、默认模型的三段挑法、免费判定、状态行里「(免费)」的判定,以及状态机里「选了免费卡片」。
 * 样例密钥在运行时用不是凭据的零件拼;不连任何服务商。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FREE_CARD_ORDER, PROVIDER_PRESETS, INITIAL_PROVIDER_SETUP, defaultModelIsFree, freePresets, isFreeModel, pickDefaultModel, presetOf, providerInputOf, providerSetupReducer,
  type ProbeResult, type ProbeResultFor, type ProviderId, type ProviderPreset, type ProviderSetupEvent, type ProviderSetupState,
} from '../index.ts';

/** 表驱动:一行一条测试,红了能直接看出是哪一行。 */
function table<T>(title: string, rows: ReadonlyArray<readonly [string, T]>, run: (input: T) => void): void {
  for (const [name, input] of rows) test(`${title}:${name}`, () => { run(input); });
}
const preset = (id: ProviderId): ProviderPreset => { const p = presetOf(id); assert.ok(p !== undefined, `${id} is not in the table`); return p; };

/* ================= 1. 卡片 ================= */

test('freePresets: the four cards, in this order', () => {
  assert.deepEqual(freePresets().map((p) => p.id), ['zhipu', 'modelscope', 'siliconflow', 'openrouter']);
});
test('FREE_CARD_ORDER: pinned, and not derived from the order of the table', () => {
  assert.deepEqual(FREE_CARD_ORDER, ['zhipu', 'modelscope', 'siliconflow', 'openrouter']);
  // openrouter 在表里排最后、通义千问也标了免费却不在卡片里:卡片顺序只可能来自这个常量
  assert.notDeepEqual(PROVIDER_PRESETS.filter((p) => p.free === true).map((p) => p.id), FREE_CARD_ORDER);
});
table('free card', [
  ['1', ['zhipu', '智谱 GLM', 'Zhipu GLM', 'GLM-4.7-Flash 等模型长期免费', 'GLM-4.7-Flash and other models are free']],
  ['2', ['modelscope', '魔搭', 'ModelScope', '上百个模型免费调用,有每日额度', 'Over a hundred models, free within a daily quota']],
  ['3', ['siliconflow', '硅基流动', 'SiliconFlow', '部分小模型免费', 'Some small models are free']],
  ['4', ['openrouter', 'OpenRouter', 'OpenRouter', '带 :free 后缀的模型免费', 'Models with a :free suffix are free']],
] as const, ([id, zh, en, noteZh, noteEn]) => {
  const p = preset(id);
  assert.deepEqual([p.id, p.free, p.labelZh, p.labelEn, p.freeNoteZh, p.freeNoteEn], [id, true, zh, en, noteZh, noteEn]);
});
test('freePresets: returns the table rows themselves (the same objects the form reads the address and the key page from)', () => {
  for (const p of freePresets()) assert.equal(p, presetOf(p.id));
});

/* ================= 2. pickDefaultModel:先免费 → 再列表第一个 → 最后兜底 ================= */

table('pickDefaultModel', [
  // 说明 K5 第 3 条点名的四行
  ['zhipu: the free flash model is picked over the paid one listed first', [() => preset('zhipu'), ['glm-5.4', 'glm-4.7-flash', 'glm-4.5-flash'], 'glm-4.7-flash']],
  ['modelscope: GLM-5.2 is not in the list, the next free one is Qwen3.8-27B', [() => preset('modelscope'), ['Qwen/Qwen3.5-397B-A17B', 'Qwen/Qwen3.8-27B', 'moonshotai/Kimi-K3.1-Pro'], 'Qwen/Qwen3.8-27B']],
  ['openrouter: the first id ending with :free', [() => preset('openrouter'), ['a', 'b:free'], 'b:free']],
  ['a preset without freeModels: the first of the list, as before', [() => preset('deepseek'), ['deepseek-v4-pro', 'deepseek-flash'], 'deepseek-v4-pro']],
  ['empty list → the first fallback', [() => preset('zhipu'), [], 'glm-4.7-flash']],
  ['empty list, no fallback → empty', [() => preset('openrouter'), [], '']],
  // 补充(说明没点名;每条一个输入)
  ['freeModels order wins over list order', [() => preset('siliconflow'), ['tencent/Hunyuan-MT-7B', 'THUDM/GLM-Z1-9B-0414'], 'THUDM/GLM-Z1-9B-0414']],
  ['the second free rule is used when the first is not in the list', [() => preset('zhipu'), ['glm-4.5-flash'], 'glm-4.5-flash']],
  ['ids are compared without case', [() => preset('zhipu'), ['GLM-4.7-Flash'], 'GLM-4.7-Flash']],
  ['the id returned is the one the provider gave (its case is kept)', [() => preset('siliconflow'), ['thudm/glm-z1-9b-0414'], 'thudm/glm-z1-9b-0414']],
  ['nothing free in the list → the first of the list', [() => preset('zhipu'), ['glm-5.4', 'glm-4.6v'], 'glm-5.4']],
  ['a free model that is not a chat model is skipped', [() => preset('openrouter'), ['x/free-embedding', 'y:free'], 'y:free']],
  ['a rule with a colon matches only at the end of the id', [() => preset('openrouter'), [':free/x', 'x:free-preview', 'z:free'], 'z:free']],
  ['stage two: own-family models come before the rest', [() => preset('modelscope'), ['other/m-1', 'Qwen/Qwen3.5-397B-A17B', 'glm-x'], 'Qwen/Qwen3.5-397B-A17B']],
  ['stage two also puts a free model of another family ahead of the list', [() => preset('siliconflow'), ['other/m-1', 'THUDM/GLM-Z1-9B-0414'], 'THUDM/GLM-Z1-9B-0414']],
  ['qwen: free, but no free models named → the first of the list', [() => preset('qwen'), ['qwen-max', 'qwen-plus'], 'qwen-max']],
] as const, ([make, models, want]) => { assert.equal(pickDefaultModel(models, make()), want); });

/* ================= 3. isFreeModel ================= */

table('isFreeModel', [
  ['zhipu glm-4.7-flash', ['zhipu', 'glm-4.7-flash', true]],
  ['zhipu glm-4.5-flash', ['zhipu', 'glm-4.5-flash', true]],
  ['zhipu glm-5.4 (paid)', ['zhipu', 'glm-5.4', false]],
  ['zhipu GLM-4.7-Flash (case ignored)', ['zhipu', 'GLM-4.7-Flash', true]],
  ['modelscope ZhipuAI/GLM-5.2', ['modelscope', 'ZhipuAI/GLM-5.2', true]],
  ['modelscope ZhipuAI/GLM-4.7-Flash', ['modelscope', 'ZhipuAI/GLM-4.7-Flash', true]],
  ['modelscope Qwen/Qwen3.5-397B-A17B (not in freeModels)', ['modelscope', 'Qwen/Qwen3.5-397B-A17B', false]],
  ['modelscope ZhipuAI/GLM-4.7-Flash-Pro (a longer id is not the same id)', ['modelscope', 'ZhipuAI/GLM-4.7-Flash-Pro', false]],
  ['siliconflow THUDM/GLM-Z1-9B-0414', ['siliconflow', 'THUDM/GLM-Z1-9B-0414', true]],
  ['siliconflow tencent/Hunyuan-MT-7B', ['siliconflow', 'tencent/Hunyuan-MT-7B', true]],
  ['siliconflow demo-sf-1', ['siliconflow', 'demo-sf-1', false]],
  ['openrouter x/y:free', ['openrouter', 'x/y:free', true]],
  ['openrouter x/y', ['openrouter', 'x/y', false]],
  ['openrouter :free/x (the rule is a suffix)', ['openrouter', ':free/x', false]],
  ['qwen (free provider without free models): anything', ['qwen', 'qwen-turbo', false]],
  ['deepseek (not free): anything', ['deepseek', 'deepseek-flash', false]],
  ['the empty id', ['zhipu', '', false]],
] as const, ([id, model, want]) => { assert.equal(isFreeModel(preset(id), model), want); });
test('isFreeModel: a custom address has no preset → never free', () => {
  assert.equal(isFreeModel({ family: [], keyShape: null, fallbackModels: [], id: 'custom' } as unknown as ProviderPreset, 'x:free'), false);
});

/* ================= 4. 状态机 ================= */

const OK = (models: readonly string[]): ProbeResult => ({ ok: true, models: [...models] });
const FAIL = (reason: 'auth' | 'network'): ProbeResult => ({ ok: false, reason });
const run = (...events: ProviderSetupEvent[]): ProviderSetupState => events.reduce(providerSetupReducer, INITIAL_PROVIDER_SETUP);
const started = (key: string, ...before: ProviderSetupEvent[]): ProviderSetupState => run(...before, { type: 'key', value: key }, { type: 'probe/start' });
const done = (key: string, pickedId: ProviderSetupState['pickedId'], ...results: ReadonlyArray<readonly [ProviderSetupState['pickedId'], ProbeResult]>): ProviderSetupEvent =>
  ({ type: 'probe/done', key, pickedId, results: results.map(([id, result]) => ({ id: id ?? 'custom', result })) });
const targetAddresses = (s: ProviderSetupState): string[] => (s.probe?.targets ?? []).map((t) => t.baseUrl);
const KEY = 'demo-ok-' + 'k'.repeat(20);

test('reducer: the initial form has picked nothing, from nowhere', () => {
  assert.equal(INITIAL_PROVIDER_SETUP.pickedId, null);
  assert.equal(INITIAL_PROVIDER_SETUP.pickedVia, null);
});
table('reducer: picking a free card selects that provider and remembers the pick came from the card', [
  ['zhipu', 'zhipu'], ['modelscope', 'modelscope'], ['siliconflow', 'siliconflow'], ['openrouter', 'openrouter'],
] as const, (id) => {
  const s = run({ type: 'pick', id, via: 'free' });
  assert.deepEqual([s.pickedId, s.pickedVia, s.name, s.baseUrl], [id, 'free', preset(id).name, preset(id).baseUrl]);
  assert.equal(s.probe, null);
  assert.equal(s.status.kind, 'idle');
  assert.equal(providerInputOf(s), null);
});
table('reducer: picking a chip (no via) selects that provider and does not mark it as a card pick', [
  ['zhipu-coding', ['zhipu-coding', 'zhipu-coding']], ['deepseek', ['deepseek', 'deepseek']], ['custom', ['custom', 'custom']],
] as const, ([id, picked]) => {
  const s = run({ type: 'pick', id });
  assert.deepEqual([s.pickedId, s.pickedVia], [picked, null]);
});
test('reducer: switching from a chip to a free card replaces the pick', () => {
  const s = run({ type: 'pick', id: 'deepseek' }, { type: 'key', value: KEY }, { type: 'pick', id: 'modelscope', via: 'free' });
  assert.deepEqual([s.pickedId, s.pickedVia, s.name, s.baseUrl, s.models], ['modelscope', 'free', 'ModelScope', 'https://api-inference.modelscope.cn/v1', []]);
  assert.deepEqual(targetAddresses(s), ['https://api-inference.modelscope.cn/v1']);
});
/** 现场拼的样例密钥(零件是重复字符,不是任何一家的真实密钥):智谱形状、OpenRouter 形状 —— 自动识别时各落到那一家的地址。 */
const ZHIPU_KEY = 'demo-ok-' + '0'.repeat(32) + '.' + 'A'.repeat(16);
const OR_KEY = 'demo-ok-' + 'sk-or-v1-' + '0'.repeat(8);

test('reducer: the card of the provider that was auto-detected: only the origin is recorded, the form is left alone', () => {
  const s0 = started(ZHIPU_KEY);
  const auto = providerSetupReducer(s0, done(ZHIPU_KEY, null, ['zhipu', OK(['glm-5.4', 'glm-4.7-flash'])]));
  assert.equal(auto.pickedId, 'zhipu');
  assert.equal(auto.pickedVia, null);
  assert.equal(auto.model, 'glm-4.7-flash');
  const clicked = providerSetupReducer(auto, { type: 'pick', id: 'zhipu', via: 'free' });
  assert.deepEqual(clicked, { ...auto, pickedVia: 'free' });
  // 再点一次:什么都不变
  assert.equal(providerSetupReducer(clicked, { type: 'pick', id: 'zhipu', via: 'free' }), clicked);
});
table('reducer: a key pasted after a free card was picked probes that provider only', [
  ['zhipu', ['zhipu', ['https://open.bigmodel.cn/api/paas/v4']]],
  ['modelscope', ['modelscope', ['https://api-inference.modelscope.cn/v1']]],
  ['siliconflow', ['siliconflow', ['https://api.siliconflow.cn/v1']]],
  ['openrouter', ['openrouter', ['https://openrouter.ai/api/v1']]],
] as const, ([id, addresses]) => {
  // 粘贴的是智谱形状之外的一把通用密钥:选了服务商就只探它自己的地址,不按密钥形状去找别的家
  const s = started(KEY, { type: 'pick', id, via: 'free' });
  assert.deepEqual(targetAddresses(s), addresses);
  assert.equal(s.probe?.auto, false);
  assert.equal(s.status.kind, 'checking');
});
table('reducer: after a free card and a pasted key, the default model is the free one and the form can be saved', [
  ['zhipu: glm-5.4 listed first, glm-4.7-flash picked', ['zhipu', ['glm-5.4', 'glm-4.7-flash', 'glm-4.5-flash'], 'glm-4.7-flash', 3]],
  ['modelscope: the paid Qwen listed first, the free one picked', ['modelscope', ['Qwen/Qwen3.5-397B-A17B', 'Qwen/Qwen3.8-27B'], 'Qwen/Qwen3.8-27B', 2]],
  ['siliconflow: the paid model listed first, the free one picked', ['siliconflow', ['Pro/deepseek-ai-DeepSeek-V3', 'THUDM/GLM-Z1-9B-0414'], 'THUDM/GLM-Z1-9B-0414', 2]],
  ['openrouter: the paid model listed first, the :free one picked', ['openrouter', ['anthropic/claude-x', 'meta/llama-y:free'], 'meta/llama-y:free', 2]],
] as const, ([id, list, model, count]) => {
  const s = providerSetupReducer(started(KEY, { type: 'pick', id, via: 'free' }), done(KEY, id, [id, OK(list)]));
  assert.deepEqual([s.pickedId, s.pickedVia, s.model, s.models.length, s.modelEdited, s.status.kind], [id, 'free', model, count, false, 'ok']);
  assert.deepEqual(providerInputOf(s), { name: preset(id).name, baseUrl: preset(id).baseUrl, model, apiKey: KEY });
});
test('reducer: after a free card and a pasted key the form can be saved under the preset name', () => {
  const s = providerSetupReducer(started(KEY, { type: 'pick', id: 'modelscope', via: 'free' }), done(KEY, 'modelscope', ['modelscope', OK(['Qwen/Qwen3.5-397B-A17B', 'Qwen/Qwen3.8-27B'])]));
  assert.deepEqual(providerInputOf(s), { name: 'ModelScope', baseUrl: 'https://api-inference.modelscope.cn/v1', model: 'Qwen/Qwen3.8-27B', apiKey: KEY });
});
table('reducer: when the list cannot be fetched, the fallback of a free card is the free model', [
  ['zhipu (key rejected)', ['zhipu', FAIL('auth'), 'glm-4.7-flash', 'rejected']],
  ['modelscope (unreachable)', ['modelscope', FAIL('network'), 'ZhipuAI/GLM-4.7-Flash', 'unreachable']],
  ['siliconflow (unreachable)', ['siliconflow', FAIL('network'), 'THUDM/GLM-Z1-9B-0414', 'unreachable']],
] as const, ([id, result, model, status]) => {
  const s = providerSetupReducer(started(KEY, { type: 'pick', id, via: 'free' }), done(KEY, id, [id, result]));
  assert.deepEqual([s.model, s.models.length, s.status.kind], [model, 0, status]);
});
test('reducer: auto detection (no card picked) that lands on a free provider picks the free model too', () => {
  // OpenRouter 形状的密钥、没选服务商:只探 OpenRouter 的地址,选中的免费模型是 b:free
  const probing = started(OR_KEY);
  assert.deepEqual(targetAddresses(probing), ['https://openrouter.ai/api/v1']);
  const s = providerSetupReducer(probing, done(OR_KEY, null, ['openrouter', OK(['a', 'b:free'])]));
  assert.equal(s.pickedId, 'openrouter');
  assert.equal(s.pickedVia, null);
  assert.equal(s.model, 'b:free');
});
test('reducer: a model the user chose in the list is kept over the free default', () => {
  const s0 = providerSetupReducer(started(KEY, { type: 'pick', id: 'modelscope', via: 'free' }), done(KEY, 'modelscope', ['modelscope', OK(['Qwen/Qwen3.5-397B-A17B', 'Qwen/Qwen3.8-27B'])]));
  const s = providerSetupReducer(s0, { type: 'model', value: 'Qwen/Qwen3.5-397B-A17B' });
  assert.equal(s.model, 'Qwen/Qwen3.5-397B-A17B');
  assert.equal(s.modelEdited, true);
});
test('reducer: reset clears the origin too', () => {
  assert.equal(run({ type: 'pick', id: 'zhipu', via: 'free' }, { type: 'reset' }), INITIAL_PROVIDER_SETUP);
});

/* ================= 5. 状态行里的「(免费)」 ================= */

const freeCardProbed = (id: ProviderId, list: readonly string[]): ProviderSetupState =>
  providerSetupReducer(started(KEY, { type: 'pick', id, via: 'free' }), done(KEY, id, [id, OK(list)]));
test('defaultModelIsFree: true after a free card and a pasted key, while the model is the one the system picked', () => {
  for (const [id, list] of [['zhipu', ['glm-5.4', 'glm-4.7-flash']], ['modelscope', ['Qwen/Qwen3.5-397B-A17B', 'Qwen/Qwen3.8-27B']], ['openrouter', ['a', 'b:free']]] as const) {
    assert.equal(defaultModelIsFree(freeCardProbed(id, list)), true, id);
  }
});
table('defaultModelIsFree', [
  ['nothing picked yet', [() => INITIAL_PROVIDER_SETUP, false]],
  ['still checking', [() => started(KEY, { type: 'pick', id: 'modelscope', via: 'free' }), false]],
  ['a chip was picked (a provider that is not free): the first of the list', [() => providerSetupReducer(started(KEY, { type: 'pick', id: 'deepseek' }), done(KEY, 'deepseek', ['deepseek', OK(['deepseek-v4-pro', 'deepseek-flash'])])), false]],
  ['free card, but the list has nothing free: the first of the list is not marked free', [() => freeCardProbed('zhipu', ['glm-5.4', 'glm-4.6v']), false]],
  ['free card, the user then chose a paid model from the list', [() => providerSetupReducer(freeCardProbed('modelscope', ['Qwen/Qwen3.5-397B-A17B', 'Qwen/Qwen3.8-27B']), { type: 'model', value: 'Qwen/Qwen3.5-397B-A17B' }), false]],
  ['free card, the user then picked a model by hand (even the free one): it is no longer "the default"', [() => run(
    { type: 'pick', id: 'zhipu', via: 'free' }, { type: 'key', value: KEY }, { type: 'probe/start' }, done(KEY, 'zhipu', ['zhipu', OK(['glm-5.4', 'glm-4.7-flash'])]),
    { type: 'model', value: 'glm-5.4' }, { type: 'model', value: 'glm-4.7-flash' }), false]],
  ['the key was rejected: there is no default to report', [() => providerSetupReducer(started(KEY, { type: 'pick', id: 'modelscope', via: 'free' }), done(KEY, 'modelscope', ['modelscope', FAIL('auth')])), false]],
  ['custom address (no preset), even when the id ends with :free', [() => providerSetupReducer(started('k', { type: 'pick', id: 'custom' }, { type: 'baseUrl', value: 'http://127.0.0.1:5099/v1' }), done('k', 'custom', ['custom', OK(['x:free'])])), false]],
  ['the auto-detected provider is a free one and the free model was picked', [() => providerSetupReducer(started(OR_KEY), done(OR_KEY, null, ['openrouter', OK(['a', 'b:free'])])), true]],
] as const, ([make, want]) => { assert.equal(defaultModelIsFree(make()), want); });
