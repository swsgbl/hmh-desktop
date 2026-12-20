// LOC-F2a 回归: WPROV1 的深开鸿 1:1 接线(读源码做断言; 写法同 tests/loc3td-tooltip-coverage.test.ts)。
// 纯函数(保存后自动选用 / 没有可用对话模型时拦下发送)见 tests/model-route.test.ts; 本文件只守界面那一层的接线:
// 设置页与向导的保存流程、顶栏模型按钮(有 1 个 Provider 就可点)、输入卡的提示行、发送前拦截、modelKnown 的发布、新增文案 zh / en。
// 错误卡(Windows 简报 §5.4)不在本棒(LOC-F3 按 WFB1 的最终样子做)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ets = join(here, '..', 'entry', 'src', 'main', 'ets');
const read = (...p: string[]): string => readFileSync(join(ets, ...p), 'utf8').replace(/\r\n/g, '\n');
const count = (src: string, needle: string): number => src.split(needle).length - 1;

test('设置页 doSaveProvider 与向导 saveProvider 走同一条流程 saveProviderThenSelect, 成功后的一句用 providerSavedHint', () => {
  const sp = read('pages', 'SettingsPage.ets');
  assert.ok(sp.includes("saveProviderThenSelect(this.store.api()"), 'SettingsPage: 保存走 saveProviderThenSelect');
  assert.ok(sp.includes("providerSavedHint("), 'SettingsPage: 成功后的一句用 providerSavedHint');
  assert.ok(sp.includes("import { saveProviderThenSelect, providerSavedHint, ProviderInput, SavedHintStrings } from '../model/ModelRoute'"), 'SettingsPage: 从 model/ModelRoute 引入');
  assert.ok(sp.includes("this.L('set.saveFailed').replace('{e}', res.error)"), 'SettingsPage: 失败 = set.saveFailed 的 {e} 换成 res.error');
  assert.ok(sp.includes('if (!res.ok) {'), 'SettingsPage: 失败那一支还在(!res.ok 才走 saveFailed)');
  assert.equal(count(sp, "this.pvMsg = this.L('set.saved')"), 0, 'SettingsPage: 不再用旧的 set.saved 自己拼(改由 providerSavedHint 出句; set.saved 只作为四句模板之一传进去)');

  const wz = read('pages', 'Wizard.ets');
  assert.ok(wz.includes("saveProviderThenSelect(this.store.api()"), 'Wizard: 保存走 saveProviderThenSelect');
  assert.ok(wz.includes("providerSavedHint("), 'Wizard: 成功后的一句用 providerSavedHint');
  assert.equal(count(wz, 'savedLine'), 4, 'Wizard: savedLine 字段声明 + 成功时存入 + 完成页渲染(条件一行 + 取值一行), 恰好 4 处');
  assert.ok(wz.includes("this.L('set.saveFailed').replace('{e}', res.error)"), 'Wizard: 失败 = set.saveFailed 的 {e} 换成 res.error');
  assert.ok(wz.includes('if (!res.ok) {'), 'Wizard: 失败那一支还在(!res.ok 才走 saveFailed)');
  assert.ok(wz.includes('this.store.adoptServerState(guarded)'), 'Wizard: 重读到的状态发布给主界面(refreshMainState 里)');
  // 顺序: 先让主界面重读一次状态, 再进完成页
  const i1 = wz.indexOf('this.savedLine = providerSavedHint(');
  const i2 = wz.indexOf('await this.refreshMainState()');
  const i3 = wz.indexOf("this.go('done')", i1);
  assert.ok(i1 > 0 && i2 > i1 && i3 > i2, 'Wizard: 存 savedLine → 重读状态 → go(done) 的先后还在');
  // 完成页: savedLine 在「默认使用…」那一行上方; 空串不渲染(跳过配置进来不显示)
  const done = wz.slice(wz.indexOf('doneBody() {'));
  const k1 = done.indexOf('if (this.savedLine !== \'\') {');
  const k2 = done.indexOf("this.noteBox(this.L('wiz.globalHomeNote'))");
  assert.ok(k1 > 0 && k2 > k1, '完成页: savedLine 那一行在 wiz.globalHomeNote 上方');
});

test('顶栏模型按钮: 有 1 个及以上 Provider 就渲染且可点; 没有当前模型时显示 tb.modelUnset', () => {
  const tb = read('components', 'Toolbar.ets');
  assert.ok(tb.includes('if (this.providerCount > 0) {'), '渲染条件 = providerCount > 0');
  assert.ok(tb.includes("this.L('tb.modelUnset')"), '按钮文字为空时 = tb.modelUnset');
  assert.ok(tb.includes('this.providerCount >= 1'), '悬停底色 / 可点的条件跟着改成 >= 1');
  assert.ok(tb.includes(".onClick(() => { if (this.providerCount >= 1) { this.fire('model') } })"), '点击处也带着 >= 1 的条件(0 个 Provider 时点不开)');
  assert.equal(count(tb, 'this.providerCount >= 2'), 0, '不再有 providerCount >= 2');
  assert.equal(count(tb, "if (this.currentModel !== '') {"), 0, '不再按 currentModel 非空决定渲不渲染');
  // 锚点 id 与提示文案不动
  assert.ok(tb.includes(".id('tip-' + 'model')"), 'tip-model 锚点还在');
  assert.ok(tb.includes("this.tipEnter('model', this.L('tb.modelMenuTitle'), h)"), '提示文案 tb.modelMenuTitle 不动');
});

test('Composer: noModel 为真时卡下缘换成居中的提示行(triangle-alert 12 橙字 + 文案 + 小号描边「去配置」), 两个锚点 id 在位', () => {
  const c = read('components', 'Composer.ets');
  assert.ok(c.includes('@Prop noModel: boolean = false'), '@Prop noModel');
  assert.ok(c.includes('onSetupModel: () => void = () => {}'), 'onSetupModel 回调');
  assert.ok(c.includes(".id('composer-no-model')"), '整行 id composer-no-model');
  assert.ok(c.includes(".id('composer-setup-model')"), '按钮 id composer-setup-model');
  assert.ok(c.includes("this.L('comp.noModel')"), '文案 comp.noModel');
  assert.ok(c.includes("this.L('comp.goSetup')"), '按钮 comp.goSetup');
  assert.ok(c.includes('this.onSetupModel()'), '点按钮调 onSetupModel');
  assert.ok(c.includes("'triangle-alert', side: 12, color: this.tc(Th.c.orangeText)"), '三角警告图标 12 橙字');
  // LOC-F3e:按 Windows 真实渲染(composer.css .composer-alert)提示文字是 callout、用 label, 只有图标是橙色(细节在 locf3e-composer.test.ts 里验)
  assert.equal(c.split('.fontColor(this.tc(Th.c.orangeText))').length - 1, 0, '提示文字不再用橙色');
  // 提示行在 if (this.noModel) 里, 原 footnote 在 else 里(noModel 为假时与现在一字不差)
  const i1 = c.indexOf('if (this.noModel) {');
  const i2 = c.indexOf("this.L(this.busy ? 'comp.hintBusy'");
  assert.ok(i1 > 0 && i2 > i1, 'footnote 那一行在 noModel 分支之后(else 里)');
});

test('WorkspacePane: noModel = needsModelSetup(modelKnown, currentModel); 发送最前面拦下; 「去配置」经信号让 Index 打开设置层并选模型服务页签', () => {
  const wp = read('pages', 'WorkspacePane.ets');
  assert.ok(wp.includes('@StorageProp(\'modelKnown\') modelKnown: boolean = false'), 'modelKnown 经 @StorageProp 订阅');
  assert.ok(wp.includes('needsModelSetup('), 'WorkspacePane 用到 needsModelSetup');
  assert.ok(wp.includes('if (needsModelSetup(this.modelKnown, this.currentModel)) { return }'), '发送路径最前面: 没有可用对话模型就直接返回');
  assert.ok(wp.includes('noModel: needsModelSetup(this.modelKnown, this.currentModel),'), '给 Composer 传 noModel');
  assert.ok(wp.includes('onSetupModel: () => this.openModelSetup(),'), '给 Composer 传 onSetupModel(接 openModelSetup)');
  const i1 = wp.indexOf('private async doSend(): Promise<void> {');
  const i2 = wp.indexOf('if (needsModelSetup(this.modelKnown, this.currentModel)) { return }');
  const i3 = wp.indexOf('this.sending = true');
  assert.ok(i1 > 0 && i2 > i1 && i3 > i2, '拦截在 sending = true 之前(不进运行态、草稿保留、不出现用户气泡)');
  // 「去配置」→ 信号 → Index
  assert.ok(wp.includes("AppStorage.setOrCreate('settingsTab', 'providers')"), 'WorkspacePane: 先选模型服务页签');
  assert.ok(wp.includes("AppStorage.setOrCreate('wpOpenSettingsRev', (AppStorage.get<number>('wpOpenSettingsRev') ?? 0) + 1)"), 'WorkspacePane: 发 wpOpenSettingsRev 信号让 Index 代开设置层');
  const ix = read('pages', 'Index.ets');
  assert.ok(ix.includes("@StorageProp('wpOpenSettingsRev') @Watch('onWpOpenSettings') wpOpenSettingsRev: number = 0"), 'Index: 订阅 wpOpenSettingsRev');
  assert.ok(ix.includes('private onWpOpenSettings(): void {'), 'Index: onWpOpenSettings');
  const j = ix.indexOf('private onWpOpenSettings(): void {');
  assert.ok(ix.slice(j, j + 400).includes("AppStorage.setOrCreate('settingsOpen', true)"), 'Index.onWpOpenSettings 打开设置层');
  assert.ok(ix.slice(j, j + 400).includes("AppStorage.setOrCreate('settingsTabRev', (AppStorage.get<number>('settingsTabRev') ?? 0) + 1)"), 'Index.onWpOpenSettings 让页签生效');
  assert.ok(ix.slice(j, j + 400).includes("AppStorage.setOrCreate('settingsTab', 'providers')"), 'Index.onWpOpenSettings 选中的是「模型服务」页签');
});

test('AppStore: 发布 currentModel 的同一处发布 modelKnown=true; hostState 不是 ready 时发布 false', () => {
  const s = read('model', 'AppStore.ets');
  assert.equal(count(s, "'modelKnown'"), 2, 'modelKnown 恰好发布两处');
  const i1 = s.indexOf("AppStorage.setOrCreate('currentModel', typeof st.model === 'string' ? st.model : '')");
  assert.ok(i1 > 0, 'currentModel 的发布点还在');
  const i2 = s.indexOf("AppStorage.setOrCreate('modelKnown', true)");
  assert.ok(i2 > i1 && i2 - i1 < 200, 'modelKnown=true 紧跟在发布 currentModel 的同一处');
  const i3 = s.indexOf("AppStorage.setOrCreate('hostState', connected ? 'ready' : 'off')");
  assert.ok(i3 > 0, 'hostState 的发布点还在');
  const i4 = s.indexOf("if (!connected) {", i3);
  const i5 = s.indexOf("AppStorage.setOrCreate('modelKnown', false)");
  assert.ok(i4 > i3 && i5 > i4 && i5 - i4 < 120, 'hostState 不是 ready 时发布 modelKnown=false');
});
