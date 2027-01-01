/**
 * POL3:桥的错误答复里「给人看的那一句」—— 提示条不再是一整串 JSON(添加工作区失败时曾是 {"detail":{"code":…,"message":…}})。
 * 纯函数,不起界面。规则的出处:renderer/src/host-error.ts。
 * 输入按桥实际传过来的样子构造:主进程的 hostCall 把错误对象 JSON.stringify 后截到 300 字符当字符串传;
 * 假主机的错误体是 DesktopError 的形状({ code, message, retryable }),内核的错误体是 { error: '…' }
 * (client 剥不出来,把原文包成 "HTTP <状态码>: {…}" 当 message)。表驱动:一条输入一条测试,红了直接看出是哪一条。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorText } from '../../apps/desktop/renderer/src/host-error.ts';

/** hostCall 传过来的样子:JSON.stringify(new DesktopHttpError(detail))。 */
const HOST = (detail) => JSON.stringify({ detail });
/** 内核回 { error: '…' } 时 client 包出来、再经 hostCall 传过来的样子。 */
const KERNEL = (status, body) => HOST({ code: 'HOST_NOT_READY', message: `HTTP ${status}: ${JSON.stringify(body)}`, retryable: status >= 500 });

const CASES = [
  [HOST({ code: 'SCHEMA_MISMATCH', message: 'workspace already registered', retryable: false }), 'workspace already registered', '假主机 409(DesktopError 形状): 取 message'],
  [KERNEL(400, { error: 'cannot delete the active workspace' }), 'cannot delete the active workspace', '内核拒删(错误体 { error }): 剥掉 HTTP 400: 再取 error'],
  [KERNEL(400, { error: 'at least one workspace must remain' }), 'at least one workspace must remain', '内核拒删的另一半'],
  [KERNEL(409, { error: 'a task is already running' }), 'a task is already running', '运行中切换被内核拒'],
  [KERNEL(400, { error: 'not a directory: C:\\nope' }), 'not a directory: C:\\nope', '带路径的原文'],
  [KERNEL(400, { message: 'inner' }), 'inner', 'HTTP 包着的对象只有 message'],
  [HOST({ code: 'HOST_NOT_READY', message: 'request failed: TypeError: fetch failed', retryable: true, recoveryAction: 'RECONNECT' }), 'request failed: TypeError: fetch failed', '连不上主机'],
  [{ message: 'boom' }, 'boom', '对象: 取 message'],
  [{ error: 'nope' }, 'nope', '对象: 没有 message,取 error'],
  [{ detail: { code: 'X', message: 'inner' } }, 'inner', '对象: 取 detail.message'],
  [{ detail: { error: 'nested' } }, 'nested', '对象: 取 detail.error'],
  ['host not ready (connecting)', 'host not ready (connecting)', '纯文字(主进程自己给的): 照旧'],
  ['untrusted sender', 'untrusted sender', '纯文字: 照旧'],
  ['id required', 'id required', '纯文字: 照旧'],
  ['HTTP 404', 'HTTP 404', '状态行没有正文: 照旧'],
  ['HTTP 500: Internal Server Error', 'HTTP 500: Internal Server Error', '状态行带纯文字正文: 照旧'],
  ['{"detail":{"code":"SCHEMA_MISMATCH","message":"truncat', '{"detail":{"code":"SCHEMA_MISMATCH","message":"truncat', '截断的 JSON(解析不了): 照旧'],
  ['[1,2]', '[1,2]', 'JSON 数组: 照旧'],
  ['404', '404', 'JSON 标量: 照旧'],
  ['true', 'true', 'JSON 标量: 照旧'],
  ['null', 'null', 'JSON 标量: 照旧'],
  [{ code: 'X' }, '{"code":"X"}', '对象里两个字段都没有: 给 JSON'],
  [{ message: '   ' }, '{"message":"   "}', 'message 是空白: 不算一句话'],
  ['', '', '空串'],
  [null, '', 'null'],
  [undefined, '', 'undefined'],
  [42, '42', '数字'],
];
for (const [input, want, why] of CASES) {
  test(`errorText: ${typeof input === 'string' ? input : JSON.stringify(input)} → ${JSON.stringify(want)}(${why})`, () => {
    assert.equal(errorText(input), want);
  });
}

test('errorText: 结果里不再有 JSON 的花括号(内核与假主机两种错误体)', () => {
  for (const input of [HOST({ code: 'SCHEMA_MISMATCH', message: 'workspace already registered', retryable: false }), KERNEL(400, { error: 'cannot delete the active workspace' }), KERNEL(409, { error: 'workspace already registered' })]) {
    assert.doesNotMatch(errorText(input), /[{}]/, input);
  }
});

test('errorText: 不改写原文里本来就有的标点与空格', () => {
  assert.equal(errorText('not a directory: C:\\nope'), 'not a directory: C:\\nope');
  assert.equal(errorText({ error: 'cannot enter /x: EACCES: permission denied' }), 'cannot enter /x: EACCES: permission denied');
});
