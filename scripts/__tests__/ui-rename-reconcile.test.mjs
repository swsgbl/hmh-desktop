/**
 * NARROW5 + NARROW6:改名对账 —— 调用方的线程号从不落盘,按它改名 runtime 回 404,发过第一句话也是;
 * 每个线程记下它第一个回合的首句话与起止(不管有没有待补存的改名),列表里恰好一条对得上时,按那条的记录号把名字补存上去。
 * 对账的三个时机:这个线程的运行结束时 / 每次会话列表刷新之后 / 改名请求回 NOT_FOUND 的那一刻(第一个回合此刻已经完整)。
 * 纯逻辑 + 静态渲染(react-dom/server,不起 Electron、不连内核)+ App.tsx 接线合同。
 * 规则的出处:renderer/src/rename-reconcile.ts。
 * 内核的事实(G:/hmharness 6106d7e,只读):列表里的 task 与 run.started 信封里的 task 是同一个 item.text;
 * 记录的 createdAt 是 Session.create 那一刻的 UTC 整秒,在 run.started 之后、运行结束之前。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  RENAME_SLACK_MS, canReconcile, createBridgeRenameLedger, listedTitle, noteRunEnded, noteRunStarted, pickRenamedRecord,
} from '../../apps/desktop/renderer/src/rename-reconcile.ts';
import { Sidebar } from '../../apps/desktop/renderer/src/components/Sidebar.tsx';
import { stringsFor } from '../../apps/desktop/renderer/src/i18n.ts';

const THREAD = 'web-mabc123';
const CWD = 'G:\\proj';
const TASK = '帮我写一个脚本';
const TITLE = '新名字';
/** 第一个回合:run.started 信封的 occurredAt(到毫秒)、结束信封的 occurredAt、内核记录的 createdAt(只到秒,落在这一回合里)。 */
const STARTED = '2026-12-19T04:00:05.400Z';
const ENDED = '2026-12-19T04:00:09.000Z';
const CREATED = '2026-12-19T04:00:06.000Z';
/** 第二个回合的信封时刻。上一个回合成功结束之后,内核把后面的回合都追加在同一条记录上(server.ts:532、605);
 *  下面的 k2 只用来证明窗口与首句话只认第一个回合。 */
const TASK_2 = '第二句话';
const STARTED_2 = '2026-12-19T04:10:00.000Z';
const ENDED_2 = '2026-12-19T04:10:03.000Z';
const CREATED_2 = '2026-12-19T04:10:01.000Z';

/** 一条待补存的改名(不带运行信息)。 */
const pending = (extra = {}) => ({ threadId: THREAD, title: TITLE, cwd: CWD, ...extra });
/** 这个线程的第一个回合,已经跑完。 */
const first = (extra = {}) => ({ task: TASK, startedAt: STARTED, endedAt: ENDED, ...extra });
/** 这个线程的第一个回合,还在运行(没有结束时刻这个键)。 */
const running = () => ({ task: TASK, startedAt: STARTED });
/** 会话列表里的一行(内核 GET /api/sessions 的同名字段)。 */
const row = (id, extra = {}) => ({ id, title: '', task: TASK, cwd: CWD, createdAt: CREATED, ...extra });
const pick = (run, rows) => pickRenamedRecord(pending(), run, rows);

/* ---------- 判定:pickRenamedRecord ---------- */

test('对账:恰好一条对得上 → 这一条的记录号', () => {
  assert.equal(pick(first(), [row('k0', { task: '别的任务' }), row('k1')]), 'k1');
});

test('对账:列表是空的 → 不猜', () => {
  assert.equal(pick(first(), []), null);
});

test('对账:两条都对得上 → 不猜', () => {
  assert.equal(pick(first(), [row('k1'), row('k2')]), null);
});

test('对账:记录比运行开始的那一秒早 1 秒 → 算', () => {
  assert.equal(pick(first(), [row('k1', { createdAt: '2026-12-19T04:00:04.000Z' })]), 'k1');
});

test('对账:记录比运行开始的那一秒早 2 秒 → 不算', () => {
  assert.equal(pick(first(), [row('k1', { createdAt: '2026-12-19T04:00:03.000Z' })]), null);
});

test('对账:记录比运行结束晚 1 秒 → 算', () => {
  assert.equal(pick(first(), [row('k1', { createdAt: '2026-12-19T04:00:10.000Z' })]), 'k1');
});

test('对账:记录比运行结束晚 2 秒 → 不算', () => {
  assert.equal(pick(first(), [row('k1', { createdAt: '2026-12-19T04:00:11.000Z' })]), null);
});

test('对账:cwd 不同 → 不算', () => {
  assert.equal(pick(first(), [row('k1', { cwd: 'G:\\other' })]), null);
});

test('对账:cwd 只是前缀相同 → 不算', () => {
  assert.equal(pick(first(), [row('k1', { cwd: 'G:\\proj-2' })]), null);
});

test('对账:task 不同 → 不算', () => {
  assert.equal(pick(first(), [row('k1', { task: '帮我写两个脚本' })]), null);
});

test('对账:task 与首句话只差一个空格 → 不算(整串比)', () => {
  assert.equal(pick(first(), [row('k1', { task: `${TASK} ` })]), null);
});

test('对账:线程号自己的那一行不算候选', () => {
  assert.equal(pick(first(), [row(THREAD)]), null);
});

test('对账:线程号自己的那一行在列表里,别的行都对不上 → 不猜', () => {
  assert.equal(pick(first(), [row(THREAD), row('k1', { task: '别的' })]), null);
});

test('对账:这个线程没有第一回合(没运行过)→ 不判', () => {
  assert.equal(pick(undefined, [row('k1')]), null);
});

test('对账:第一个回合缺首句话 → 不判', () => {
  assert.equal(pick({ startedAt: STARTED, endedAt: ENDED }, [row('k1')]), null);
});

test('对账:第一个回合缺起始时刻 → 不判', () => {
  assert.equal(pick({ task: TASK, endedAt: ENDED }, [row('k1')]), null);
});

test('对账:第一个回合还在运行(没有结束时刻)→ 不判', () => {
  assert.equal(pick(running(), [row('k1')]), null);
});

test('对账:同一句首句话的旧记录在窗口外 → 只算窗口里的那一条', () => {
  assert.equal(pick(first(), [row('k-old', { createdAt: '2026-12-18T04:00:06.000Z' }), row('k1')]), 'k1');
});

test('对账:createdAt 不是时间的行不算', () => {
  assert.equal(pick(first(), [row('k1', { createdAt: 'not a time' })]), null);
});

test('对账:信封上的时刻解析不出来 → 不判', () => {
  assert.equal(pick(first({ startedAt: 'not a time' }), [row('k1')]), null);
});

test('窗口两头的余量是 1 秒', () => {
  assert.equal(RENAME_SLACK_MS, 1_000);
});

/* ---------- 能不能对账:canReconcile ---------- */

test('能不能对账:有待补存的改名、第一个回合完整 → 能', () => {
  assert.equal(canReconcile(pending(), first()), true);
});

test('能不能对账:第一个回合还在运行 → 不能', () => {
  assert.equal(canReconcile(pending(), running()), false);
});

test('能不能对账:这个线程没有第一回合 → 不能', () => {
  assert.equal(canReconcile(pending(), undefined), false);
});

test('能不能对账:没有待补存(第一个回合跑完了也一样)→ 不能', () => {
  assert.equal(canReconcile(undefined, first()), false);
});

/* ---------- 记账:第一个回合 ---------- */

test('run.started:这个线程还没有第一回合 → 记下首句话与起始时刻(没有结束时刻)', () => {
  assert.deepEqual({ ...noteRunStarted(undefined, TASK, STARTED) }, { task: TASK, startedAt: STARTED });
});

test('run.started:第一个回合已经跑完了 → 不动(第二句话、第二回合的起始时刻都不进来)', () => {
  assert.deepEqual({ ...noteRunStarted(first(), TASK_2, STARTED_2) }, first());
});

test('run.started:第一个回合还在运行 → 也不动', () => {
  assert.deepEqual({ ...noteRunStarted(running(), TASK_2, STARTED_2) }, running());
});

test('run.completed / run.failed:第一个回合还没有结束时刻 → 记下,别的都不动', () => {
  assert.deepEqual({ ...noteRunEnded(running(), ENDED) }, first());
});

test('结束时刻只记一次:第二个回合结束不改写第一个回合的结束时刻', () => {
  assert.deepEqual({ ...noteRunEnded(first(), ENDED_2) }, first());
});

test('结束信封先到、没见过这个线程的 run.started → 什么都不记', () => {
  assert.equal(noteRunEnded(undefined, ENDED), undefined);
});

/* ---------- 流程:假的 bridge ---------- */

/** 假的 preload bridge:记录号与线程号是两回事(与真内核同形);不认识的记录号回 NOT_FOUND;
 *  listDown 里记的第几次取列表回「host 没就绪」(列表在取的那一刻就定了)。 */
function fakeKernel() {
  const k = { rows: [], known: new Set(), titles: new Map(), lists: 0, renames: [], listGate: null, renameGate: null, listDown: new Set() };
  const bridge = {
    sessions: async () => {
      k.lists += 1;
      if (k.listDown.has(k.lists)) return { error: 'host not ready', code: 'HOST_NOT_READY' };
      if (k.listGate !== null) await k.listGate;
      return { sessions: k.rows.map((r) => ({ ...r })), nextCursor: null };
    },
    sessionRename: async (id, title) => {
      k.renames.push([id, title]);
      if (k.renameGate !== null) await k.renameGate;
      if (!k.known.has(id)) return { ok: false, code: 'NOT_FOUND', error: 'session not found' };
      k.titles.set(id, title);
      return { ok: true, title };
    },
  };
  return { k, bridge };
}

const openLedger = () => {
  const { k, bridge } = fakeKernel();
  const saved = [];
  const ledger = createBridgeRenameLedger(bridge, (threadId) => saved.push(threadId));
  return { k, saved, ledger };
};
/** 在途的对账都是已决的 promise,过一个宏任务就都落定。 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** 等到条件成立为止(最多 20 个宏任务)。 */
const spinUntil = async (pred) => {
  for (let spins = 0; !pred() && spins < 20; spins += 1) await settle();
};

/** 改名回 NOT_FOUND → 第一句话发出去了(运行进行中),内核已经建了记录 k1。 */
const firstRunStarted = () => {
  const f = openLedger();
  f.ledger.put(THREAD, TITLE, CWD);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.k.known.add('k1');
  return f;
};
/** 第一回合结束;内核的列表此刻是 rows。 */
const endFirstRun = (f, rows = [row('k1')]) => {
  f.k.rows = rows;
  f.ledger.runEnded(THREAD, ENDED);
  return f;
};
const firstRunEnded = (rows) => endFirstRun(firstRunStarted(), rows);

/** 第一句话发出去、已经跑完 —— 此时刻意没有待补存的改名(「先聊一句、再改名」的起点)。 */
const ranFirst = () => {
  const f = openLedger();
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runEnded(THREAD, ENDED);
  return f;
};
/** 第一个回合跑完了才改名(回 NOT_FOUND);内核此刻认得记录 k1。 */
const renameAfterFirstRun = (rows = [row('k1')]) => {
  const f = ranFirst();
  f.k.rows = rows;
  f.k.known.add('k1');
  f.ledger.put(THREAD, TITLE, CWD);
  return f;
};
/** 第一句话的运行进行中改名(回 NOT_FOUND);内核此刻认得记录 k1。 */
const renameDuringFirstRun = () => {
  const f = openLedger();
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.k.known.add('k1');
  f.ledger.put(THREAD, TITLE, CWD);
  return f;
};
/** 第二个回合从头到尾跑一遍;内核的列表此刻是 rows。 */
const secondRunEnded = (f, rows = [row('k1')]) => {
  f.k.rows = rows;
  f.ledger.runStarted(THREAD, TASK_2, STARTED_2);
  f.ledger.runEnded(THREAD, ENDED_2);
  return f;
};

/* ---- 先改名、后发第一句(NARROW5 的主流程) ---- */

test('流程:运行结束 → 改名请求发给的是内核的记录号', async () => {
  const f = firstRunEnded();
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('流程:运行结束 → 待补存清掉(存上了的回调来了一次)', async () => {
  const f = firstRunEnded();
  await settle();
  assert.deepEqual(f.saved, [THREAD]);
});

test('流程:运行结束那一次对账取了一次内核的列表', async () => {
  const f = firstRunEnded();
  await settle();
  assert.equal(f.k.lists, 1);
});

test('流程:存上了之后再刷新 → 不再发、也没有要按待补存显示的名字', async () => {
  const f = firstRunEnded();
  await settle();
  const titles = f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.equal(titles.size + f.k.renames.length, 1);
});

test('流程:运行结束时列表里还没有 → 不发、留着', async () => {
  const f = firstRunEnded([]);
  await settle();
  assert.deepEqual(f.k.renames, []);
});

test('流程:下一次刷新出现了 → 这一次才发', async () => {
  const f = firstRunEnded([]);
  await settle();
  f.k.rows = [row('k1')];
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('流程:下一次刷新出现了 → 存上了的回调来了一次', async () => {
  const f = firstRunEnded([]);
  await settle();
  f.k.rows = [row('k1')];
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.deepEqual(f.saved, [THREAD]);
});

test('流程:候选有两条 → 运行结束时不发', async () => {
  const f = firstRunEnded([row('k1'), row('k2')]);
  await settle();
  assert.deepEqual(f.k.renames, []);
});

test('流程:候选有两条 → 刷新时也不发、留着', async () => {
  const f = firstRunEnded([row('k1'), row('k2')]);
  await settle();
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.deepEqual(f.k.renames, []);
});

test('流程:候选有两条 → 刷新时没有要按待补存显示的名字', async () => {
  const f = firstRunEnded([row('k1'), row('k2')]);
  await settle();
  assert.equal(f.ledger.titlesFor(f.k.rows).size, 0);
});

test('流程:同一个线程改了两次(都在运行之前)→ 只认最新的名字', async () => {
  const f = openLedger();
  f.ledger.put(THREAD, '旧名字', CWD);
  f.ledger.put(THREAD, TITLE, CWD);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.k.known.add('k1');
  endFirstRun(f);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('流程:第一个补存请求在途时又改了一次 → 旧名字存上之后,新名字那一条接着也存上', async () => {
  const f = firstRunStarted();
  let release;
  f.k.renameGate = new Promise((resolve) => { release = resolve; });
  endFirstRun(f);
  await spinUntil(() => f.k.renames.length === 1);
  f.ledger.put(THREAD, '更新的名字', CWD);
  f.k.renameGate = null;
  release();
  await settle();
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE], ['k1', '更新的名字']]);
});

test('流程:在途时又改了一次 → 「存上了」只在最后一个名字落地之后来一次', async () => {
  const f = firstRunStarted();
  let release;
  f.k.renameGate = new Promise((resolve) => { release = resolve; });
  endFirstRun(f);
  await spinUntil(() => f.k.renames.length === 1);
  f.ledger.put(THREAD, '更新的名字', CWD);
  f.k.renameGate = null;
  release();
  await settle();
  await settle();
  assert.deepEqual(f.saved, [THREAD]);
});

test('流程:运行中又改了一次名 → 运行结束时用新名字补存', async () => {
  const f = openLedger();
  f.ledger.put(THREAD, '旧名字', CWD);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.put(THREAD, TITLE, CWD);
  f.k.known.add('k1');
  endFirstRun(f);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('流程:等列表的时候又改了一次 → 发出去的请求没有一个用旧名字', async () => {
  const f = firstRunStarted();
  let release;
  f.k.listGate = new Promise((resolve) => { release = resolve; });
  endFirstRun(f);
  await spinUntil(() => f.k.lists === 1);
  f.ledger.put(THREAD, '更新的名字', CWD);
  f.k.listGate = null;
  release();
  await settle();
  await settle();
  assert.deepEqual(f.k.renames.filter(([, title]) => title !== '更新的名字'), []);
});

test('流程:在途时又改了一次名、那一刻列表没拿到 → 旧名字存上之后为这个线程再对一次,新名字也存上', async () => {
  const f = firstRunStarted();
  let release;
  f.k.renameGate = new Promise((resolve) => { release = resolve; });
  endFirstRun(f);
  await spinUntil(() => f.k.renames.length === 1);
  f.k.listDown.add(f.k.lists + 1);
  f.ledger.put(THREAD, '更新的名字', CWD);
  f.k.renameGate = null;
  release();
  await settle();
  await settle();
  assert.deepEqual(f.k.titles.get('k1'), '更新的名字');
});

test('流程:改名之后这个线程一次都没运行过 → 刷新时不对账、不发', async () => {
  const f = openLedger();
  f.ledger.put(THREAD, TITLE, CWD);
  f.k.rows = [row('k1')];
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.deepEqual(f.k.renames, []);
});

test('流程:没见过这个线程的 run.started(结束信封先到)→ 运行结束也不取列表来对', async () => {
  const f = openLedger();
  f.ledger.put(THREAD, TITLE, CWD);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.equal(f.k.lists, 0);
});

test('流程:运行进行中(只有 run.started)刷新 → 不发、留着', async () => {
  const f = firstRunStarted();
  f.k.rows = [row('k1')];
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.deepEqual(f.k.renames, []);
});

test('流程:第二个回合开始 → 窗口不变:第一个回合结束时列表里还没有的那条记录,第二个回合结束时照样对得上', async () => {
  const f = firstRunEnded([]);
  await settle();
  secondRunEnded(f, [row('k1')]);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('流程:第二个回合开始后、还没结束时刷新 → 仍按第一回合的窗口对得上', async () => {
  const f = firstRunEnded([]);
  await settle();
  f.k.rows = [row('k1')];
  f.ledger.runStarted(THREAD, TASK_2, STARTED_2);
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('流程:第二个回合建的那条记录不算(首句话与窗口都只认第一个回合)', async () => {
  const f = firstRunEnded([]);
  await settle();
  secondRunEnded(f, [row('k2', { task: TASK_2, createdAt: CREATED_2 })]);
  await settle();
  assert.deepEqual(f.k.renames, []);
});

test('流程:第二个回合结束不把窗口拉长:第一回合之后才建的同名记录不算', async () => {
  const f = firstRunEnded([]);
  await settle();
  secondRunEnded(f, [row('k2', { createdAt: CREATED_2 })]);
  await settle();
  assert.deepEqual(f.k.renames, []);
});

test('流程:补存没存上(内核没认)→ 留着(没有「存上了」)', async () => {
  const f = firstRunStarted();
  f.k.known.clear();
  endFirstRun(f);
  await settle();
  assert.deepEqual(f.saved, []);
});

test('流程:补存没存上 → 下一次刷新再发一次', async () => {
  const f = firstRunStarted();
  f.k.known.clear();
  endFirstRun(f);
  await settle();
  f.k.known.add('k1');
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.equal(f.k.renames.length, 2);
});

test('流程:列表没拿到(host 没就绪)→ 不发', async () => {
  const renameCalls = [];
  const ledger = createBridgeRenameLedger({
    sessions: async () => ({ error: 'host not ready', code: 'HOST_NOT_READY' }),
    sessionRename: async (id, title) => { renameCalls.push([id, title]); return { ok: true, title }; },
  }, () => {});
  ledger.put(THREAD, TITLE, CWD);
  ledger.runStarted(THREAD, TASK, STARTED);
  ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.deepEqual(renameCalls, []);
});

test('流程:列表没拿到 → 之后拿到了再发', async () => {
  const rows = [];
  const renameCalls = [];
  const ledger = createBridgeRenameLedger({
    sessions: async () => (rows.length === 0 ? { error: 'host not ready', code: 'HOST_NOT_READY' } : { sessions: rows, nextCursor: null }),
    sessionRename: async (id, title) => { renameCalls.push([id, title]); return { ok: true, title }; },
  }, () => {});
  ledger.put(THREAD, TITLE, CWD);
  ledger.runStarted(THREAD, TASK, STARTED);
  ledger.runEnded(THREAD, ENDED);
  await settle();
  rows.push(row('k1'));
  ledger.titlesFor(rows);
  await settle();
  assert.deepEqual(renameCalls, [['k1', TITLE]]);
});

test('流程:待补存已经不用补了(直接存上 / 别的失败回滚)→ 运行结束也不取列表来对', async () => {
  const f = openLedger();
  f.ledger.put(THREAD, TITLE, CWD);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.delete(THREAD);
  f.k.rows = [row('k1')];
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.equal(f.k.lists, 0);
});

test('流程:别的线程的运行不碰这一条', async () => {
  const f = openLedger();
  f.ledger.put(THREAD, TITLE, CWD);
  f.k.rows = [row('k1')];
  f.ledger.runStarted('web-other', TASK, STARTED);
  f.ledger.runEnded('web-other', ENDED);
  await settle();
  assert.equal(f.k.lists, 0);
});

test('流程:两条待补存各对各的记录', async () => {
  const f = openLedger();
  f.ledger.put(THREAD, '名字甲', CWD);
  f.ledger.put('web-second', '名字乙', 'G:\\two');
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runStarted('web-second', TASK, STARTED);
  f.k.known.add('k1');
  f.k.known.add('k2');
  f.k.rows = [row('k1'), row('k2', { cwd: 'G:\\two' })];
  f.ledger.runEnded(THREAD, ENDED);
  f.ledger.runEnded('web-second', ENDED);
  await settle();
  assert.deepEqual(f.k.titles, new Map([['k1', '名字甲'], ['k2', '名字乙']]));
});

/* ---- 记运行:每个线程都记,不管有没有待补存的改名 ---- */

test('记运行:没有待补存的线程 → 第一个回合结束时(完成)不取列表、不发', async () => {
  const f = ranFirst();
  await settle();
  assert.equal(f.k.lists + f.k.renames.length, 0);
});

test('记运行:别的线程的第一个回合也记下了 → 它后来改名回 NOT_FOUND,当场对上它自己的记录', async () => {
  const f = openLedger();
  f.ledger.runStarted('web-other', TASK, STARTED);
  f.ledger.runEnded('web-other', ENDED);
  await settle();
  f.k.known.add('k9');
  f.k.rows = [row('k9')];
  f.ledger.put('web-other', '别的名字', CWD);
  await settle();
  assert.deepEqual(f.k.renames, [['k9', '别的名字']]);
});

/* ---- 先聊一句、运行结束之后才改名(G2) ---- */

test('G2:发第一句、运行结束之后改名(回 NOT_FOUND)→ 当场取了一次内核的列表', async () => {
  const f = renameAfterFirstRun();
  await settle();
  assert.equal(f.k.lists, 1);
});

test('G2:发第一句、运行结束之后改名 → 改名请求当场发给的是内核的记录号', async () => {
  const f = renameAfterFirstRun();
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('G2:发第一句、运行结束之后改名 → 待补存清掉(存上了的回调来了一次)', async () => {
  const f = renameAfterFirstRun();
  await settle();
  assert.deepEqual(f.saved, [THREAD]);
});

test('G2:当场存上之后刷新 → 不再发', async () => {
  const f = renameAfterFirstRun();
  await settle();
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('G2:聊到第二个回合也跑完了才改名 → 窗口仍是第一回合的,对得上第一回合建的那条记录', async () => {
  const f = ranFirst();
  f.ledger.runStarted(THREAD, TASK_2, STARTED_2);
  f.ledger.runEnded(THREAD, ENDED_2);
  await settle();
  f.k.known.add('k1');
  f.k.rows = [row('k1')];
  f.ledger.put(THREAD, TITLE, CWD);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('G2:存上之后(待补存已清)再改一次名、回的还是 NOT_FOUND → 第一个回合的记录还在,当场又对上同一条记录', async () => {
  const f = renameAfterFirstRun();
  await settle();
  f.ledger.put(THREAD, '再改一次', CWD);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE], ['k1', '再改一次']]);
});

test('G2:当场那次列表没拿到(host 没就绪)→ 不发', async () => {
  const f = ranFirst();
  f.k.known.add('k1');
  f.k.rows = [row('k1')];
  f.k.listDown.add(1);
  f.ledger.put(THREAD, TITLE, CWD);
  await settle();
  assert.deepEqual(f.k.renames, []);
});

test('G2:当场那次列表没拿到 → 待补存留着,之后刷新拿到了再发', async () => {
  const f = ranFirst();
  f.k.known.add('k1');
  f.k.rows = [row('k1')];
  f.k.listDown.add(1);
  f.ledger.put(THREAD, TITLE, CWD);
  await settle();
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

/* ---- 第一句的运行进行中改名(G1) ---- */

test('G1:第一句运行进行中改名(回 NOT_FOUND)→ 不取列表、不发(第一个回合还没结束)', async () => {
  const f = renameDuringFirstRun();
  f.k.rows = [row('k1')];
  await settle();
  assert.equal(f.k.lists + f.k.renames.length, 0);
});

test('G1:第一句运行进行中改名 → 运行结束,改名请求发给的是内核的记录号', async () => {
  const f = renameDuringFirstRun();
  endFirstRun(f);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('G1:第一句运行进行中改名 → 运行结束,待补存清掉(存上了的回调来了一次)', async () => {
  const f = renameDuringFirstRun();
  endFirstRun(f);
  await settle();
  assert.deepEqual(f.saved, [THREAD]);
});

test('G1:列表一共只取过一次(运行结束那一次,改名当时没取)', async () => {
  const f = renameDuringFirstRun();
  endFirstRun(f);
  await settle();
  assert.equal(f.k.lists, 1);
});

/* ---- 时机 3 的反例 / FirstRun 完整但对不上 / 第一个回合的窗口留着 ---- */

test('时机 3 反例:改名回 NOT_FOUND 时这个线程没运行过 → 不取列表', async () => {
  const f = openLedger();
  f.ledger.put(THREAD, TITLE, CWD);
  await settle();
  assert.equal(f.k.lists, 0);
});

test('FirstRun 完整但对不上(列表里没有)→ 取了一次列表', async () => {
  const f = renameAfterFirstRun([]);
  await settle();
  assert.equal(f.k.lists, 1);
});

test('FirstRun 完整但对不上(列表里没有)→ 没发', async () => {
  const f = renameAfterFirstRun([]);
  await settle();
  assert.deepEqual(f.k.renames, []);
});

test('FirstRun 完整但对不上 → 待补存留着:之后刷新出现了,这一次才发', async () => {
  const f = renameAfterFirstRun([]);
  await settle();
  f.k.rows = [row('k1')];
  f.ledger.titlesFor(f.k.rows);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

test('第一回合结束时列表没拿到(host 没就绪)→ 第二个回合结束时再对,对上的是第一回合建的那条记录', async () => {
  const f = firstRunStarted();
  f.k.listDown.add(1);
  endFirstRun(f);
  await settle();
  secondRunEnded(f, [row('k1')]);
  await settle();
  assert.deepEqual(f.k.renames, [['k1', TITLE]]);
});

/* ---------- 名字上屏 ---------- */

test('名字上屏:对上了的那一行,列表刷新后显示的是新名字(不是首句话)', async () => {
  const f = firstRunEnded([]);
  await settle();
  f.k.rows = [row('k1')];
  const titles = f.ledger.titlesFor(f.k.rows);
  const [k1] = f.k.rows.map((s) => ({ id: s.id, title: listedTitle(s, titles, {}), task: s.task, outcome: '', turns: 0, toolUses: 0, updatedAt: s.createdAt, cwd: s.cwd }));
  const html = renderToStaticMarkup(h(Sidebar, sidebarProps([k1])));
  assert.match(html, /data-session-id="k1"[\s\S]*?<span class="session-title">新名字<\/span>/);
});

test('名字上屏:没对上的行,标题照覆盖表 / 内核的来(原行为不变)', () => {
  assert.equal(listedTitle(row('k1', { title: '内核的' }), new Map(), { k1: '覆盖的' }), '覆盖的');
});

test('名字上屏:没对上、覆盖表里也没有 → 内核的标题', () => {
  assert.equal(listedTitle(row('k1', { title: '内核的' }), new Map(), {}), '内核的');
});

function sidebarProps(items) {
  const L = stringsFor('zh');
  const noop = () => {};
  return {
    L, ariaHidden: false, search: '', setSearch: noop, searchRef: { current: null },
    statusFilter: 'all', setStatusFilter: noop, workspaces: null,
    wsMenu: { where: null, anchor: null, keyboard: false, open: noop, close: noop },
    wsEntries: [], groups: [{ cwd: CWD, name: 'proj', items }], collapsed: new Set(), toggleGroup: noop,
    total: items.length, activeId: '', open: noop, pinned: new Set(), togglePin: noop,
    exportSession: noop, sessionOp: noop, renamingId: null, startRename: noop, commitRename: noop, cancelRename: noop,
    busy: new Set(), hasMore: false, loadMore: noop,
  };
}

/* ---------- App.tsx 接线合同(静态) ---------- */

const app = readFileSync(new URL('../../apps/desktop/renderer/src/App.tsx', import.meta.url), 'utf8');

test('App 接线:run.started(不管在不在视图里)把首句话与信封时刻交给账本', () => {
  assert.match(app, /const task = String\(\(env\.payload as \{ task\?: string \}\)\.task \?\? ''\);\n\s+renameLedgerRef\.current\?\.runStarted\(env\.sessionId, task, env\.occurredAt\);\n\s+if \(inView\) \{/);
});

test('App 接线:run.completed 那一支把结束时刻交给账本', () => {
  assert.match(app, /env\.kind === 'run\.completed'\)[\s\S]*?renameLedgerRef\.current\?\.runEnded\(env\.sessionId, env\.occurredAt\);\n\s+\} else if \(env\.kind === 'run\.failed'\) \{/);
});

test('App 接线:run.failed 那一支把结束时刻交给账本', () => {
  assert.match(app, /else if \(env\.kind === 'run\.failed'\)[\s\S]*?renameLedgerRef\.current\?\.runEnded\(env\.sessionId, env\.occurredAt\);\n\s+\}\n\s+\}, \[commitWait, cancelQueueFallback, contentArrived, runEnded\]\);/);
});

test('App 接线:按线程号再发一次改名的旧 flush 已经没有', () => {
  assert.doesNotMatch(app, /flushPendingRename|flushRenameRef|pendingRename/);
});

test('App 接线:每次列表刷新拿到结果之后先对账(账本按这一页给名字)', () => {
  assert.match(app, /const pendingTitles = renameLedgerRef\.current\?\.titlesFor\(r\.sessions\) \?\? new Map<string, string>\(\);/);
});

test('App 接线:列表刷新后行标题按对账结果取', () => {
  assert.match(app, /title: listedTitle\(s, pendingTitles, overlay\),/);
});

test('App 接线:改名回 NOT_FOUND → 记一条待补存(线程号、名字、本地那一行的 cwd);当场对账在账本的 put 里', () => {
  assert.match(app, /if \(notFound\) renameLedgerRef\.current\?\.put\(id, title, cur\.cwd\);/);
});

test('App 接线:直接存上 → 这条待补存清掉', () => {
  assert.match(app, /else if \(ok\) \{ renameLedgerRef\.current\?\.delete\(id\); setOverlay\(id, null\); \}/);
});

test('App 接线:别的失败回滚 → 这条待补存也清掉', () => {
  assert.match(app, /\n\s+else \{\n\s+renameLedgerRef\.current\?\.delete\(id\);\n\s+setOverlay\(id, null\);/);
});
