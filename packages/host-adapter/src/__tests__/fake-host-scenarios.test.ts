/**
 * fake host 的可编排任务场景(WFB1):`POST /api/fake/scenario` 设定下一条任务怎么走,
 * 之后 SSE 上出现的帧(信封 + 流块)必须与场景的时间线一致。全部走真实 HTTP + SSE,不起界面。
 *   slow(慢模型)/ reasoning(先思考再答)/ rate-limited(两条失败)/ queued(排队)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startFakeHost } from '../fake-host.ts';
import { DesktopHostClient, envelopeFromFrame, type SseFrame } from '../client.ts';
import { ANSWER, INTERNAL_WARNING, RATE_LIMITED_ERROR, parseScenario, playScenario, type ScenarioPort } from '../fake-scenarios.ts';

const TOKEN = 'tok-wfb1';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
type Seen = Array<{ at: number; frame: SseFrame }>;

async function withHost(fn: (base: string, client: DesktopHostClient) => Promise<void>): Promise<void> {
  const host = await startFakeHost({ token: TOKEN, quiet: true });
  try { await fn(`http://127.0.0.1:${host.port}`, new DesktopHostClient(`http://127.0.0.1:${host.port}`, TOKEN)); } finally { await host.close(); }
}
const headers = { 'x-hmh-key': TOKEN, 'content-type': 'application/json' };
const post = (base: string, path: string, body: unknown): Promise<Response> =>
  fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
const setScenario = async (base: string, body: unknown): Promise<unknown> => (await post(base, '/api/fake/scenario', body)).json();

/**
 * 打开 SSE 流收帧,每帧记下到达的时刻(相对开始)。至少收 minMs 毫秒;until 给了就一直收到它满足为止(最长 maxMs)。
 * 机器忙时帧会被推迟,固定长度的窗口会在帧到齐之前就关掉 —— 窗口跟着帧走,墙钟只当失败的上限。
 */
function listen(client: DesktopHostClient, minMs: number, until: (seen: Seen) => boolean = () => true, maxMs = 10_000): Promise<Seen> {
  const ac = new AbortController();
  const t0 = Date.now();
  const seen: Seen = [];
  let collected!: () => void;
  const done = new Promise<void>((resolve) => { collected = resolve; });
  const maybeDone = (): void => { if (Date.now() - t0 >= minMs && until(seen)) collected(); };
  const pump = (async () => {
    try {
      for await (const frame of client.rawEvents(undefined, ac.signal)) {
        seen.push({ at: Date.now() - t0, frame });
        maybeDone();
      }
    } catch { /* aborted */ } finally { collected(); }
  })();
  const timers = [setTimeout(maybeDone, minMs), setTimeout(maybeDone, maxMs)];
  return done.then(async () => {
    for (const t of timers) clearTimeout(t);
    ac.abort();
    await pump;
    return seen;
  });
}
const envelopes = (seen: Seen) => seen
  .map((s) => (s.frame.event === 'hmh' ? { at: s.at, env: envelopeFromFrame(s.frame) } : null))
  .filter((s): s is { at: number; env: NonNullable<ReturnType<typeof envelopeFromFrame>> } => s !== null && s.env !== null);
const deltas = (seen: Seen) => seen
  .filter((s) => s.frame.event === 'delta')
  .map((s) => ({ at: s.at, ...(JSON.parse(s.frame.data) as { k: string; chunk: string; sessionId: string }) }));
const kinds = (seen: Seen): string[] => seen.map((s) => (s.frame.event === 'hmh' ? (JSON.parse(s.frame.data) as { kind: string }).kind : `delta:${(JSON.parse(s.frame.data) as { k: string }).k}`));
const saw = (kind: string): ((seen: Seen) => boolean) => (seen) => envelopes(seen).some((e) => e.env.kind === kind);

test('parseScenario:四种场景名可用;未知名、越界或非整数的时间、非布尔的 keep 都报错', () => {
  for (const name of ['slow', 'reasoning', 'rate-limited', 'queued']) assert.deepEqual(parseScenario({ name }), { scenario: { name } });
  assert.deepEqual(parseScenario({ name: 'slow', firstChunkMs: 300, keep: true }), { scenario: { name: 'slow', firstChunkMs: 300, keep: true } });
  assert.deepEqual(parseScenario({ name: 'queued', releaseMs: 0 }), { scenario: { name: 'queued', releaseMs: 0 } });
  assert.deepEqual(parseScenario({ name: 'slow', bogus: 1 }), { scenario: { name: 'slow' } }, '不认识的字段忽略');
  for (const bad of [{}, { name: 'nope' }, { name: 7 }, null, { name: 'slow', firstChunkMs: -1 }, { name: 'slow', firstChunkMs: '8000' }, { name: 'slow', chunkMs: 1.5 }, { name: 'slow', failDelayMs: 999_999 }, { name: 'slow', keep: 'yes' }]) {
    assert.ok('error' in parseScenario(bad), `应报错:${JSON.stringify(bad)}`);
  }
});

test('scenario 钩子:要 token;设定后回显;body 不是 JSON 也只是 400', async () => withHost(async (base) => {
  assert.equal((await fetch(`${base}/api/fake/scenario`, { method: 'POST' })).status, 401);
  assert.equal((await post(base, '/api/fake/scenario', { name: 'nope' })).status, 400, '未知场景名被拒');
  const bad = await fetch(`${base}/api/fake/scenario`, { method: 'POST', headers: { 'x-hmh-key': TOKEN }, body: '{oops' });
  assert.equal(bad.status, 400, '畸形 JSON 被拒,不崩');
  assert.deepEqual(await setScenario(base, { name: 'slow', firstChunkMs: 300 }), { ok: true, scenario: { name: 'slow', firstChunkMs: 300 } });
  assert.deepEqual(await (await fetch(`${base}/api/fake/stats`, { headers })).json(), { tasks: 0, modelCalls: [], scenarios: [] }, '设定场景本身不算任务');
}));

test('slow:run.started 立刻到,第一片正文要等 firstChunkMs,之后正文增量 → run.completed;场景只管一条任务', async () => withHost(async (base, client) => {
  await setScenario(base, { name: 'slow', firstChunkMs: 400, chunkMs: 60 });
  const seenP = listen(client, 900, saw('run.completed'));
  await sleep(50);
  const reply = (await (await post(base, '/api/task', { text: '慢一点', sessionId: 's-slow', mode: 'auto' })).json()) as { ok: boolean; runId: string };
  assert.equal(reply.ok, true);
  const seen = await seenP;
  const env = envelopes(seen);
  const text = deltas(seen);
  assert.deepEqual(env.map((e) => e.env.kind), ['run.started', 'run.completed']);
  assert.equal((env[0]!.env.payload as { task: string }).task, '慢一点', 'run.started 带任务原文(界面据此去重)');
  assert.equal(text.length, 3);
  assert.ok(text[0]!.at >= 380, `第一片正文不该早于 firstChunkMs(${text[0]!.at}ms)`);
  // "run.started 立刻到"不拿墙钟量(机器一忙,哪一帧都会晚):它比第一片正文早了几乎整个 firstChunkMs
  assert.ok(text[0]!.at - env[0]!.at >= 380, `run.started 不等 firstChunkMs,第一片正文才等(两者相隔 ${text[0]!.at - env[0]!.at}ms)`);
  assert.ok(text.every((d) => d.k === 'text' && d.sessionId === 's-slow'), '流块:event delta + {sessionId, k:text, chunk}');
  assert.equal(text.map((d) => d.chunk).join(''), ANSWER);
  assert.equal((env[1]!.env.payload as { text: string }).text, ANSWER, 'run.completed 的 text 是完整回答');
  // 场景用掉之后:下一条任务回到默认脚本(工具 → 审批 → 完成)
  const nextP = listen(client, 500, (s) => kinds(s).includes('tool.started'));
  await sleep(60); // 等新开的 SSE 连上再发任务,否则帧会漏
  await post(base, '/api/task', { text: '第二条', sessionId: 's-next', mode: 'auto' });
  assert.ok(kinds(await nextP).includes('tool.started'), '第二条任务走默认脚本');
  assert.deepEqual(await (await fetch(`${base}/api/fake/stats`, { headers })).json(), { tasks: 2, modelCalls: [], scenarios: ['slow', 'default'] });
}));

test('reasoning:先来 reasoning 增量,再来正文增量;思考的文字不混进正文', async () => withHost(async (base, client) => {
  await setScenario(base, { name: 'reasoning', chunkMs: 40 });
  const seenP = listen(client, 900, saw('run.completed'));
  await sleep(30);
  await post(base, '/api/task', { text: '介绍一下', sessionId: 's-think', mode: 'auto' });
  const seen = await seenP;
  const order = kinds(seen);
  assert.deepEqual(order.slice(0, 3), ['run.started', 'delta:reasoning', 'delta:reasoning']);
  assert.deepEqual([...new Set(order)], ['run.started', 'delta:reasoning', 'delta:text', 'run.completed'], '顺序:思考在前,正文在后');
  const thought = deltas(seen).filter((d) => d.k === 'reasoning').map((d) => d.chunk).join('');
  const text = deltas(seen).filter((d) => d.k === 'text').map((d) => d.chunk).join('');
  assert.equal(deltas(seen).filter((d) => d.k === 'reasoning').length, 12);
  assert.equal(deltas(seen).filter((d) => d.k === 'text').length, 3);
  assert.ok(thought.includes('用户想让我介绍这个项目的结构'));
  assert.equal(text, ANSWER);
  for (const piece of thought.split('\n').filter((l) => l !== '')) assert.ok(!ANSWER.includes(piece), '思考的内容不出现在正文里');
}));

test('rate-limited:run.started 之后两条 run.failed(被限流的主错误 + 内部警告),同一个 runId', async () => withHost(async (base, client) => {
  await setScenario(base, { name: 'rate-limited', failDelayMs: 250 });
  const seenP = listen(client, 900, (s) => envelopes(s).filter((e) => e.env.kind === 'run.failed').length >= 2);
  await sleep(30);
  const reply = (await (await post(base, '/api/task', { text: '会失败', sessionId: 's-429', mode: 'auto' })).json()) as { ok: boolean; runId: string };
  const seen = await seenP;
  const env = envelopes(seen);
  assert.deepEqual(env.map((e) => e.env.kind), ['run.started', 'run.failed', 'run.failed']);
  const failed = env.slice(1).map((e) => e.env);
  assert.deepEqual(failed.map((e) => (e.payload as { error: { code: string; message: string } }).error), [
    { code: 'UNKNOWN', message: RATE_LIMITED_ERROR, retryable: true },
    { code: 'UNKNOWN', message: INTERNAL_WARNING, retryable: false },
  ]);
  assert.deepEqual([...new Set(env.map((e) => e.env.runId))], [reply.runId], '同一个运行');
  assert.ok(env[1]!.at >= 230, `失败不该早于 failDelayMs(${env[1]!.at}ms)`);
  // "紧跟着"(排在主错误后 150ms)的精确值在下面的时间线用例里;这里只看它是排在主错误之后的一步
  assert.ok(env[2]!.at - env[1]!.at >= 130, `内部警告排在主错误之后,不是同一步发出的(两者相隔 ${env[2]!.at - env[1]!.at}ms)`);
  assert.equal(deltas(seen).length, 0, '没有任何正文');
}));

test('queued:立刻答复 queued:true(没有 runId),排队期间不出任何帧;releaseMs 后才 run.started → 正文 → 完成,任务只回显一次', async () => withHost(async (base, client) => {
  await setScenario(base, { name: 'queued', releaseMs: 450, firstChunkMs: 150, chunkMs: 40 });
  const seenP = listen(client, 1100, saw('run.completed'));
  await sleep(30);
  const reply = (await (await post(base, '/api/task', { text: '排在我前面还有任务', sessionId: 's-q', mode: 'auto' })).json()) as Record<string, unknown>;
  assert.deepEqual(reply, { ok: true, queued: true, images: 0 });
  const seen = await seenP;
  const env = envelopes(seen);
  assert.deepEqual(env.map((e) => e.env.kind), ['run.started', 'run.completed']);
  assert.equal(env.filter((e) => e.env.kind === 'run.started').length, 1, 'run.started 只发一次(用户消息不重复上屏)');
  assert.ok(env[0]!.at >= 430, `排队期间不该有帧;run.started 不早于 releaseMs(${env[0]!.at}ms)`);
  const firstText = deltas(seen)[0]!;
  assert.ok(firstText.at - env[0]!.at >= 130, `开始之后还要等 firstChunkMs 才出正文(${firstText.at - env[0]!.at}ms)`);
  assert.equal(deltas(seen).map((d) => d.chunk).join(''), ANSWER);
}));

test('keep:true 的场景一直沿用,直到 reset 或被新场景替换', async () => withHost(async (base, client) => {
  await setScenario(base, { name: 'slow', firstChunkMs: 40, chunkMs: 20, keep: true });
  const seenP = listen(client, 600, (s) => envelopes(s).filter((e) => e.env.kind === 'run.started').length >= 2);
  await sleep(30);
  await post(base, '/api/task', { text: '一', sessionId: 's-k1', mode: 'auto' });
  await sleep(150);
  await post(base, '/api/task', { text: '二', sessionId: 's-k2', mode: 'auto' });
  const seen = await seenP;
  assert.deepEqual(envelopes(seen).filter((e) => e.env.kind === 'run.started').map((e) => (e.env.payload as { task: string }).task), ['一', '二']);
  assert.equal(kinds(seen).includes('tool.started'), false, '两条都没走默认脚本');
  assert.deepEqual(await (await fetch(`${base}/api/fake/stats`, { headers })).json(), { tasks: 2, modelCalls: [], scenarios: ['slow', 'slow'] });
  await post(base, '/api/fake/reset', { providers: 'default' });
  assert.deepEqual(await (await fetch(`${base}/api/fake/stats`, { headers })).json(), { tasks: 0, modelCalls: [], scenarios: [] }, 'reset 清掉计数');
}));

/** 记录式的场景端口:定时器不执行、只入队,由 advance() 按排好的时间逐步推进 —— 时间线可以精确断言,不看墙钟。 */
function timeline() {
  const calls: Array<{ t: number; what: string }> = [];
  const queue: Array<{ t: number; fn: () => void }> = [];
  let now = 0;
  const port: ScenarioPort = {
    emit: (_sid, runId, kind, payload) => {
      const which = kind === 'run.failed' ? ((payload.error as { message: string }).message === RATE_LIMITED_ERROR ? ':main' : ':warning') : '';
      calls.push({ t: now, what: `${kind} ${runId}${which}` });
      return calls.length;
    },
    delta: (_sid, k) => { calls.push({ t: now, what: `delta ${k}` }); },
    wait: (fn, ms) => { queue.push({ t: now + ms, fn }); },
  };
  const advance = (): void => {
    for (;;) {
      queue.sort((a, b) => a.t - b.t);
      const step = queue.shift();
      if (step === undefined) return;
      now = step.t;
      step.fn();
    }
  };
  return { port, calls, advance, pending: (): number => queue.length };
}

test('时间线:各步的延迟是排好的 —— run.started 不等、排队期间不出帧、内部警告跟在主错误后 150ms(不看墙钟)', () => {
  const task = { sessionId: 's', runId: 'r-1', text: '你好', mode: 'auto' };
  const at = (tl: ReturnType<typeof timeline>, what: RegExp): number[] => tl.calls.filter((c) => what.test(c.what)).map((c) => c.t);

  const slow = timeline();
  playScenario({ name: 'slow' }, slow.port, task);
  assert.deepEqual(slow.calls, [{ t: 0, what: 'run.started r-1' }], 'run.started 同步发出,不等 firstChunkMs');
  slow.advance();
  assert.deepEqual(at(slow, /delta text/), [8000, 8400, 8800], '默认 8 秒后才出第一片,之后每 400ms');
  assert.deepEqual(at(slow, /run\.completed/), [9200]);
  assert.equal(slow.pending(), 0, '场景排的步骤到此为止');

  const think = timeline();
  playScenario({ name: 'reasoning' }, think.port, task);
  think.advance();
  assert.deepEqual(at(think, /run\.started/), [0]);
  assert.deepEqual(at(think, /delta reasoning/), Array.from({ length: 12 }, (_, i) => 400 * (i + 1)), '12 行思考,每 400ms 一行');
  assert.deepEqual(at(think, /delta text/), [5200, 5600, 6000], '思考全部发完之后才开始正文');
  assert.deepEqual(at(think, /run\.completed/), [6400]);
  assert.equal(think.pending(), 0);

  const limited = timeline();
  playScenario({ name: 'rate-limited' }, limited.port, task);
  limited.advance();
  assert.deepEqual(limited.calls.map((c) => [c.t, c.what]), [[0, 'run.started r-1'], [1200, 'run.failed r-1:main'], [1350, 'run.failed r-1:warning']], '默认 1.2 秒后失败;内部警告跟在主错误后 150ms');
  assert.equal(limited.pending(), 0, '不会有第三条');

  const queued = timeline();
  playScenario({ name: 'queued' }, queued.port, task);
  assert.equal(queued.calls.length, 0, '答复 queued 时什么都没发');
  assert.equal(queued.pending(), 1, '只排了一步:releaseMs 后才开始');
  queued.advance();
  assert.deepEqual(queued.calls.map((c) => [c.t, c.what]), [[2500, 'run.started r-1'], [3700, 'delta text'], [4100, 'delta text'], [4500, 'delta text'], [4900, 'run.completed r-1']], '默认 2.5 秒后才开始,再过 1.2 秒出第一片正文');
});
