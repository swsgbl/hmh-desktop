// LOC-F3b 界面接线测试:发消息之后的反馈在界面上的那一层(WaitIndicator / ThinkingBlock / ErrorCardV7 / StreamItemsView /
// WorkspacePane 传参)在宿主机上跑不起来(引了 ArkUI 的套件),按源码逐处核对 —— 与 locf3-store-wiring.test.ts 同一种做法。
// 每一条断言对应 Windows WFB1 的一处:components/stream/WaitIndicator.tsx、ThinkingBlock.tsx、ErrorCard.tsx、
// ChatStream.tsx(UserBubble / renderItem / L181 empty / L200 等待占位)、stream.css(.wait-* / .think-* / .turn.user-queued /
// .turn-queued-tag / .turn.system / .err-*)、app.css(.status-chip / .status-failed / .status-stopped / .err-meta)。
// 能跑的判断(刷新键 / 展开清单 / 显示哪一句)在 stream-ui.test.ts 里验。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const E = '../entry/src/main/ets/';
const src = (rel: string): string => readFileSync(new URL(E + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const view = src('components/stream/StreamItemsView.ets');
const wait = src('components/stream/WaitIndicator.ets');
const think = src('components/stream/ThinkingBlock.ets');
const card = src('components/stream/ErrorCardV7.ets');
const pane = src('pages/WorkspacePane.ets');
const icon = src('components/LucideIcon.ets');
const i18n = src('model/I18n.ets');

/** 从某个方法签名起到下一个方法(行首两格 + 标识符/注释开头)为止的函数体 */
const body = (text: string, signature: string): string => {
  const i = text.indexOf(signature);
  assert.ok(i >= 0, `找不到: ${signature}`);
  const rest = text.slice(i + signature.length);
  const m = /\n  (?:\/\*\*|@|private |aboutTo|build\()/.exec(rest);
  return rest.slice(0, m ? m.index : rest.length);
};
const need = (text: string, snippet: string, why: string): void => {
  assert.ok(text.includes(snippet), `${why} —— 找不到: ${snippet.slice(0, 90)}`);
};

test('StreamItemsView:新添等待 / 排队两个入参与「去配置」回调;key 换成 itemSegKey(带会变的内容)', () => {
  need(view, '@Prop wait: WaitState | null = null', '发出之后、第一段内容之前的等待');
  need(view, '@Prop queuedId: string = \'\'', '内核排队中的那条用户消息');
  need(view, 'onSetupModel: () => void = () => {}', '失败卡里的「去配置」');
  need(view, 'itemSegKey(si, s.item, this.queuedId, this.openThink, this.openErr) : toolSegKey(si, s.tools, this.openIds)', '非工具段的 key');
  need(view, "import { itemSegKey, idIn, idSet } from '../../model/StreamUi'", 'key 与展开清单的函数从纯函数文件来');
  need(view, '@State openThink: string[] = []', '思考块的展开态由本组件持有');
  need(view, '@State openErr: string[] = []', '失败卡的展开态由本组件持有');
});

test('StreamItemsView:等待占位排在列表末尾、流式缓冲之后;wait 为 null 时不存在', () => {
  const block = 'if (this.wait !== null) {\n        WaitIndicator({ wait: this.wait, locale: this.locale })\n      }';
  need(view, block, '占位');
  const iWait = view.indexOf('WaitIndicator({ wait: this.wait');
  const iStream = view.indexOf('MarkdownView({ text: this.streamBuf');
  const iEnd = view.indexOf(".width('100%')\n    .alignItems(HorizontalAlign.Start)\n  }", iStream);
  assert.ok(iStream > 0 && iWait > iStream && iWait < iEnd, '占位在流式缓冲之后、列表 Column 之内(Windows ChatStream L197-201)');
  assert.equal(view.split('WaitIndicator({').length - 1, 1, '只有这一处');
});

test('StreamItemsView:排队中的用户气泡 —— 外包一层靠右的纵向容器(间距 4),气泡下一行小胶囊「排队中」', () => {
  const b = body(view, "if (it.kind === 'user') {");
  need(b, "if (this.queuedId !== '' && it.id === this.queuedId) {", '只有排队标记指着的那条才包');
  need(b, 'Column({ space: 4 }) {\n          this.userBubble(it)', '气泡与胶囊上下排, 间距 4(.turn.user-queued)');
  const tag = b.slice(b.indexOf("Text(this.L('stream.queuedTag'))"));
  for (const s of ['.fontSize(Metrics.fontSubhead)', '.fontWeight(FontWeight.Medium)', ".fontColor(this.tc(Th.c.label2))", '.height(18)', '.padding({ left: 7, right: 7 })', '.borderRadius(Metrics.radiusFull)', '.backgroundColor(this.tc(Th.c.fillSecondary))', '.alignSelf(ItemAlign.End)']) {
    need(tag.slice(0, tag.indexOf('.id(')), s, '.turn-queued-tag');
  }
  need(b, ".width('100%')\n        .alignItems(HorizontalAlign.End)", '容器靠右');
  need(view, 'this.userBubble(it)\n      }', '不在排队中的照旧只有一个气泡');
});

test('StreamItemsView:思考块 / 失败卡的展开态从本组件的清单读,点击经回调改清单', () => {
  need(view, 'open: idIn(this.openThink, it.id)', '思考块');
  need(view, 'onToggle: (id: string, o: boolean) => this.onThinkToggle(id, o)', '思考块');
  need(view, 'open: idIn(this.openErr, it.id)', '失败卡');
  need(view, 'onToggle: (id: string, o: boolean) => this.onErrToggle(id, o)', '失败卡');
  need(view, 'this.openThink = idSet(this.openThink, id, open)', '改清单');
  need(view, 'this.openErr = idSet(this.openErr, id, open)', '改清单');
});

test('StreamItemsView:换会话时展开态不带过去(Windows <details> 的状态随节点销毁)', () => {
  need(view, "@Watch('onSessionChange') sessionId: string = ''", '换会话的钩子');
  const b = body(view, 'private onSessionChange(): void {');
  need(b, 'this.openThink = []', '清思考块的展开态');
  need(b, 'this.openErr = []', '清失败卡的展开态');
});

test('StreamItemsView:失败卡 = system turn(pad 12×16, 圆角 10, bg-elevated, shadow-sm)里放 ErrorCardV7 + 溯源行;不再显示错误码标签', () => {
  const b = body(view, "else if (it.kind === 'error') {");
  need(b, 'ErrorCardV7({', '失败卡正文');
  need(b, 'onSetupModel: () => {\n            this.onSetupModel()\n          }', '「去配置」往上传');
  need(b, "this.L('stream.errMeta').replace('{s}', it.sessionId).replace('{r}', it.runId)", '溯源行(会话 · 运行)');
  need(b, '.fontFamily(FontStack.mono)', '溯源行 mono');
  need(b, '.margin({ top: 6 })', '.err-meta 上边距 6');
  need(b, '.padding({ left: 16, right: 16, top: 12, bottom: 12 })', '.turn.system 内边距');
  need(b, '.borderRadius(Metrics.radiusCard)', '.turn.system 圆角 10');
  need(b, '.backgroundColor(this.tc(Th.c.bgElevated))', '.turn.system 底色');
  assert.equal(/it\.code/.test(b), false, '旧的「错误码当标签」写法已去掉');
  assert.equal(view.includes('Th.c.dangerBg'), false, '旧的红底胶囊已去掉');
});

test('ThinkingBlock:折叠成一行 = Brain 16 secondary + 标题(正文 13 / label)+ 进行中才有的单行预览(callout secondary)+ 右箭头 12(展开转 90°)', () => {
  need(think, "LucideIcon({ name: 'brain', side: 16, color: this.tc(Th.c.label2) })", '.think-icon');
  need(think, '.fontSize(Metrics.fontBody)\n          .fontColor(this.tc(Th.c.label))\n          .maxLines(1)', '.think-title');
  const row = body(think, 'block(it: StreamItem) {');
  need(row, 'if (it.thinkEndedAt < 0) {', '预览只在思考进行中显示');
  need(row, 'Text(thinkingPreview(it.text))', '.think-preview 取最新一行');
  need(row, '.fontSize(Metrics.fontCallout)\n            .fontColor(this.tc(Th.c.label2))\n            .layoutWeight(1)\n            .maxLines(1)\n            .textOverflow({ overflow: TextOverflow.Ellipsis })', '.think-preview 单行省略');
  need(row, "LucideIcon({ name: 'chevron-right', side: 12, color: this.tc(Th.c.label3) })\n          .rotate({ angle: this.open ? 90 : 0 })", '.tool-caret');
  need(row, '.constraintSize({ minHeight: 30 })\n      .padding({ left: 10, right: 8, top: 4, bottom: 4 })', '.think-row');
  need(row, 'Row({ space: 8 })', '.think-row gap 8');
  need(think, 'this.onToggle(it.id, !this.open)', '点击 = 展开收起, 经回调改父组件的清单');
  need(think, '.borderRadius(Metrics.radiusCard)\n    .backgroundColor(this.tc(Th.c.fillTertiary))', '.think-block');
  need(think, "import { thinkTitle } from '../../model/StreamUi'", '标题用纯函数');
});

test('ThinkingBlock:展开体 = 分组单元格里的全文(正文 13 / 行高 1.5, secondary, 最高 220 内滚动, 可选中)', () => {
  const b = body(think, 'block(it: StreamItem) {');
  need(b, 'if (this.open) {', '展开体直接写在 build 里');
  need(b, '.lineHeight(19.5)', '13 × 1.5');
  need(b, '.fontSize(Metrics.fontBody)\n              .lineHeight(19.5)\n              .fontColor(this.tc(Th.c.label2))', '.think-text');
  need(b, '.constraintSize({ maxHeight: 220 })', '最高 220');
  need(b, '.copyOption(CopyOptions.LocalDevice)', '可选中');
  need(b, '.padding({ left: 10, right: 10, top: 8, bottom: 8 })\n          .backgroundColor(this.tc(Th.c.bgGroupedCell))\n          .borderRadius(Metrics.radiusMd)', '.think-text 内边距与底色');
  need(b, '.padding({ left: 6, right: 6, bottom: 6 })', '.think-body');
});

test('ErrorCardV7:状态胶囊(高 22 / 内边距 9 / 圆角 full / fill-secondary / callout)+ 同色 6px 圆点;失败 red-text、已停止 gray-text', () => {
  const chip = body(card, 'chip(it: StreamItem) {');
  need(chip, '.height(Metrics.controlHSm)', '.status-chip 高 22');
  need(chip, '.padding({ left: 9, right: 9 })', '.status-chip 内边距 0 9');
  need(chip, '.borderRadius(Metrics.radiusFull)', '圆角 full');
  need(chip, '.backgroundColor(this.tc(Th.c.fillSecondary))', '底色');
  need(chip, '.fontSize(Metrics.fontCallout)', '字号 callout');
  need(chip, 'Row({ space: 6 })', '圆点与文字间距 6');
  need(chip, 'Row().width(6).height(6).borderRadius(3).linearGradient(Th.solid(this.chipColor(it)))', '圆点与文字同色');
  need(chip, "this.L('stream.errKind.' + failureKind(it.failures, it.stopped))", '一句人话, 按 failureKind');
  need(chip, '.margin({ bottom: 6 })', '.status-chip 下边距 6');
  need(card, "failureKind(it.failures, it.stopped) === 'stopped' ? Th.c.grayText : Th.c.redText", '.status-stopped / .status-failed');
  assert.equal(/UNKNOWN/.test(card.slice(card.indexOf('@Component'))), false, '不再单独显示错误码');
});

test('ErrorCardV7:地址无效多一行说明(下边距 10);「去配置」只给地址无效 / 连不上;动作行间距 12、下边距 8', () => {
  const b = body(card, 'card(it: StreamItem) {');
  need(b, "if (failureKind(it.failures, it.stopped) === 'invalid_url') {", '只有地址无效才有说明');
  need(b, "this.L('stream.errModelHint')", '说明文字');
  need(b, '.fontSize(Metrics.fontBody)\n          .lineHeight(19.5)\n          .fontColor(this.tc(Th.c.label2))\n          .margin({ bottom: 10 })', '.err-hint');
  need(b, 'Row({ space: 12 })', '.err-actions gap 12');
  need(b, ".margin({ bottom: 8 })", '.err-actions 下边距 8');
  need(b, 'if (this.needSetup(it)) {', '按钮按条件出现');
  need(card, "return kind === 'invalid_url' || kind === 'unreachable'", '条件 = 地址无效或连不上');
  const btn = b.slice(b.indexOf("Button(this.L('comp.goSetup'))"));
  for (const s of ['.fontSize(Metrics.fontCallout)', '.height(Metrics.controlHSm)', '.padding({ left: 8, right: 8, top: 0, bottom: 0 })', '.borderRadius(Metrics.radiusSm)', '.backgroundColor(this.tc(Th.c.bgElevated))', '.border({ width: 1, color: this.tc(Th.c.stroke) })', 'this.onSetupModel()']) {
    need(btn.slice(0, btn.indexOf(".id('error-setup-model')")), s, '「去配置」小钮(与输入区那颗同一个样式)');
  }
});

test('ErrorCardV7:「查看详情」(callout / accent-text)点开才是原始错误 —— 每条一块(首块上边距 8, 块间 6;pad 8×10, 最高 160 内滚动, 圆角 8, bg-code, mono, 可选中)', () => {
  const b = body(card, 'card(it: StreamItem) {');
  need(b, "Text(this.L('stream.errDetails'))\n            .fontSize(Metrics.fontCallout)\n            .fontColor(this.tc(Th.c.accentText))", '.err-raw summary');
  need(b, 'this.onToggle(it.id, !this.open)', '点击 = 展开收起');
  need(b, 'if (this.open) {', '默认折叠');
  need(b, 'Column({ space: 6 })', '块间 6');
  need(b, "ForEach(it.failures, (f: FailureEntry) => {", '每条失败一块');
  need(b, "Text(f.code + '\\n' + f.message)", '块里 = 错误码换行原话');
  need(b, '.fontSize(Metrics.fontCode)\n                    .lineHeight(Metrics.codeLH)\n                    .fontFamily(FontStack.mono)\n                    .fontColor(this.tc(Th.c.label))', 'mono 12 / label');
  need(b, '.constraintSize({ maxHeight: 160 })', '最高 160');
  need(b, '.copyOption(CopyOptions.LocalDevice)', '可选中');
  need(b, '.padding({ left: 10, right: 10, top: 8, bottom: 8 })\n                .backgroundColor(this.tc(Th.c.bgCode))\n                .borderRadius(Metrics.radiusMd)', '.err-raw pre');
  need(b, ".margin({ top: 8 })", '首块上边距 8');
});

test('WaitIndicator:三个 6px 圆点(label3, 间距 4)整体呼吸 + 一行状态文字(正文 13 secondary);行高 ≥ 30、间距 10', () => {
  const b = body(wait, 'build() {');
  need(b, 'Row({ space: 10 })', '.turn.wait gap 10');
  need(b, 'Row({ space: 4 })', '.wait-dots gap 4');
  assert.equal(b.split('Row().width(6).height(6).borderRadius(3).backgroundColor(this.tc(Th.c.label3))').length - 1, 3, '三个圆点');
  need(b, '.opacity(this.lit ? 1 : 0.35)', 'hmh-wait 0.35 ↔ 1');
  need(b, '.animation({ duration: Th.dur(DOT_FADE_MS), curve: Curve.EaseInOut })', '减弱动效时不动');
  need(b, '.fontSize(Metrics.fontBody)\n          .fontColor(this.tc(Th.c.label2))', '.wait-text');
  need(b, ".constraintSize({ minHeight: 30 })", 'min-height 30');
});

test('WaitIndicator:计时器只在占位存在期间运行 —— 出现时起(每秒),消失时两个都清;减弱动效时圆点静止', () => {
  const appear = body(wait, 'aboutToAppear(): void {');
  const gone = body(wait, 'aboutToDisappear(): void {');
  need(appear, '}, 1000)', '每秒刷新已等待秒数');
  need(appear, '}, DOT_FADE_MS)', '呼吸半程');
  need(wait, 'const DOT_FADE_MS = 800', '1.6s = 两个半程');
  need(appear, 'if (Th.dur(DOT_FADE_MS) === 0) {\n      this.lit = true', '减弱动效: 静止在全亮');
  need(gone, 'clearInterval(this.tickTimer)', '清计时器');
  need(gone, 'clearInterval(this.dotTimer)', '清呼吸');
  need(wait, 'const u = waitText(w, this.now)', '显示哪一句用纯函数');
});

test('WorkspacePane:把等待 / 排队标记 / 「去配置」传给会话流;空状态要「没有条目、没在流式、也没有等待占位」才显示', () => {
  const b = body(pane, 'stream(themeRev: number) {');
  const call = b.slice(b.indexOf('StreamItemsView({'));
  need(call.slice(0, call.indexOf('})')), 'wait: this.chat.wait,', '传等待状态');
  need(call.slice(0, call.indexOf('})')), 'queuedId: this.chat.queuedId,', '传排队标记');
  need(call.slice(0, call.indexOf('})')), 'onSetupModel: () => { this.openModelSetup() },', '失败卡里的「去配置」打开设置 › 模型服务');
  // LOC-F3d:空状态条件收进了页面方法 streamEmpty()(定义本身在 locf3e-empty-state.test.ts 里验), 这里三处都按它判
  assert.equal(b.split('if (this.streamEmpty()) {').length - 1, 1, '空状态块按 streamEmpty() 显示');
  assert.equal(b.split('if (!this.streamEmpty()) {').length - 1, 1, '空的列表按「不是空状态」才挂');
  assert.equal(b.split('.align(this.streamEmpty() ? Alignment.Center : Alignment.Top)').length - 1, 1, '会话流 Scroll 在空状态时内容居中');
  assert.equal(b.split('this.chat.items.length === 0 && !this.chat.streaming && this.chat.wait === null').length - 1, 0, '页面里不再手写空状态条件');
  assert.equal(b.split('!this.chat.streaming) {').length - 1, 0, '旧的空状态条件已去掉');
});

test('LucideIcon:brain 图标的 path 与 Windows 用的 lucide-react 1.87.0 brain.mjs 相同(8 个子路径拼成, 都用绝对 M)', () => {
  const want = 'M12 18V5M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4M17.707 6.294A3 3 0 1 0 12 5a3 3 0 1 0-5.707 1.294M17.996 5.125a4 4 0 0 1 2.526 5.77M18 18a4 4 0 0 0 2-7.465M19.967 17.482a4 4 0 1 1-7.967.517 4 4 0 1 1-7.967-.517M6 18a4 4 0 0 1-2-7.465M6.004 5.125a4 4 0 0 0-2.526 5.77';
  need(icon, `['brain', '${want}'],`, 'brain');
  assert.equal(want.split('M').length - 1 > 1 && !/m[^0-9]/.test(want), true, '只用绝对 M');
});

test('词条:界面用到的键中英都在(排队标记 / 去配置 / 查看详情 / 说明 / 六类失败 / 等待三句 / 思考三句)', () => {
  const zhStart = i18n.indexOf('const zh: Record<string, string> = {');
  const enStart = i18n.indexOf('const en: Record<string, string> = {');
  assert.ok(zhStart >= 0 && enStart > zhStart);
  const blocks: [string, string][] = [['zh', i18n.slice(zhStart, enStart)], ['en', i18n.slice(enStart)]];
  const keys = ['stream.queuedTag', 'comp.goSetup', 'stream.errDetails', 'stream.errModelHint', 'stream.errMeta',
    'stream.errKind.rate_limited', 'stream.errKind.unreachable', 'stream.errKind.invalid_url', 'stream.errKind.stopped', 'stream.errKind.send_failed', 'stream.errKind.failed',
    'stream.waitQueued', 'stream.waitConnecting', 'stream.waitSlow', 'stream.thinkingLive', 'stream.thinkingDone', 'stream.thinkingDoneOne'];
  for (const [name, block] of blocks) {
    for (const k of keys) {
      // comp.* 那些键好几个写在同一行上, 所以不锚行首;同一个键在一张表里只许出现一次
      const hits = block.split(`'${k}': `).length - 1;
      assert.equal(hits, 1, `${name} 里 ${k} 出现 ${hits} 次(要恰好 1 次)`);
    }
  }
});
