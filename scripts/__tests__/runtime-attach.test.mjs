/**
 * dev 专用「附着到一个已经在运行的内核」(electron/main/runtime-resolve.ts 的 resolveAttachedRuntime 与
 * electron/main/attached-host.ts)。要点:打包形态一律不认这个开关;值不合法时宁可失败也不回落。
 * attached-host 的用例在本机回环起一个临时 HTTP 服务(系统分配端口),跑完关掉。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { isDesktopError } from '../../packages/contracts/src/index.ts';
import { AttachedRuntimeSupervisor } from '../../apps/desktop/electron/main/attached-host.ts';
import { resolveAttachedRuntime } from '../../apps/desktop/electron/main/runtime-resolve.ts';

test('不设开关:不附着', () => {
  for (const v of [undefined, '', '   ']) assert.deepEqual(resolveAttachedRuntime(false, v), { kind: 'off' }, JSON.stringify(v));
});

test('打包形态忽略它 —— 哪怕值是合法的', () => {
  assert.deepEqual(resolveAttachedRuntime(true, 'http://127.0.0.1:7799'), { kind: 'off' });
  assert.deepEqual(resolveAttachedRuntime(true, 'http://example.com'), { kind: 'off' }, 'an invalid value is not even reported when packaged');
});

test('dev 形态:只认 http://127.0.0.1:<端口>', () => {
  assert.deepEqual(resolveAttachedRuntime(false, 'http://127.0.0.1:7799'), { kind: 'attach', port: 7799, baseUrl: 'http://127.0.0.1:7799' });
  assert.deepEqual(resolveAttachedRuntime(false, '  http://127.0.0.1:65113/ '), { kind: 'attach', port: 65113, baseUrl: 'http://127.0.0.1:65113' });
  for (const v of ['http://127.0.0.1:1', 'http://127.0.0.1:65535']) assert.equal(resolveAttachedRuntime(false, v).kind, 'attach', v);
});

test('dev 形态:不合法的值报出原因,而不是被忽略(忽略就会对着用户的真实内核)', () => {
  for (const [v, reason] of [
    ['7799', 'not a URL'],
    ['http://', 'not a URL'],
    ['https://127.0.0.1:7799', 'must be http:'],
    ['ftp://127.0.0.1:7799', 'must be http:'],
    ['http://user:pw@127.0.0.1:7799', 'must not carry credentials'],
    ['http://localhost:7799', 'must point at 127.0.0.1'],
    ['http://127.0.0.2:7799', 'must point at 127.0.0.1'],
    ['http://192.168.1.9:7799', 'must point at 127.0.0.1'],
    ['http://[::1]:7799', 'must point at 127.0.0.1'],
    ['http://127.0.0.1:7799/api', 'must be a bare origin such as http://127.0.0.1:7799'],
    ['http://127.0.0.1:7799?x=1', 'must be a bare origin such as http://127.0.0.1:7799'],
    ['http://127.0.0.1:7799#f', 'must be a bare origin such as http://127.0.0.1:7799'],
    ['http://127.0.0.1', 'must include an explicit port'],
    ['http://127.0.0.1:0', 'must include an explicit port'],
    ['http://127.0.0.1:70000', 'not a URL'],
  ]) assert.deepEqual(resolveAttachedRuntime(false, v), { kind: 'invalid', reason }, v);
});

async function withServer(handler, fn) {
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try { return await fn(`http://127.0.0.1:${port}`, port); } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
}
const events = () => { const log = []; return { log, onStateChange: (s, i) => log.push([s, i.lastError]), onReady: (ep) => log.push(['ready-callback', ep]) }; };

test('附着成功:带会话 token 探测 /api/state,端点带回端口与版本;不产生任何子进程', () => withServer((req, res) => {
  if (req.url === '/api/state' && req.headers['x-hmh-key'] === 'tok-123') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"daemonVersion":"0.23.61"}'); return; }
  res.writeHead(401); res.end('{}');
}, async (baseUrl, port) => {
  const e = events();
  const sup = new AttachedRuntimeSupervisor(e, { baseUrl, port, token: 'tok-123' });
  assert.equal(sup.state, 'stopped');
  const ep = await sup.start();
  assert.deepEqual(ep, { port, version: '0.23.61', token: 'tok-123' });
  assert.equal(sup.state, 'ready');
  assert.deepEqual(sup.endpoint, { port, version: '0.23.61' });
  assert.deepEqual(e.log.map((x) => x[0]), ['starting', 'ready', 'ready-callback']);
  await sup.stop();
  assert.equal(sup.state, 'stopped');
  assert.equal(sup.endpoint, null);
}));

test('内核拒认 token(401)→ AUTH_FAILED,状态 failed,不就绪', () => withServer((req, res) => { res.writeHead(401); res.end('{}'); }, async (baseUrl, port) => {
  const e = events();
  const sup = new AttachedRuntimeSupervisor(e, { baseUrl, port, token: 'wrong' });
  await assert.rejects(sup.start(), (err) => isDesktopError(err) && err.code === 'AUTH_FAILED');
  assert.equal(sup.state, 'failed');
  assert.equal(sup.endpoint, null);
  assert.ok(!e.log.some((x) => x[0] === 'ready-callback'));
}));

test('内核拒认 token(403)→ AUTH_FAILED,状态 failed,不就绪', () => withServer((req, res) => { res.writeHead(403); res.end('{}'); }, async (baseUrl, port) => {
  const e = events();
  const sup = new AttachedRuntimeSupervisor(e, { baseUrl, port, token: 'wrong' });
  await assert.rejects(sup.start(), (err) => isDesktopError(err) && err.code === 'AUTH_FAILED');
  assert.equal(sup.state, 'failed');
  assert.equal(sup.endpoint, null);
  assert.ok(!e.log.some((x) => x[0] === 'ready-callback'));
}));

test('其它非 2xx(500)→ HOST_NOT_READY,状态 failed,原因写进状态;不就绪', () => withServer((req, res) => { res.writeHead(500); res.end('{}'); }, async (baseUrl, port) => {
  const e = events();
  const sup = new AttachedRuntimeSupervisor(e, { baseUrl, port, token: 'tok-123' });
  await assert.rejects(sup.start(), (err) => isDesktopError(err) && err.code === 'HOST_NOT_READY');
  assert.equal(sup.state, 'failed');
  assert.equal(sup.endpoint, null);
  assert.deepEqual(e.log.at(-1), ['failed', 'health probe HTTP 500']);
  assert.ok(!e.log.some((x) => x[0] === 'ready-callback'));
}));

test('内核不在那个端口上 → HOST_NOT_READY,原因写进状态', async () => {
  const e = events();
  const sup = new AttachedRuntimeSupervisor(e, { baseUrl: 'http://127.0.0.1:9', port: 9, token: '' });
  await assert.rejects(sup.start(), (err) => isDesktopError(err) && err.code === 'HOST_NOT_READY');
  assert.equal(sup.state, 'failed');
  assert.match(e.log.at(-1)[1] ?? '', /health probe failed/);
});

test('stop 只断开:不向内核发 /api/desktop/shutdown(这个进程不是本应用起的)', () => withServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"daemonVersion":"x"}'); }, async (baseUrl, port) => {
  const seen = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (url, init) => { seen.push([String(url), init?.method ?? 'GET']); return orig(url, init); };
  try {
    const sup = new AttachedRuntimeSupervisor({}, { baseUrl, port, token: 't' });
    await sup.start();
    await sup.stop();
  } finally { globalThis.fetch = orig; }
  assert.deepEqual(seen, [[`${baseUrl}/api/state`, 'GET']]);
}));
