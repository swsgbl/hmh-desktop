/**
 * FIX-19 (FIX-14 review fix): send order aligned with Windows App.tsx send().
 *   Windows: clear input -> running -> dedupe key -> local user row -> POST -> on failure: error card + reset.
 *   Old OHOS order: POST first, markSent + pushLocalUser only after the response. The demo runtime emits
 *   run.started synchronously inside POST /api/task, so the reducer saw no local row and pushed a
 *   user row, then the local push added a second one (= the double "write demo out" bubble in
 *   v7-fix14-demo-send-light.jpeg).
 * LOC-F3b (2026-12-12): the helpers below mirror AppStore.sendOptimistic / pushLocalUser / markQueued / pushSendError
 * as they are after WFB1 (wait state, `sent` on the local row, failures[] on the card), and drive the REAL reducer
 * (tests/reducer-ets.ts = byte copy of core/Reducer.ets) instead of the old twin. The ordering contract is what is under test.
 * Run: node --import tsx --test apps/ohos/tests/fix19-send-order.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { toRunEvent, reduce } from './reducer-ets.ts'
import { newChatState, ChatState } from './types-ets.ts'
import { StreamItem, FailureEntry } from './stream-items-ets.ts'
import { appendFailure, FailureIncoming } from './failures.ts'
import { reduceWait, waitAction, WaitState } from './run-feedback.ts'

const SID = 'demo-s-1'

/** mirror of AppStore.sendOptimistic (LOC-F3b) — returns the local user row id (= queuedId) */
function sendOptimistic(st: ChatState, text: string): string {
  st.running = true
  st.queuePosition = 0
  st.lastSentText = text
  const w: WaitState = { text: text, queued: false, since: Date.now() }
  st.wait = w
  st.queuedId = ''
  return pushLocalUser(st, text)
}

/** mirror of AppStore.pushLocalUser (LOC-F3b): the local row carries `sent` */
function pushLocalUser(st: ChatState, text: string): string {
  const it = new StreamItem()
  it.kind = 'user'
  it.id = `local-${Date.now()}`
  it.text = text
  it.sent = text
  st.items = st.items.concat([it])
  st.lastError = ''
  return it.id
}

/** mirror of AppStore.markQueued */
function markQueued(st: ChatState, uid: string): void {
  st.wait = reduceWait(st.wait, waitAction('queued'))
  st.queuedId = uid
}

/** mirror of AppStore.pushSendError (LOC-F3b, Windows send L927-930) */
function pushSendError(st: ChatState, message: string, sessionId: string, runLabel: string): void {
  const incoming = new FailureIncoming()
  incoming.id = `send-${Date.now()}`
  incoming.sessionId = sessionId
  incoming.runId = runLabel
  incoming.failures = [new FailureEntry('SEND_FAILED', message)]
  st.wait = null
  st.items = appendFailure(st.items, incoming, Date.now())
  st.running = false
  st.streaming = false
  st.streamBuf = ''
}

/** mirror of the reason rule in WorkspacePane.doSend (Windows L928): ` [code]` unless the code is SEND_FAILED or missing */
function reasonOf(code: unknown): string {
  const cs = typeof code === 'string' ? code as string : ''
  return cs !== '' && cs !== 'SEND_FAILED' ? ` [${cs}]` : ''
}

function raw(event: string, data: unknown, id = ''): any {
  return { id, event, data }
}

function userRows(st: { items: StreamItem[] }): StreamItem[] {
  return st.items.filter((i) => i.kind === 'user')
}

const started = (task: string, eventId: string, runId = 'demo-run-1') =>
  toRunEvent(raw('hmh', { schemaVersion: 1, eventId, kind: 'run.started', task, mode: 'ask', runId, sessionId: SID }), SID, 1)!

test('FIX-19 #1 Windows order: run.started (emitted inside POST) does NOT add a second user row', () => {
  const st = newChatState(SID)
  // 1-4: local optimistic segment BEFORE the request
  const uid = sendOptimistic(st, 'write demo out')
  assert.equal(st.running, true, 'running set before POST')
  assert.equal(st.lastSentText, 'write demo out', 'dedupe key recorded before POST')
  assert.equal(userRows(st).length, 1, 'local user row visible immediately')
  assert.equal(userRows(st)[0]!.sent, 'write demo out', 'the local row carries the sent text (findEcho dedupe key)')
  assert.notEqual(st.wait, null, 'LOC-F3b: the wait placeholder starts at send time')
  assert.equal(st.wait!.text, 'write demo out')
  assert.equal(uid.startsWith('local-'), true)
  // 5: POST -> demo runtime emits run.started synchronously with the same task text
  const ev = started('write demo out', 'env-1')
  assert.equal(ev.kind, 'run.started')
  const next = reduce(st, ev, Date.now())
  assert.equal(userRows(next).length, 1, 'run.started deduped against the local row -> still one user row')
  assert.equal(userRows(next)[0]!.id, uid, 'the surviving row is the optimistic one')
  assert.equal(next.running, true)
  assert.equal(next.runId, 'demo-run-1')
  assert.strictEqual(next.wait, st.wait, 'the echo does not restart the wait clock')
})

test('FIX-19 #1 regression: the OLD order (POST first, local push after) yields two user rows', () => {
  const st = newChatState(SID)
  // POST first: run.started arrives while there is no local row (the pre-FIX-19 state)
  let next = reduce(st, started('write demo out', 'env-1'), Date.now())
  assert.equal(userRows(next).length, 1, 'the echo has to be shown somehow')
  // then the response came back and the old code did markSent + pushLocalUser
  next = { ...next, lastSentText: 'write demo out' }
  pushLocalUser(next, 'write demo out')
  assert.equal(userRows(next).length, 2, 'this is the double bubble seen in v7-fix14-demo-send-light')
})

test('FIX-19 #1 Windows order: attachments prefix still dedupes; so does a row that is no longer the last item (findEcho)', () => {
  const st = newChatState(SID)
  sendOptimistic(st, 'look at this')
  // runtime prefixes referenced files to the task (Windows L194-196): task ends with the local text
  const next = reduce(st, started('[images]/a.png [referenced files] README.md look at this', 'env-2', 'r'), Date.now())
  assert.equal(userRows(next).length, 1)
  // the previous run's answer lands between the local row and the echo: still deduped (the old "last item" check was not)
  const st2 = newChatState(SID)
  sendOptimistic(st2, 'again')
  const withAnswer = reduce(st2, toRunEvent(raw('hmh', { schemaVersion: 1, eventId: 'c0', kind: 'run.completed', text: 'previous answer', runId: 'r0', sessionId: SID }), SID, 1)!, Date.now())
  assert.equal(withAnswer.items[withAnswer.items.length - 1]!.kind, 'turnsum')
  const next2 = reduce(withAnswer, started('again', 'env-3', 'r1'), Date.now())
  assert.equal(userRows(next2).length, 1, 'not the last item any more, still recognised')
})

test('FIX-19 #1 send failure: a failure card (code SEND_FAILED / message / session / noRun label) is appended and the run state is reset', () => {
  const st = newChatState(SID)
  sendOptimistic(st, 'boom')
  assert.equal(st.running, true)
  pushSendError(st, '发送失败(host 未就绪或拒绝)', SID, '(未建立运行)')
  const err = st.items[st.items.length - 1]!
  assert.equal(err.kind, 'error')
  assert.equal(err.failures.length, 1)
  assert.equal(err.failures[0].code, 'SEND_FAILED')
  assert.equal(err.failures[0].message, '发送失败(host 未就绪或拒绝)')
  assert.equal(err.sessionId, SID)
  assert.equal(err.runId, '(未建立运行)')
  assert.equal(st.wait, null, 'LOC-F3b: the wait placeholder is gone')
  assert.equal(st.running, false)
  assert.equal(st.streaming, false)
  assert.equal(st.streamBuf, '')
  assert.equal(userRows(st).length, 1, 'the optimistic user row stays (same as Windows: items are append-only)')
})

test('FIX-19 #1 send failure: the server code goes into the message as " [code]" (Windows L928); SEND_FAILED itself is not repeated', () => {
  const st = newChatState(SID)
  sendOptimistic(st, 'x')
  pushSendError(st, 'Send failed (host not ready or rejected)' + reasonOf('AUTH_FAILED'), SID, '(no run started)')
  const last = st.items[st.items.length - 1]!
  assert.equal(last.failures[0].code, 'SEND_FAILED', 'the card code is always SEND_FAILED')
  assert.equal(last.failures[0].message, 'Send failed (host not ready or rejected) [AUTH_FAILED]')
  assert.equal(reasonOf('SEND_FAILED'), '', 'SEND_FAILED is not appended')
  assert.equal(reasonOf(''), '')
  assert.equal(reasonOf(undefined), '')
  assert.equal(reasonOf(42), '')
})

test('LOC-F3b: a queued reply marks the task as queued without starting its clock; the echo clears the tag', () => {
  const st = newChatState(SID)
  const uid = sendOptimistic(st, 'second')
  markQueued(st, uid)
  assert.equal(st.wait!.queued, true)
  assert.equal(st.queuedId, uid)
  const next = reduce(st, started('second', 'env-9', 'r2'), Date.now() + 5000)
  assert.equal(next.wait!.queued, false, 'its turn: back to waiting, clock from now')
  assert.equal(next.wait!.since > st.wait!.since, true)
  assert.equal(next.queuedId, '')
})

test('FIX-19 #3 demo mode: mode is forced to ask regardless of the UI approval mode (Windows send() L843 literal)', () => {
  // the exact expression from WorkspacePane.doSend: demo || approvalMode !== 'auto' ? 'ask' : 'auto'
  const pick = (demo: boolean, approvalMode: string): string => (demo || approvalMode !== 'auto' ? 'ask' : 'auto')
  assert.equal(pick(true, 'auto'), 'ask', 'demo + UI auto -> ask (demo chain must reach the approval card)')
  assert.equal(pick(true, 'ask'), 'ask')
  assert.equal(pick(false, 'auto'), 'auto', 'real kernel: UI auto still sends auto (kernel must not wait for approval)')
  assert.equal(pick(false, 'ask'), 'ask', 'real kernel: UI ask still sends ask')
})

test('FIX-19 #4 demo mode: composer has no demo placeholder branch and comp.phDemo is gone (Windows Composer.tsx L57)', () => {
  const composer = readFileSync(new URL('../entry/src/main/ets/components/Composer.ets', import.meta.url), 'utf8')
  const i18n = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8')
  assert.equal(composer.includes('comp.phDemo'), false, 'Composer.placeholder() must not branch on demo')
  assert.equal(i18n.includes('comp.phDemo'), false, 'comp.phDemo removed from zh and en')
  // placeholder order stays Windows L57: busy -> enterSends. POL1d (2027-01-01, Windows 58d9266): with no session the composer
  // is enabled and sending starts the session, so the no-session placeholder is gone from the composer and from i18n
  const body = composer.slice(composer.indexOf('private placeholder(): string {'))
  const iBusy = body.indexOf('comp.phBusy'), iEnter = body.indexOf('comp.phEnterSend')
  assert.equal(composer.includes("'comp.phNoSession'"), false, 'POL1d: no "create a session first" placeholder in the composer')
  assert.equal(i18n.includes("'comp.phNoSession'"), false, 'comp.phNoSession removed from zh and en')
  assert.ok(iBusy >= 0 && iEnter > iBusy, 'placeholder order busy > enterSends')
})

test('FIX-19 #5 .ets DemoRuntime artifact.created payload is nested (Reducer pay(extra,artifact) reads it)', () => {
  // Device fact (demo-approval-done dump): artifact row never rendered although finish() emitted artifact.created.
  // Cause: .ets payArtifact() flattened relPath/kind/title at payload top level; the TS twin (demo-runtime.ts L501)
  // and Windows fake-host.cjs nest them under 'artifact'. Source-level lock so the twin cannot drift again.
  const ets = readFileSync(new URL('../entry/src/main/ets/model/DemoRuntime.ets', import.meta.url), 'utf8')
  const fn = ets.slice(ets.indexOf('function payArtifact(): DemoPay {'))
  const body = fn.slice(0, fn.indexOf('\n}'))
  assert.ok(body.includes('p.artifact = a'), 'payArtifact must nest via p.artifact')
  assert.ok(!/p\.relPath\s*=/.test(body), 'payArtifact must not flatten relPath onto the payload')
  assert.ok(/export class DemoArtifact \{[^}]*relPath: string[^}]*kind: string[^}]*title: string/.test(ets), 'DemoArtifact fields')
  assert.ok(/export class DemoPay \{[^}]*artifact: DemoArtifact \| null/.test(ets), 'DemoPay.artifact field')
  assert.ok(ets.includes("this.emit(run.sessionId, run.runId, 'artifact.created', payArtifact())"), 'finish() emits artifact.created')
})
