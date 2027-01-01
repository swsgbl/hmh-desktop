// LOC-F3b 接线测试:AppStore / WorkspacePane 里那几段没法在宿主机上跑的代码(AppStore 引了 ArkUI 的套件),
// 按源码逐处核对 —— 与 locf2-wiring.test.ts 同一种做法。每一条断言对应 Windows WFB1 App.tsx 的一处:
//   发送即等待(L916-922)/ 排队(L931-934)/ 发送失败卡(L927-930)/ 点停止(L948-953)/ 排队兜底定时器(L207-220)/ 离开会话(L233-237)。
// 能跑的部分(归约器、纯函数)在 reducer-f3.test.ts / run-feedback.test.ts / fix19-send-order.test.ts 里验。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const E = '../entry/src/main/ets/';
const src = (rel: string): string => readFileSync(new URL(E + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const store = src('model/AppStore.ets');
const pane = src('pages/WorkspacePane.ets');
/** 从某个方法签名起到下一个方法(行首两格 + 标识符/注释开头)为止的函数体 */
const body = (text: string, signature: string): string => {
  const i = text.indexOf(signature);
  assert.ok(i >= 0, `找不到: ${signature}`);
  const rest = text.slice(i + signature.length);
  const m = /\n  (?:\/\*\*|private |async |[a-zA-Z])/.exec(rest);
  return rest.slice(0, m ? m.index : rest.length);
};

test('AppStore.sendOptimistic:发送后立刻进入等待(文本 / 不排队 / 此刻起算),排队标记清空,旧的用户条目带 sent;返回本地用户条目的 id', () => {
  // LOC-F3g:多一个「显示文字」参数(有附件时气泡前面带「@相对路径」); 去重键与等待态仍是正文
  assert.ok(store.includes('sendOptimistic(text: string, shownText: string = text): string'), '签名: 返回本地用户条目的 id(排队标记要用)');
  const b = body(store, 'sendOptimistic(text: string, shownText: string = text): string');
  assert.ok(b.includes('this.cancelQueueFallback()'), '撤掉上一轮的排队兜底定时器');
  assert.ok(b.includes('const w: WaitState = {'), '新建等待状态(不是改旧的)');
  assert.ok(b.includes('text: text,') && b.includes('queued: false,'), 'text = 发送原文, 一开始不排队');
  assert.ok(b.includes('since: Date.now()'), '从发送这一刻起算');
  assert.ok(b.includes('this.chat.wait = w'), '等待状态挂到会话上');
  assert.ok(b.includes("this.chat.queuedId = ''"), '「排队中」标记清空');
  assert.ok(b.includes('return this.pushLocalUser(shownText)'), '用户消息立刻上屏, id 交回去');
  assert.ok(b.indexOf('this.chat.wait = w') < b.indexOf('return this.pushLocalUser(shownText)'), '先进入等待, 再上屏用户消息');
});

test('AppStore.pushLocalUser:本窗口发的用户条目带 sent(归约器按它去重)', () => {
  const b = body(store, 'pushLocalUser(text: string): string');
  assert.ok(b.includes("it.kind = 'user'"));
  assert.ok(b.includes('it.sent = text'), 'sent = 发送原文');
  assert.ok(b.includes('return it.id'));
});

test('AppStore.markQueued:内核答复 queued:true —— 标记排队(不计时),记住是哪条用户消息', () => {
  const b = body(store, 'markQueued(uid: string): void');
  assert.ok(b.includes('this.chat.wait = reduceWait(this.chat.wait, waitAction(\'queued\'))'), '排队由状态机判(没在等待时忽略)');
  assert.ok(b.includes('this.chat.queuedId = uid'));
  assert.ok(b.includes('this.notifyChat()'));
});

test('AppStore.requestStop:点停止立刻撤下占位与排队标记,进行中的思考块到此结束,记下会话与时刻', () => {
  const b = body(store, 'requestStop(sessionId: string): void');
  assert.ok(b.includes('this.cancelQueueFallback()'), '定时器撤掉');
  assert.ok(b.includes('this.chat.wait = null'), '占位撤下');
  assert.ok(b.includes("this.chat.queuedId = ''"), '排队标记撤下');
  assert.ok(b.includes('this.chat.items = closeThinking(this.chat.items, Date.now())'), '思考块收尾');
  assert.ok(b.includes('this.chat.stopSessionId = sessionId') && b.includes('this.chat.stoppedAt = Date.now()'), '记下会话与时刻');
});

test('AppStore.pushSendError:占位撤下 + 一张「发送失败」卡(code SEND_FAILED、原文由调用方拼、runId = 未建立运行)+ 复位运行态;不再把服务端的 code 塞进卡片', () => {
  assert.ok(store.includes('pushSendError(message: string, sessionId: string, runLabel: string): void'), '签名: 三个参数');
  const b = body(store, 'pushSendError(message: string, sessionId: string, runLabel: string): void');
  assert.ok(b.includes("incoming.failures = [new FailureEntry('SEND_FAILED', message)]"), 'failures 里一条, code 固定 SEND_FAILED');
  assert.ok(b.includes('this.chat.items = appendFailure(this.chat.items, incoming, Date.now())'), '经 appendFailure(先收尾思考块)');
  assert.ok(b.includes('this.chat.wait = null'), '占位撤下');
  assert.ok(b.includes('this.chat.running = false') && b.includes('this.chat.streaming = false') && b.includes("this.chat.streamBuf = ''"), '运行态复位');
  assert.ok(!/it\.code = code/.test(b), '旧的「code 原样塞进卡片」写法已去掉');
});

test('AppStore:排队兜底定时器 —— 到点还在排队才撤(先取消再重设;撤的是占位 + 排队标记 + 通知界面)', () => {
  assert.ok(store.includes('private queueFallback: number = -1'), '定时器句柄');
  const cancel = body(store, 'private cancelQueueFallback(): void');
  assert.ok(cancel.includes('if (this.queueFallback >= 0)') && cancel.includes('clearTimeout(this.queueFallback)') && cancel.includes('this.queueFallback = -1'));
  const arm = body(store, 'private armQueueFallback(): void');
  assert.ok(arm.includes('this.cancelQueueFallback()'), '先取消旧的');
  assert.ok(arm.includes('if (this.chat.wait === null || !this.chat.wait.queued) {'), '到点时不在排队就不动');
  assert.ok(arm.includes('this.chat.wait = null') && arm.includes("this.chat.queuedId = ''") && arm.includes('this.notifyChat()'));
  assert.ok(arm.includes('}, QUEUE_FALLBACK_MS)'), '时长用的是 Windows 的常量');
});

test('AppStore.handleFrame:本窗口那条真正开始了 / 第一段内容到了就撤掉兜底;运行结束之后还在排队就重新计时', () => {
  const b = body(store, 'private handleFrame(f: SseFrame, sessionId: string): void');
  assert.ok(b.includes('if (this.chat.wait === null || (ev.kind === \'run.started\' && ev.inView)) {'), '占位没了 / 本会话的运行开始了');
  assert.ok(b.includes('this.cancelQueueFallback()'));
  assert.ok(b.includes('} else if (this.chat.wait.queued && (ev.kind === \'run.completed\' || ev.kind === \'run.failed\') && ev.inView) {'), '本会话的运行结束之后还在排队');
  assert.ok(b.includes('this.armQueueFallback()'));
  assert.ok(b.indexOf('this.chat = reduce(this.chat, ev)') < b.indexOf('this.cancelQueueFallback()'), '先归约(归约器会改等待状态), 再看定时器');
});

test('AppStore.startSse:换会话 / 新建会话时不带走上一个会话的等待占位与排队标记(兜底定时器撤掉;等待状态随新会话清空)', () => {
  const b = body(store, 'startSse(sessionId: string): void');
  assert.ok(b.includes('this.chat = newChatState(sessionId)'));
  assert.ok(b.includes('this.cancelQueueFallback()'));
  assert.ok(b.indexOf('this.chat = newChatState(sessionId)') < b.indexOf('this.cancelQueueFallback()'));
});

test('AppStore 引入了要用到的东西(否则上面那些调用编译不过)', () => {
  assert.ok(store.includes("import { WaitState, QUEUE_FALLBACK_MS, closeThinking, reduceWait, waitAction } from '../model/RunFeedback'"));
  assert.ok(store.includes("import { appendFailure, FailureIncoming } from '../model/Failures'"));
  assert.ok(store.includes("import { StreamItem, FailureEntry } from '../model/StreamItems'"));
});

/** 文件里经 import { … } 引入的名字 */
function importedNames(text: string): Set<string> {
  const names = new Set<string>();
  for (const m of text.matchAll(/^import\s+(?:type\s+)?\{([^}]*)\}\s+from/gm)) {
    for (const raw of m[1]!.split(',')) {
      const n = raw.trim().split(/\s+as\s+/).pop()!.trim();
      if (n !== '') names.add(n);
    }
  }
  return names;
}

test('本段新用到的名字在三个文件里都引入了(2026-12-12 设备上的 ArkTS 编译器抓到过:AppStore 用了 reduceWait / waitAction 却没引入 —— 源码逐处断言的接线测试碰不到 import)', () => {
  const needs: [string, string, string[]][] = [
    ['model/AppStore.ets', store, ['WaitState', 'QUEUE_FALLBACK_MS', 'closeThinking', 'reduceWait', 'waitAction', 'appendFailure', 'FailureIncoming', 'FailureEntry']],
    ['pages/WorkspacePane.ets', pane, ['isQueuedReply']],
    ['core/Reducer.ets', src('core/Reducer.ets'), ['reduceWait', 'waitAction', 'isEchoOf', 'findEcho', 'appendItem', 'appendThinking', 'closeThinking', 'STOP_GRACE_MS', 'appendFailure', 'classifyFailure', 'FailureIncoming', 'cloneStreamItem', 'FailureEntry']],
  ];
  for (const [rel, text, wanted] of needs) {
    const names = importedNames(text);
    for (const n of wanted) assert.ok(names.has(n), `${rel} 没有引入 ${n}`);
  }
});

test('WorkspacePane.doSend:先进入等待再发请求;答复不是 ok → 发送失败卡(原文后可跟「 [code]」);答复带 queued:true → 标记排队', () => {
  const b = body(pane, 'private async doSend(): Promise<void>');
  assert.ok(b.includes('const uid = this.store.sendOptimistic(text, shownText)'), '拿到本地用户条目的 id');
  assert.ok(b.includes("this.L('err.sendFailed') + reason"), '失败卡的原文 = 发送失败那句 + 可选的「 [code]」');
  assert.ok(b.includes("this.store.pushSendError(this.L('err.sendFailed') + reason, sid, this.L('err.noRun'))"), '三个参数: 原文 / 会话 / 「(未建立运行)」');
  // POL1d(2027-01-01, Windows 58d9266): 没有会话时发送 = 先新建会话(与「新建会话」钮同一个函数、同一个 id), 再把文字发进它;
  //   两张失败卡的会话也都是这个 id(此前读 this.activeId, 空状态下是 '')
  assert.ok(b.includes("const sid = this.activeId !== '' ? this.activeId : this.store.openLocalSession()"), '没有会话 → 先 openLocalSession');
  assert.ok(b.includes('sessionId: sid }'), '任务体带的就是这个会话 id');
  assert.equal(b.includes(', this.activeId, this.L'), false, '失败卡不再读 this.activeId');
  assert.ok(b.includes("const reason = cs !== '' && cs !== 'SEND_FAILED' ? ` [${cs}]` : ''"), 'code 就是 SEND_FAILED 或没有时不跟');
  assert.ok(b.includes('} else if (isQueuedReply(o)) {'), '只有答复 ok 且声明 queued:true 才算排队');
  assert.ok(b.includes('this.store.markQueued(uid)'), '标记的是刚发的那条');
  assert.ok(b.includes("this.store.pushSendError(this.errText(e), sid, this.L('err.noRun'))"), '请求本身抛异常也是一张发送失败卡');
  const iSend = b.indexOf('this.store.sendOptimistic(text, shownText)');
  const iPost = b.indexOf("postJson<Object>('/api/task'");
  const iWait = b.indexOf('this.input = \'\'');
  assert.ok(iWait >= 0 && iSend > iWait && iPost > iSend, '顺序: 清空输入 → 进入等待 + 用户消息上屏 → 发请求(Windows send L913-935)');
  assert.ok(!/pushSendError\([^)]*,[^)]*,[^)]*,[^)]*\)/.test(b), '旧的四个参数的调用已去掉');
  assert.ok(pane.includes("import { isQueuedReply } from '../model/RunFeedback'"));
});

test('WorkspacePane.doInterrupt:先记下「用户点了停止」(撤占位 / 排队标记、收尾思考块),再发中断请求', () => {
  const b = body(pane, 'private async doInterrupt(): Promise<void>');
  const iStop = b.indexOf('this.store.requestStop(this.activeId)');
  const iPost = b.indexOf("postJson<Object>('/api/interrupt'");
  assert.ok(iStop >= 0, 'requestStop 在');
  assert.ok(iPost > iStop, 'requestStop 在中断请求之前');
});
