import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parityMap, ID_NAMES, PARITY_REGION_IDS, PR_ROLE_IDS } from '../scripts/parity-map.mjs';
import { parityDiff, alignByRole, diffRegion, parseKnown, surfaceTag } from '../../../scripts/parity-diff.mjs';
import { parseSize, checkViewport } from '../scripts/parity-dump.mjs';
import { decodeJpeg, encodeJpeg, cropRgb } from '../scripts/jpeg-lite.mjs';

// ---- 手写 dump 树(节点 = { type, id?, text?, hint?, bounds, clickable?, visible?, children? }) ----
const N = (type: string, bounds: string, extra: Partial<{ id: string; text: string; hint: string; clickable: boolean; visible: boolean; longClickable: boolean }> = {}, children: ReturnType<typeof N>[] = []) => ({
  attributes: { type, bounds, clickable: extra.clickable ?? false, longClickable: extra.longClickable ?? false, visible: extra.visible ?? true, id: extra.id ?? '', text: extra.text ?? '', hint: extra.hint ?? '' },
  children,
});
const B = (x: number, y: number, w: number, h: number) => `[${x},${y}][${x + w},${y + h}]`;

/** 演示态 main 界面的缩微版:原点 [106,58]。 */
function sampleDump() {
  return N('root', B(0, 0, 1280, 800), {}, [
    N('Stack', B(106, 58, 1160, 696), { id: 'p-root' }, [
      // 工具栏: 收起侧栏(图标 Row 查表) / 新建会话(Row 含 Text) / 会话操作 / 系统标题 Text / host 点 / 更多
      N('Row', B(106, 58, 1160, 44), { id: 'p-toolbar' }, [
        N('Row', B(114, 66, 36, 36), { id: 'tip-sidebar', clickable: true }, [N('Shape', B(122, 74, 20, 20))]),
        N('Row', B(150, 70, 92, 28), { id: 'tip-new', clickable: true }, [N('Text', B(160, 76, 72, 16), { text: '  新建会话  ' })]),
        N('Row', B(350, 74, 20, 20), { id: 'tip-doc', clickable: true }, [N('Path', B(355, 79, 10, 10))]),
        N('Text', B(380, 77, 60, 14), { text: '新会话' }),
        N('Circle', B(865, 80, 8, 8), { id: 'tip-host' }),
        N('Row', B(1053, 70, 96, 28), { id: 'tip-model', clickable: true }, [N('Text', B(1070, 76, 60, 14), { text: 'fake-m' })]),
        N('Row', B(1220, 66, 36, 36), { id: 'tip-more', clickable: true }, [N('Shape', B(1230, 76, 16, 16))]),
        N('Row', B(100, 66, 0, 0), { id: 'tip-zero', clickable: true }, [N('Text', B(100, 66, 0, 0), { text: '零尺寸' })]),
        N('Row', B(900, 66, 36, 36), { id: 'tip-hidden', clickable: true, visible: false }, [N('Text', B(905, 70, 20, 20), { text: '隐藏' })]),
        N('Row', B(940, 66, 36, 36), { clickable: true }, [N('Shape', B(950, 76, 16, 16))]),  // 无名可点容器:不输出
      ]),
      // 检查器: 容器(不输出) → 页签条 + 当前页签
      N('Column', B(900, 102, 366, 594), { id: 'p-inspector' }, [
        N('Row', B(900, 102, 366, 40), { id: 'p-inspector-tabs' }, [
          N('Row', B(914, 112, 36, 36), { id: 'tip-dock-0', clickable: true }, [N('Shape', B(924, 122, 16, 16))]),
          N('Row', B(950, 112, 36, 36), { id: 'tip-dock-1', clickable: true }, [N('Shape', B(960, 122, 16, 16))]),
        ]),
        N('Column', B(900, 142, 366, 554), { id: 'p-inspector-overview' }, [
          N('Text', B(914, 156, 60, 14), { text: '运行时' }),
          N('Text', B(914, 180, 80, 14), { text: 'host 状态' }),
          N('Text', B(914, 200, 80, 14), { text: '   ' }),            // 空白文字:不输出
          N('Toggle', B(1100, 220, 40, 22), { id: 'x', clickable: true, text: '自动批准' }),
        ]),
      ]),
      // 输入区: 「+」/ 输入框(hint = 占位) / 发送 / 提示文字
      N('Column', B(370, 600, 530, 154), { id: 'p-composer' }, [
        N('Row', B(394, 623, 28, 28), { id: 'tip-composer-add', clickable: true }, [N('Path', B(402, 631, 12, 12))]),
        N('TextArea', B(430, 615, 416, 44), { id: 'composer-input', hint: '任务输入' }),
        N('Row', B(854, 623, 28, 28), { id: 'tip-composer-send', clickable: true }, [N('Path', B(862, 631, 12, 12))]),
        N('Text', B(573, 675, 129, 12), { text: 'Enter 发送 · Shift+Enter 换行' }),
      ]),
      // 「更多」菜单: 标题行(text) + 两项 menuitem(label + shortcut) + 无名可点(不输出)
      N('Stack', B(1044, 106, 222, 200), { id: 'p-menu-more' }, [
        N('Column', B(1044, 106, 222, 200), {}, [
          N('Text', B(1054, 112, 80, 14), { text: '更多' }),
          N('Row', B(1049, 130, 212, 22), { clickable: true }, [
            N('Text', B(1060, 134, 52, 14), { text: '新建会话' }),
            N('Text', B(1200, 134, 44, 14), { text: 'Ctrl+N' }),
          ]),
          N('Row', B(1049, 152, 212, 22), { clickable: true }, [
            N('Text', B(1060, 156, 52, 14), { text: '设置…' }),
            N('Text', B(1200, 156, 40, 14), { text: 'Ctrl+,' }),
          ]),
          N('Row', B(1049, 174, 212, 1), { clickable: true }),           // 分隔:无名 → 不输出
          N('Button', B(1060, 180, 60, 20), { text: '按钮' }),
        ]),
      ]),
    ]),
  ]);
}

test('parity-map: viewport = p-root 尺寸; 所有 bounds 减 p-root 左上角并取整', () => {
  const doc = parityMap(sampleDump(), { theme: 'light' });
  assert.equal(doc.platform, 'ohos');
  assert.equal(doc.theme, 'light');
  assert.deepEqual(doc.viewport, { w: 1160, h: 696 });
  const tb = doc.regions.find((r) => r.id === 'toolbar')!;
  assert.deepEqual(tb.items[0].bounds, [8, 8, 36, 36]);        // [114,66] - [106,58]
  assert.deepEqual(tb.items.find((i) => i.name === '新会话')!.bounds, [274, 19, 60, 14]);
  for (const r of doc.regions) for (const it of r.items) { assert.ok(it.bounds.every((n) => Number.isInteger(n))); assert.ok(it.bounds[2] > 0 && it.bounds[3] > 0); }
});

test('parity-map: 每一种 role(Button / 图标 Row 查表 / Text / textbox=hint / Toggle / tab / img / menuitem)', () => {
  const doc = parityMap(sampleDump(), { theme: 'light' });
  const tb = doc.regions.find((r) => r.id === 'toolbar')!.items;
  assert.deepEqual(tb.map((i) => i.role), ['button', 'button', 'button', 'text', 'img', 'button', 'button']);
  assert.deepEqual(tb.map((i) => i.name), ['收起侧栏', '新建会话', '会话操作', '新会话', '已连接', 'fake-m', '更多']);
  const ov = doc.regions.find((r) => r.id === 'inspector-overview')!.items;
  assert.deepEqual(ov.map((i) => [i.role, i.name]), [['text', '运行时'], ['text', 'host 状态'], ['switch', '自动批准']]);
  const tabs = doc.regions.find((r) => r.id === 'inspector-tabs')!.items;
  assert.deepEqual(tabs.map((i) => [i.role, i.name]), [['tab', '总览'], ['tab', '文件']]);
  const comp = doc.regions.find((r) => r.id === 'composer')!.items;
  assert.deepEqual(comp.map((i) => [i.role, i.name]), [['button', '添加附件'], ['textbox', '任务输入'], ['button', '发送'], ['text', 'Enter 发送 · Shift+Enter 换行']]);
  const menu = doc.regions.find((r) => r.id === 'menu-more')!.items;
  assert.deepEqual(menu.map((i) => [i.role, i.name]), [['text', '更多'], ['menuitem', '新建会话 Ctrl+N'], ['menuitem', '设置… Ctrl+,'], ['button', '按钮']]);
});

test('parity-map: 文档顺序; 文字折叠空白; 无名节点 / 零尺寸 / visible=false / 容器不输出; 嵌套区域根不重复、容器区域(p-inspector)不输出', () => {
  const doc = parityMap(sampleDump(), { theme: 'light' });
  assert.deepEqual(doc.regions.map((r) => r.id), ['toolbar', 'inspector-tabs', 'inspector-overview', 'composer', 'menu-more']);
  const names = doc.regions.flatMap((r) => r.items.map((i) => i.name));
  for (const bad of ['零尺寸', '隐藏', 'tip-zero', 'tip-hidden']) assert.ok(!names.includes(bad), `should not emit ${bad}`);
  assert.ok(!names.some((n) => n === ''));                                // 没有无名项
  assert.equal(doc.regions.flatMap((r) => r.items).length, 7 + 2 + 3 + 4 + 4);
});

test('parity-map: --en 走英文表; 深色; 没有 p-root 时抛错', () => {
  const en = parityMap(sampleDump(), { theme: 'dark', locale: 'en' });
  assert.equal(en.theme, 'dark');
  assert.equal(en.regions.find((r) => r.id === 'toolbar')!.items[0].name, 'Collapse sidebar');
  assert.equal(en.regions.find((r) => r.id === 'inspector-tabs')!.items[1].name, 'Files');
  assert.throws(() => parityMap(N('root', B(0, 0, 10, 10)), { theme: 'light' }), /p-root/);
});

test('parity-map: ID_NAMES 覆盖源码里所有 tip-* 图标按钮 id 与 Windows aria-label 同源', () => {
  for (const [id, n] of Object.entries(ID_NAMES)) { assert.ok(n.zh && n.en, `${id} needs zh+en`); }
  assert.equal(ID_NAMES['tip-doc'].zh, '会话操作');
  assert.equal(ID_NAMES['tip-more'].zh, '更多');
  assert.equal(ID_NAMES['tip-inspector'].zh, '收起上下文');
  assert.equal(ID_NAMES['composer-input'].zh, '任务输入');
  assert.equal(ID_NAMES['tip-composer-add'].zh, '添加附件');
});

// O3-15: 设置页导出 —— 图标页签 tip-set-N → tab;分段容器 pr-group-<key> → group(名 = 行标签, 选项仍下钻输出);开关 pr-switch-<key> → switch(名 = 行标签)
test('parity-map: settings-tabs / pr-group / pr-switch 按设置页 a11y 语义导出', () => {
  const dump = N('root', B(0, 0, 1280, 800), {}, [
    N('Column', B(106, 58, 1160, 696), { id: 'p-root' }, [
      N('Row', B(386, 74, 600, 62), { id: 'p-settings-tabs' }, [
        N('Row', B(404, 86, 36, 36), { id: 'tip-set-0', clickable: true }, [N('Shape', B(414, 96, 16, 16))]),
        N('Row', B(440, 86, 36, 36), { id: 'tip-set-4', clickable: true }, [N('Shape', B(450, 96, 16, 16))]),
      ]),
      N('Column', B(386, 136, 600, 200), { id: 'p-settings-general' }, [
        N('Text', B(394, 108, 35, 15), { text: '通用' }),
        N('Text', B(306, 152, 196, 15), { text: '语言' }),
        N('Row', B(516, 145, 336, 28), { id: 'pr-group-set.lang' }, [
          N('Text', B(518, 147, 166, 24), { text: '中文', clickable: true }),
          N('Text', B(686, 147, 166, 24), { text: 'English', clickable: true }),
        ]),
        N('Text', B(306, 225, 486, 15), { text: '减弱动效' }),
        N('Toggle', B(916, 263, 38, 22), { id: 'pr-switch-set.reduceMotion' }),
      ]),
    ]),
  ]);
  const zh = parityMap(dump, { theme: 'light' });
  const tabs = zh.regions.find((r) => r.id === 'settings-tabs')!.items;
  assert.deepEqual(tabs.map((t) => [t.role, t.name]), [['tab', '通用'], ['tab', '模型服务']]);
  const en = parityMap(dump, { theme: 'light', locale: 'en' });
  assert.equal(en.regions.find((r) => r.id === 'settings-tabs')!.items[1].name, 'Providers');
  const gen = zh.regions.find((r) => r.id === 'settings-general')!.items;
  assert.deepEqual(gen.map((t) => `${t.role}:${t.name}`), [
    'text:通用', 'text:语言', 'group:语言', 'button:中文', 'button:English', 'text:减弱动效', 'switch:减弱动效',
  ]);
  // Windows 基准 win-settings-general-light.json: group 容器名 = 行标签「语言」, 不是选项文字
  assert.equal(ID_NAMES['pr-group-set.lang'].zh, '语言');
  assert.equal(ID_NAMES['pr-switch-set.reduceTransparency'].en, 'Reduce transparency');
  for (const id of ['tip-set-0', 'tip-set-1', 'tip-set-2', 'tip-set-3', 'tip-set-4', 'tip-set-5']) { assert.ok(ID_NAMES[id]?.zh && ID_NAMES[id]?.en, `${id} needs zh+en`); }
  // 源码同步: SettingsPage 的 segmented 容器 / Toggle 带 pr-* id, 四个分段调用都传 key
  const src = readFileSync(new URL('../entry/src/main/ets/pages/SettingsPage.ets', import.meta.url), 'utf8');
  assert.ok(src.includes(".id('pr-group-' + (o.key ?? ''))"));
  assert.equal((src.match(/key: 'set\.[A-Za-z]+'/g) || []).length, 4);
  assert.equal((src.match(/\.id\('pr-switch-set\.[A-Za-z]+'\)/g) || []).length, 2);
});

// LOC-F3m: 添加模型服务(components/ProviderSetup.ets, Windows components/ProviderSetup.tsx)—— 输入框 pv-<key> → textbox,名 = Windows aria-label(表值,不是占位示例);
//   chips 容器 pr-group-pv-chips → group「服务商」(Windows role=radiogroup aria-labelledby);chip 本身是带文字的可点容器 → button(Windows role=radio → button)
test('parity-map: 添加模型服务的输入框 textbox 名走 ID_NAMES(Windows aria-label), 不是 placeholder;chips = group + button', () => {
  const dump = N('root', B(0, 0, 1280, 800), {}, [
    N('Column', B(106, 58, 1160, 696), { id: 'p-root' }, [
      N('Column', B(386, 136, 600, 400), { id: 'p-settings-providers' }, [
        N('Text', B(306, 236, 64, 24), { text: '服务商' }),
        N('Flex', B(386, 236, 468, 54), { id: 'pr-group-pv-chips' }, [
          N('Row', B(386, 236, 74, 24), { id: 'pv-chip-zhipu', clickable: true }, [N('Row', B(387, 237, 72, 22), {}, [N('Text', B(397, 240, 53, 15), { text: '智谱 GLM' })])]),
          N('Row', B(466, 236, 125, 24), { id: 'pv-chip-deepseek', clickable: true }, [N('Row', B(467, 237, 123, 22), {}, [N('Text', B(477, 240, 104, 15), { text: 'DeepSeek' })])]),
        ]),
        N('Row', B(306, 300, 183, 19), { id: 'pv-key-page', clickable: true }, [N('Text', B(306, 302, 171, 15), { text: '还没有密钥?去 DeepSeek 创建' }), N('Shape', B(477, 303, 12, 12))]),
        N('Text', B(306, 306, 47, 16), { text: 'API Key' }),
        N('TextInput', B(418, 300, 436, 28), { id: 'pv-key', hint: '粘贴 API Key' }),
        N('Text', B(306, 344, 26, 16), { text: '模型' }),
        N('Row', B(418, 338, 436, 28), { id: 'pv-model', clickable: true }, [N('Text', B(430, 344, 40, 16), { text: 'deepseek-chat' })]),
        N('Row', B(306, 376, 548, 18), { id: 'pv-status' }, [N('Text', B(386, 376, 200, 18), { text: '已识别:DeepSeek · 2 个模型' })]),
        N('Row', B(306, 401, 38, 28), { id: 'pv-advanced', clickable: true }, [N('Row', B(306, 405, 38, 19), {}, [N('Shape', B(306, 409, 12, 12)), N('Text', B(320, 405, 24, 15), { text: '高级' })])]),
        N('Text', B(802, 401, 52, 28), { id: 'pv-save', text: '保存', clickable: true }),
      ]),
    ]),
  ]);
  const zh = parityMap(dump, { theme: 'light' }).regions.find((r) => r.id === 'settings-providers')!.items;
  // 与 Windows parity-dump-dom.ts 的规则逐项对:span「服务商」→ text;radiogroup → group(名 = aria-labelledby);radio → button(名 = 可见文字);
  // 链接钮 → button(可见文字);label 里的 span → text;input → textbox(名 = aria-label);role=status 容器 → 下钻成 text;summary → button;保存 → button
  assert.deepEqual(zh.map((i) => `${i.role}:${i.name}`), [
    'text:服务商', 'group:服务商', 'button:智谱 GLM', 'button:DeepSeek', 'button:还没有密钥?去 DeepSeek 创建',
    'text:API Key', 'textbox:API Key', 'text:模型', 'button:deepseek-chat', 'text:已识别:DeepSeek · 2 个模型', 'button:高级', 'button:保存',
  ]);
  const en = parityMap(dump, { theme: 'light', locale: 'en' }).regions.find((r) => r.id === 'settings-providers')!.items;
  assert.deepEqual(en.filter((i) => i.role === 'textbox').map((i) => i.name), ['API Key']);
  assert.equal(ID_NAMES['pv-key']?.en, 'API Key'); assert.equal(ID_NAMES['pv-model']?.en, 'Model');
  assert.equal(ID_NAMES['pv-name']?.en, 'Name'); assert.equal(ID_NAMES['pv-url']?.en, 'Server address');
  assert.equal(ID_NAMES['pr-group-pv-chips']?.en, 'Provider');
  // 没认出模型时模型是文本框:名走表(aria-label), 不是占位「填模型 ID」
  const textModel = N('root', B(0, 0, 1280, 800), {}, [
    N('Column', B(0, 0, 600, 400), { id: 'p-root' }, [N('Column', B(0, 0, 600, 400), { id: 'p-settings-providers' }, [
      N('TextInput', B(10, 10, 200, 28), { id: 'pv-model', hint: '填模型 ID' }),
      N('TextInput', B(10, 50, 200, 28), { id: 'pv-name', hint: '' }),
      N('TextInput', B(10, 90, 200, 28), { id: 'pv-url', hint: 'https://… 或 http://127.0.0.1:端口/v1' }),
    ])]),
  ]);
  assert.deepEqual(parityMap(textModel, { theme: 'light' }).regions[0].items.map((i) => i.name), ['模型', '名称', '接口地址']);
  assert.deepEqual(parityMap(textModel, { theme: 'light', locale: 'en' }).regions[0].items.map((i) => i.name), ['Model', 'Name', 'Server address']);
  // 源码同步: 输入框的导出 id = field @Builder 里的 o.key(四个 key 与表一致);chips 容器带导出 id;旧的 tip-field-pv-* 已不用
  const src = readFileSync(new URL('../entry/src/main/ets/components/ProviderSetup.ets', import.meta.url), 'utf8');
  assert.ok(src.includes('.id(o.key)'), 'field @Builder 应把 o.key 当结构导出 id');
  assert.deepEqual([...src.matchAll(/key: '(pv-[a-z]+)'/g)].map((m) => m[1]).sort(), ['pv-key', 'pv-model', 'pv-name', 'pv-url']);
  assert.ok(src.includes(".id('pr-group-pv-chips')"), 'chips 容器应带导出 id(pr-group-pv-chips)');
  assert.equal(ID_NAMES['tip-field-pv-name'], undefined, '旧的 tip-field-pv-* 不该再留在表里');
  const page = readFileSync(new URL('../entry/src/main/ets/pages/SettingsPage.ets', import.meta.url), 'utf8');
  assert.equal(page.includes(".id('tip-field-' + (o.key ?? ''))"), false, '设置页不该再有自己的表单字段(在组件里)');
});

// ---------------- parity-diff ----------------
const it = (role: string, name: string) => ({ role, name, bounds: [0, 0, 1, 1] });
const doc = (regions: { id: string; items: ReturnType<typeof it>[] }[]) => ({ platform: 'x', theme: 'light', viewport: { w: 1, h: 1 }, regions });

test('alignByRole: role 序列 LCS 对齐(同 role 必配; 跨类交叉时剩两边同类项)', () => {
  // button,text,button | button,button,text → LCS 长 2(button,button): 贪心先配 [0,0], text 跳过, 再配 [2,1]
  const r = alignByRole([it('button', 'a'), it('text', 't'), it('button', 'b')], [it('button', 'A'), it('button', 'B'), it('text', 't')]);
  assert.deepEqual(r.pairs, [[0, 0], [2, 1]]);
  assert.deepEqual(r.winLeft, [1]); assert.deepEqual(r.ohosLeft, [2]);
  const full = alignByRole([it('button', 'a'), it('text', 't')], [it('button', 'a'), it('text', 't')]);
  assert.deepEqual(full.pairs, [[0, 0], [1, 1]]); assert.deepEqual(full.winLeft, []); assert.deepEqual(full.ohosLeft, []);
});

test('parity-diff: 缺失区域 / 深开鸿多出的区域只列出不计数', () => {
  const r = parityDiff(doc([{ id: 'toolbar', items: [it('button', 'x')] }, { id: 'sidebar', items: [] }]), doc([{ id: 'toolbar', items: [it('button', 'x')] }, { id: 'toast', items: [] }]), '', 'main-light');
  assert.equal(r.lines.length, 1);
  assert.match(r.lines[0].line, /^\[main-light\] sidebar 缺失区域 /);
  assert.deepEqual(r.extraRegions, ['toast']);
  assert.equal(r.summary, 'DIFF main-light: 缺失 1 / 多余 0 / 顺序 0 / 名称 0 / 已登记 0');
  assert.equal(r.exitCode, 1);
});

test('parity-diff: 汇总行界面名从文件名取「<界面>-<主题>」(FIX-24, win-… 与 …-windows 两种都认)', () => {
  const one = () => doc([{ id: 'palette', items: [it('button', 'x')] }]);
  // evidence/parity/ 的实际命名: palette-light-windows.json(从 Windows 只读复制), 深开鸿 ohos-palette-light.json
  const a = parityDiff({ ...one(), fileName: 'palette-light-windows.json', platform: 'windows' }, { ...one(), platform: 'ohos' });
  assert.equal(a.tag, 'palette-light'); assert.match(a.summary, /^DIFF palette-light: /);
  // 旧命名 win-palette-light.json 仍认
  const b = parityDiff({ ...one(), fileName: 'win-shortcuts-dark.json' }, one());
  assert.equal(b.tag, 'shortcuts-dark');
  // Windows 文件名认不出 → 退到深开鸿文件名(去掉 ohos- 前缀与 -en 后缀)
  const c = parityDiff({ ...one(), platform: 'windows' }, { ...one(), fileName: 'ohos-more-menu-light-en.json' });
  assert.equal(c.tag, 'more-menu-light');
  // 都认不出 → platform 兜底; tagOverride 仍优先
  const d = parityDiff({ ...one(), platform: 'windows' }, { ...one(), platform: 'ohos' });
  assert.equal(d.tag, 'windows-vs-ohos'); assert.match(d.summary, /^DIFF windows-vs-ohos: /);
  assert.equal(parityDiff({ ...one(), platform: 'windows' }, one(), '', 'x-light').tag, 'x-light');
  assert.equal(surfaceTag(''), ''); assert.equal(surfaceTag('a/b/notes.json'), '');
});

test('parity-diff: 名称不符 / 缺失 / 多余 / 顺序不符 四类', () => {
  // win: m,m,text x,button A | ohos: m,m,button A,text y,button B
  // LCS(m,m,text,button) 长 4: x↔y 名称不符, A↔B 名称不符; ohos 多出 button A(第 3 位)→ 多余
  const win = doc([{ id: 'menu-more', items: [it('menuitem', '新建会话 Ctrl+N'), it('menuitem', '设置… Ctrl+,'), it('text', 'x'), it('button', 'A')] }]);
  const oh = doc([{ id: 'menu-more', items: [it('menuitem', '新建会话 Ctrl+N'), it('menuitem', '设置 Ctrl+,'), it('button', 'A'), it('text', 'y'), it('button', 'B')] }]);
  const r = parityDiff(win, oh, '', 'more-menu-light');
  // 实际 LCS 回溯: m↔m, m↔m(名称), x↔y(名称), A↔A(ok) → ohos 剩 button B → 多余
  // LCS 回溯: m↔m, m↔m(名称), text x↔text y(名称), button A↔button B(名称); ohos 剩 button A → 多余
  assert.deepEqual(r.lines.map((l) => l.kind), ['名称', '名称', '名称', '多余']);
  assert.ok(r.lines.some((l) => l.kind === '名称' && l.line === '[more-menu-light] menu-more 名称 menuitem 「设置… Ctrl+,」→「设置 Ctrl+,」'));
  assert.ok(r.lines.some((l) => l.kind === '多余' && l.ohos === 'A' && l.win === ''));
  assert.equal(r.summary, 'DIFF more-menu-light: 缺失 0 / 多余 1 / 顺序 0 / 名称 3 / 已登记 0');
  assert.equal(r.exitCode, 1);
  // 缺失: Windows 多一项深开鸿没有
  const r2 = parityDiff(win, doc([{ id: 'menu-more', items: [it('menuitem', '新建会话 Ctrl+N')] }]), '', 'm');
  assert.equal(r2.lines.filter((l) => l.kind === '缺失').length, 3);
  assert.equal(r2.lines.filter((l) => l.kind === '名称').length, 0);
});

test('diffRegion: 顺序不符 = role 序列交叉, 同 (role,name) 一边剩一边多', () => {
  // button A, text t, button B | button B, button A, text t → LCS 贪心配 A↔B, B↔A(名称×2), text t 两边各剩 → 顺序
  const d2 = diffRegion('t', 'r', [it('button', 'A'), it('text', 't'), it('button', 'B')], [it('button', 'B'), it('button', 'A'), it('text', 't')]);
  assert.deepEqual(d2.map((x) => x.kind), ['名称', '名称', '顺序']);
  assert.equal(d2[2].line, '[t] r 顺序 text 「t」→「t」');
  // 纯互换同类项: LCS 全配上 → 只会报名称不符(这是任务书算法的既定性质)
  const d3 = diffRegion('t', 'r', [it('button', 'A'), it('button', 'B')], [it('button', 'B'), it('button', 'A')]);
  assert.deepEqual(d3.map((x) => x.kind), ['名称', '名称']);
  assert.equal(diffRegion('t', 'r', [it('button', 'A')], [it('button', 'A')]).length, 0);
});

test('parity-diff: --known 正则命中归「已登记」, 注释/空行忽略, 行内 # 理由; 四项为 0 退出码 0', () => {
  const win = doc([{ id: 'toolbar', items: [it('img', '已连接 · runtime fake-0.0.0 · 127.0.0.1:50171'), it('button', 'x')] }]);
  const oh = doc([{ id: 'toolbar', items: [it('img', '已连接'), it('button', 'x')] }]);
  const known = [
    '# 会话/运行时数据内容',
    '',
    'toolbar 名称 img 「已连接 · runtime .+」 # 运行时端口/版本是数据内容',
    'toolbar 名称 button 「不存在」 # 坏正则故意不命中',
  ];
  const knownText = known.join('\n');   // 文件内容是多行字符串
  const r = parityDiff(win, oh, knownText, 'main-light');
  assert.equal(r.lines.length, 0);
  assert.equal(r.known.length, 1);
  assert.match(r.known[0].reason, /数据内容/);
  assert.equal(r.summary, 'DIFF main-light: 缺失 0 / 多余 0 / 顺序 0 / 名称 0 / 已登记 1');
  assert.equal(r.exitCode, 0);
  assert.deepEqual(parseKnown(knownText).map((k) => k.reason), ['运行时端口/版本是数据内容', '坏正则故意不命中']);
  // 坏正则:忽略,不抛
  assert.equal(parseKnown('toolbar ([unclosed').length, 0);
});

// ---------------- 源码静态检查: 区域 id 都在 ----------------
const ets = (p: string) => readFileSync(new URL(`../entry/src/main/ets/${p}`, import.meta.url), 'utf8');

test('源码: 每个 PARITY_REGION_IDS 区域都有 p-<id>(字面量; 拼出来的 p-inspector-<tab> / p-settings-<tab> 查构造式); 区域 id 与 Windows parity-schema 同集', () => {
  const all = ['pages/Index.ets', 'pages/Sidebar.ets', 'pages/DockPane.ets', 'pages/WorkspacePane.ets', 'pages/SettingsPage.ets', 'pages/Wizard.ets', 'components/Toolbar.ets', 'components/Composer.ets', 'components/ComposerMenu.ets', 'components/CmdkPanels.ets', 'components/Toast.ets'].map(ets).join('\n');
  // 动态区域: 源码里是 `'p-<前缀>-' + expr`; 对应的页签 id 必须都在 PARITY_REGION_IDS 里
  const dynamic: [string, string, string[]][] = [
    ['inspector-', "'p-inspector-' + DOCK_TAB_IDS[this.tab]", ['overview', 'files', 'diff', 'evidence', 'logs', 'remote', 'repos']],
    ['settings-', "'p-settings-' + this.tab", ['general', 'appearance', 'kernel', 'approval', 'providers', 'about']],
  ];
  for (const [prefix, ctor, tabs] of dynamic) {
    assert.ok(all.includes(ctor), `source missing ${ctor}`);
    for (const t of tabs) assert.ok(PARITY_REGION_IDS.includes(prefix + t), `region ${prefix}${t} not in set`);
  }
  const literal = PARITY_REGION_IDS.filter((id) => !dynamic.some(([p]) => id.startsWith(p) && id !== 'inspector-tabs'));
  for (const id of literal) assert.ok(all.includes(`.id('p-${id}')`), `source missing .id('p-${id}')`);
  // DOCK_TAB_IDS 与 Windows 页签 id 同序同值
  assert.match(ets('model/Cmdk.ets'), /DOCK_TAB_IDS: string\[\] = \['overview', 'files', 'diff', 'evidence', 'logs', 'remote', 'repos'\]/);
  // Windows 侧区域集(schema 导出)与本文件一致
  const winSchema = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/electron/main/parity-schema.ts', 'utf8');
  const winIds = [...winSchema.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).filter((s) => PARITY_REGION_IDS.includes(s));
  assert.deepEqual([...new Set(winIds)].sort(), [...PARITY_REGION_IDS].sort());
});

test('源码: 每个 p-* 区域 id 恰好出现一次(p-menu-workspace 有工具栏 + 侧栏两个入口, 同一时刻只开一个, 允许 2)', () => {
  const files = ['pages/Index.ets', 'pages/Sidebar.ets', 'pages/DockPane.ets', 'pages/WorkspacePane.ets', 'pages/SettingsPage.ets', 'pages/Wizard.ets', 'components/Toolbar.ets', 'components/Composer.ets', 'components/ComposerMenu.ets', 'components/CmdkPanels.ets', 'components/Toast.ets'];
  const seen = new Map<string, number>();
  for (const f of files) for (const m of ets(f).matchAll(/\.id\('(p-[a-z-]+)'/g)) seen.set(m[1], (seen.get(m[1]) ?? 0) + 1);
  for (const [id, n] of seen) assert.equal(n, id === 'p-menu-workspace' ? 2 : 1, `${id} appears ${n} times`);
  assert.equal(seen.get('p-root'), 1);
});

test('O3-14: 嵌套浮层区域(p-menu-composer 在 p-composer 内)独立输出, 容器不重复输出它的项; 非浮层嵌套(p-inspector-tabs 在 p-inspector 内)照旧', () => {
  const root = N('Column', B(0, 0, 1000, 700), { id: 'p-root' }, [
    N('Column', B(0, 0, 1000, 100), { id: 'p-composer' }, [
      N('Row', B(10, 10, 60, 20), { id: 'tip-composer-add', clickable: true }),
      N('Column', B(0, 20, 200, 66), { id: 'p-menu-composer' }, [
        N('Row', B(6, 26, 188, 28), { clickable: true }, [N('Text', B(20, 26, 100, 28), { text: '引用工作区文件' })]),
        N('Row', B(6, 54, 188, 28), { clickable: true }, [N('Text', B(20, 54, 100, 28), { text: '上传文件' })]),
      ]),
    ]),
    N('Column', B(800, 0, 200, 700), { id: 'p-inspector' }, [
      N('Row', B(800, 0, 200, 30), { id: 'p-inspector-tabs' }, [N('Text', B(800, 0, 50, 30), { text: '总览' })]),
    ]),
  ]);
  const doc = parityMap(root, { theme: 'light' });
  assert.deepEqual(doc.regions.map((r) => r.id), ['composer', 'menu-composer', 'inspector-tabs']);
  const menu = doc.regions.find((r) => r.id === 'menu-composer')!;
  assert.deepEqual(menu.items.map((i) => [i.role, i.name]), [['menuitem', '引用工作区文件'], ['menuitem', '上传文件']]);
  assert.deepEqual(doc.regions.find((r) => r.id === 'composer')!.items.map((i) => i.name), ['添加附件']);   // 菜单项不在容器里重复
});

test('O3-14: 命令面板角色 = Windows a11y(combobox / group / option); 名字: 搜索框走 ID_NAMES 搜索命令(不是占位「输入命令…」), 组名, 项 = 标签 + 快捷键', () => {
  const row = (label: string, sc: string, y: number) => N('Row', B(10, y, 500, 30), { clickable: true }, [N('Text', B(30, y, 200, 30), { text: label }), N('Text', B(400, y, 40, 30), { text: sc })]);
  const root = N('Column', B(0, 0, 1000, 700), { id: 'p-root' }, [
    N('Column', B(0, 0, 560, 400), { id: 'p-palette' }, [
      N('Row', B(0, 0, 560, 46), {}, [
        N('TextInput', B(10, 5, 470, 36), { id: 'tip-cmdk-search', hint: '输入命令…' }),
        N('Text', B(520, 15, 22, 16), { text: 'Esc' }),
      ]),
      N('Column', B(0, 46, 560, 100), {}, [
        N('Text', B(0, 54, 546, 24), { id: 'cmdk-group', text: '会话' }),
        row('新建会话', 'Ctrl+N', 80),
        row('停止当前任务', '', 110),
      ]),
    ]),
  ]);
  const doc = parityMap(root, { theme: 'light' });
  assert.deepEqual(doc.regions.find((r) => r.id === 'palette')!.items.map((i) => [i.role, i.name]), [
    ['combobox', '搜索命令'], ['text', 'Esc'], ['group', '会话'], ['text', '会话'], ['option', '新建会话 Ctrl+N'], ['option', '停止当前任务'],
  ]);
  // 同结构的容器区域(非 palette)可点容器仍是 button、输入框仍是 textbox
  const other = parityMap(N('Column', B(0, 0, 100, 100), { id: 'p-root' }, [N('Column', B(0, 0, 100, 100), { id: 'p-wizard' }, [row('安装', 'Ctrl+N', 10)])]), { theme: 'light' });
  assert.equal(other.regions.find((r) => r.id === 'wizard')!.items[0].role, 'button');
});

test('O3-14: cmdk-group 单个 Text 导出 group + 同名 text 两项 = Windows 每组标题的两个节点(role=group 容器 + 内层可见文字); bounds 相同', () => {
  const root = N('Column', B(0, 0, 400, 200), { id: 'p-root' }, [
    N('Column', B(0, 0, 400, 200), { id: 'p-palette' }, [
      N('Text', B(8, 10, 380, 24), { id: 'cmdk-group', text: '检查器' }),
      N('Row', B(8, 40, 380, 28), { clickable: true }, [N('Text', B(20, 40, 100, 28), { text: '上下文:总览' })]),
    ]),
  ]);
  const items = parityMap(root, { theme: 'light' }).regions.find((r) => r.id === 'palette')!.items;
  assert.deepEqual(items.map((i) => [i.role, i.name]), [['group', '检查器'], ['text', '检查器'], ['option', '上下文:总览']]);
  assert.deepEqual(items[0].bounds, items[1].bounds);
  // 空 id 的普通 Text 不受影响: 仍只导出一个 text(没有 group)
  const plain = parityMap(N('Column', B(0, 0, 100, 100), { id: 'p-root' }, [N('Column', B(0, 0, 100, 100), { id: 'p-palette' }, [N('Text', B(0, 0, 80, 20), { text: 'X' })])]), { theme: 'light' });
  assert.deepEqual(plain.regions.find((r) => r.id === 'palette')!.items.map((i) => [i.role, i.name]), [['text', 'X']]);
  // id 命中但没文字: 不导出(零尺寸/无名规则不变)
  const empty = parityMap(N('Column', B(0, 0, 100, 100), { id: 'p-root' }, [N('Column', B(0, 0, 100, 100), { id: 'p-palette' }, [N('Text', B(0, 0, 80, 20), { id: 'cmdk-group' })])]), { theme: 'light' });
  assert.deepEqual(empty.regions.find((r) => r.id === 'palette')!.items, []);
});
test('FIX-22: 可点且带自身文字的 Text → button(名字 = 自身文字); 不可点的 Text 仍是 text(CopyValue「当前会话」/ 检查器键值行)', () => {
  const root = N('Column', B(0, 0, 1000, 700), { id: 'p-root' }, [
    N('Column', B(800, 100, 200, 200), { id: 'p-inspector-overview' }, [
      N('Text', B(820, 100, 60, 14), { text: '当前会话' }),
      N('Text', B(920, 100, 80, 20), { text: 'web-mx88j5z7', clickable: true }),   // GroupCell.CopyValue: Text + onClick
      N('Text', B(920, 130, 40, 14), { text: '已完成' }),                           // KvRow 普通值: 不可点
    ]),
  ]);
  const ov = parityMap(root, { theme: 'light' }).regions.find((r) => r.id === 'inspector-overview')!;
  assert.deepEqual(ov.items.map((i) => [i.role, i.name]), [['text', '当前会话'], ['button', 'web-mx88j5z7'], ['text', '已完成']]);
  // 可点 Text 没有自身文字: 不输出(不是 button, 也不是空 text)
  const empty = parityMap(N('Column', B(0, 0, 100, 100), { id: 'p-root' }, [N('Column', B(0, 0, 100, 100), { id: 'p-stream' }, [N('Text', B(0, 0, 10, 10), { clickable: true })])]), { theme: 'light' });
  assert.deepEqual(empty.regions.find((r) => r.id === 'stream')!.items, []);
});

test('FIX-22: 显式角色 id pr-heading / pr-group / pr-option(只用于导出); 代码块拷贝钮 tip-code-copy 查表「拷贝代码」= Windows copyCodeAria', () => {
  const root = N('Column', B(0, 0, 1000, 700), { id: 'p-root' }, [
    N('Column', B(0, 0, 600, 500), { id: 'p-stream' }, [
      N('Text', B(10, 10, 100, 22), { text: '说明', id: 'pr-heading' }),                 // Markdown heading = Windows <h2>
      N('Row', B(500, 40, 24, 24), { id: 'tip-code-copy', clickable: true }, [N('Shape', B(506, 46, 12, 12))]),
      N('Text', B(12, 70, 120, 14), { text: 'export const answer = 42;' }),
    ]),
    N('Column', B(0, 0, 500, 400), { id: 'p-palette' }, [
      N('Text', B(0, 0, 100, 20), { text: '视图', id: 'pr-group' }),
      N('Row', B(0, 30, 200, 28), { id: 'pr-option', clickable: true }, [N('Text', B(10, 30, 80, 28), { text: '显示侧栏' })]),
    ]),
    N('Column', B(0, 0, 500, 600), { id: 'p-wizard' }, [
      N('Text', B(0, 0, 300, 26), { text: '欢迎使用', id: 'pr-heading' }),
    ]),
  ]);
  const doc = parityMap(root, { theme: 'light' });
  assert.deepEqual(doc.regions.find((r) => r.id === 'stream')!.items.map((i) => [i.role, i.name]), [['heading', '说明'], ['button', '拷贝代码'], ['text', 'export const answer = 42;']]);
  assert.deepEqual(doc.regions.find((r) => r.id === 'palette')!.items.map((i) => [i.role, i.name]), [['group', '视图'], ['option', '显示侧栏']]);
  assert.deepEqual(doc.regions.find((r) => r.id === 'wizard')!.items.map((i) => [i.role, i.name]), [['heading', '欢迎使用']]);
  assert.equal(ID_NAMES['tip-code-copy'].zh, '拷贝代码');
  assert.equal(ID_NAMES['tip-code-copy'].en, 'Copy code');
  // pr-* 不是区域根(p- 前缀), 不影响区域收集
  assert.deepEqual(Object.keys(PR_ROLE_IDS).every((k) => k.startsWith('pr-') && !k.startsWith('p-')), true);
});

test('FIX-22 源码: Markdown 标题 / 向导页标题带 pr-heading, 代码块拷贝钮带 tip-code-copy(都是导出用 id, 不改可见界面)', () => {
  assert.match(ets('components/stream/Markdown.ets'), /b\.kind === 'heading'[\s\S]{0,700}\.id\('pr-heading'\)/);
  assert.match(ets('pages/Wizard.ets'), /pageTitle\(label: string, lead: boolean\)[\s\S]{0,300}\.id\('pr-heading'\)/);
  // FIX-22 重拍: 拷贝钮声明序提到代码 Scroll 之前(= Windows a11y 树「拷贝代码」在代码文本前), zIndex(1) 保层叠
  // FIX-33: .id / .zIndex 之后插入了 opacity / hitTestBehavior / focus 属性(FIX-33 拷贝钮平时透明), 链到 .onClick 之间允许这些行
  assert.match(ets('components/stream/CodeBlock.ets'), /\.id\('tip-code-copy'\)[^\n]*\n\s*\.zIndex\(1\)[^\n]*\n(?:\s*\.[A-Za-z]+\([^\n]*\)[^\n]*\n)*\s*\.onClick\(\(\) => this\.copy\(\)\)/);
  assert.ok(ets('components/stream/CodeBlock.ets').indexOf(".id('tip-code-copy')") < ets('components/stream/CodeBlock.ets').indexOf('Scroll() {'), 'copy btn declared before code Scroll');
});

test('FIX-22 重拍: copyable 文本(clickable + longClickable)仍是 text — 用户消息 / Markdown 段落 / 列表项 / 代码行; 演示态 demo-out 流区 9 项 = Windows 同序', () => {
  const stream = (items: ReturnType<typeof N>[]) => parityMap(N('Column', B(0, 0, 600, 400), { id: 'p-root' }, [N('Column', B(0, 0, 600, 400), { id: 'p-stream' }, items)]), { theme: 'light' }).regions.find((r) => r.id === 'stream')!
  const d = stream([
    N('Text', B(120, 16, 160, 24), { text: '给代码块加一个拷贝按钮', clickable: true, longClickable: true }),   // 真机: 用户气泡里的 Text 本身 copyable
    N('Row', B(10, 60, 400, 30), { clickable: true }, [N('Shape', B(16, 68, 14, 14)), N('Text', B(34, 66, 60, 14), { text: 'read_file' }), N('Text', B(464, 66, 24, 14), { text: '1ms' })]),
    N('Text', B(10, 110, 514, 24), { text: '改动已完成,小结如下:', clickable: true, longClickable: true }),
    N('Text', B(10, 146, 514, 22), { id: 'pr-heading', text: '说明' }),
    N('Text', B(22, 178, 16, 24), { text: '•' }),   // 列表符号: 不输出(CSS ::marker 同义)
    N('Text', B(44, 178, 470, 24), { text: '新增 parseBlocks 解析器', clickable: true, longClickable: true }),
    N('Text', B(22, 206, 16, 24), { text: '•' }),
    N('Text', B(44, 206, 470, 24), { text: '代码块带拷贝按钮', clickable: true, longClickable: true }),
    N('Stack', B(12, 254, 502, 74), {}, [N('Row', B(490, 258, 24, 24), { id: 'tip-code-copy', clickable: true }), N('Scroll', B(12, 254, 502, 74), {}, [N('Text', B(24, 274, 490, 18), { text: 'export const answer = 42;', clickable: true, longClickable: true })])]),   // 真机: 代码块 Stack 不可点, 拷贝钮先声明
    N('Text', B(10, 342, 514, 16), { text: '1 回合 · 1 次工具' }),
  ])
  assert.deepEqual(d.items.map((i) => i.role), ['text', 'button', 'text', 'heading', 'text', 'text', 'button', 'text', 'text']) // • 不计, 拷贝钮在代码前 // • 不计
  assert.equal(d.items[2]['name'], '改动已完成,小结如下:')
  assert.equal(d.items[6]['name'], '拷贝代码')
  // 真机 dump 实证: 当前会话 CopyValue 是 clickable=true / longClickable=false → button(Windows web-mx88j5z7 是 button)
  const ov = parityMap(N('Column', B(0, 0, 300, 100), { id: 'p-root' }, [N('Column', B(0, 0, 300, 100), { id: 'p-inspector-overview' }, [N('Text', B(100, 10, 70, 20), { text: 'demo-out', clickable: true, longClickable: false })])]), { theme: 'light' })
  assert.equal(ov.regions.find((r) => r.id === 'inspector-overview')!['items'][0]['role'], 'button')
})

// ---------- FIX-23: parity-dump 尺寸保险 + --shot 裁图 ----------
test('FIX-23 parity-map: rootBounds = p-root 在屏幕上的 [x, y](裁图原点); viewport 仍是宽高', () => {
  const doc = parityMap(sampleDump(), { theme: 'light' });
  assert.deepEqual(doc.rootBounds, [106, 58]);
  assert.deepEqual(doc.viewport, { w: 1160, h: 696 });
  const zero = parityMap(N('Stack', B(0, 0, 1160, 696), { id: 'p-root' }), { theme: 'light' });
  assert.deepEqual(zero.rootBounds, [0, 0]);
});

test('FIX-23 parity-dump: parseSize 只认 <宽x高>; checkViewport 通过→null, 不符→提示含 hmhWin 与 --size', () => {
  assert.deepEqual(parseSize('1160x696'), { w: 1160, h: 696 });
  assert.deepEqual(parseSize('1170x712'), { w: 1170, h: 712 });
  for (const bad of ['', undefined, '1160', '1160*696', 'x696', '1160x', 'a x b', ' 1160x696 ']) assert.equal(parseSize(bad), null, String(bad));
  assert.equal(checkViewport({ w: 1160, h: 696 }, { w: 1160, h: 696 }), null);
  const msg = checkViewport({ w: 1170, h: 712 }, { w: 1160, h: 696 }, '1.2.3.4:5555')!;
  assert.match(msg, /1170x712 ≠ 1160x696/);
  assert.match(msg, /--ps hmhWin 1160x696/);
  assert.match(msg, /--size <宽x高>/);
  assert.match(msg, /1\.2\.3\.4:5555/);
});

test('FIX-23 jpeg-lite: encodeJpeg → decodeJpeg roundtrip(渐变 + 纯色块), 误差在质量 92 的范围内; cropRgb 按行裁且越界收敛', () => {
  const w = 40, h = 24;
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 3;
    rgb[p] = (x * 6) & 255; rgb[p + 1] = (y * 10) & 255; rgb[p + 2] = x < 20 ? 255 : 0;
  }
  const enc = encodeJpeg({ width: w, height: h, data: rgb }, 92);
  assert.equal(enc[0], 0xFF); assert.equal(enc[1], 0xD8);            // SOI
  assert.equal(enc[enc.length - 2], 0xFF); assert.equal(enc[enc.length - 1], 0xD9); // EOI
  // 0xFF 后面只能跟 0x00(字节填充)或标记高字节
  for (let i = 2; i < enc.length - 1; i++) if (enc[i] === 0xFF) assert.ok(enc[i + 1] === 0x00 || enc[i + 1] >= 0xC0, 'stray FF at ' + i);
  const dec = decodeJpeg(enc);
  assert.equal(dec.width, w); assert.equal(dec.height, h);
  let maxD = 0, sum = 0;
  for (let i = 0; i < rgb.length; i++) { const d = Math.abs(rgb[i] - dec.data[i]); if (d > maxD) maxD = d; sum += d; }
  assert.ok(maxD <= 12, 'maxDiff ' + maxD);
  assert.ok(sum / rgb.length < 1.5, 'avgDiff ' + (sum / rgb.length));
  const crop = cropRgb(dec, 5, 7, 20, 10);
  assert.equal(crop.width, 20); assert.equal(crop.height, 10);
  assert.equal(crop.data.length, 20 * 10 * 3);
  for (let r = 0; r < 10; r++) for (let c = 0; c < 20; c++) for (let ch = 0; ch < 3; ch++) {
    assert.equal(crop.data[(r * 20 + c) * 3 + ch], dec.data[((7 + r) * w + 5 + c) * 3 + ch]);
  }
  const clamped = cropRgb(dec, 30, 20, 50, 50);                     // 越界收敛到图像内
  assert.equal(clamped.width, 10); assert.equal(clamped.height, 4);
  assert.throws(() => cropRgb(dec, 100, 100, 10, 10), /empty crop/);
});
