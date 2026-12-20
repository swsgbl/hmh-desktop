/**
 * 真实内核的失败原文(WDRV1 实测抄录,2026-12-10):本机已装的 hmh 0.23.61 以 desktop-host 形态运行,
 * 配一个替身模型服务(scripts/dev/fake-provider.mjs),直接订阅内核的 /api/events 抄下来的 run.failed。
 * 下面的 code / message 是从抄录日志逐字转印的;触发办法、完整帧与时刻见 evidence/apple-design/wreal1-kernel-errors.txt。
 * 守的是 failures.ts 对「真实措辞」的归类 —— 之前的用例用的都是按内核源码拼出来的句子。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFailure, classifyFailure, failureKind, isInternalWarning } from '../../apps/desktop/renderer/src/failures.ts';

const RATE = { code: 'RUNTIME_CRASHED', message: 'Error: provider: failed after 6 attempts (http://127.0.0.1:5099): HTTP 429 (rate limited): {"error":{"message":"Rate limit reached for fake-wdrv1 on requests per min (RPM): Limit 60, Used 60, Requested 1.","type":"requests","param":null,"code":"rate_limit_exceeded"}}' };
const CUT = { code: 'RUNTIME_CRASHED', message: 'Error: provider: failed after 6 attempts (http://127.0.0.1:5099): TypeError: terminated - the connection was cut mid-response (gateway dropped a long stream or a proxy reset it)' };
const IDLE = { code: 'RUNTIME_CRASHED', message: 'Error: provider: failed after 6 attempts (http://127.0.0.1:5099): Error: provider: stream idle timeout - the provider stopped sending data (idle/timeout)' };
const AUTH = { code: 'AUTH_FAILED', message: 'Error: provider: HTTP 401: {"error":{"message":"Incorrect API key provided for fake-wdrv1. You can find your API key at https://platform.example.com/account/api-keys.","type":"invalid_request_error","param":null,"code":"invalid_api_key"}}' };
const ERR5 = { code: 'RUNTIME_CRASHED', message: 'Error: provider: failed after 6 attempts (http://127.0.0.1:5099): HTTP 500: {"error":{"message":"The server had an error while processing your request. Sorry about that!","type":"server_error","param":null,"code":null}}' };
/** 真实内核每次失败后 10ms 内紧跟的第二条 run.failed(同一个 runId)。 */
const CHILD_EXIT = { code: 'RUNTIME_CRASHED', message: 'task child exit 1' };

test('真实原文都以 "Error: " 开头、错误码是笼统的 RUNTIME_CRASHED(401 除外),所以只能靠原文归类', () => {
  for (const f of [RATE, CUT, AUTH, ERR5]) assert.ok(f.message.startsWith('Error: provider: '), f.message.slice(0, 40));
  assert.equal(classifyFailure(RATE.message, 'UNKNOWN'), 'rate_limited', 'the verdict does not lean on the code');
  assert.equal(classifyFailure(CUT.message, 'UNKNOWN'), 'unreachable', 'the verdict does not lean on the code');
});

test('被限流:内核重试满 6 次后的 429 原文 → 被限流;并进内部警告后标题不变', () => {
  assert.equal(classifyFailure(RATE.message, RATE.code), 'rate_limited');
  assert.equal(failureKind([RATE, CHILD_EXIT]), 'rate_limited');
});

test('连接中途被断开:Windows 版内核(undici)的 terminated 原文 + 内核的提示句 → 连不上;并进内部警告后标题不变', () => {
  assert.equal(classifyFailure(CUT.message, CUT.code), 'unreachable');
  assert.equal(failureKind([CUT, CHILD_EXIT]), 'unreachable');
});

test('空闲超时:内核的 stream idle timeout 原文(多一层 Error:,带内核的提示句)→ 连不上', () => {
  assert.equal(classifyFailure(IDLE.message, IDLE.code), 'unreachable');
  assert.equal(classifyFailure(IDLE.message, 'UNKNOWN'), 'unreachable');
  assert.equal(failureKind([IDLE, CHILD_EXIT]), 'unreachable');
});

test('密钥无效(401)与服务端错误(500):监督者没有定这两类,保持「任务失败」', () => {
  assert.equal(classifyFailure(AUTH.message, AUTH.code), 'failed');
  assert.equal(classifyFailure(ERR5.message, ERR5.code), 'failed');
  assert.equal(failureKind([AUTH, CHILD_EXIT]), 'failed');
  assert.equal(failureKind([ERR5, CHILD_EXIT]), 'failed');
});

test('真实内核的失败是同一个运行的两次 run.failed(主错误 + 内部警告):并成一张卡,两条原文都在', () => {
  assert.ok(isInternalWarning(CHILD_EXIT.message));
  const sid = 'wdrv1-real2-rate';
  const runId = 'run-mxgsagwy-3mv5z1';
  let items = appendFailure([], { id: 'e1', sessionId: sid, runId, failures: [RATE] }, 1_000);
  assert.equal(items.length, 1);
  items = appendFailure(items, { id: 'e2', sessionId: sid, runId, failures: [CHILD_EXIT] }, 1_010);
  assert.equal(items.length, 1, 'one card for the run');
  assert.deepEqual(items[0].failures, [RATE, CHILD_EXIT]);
  assert.equal(items[0].runId, runId);
});
