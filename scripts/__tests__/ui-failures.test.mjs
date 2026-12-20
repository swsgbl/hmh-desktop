/**
 * WFB1:运行失败的归类与合成(纯逻辑;不起浏览器、不连内核)。
 *   - classifyFailure:内核原始错误串 → 限流 / 连不上 / 地址无效 / 已停止 / 发送失败 / 任务失败;
 *   - appendFailure:同一运行里接连到来的失败(主错误 + 子进程内部警告)合成一张卡;
 *   - 文案:每一类都有一句中英人话标题,UNKNOWN 不再当标签显示。
 * 规则的出处是 renderer/src/failures.ts。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFailure, isInternalWarning, failureKind, appendFailure } from '../../apps/desktop/renderer/src/failures.ts';
import { stringsFor } from '../../apps/desktop/renderer/src/i18n.ts';

/** 2026-12-09 深开鸿虚拟机本地内核上实测到的原文(Windows 代码路径相同;内核给这类失败的 code 是 RUNTIME_CRASHED)。 */
const LIVE_ERROR = 'Error: provider: failed after 6 attempts (): Error: fetch failed invalid URL: TypeError: Invalid URL - the provider endpoint was unreachable (network/DNS)';
const OTHER_ERROR = String.raw`EACCES: permission denied, open 'C:\demo\out.txt'`;
/** 实测里跟在主错误后面的那条内核子进程内部警告。 */
const WARNING = 'task child exit 1: [chat] fetch unavailable (jitless/no-wasm) — using node:http transport';

const LIVE = (m) => classifyFailure(m, 'UNKNOWN');

test('classifyFailure:被限流 → rate_limited', () => {
  for (const m of [
    'provider: failed after 6 attempts (https://api.example.com/v4): HTTP 429 (rate limited): limit resets at 16:06',
    'Error: provider: failed after 6 attempts: HTTP429 Too Many Requests',
    'Request failed with status code 429',
    'statusCode: 429', '{"error":{"code":"rate_limit_exceeded","message":"Rate limit reached"}}', 'Too Many Requests',
    '请求过于频繁,请稍后再试', '触发了限流',
  ]) assert.equal(LIVE(m), 'rate_limited', `应判为限流:${m}`);
  assert.equal(classifyFailure('', 'rate_limited'), 'rate_limited', '原文没说清时看错误码');
});

test('classifyFailure:裸的 429 不算限流(堆栈里的行号 / 端口会撞上)', () => {
  for (const m of [
    'Error: boom\n    at Object.<anonymous> (C:\\app\\dist\\main.js:429:17)',
    'ECONNREFUSED 127.0.0.1:429', 'took 429ms',
  ]) assert.notEqual(LIVE(m), 'rate_limited', `不应判为限流:${m}`);
});

test('classifyFailure:连不上模型服务 → unreachable', () => {
  for (const m of [
    'provider: failed after 6 attempts (https://x/v1): fetch failed - the provider endpoint was unreachable (network/DNS)',
    'TypeError: fetch failed', 'connect ECONNREFUSED 127.0.0.1:9', 'getaddrinfo ENOTFOUND api.example.com',
    'socket hang up', 'read ECONNRESET', 'connect ETIMEDOUT', 'other side closed', 'connection was closed',
    '与模型服务的连接被断开', '无法连接到模型服务',
  ]) assert.equal(LIVE(m), 'unreachable', `应判为连不上:${m}`);
  assert.equal(classifyFailure('', 'ECONNREFUSED'), 'unreachable');
});

/**
 * 内核 provider.ts 的重试耗尽包装(`provider: failed after N attempts (<baseUrl>): <lastError><提示>`,:224)
 * 与它追加的固定提示(transientHint,:33-40)。措辞取自内核源码(2026-12-09 只读核对,不是实测抄录):
 * 连接中途被断开的原文,Windows 版内核(undici)是 "terminated",深开鸿版内核(node:http 传输)是 "fetch failed terminated"。
 */
const CUT = ' - the connection was cut mid-response (gateway dropped a long stream or a proxy reset it)';
const TRIED = 'provider: failed after 6 attempts (https://x.invalid/v1): ';
test('classifyFailure:内核措辞 —— 连接中途被断开(两种传输)、空闲超时、空响应体都算连不上;调用方取消算已停止', () => {
  for (const m of [
    `${TRIED}TypeError: terminated${CUT}`,
    `${TRIED}TerminatedError: terminated${CUT}`,
    `${TRIED}Error: fetch failed terminated${CUT}`,
    `${TRIED}Error: socket hang up${CUT}`,
    `${TRIED}Error: premature close${CUT}`,
    `${TRIED}TimeoutError: The operation was aborted due to timeout - the provider stopped sending data (idle/timeout)`,
    `${TRIED}TypeError: provider: no response body (streaming requested)`,
    'write EPIPE', 'fetch failed UND_ERR_CONNECT_TIMEOUT',
  ]) assert.equal(LIVE(m), 'unreachable', `应判为连不上:${m}`);
  // 带着内核提示的断连 / 超时里有 aborted、terminated,也不是"已停止"
  assert.equal(failureKind([{ code: 'UNKNOWN', message: `${TRIED}TypeError: terminated${CUT}` }]), 'unreachable');
  assert.equal(failureKind([{ code: 'UNKNOWN', message: `${TRIED}TimeoutError: The operation was aborted due to timeout - the provider stopped sending data (idle/timeout)` }]), 'unreachable');
  // 内核对"调用方取消"的固定措辞(provider.ts:134、:208):即使后面跟着 terminated,也是停,不是连不上
  for (const m of ['provider: request aborted (external signal)', `provider: request aborted (external signal): TypeError: terminated${CUT}`]) {
    assert.equal(LIVE(m), 'stopped', `应判为已停止:${m}`);
  }
  // 不带内核提示的裸超时照旧:既不是连不上,也不是用户停的
  assert.equal(LIVE('The operation was aborted due to timeout'), 'failed');
});

test('classifyFailure:地址无效只认 provider 发出的;工具自己的 Invalid URL 只是普通的任务失败', () => {
  for (const m of [LIVE_ERROR, LIVE_ERROR.replace(/^Error: /, ''), 'Error: provider: fetch failed invalid URL: TypeError: Invalid URL']) {
    assert.equal(classifyFailure(m, 'RUNTIME_CRASHED'), 'invalid_url', `应判为模型没配置好:${m}`);
  }
  assert.equal(LIVE('web_fetch: Invalid URL: nope'), 'failed');
  assert.equal(classifyFailure('', 'INVALID_URL'), 'invalid_url');
});

test('classifyFailure:主动停止 → stopped(错误码 / 原文 / 用户刚点了停止);超时导致的 aborted、AbortSignal 之类不算', () => {
  for (const c of ['CANCELLED', 'CANCELED', 'INTERRUPTED', 'ABORTED', 'STOPPED', 'USER_CANCELLED', 'user_stopped']) {
    assert.equal(classifyFailure('', c), 'stopped', `code=${c}`);
  }
  for (const m of ['Task interrupted by user', 'aborted by the user', 'AbortError: The user aborted a request.', '运行已取消', '任务已停止', '用户中断了任务']) {
    assert.equal(LIVE(m), 'stopped', `应判为已停止:${m}`);
  }
  for (const m of ['The operation was aborted due to timeout', 'AbortSignal.timeout: request timed out', 'AbortSignal.reason was set']) {
    assert.equal(LIVE(m), 'failed', `不是用户停的:${m}`);
  }
  assert.equal(LIVE('provider: failed after 6 attempts: HTTP 500 (internal server error)'), 'failed');
  // 用户点了停止:内核怎么措辞不可知,以界面的动作为准
  assert.equal(classifyFailure('Error: something went wrong', 'UNKNOWN', true), 'stopped');
});

test('classifyFailure:原文比错误码具体时以原文为准;几类同时出现时的先后', () => {
  assert.equal(classifyFailure('provider: failed after 6 attempts: HTTP 429 (rate limited)', 'CANCELLED'), 'rate_limited');
  assert.equal(LIVE('fetch failed: socket hang up — request aborted'), 'unreachable', '连接类优先于停止');
  assert.equal(LIVE('provider: Invalid URL — fetch failed'), 'invalid_url', '地址无效优先于连不上');
});

test('classifyFailure:本窗口自己的发送失败单独一类;其余 → failed', () => {
  assert.equal(classifyFailure('发送失败(host 未就绪或拒绝)', 'SEND_FAILED'), 'send_failed');
  for (const m of [OTHER_ERROR, 'something broke', '', null, undefined]) assert.equal(LIVE(m), 'failed', `其余归任务失败:${m}`);
  assert.equal(classifyFailure('', null), 'failed');
});

test('isInternalWarning:内核子进程的内部警告;普通失败与空串不算', () => {
  assert.equal(isInternalWarning(WARNING), true);
  assert.equal(isInternalWarning('task child exit 1: [chat] something else'), true);
  assert.equal(isInternalWarning('[chat] fetch failed (jitless/no-wasm)'), true);
  for (const m of [LIVE_ERROR, OTHER_ERROR, 'task child exited', '']) assert.equal(isInternalWarning(m), false, m);
});

test('failureKind:一张卡并了几条时,最具体的那一类当标题;内部警告说了不算;全是泛泛的才算任务失败', () => {
  const main = { code: 'UNKNOWN', message: 'provider: failed after 6 attempts: HTTP 429 (rate limited)' };
  const warn = { code: 'UNKNOWN', message: WARNING };
  assert.equal(failureKind([main, warn]), 'rate_limited');
  assert.equal(failureKind([warn, main]), 'rate_limited', '内部警告先到也不抢标题');
  assert.equal(failureKind([{ code: 'UNKNOWN', message: 'Error: boom' }, warn]), 'failed');
  assert.equal(failureKind([warn]), 'failed', '只有内部警告:任务失败');
  assert.equal(failureKind([{ code: 'UNKNOWN', message: 'interrupted' }, { code: 'UNKNOWN', message: 'Error: late' }]), 'stopped');
  assert.equal(failureKind([{ code: 'UNKNOWN', message: 'Error: x' }], true), 'stopped', '用户点过停止');
});

test('appendFailure:同一运行(runId 相同)接连到来的两条失败合成一张卡,原文按先后都在', () => {
  const first = { id: 'e1', sessionId: 's1', runId: 'r1', failures: [{ code: 'UNKNOWN', message: 'provider: HTTP 429 (rate limited)' }] };
  const second = { id: 'e2', sessionId: 's1', runId: 'r1', failures: [{ code: 'UNKNOWN', message: WARNING }] };
  const items = appendFailure(appendFailure([], first, 1), second, 2);
  assert.equal(items.length, 1);
  assert.deepStrictEqual(items[0], {
    kind: 'error', id: 'e1', sessionId: 's1', runId: 'r1',
    failures: [{ code: 'UNKNOWN', message: 'provider: HTTP 429 (rate limited)' }, { code: 'UNKNOWN', message: WARNING }],
  });
  assert.equal(failureKind(items[0].failures), 'rate_limited');
});

test('appendFailure:内部警告即使 runId 不同 / 为空,也并进同一会话的前一张卡;别的会话、别的运行、隔了别的条目都不并', () => {
  const first = { id: 'e1', sessionId: 's1', runId: 'r1', failures: [{ code: 'UNKNOWN', message: 'Error: boom' }] };
  const warn = { id: 'e2', sessionId: 's1', runId: '', failures: [{ code: 'UNKNOWN', message: WARNING }] };
  assert.equal(appendFailure(appendFailure([], first, 1), warn, 2).length, 1, 'runId 为空的内部警告也并进去');
  const otherSession = appendFailure(appendFailure([], first, 1), { ...warn, sessionId: 's2' }, 2);
  assert.equal(otherSession.length, 2, '别的会话的警告另成一张');
  const otherRun = appendFailure(appendFailure([], first, 1), { ...warn, runId: 'r9', failures: [{ code: 'UNKNOWN', message: 'Error: second run' }] }, 2);
  assert.equal(otherRun.length, 2, '另一个运行的失败不并');
  const user = { kind: 'user', id: 'u2', text: '下一条' };
  const separated = appendFailure([...appendFailure([], first, 1), user], { ...warn, runId: 'r2' }, 2);
  assert.equal(separated.length, 3, '隔了别的条目 = 不是接连到来');
});

test('appendFailure:新开一张卡之前先把末尾还在进行的思考块收尾(思考留在失败卡上方)', () => {
  const live = [{ kind: 'thinking', id: 't1', text: '想一想', startedAt: 10 }];
  const items = appendFailure(live, { id: 'e1', sessionId: 's1', runId: 'r1', failures: [{ code: 'UNKNOWN', message: 'Error: boom' }] }, 20);
  assert.deepStrictEqual(items.map((i) => i.kind), ['thinking', 'error']);
  assert.equal(items[0].endedAt, 20);
});

test('appendFailure:一张卡最多并 8 条,内核连续吐错时另起一张', () => {
  const one = { code: 'UNKNOWN', message: 'Error: boom' };
  let items = appendFailure([], { id: 'e0', sessionId: 's1', runId: 'r1', failures: [one] }, 1);
  for (let i = 1; i <= 10; i += 1) items = appendFailure(items, { id: `e${i}`, sessionId: 's1', runId: 'r1', failures: [one] }, i + 1);
  assert.deepStrictEqual(items.map((i) => i.failures.length), [8, 3]);
});

test('文案:每一类失败都有中英两句各写各的人话标题,原文与 UNKNOWN 不当标题;等待 / 排队 / 思考的文案齐全', () => {
  const zh = stringsFor('zh').stream;
  const en = stringsFor('en').stream;
  const kinds = ['rate_limited', 'unreachable', 'invalid_url', 'stopped', 'send_failed', 'failed'];
  for (const k of kinds) {
    assert.equal(typeof zh.errKind(k), 'string', `zh errKind.${k} 缺失`);
    assert.notEqual(zh.errKind(k), en.errKind(k), `errKind.${k} 中英是同一份文案`);
    assert.ok(!/UNKNOWN|RUNTIME_CRASHED|Error|provider|fetch|HTTP/i.test(zh.errKind(k)), `errKind.${k} 不是人话:${zh.errKind(k)}`);
  }
  assert.equal(zh.errKind('rate_limited'), '模型服务繁忙,请稍后重试或换一个模型');
  assert.equal(zh.errKind('unreachable'), '连不上模型服务,请检查网络或服务地址');
  assert.equal(zh.errKind('invalid_url'), '模型服务没有配置好,请到设置里检查');
  assert.equal(zh.errKind('stopped'), '已停止');
  assert.equal(zh.errKind('failed'), zh.taskFailed);
  assert.ok(zh.errModelHint.includes(stringsFor('zh').settings.tabProviders), '地址无效的说明要点名设置里的「模型服务」页');
  assert.equal(zh.waitConnecting, '正在连接模型…');
  assert.equal(zh.waitSlow(5), '模型响应较慢,已等待 5 秒…');
  assert.equal(zh.waitQueued, '排队中…');
  assert.equal(zh.queuedTag, '排队中');
  assert.equal(zh.thinkingLive, '思考中…');
  assert.equal(zh.thinkingDone(12), '思考了 12 秒');
  assert.equal(zh.errDetails, '查看详情');
  assert.equal(en.thinkingDone(1), 'Thought for 1 second');
  assert.equal(en.thinkingDone(2), 'Thought for 2 seconds');
  // thinkingToggleAria 自第三轮起去掉:折叠行的可访问名就是行内标题(ui-accessibility-contract 另有合同守着)
  for (const k of ['waitConnecting', 'waitSlowLabel', 'waitQueued', 'queuedTag', 'thinkingLive', 'errDetails']) {
    assert.notEqual(zh[k], en[k], `stream.${k} 中英是同一份文案`);
  }
  assert.notEqual(zh.waitSlow(5), en.waitSlow(5));
});
