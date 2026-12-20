// LOC-F3a 回归:运行失败的归类与合成(Windows scripts/__tests__/ui-failures.test.mjs 的深开鸿对应;文案那一例等界面那一棒加了词条再补)。
// 纯逻辑:不起浏览器、不连内核。
// 另有「绑定」测试:tests/failures.ts 必须与 entry 源码 model/Failures.ets 一字不差(只许 import 路径不同)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyFailure, isInternalWarning, failureKind, appendFailure, FailureIncoming, FailureKind } from './failures.ts';
import { StreamItem, FailureEntry, ItemKind } from './stream-items-ets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const modelDir = join(here, '..', 'entry', 'src', 'main', 'ets', 'model');

/** 2026-12-09 深开鸿虚拟机本地内核上实测到的原文(Windows 代码路径相同;内核给这类失败的 code 是 RUNTIME_CRASHED)。 */
const LIVE_ERROR = 'Error: provider: failed after 6 attempts (): Error: fetch failed invalid URL: TypeError: Invalid URL - the provider endpoint was unreachable (network/DNS)';
const OTHER_ERROR = String.raw`EACCES: permission denied, open 'C:\demo\out.txt'`;
/** 实测里跟在主错误后面的那条内核子进程内部警告。 */
const WARNING = 'task child exit 1: [chat] fetch unavailable (jitless/no-wasm) — using node:http transport';

const fe = (code: string, message: string): FailureEntry => new FailureEntry(code, message);
const inc = (id: string, sessionId: string, runId: string, failures: FailureEntry[], stopped: boolean = false): FailureIncoming => {
  const n = new FailureIncoming();
  n.id = id;
  n.sessionId = sessionId;
  n.runId = runId;
  n.failures = failures;
  n.stopped = stopped;
  return n;
};
const item = (kind: ItemKind, id: string): StreamItem => {
  const it = new StreamItem();
  it.kind = kind;
  it.id = id;
  return it;
};
/** 卡片上绑定测试关心的那几个字段(数组拷成普通对象,好 deepStrictEqual)。 */
const flat = (it: StreamItem): object => ({
  kind: it.kind, id: it.id, sessionId: it.sessionId, runId: it.runId, stopped: it.stopped,
  failures: it.failures.map((f) => ({ code: f.code, message: f.message })),
});
const LIVE = (m: string | null | undefined): FailureKind => classifyFailure(m, 'UNKNOWN');

/* ---------- classifyFailure ---------- */

test('classifyFailure:被限流 → rate_limited', () => {
  for (const m of [
    'provider: failed after 6 attempts (https://api.example.com/v4): HTTP 429 (rate limited): limit resets at 16:06',
    'Error: provider: failed after 6 attempts: HTTP429 Too Many Requests',
    'Request failed with status code 429',
    'statusCode: 429', '{"error":{"code":"rate_limit_exceeded","message":"Rate limit reached"}}', 'Too Many Requests',
    '请求过于频繁,请稍后再试', '触发了限流',
  ]) assert.equal(LIVE(m), 'rate_limited', `应判为限流:${m}`);
  assert.equal(classifyFailure('', 'rate_limited'), 'rate_limited', '原文没说清时看错误码');
  assert.equal(classifyFailure('', 'too_many_requests'), 'rate_limited', '错误码不分大小写');
  assert.equal(classifyFailure('', ' rate_limited '), 'rate_limited', '错误码两端的空白不计');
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
  assert.equal(failureKind([fe('UNKNOWN', `${TRIED}TypeError: terminated${CUT}`)]), 'unreachable');
  assert.equal(failureKind([fe('UNKNOWN', `${TRIED}TimeoutError: The operation was aborted due to timeout - the provider stopped sending data (idle/timeout)`)]), 'unreachable');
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
  assert.equal(classifyFailure('provider: Invalid URL — fetch failed', 'SEND_FAILED'), 'send_failed', '本窗口自己的发送失败最先判');
  assert.equal(classifyFailure('HTTP 429', 'INVALID_URL'), 'invalid_url', '错误码地址无效优先于原文限流');
  assert.equal(classifyFailure('HTTP 429', 'CANCELLED'), 'rate_limited', '原文限流优先于错误码已停止');
});

test('classifyFailure:本窗口自己的发送失败单独一类;其余 → failed', () => {
  assert.equal(classifyFailure('发送失败(host 未就绪或拒绝)', 'SEND_FAILED'), 'send_failed');
  for (const m of [OTHER_ERROR, 'something broke', '', null, undefined]) assert.equal(LIVE(m), 'failed', `其余归任务失败:${m}`);
  assert.equal(classifyFailure('', null), 'failed');
  assert.equal(classifyFailure(null, undefined), 'failed');
});

/* ---------- isInternalWarning / failureKind ---------- */

test('isInternalWarning:内核子进程的内部警告;普通失败与空串不算', () => {
  assert.equal(isInternalWarning(WARNING), true);
  assert.equal(isInternalWarning('task child exit 1: [chat] something else'), true);
  assert.equal(isInternalWarning('[chat] fetch failed (jitless/no-wasm)'), true);
  for (const m of [LIVE_ERROR, OTHER_ERROR, 'task child exited', '']) assert.equal(isInternalWarning(m), false, m);
});

test('failureKind:一张卡并了几条时,最具体的那一类当标题;内部警告说了不算;全是泛泛的才算任务失败', () => {
  const main = fe('UNKNOWN', 'provider: failed after 6 attempts: HTTP 429 (rate limited)');
  const warn = fe('UNKNOWN', WARNING);
  assert.equal(failureKind([main, warn]), 'rate_limited');
  assert.equal(failureKind([warn, main]), 'rate_limited', '内部警告先到也不抢标题');
  assert.equal(failureKind([fe('UNKNOWN', 'Error: boom'), warn]), 'failed');
  assert.equal(failureKind([warn]), 'failed', '只有内部警告:任务失败');
  assert.equal(failureKind([fe('UNKNOWN', 'interrupted'), fe('UNKNOWN', 'Error: late')]), 'stopped');
  assert.equal(failureKind([fe('UNKNOWN', 'Error: x')], true), 'stopped', '用户点过停止');
  assert.equal(failureKind([fe('UNKNOWN', 'Error: x'), fe('UNKNOWN', 'fetch failed')]), 'unreachable', '几条里最具体的那一类');
  assert.equal(failureKind([]), 'failed', '一条也没有');
  // 内部警告的原话里带着「fetch failed」也不许抢标题(实测里那条是 fetch unavailable, 这里换成会命中的写法)
  assert.equal(failureKind([fe('UNKNOWN', 'Error: boom'), fe('UNKNOWN', 'task child exit 1: [chat] fetch failed (jitless/no-wasm) — using node:http transport')]), 'failed');
});

/* ---------- appendFailure ---------- */

test('appendFailure:同一运行(runId 相同)接连到来的两条失败合成一张卡,原文按先后都在', () => {
  const first = inc('e1', 's1', 'r1', [fe('UNKNOWN', 'provider: HTTP 429 (rate limited)')]);
  const second = inc('e2', 's1', 'r1', [fe('UNKNOWN', WARNING)]);
  const items = appendFailure(appendFailure([], first, 1), second, 2);
  assert.equal(items.length, 1);
  assert.deepStrictEqual(flat(items[0]), {
    kind: 'error', id: 'e1', sessionId: 's1', runId: 'r1', stopped: false,
    failures: [{ code: 'UNKNOWN', message: 'provider: HTTP 429 (rate limited)' }, { code: 'UNKNOWN', message: WARNING }],
  });
  assert.equal(failureKind(items[0].failures), 'rate_limited');
});

test('appendFailure:用户点过停止之后失败的那张卡带着 stopped;合并进来的失败不改动它', () => {
  const stopped = appendFailure([], inc('e1', 's1', 'r1', [fe('UNKNOWN', 'Error: x')], true), 1);
  assert.equal(stopped[0].stopped, true);
  const merged = appendFailure(stopped, inc('e2', 's1', 'r1', [fe('UNKNOWN', WARNING)]), 2);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].stopped, true);
});

test('appendFailure:内部警告即使 runId 不同 / 为空,也并进同一会话的前一张卡;别的会话、别的运行、隔了别的条目都不并', () => {
  const first = inc('e1', 's1', 'r1', [fe('UNKNOWN', 'Error: boom')]);
  const warn = inc('e2', 's1', '', [fe('UNKNOWN', WARNING)]);
  assert.equal(appendFailure(appendFailure([], first, 1), warn, 2).length, 1, 'runId 为空的内部警告也并进去');
  assert.equal(appendFailure(appendFailure([], first, 1), inc('e2', 's1', 'r9', [fe('UNKNOWN', WARNING)]), 2).length, 1, 'runId 不同的内部警告也并进去');
  const otherSession = appendFailure(appendFailure([], first, 1), inc('e2', 's2', '', [fe('UNKNOWN', WARNING)]), 2);
  assert.equal(otherSession.length, 2, '别的会话的警告另成一张');
  const otherRun = appendFailure(appendFailure([], first, 1), inc('e2', 's1', 'r9', [fe('UNKNOWN', 'Error: second run')]), 2);
  assert.equal(otherRun.length, 2, '另一个运行的失败不并');
  const user = item('user', 'u2');
  user.text = '下一条';
  const separated = appendFailure([...appendFailure([], first, 1), user], inc('e2', 's1', 'r2', [fe('UNKNOWN', WARNING)]), 2);
  assert.equal(separated.length, 3, '隔了别的条目 = 不是接连到来');
  // 两边 runId 都是空的(不是内部警告)= 证明不了是同一个运行, 不并
  const noRun = appendFailure(appendFailure([], inc('e1', 's1', '', [fe('UNKNOWN', 'Error: a')]), 1), inc('e2', 's1', '', [fe('UNKNOWN', 'Error: b')]), 2);
  assert.equal(noRun.length, 2, 'runId 都为空不并');
});

test('appendFailure:新开一张卡之前先把末尾还在进行的思考块收尾(思考留在失败卡上方)', () => {
  const live = item('thinking', 't1');
  live.text = '想一想';
  live.thinkStartedAt = 10;
  const items = appendFailure([live], inc('e1', 's1', 'r1', [fe('UNKNOWN', 'Error: boom')]), 20);
  assert.deepStrictEqual(items.map((i) => i.kind), ['thinking', 'error']);
  assert.equal(items[0].thinkEndedAt, 20);
});

test('appendFailure:一张卡最多并 8 条,内核连续吐错时另起一张', () => {
  const one = fe('UNKNOWN', 'Error: boom');
  let items = appendFailure([], inc('e0', 's1', 'r1', [one]), 1);
  for (let i = 1; i <= 10; i += 1) items = appendFailure(items, inc(`e${i}`, 's1', 'r1', [one]), i + 1);
  assert.deepStrictEqual(items.map((i) => i.failures.length), [8, 3]);
  assert.deepStrictEqual(items.map((i) => i.id), ['e0', 'e8']);
});

/* ---------- 绑定 ---------- */

test('绑定:tests/failures.ts 与 model/Failures.ets 一字不差(只许 import 路径不同)', () => {
  let ets = readFileSync(join(modelDir, 'Failures.ets'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(ets.includes("from './RunFeedback'") && ets.includes("from './StreamItems'"), '源码的 import 路径变了,这条规范化规则要跟着改');
  ets = ets.split("from './RunFeedback'").join("from './run-feedback.ts'");
  ets = ets.split("from './StreamItems'").join("from './stream-items-ets.ts'");
  assert.equal(readFileSync(join(here, 'failures.ts'), 'utf8').replace(/\r\n/g, '\n'), ets);
});
