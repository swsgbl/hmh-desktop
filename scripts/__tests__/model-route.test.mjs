/**
 * WPROV1:对话模型可用性判定 + 保存 Provider 后的选用流程(纯逻辑;不起浏览器、不连内核)。
 * 背景:全新环境里只配了一个 Provider 时,内核不设路由(/api/state 的 model 为空),
 * 界面既不让选用它、发送又会空等约 99 秒。判定规则见 renderer/src/model-route.ts。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasChatModel, shouldSelectAfterSave, needsModelSetup, saveProviderThenSelect, providerSavedHint,
} from '../../apps/desktop/renderer/src/model-route.ts';
import { stringsFor } from '../../apps/desktop/renderer/src/i18n.ts';

const EMPTY_MODELS = ['', '   ', null, undefined];
const NAMED_MODELS = ['fake-m', '  deepseek-chat  '];

test('hasChatModel:/api/state 的 model 为空串 / 空白 / 缺失 = 没有可用的对话模型;非空 = 有', () => {
  for (const m of EMPTY_MODELS) assert.equal(hasChatModel(m), false, `model=${JSON.stringify(m)} 应判为没有`);
  for (const m of NAMED_MODELS) assert.equal(hasChatModel(m), true, `model=${JSON.stringify(m)} 应判为有`);
});

test('shouldSelectAfterSave:保存 Provider 后只在当前没有可用对话模型时选用它;已有模型时不动用户的选择', () => {
  for (const m of EMPTY_MODELS) assert.equal(shouldSelectAfterSave(m), true, `model=${JSON.stringify(m)} 应选用`);
  for (const m of NAMED_MODELS) assert.equal(shouldSelectAfterSave(m), false, `model=${JSON.stringify(m)} 不应改动`);
});

test('needsModelSetup:还没从 host 读到 model 时不拦不提示;读到且为空才提示去配置', () => {
  assert.equal(needsModelSetup({ known: false, model: '' }), false, 'host 未就绪 / 未读到:不算没配置');
  assert.equal(needsModelSetup({ known: false, model: 'x' }), false);
  assert.equal(needsModelSetup({ known: true, model: '' }), true, '读到空 model = 还没有配置模型服务');
  assert.equal(needsModelSetup({ known: true, model: '   ' }), true);
  assert.equal(needsModelSetup({ known: true, model: 'x' }), false);
});

// 运行失败的归类(模型没配置好 / 连不上 / 繁忙 …)自 WFB1 起在 renderer/src/failures.ts,
// 实测原文与「工具自己的 Invalid URL 不算」等用例随之搬到 ui-failures.test.mjs。

/** 记录调用顺序的 bridge 替身;save / state / set 是三步各自的返回值。 */
function fakeBridge({ save, state, set } = {}) {
  const calls = [];
  return {
    calls,
    providerSave: async (input) => { calls.push(['providerSave', input]); return save ?? { ok: true }; },
    providers: async () => { calls.push(['providers']); return state ?? { providersDetail: [], model: '', chatProvider: '' }; },
    modelSet: async (name) => { calls.push(['modelSet', name]); return set ?? { ok: true, model: 'deepseek-chat' }; },
  };
}
const FORM = { name: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: 'sk-test-0000' };
const kinds = (b) => b.calls.map((c) => c[0]);

test('saveProviderThenSelect:保存失败 → 原样返回错误,不读状态、不选用', async () => {
  const b = fakeBridge({ save: { error: 'baseUrl must start with http:// or https://', code: 'BAD_REQUEST' } });
  assert.deepStrictEqual(await saveProviderThenSelect(b, FORM), { ok: false, error: 'baseUrl must start with http:// or https://' });
  assert.deepStrictEqual(kinds(b), ['providerSave']);
});

test('saveProviderThenSelect:全新环境(当前没有可用模型)→ 保存 → 读状态 → 选用刚保存的这个,顺序固定', async () => {
  const b = fakeBridge({ state: { providersDetail: [{ name: 'deepseek', model: 'deepseek-chat', baseUrl: FORM.baseUrl, hasKey: true }], model: '', chatProvider: '' } });
  assert.deepStrictEqual(await saveProviderThenSelect(b, FORM), { ok: true, name: 'deepseek', model: 'deepseek-chat', selected: true });
  assert.deepStrictEqual(b.calls, [
    ['providerSave', FORM],
    ['providers'],
    ['modelSet', 'deepseek'],
  ]);
});

test('saveProviderThenSelect:已有可用模型 → 只保存,不调 /api/model,当前模型原样带回', async () => {
  const b = fakeBridge({ state: { providersDetail: [], model: 'gpt-x', chatProvider: 'openai' } });
  assert.deepStrictEqual(await saveProviderThenSelect(b, FORM), { ok: true, name: 'deepseek', model: 'gpt-x', selected: false });
  assert.deepStrictEqual(kinds(b), ['providerSave', 'providers']);
});

test('saveProviderThenSelect:该选用但 /api/model 拒绝 → Provider 算已保存,带上没选上的原因', async () => {
  const b = fakeBridge({ set: { error: 'unknown provider "deepseek"', code: 'BAD_REQUEST' } });
  assert.deepStrictEqual(await saveProviderThenSelect(b, FORM), { ok: true, name: 'deepseek', model: '', selected: false, selectError: 'unknown provider "deepseek"' });
});

test('saveProviderThenSelect:保存后读不到状态 → 无法确认是否已有模型,不擅自改动路由', async () => {
  const b = fakeBridge({ state: { error: 'request failed', code: 'HOST_NOT_READY' } });
  const r = await saveProviderThenSelect(b, FORM);
  assert.equal(r.ok, true);
  assert.equal(r.selected, false);
  assert.match(r.selectError, /request failed/);
  assert.deepStrictEqual(kinds(b), ['providerSave', 'providers']);
});

test('saveProviderThenSelect:空密钥不上传(保留已存密钥);名字两端空白按内核保存后的名字选用', async () => {
  const noKey = fakeBridge();
  await saveProviderThenSelect(noKey, { name: '  zhipu  ', baseUrl: FORM.baseUrl, model: 'glm-5', apiKey: '' });
  assert.deepStrictEqual(noKey.calls[0], ['providerSave', { name: '  zhipu  ', baseUrl: FORM.baseUrl, model: 'glm-5' }]);
  assert.deepStrictEqual(noKey.calls[2], ['modelSet', 'zhipu']);
  const bridgeless = await saveProviderThenSelect(undefined, FORM);
  assert.deepStrictEqual(bridgeless, { ok: false, error: 'bridge unavailable' });
});

test('providerSavedHint:选用 / 保持原模型 / 没选上 三种结果各说各的,都点名 Provider;选用的那句就是「已保存并选用 <名字>」', () => {
  for (const loc of ['zh', 'en']) {
    const S = stringsFor(loc).settings;
    assert.equal(providerSavedHint(S, { ok: true, name: 'deepseek', model: 'deepseek-chat', selected: true }), S.savedAndSelected('deepseek'));
    assert.equal(providerSavedHint(S, { ok: true, name: 'deepseek', model: 'gpt-x', selected: false }), `${S.saved('deepseek')} · ${S.modelKept}`);
    assert.equal(providerSavedHint(S, { ok: true, name: 'deepseek', model: '', selected: false, selectError: 'boom' }), S.savedSelectFailed('deepseek', 'boom'));
    for (const r of [{ model: 'deepseek-chat', selected: true }, { model: 'gpt-x', selected: false }, { model: '', selected: false, selectError: 'boom' }]) {
      assert.ok(providerSavedHint(S, { ok: true, name: 'deepseek', ...r }).includes('deepseek'), `${loc}:结果没点名 Provider`);
    }
  }
  assert.equal(providerSavedHint(stringsFor('zh').settings, { ok: true, name: 'deepseek', model: 'deepseek-chat', selected: true }), '已保存并选用 deepseek');
});

test('i18n:模型服务的提示文案 zh / en 都有,两种语言各写各的,且指明去哪里配置', () => {
  for (const loc of ['zh', 'en']) {
    const S = stringsFor(loc);
    for (const k of ['modelUnset']) assert.equal(typeof S.topbar[k], 'string', `i18n ${loc}.topbar.${k} 缺失`);
    for (const k of ['noModel', 'goSetup']) assert.equal(typeof S.composer[k], 'string', `i18n ${loc}.composer.${k} 缺失`);
    for (const k of ['errModelHint']) assert.equal(typeof S.stream[k], 'string', `i18n ${loc}.stream.${k} 缺失`);
    for (const k of ['savedAndSelected', 'savedSelectFailed']) assert.equal(typeof S.settings[k], 'function', `i18n ${loc}.settings.${k} 缺失`);
    assert.equal(typeof S.settings.modelKept, 'string', `i18n ${loc}.settings.modelKept 缺失`);
    // 说明要点名去哪里配置:设置面板「模型服务」页签(zh / en 的页签名各自取自 i18n)
    assert.ok(S.stream.errModelHint.includes(S.settings.tabProviders), `${loc}:错误卡的说明要点名设置页签「${S.settings.tabProviders}」:${S.stream.errModelHint}`);
    assert.ok(S.stream.errModelHint.includes(loc === 'zh' ? '设置' : 'Settings'), `${loc}:错误卡的说明要点名设置:${S.stream.errModelHint}`);
    assert.ok(S.settings.savedAndSelected('deepseek').includes('deepseek'), `${loc}:提示要点名 Provider`);
    assert.equal(S.composer.noModel, loc === 'zh' ? '还没有配置模型服务' : S.composer.noModel);
    assert.equal(S.composer.goSetup, loc === 'zh' ? '去配置' : S.composer.goSetup);
  }
  const zh = stringsFor('zh');
  const en = stringsFor('en');
  for (const k of ['modelUnset']) assert.notEqual(zh.topbar[k], en.topbar[k], `topbar.${k} 中英是同一份文案`);
  for (const k of ['noModel', 'goSetup']) assert.notEqual(zh.composer[k], en.composer[k], `composer.${k} 中英是同一份文案`);
  assert.notEqual(zh.stream.errModelHint, en.stream.errModelHint, 'stream.errModelHint 中英是同一份文案');
  assert.notEqual(zh.settings.savedAndSelected('a'), en.settings.savedAndSelected('a'));
});
