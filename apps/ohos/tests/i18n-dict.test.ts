import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { t, pickLocale, dictKeysMatch } from './i18n-dict.ts';

test('zh/en 字典键集一致(蓝本 typeof zh 锁形的运行时版)', () => {
  assert.ok(dictKeysMatch(), 'zh/en 键集不一致——补齐缺词条');
});

test('取词:zh 命中/en 命中/缺失回退 key', () => {
  assert.equal(t('comp.send', 'zh'), '发送');
  assert.equal(t('comp.send', 'en'), 'Send');
  assert.equal(t('__nope__', 'zh'), '__nope__');
});

test('系统语言映射:zh* → zh,其余 en', () => {
  assert.equal(pickLocale('zh-CN'), 'zh');
  assert.equal(pickLocale('ZH_HANT'), 'zh');
  assert.equal(pickLocale('en-US'), 'en');
  assert.equal(pickLocale(''), 'en');
});

test('关键 UI 词条与蓝本 1:1(抽查)', () => {
  // 蓝本 i18n.ts 原文抽查
  assert.equal(t('stream.turnSumSample', 'zh'), 'stream.turnSumSample'); // 缺失键回退(占位自检)
  assert.equal(t('side.loadMore', 'zh'), '加载更多');
  assert.equal(t('dock.logsHead', 'en'), 'Run logs (runtime line stream, last 200)');
});

test('FIX-5 远程页签 D-10: 说明行键存在(zh/en), 点了没用的按钮文案键已删', () => {
  // 直接读运行时字典 I18n.ets(tests/i18n-dict.ts 是旧子集, 不含 O3-5 词条)
  const src = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8');
  const count = (re: RegExp): number => (src.match(re) || []).length;
  assert.equal(count(/'dock\.remoteControlHint':/g), 2, 'dock.remoteControlHint 必须 zh/en 各一条');
  assert.match(src, /'dock\.remoteControlHint': '启动 \/ 停止远程访问,请在运行内核的电脑上操作。'/);
  assert.match(src, /'dock\.remoteControlHint': 'Start \/ stop remote access on the computer running the kernel\.'/);
  // 删除的死键: 按钮文案 / 仅刷新用的 toast 文案(全仓无消费方)
  for (const k of ['dock.remoteStart', 'dock.remoteStop', 'dock.remoteNoRuntime', 'dock.remoteUrlCopied']) {
    assert.equal(count(new RegExp(`'${k.replace('.', '\\.')}'`, 'g')), 0, `${k} 应已删除`);
  }
  // RemotePane.ets 不再有按钮 / act / busy
  const pane = readFileSync(new URL('../entry/src/main/ets/components/RemotePane.ets', import.meta.url), 'utf8');
  assert.ok(pane.includes("this.L('dock.remoteControlHint')"), 'RemotePane 说明行应引用 dock.remoteControlHint');
  assert.ok(!/this\.act\(|@State busy/.test(pane), 'RemotePane 不应残留 act()/busy');
});

test('FIX-6 Tooltip 文案 1:1 Windows: 新键 zh/en 在位, 旧自拟键已删, Toolbar/Sidebar 只引用新键', () => {
  const src = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8');
  const count = (re: RegExp): number => (src.match(re) || []).length;
  // 新键 zh/en 各一条(Windows i18n.ts zh L40/L41/L85/L86/L91/L93/L97-109; en L586/L587/L630/L631/L636/L638/L642-654)
  for (const k of ['tb.collapseDock', 'tb.expandDock', 'tb.collapseSidebar', 'tb.expandSidebar', 'tb.openDrawer', 'tb.closeDrawer',
    'tb.newInWs', 'tb.pickWs', 'tb.docTitle', 'tb.moreTitle', 'tb.hostDetail', 'tb.demoTip']) {
    assert.equal(count(new RegExp(`'${k.replace('.', '\\.')}'`, 'g')), 2, `${k} 必须 zh/en 各一条`);
  }
  assert.match(src, /'tb\.newInWs': '在「\{w\}」新建会话'/);
  assert.match(src, /'tb\.newInWs': 'New session in "\{w\}"/);
  assert.match(src, /'tb\.docTitle': '重命名 \/ 导出 \/ 归档当前会话'/);
  assert.match(src, /'tb\.docTitle': 'Rename \/ export \/ archive this session'/);
  assert.match(src, /'tb\.moreTitle': '更多\(新建会话、设置、语言、更新…\)'/);
  assert.match(src, /'tb\.moreTitle': 'More \(new session, settings, language, updates…\)'/);
  assert.match(src, /'tb\.collapseDock': '收起上下文'/);
  assert.match(src, /'tb\.expandDock': 'Show context'/);
  assert.match(src, /'tb\.hostDetail': 'runtime \{v\} · \{a\}'/);
  assert.match(src, /'tb\.demoTip': '点击连接真实 hmharness'/);
  assert.equal(count(/'tb\.new': 'New session'/g), 1, 'en tb.new 应为 Windows 原文 New session(小写 s)');
  // 过滤钮复用 O3-3 已有的 side.filterTip({l})
  assert.equal(count(/'side\.filterTip': '过滤:\{l\}'/g), 1);
  assert.equal(count(/'side\.filterTip': 'Filter: \{l\}'/g), 1);
  // 旧自拟键删除(全仓零消费方)
  for (const k of ['tb.sidebar', 'tb.tipWs', 'tb.tipNewInWs', 'tb.tipModel', 'tb.tipMore', 'tb.tipDoc', 'tb.tipHost', 'tb.tipHostOff', 'sb.filterTip']) {
    assert.equal(count(new RegExp(`'${k.replace('.', '\\.')}'`, 'g')), 0, `${k} 应已删除`);
  }
  // 消费方只引用新键
  const tb = readFileSync(new URL('../entry/src/main/ets/components/Toolbar.ets', import.meta.url), 'utf8');
  for (const k of ['tb.collapseSidebar', 'tb.expandSidebar', 'tb.openDrawer', 'tb.closeDrawer', 'tb.collapseDock', 'tb.expandDock', 'tb.newInWs', 'tb.pickWs', 'tb.docTitle', 'tb.moreTitle', 'tb.hostDetail', 'tb.demoTip']) {
    assert.ok(tb.includes(`'${k}'`), `Toolbar 应引用 ${k}`);
  }
  for (const k of ['tb.sidebar', 'tb.tipWs', 'tb.tipNewInWs', 'tb.tipModel', 'tb.tipMore', 'tb.tipDoc', 'tb.tipHost', 'tb.tipHostOff', 'tb.titleMenu']) {
    assert.ok(!tb.includes(`'${k}'`), `Toolbar 不应再引用 ${k}`);
  }
  // FIX-6 续做实机修正: tb.tipModel 已删但模型钮消费方漏改 → 设备上 tooltip 显示原始键名; 改用 Windows modelMenuTitle(切换模型 / Switch model)
  assert.ok(tb.includes("this.tipEnter('model', this.L('tb.modelMenuTitle'), h)"), '模型钮 tooltip 应为 tb.modelMenuTitle(切换模型)');
  assert.match(tb, /\.accessibilityText\(this\.L\('tb\.modelMenuTitle'\)\)/, '模型钮 a11y 应与 tooltip 同串');
  // FIX-6 续做实机修正: tipEnter(key) 的锚点 id 'tip-'+key 必须真的打在控件上, 否则 TipAnchor.byId 回 null → tooltip 永不显示(ws ▾ 实机漏)
  //   iconBtn 系(sidebar/inspector/settings/more) 走 .id('tip-' + o.key); 其余为字面量
  assert.match(tb, /\.id\('tip-' \+ o\.key\)/, 'iconBtn 应有 .id(tip-+key) 锚点');
  for (const k of ['new', 'ws', 'title', 'doc', 'host', 'approval', 'stop', 'model']) {
    assert.ok(tb.includes(`.id('tip-${k}')`) || tb.includes(`.id('tip-' + '${k}')`), `Toolbar 应有 .id('tip-${k}') 锚点`);
  }
  // 随状态现算: 方法出口读 @StorageProp(不是固定串)
  assert.match(tb, /@StorageProp\('sbVisible'\)/);
  assert.match(tb, /@StorageProp\('drawerOpen'\)/);
  assert.match(tb, /@StorageProp\('sbNarrow'\)/);
  assert.match(tb, /@StorageProp\('dockOpen'\)/);
  assert.match(tb, /@StorageProp\('hostVersion'\)/);
  assert.match(tb, /@StorageProp\('hostAddr'\)/);
  assert.match(tb, /@StorageProp\('hostLastError'\)/);
  const sb = readFileSync(new URL('../entry/src/main/ets/pages/Sidebar.ets', import.meta.url), 'utf8');
  assert.ok(sb.includes("this.L('side.filterTip').replace('{l}', this.filterLabel(this.filter))"), '过滤钮 tooltip 应为 过滤:{label}');
  assert.ok(!sb.includes("'sb.filterTip'"));
});

test('FIX-6 Menu.isActive 认 subId(父行保持高亮) / ⋯ 菜单宽 200 右缘不变 / Toast onLeave 重新计满', () => {
  const menu = readFileSync(new URL('../entry/src/main/ets/components/Menu.ets', import.meta.url), 'utf8');
  assert.match(menu, /return \(this\.hover === m\.id \|\| this\.subId === m\.id\) && !m\.disabled/);
  const ix = readFileSync(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  // ⋯ 菜单: menuW 200, originX 与 position 同为 winW-222 → 右缘 winW-22(与 240 宽 + winW-262 时一致)
  assert.match(ix, /menuW: 200,\s*\/\/ FIX-6[^]*?originX: this\.winW - 222,[^]*?\.position\(\{ x: this\.winW - 222, y: Metrics\.toolbarH - 2 \}\)/);
  assert.ok(!ix.includes('menuW: 240'), '⋯ 菜单不应再写死 240');
  const toast = readFileSync(new URL('../entry/src/main/ets/components/Toast.ets', import.meta.url), 'utf8');
  assert.match(toast, /this\.arm\(id, it\.durationMs\)/, 'onLeave 应重新计满 durationMs');
  assert.ok(!/elapsed/.test(toast), 'Toast 不应残留 elapsed 记账');
  assert.ok(!/starts\[/.test(toast), 'Toast 不应残留 starts 记账');
  // Index 发布侧栏可见性 / 抽屉 / 窄窗
  assert.match(ix, /@State @Watch\('onSbVisChanged'\) sidebarOpen/);
  assert.match(ix, /@State @Watch\('onSbVisChanged'\) drawerOpen/);
  assert.match(ix, /AppStorage\.setOrCreate\('sbVisible', this\.sidebarOpen\)/);
  assert.match(ix, /AppStorage\.setOrCreate\('sbNarrow', this\.isNarrow\(\)\)/);
});

test('FIX-7 新建会话占位行文案 = Windows sidebar.newSessionTitle(「新会话」/「New session」), I18n.ets zh/en 同在', () => {
  const src = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8');
  assert.ok(src.includes("'side.newTitle': '新会话'"), 'I18n.ets zh 缺 side.newTitle');
  assert.ok(src.includes("'side.newTitle': 'New session'"), 'I18n.ets en 缺 side.newTitle');
  // 运行时字典(本文件同构副本)与 I18n.ets 对齐
  assert.equal(t('side.newTitle', 'zh'), '新会话');
  assert.equal(t('side.newTitle', 'en'), 'New session');
});
test('FIX-16 向导检测页 / Provider 表单文案 1:1 Windows(SetupWizard.tsx L199-246 / L292-295, i18n.ts L220-225 / L310-319 / L764-769 / L853-862;Provider 表单那一段 LOC-F3m 起改指 ProviderSetup 组件与 set.required)', () => {
  const src = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8');
  const count = (re: RegExp): number => (src.match(re) || []).length;
  const has = (k: string, v: string): boolean => src.includes("'" + k + "': '" + v + "'");
  // 检测页: 停留 + 两行结果框 + 两单选(深开鸿无内置内核, 不列 useBundled)
  const detect: ReadonlyArray<readonly [string, string, string]> = [
    ['wiz.detecting', '正在检测本机 hmh 内核…', 'Detecting the local hmh kernel…'],
    ['wiz.detectFound', '检测到已安装 hmharness {v}', 'Detected hmharness {v} already installed'],
    ['wiz.detectFoundNote', '默认共享使用它(推荐)', 'Share and use it (recommended)'],
    ['wiz.useDetected', '使用它(默认勾选)', 'Use it (default)'],
    ['wiz.downloadNew', '仍要下载新版', 'Download a fresh copy instead'],
    ['wiz.notFound', '未检测到已安装的 hmh CLI', 'No installed hmh CLI detected'],
    ['wiz.next', '下一步', 'Next'],
  ];
  for (const [k, zh, en] of detect) {
    assert.ok(has(k, zh), k + ' zh 缺/不符: ' + zh);
    assert.ok(has(k, en), k + ' en 缺/不符: ' + en);
  }
  assert.equal(count(/'wiz\.useBundled':/g), 0, '深开鸿无内置精简内核, 不列 useBundled');
  // 向导的 Provider 表单与设置页共用同一个组件(LOC-F3m 起 = components/ProviderSetup.ets, 文案在 model/ProviderSetupText.ets, 同 Windows i18n.ts L.settings.setup*);
  // I18n.ets 里两边页面都用的只剩「必填」那一句 —— 照 Windows settings.required 的原话(i18n.ts L352 / L930)
  assert.ok(has('set.required', '名称、接口地址、模型必填'), 'set.required zh 缺/不符');
  assert.ok(has('set.required', 'Name, server address and model are required'), 'set.required en 缺/不符');
  // 旧自拟键已删
  for (const k of ['wiz.phName', 'wiz.phBaseUrl', 'wiz.phModel', 'wiz.phKey', 'wiz.required']) {
    assert.equal(src.includes("'" + k + "':"), false, k + ' 应已删除');
  }
  // LOC-F3m: 旧四字段表单的四个标签 / 四个占位 / 「保存 Provider」九个键随表单一起删(Windows 自 KEY1 起没有这些键)
  for (const k of ['set.providerName', 'set.providerBaseUrl', 'set.providerModel', 'set.providerApiKey', 'set.providerKeyPh', 'set.providerBaseUrlPh', 'set.providerModelPh', 'set.providerNamePh', 'set.saveProvider']) {
    assert.equal(src.includes("'" + k + "':"), false, k + ' 应已删除(LOC-F3m)');
  }
  // Wizard.ets: 本机模式配置页挂的是 ProviderSetup 组件(密钥框在组件里, 无眼睛), 页面自己不再画密钥框; 检测页两单选 + 下一步
  const wiz = readFileSync(new URL('../entry/src/main/ets/pages/Wizard.ets', import.meta.url), 'utf8');
  assert.ok(wiz.includes('ProviderSetup({ locale: this.locale, compact: true })'), 'Wizard.ets 本机模式配置页应挂 ProviderSetup 组件(紧凑布局)');
  assert.ok(!wiz.includes('InputType.Password'), 'Wizard.ets 自己还在画密码框(密钥框应在 ProviderSetup.ets 里)');
  assert.ok(wiz.includes("this.formHint = this.L('set.required')"), 'Wizard.ets 表单没填全应提示 set.required');
  assert.ok(wiz.includes("this.detectOptRow('use', this.L('wiz.useDetected'))") && wiz.includes("this.detectOptRow('new', this.L('wiz.downloadNew'))"));
  assert.ok(wiz.includes("this.L('wiz.detectFoundNote') + ' · ' + detectEntry()"), '结果框第二行 = note · 入口');
  assert.ok(wiz.includes("this.primaryBtn(this.L('wiz.next'), () => this.confirmDetectAction(this.detectChoice))"), '检测到后右下「下一步」');
  assert.equal(wiz.includes("this.store.baseUrl !== '' ? this.store.baseUrl : 'http://127.0.0.1:7788'"), false, '检测页地址不应再显示已保存 baseUrl');
});
