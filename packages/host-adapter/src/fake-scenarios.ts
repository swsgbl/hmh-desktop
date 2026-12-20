/**
 * fake host 的可编排任务场景(WFB1):验收"发消息之后"的界面反馈——慢模型、会思考的模型、
 * 被限流、排队。`POST /api/fake/scenario` 设定下一条任务怎么走;不走场景的任务照旧
 * (工具 → 审批 → 完成)。这里只排时间线:帧怎么发由调用方注入(emit = 事件信封,delta = 流块),不碰 HTTP。
 *
 *   slow         run.started →(firstChunkMs,默认 8000)→ 正文增量 → run.completed
 *   reasoning    run.started → 思考增量 ×12 → 正文增量 ×3 → run.completed(间隔 chunkMs,默认 400)
 *   rate-limited run.started →(failDelayMs,默认 1200)→ run.failed(429)→ 150ms 后 run.failed(内部警告,同一 runId)
 *   queued       任务在队列里;releaseMs(默认 2500)后才 run.started → firstChunkMs(默认 1200)→ 正文 → 完成
 */
import type { EventKind } from '@hmh-desktop/contracts';

export type FakeScenarioName = 'slow' | 'reasoning' | 'rate-limited' | 'queued';

export interface FakeScenario {
  name: FakeScenarioName;
  /** 用过一次之后是否保留(默认只管下一条任务)。 */
  keep?: boolean;
  /** slow / reasoning / queued:场景里每一步的间隔或到第一片内容的延迟(毫秒)。 */
  firstChunkMs?: number;
  /** 各步之间的间隔(毫秒)。 */
  chunkMs?: number;
  /** rate-limited:到失败的延迟(毫秒)。 */
  failDelayMs?: number;
  /** queued:排队多久之后才开始(毫秒)。 */
  releaseMs?: number;
}

const NAMES: ReadonlySet<string> = new Set<FakeScenarioName>(['slow', 'reasoning', 'rate-limited', 'queued']);
const TIMINGS = ['firstChunkMs', 'chunkMs', 'failDelayMs', 'releaseMs'] as const;
const MAX_MS = 120_000;

/** 解析 POST /api/fake/scenario 的请求体;不合法时给出原因(不猜、不静默纠正)。 */
export function parseScenario(body: unknown): { scenario: FakeScenario } | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name : '';
  if (!NAMES.has(name)) return { error: `unknown scenario "${name.slice(0, 40)}"; expected one of ${[...NAMES].join(' | ')}` };
  const scenario: FakeScenario = { name: name as FakeScenarioName };
  for (const key of TIMINGS) {
    const v = b[key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_MS) return { error: `${key} must be an integer between 0 and ${MAX_MS}` };
    scenario[key] = v;
  }
  if (b.keep !== undefined) {
    if (typeof b.keep !== 'boolean') return { error: 'keep must be a boolean' };
    scenario.keep = b.keep;
  }
  return { scenario };
}

export interface ScenarioPort {
  emit(sessionId: string, runId: string, kind: EventKind, payload: Record<string, unknown>): void;
  delta(sessionId: string, k: 'text' | 'reasoning', chunk: string): void;
  wait(fn: () => void, ms: number): void;
}

export const SLOW_FIRST_CHUNK_MS = 8_000;
/** 被限流的失败原文(内核措辞;错误码是笼统的 UNKNOWN)。 */
export const RATE_LIMITED_ERROR = 'provider: failed after 6 attempts (https://example.invalid/v1): HTTP 429 (rate limited): limit resets at 16:06';
/** 跟在主错误后面的内核子进程内部警告(2026-12-09 深开鸿虚拟机实测原文)。 */
export const INTERNAL_WARNING = 'task child exit 1: [chat] fetch unavailable (jitless/no-wasm) — using node:http transport';
export const ANSWER = '这个项目分三层:界面(renderer)、主进程(electron/main)与内核适配(packages/host-adapter)。';
/** 思考增量:12 行(展开后超过思考块 220px 的限高,验收据此断言"可滚动")。 */
const REASONING = [
  '用户想让我介绍这个项目的结构。\n',
  '先看目录:src 下分了界面、主进程和内核适配三层。\n',
  '界面层在 apps/desktop/renderer,组件按工具栏、侧栏、会话流、检查器拆开。\n',
  '主进程在 apps/desktop/electron/main,负责拉起内核、转发事件与权限校验。\n',
  '内核适配层在 packages/host-adapter,管 HTTP + SSE 与 fake host。\n',
  '会话流是一个 reducer:信封先进缓冲,50 毫秒批量推给渲染层。\n',
  '流式正文与思考是两类增量,分别拼接、分别渲染。\n',
  '工具活动折叠成行,审批走 alert 式卡片。\n',
  '设计上强调安静:等待时只给圆点和一行状态文字。\n',
  '出错时先给一句人话,原文收进详情。\n',
  '时间显示按本地时区,排序仍用原始时间戳。\n',
  '材料够了,可以回答。',
];
const ANSWER_CHUNKS = ['这个项目分三层:', '界面(renderer)、主进程(electron/main)', '与内核适配(packages/host-adapter)。'];

/** 过 from 毫秒执行第一步,之后每步间隔 gap 毫秒。 */
function schedule(port: ScenarioPort, from: number, gap: number, steps: Array<() => void>): void {
  const next = (i: number): void => {
    const fn = steps[i];
    if (fn === undefined) return;
    port.wait(() => { fn(); next(i + 1); }, i === 0 ? from : gap);
  };
  next(0);
}

/** 按场景排出一条任务的时间线(调用方负责先回 HTTP)。 */
export function playScenario(sc: FakeScenario, port: ScenarioPort, task: { sessionId: string; runId: string; text: string; mode: string }): void {
  const sid = task.sessionId;
  const runId = task.runId;
  const gap = sc.chunkMs ?? 400;
  const start = (): void => port.emit(sid, runId, 'run.started', { task: task.text, mode: task.mode });
  const answer = (): Array<() => void> => [
    ...ANSWER_CHUNKS.map((chunk) => () => port.delta(sid, 'text', chunk)),
    () => port.emit(sid, runId, 'run.completed', { text: ANSWER, turns: 1, toolUses: 0 }),
  ];
  const thinking = (): Array<() => void> => REASONING.map((line) => () => port.delta(sid, 'reasoning', line));
  switch (sc.name) {
    case 'slow':
      start();
      schedule(port, sc.firstChunkMs ?? SLOW_FIRST_CHUNK_MS, gap, answer());
      return;
    case 'reasoning':
      start();
      schedule(port, gap, gap, [...thinking(), ...answer()]);
      return;
    case 'rate-limited':
      start();
      schedule(port, sc.failDelayMs ?? 1_200, 150, [
        () => port.emit(sid, runId, 'run.failed', { error: { code: 'UNKNOWN', message: RATE_LIMITED_ERROR, retryable: true } }),
        () => port.emit(sid, runId, 'run.failed', { error: { code: 'UNKNOWN', message: INTERNAL_WARNING, retryable: false } }),
      ]);
      return;
    case 'queued':
      schedule(port, sc.releaseMs ?? 2_500, 0, [
        start,
        () => schedule(port, sc.firstChunkMs ?? 1_200, gap, answer()),
      ]);
  }
}
