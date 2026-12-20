import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// LOC-3 D-14: 选择器 URI → 本机真实路径(纯函数, 与 model/PickDir.ets 同构, 单测锁定)。
// PickDir.ets 依赖 @kit.CoreFileKit, node 里不能直接 import → 读源码锁定实现要点 + 本地复刻函数做行为断言。
const src = readFileSync(new URL('../entry/src/main/ets/model/PickDir.ets', import.meta.url), 'utf8');

const URI_PREFIX = 'file://docs/storage/Users/currentUser/';
const REAL_PREFIX = '/data/service/el2/100/hmdfs/account/files/Docs/';
function pickerUriToPath(uri: string): string {
  if (typeof uri !== 'string' || uri === '') return '';
  let u = '';
  try { u = decodeURIComponent(uri); } catch (e) { u = uri; }
  if (!u.startsWith(URI_PREFIX)) return '';
  const rel = u.slice(URI_PREFIX.length).replace(/^\/+/, '').replace(/\/+$/, '');
  return rel === '' ? REAL_PREFIX.replace(/\/$/, '') : REAL_PREFIX + rel;
}
function isLocalKernelUrl(baseUrl: string): string {
  if (typeof baseUrl !== 'string' || baseUrl === '') return '';
  const m = /^[a-z]+:\/\/([^/?#]+)/i.exec(baseUrl);
  if (m === null) return '';
  const host = m[1].split(':')[0].toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1' ? host : '';
}
function uploadPathsOf(prev: string[], paths: string[]): string[] {
  const next: string[] = [];
  for (const p of prev) if (!next.includes(p)) next.push(p);
  for (const p of paths) if (!next.includes(p)) next.push(p);
  return next.slice(0, 10);
}

test('LOC-3 D-14 pickerUriToPath: 实测对照 Documents ↔ hmdfs Docs/Documents', () => {
  assert.equal(pickerUriToPath('file://docs/storage/Users/currentUser/Documents'), '/data/service/el2/100/hmdfs/account/files/Docs/Documents');
});

test('LOC-3 D-14 pickerUriToPath: 子目录 / 中文目录名(百分号编码) / 末尾斜杠', () => {
  assert.equal(pickerUriToPath('file://docs/storage/Users/currentUser/Download/a/b'), '/data/service/el2/100/hmdfs/account/files/Docs/Download/a/b');
  assert.equal(pickerUriToPath('file://docs/storage/Users/currentUser/Documents/%E9%A1%B9%E7%9B%AE'), '/data/service/el2/100/hmdfs/account/files/Docs/Documents/项目');
  assert.equal(pickerUriToPath('file://docs/storage/Users/currentUser/Documents/'), '/data/service/el2/100/hmdfs/account/files/Docs/Documents');
  // 根(用户文件区)→ Docs 根
  assert.equal(pickerUriToPath('file://docs/storage/Users/currentUser/'), '/data/service/el2/100/hmdfs/account/files/Docs');
});

test('LOC-3 D-14 pickerUriToPath: 非用户文件区 URI / 空 / 非字符串 → \'\'(不可换算, 调用方给说明)', () => {
  assert.equal(pickerUriToPath('file://com.example.app/data/storage/el2/base/haps/entry/files'), '');
  assert.equal(pickerUriToPath('file://media/Photo/12/IMG_x.jpg'), '');
  assert.equal(pickerUriToPath(''), '');
  assert.equal(pickerUriToPath(undefined as unknown as string), '');
  // 前缀必须完整匹配(currentUserX 不算)
  assert.equal(pickerUriToPath('file://docs/storage/Users/currentUserX/a'), '');
});

test('LOC-3 D-14 isLocalKernelUrl: 回环 = 本机模式; 远程 / 空 = 非本机', () => {
  assert.equal(isLocalKernelUrl('http://127.0.0.1:7788'), '127.0.0.1');
  assert.equal(isLocalKernelUrl('http://localhost:7788/'), 'localhost');
  assert.equal(isLocalKernelUrl('http://192.168.161.1:7788'), '');
  assert.equal(isLocalKernelUrl(''), '');
  assert.equal(isLocalKernelUrl('garbage'), '');
});

test('LOC-3 D-14 uploadPathsOf: Windows uploadFiles L804-809 去重 + 上限 10', () => {
  assert.deepEqual(uploadPathsOf(['a'], ['a', 'b']), ['a', 'b']);
  const many = Array.from({ length: 12 }, (_, i) => 'f' + i);
  assert.equal(uploadPathsOf([], many).length, 10);
  assert.deepEqual(uploadPathsOf(['f0'], many).slice(0, 2), ['f0', 'f1']);
});

test('LOC-3 D-14 PickDir.ets 结构: FOLDER 选择模式 / 取消静默 / 不可换算给说明 / 添加后按路径找回', () => {
  assert.match(src, /DocumentSelectMode\.FOLDER/);
  assert.match(src, /maxSelectNumber: 1/);
  assert.match(src, /用户取消: 静默/);
  assert.match(src, /此目录不在用户文件区/);
  assert.match(src, /postJson<Object>\('\/api\/workspaces', req\)/);
  assert.match(src, /\.toLowerCase\(\) === lower/);
  assert.match(src, /'\/api\/workspaces'\)/);
});
