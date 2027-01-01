import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PROVIDER_PRESETS, DETECT_ORDER, FREE_CARD_ORDER, freePresets, isFreeModel, pickDefaultModel, presetOf,
  providerSetupReducer, initialState, evPick,
} from './provider-presets.ts'

// OKEY5(2026-12-31)「免费开始」:免费卡片、免费规则与挑默认模型的偏好顺序 —— 深开鸿侧 model/ProviderPresets.ets。
// 这一份 import 的是 tests/provider-presets.ts(与 model/ProviderPresets.ets 一字不差的拷贝, locf3m-presets.test.ts 末尾有绑定测试盯着;宿主机上跑不了 .ets 源文件);真函数、不连任何服务商、不用任何密钥。
// 预设表里的地址、免费模型与「免费」的说法由监督者核实(2026-12-31), 这里只钉死、不推断。

/* ================= 1. 预设表的顺序 ================= */
test('PROVIDER_PRESETS:id 顺序逐项相同', () => {
  assert.deepEqual(PROVIDER_PRESETS.map((p) => p.id), [
    'zhipu', 'modelscope', 'siliconflow', 'zhipu-coding', 'deepseek', 'kimi', 'qwen', 'doubao', 'openai', 'openrouter',
  ])
})

/* ================= 2. 逐项钉死 ================= */
test('modelscope:整条预设钉死', () => {
  const p = presetOf('modelscope')
  assert.ok(p)
  assert.equal(p.name, 'ModelScope')
  assert.equal(p.labelZh, '魔搭')
  assert.equal(p.labelEn, 'ModelScope')
  assert.equal(p.baseUrl, 'https://api-inference.modelscope.cn/v1')
  assert.equal(p.keyPage, 'https://www.modelscope.cn/my/myaccesstoken')
  assert.equal(p.keyShape, null)
  assert.deepEqual(p.family, ['glm', 'qwen', 'deepseek', 'kimi', 'minimax'])
  assert.deepEqual(p.fallbackModels, ['ZhipuAI/GLM-4.7-Flash'])
  assert.deepEqual(p.free, {
    freeNoteZh: '上百个模型免费调用,有每日额度',
    freeNoteEn: 'Over a hundred models, free within a daily quota',
    freeModels: ['ZhipuAI/GLM-5.2', 'Qwen/Qwen3.8-27B', 'ZhipuAI/GLM-4.7-Flash', 'deepseek-ai/DeepSeek-V4.1-Flash-1214'],
  })
})

test('siliconflow:整条预设钉死', () => {
  const p = presetOf('siliconflow')
  assert.ok(p)
  assert.equal(p.name, 'SiliconFlow')
  assert.equal(p.labelZh, '硅基流动')
  assert.equal(p.labelEn, 'SiliconFlow')
  assert.equal(p.baseUrl, 'https://api.siliconflow.cn/v1')
  assert.equal(p.keyPage, 'https://cloud.siliconflow.cn/account/ak')
  assert.equal(p.keyShape, null)
  assert.deepEqual(p.family, [])
  assert.deepEqual(p.fallbackModels, ['THUDM/GLM-Z1-9B-0414'])
  assert.deepEqual(p.free, {
    freeNoteZh: '部分小模型免费',
    freeNoteEn: 'Some small models are free',
    freeModels: ['THUDM/GLM-Z1-9B-0414', 'tencent/Hunyuan-MT-7B'],
  })
})

test('zhipu:兜底与免费', () => {
  const p = presetOf('zhipu')
  assert.ok(p)
  assert.deepEqual(p.fallbackModels, ['glm-4.7-flash'])
  assert.ok(p.free)
  assert.deepEqual(p.free.freeModels, ['glm-4.7-flash', 'glm-4.5-flash'])
})

test('qwen 与 openrouter 的 free', () => {
  const qwen = presetOf('qwen')
  assert.ok(qwen)
  assert.deepEqual(qwen.free, {
    freeNoteZh: '新用户每个模型有免费额度',
    freeNoteEn: 'New accounts get free quota per model',
    freeModels: [],
  })
  const or = presetOf('openrouter')
  assert.ok(or)
  assert.deepEqual(or.free, {
    freeNoteZh: '带 :free 后缀的模型免费',
    freeNoteEn: 'Models with a :free suffix are free',
    freeModels: [':free'],
  })
})

test('其余五家 free === null', () => {
  for (const id of ['zhipu-coding', 'deepseek', 'kimi', 'doubao', 'openai'] as const) {
    const p = presetOf(id)
    assert.ok(p, id)
    assert.equal(p.free, null, id)
  }
})

/* ================= 3. 识别顺序 ================= */
test('DETECT_ORDER 逐项相同', () => {
  assert.deepEqual(DETECT_ORDER, ['zhipu-coding', 'zhipu', 'modelscope', 'siliconflow', 'deepseek', 'openrouter', 'kimi', 'qwen', 'doubao', 'openai'])
})

/* ================= 4. 免费卡片 ================= */
test('freePresets():四张卡片的顺序', () => {
  assert.deepEqual(FREE_CARD_ORDER, ['zhipu', 'modelscope', 'siliconflow', 'openrouter'])
  assert.deepEqual(freePresets().map((p) => p.id), ['zhipu', 'modelscope', 'siliconflow', 'openrouter'])
})

/* ================= 5. 挑默认模型 ================= */
test('pickDefaultModel:免费的优先', () => {
  assert.equal(pickDefaultModel(['glm-5.4', 'glm-4.7-flash', 'glm-4.5-flash'], presetOf('zhipu')), 'glm-4.7-flash')
  assert.equal(pickDefaultModel(['Qwen/Qwen3.8-27B', 'foo/bar'], presetOf('modelscope')), 'Qwen/Qwen3.8-27B')
  // OpenRouter:规则「:free」= id 以它结尾
  assert.equal(pickDefaultModel(['a', 'b:free'], presetOf('openrouter')), 'b:free')
})

test('pickDefaultModel:没有 freeModels 的预设行为不变(自家字样优先)', () => {
  assert.equal(pickDefaultModel(['deepseek-v4-pro', 'other'], presetOf('deepseek')), 'deepseek-v4-pro')
})

test('pickDefaultModel:列表为空 → 兜底的第一个;没有兜底 = 空;没有预设 = 照旧', () => {
  assert.equal(pickDefaultModel([], presetOf('zhipu')), 'glm-4.7-flash')
  assert.equal(pickDefaultModel([], presetOf('kimi')), '')
  assert.equal(pickDefaultModel(['x'], undefined), 'x')
})

/* ================= 6. 免费规则 ================= */
test('isFreeModel', () => {
  assert.equal(isFreeModel(presetOf('openrouter'), 'vendor/model:free'), true)
  assert.equal(isFreeModel(presetOf('openrouter'), 'vendor/model'), false)
  assert.equal(isFreeModel(presetOf('deepseek'), 'deepseek-v4-pro'), false)
  assert.equal(isFreeModel(undefined, 'x'), false)
})

/* ================= 7. reducer:选中的来路 ================= */
test('evPick 带 via=free → pickedVia = free;不带 = null', () => {
  const s1 = providerSetupReducer(initialState(), evPick('modelscope', 'free'))
  assert.equal(s1.pickedId, 'modelscope')
  assert.equal(s1.pickedVia, 'free')
  const s2 = providerSetupReducer(initialState(), evPick('kimi'))
  assert.equal(s2.pickedId, 'kimi')
  assert.equal(s2.pickedVia, null)
})
