// LOC-F3b 回归:发消息之后(等待 / 排队 / 思考 / 出错)的词条 —— 中英各一份,与 Windows i18n.ts 的 stream 段逐字相同(WFB1)。
// 直接读运行时词典 I18n.ets(tests/i18n-dict.ts 是旧子集,不含后来的词条)。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const zhStart = src.indexOf('const zh: Record<string, string> = {');
const enStart = src.indexOf('const en: Record<string, string> = {');
assert.ok(zhStart >= 0 && enStart > zhStart, 'I18n.ets 里找得到 zh / en 两张表');
const zhBlock = src.slice(zhStart, enStart);
const enBlock = src.slice(enStart);

/** 表里某个键的值(字符串字面量按 JS 规则求值);没有 = undefined;出现多次 = 抛错。 */
function entry(block: string, key: string): string | undefined {
  const re = new RegExp(`^  '${key}': (.*),$`, 'gm');
  const hits = [...block.matchAll(re)].map((m) => m[1]);
  assert.ok(hits.length <= 1, `键 ${key} 在这张表里出现了 ${hits.length} 次`);
  if (hits.length === 0) return undefined;
  return Function(`"use strict"; return (${hits[0]});`)() as string;
}

/** Windows apps/desktop/renderer/src/i18n.ts stream 段(WFB1,中文 :152-169、英文 :721-738)的逐字对照;参数在 OHOS 表里写成 {n} / {s} / {r}。 */
const EXPECT: [string, string, string][] = [
  ['stream.waitConnecting', '正在连接模型…', 'Connecting to the model…'],
  ['stream.waitSlow', '模型响应较慢,已等待 {n} 秒…', 'The model is responding slowly — waited {n}s…'],
  ['stream.waitSlowLabel', '模型响应较慢', 'The model is responding slowly'],
  ['stream.waitQueued', '排队中…', 'Queued…'],
  ['stream.queuedTag', '排队中', 'Queued'],
  ['stream.thinkingLive', '思考中…', 'Thinking…'],
  ['stream.thinkingDone', '思考了 {n} 秒', 'Thought for {n} seconds'],
  ['stream.thinkingDoneOne', '思考了 {n} 秒', 'Thought for {n} second'],
  ['stream.errDetails', '查看详情', 'View details'],
  ['stream.errModelHint',
    '请到「设置 › 模型服务」检查 Provider 的 Base URL、模型名与密钥;保存后会自动选用。',
    'Open Settings › Model Providers and check the Base URL, model name and API key of the provider; a saved provider is selected automatically.'],
  ['stream.errKind.rate_limited', '模型服务繁忙,请稍后重试或换一个模型', 'The model service is busy. Try again later or switch to another model'],
  ['stream.errKind.unreachable', '连不上模型服务,请检查网络或服务地址', "Can't reach the model service. Check your network or the service address"],
  ['stream.errKind.invalid_url', '模型服务没有配置好,请到设置里检查', 'The model service is not set up correctly. Check it in Settings'],
  ['stream.errKind.stopped', '已停止', 'Stopped'],
  ['stream.errKind.send_failed', '发送失败,请重试', 'Send failed. Please try again'],
  ['stream.errKind.failed', '任务失败', 'Task failed'],
];

test('词条:等待 / 排队 / 思考 / 出错的 16 个键中英都在位,与 Windows 逐字相同,中英各写各的', () => {
  for (const [key, zh, en] of EXPECT) {
    assert.equal(entry(zhBlock, key), zh, `zh ${key}`);
    assert.equal(entry(enBlock, key), en, `en ${key}`);
    assert.notEqual(entry(zhBlock, key), entry(enBlock, key), `${key} 中英是同一份文案`);
  }
});

test('词条:失败卡上每一类都是一句人话,原始错误码 / 原话不当标题;「任务失败」与原有的 taskFailed 同文', () => {
  for (const kind of ['rate_limited', 'unreachable', 'invalid_url', 'stopped', 'send_failed', 'failed']) {
    const text = entry(zhBlock, `stream.errKind.${kind}`);
    assert.equal(typeof text, 'string', `stream.errKind.${kind} 缺失`);
    assert.ok(!/UNKNOWN|RUNTIME_CRASHED|Error|provider|fetch|HTTP/i.test(text as string), `stream.errKind.${kind} 不是人话:${text}`);
  }
  assert.equal(entry(zhBlock, 'stream.errKind.failed'), entry(zhBlock, 'stream.taskFailed'));
  assert.equal(entry(enBlock, 'stream.errKind.failed'), entry(enBlock, 'stream.taskFailed'));
});

test('词条:带参数的键留着占位符(秒数 {n};溯源行 {s} / {r});英文单复数两句都有', () => {
  for (const key of ['stream.waitSlow', 'stream.thinkingDone', 'stream.thinkingDoneOne']) {
    assert.ok((entry(zhBlock, key) as string).includes('{n}'), `${key} zh 没有 {n}`);
    assert.ok((entry(enBlock, key) as string).includes('{n}'), `${key} en 没有 {n}`);
  }
  assert.notEqual(entry(enBlock, 'stream.thinkingDone'), entry(enBlock, 'stream.thinkingDoneOne'), '英文 second / seconds 两句');
  assert.equal(entry(zhBlock, 'stream.thinkingDone'), entry(zhBlock, 'stream.thinkingDoneOne'), '中文不分单复数, 两句同文');
  for (const block of [zhBlock, enBlock]) {
    const meta = entry(block, 'stream.errMeta') as string;
    assert.ok(meta.includes('{s}') && meta.includes('{r}'), 'stream.errMeta 要带会话与运行两个占位符');
  }
});

test('词条:失败卡的溯源行与 Windows 相同(带「恢复 / 导出跟随原会话」那半句;此前深开鸿漏了)', () => {
  assert.equal(entry(zhBlock, 'stream.errMeta'), '会话 {s} · 运行 {r}(恢复/导出跟随原会话)');
  assert.equal(entry(enBlock, 'stream.errMeta'), 'Session {s} · run {r} (recovery/export follows the original session)');
});

test('词条:发送失败那两句(既有)仍在,且与 Windows 相同', () => {
  assert.equal(entry(zhBlock, 'err.sendFailed'), '发送失败(host 未就绪或拒绝)');
  assert.equal(entry(enBlock, 'err.sendFailed'), 'Send failed (host not ready or rejected)');
  assert.equal(entry(zhBlock, 'err.noRun'), '(未建立运行)');
  assert.equal(entry(enBlock, 'err.noRun'), '(no run started)');
});
