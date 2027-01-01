/**
 * fake host — hmharness runtime 的测试替身(MasterPrompt 阶段 D/E:
 * "先使用 fake host 编写状态机测试,再接真实 API";阶段 E 的会话纵切片
 * e2e 也先在 fake 层闭环)。
 *
 * 桌面 host 合同:
 *  - 只绑 127.0.0.1,端口 OS 分配,实际端口写 stdout 引导行;
 *  - 所有 /api/* 要求 X-Hmh-Key === HMH_DESKTOP_TOKEN,否则 401 + DesktopError;
 *  - GET /api/state 健康探测;GET /api/events SSE(event: hmh 信封流 + 重放环);
 *  - POST /api/desktop/shutdown 优雅退出。
 *
 * 阶段 E 模拟面(与 hmharness desktop 模式同形):
 *  - POST /api/task {text, sessionId, mode}:排队并按脚本发
 *    run.started → tool.started/completed →(mode==='ask' 时)
 *    approval.required(等 /api/approve)→ run.completed;
 *  - POST /api/approve {granted, sessionId};
 *  - POST /api/interrupt {sessionId};
 *  - GET /api/sessions;POST /api/sessions/:id/rename {title}。
 *
 * 测试钩子:FAKE_HOST_DIE_AFTER_MS / FAKE_HOST_DIE_AT_BOOT /
 * FAKE_HOST_EXPECT_TOKEN / FAKE_HOST_TASK_DELAY_MS / FAKE_HOST_TASK_FAIL=1
 * (任务以 run.failed 结束,构造错误恢复场景)。
 *
 * 可编排的任务场景(WFB1,"发消息之后"的界面反馈;时间线在 fake-scenarios.ts):
 *  - POST /api/fake/scenario {name:'slow'|'reasoning'|'rate-limited'|'queued', ...时间参数}
 *    设定下一条任务怎么走(keep:true 则一直沿用):慢模型(8 秒后才出第一片)/ 先思考(reasoning 增量)
 *    再答 / 被限流(两条 run.failed:主错误 + 内部警告)/ 排队(答复 queued:true,稍后才开始);
 *  - 流块与内核同形:SSE `event: delta` + `{sessionId, k:'text'|'reasoning', chunk}`;
 *  - GET /api/fake/stats 的 scenarios 记下每条任务用的场景名(没走场景的记 'default')。
 *
 * 模型服务状态与 hmharness 内核同形:GET /api/state 的 model = chat 路由选中的模型,路由没落在任何
 * Provider 上时是空串;POST /api/providers 保存 Provider 不设路由(所以全新环境里"只有一个 Provider"
 * 与"没有可用模型"同时成立),保存时按内核 saveProvider 的规矩拒收:三样缺一、名称不合规矩(invalid provider name)、
 * 地址不以 http:// 或 https:// 开头,都是 400。HTTP 测试钩子:POST /api/fake/reset {providers:'none'|'default'}
 * (构造全新环境 / 恢复默认)、同一个钩子的 workspaces(一组 { name, path } 播种工作区列表,或 'default' 回默认;
 * POL2 的验收用)与 GET /api/fake/stats(收到的任务数、/api/model 的调用记录)。
 * 工作区可以移除(POL3):POST /api/workspaces/delete { id } 与内核同形(两条拒删的先后与原文都照内核);
 * 只换工作区列表的测试钩子 POST /api/fake/workspaces { items: [...] | 'default', current }(不动 Provider 与计数)。
 */
import { createServer, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';
import { EVENT_SCHEMA_VERSION, PROVIDER_NAME_PATTERN, desktopError, type EventEnvelope, type EventKind } from '@hmh-desktop/contracts';
import { parseScenario, playScenario, type FakeScenario } from './fake-scenarios.ts';

export interface FakeHostHandle {
  port: number;
  emit(sessionId: string, runId: string, kind: EventKind, payload: Record<string, unknown>): number;
  close(): Promise<void>;
}

interface FakeSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

interface PendingApproval {
  sessionId: string;
  approvalId: string;
  resolve(granted: boolean): void;
}

interface FakeWorkspace { id: string; name: string; path: string }

/** 工作区列表的默认样子:启动时的初值,也是 /api/fake/reset { workspaces: 'default' } 回到的样子。 */
const defaultWorkspaces = (): { current: string; items: FakeWorkspace[] } =>
  ({ current: 'ws-demo', items: [{ id: 'ws-demo', name: 'demo-workspace', path: 'C:\\demo' }] });

/** /api/fake/reset 的 workspaces:一组 { name, path },current 指名谁当当前工作区(没指就是第一个)。给得不对回 error。 */
function parseWorkspaceSeed(raw: unknown, current: unknown): { current: string; items: FakeWorkspace[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'workspaces must be a non-empty array of { name, path } or "default"' };
  const items: FakeWorkspace[] = [];
  for (const one of raw) {
    if (typeof one !== 'object' || one === null) return { error: 'each workspace must be { name, path }' };
    const { name, path } = one as { name?: unknown; path?: unknown };
    if (typeof name !== 'string' || name === '' || typeof path !== 'string' || path === '') return { error: 'each workspace needs a non-empty name and path' };
    items.push({ id: `ws-${Math.random().toString(36).slice(2, 8)}`, name, path });
  }
  const named = typeof current === 'string' ? items.find((w) => w.name === current) : undefined;
  return { current: named?.id ?? items[0]!.id, items };
}

export async function startFakeHost(opts: { token: string; quiet?: boolean }): Promise<FakeHostHandle> {
  const token = opts.token;
  // 测试钩子:FAKE_HOST_EXPECT_TOKEN 让 host 校验一个与 HMH_DESKTOP_TOKEN
  // 不同的值(构造 AUTH_FAILED 场景;supervisor 总是覆盖 HMH_DESKTOP_TOKEN)
  const expected = process.env.FAKE_HOST_EXPECT_TOKEN ?? token;
  const taskDelay = Number(process.env.FAKE_HOST_TASK_DELAY_MS ?? 30);
  const failTasks = process.env.FAKE_HOST_TASK_FAIL === '1';

  const sseClients = new Set<ServerResponse>();
  const seqByRun = new Map<string, number>();
  // 重放环:最近 200 帧(Last-Event-ID 断线补拉),与 hmharness web 同款语义
  const ring: Array<{ id: number; event: string; data: unknown }> = [];
  let ringSeq = 0;
  const sessions = new Map<string, FakeSession>();
  let pending: PendingApproval | null = null;
  const runTimers = new Map<string, NodeJS.Timeout>();
  // 工作区/Provider 状态(与 hmharness 同形的最小模拟)
  const fakeWorkspaces = defaultWorkspaces();
  const defaultProviders = (): Array<[string, { baseUrl: string; model: string; apiKey: string }]> => [
    ['demo', { baseUrl: 'http://127.0.0.1:9/v1', model: 'fake-m', apiKey: 'sk-demo-1234' }],
    ['demo-vision', { baseUrl: 'http://127.0.0.1:9/v1', model: 'fake-m-vision', apiKey: 'sk-demo-5678' }],
  ];
  const fakeProviders = new Map<string, { baseUrl: string; model: string; apiKey: string }>(defaultProviders());
  let fakeChatProvider = 'demo';
  // 观测量(供 /api/fake/stats):收到的任务数、/api/model 的每次调用(含被拒的)
  const fakeStats = { tasks: 0, modelCalls: [] as string[], scenarios: [] as string[] };
  // 可编排场景:下一条(keep 时之后每一条)任务的时间线;场景排的定时器在 close() 时清掉
  let scenario: FakeScenario | null = null;
  const scenarioTimers = new Set<NodeJS.Timeout>();

  const emit = (sessionId: string, runId: string, kind: EventKind, payload: Record<string, unknown>): number => {
    const key = `${sessionId}\0${runId}`;
    const seq = (seqByRun.get(key) ?? 0) + 1;
    seqByRun.set(key, seq);
    const env: EventEnvelope = {
      schemaVersion: EVENT_SCHEMA_VERSION,
      eventId: randomUUID(),
      sessionId,
      runId,
      seq,
      occurredAt: new Date().toISOString(),
      kind,
      payload,
    };
    const id = ++ringSeq;
    ring.push({ id, event: 'hmh', data: env });
    if (ring.length > 200) ring.splice(0, ring.length - 200);
    for (const c of sseClients) {
      c.write(`id: ${id}\nevent: hmh\ndata: ${JSON.stringify(env)}\n\n`);
    }
    return seq;
  };

  /** 流块(与内核 desktop 模式同形):`event: delta` + {sessionId, k, chunk};高频帧不进重放环。 */
  const delta = (sessionId: string, k: 'text' | 'reasoning', chunk: string): void => {
    for (const c of sseClients) c.write(`event: delta\ndata: ${JSON.stringify({ sessionId, k, chunk })}\n\n`);
  };
  const scenarioPort = {
    emit: (sessionId: string, runId: string, kind: EventKind, payload: Record<string, unknown>): number => emit(sessionId, runId, kind, payload),
    delta,
    wait: (fn: () => void, ms: number): void => {
      const t = setTimeout(() => { scenarioTimers.delete(t); fn(); }, ms);
      scenarioTimers.add(t);
    },
  };

  const touch = (sessionId: string): FakeSession => {
    let s = sessions.get(sessionId);
    if (s === undefined) {
      s = { id: sessionId, title: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      sessions.set(sessionId, s);
    }
    s.updatedAt = new Date().toISOString();
    return s;
  };

  /** 模拟一次任务:批准模式挂起等待 /api/approve。 */
  const runTask = (sessionId: string, text: string, mode: string): string => {
    const runId = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    touch(sessionId);
    const steps: Array<() => void> = [];
    const wait = (fn: () => void, ms = taskDelay): void => {
      const t = setTimeout(fn, ms);
      runTimers.set(`${sessionId}\0${runId}`, t);
    };
    const chain = (fns: Array<() => void>): void => {
      const [first, ...rest] = fns;
      if (first === undefined) return;
      wait(() => {
        first();
        chain(rest);
      });
    };

    emit(sessionId, runId, 'run.started', { task: text, mode });
    if (failTasks) {
      wait(() => emit(sessionId, runId, 'run.failed', {
        error: { code: 'AUTH_FAILED', message: 'simulated provider auth failure', retryable: false },
      }));
      return runId;
    }

    const finishRun = (answer: string, toolUses: number): void => {
      runTimers.delete(`${sessionId}\0${runId}`);
      // 交付物先于终态(与 hmharness desktop 桥同序:artifact.created → run.completed)
      emit(sessionId, runId, 'artifact.created', {
        artifact: { relPath: 'out.txt', kind: 'file', title: 'out.txt' },
      });
      emit(sessionId, runId, 'run.completed', { text: answer, turns: 1, toolUses });
    };

    const scripted: Array<() => void> = [
      () => emit(sessionId, runId, 'tool.started', { name: 'read_file', argsPreview: '{"path":"README.md"}' }),
      () => emit(sessionId, runId, 'tool.completed', { name: 'read_file', isError: false, outputPreview: '# demo' }),
    ];

    if (mode === 'ask') {
      scripted.push(() => {
        const approvalId = `ap-${Math.random().toString(36).slice(2, 8)}`;
        emit(sessionId, runId, 'approval.required', {
          approvalId,
          tool: 'write_file',
          argsPreview: '{"path":"out.txt","content":"hi"}',
          risk: '写入工作区文件 out.txt(模拟)',
        });
        pending = {
          sessionId,
          approvalId,
          resolve: (granted) => {
            pending = null;
            // 与内核同形:结果只以原始帧 event: approvalDone 广播(不发信封、不带 approvalId)
            const done = { name: 'write_file', args: { path: 'out.txt', content: 'hi' }, granted, sessionId };
            for (const c of sseClients) c.write(`event: approvalDone\ndata: ${JSON.stringify(done)}\n\n`);
            if (granted) {
              emit(sessionId, runId, 'tool.started', { name: 'write_file', argsPreview: '{"path":"out.txt"}' });
              wait(() => emit(sessionId, runId, 'tool.completed', { name: 'write_file', isError: false, outputPreview: 'wrote 2 bytes' }));
              wait(() => finishRun(`echo: ${text}(已执行写入)`, 3), taskDelay * 2);
            } else {
              finishRun(`echo: ${text}(审批被拒绝,未执行写入)`, 1);
            }
          },
        };
      });
    } else {
      scripted.push(() => finishRun(`echo: ${text}`, 1));
    }
    chain(scripted);
    return runId;
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const authorized = req.headers['x-hmh-key'] === expected;
    const deny = (): void => {
      res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(desktopError('AUTH_FAILED', 'missing or invalid x-hmh-key', { retryable: false })));
    };

    const readBody = (): Promise<string> =>
      new Promise((resolve) => {
        let b = '';
        req.on('data', (c: Buffer) => { b += c.toString(); });
        req.on('end', () => resolve(b));
      });

    if (url.pathname === '/api/events') {
      if (!authorized) { deny(); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.flushHeaders?.();
      sseClients.add(res);
      // 断线补拉:Last-Event-ID 之前的帧已在客户端,重发其后的环形缓冲
      const lastId = Number(req.headers['last-event-id'] ?? 0);
      if (Number.isFinite(lastId) && lastId > 0) {
        for (const e of ring) {
          if (e.id > lastId) res.write(`id: ${e.id}\nevent: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`);
        }
      }
      req.on('close', () => sseClients.delete(res));
      return;
    }
    if (!authorized) { deny(); return; }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      // providersDetail:与 hmharness 同形——key 只出 hasKey/末四位,永不明文
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        // 与内核同形:model 取 chat 路由选中的 Provider;路由没落在任何 Provider 上 = 空串
        daemonVersion: 'fake-0.0.0', desktop: true, model: fakeProviders.get(fakeChatProvider)?.model ?? '',
        chatProvider: fakeChatProvider, locale: 'zh',
        busySessions: [...sessions.keys()].slice(0, 2),
        approvalPending: pending !== null,
        settings: { approval: 'ask' },
        workspace: fakeWorkspaces.items.find((w) => w.id === fakeWorkspaces.current) ?? null,
        providersDetail: [...fakeProviders.entries()].map(([name, p]) => ({
          name, model: p.model, baseUrl: p.baseUrl,
          hasKey: p.apiKey !== '',
          keyTail: p.apiKey.length >= 4 ? p.apiKey.slice(-4) : undefined,
          purposes: ['chat'],
        })),
      }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/desktop/shutdown') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1_000).unref();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/fake/die') {
      // 测试钩子:模拟 host 崩溃(先应答再退出,保证响应已发出)
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      setTimeout(() => process.exit(1), 50);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/model') {
      // 模型切换(与 hmharness /api/model 同形:切 chat 路由)
      void (async () => {
        const body = JSON.parse((await readBody()) || '{}') as { name?: unknown };
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        fakeStats.modelCalls.push(name);
        if (!fakeProviders.has(name)) {
          res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'provider not found', { retryable: false })));
          return;
        }
        fakeChatProvider = name;
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, model: fakeProviders.get(name)?.model }));
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/task') {
      void (async () => {
        try {
          const body = JSON.parse((await readBody()) || '{}') as { text?: unknown; sessionId?: unknown; mode?: unknown; attachments?: unknown; images?: unknown };
          const text = typeof body.text === 'string' ? body.text : '';
          const sessionId = typeof body.sessionId === 'string' ? body.sessionId : `web-${Date.now().toString(36)}`;
          const mode = body.mode === 'ask' || body.mode === 'auto' || body.mode === 'yolo' ? body.mode : 'ask';
          const attachments = Array.isArray(body.attachments) ? body.attachments.filter((a): a is string => typeof a === 'string') : [];
          // 图片附件:与 hmharness vision 协议同形({name,dataUrl});fake 校验形状即收
          const images = Array.isArray(body.images)
            ? body.images.filter((im): im is { name: string; dataUrl: string } => {
                if (typeof im !== 'object' || im === null) return false;
                const o = im as { name?: unknown; dataUrl?: unknown };
                return typeof o.name === 'string' && typeof o.dataUrl === 'string' && o.dataUrl.startsWith('data:image/');
              })
            : [];
          if (!text) {
            res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'text required', { retryable: false })));
            return;
          }
          fakeStats.tasks += 1;
          // 与 hmharness 同语义:合法附件以 [referenced files] 前缀并入任务文本;
          // 图片以 [images] 前缀标注张数(vision 描述链在真实 runtime 里发生)
          const composed = attachments.length > 0
            ? `[referenced files]\n${attachments.map((a) => `- ${a.split(/[\\/]/).pop()}`).join('\n')}\n\n${text}`
            : text;
          const withImages = images.length > 0 ? `[images: ${images.length}]\n${composed}` : composed;
          // 可编排场景(WFB1):只管这一条任务(keep 除非);排队场景先答复 queued:true,run.started 等轮到它才发
          const sc = scenario;
          if (sc !== null && sc.keep !== true) scenario = null;
          fakeStats.scenarios.push(sc?.name ?? 'default');
          if (sc?.name === 'queued') {
            touch(sessionId);
            playScenario(sc, scenarioPort, { sessionId, runId: `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, text: withImages, mode });
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true, queued: true, images: images.length }));
            return;
          }
          let runId = '';
          if (sc === null) runId = runTask(sessionId, withImages, mode);
          else {
            runId = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
            touch(sessionId);
            playScenario(sc, scenarioPort, { sessionId, runId, text: withImages, mode });
          }
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, runId, images: images.length }));
        } catch (err) {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', String(err).slice(0, 120), { retryable: false })));
        }
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/approve') {
      void (async () => {
        const body = JSON.parse((await readBody()) || '{}') as { granted?: unknown; sessionId?: unknown };
        const sid = typeof body.sessionId === 'string' ? body.sessionId : '';
        if (pending === null || (sid !== '' && pending.sessionId !== sid)) {
          res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'no approval pending', { retryable: false })));
          return;
        }
        const p = pending;
        pending = null;
        p.resolve(body.granted === true);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, granted: body.granted === true }));
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/sessions/') && url.pathname.endsWith('/rename')) {
      // 重命名(与 hmharness 同形:标题截到 120 字符、不去空白;runtime 里还没有的会话 404)
      void (async () => {
        const rid = decodeURIComponent(url.pathname.slice('/api/sessions/'.length, -'/rename'.length)).replace(/[^a-zA-Z0-9_:.@-]/g, '');
        const body = JSON.parse((await readBody()) || '{}') as { title?: unknown };
        const title = String(body.title ?? '').slice(0, 120);
        const bad = (status: number, msg: string): void => {
          res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', msg, { retryable: false })));
        };
        if (!sessions.has(rid)) { bad(404, 'session not found'); return; }
        if (title === '') { bad(400, 'title required'); return; }
        sessions.set(rid, { ...(sessions.get(rid) as FakeSession), title });
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, title }));
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/sessions/') && (url.pathname.endsWith('/archive') || url.pathname.endsWith('/delete'))) {
      // 会话归档/删除(hmharness 同形:移入 archive/trash,可恢复,不硬删)
      void (async () => {
        const parts = url.pathname.slice('/api/sessions/'.length).split('/');
        const op = parts[1] ?? '';
        const oid = decodeURIComponent(parts[0] ?? '').replace(/[^a-zA-Z0-9_:.@-]/g, '');
        if (oid === '' || (op !== 'archive' && op !== 'delete')) {
          res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'bad op', { retryable: false })));
          return;
        }
        if (!sessions.has(oid)) {
          res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'session not found', { retryable: false })));
          return;
        }
        sessions.delete(oid);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true }));
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/inject') {
      // 运行中注入(与 hmharness /api/inject 同形;fake 只回执)
      void readBody();
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/interrupt') {
      const body = JSON.parse('') as Record<string, unknown>; // interrupt 无 body 语义
      void body;
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/sessions') {
      const list = [...sessions.values()].map((s) => ({
        id: s.id, title: s.title, task: '', outcome: 'ok', turns: 1, toolUses: 1,
        time: s.updatedAt, cwd: 'C:\\demo', branch: '', createdAt: s.createdAt, updatedAt: s.updatedAt,
      }));
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ sessions: list, nextCursor: null }));
      return;
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/sessions/')) {
      const seg = decodeURIComponent(url.pathname.slice('/api/sessions/'.length));
      // 导出(与 hmharness /api/sessions/:id/export.md 同形:text/markdown 下载)
      const exportMatch = /^(.*)\/export\.md$/.exec(seg) ?? /^(.*)\.export\.md$/.exec(seg);
      if (exportMatch !== null && exportMatch[1] !== undefined && exportMatch[1] !== '') {
        const eid = exportMatch[1].replace(/[^a-zA-Z0-9_:.@-]/g, '');
        const es = sessions.get(eid);
        if (es === undefined) {
          res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'session not found', { retryable: false })));
          return;
        }
        res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' });
        res.end(`# hmharness 会话导出(fake)\n\n- 会话:${eid}\n\n## 用户\n\n之前的任务(fake 预览)\n\n## 助手\n\n这是导出的回复预览(fake)。\n`);
        return;
      }
      // 会话预览(与 hmharness GET /api/sessions/:id 同形:最后 80 条,每条 500 字)
      const id = seg.replace(/[^a-zA-Z0-9_:.@-]/g, '');
      const s = sessions.get(id);
      if (s === undefined) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'session not found', { retryable: false })));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        id, model: 'fake-model', cwd: 'C:\\demo',
        messages: [
          { role: 'user', text: '之前的任务(fake 预览)', tools: [] },
          { role: 'assistant', text: '这是历史会话的回复预览(fake)。', tools: ['read_file'] },
        ],
      }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/fs') {
      // 目录浏览(与 hmharness 同形:path 省略=根;files=1 附带文件列表)
      const q = url.searchParams.get('path') ?? '';
      const withFiles = url.searchParams.get('files') === '1';
      if (q === '') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          path: '', segments: [], parent: '',
          dirs: [{ name: 'demo-workspace', path: 'C:\\demo' }],
          ...(withFiles ? { files: [] } : {}),
        }));
        return;
      }
      // 与内核同形的两处(POL2):工作区的目录已经不在了 → 404(C:\gone\… 当作不存在,验收用来构造「列不了工作区根」)
      if (/^c:\\gone(?:\\|$)/i.test(q)) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', `not found: ${q}`, { retryable: false })));
        return;
      }
      // 非根目录带上级目录(工作区根上「上级」钮能往上走;盘符根的上级才是空)
      const parentDir = win32.dirname(q);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        path: q, segments: [{ name: q.split(/[\\/]/).filter(Boolean).pop() ?? q, path: q }], parent: parentDir === q ? '' : parentDir,
        dirs: [{ name: 'src', path: `${q.replace(/[\\/]$/, '')}\\src` }],
        ...(withFiles ? { files: [
          { name: 'README.md', path: `${q.replace(/[\\/]$/, '')}\\README.md`, rel: 'README.md' },
          { name: 'package.json', path: `${q.replace(/[\\/]$/, '')}\\package.json`, rel: 'package.json' },
        ] } : {}),
      }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/fs/read') {
      // 文件预览(64KB 上限语义;fake 返回固定文本)
      const p = url.searchParams.get('path') ?? '';
      if (p === '') {
        res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'path required', { retryable: false })));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        path: p, rel: p.split(/[\\/]/).pop() ?? p, size: 42,
        text: '# demo workspace\n\n这是 fake host 的文件预览内容。\n',
      }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/diff') {
      // Diff 面板(与 hmharness /api/diff 同形;fake 返回固定小变更集)
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        git: true, cwd: 'C:\\demo',
        changed: [
          { state: 'M', path: 'src/app.ts' },
          { state: 'A', path: 'docs/notes.md' },
        ],
        stat: ' src/app.ts      | 12 +++++++---\n docs/notes.md   |  4 ++++\n 2 files changed, 16 insertions(+), 3 deletions(-)',
      }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/workspaces') {
      // 工作区(与 hmharness 同形:current + items)
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        current: fakeWorkspaces.current,
        items: fakeWorkspaces.items,
      }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/workspaces') {
      void (async () => {
        const body = JSON.parse((await readBody()) || '{}') as { name?: unknown; path?: unknown };
        const path = typeof body.path === 'string' ? body.path : '';
        const name = typeof body.name === 'string' && body.name !== '' ? body.name : (path.split(/[\\/]/).filter(Boolean).pop() ?? '');
        if (path === '' || name === '') {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'absolute path and name required', { retryable: false })));
          return;
        }
        if (fakeWorkspaces.items.some((w) => w.path.toLowerCase() === path.toLowerCase())) {
          res.writeHead(409, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'workspace already registered', { retryable: false })));
          return;
        }
        const item = { id: `ws-${Math.random().toString(36).slice(2, 8)}`, name, path };
        fakeWorkspaces.items.push(item);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, current: fakeWorkspaces.current, items: fakeWorkspaces.items }));
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/workspaces/use') {
      void (async () => {
        const body = JSON.parse((await readBody()) || '{}') as { id?: unknown };
        const hit = fakeWorkspaces.items.find((w) => w.id === body.id);
        if (hit === undefined) {
          res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', 'workspace not found', { retryable: false })));
          return;
        }
        fakeWorkspaces.current = hit.id;
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, current: fakeWorkspaces.current, items: fakeWorkspaces.items }));
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/workspaces/delete') {
      // 从列表移除工作区(POL3;只动列表)。与内核同形:两条拒删的先后与原文都照内核(先「最后一个」,再「当前工作区」);
      // 列表里没有的 id 内核也回 200、列表原样
      void (async () => {
        const body = JSON.parse((await readBody()) || '{}') as { id?: unknown };
        const refuse = (message: string): void => {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', message, { retryable: false })));
        };
        if (fakeWorkspaces.items.length <= 1) { refuse('at least one workspace must remain'); return; }
        if (body.id === fakeWorkspaces.current) { refuse('cannot delete the active workspace'); return; }
        fakeWorkspaces.items = fakeWorkspaces.items.filter((w) => w.id !== body.id);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, current: fakeWorkspaces.current, items: fakeWorkspaces.items }));
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/providers') {
      void (async () => {
        const body = JSON.parse((await readBody()) || '{}') as { name?: unknown; baseUrl?: unknown; model?: unknown; apiKey?: unknown };
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : '';
        const model = typeof body.model === 'string' ? body.model.trim() : '';
        const reject = (msg: string): void => {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', msg, { retryable: false })));
        };
        if (name === '' || baseUrl === '' || model === '') {
          reject('name, baseUrl and model are required');
          return;
        }
        // 与内核 saveProvider 同序(packages/kernel/src/config.ts:261-262):先名称规矩,再地址的协议;被拒的一行都不写进去
        if (!PROVIDER_NAME_PATTERN.test(name)) {
          reject('invalid provider name');
          return;
        }
        if (!/^https?:\/\//.test(baseUrl)) {
          reject('baseUrl must start with http:// or https://');
          return;
        }
        fakeProviders.set(name, { baseUrl, model, apiKey: typeof body.apiKey === 'string' ? body.apiKey : '' });
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, name }));
      })();
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/fs/search') {
      // 工作区文件搜索(与 hmharness 同形:@附件选择器的数据源)
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
      const all = [
        { rel: 'README.md', path: 'C:\\demo\\README.md', kind: 'file' },
        { rel: 'src/app.ts', path: 'C:\\demo\\src\\app.ts', kind: 'file' },
        { rel: 'docs/notes.md', path: 'C:\\demo\\docs\\notes.md', kind: 'file' },
      ];
      const hits = q === '' ? all : all.filter((f) => f.rel.toLowerCase().includes(q));
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ results: hits.slice(0, 20), truncated: false, total: hits.length }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/cognitive') {
      // 认知状态(与 hmharness cognitiveStatus 同形子集;缺数据显式 null)
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        memory: { layers: 3, entries: 12, contradictions: 0 },
        trajectories: 7,
        auditEvents: 21,
        worldModel: { version: 4, beliefs: 9, trusted: 5, brier: 0.31 },
        calibration: { predictions: 46, reliability: 0.72 },
      }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/fake/reset') {
      // 测试钩子:构造全新环境(没有任何 Provider、没有 chat 路由)或恢复默认的两个 Provider;计数归零
      void (async () => {
        const body = JSON.parse((await readBody()) || '{}') as { providers?: unknown; workspaces?: unknown; current?: unknown };
        // 工作区列表:给一组(播种,验收用)或回默认;给得不对就 400,Provider 与列表都不动
        const seeded = body.workspaces === undefined ? null : body.workspaces === 'default' ? defaultWorkspaces() : parseWorkspaceSeed(body.workspaces, body.current);
        if (seeded !== null && 'error' in seeded) {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', seeded.error, { retryable: false })));
          return;
        }
        if (seeded !== null) Object.assign(fakeWorkspaces, seeded);
        fakeProviders.clear();
        if (body.providers === 'none') fakeChatProvider = '';
        else {
          for (const [name, p] of defaultProviders()) fakeProviders.set(name, p);
          fakeChatProvider = 'demo';
        }
        fakeStats.tasks = 0;
        fakeStats.modelCalls = [];
        fakeStats.scenarios = [];
        scenario = null;
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, model: fakeProviders.get(fakeChatProvider)?.model ?? '', chatProvider: fakeChatProvider, ...(seeded !== null ? { workspaces: fakeWorkspaces } : {}) }));
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/fake/workspaces') {
      // 测试钩子(POL3):只换工作区列表 —— Provider、路由、计数、场景都不动(/api/fake/reset 是整表重置);给得不对 → 400,列表不动
      void (async () => {
        const body = JSON.parse((await readBody()) || '{}') as { items?: unknown; current?: unknown };
        const seeded = body.items === 'default' ? defaultWorkspaces() : parseWorkspaceSeed(body.items, body.current);
        if ('error' in seeded) {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', seeded.error, { retryable: false })));
          return;
        }
        Object.assign(fakeWorkspaces, seeded);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, workspaces: fakeWorkspaces }));
      })();
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/fake/stats') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ...fakeStats, modelCalls: [...fakeStats.modelCalls], scenarios: [...fakeStats.scenarios] }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/fake/scenario') {
      // 测试钩子:设定下一条任务怎么走(慢模型 / 先思考再答 / 被限流 / 排队);时间线在 fake-scenarios.ts
      void (async () => {
        try {
          const parsed = parseScenario(JSON.parse((await readBody()) || '{}') as unknown);
          if ('error' in parsed) {
            res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', parsed.error, { retryable: false })));
            return;
          }
          scenario = parsed.scenario;
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, scenario }));
        } catch (err) {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', String(err).slice(0, 120), { retryable: false })));
        }
      })();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/fake/emit') {
      void (async () => {
        try {
          const body = JSON.parse((await readBody()) || '{}') as {
            sessionId: string; runId: string; kind: EventKind; payload: Record<string, unknown>;
          };
          const seq = emit(body.sessionId, body.runId, body.kind, body.payload);
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, seq }));
        } catch (err) {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', String(err).slice(0, 120), { retryable: false })));
        }
      })();
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(desktopError('SCHEMA_MISMATCH', `no route ${req.method} ${url.pathname}`, { retryable: false })));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address !== 'object') throw new Error('fake host: no port');
  const port = address.port;

  if (!opts.quiet) {
    process.stdout.write(`${JSON.stringify({ hmhDesktopHostReady: true, port, version: 'fake-0.0.0' })}\n`);
  }
  const dieAfter = Number(process.env.FAKE_HOST_DIE_AFTER_MS ?? 0);
  if (Number.isFinite(dieAfter) && dieAfter > 0) {
    setTimeout(() => process.exit(1), dieAfter).unref();
  }

  // close(): 先断开全部 SSE 连接(它们永不自然关闭),否则 server.close
  // 会一直等活跃连接,测试进程挂死。
  const close = (): Promise<void> =>
    new Promise<void>((resolve) => {
      for (const c of sseClients) {
        try { c.end(); c.destroy(); } catch { /* already gone */ }
      }
      sseClients.clear();
      for (const t of scenarioTimers) clearTimeout(t);
      scenarioTimers.clear();
      server.close(() => resolve());
      setTimeout(() => resolve(), 1_000).unref();
    });

  return { port, emit, close };
}

// 直接运行(supervisor spawn 的子进程形态)。realpath 比较:npm workspace
// junction / 大小写差异都不能让这个检测失手(失手=静默退出 code 0,难查)。
// cjs bundle(esbuild,打包产品)下 __filename 存在;ESM(tsx/源码)用 import.meta。
const selfUrl: string = typeof __filename === 'string'
  ? pathToFileURL(realpathSync(__filename)).href
  : import.meta.url;
const invokedAsScript = (() => {
  if (process.argv[1] === undefined) return false;
  try {
    return selfUrl === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (invokedAsScript) {
  const token = process.env.HMH_DESKTOP_TOKEN ?? '';
  // FAKE_HOST_DIE_AT_BOOT=1:引导行输出前即死(构造启动期 RUNTIME_CRASHED)
  if (process.env.FAKE_HOST_DIE_AT_BOOT === '1') {
    process.exit(1);
  }
  const slow = Number(process.env.FAKE_HOST_SLOW_AFTER ?? 0);
  const boot = (): void => {
    void startFakeHost({ token }).catch((err) => {
      process.stderr.write(`fake-host failed: ${String(err)}\n`);
      process.exit(1);
    });
  };
  if (Number.isFinite(slow) && slow > 0) setTimeout(boot, slow);
  else boot();
}
