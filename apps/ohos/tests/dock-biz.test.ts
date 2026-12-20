import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  diffQuery, parseDiff, parseRemoteInfo, diffKind, diffLetter, notGitText, gitChangesText,
  evidenceNum, pickCog, remoteUrl, remoteRunningText, logsSid,
} from './dock-biz.ts';

test('D4 /api/diff 查询: 有 sid 带 ?sessionId=, 无 sid 裸路径(routes/sessions.ts L82)', () => {
  assert.equal(diffQuery(''), '/api/diff');
  assert.equal(diffQuery('abc'), '/api/diff?sessionId=abc');
  assert.equal(diffQuery('a b&c'), '/api/diff?sessionId=a%20b%26c');
});

test('D4 /api/diff 守卫: 非对象 → null; 缺字段回安全默认; changed 错项跳过', () => {
  assert.equal(parseDiff(null), null);
  assert.equal(parseDiff('x'), null);
  assert.deepEqual(parseDiff({}), { git: false, cwd: '', changed: [], stat: '' });
  const r = parseDiff({ git: true, cwd: 'G:\\p', changed: [{ state: 'M', path: 'a.ts' }, { state: 1, path: 2 }, 'junk', { path: 'b.ts' }], stat: ' a.ts | 2 +-' });
  assert.ok(r !== null);
  assert.equal(r.git, true);
  assert.equal(r.cwd, 'G:\\p');
  assert.deepEqual(r.changed, [{ state: 'M', path: 'a.ts' }, { state: '', path: '' }, { state: '', path: 'b.ts' }], '错型字段回空串, 非对象项跳过');
  assert.equal(r.stat, ' a.ts | 2 +-');
});

test('D7 /api/remote-info 守卫: lanIp 字符串 + port 有限数才通过; 否则 null', () => {
  assert.equal(parseRemoteInfo(null), null);
  assert.equal(parseRemoteInfo({ lanIp: '192.168.1.2' }), null, '缺 port → null');
  assert.equal(parseRemoteInfo({ lanIp: '192.168.1.2', port: '7788' }), null, 'port 字符串 → null');
  assert.deepEqual(parseRemoteInfo({ lanIp: '192.168.1.2', port: 7788, exposure: 'lan', token: 't' }), { lanIp: '192.168.1.2', port: 7788, exposure: 'lan', token: 't' });
  assert.deepEqual(parseRemoteInfo({ lanIp: '192.168.1.2', port: 7788 }), { lanIp: '192.168.1.2', port: 7788, exposure: '', token: '' });
});

test('D4 diffKind = Windows L210-212: 含 D → del; 含 A/? → add; 其余 mod(含空)', () => {
  assert.equal(diffKind('D'), 'del');
  assert.equal(diffKind(' D'), 'del');
  assert.equal(diffKind('AD'), 'del', 'D 优先');
  assert.equal(diffKind('A'), 'add');
  assert.equal(diffKind('?'), 'add');
  assert.equal(diffKind('??'), 'add');
  assert.equal(diffKind('M'), 'mod');
  assert.equal(diffKind(''), 'mod');
  assert.equal(diffKind('R'), 'mod');
  assert.equal(diffLetter(''), 'M');
  assert.equal(diffLetter('??'), '??');
});

test('D4 文案 = Windows i18n 原文', () => {
  // O3-12: 文案由 I18n 模板注入(zh/en 同 Windows i18n.ts L391-392/933-934)
  assert.equal(notGitText('非 git 工作区({c})', 'G:\\w'), '非 git 工作区(G:\\w)');
  assert.equal(notGitText('Not a git workspace ({c})', 'G:\\w'), 'Not a git workspace (G:\\w)');
  assert.equal(gitChangesText('{c}(git 变更 {n} 项,只读)', 'G:\\w', 3), 'G:\\w(git 变更 3 项,只读)');
  assert.equal(gitChangesText('{c} ({n} git changes, read-only)', 'G:\\w', 3), 'G:\\w (3 git changes, read-only)');
});

test('D5 evidenceNum: 只有有限数才显示, 其余「无数据」不假填 0(Windows num L100)', () => {
  assert.equal(evidenceNum(0, '无数据'), '0');
  assert.equal(evidenceNum(0.25, '无数据'), '0.25');
  assert.equal(evidenceNum(12, '无数据'), '12');
  assert.equal(evidenceNum(undefined, '无数据'), '无数据');
  assert.equal(evidenceNum(null, '无数据'), '无数据');
  assert.equal(evidenceNum('7', '无数据'), '无数据');
  assert.equal(evidenceNum(NaN, '无数据'), '无数据');
  assert.equal(evidenceNum(Infinity, '无数据'), '无数据');
});

test('D5 pickCog = sub(o, path): 嵌套取值, 任一层非对象 → undefined', () => {
  const o: Record<string, unknown> = { memory: { layers: 3, entries: 120 }, worldModel: { version: 7, brier: 0.21 }, calibration: { predictions: 40 }, trajectories: 9 };
  assert.equal(pickCog(o, ['memory', 'layers']), 3);
  assert.equal(pickCog(o, ['memory', 'entries']), 120);
  assert.equal(pickCog(o, ['trajectories']), 9);
  assert.equal(pickCog(o, ['worldModel', 'brier']), 0.21);
  assert.equal(pickCog(o, ['worldModel', 'missing']), undefined);
  assert.equal(pickCog(o, ['nope', 'x']), undefined);
  assert.equal(pickCog(o, ['trajectories', 'x']), undefined, '数字再下钻 → undefined');
  assert.equal(pickCog(null, ['memory', 'layers']), undefined);
});

test('D7 remoteUrl = Windows L277: 仅 up 时拼 http://lanIp:port, 空 lanIp → 127.0.0.1', () => {
  assert.equal(remoteUrl('192.168.161.1', 7788, true), 'http://192.168.161.1:7788');
  assert.equal(remoteUrl('', 7788, true), 'http://127.0.0.1:7788');
  assert.equal(remoteUrl('192.168.161.1', 7788, false), '');
  // O3-12: 文案由 I18n 模板注入(Windows i18n.ts L356/898)
  assert.equal(remoteRunningText('运行中', '运行中(v{v})', '0.7.1'), '运行中(v0.7.1)');
  assert.equal(remoteRunningText('运行中', '运行中(v{v})', ''), '运行中');
  assert.equal(remoteRunningText('Running', 'Running (v{v})', '0.7.1'), 'Running (v0.7.1)');
});

test('D6 logsSid = 会话 id 前 10 位', () => {
  assert.equal(logsSid('abcdefghijklmnop'), 'abcdefghij');
  assert.equal(logsSid('abc'), 'abc');
  assert.equal(logsSid(''), '');
});
