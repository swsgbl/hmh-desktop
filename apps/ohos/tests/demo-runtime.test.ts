/**
 * FIX-14 演示模式假运行时单测(只增不减)
 * 运行: node --import tsx --test apps/ohos/tests/demo-runtime.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEMO_DELAY_MS, DEMO_SESSIONS, DEMO_DETAILS, DemoRuntime, DemoApiError,
  demoState, demoWorkspaces, demoFs, demoFsRead, demoFsSearch, demoDiff, demoCognitive, demoExportMarkdown, providerModel,
  DEMO_SEED_TASK, DEMO_SEED_MD, demoReplay
} from '../demo-runtime.ts'
import { readFileSync } from 'node:fs'
import { toRunEvent, reduce, newChatState } from './reducer-core.ts'

async function rejects(p: Promise<unknown>): Promise<DemoApiError> {
  try {
    await p
  } catch (e) {
    return e as DemoApiError
  }
  throw new Error('expected rejection')
}

test('FIX-14 state shape = Windows fake-host L206-227 verbatim', async () => {
  const rt = DemoRuntime.withFakeClock()
  const s = await rt.getJson('/api/state') as Record<string, Object>
  assert.equal(s['daemonVersion'], 'fake-0.0.0')
  assert.equal(s['desktop'], true)
  assert.equal(s['model'], 'fake-m')
  assert.equal(s['chatProvider'], 'demo')
  assert.equal(s['locale'], 'zh')
  assert.equal(s['approvalPending'], false)
  assert.deepEqual(s['settings'], { approval: 'ask' })
  assert.deepEqual(s['workspace'], { id: 'ws-demo', name: 'demo-workspace', path: 'C:\\demo' })
  const pd = s['providersDetail'] as Record<string, Object>[]
  assert.equal(pd.length, 2)
  assert.deepEqual(pd[0], { name: 'demo', model: 'fake-m', baseUrl: 'http://127.0.0.1:9/v1', hasKey: true, keyTail: '1234', purposes: ['chat'] })
  assert.deepEqual(pd[1], { name: 'demo-vision', model: 'fake-m-vision', baseUrl: 'http://127.0.0.1:9/v1', hasKey: true, keyTail: '5678', purposes: ['chat'] })
  assert.deepEqual((s['providers'] as object[]).length, 2)
})

test('FIX-14 idle demo: busySessions empty (toolbar must NOT say running at rest)', async () => {
  const rt = DemoRuntime.withFakeClock()
  const s = await rt.getJson('/api/state') as Record<string, Object>
  assert.deepEqual(s['busySessions'], [])
  assert.equal(rt.busy, false)
})

test('FIX-14 workspaces = demo-workspace only', async () => {
  const rt = DemoRuntime.withFakeClock()
  const w = await rt.getJson('/api/workspaces') as Record<string, Object>
  assert.equal(w['current'], 'ws-demo')
  assert.deepEqual(w['items'], [{ id: 'ws-demo', name: 'demo-workspace', path: 'C:\\demo' }])
  assert.deepEqual(demoWorkspaces(), w)
})

test('FIX-14 sessions list = 3 sample sessions, guardSessionsResp-compatible fields', async () => {
  const rt = DemoRuntime.withFakeClock()
  const r = await rt.getJson('/api/sessions?limit=50') as Record<string, Object>
  const list = r['sessions'] as Record<string, Object>[]
  assert.equal(list.length, 3)
  assert.equal(r['nextCursor'], null)
  for (const it of list) {
    for (const k of ['id', 'title', 'task', 'outcome', 'time', 'cwd', 'branch', 'createdAt', 'updatedAt']) {
      assert.equal(typeof it[k], 'string', k)
    }
    assert.equal(typeof it['turns'], 'number')
    assert.equal(typeof it['toolUses'], 'number')
    assert.equal(it['outcome'], 'ok')
    assert.equal(it['cwd'], 'C:\\demo')
  }
  assert.deepEqual(list.map((x) => x['id']), ['demo-hello', 'demo-out', 'demo-notes'])
})

test('FIX-14 session detail: first sample = Windows L421-424 verbatim, 2 messages each', async () => {
  const rt = DemoRuntime.withFakeClock()
  const d = await rt.getJson('/api/sessions/demo-hello') as Record<string, Object>
  assert.equal(d['id'], 'demo-hello')
  assert.equal(d['model'], 'fake-model')
  assert.equal(d['cwd'], 'C:\\demo')
  assert.deepEqual(d['messages'], [
    { role: 'user', text: '之前的任务(fake 预览)', tools: [] },
    { role: 'assistant', text: '这是历史会话的回复预览(fake)。', tools: ['read_file'] }
  ])
  for (const id of Object.keys(DEMO_DETAILS)) {
    assert.equal(DEMO_DETAILS[id].length, 2, id)
    assert.equal(DEMO_DETAILS[id][0]['role'], 'user')
    assert.equal(DEMO_DETAILS[id][1]['role'], 'assistant')
  }
  assert.equal(DEMO_SESSIONS.length, Object.keys(DEMO_DETAILS).length)
  const miss = await rejects(rt.getJson('/api/sessions/nope'))
  assert.equal(miss.status, 404)
})

test('FIX-14 fs / fs-read / search / diff / cognitive / export = Windows L428-566', async () => {
  const rt = DemoRuntime.withFakeClock()
  const root = await rt.getJson('/api/fs') as Record<string, Object>
  assert.deepEqual(root['dirs'], [{ name: 'demo-workspace', path: 'C:\\demo' }])
  assert.equal(root['files'], undefined)
  const inner = await rt.getJson('/api/fs?path=C%3A%5Cdemo&files=1') as Record<string, Object>
  assert.deepEqual(inner['dirs'], [{ name: 'src', path: 'C:\\demo\\src' }])
  assert.deepEqual((inner['files'] as Record<string, Object>[]).map((f) => f['name']), ['README.md', 'package.json'])
  const rd = await rt.getJson('/api/fs/read?path=C%3A%5Cdemo%5CREADME.md') as Record<string, Object>
  assert.equal(rd['size'], 42)
  assert.equal(rd['text'], '# demo workspace\n\n这是 fake host 的文件预览内容。\n')
  const sr = await rt.getJson('/api/fs/search?q=notes') as Record<string, Object>
  assert.equal(sr['total'], 1)
  assert.equal((sr['results'] as object[]).length, 1)
  assert.equal((demoFsSearch('') ['results'] as object[]).length, 3)
  const df = await rt.getJson('/api/diff') as Record<string, Object>
  assert.equal(df['git'], true)
  assert.deepEqual(df['changed'], [{ state: 'M', path: 'src/app.ts' }, { state: 'A', path: 'docs/notes.md' }])
  const cg = await rt.getJson('/api/cognitive') as Record<string, Object>
  assert.deepEqual(cg['memory'], { layers: 3, entries: 12, contradictions: 0 })
  assert.equal(cg['trajectories'], 7)
  const md = await rt.getText('/api/sessions/demo-out/export.md')
  assert.ok(md.startsWith('# hmharness 会话导出(fake)'))
  assert.ok(md.includes('- 会话:demo-out'))
  assert.equal(demoExportMarkdown('x').includes('这是导出的回复预览(fake)。'), true)
  assert.equal(demoFs('', false)['path'], '')
  assert.equal(demoFsRead('C:\\demo\\a.md')['rel'], 'a.md')
})

test('FIX-14 demo chain (ask mode) order + cadence = Windows runTask L103-166', async () => {
  const rt = DemoRuntime.withFakeClock()
  const r = await rt.postJson('/api/task', { text: '写个 demo', sessionId: 'demo-out', mode: 'ask' }) as Record<string, Object>
  assert.equal(r['ok'], true)
  assert.equal(typeof r['runId'], 'string')
  // run.started is immediate (t=0)
  assert.deepEqual(rt.emitted.map((e) => e['kind']), ['run.started'])
  assert.deepEqual(rt.emitted[0]['payload'], { task: '写个 demo', mode: 'ask' })
  // 30ms: tool.started read_file
  rt.advance(DEMO_DELAY_MS)
  assert.deepEqual(rt.emitted.map((e) => e['kind']), ['run.started', 'tool.started'])
  assert.deepEqual(rt.emitted[1]['payload'], { name: 'read_file', argsPreview: '{"path":"README.md"}' })
  // 60ms: tool.completed read_file
  rt.advance(DEMO_DELAY_MS)
  assert.equal(rt.emitted[2]['kind'], 'tool.completed')
  assert.deepEqual(rt.emitted[2]['payload'], { name: 'read_file', isError: false, outputPreview: '# demo' })
  // 90ms: approval.required write_file
  rt.advance(DEMO_DELAY_MS)
  assert.equal(rt.emitted[3]['kind'], 'approval.required')
  const ap = rt.emitted[3]['payload'] as Record<string, Object>
  assert.equal(ap['tool'], 'write_file')
  assert.equal(ap['argsPreview'], '{"path":"out.txt","content":"hi"}')
  assert.equal(ap['risk'], '写入工作区文件 out.txt(模拟)')
  assert.equal(typeof ap['approvalId'], 'string')
  // waiting: busy + approvalPending; nothing more until approve
  rt.advance(1000)
  assert.equal(rt.emitted.length, 4)
  assert.equal(rt.busy, true)
  const st = await rt.getJson('/api/state') as Record<string, Object>
  assert.equal(st['approvalPending'], true)
  assert.deepEqual(st['busySessions'], ['demo-out'])
  // seq is per run, monotonic
  assert.deepEqual(rt.emitted.map((e) => e['seq']), [1, 2, 3, 4])
  for (const e of rt.emitted) {
    assert.equal(e['sessionId'], 'demo-out')
    assert.equal(e['runId'], r['runId'])
  }
})

test('FIX-14 approve granted -> write_file 2 steps + artifact + run.completed(已执行写入, toolUses 3)', async () => {
  const rt = DemoRuntime.withFakeClock()
  await rt.postJson('/api/task', { text: '写个 demo', sessionId: 'demo-out', mode: 'ask' })
  rt.advance(DEMO_DELAY_MS * 3)
  const a = await rt.postJson('/api/approve', { granted: true, sessionId: 'demo-out' }) as Record<string, Object>
  assert.equal(a['granted'], true)
  // immediately: approval.done + tool.started write_file (Windows L152 emits tool.started inside resolve)
  const kinds = () => rt.emitted.map((e) => e['kind'])
  assert.deepEqual(kinds(), ['run.started', 'tool.started', 'tool.completed', 'approval.required', 'approval.done', 'tool.started'])
  assert.equal((rt.emitted[4]['payload'] as Record<string, Object>)['granted'], true)
  assert.deepEqual(rt.emitted[5]['payload'], { name: 'write_file', argsPreview: '{"path":"out.txt"}' })
  rt.advance(DEMO_DELAY_MS)
  assert.deepEqual(rt.emitted[6]['payload'], { name: 'write_file', isError: false, outputPreview: 'wrote 2 bytes' })
  rt.advance(DEMO_DELAY_MS)
  assert.deepEqual(kinds().slice(7), ['artifact.created', 'run.completed'])
  assert.deepEqual(rt.emitted[7]['payload'], { artifact: { relPath: 'out.txt', kind: 'file', title: 'out.txt' } })
  assert.deepEqual(rt.emitted[8]['payload'], { text: 'echo: 写个 demo(已执行写入)', turns: 1, toolUses: 3 })
  rt.advance(1000)
  assert.equal(rt.emitted.length, 9)
  assert.equal(rt.busy, false)
  const st = await rt.getJson('/api/state') as Record<string, Object>
  assert.deepEqual(st['busySessions'], [])
  assert.equal(st['approvalPending'], false)
})

test('FIX-14 approve denied -> run.completed(审批被拒绝, toolUses 1), no write_file', async () => {
  const rt = DemoRuntime.withFakeClock()
  await rt.postJson('/api/task', { text: '写个 demo', sessionId: 'demo-out', mode: 'ask' })
  rt.advance(DEMO_DELAY_MS * 3)
  await rt.postJson('/api/approve', { granted: false, sessionId: 'demo-out' })
  const kinds = rt.emitted.map((e) => e['kind'])
  assert.deepEqual(kinds, ['run.started', 'tool.started', 'tool.completed', 'approval.required', 'approval.done', 'artifact.created', 'run.completed'])
  assert.equal((rt.emitted[4]['payload'] as Record<string, Object>)['granted'], false)
  assert.deepEqual(rt.emitted[6]['payload'], { text: 'echo: 写个 demo(审批被拒绝,未执行写入)', turns: 1, toolUses: 1 })
  assert.equal(rt.busy, false)
})

test('FIX-14 non-ask mode -> run.completed(echo: X, toolUses 1) with no approval', async () => {
  const rt = DemoRuntime.withFakeClock()
  await rt.postJson('/api/task', { text: 'hello demo', mode: 'auto' })
  rt.advance(DEMO_DELAY_MS * 3)
  assert.deepEqual(rt.emitted.map((e) => e['kind']), ['run.started', 'tool.started', 'tool.completed', 'artifact.created', 'run.completed'])
  assert.deepEqual(rt.emitted[4]['payload'], { text: 'echo: hello demo', turns: 1, toolUses: 1 })
  // a session id is generated when none is given, and the session becomes listed
  const sid = rt.emitted[0]['sessionId'] as string
  assert.ok(sid.startsWith('demo-web-'))
  const list = (await rt.getJson('/api/sessions') as Record<string, Object>)['sessions'] as Record<string, Object>[]
  assert.equal(list.length, 4)
  assert.equal(list[3]['id'], sid)
  assert.equal(list[3]['title'], '')
})

test('FIX-14 interrupt -> queue dropped + run.completed(已停止); no approval possible afterwards', async () => {
  const rt = DemoRuntime.withFakeClock()
  await rt.postJson('/api/task', { text: 'stop me', sessionId: 'demo-out', mode: 'ask' })
  rt.advance(DEMO_DELAY_MS * 3)
  assert.equal(rt.busy, true)
  await rt.postJson('/api/interrupt', { sessionId: 'demo-out' })
  assert.equal(rt.emitted[rt.emitted.length - 1]['kind'], 'run.completed')
  assert.deepEqual(rt.emitted[rt.emitted.length - 1]['payload'], { text: 'echo: stop me(已停止)', turns: 1, toolUses: 1 })
  rt.advance(1000)
  assert.equal(rt.emitted.length, 5)
  assert.equal(rt.busy, false)
  const miss = await rejects(rt.postJson('/api/approve', { granted: true, sessionId: 'demo-out' }))
  assert.equal(miss.status, 404)
})

test('FIX-14 task validation = Windows L270-274: empty text -> 400', async () => {
  const rt = DemoRuntime.withFakeClock()
  const e = await rejects(rt.postJson('/api/task', { text: '', mode: 'ask' }))
  assert.equal(e.status, 400)
  assert.equal(e.message, 'text required')
  assert.equal(rt.emitted.length, 0)
})

test('FIX-14 model switch (demo -> demo-vision) updates state.model; unknown -> 404', async () => {
  const rt = DemoRuntime.withFakeClock()
  const r = await rt.postJson('/api/model', { name: 'demo-vision' }) as Record<string, Object>
  assert.equal(r['model'], 'fake-m-vision')
  const s = await rt.getJson('/api/state') as Record<string, Object>
  assert.equal(s['chatProvider'], 'demo-vision')
  assert.equal(s['model'], 'fake-m-vision')
  const e = await rejects(rt.postJson('/api/model', { name: 'nope' }))
  assert.equal(e.status, 404)
  assert.equal(providerModel('demo'), 'fake-m')
  assert.equal(providerModel('zzz'), 'fake-model')
})

test('FIX-14 rename / archive / delete operate only on known ids (Windows L308-351)', async () => {
  const rt = DemoRuntime.withFakeClock()
  const r = await rt.postJson('/api/sessions/demo-notes/rename', { title: '演示: 改名' }) as Record<string, Object>
  assert.equal(r['title'], '演示: 改名')
  const list = (await rt.getJson('/api/sessions') as Record<string, Object>)['sessions'] as Record<string, Object>[]
  assert.equal(list[2]['title'], '演示: 改名')
  const e400 = await rejects(rt.postJson('/api/sessions/demo-notes/rename', { title: '' }))
  assert.equal(e400.status, 400)
  const e404 = await rejects(rt.postJson('/api/sessions/zzz/rename', { title: 'x' }))
  assert.equal(e404.status, 404)
  const d = await rt.postJson('/api/sessions/demo-notes/delete', null) as Record<string, Object>
  assert.equal(d['ok'], true)
  assert.equal(((await rt.getJson('/api/sessions') as Record<string, Object>)['sessions'] as object[]).length, 2)
  // restore the shared sample title for other tests (DEMO_SESSIONS is module-level)
  DEMO_SESSIONS[2].title = '演示: 整理笔记'
})

test('FIX-14 workspace add -> 409 duplicate, use -> only ws-demo', async () => {
  const rt = DemoRuntime.withFakeClock()
  const e400 = await rejects(rt.postJson('/api/workspaces', { path: '', name: '' }))
  assert.equal(e400.status, 400)
  const e409 = await rejects(rt.postJson('/api/workspaces', { path: 'C:\\demo', name: 'demo' }))
  assert.equal(e409.status, 409)
  const ok = await rt.postJson('/api/workspaces/use', { id: 'ws-demo' }) as Record<string, Object>
  assert.equal(ok['current'], 'ws-demo')
  const e404 = await rejects(rt.postJson('/api/workspaces/use', { id: 'ws-x' }))
  assert.equal(e404.status, 404)
})

test('FIX-14 demoState pure helper mirrors the instance (same keys, no functions leak)', () => {
  const s = demoState('demo', [], false)
  assert.equal(JSON.parse(JSON.stringify(s))['daemonVersion'], 'fake-0.0.0')
  assert.deepEqual(Object.keys(s).sort(), ['approvalPending', 'busySessions', 'chatProvider', 'daemonVersion', 'desktop', 'locale', 'model', 'providers', 'providersDetail', 'queue', 'settings', 'workspace'])
})

test('FIX-22 B1: POST /api/config 无路由 → 404(Windows fake-host L551 fallthrough; 旧实现回 ok 让 switchApproval 把演示态翻成 auto → 徽章冒出); /api/state 永远 ask', async () => {
  const rt = DemoRuntime.withFakeClock()
  const e = await rejects(rt.postJson('/api/config', { approval: 'auto' }))
  assert.equal(e.status, 404)
  assert.equal(e.code, 'SCHEMA_MISMATCH')
  const s = await rt.getJson('/api/state') as Record<string, Object>
  assert.deepEqual(s['settings'], { approval: 'ask' })
  // /api/providers 与 /api/inject 仍是 ok(不在本次改动范围)
  assert.deepEqual(await rt.postJson('/api/providers', { name: 'demo', baseUrl: 'http://127.0.0.1:9/v1', model: 'fake-m' }), { ok: true })
})

test('FIX-22 B2: 种子会话 demo-out = Windows seedStream(parity.ts L22-36) — detail 不回 messages, 改推 4 帧同序同载荷; toolUses 1', async () => {
  const rt = DemoRuntime.withFakeClock()
  const d = await rt.getJson('/api/sessions/demo-out') as Record<string, Object>
  assert.equal(d['id'], 'demo-out')
  assert.deepEqual(d['messages'], [])
  const ev = rt.emitted.map((e) => e['kind'])
  assert.deepEqual(ev, ['run.started', 'tool.started', 'tool.completed', 'run.completed'])
  // L31 run.started {task, mode:'auto'}; L30 task 原文
  assert.deepEqual(rt.emitted[0]['payload'], { task: '给代码块加一个拷贝按钮', mode: 'auto' })
  // L32-33 read_file 两帧
  assert.deepEqual(rt.emitted[1]['payload'], { name: 'read_file', argsPreview: JSON.stringify({ path: 'README.md' }) })
  assert.deepEqual(rt.emitted[2]['payload'], { name: 'read_file', isError: false, outputPreview: '# demo workspace' })
  // L34 run.completed {text: MD.zh, turns:1, toolUses:1}
  const p4 = rt.emitted[3]['payload'] as Record<string, Object>
  assert.equal(p4['text'], DEMO_SEED_MD)
  assert.equal(p4['turns'], 1)
  assert.equal(p4['toolUses'], 1)
  // MD.zh 原文(parity.ts L17 逐行)
  assert.equal(DEMO_SEED_MD, ['改动已完成,小结如下:', '', '## 说明', '', '- 新增 \u0060parseBlocks\u0060 解析器', '- 代码块带拷贝按钮', '', '\u0060\u0060\u0060ts', 'export const answer = 42;', '\u0060\u0060\u0060'].join('\n'))
  assert.equal(DEMO_SEED_TASK, '给代码块加一个拷贝按钮')
  // 会话列表 toolUses 3 → 1(与 run.completed 一致)
  const row = DEMO_SESSIONS.find((x) => x.id === 'demo-out')!
  assert.equal(row.toolUses, 1)
  assert.equal(row.time, '2026-12-04T00:18:00.000Z')
  assert.equal(row.title, '新会话')
  // 其余两条示例会话不受影响(仍回 2 条 messages)
  const hello = await rt.getJson('/api/sessions/demo-hello') as Record<string, Object>
  assert.equal((hello['messages'] as Object[]).length, 2)
  // demoReplay 纯函数: 同输入同输出(eventId / occurredAt 固定 → 截图稳定)
  assert.deepEqual(demoReplay('demo-out'), demoReplay('demo-out'))
})

test('FIX-22 B2: 回放 4 帧经 toRunEvent/reduce(= handleFrame 路径) → items = user / tool / assistant / turnsum, 工具卡 1ms', () => {
  let st = newChatState()
  for (const env of demoReplay('demo-out')) {
    const raw = { id: String(env['seq']), event: 'hmh', data: env }
    const ev = toRunEvent(raw as never, 'demo-out', 0)
    assert.notEqual(ev, null)
    st = reduce(st, ev!)
  }
  const items = (st as unknown as { items: Record<string, unknown>[] }).items
  assert.deepEqual(items.map((i) => i['kind']), ['user', 'tool', 'assistant', 'turnsum'])
  assert.equal(items[0]['text'], '给代码块加一个拷贝按钮')
  assert.equal(items[1]['name'], 'read_file')
  assert.equal(items[1]['outputPreview'], '# demo workspace')
  // 工具卡耗时 = completedAt - startedAt = 1ms(与 Windows 导出「read_file 1ms」同名)
  const ms = Date.parse(items[1]['completedAt'] as string) - Date.parse(items[1]['startedAt'] as string)
  assert.equal(ms, 1)
  assert.equal(items[2]['text'], DEMO_SEED_MD)
  assert.equal(items[3]['turns'], 1)
  assert.equal(items[3]['tools'], 1)
  assert.equal((st as unknown as { running: boolean }).running, false)
})

test('FIX-22 B2 孪生锁: DemoRuntime.ets 的 DEMO_SEED_TASK / DEMO_SEED_MD 与 demo-runtime.ts 逐字一致; 帧序 / 时间戳 / eventId 同', () => {
  const ets = readFileSync(new URL('../entry/src/main/ets/model/DemoRuntime.ets', import.meta.url), 'utf8')
  assert.ok(ets.includes("export const DEMO_SEED_TASK: string = '给代码块加一个拷贝按钮'"))
  const m = /export const DEMO_SEED_MD: string = \[([^\]]+)\]\.join\('\\n'\)/.exec(ets)
  assert.ok(m, 'ets DEMO_SEED_MD join')
  // .ets 源码里用 \u0060 写反引号(ts 侧同写法): 数组字面量逐片段与 ts 源同形
  const ts = readFileSync(new URL('../demo-runtime.ts', import.meta.url), 'utf8')
  const tm = /export const DEMO_SEED_MD = \[([^\]]+)\]\.join\('\\n'\)/.exec(ts)
  assert.ok(tm, 'ts DEMO_SEED_MD join')
  assert.equal(m![1], tm![1])
  assert.ok(ets.includes("const at0 = '2026-12-04T00:18:00.000Z'"))
  assert.ok(ets.includes("const at1 = '2026-12-04T00:18:00.001Z'"))
  assert.ok(ets.includes("const kinds: string[] = ['run.started', 'tool.started', 'tool.completed', 'run.completed']"))
  assert.ok(ets.includes("mkSession('demo-out', '新会话', 1, '2026-12-04T00:18:00.000Z')"))
  assert.ok(ets.includes("env.eventId = 'demo-seed-' + (i + 1).toString()"))
  assert.ok(ets.includes('p3.outputPreview = ') && ets.includes('p4.toolUses = 1'))
  // .ets 回放帧的 sessionId 指向被打开的会话; detail 回空 messages(回放不再叠加两条预览)
  assert.ok(ets.includes('for (const env of demoSeedFrames(id))'))
  assert.ok(ets.includes('messages: empty'))
})
