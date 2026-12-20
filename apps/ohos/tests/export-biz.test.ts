import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// O3-11 导出 Markdown: 纯函数(文件名 / Toast 文案 / 退路路径)与 ExportBiz.ets 同构, 单测锁定。
// ExportBiz.ets 依赖 @kit.CoreFileKit, 无法在 node 直接 import → 读源码锁定实现要点 + 本地复刻函数做行为断言。
const src = readFileSync(new URL('../entry/src/main/ets/model/ExportBiz.ets', import.meta.url), 'utf8');

function exportFileName(sid: string): string {
  const s = typeof sid === 'string' ? sid : '';
  const safe = s.replace(/[^A-Za-z0-9._-]/g, '_');
  return 'hmh-' + safe + '.md';
}
function exportFallbackPath(filesDir: string, fileName: string): string {
  const dir = typeof filesDir === 'string' ? filesDir : '';
  const sep = dir.endsWith('/') ? '' : '/';
  return dir + sep + 'exports' + '/' + fileName;
}
function exportToastText(ok: boolean, p: string): string {
  return ok ? '已导出:' + p : '导出失败:' + p;
}

test('O3-11 exportFileName: Windows showSaveDialog defaultPath hmh-<sid>.md', () => {
  assert.equal(exportFileName('abc123'), 'hmh-abc123.md');
  assert.equal(exportFileName('a/b c'), 'hmh-a_b_c.md'); // 非法字符替换
  assert.equal(exportFileName(''), 'hmh-.md');
});

test('O3-11 exportToastText: Windows sidebar.exported / exportFailed 原文', () => {
  assert.equal(exportToastText(true, '/x/y.md'), '已导出:/x/y.md');
  assert.equal(exportToastText(false, 'boom'), '导出失败:boom');
});

test('O3-11 退路路径 filesDir/exports/<name>', () => {
  assert.equal(exportFallbackPath('/data/app/el2/100/base/x/haps/entry/files', 'hmh-a.md'), '/data/app/el2/100/base/x/haps/entry/files/exports/hmh-a.md');
  assert.equal(exportFallbackPath('/a/b/', 'n.md'), '/a/b/exports/n.md');
});

test('O3-11 ExportBiz.ets 结构: 走运行时 export.md, 不前端重拼; picker 空返回=取消静默; 退路沙箱', () => {
  assert.match(src, /getText\('\/api\/sessions\/'/);
  assert.match(src, /DocumentViewPicker/);
  assert.match(src, /\.save\(/);
  assert.match(src, /return\s+\/\/ 用户取消: 静默/);
  assert.match(src, /writeSandboxFile\(filesDir, name, md\)/);
  assert.match(src, /newFileNames: \[name\]/);
  // WinEnv.ctx 可空: 必须先判空再 new picker(O3-11 续做修复的构建错误)
  assert.match(src, /if \(ctx !== null\) \{\s*try \{\s*const docPicker = new picker\.DocumentViewPicker\(ctx\)/);
});
