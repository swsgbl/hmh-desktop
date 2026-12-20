/** 双端 1:1 结构导出(parity-dump)的 schema 与界面清单单测。
 *  被测:apps/desktop/electron/main/parity-schema.ts(校验)、parity-dump-dom.ts(页面脚本)、parity.ts(界面 → 区域表)。
 *  evidence/parity/ 里有导出结果时顺带逐个校验(没有就跳过——单测不依赖跑过导出)。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { PARITY_REGION_IDS, PARITY_ROLES, validateParityDoc } from '../../apps/desktop/electron/main/parity-schema.ts';
import { dumpDomJs } from '../../apps/desktop/electron/main/parity-dump-dom.ts';
import { GALLERY_SURFACE_IDS, GALLERY_SURFACES, PARITY_SURFACE_IDS, PARITY_SURFACES } from '../../apps/desktop/electron/main/parity-surfaces.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const item = (role, name = 'x', bounds = [0, 0, 10, 10]) => ({ role, name, bounds });
const doc = (regions, over = {}) => ({ platform: 'windows', theme: 'dark', viewport: { w: 1160, h: 696 }, regions, ...over });
const region = (id, items = [item('button')]) => ({ id, items });

test('parity schema:合法文档零错误;role 与区域 id 都限定在集合内', () => {
  assert.deepEqual(validateParityDoc(doc([region('toolbar', PARITY_ROLES.map((role) => item(role)))])), []);
  assert.deepEqual(validateParityDoc(doc([])), []);
  const errs = validateParityDoc(doc([
    region('toolbar', [item('progressbar'), item('button', 'ok'), item('tab', '', [1, 2, 3])]),
    region('no-such-region'),
    region('toolbar'),
    { id: 'composer', items: [{ role: 'button', name: 7, bounds: [0, 0, -1, 0] }] },
  ], { theme: 'blue' }));
  assert.match(errs.join('\n'), /items\[0\]\.role: "progressbar" not in role set/);
  assert.match(errs.join('\n'), /items\[2\]\.bounds: \[1,2,3\]/);
  assert.match(errs.join('\n'), /id: "no-such-region" not in region set/);
  assert.match(errs.join('\n'), /duplicate toolbar/);
  assert.match(errs.join('\n'), /items\[0\]\.name: not a string/);
  assert.match(errs.join('\n'), /negative size/);
  assert.match(errs.join('\n'), /theme: "blue"/);
  assert.equal(validateParityDoc(null)[0], 'doc: not an object');
  assert.match(validateParityDoc({ platform: 'windows', theme: 'dark', viewport: { w: 0, h: 688 } })[0], /viewport/);
  assert.match(validateParityDoc({ platform: 'windows', theme: 'dark', viewport: { w: 1160, h: 696 } })[0], /regions: not an array/);
});

test('parity schema:区域 id 集合覆盖对照表 §3 的固定 id,外加各页签 / 向导界面的派生 id', () => {
  for (const id of ['toolbar', 'sidebar', 'inspector-tabs', 'inspector-overview', 'composer', 'menu-title', 'menu-more', 'menu-workspace',
    'menu-model', 'menu-session', 'settings-tabs', 'palette', 'shortcuts', 'wizard', 'toast']) assert.ok(PARITY_REGION_IDS.includes(id), `missing region id ${id}`);
});

test('parity surfaces:界面清单完整,每个区域 id 合法、选择器非空、顺序稳定', () => {
  const expected = [
    'main', 'title-menu', 'more-menu', 'workspace-menu', 'model-menu', 'session-menu', 'composer-menu',
    ...['overview', 'files', 'diff', 'evidence', 'logs', 'remote', 'repos'].map((t) => `inspector-${t}`),
    ...['general', 'appearance', 'kernel', 'approval', 'providers', 'about'].map((t) => `settings-${t}`),
    'palette', 'shortcuts',
    ...['welcome', 'detect', 'select', 'install', 'config', 'done'].map((t) => `wizard-${t}`),
    'toast',
  ];
  assert.equal([...PARITY_SURFACE_IDS].sort().join(','), [...new Set(expected)].sort().join(','));
  for (const surface of PARITY_SURFACE_IDS) {
    const regions = PARITY_SURFACES[surface];
    assert.ok(Array.isArray(regions) && regions.length > 0, `${surface}: no regions`);
    for (const r of regions) {
      assert.ok(PARITY_REGION_IDS.includes(r.id), `${surface}: region id ${r.id} not in set`);
      assert.ok(typeof r.sel === 'string' && r.sel !== '', `${surface}/${r.id}: empty selector`);
    }
  }
  // 主界面 = 五个固定区域按文档顺序;检查器 / 设置 / 向导各带自己的页签条或整卡
  assert.deepEqual(PARITY_SURFACES.main.map((r) => r.id), ['toolbar', 'sidebar', 'stream', 'inspector-tabs', 'inspector-overview', 'composer']);
  assert.deepEqual(PARITY_SURFACES['inspector-files'].map((r) => r.id), ['inspector-tabs', 'inspector-files']);
  assert.deepEqual(PARITY_SURFACES['settings-about'].map((r) => r.id), ['settings-tabs', 'settings-about']);
  assert.deepEqual(PARITY_SURFACES['wizard-done'].map((r) => r.id), ['wizard']);
});

test('parity surfaces:图库专用界面只在图库模式可选,区域 id 同样合法', () => {
  assert.deepEqual([...GALLERY_SURFACE_IDS], ['gallery-empty', 'gallery-drop', 'gallery-approval', 'gallery-narrow-820', 'gallery-unfocused']);
  for (const surface of GALLERY_SURFACE_IDS) {
    assert.ok(!PARITY_SURFACE_IDS.includes(surface), `${surface} must not leak into the standard list`);
    for (const r of GALLERY_SURFACES[surface]) assert.ok(PARITY_REGION_IDS.includes(r.id), `${surface}: region id ${r.id} not in set`);
  }
  assert.deepEqual(GALLERY_SURFACES['gallery-unfocused'].map((r) => r.id), PARITY_SURFACES.main.map((r) => r.id));
});

test('parity dump 脚本:是可解析的页面脚本,带上全部区域选择器', () => {
  const js = dumpDomJs(PARITY_SURFACES.main);
  assert.ok(js.length > 1000);
  // 只编译不执行:证明脚本能被解析成一个表达式
  assert.doesNotThrow(() => new Script(`(${js})`, { filename: 'parity-dump.js' }));
  for (const r of PARITY_SURFACES.main) assert.ok(js.includes(JSON.stringify(r.sel)), `selector missing: ${r.sel}`);
});

test('parity 导出结果:evidence/parity/*.json 全部符合 schema,且与文件名、界面清单一致', (t) => {
  const dir = join(root, 'evidence', 'parity');
  if (!existsSync(dir)) { t.skip('evidence/parity 不存在(尚未跑 node scripts/parity-dump.mjs)'); return; }
  const files = readdirSync(dir).filter((f) => /^win-.+\.json$/.test(f)).sort();
  if (files.length === 0) { t.skip('evidence/parity 里没有导出结果'); return; }
  for (const file of files) {
    const m = /^win-(.+)-(light|dark)(-en)?\.json$/.exec(file);
    assert.ok(m !== null, `unexpected file name ${file}`);
    const [, surface, theme] = m;
    assert.ok(surface in PARITY_SURFACES, `${file}: surface not in list`);
    const parsed = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    assert.deepEqual(validateParityDoc(parsed), [], file);
    assert.equal(parsed.platform, 'windows', file);
    assert.equal(parsed.theme, theme, file);
    // 对照表 §3:导出尺寸固定为内容区 1160×696(深开鸿验证机默认窗口内容区)——尺寸不同的两端没法逐项比对
    assert.deepEqual(parsed.viewport, { w: 1160, h: 696 }, `${file}: viewport`);
    assert.deepEqual(parsed.regions.map((r) => r.id), PARITY_SURFACES[surface].map((r) => r.id), `${file}: region order`);
    assert.ok(existsSync(join(dir, file.replace(/\.json$/, '.png'))), `${file}: 同名截图缺失`);
  }
});
