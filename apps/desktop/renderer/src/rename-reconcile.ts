/**
 * 改名对账:调用方的线程号从不落盘,按它改名 runtime 回 404 —— 发过第一句话也是。
 * 内核到第一句话发出后才建自己的记录(记录号是它自己的,列表里拿得到),之后的回合都追加在这条记录上,
 * 列表里的 task 是第一句话。所以每个线程记下它第一个回合的首句话与起止(时刻取内核信封的 occurredAt,不用客户端时钟),
 * 不管这个线程有没有待补存的改名 —— 改名可能来在第一句话之后、也可能来在它运行的时候。
 * 会话列表里恰好一条对得上,才按那条的记录号改名;零条或多条都留着下一次再对,不猜。
 * 只放判定与记账,不碰 DOM、不碰 React。
 */
import type { HmhBridge } from './bridge.ts';

/** 一条待补存的改名。threadId 是调用方的线程号,不是内核的记录号。 */
export interface PendingRename {
  threadId: string;
  title: string;
  cwd: string;
}

/** 一个线程的第一个回合:内核那条记录就是这一回合建的,列表里的 task 是这一回合的首句话。 */
export interface FirstRun {
  task: string;
  startedAt: string;
  /** 第一个回合结束(完成或失败)的时刻;运行进行中没有。 */
  endedAt?: string;
}

/** 对账只看列表每一行的这几列(内核 GET /api/sessions 的同名字段)。 */
export interface RenameRow {
  id: string;
  title: string;
  task: string;
  cwd: string;
  createdAt: string;
}

/** 窗口两头的余量:内核记录的 createdAt 只到秒,信封上的时刻到毫秒。 */
export const RENAME_SLACK_MS = 1_000;

type CompleteFirstRun = FirstRun & { endedAt: string };

/** 第一个回合完整:首句话、起始时刻、结束时刻三样都有(前两样是同一笔记下的必填项)。 */
function complete(first: FirstRun | undefined): first is CompleteFirstRun {
  return first !== undefined && first.endedAt !== undefined;
}

/** 能不能对账:有待补存的改名,且这个线程的第一个回合完整。 */
export function canReconcile(pending: PendingRename | undefined, first: FirstRun | undefined): boolean {
  return pending !== undefined && complete(first);
}

function createdWithin(createdAt: string, fromMs: number, toMs: number): boolean {
  const ms = Date.parse(createdAt);
  return Number.isFinite(ms) && ms >= fromMs && ms <= toMs;
}

/**
 * 这个线程第一个回合建的那条内核记录:恰好一条才是它;零条或多条都回 null(不猜)。
 * 候选 = 记录号不是这个线程号 ∧ cwd 相同 ∧ task 与第一个回合的首句话整串相同
 *      ∧ createdAt 落在 [起始时刻所在的那一秒 − 1 秒, 结束时刻 + 1 秒] 之内(两头都算)。
 * 记录是 run.started 之后内核的子进程建的,所以落在这个窗口里。
 */
export function pickRenamedRecord(record: PendingRename, first: FirstRun | undefined, sessions: ReadonlyArray<RenameRow>): string | null {
  if (!complete(first)) return null;
  const fromMs = Math.floor(Date.parse(first.startedAt) / 1_000) * 1_000 - RENAME_SLACK_MS;
  const toMs = Date.parse(first.endedAt) + RENAME_SLACK_MS;
  const hits = sessions.filter((s) =>
    s.id !== record.threadId && s.cwd === record.cwd && s.task === first.task && createdWithin(s.createdAt, fromMs, toMs));
  return hits.length === 1 ? hits[0]?.id ?? null : null;
}

/** 这个线程的一个运行开始了:还没有第一回合 → 这就是第一个回合;已经有 → 不动(后面的回合不覆盖第一个)。 */
export function noteRunStarted(first: FirstRun | undefined, task: string, occurredAt: string): FirstRun {
  return first ?? { task, startedAt: occurredAt };
}

/** 第一个回合结束了(完成或失败):记下结束时刻,只记一次;没见过它的开始 → 什么都不记。 */
export function noteRunEnded(first: FirstRun | undefined, occurredAt: string): FirstRun | undefined {
  if (first === undefined || first.endedAt !== undefined) return first;
  return { ...first, endedAt: occurredAt };
}

/** 列表刷新之后这一行显示的标题:对上了待补存改名的那条记录先按那个名字显示(补存请求已在途);其余照旧。 */
export function listedTitle(row: RenameRow, pendingTitles: ReadonlyMap<string, string>, overlay: Readonly<Record<string, string>>): string {
  return pendingTitles.get(row.id) ?? overlay[row.id] ?? row.title;
}

export interface RenameLedger {
  /**
   * 改名请求回了 NOT_FOUND:记一条待补存(同一个线程只留最新的一条)。
   * 这个线程的第一个回合此刻已经完整 → 当场对一次账;还没发过第一句话 / 还在运行 → 等它结束。
   */
  put(threadId: string, title: string, cwd: string): void;
  /** 这条待补存不用再补了(直接存上了,或别的失败回滚)。 */
  delete(threadId: string): void;
  /** 每个线程都记它的第一个回合,不管有没有待补存的改名。 */
  runStarted(threadId: string, task: string, occurredAt: string): void;
  /** 记下第一个回合的结束时刻;这个线程有待补存的改名 → 对一次账。 */
  runEnded(threadId: string, occurredAt: string): void;
  /** 每次会话列表刷新拿到结果之后对账,并给出这一页里要按待补存名字显示的 记录号 → 名字。 */
  titlesFor(rows: ReadonlyArray<RenameRow>): Map<string, string>;
}

export interface RenameLedgerDeps {
  /** 内核的会话列表;没拿到回 null。 */
  list(): Promise<ReadonlyArray<RenameRow> | null>;
  /** 按记录号改名;存上了回 true。 */
  rename(recordId: string, title: string): Promise<boolean>;
  /** 存上了:这个线程的待补存已经清掉。 */
  saved(threadId: string): void;
}

export function createRenameLedger(deps: RenameLedgerDeps): RenameLedger {
  const pending = new Map<string, PendingRename>();
  /** 每个线程的第一个回合;不清理(每条 = 首句话 + 起止时刻,应用重启就没了)。 */
  const firstRuns = new Map<string, FirstRun>();

  /** 列表里恰好一条对得上 → 按记录号改名;存上了才清掉这条待补存。 */
  async function save(record: PendingRename, rows: ReadonlyArray<RenameRow>): Promise<void> {
    const recordId = pickRenamedRecord(record, firstRuns.get(record.threadId), rows);
    if (recordId === null || !(await deps.rename(recordId, record.title))) return;
    if (pending.get(record.threadId) !== record) {
      // 等答复的时候又改了一次:新名字那一条自己再对一次
      await reconcileThread(record.threadId);
      return;
    }
    pending.delete(record.threadId);
    deps.saved(record.threadId);
  }

  /** 取一次内核的列表(只用来对账,不替换界面上的列表),拿这个线程此刻最新的那一条待补存去对;第一个回合不完整就不取。 */
  async function reconcileThread(threadId: string): Promise<void> {
    const record = pending.get(threadId);
    if (!canReconcile(record, firstRuns.get(threadId))) return;
    const rows = await deps.list();
    if (rows === null) return;
    const latest = pending.get(threadId);
    if (latest === undefined) return;
    await save(latest, rows);
  }

  return {
    put(threadId, title, cwd) {
      pending.set(threadId, { threadId, title, cwd });
      void reconcileThread(threadId);
    },
    delete(threadId) {
      pending.delete(threadId);
    },
    runStarted(threadId, task, occurredAt) {
      firstRuns.set(threadId, noteRunStarted(firstRuns.get(threadId), task, occurredAt));
    },
    runEnded(threadId, occurredAt) {
      const next = noteRunEnded(firstRuns.get(threadId), occurredAt);
      if (next !== undefined) firstRuns.set(threadId, next);
      void reconcileThread(threadId);
    },
    titlesFor(rows) {
      const titles = new Map<string, string>();
      for (const record of pending.values()) {
        const recordId = pickRenamedRecord(record, firstRuns.get(record.threadId), rows);
        if (recordId === null) continue;
        titles.set(recordId, record.title);
        void save(record, rows);
      }
      return titles;
    },
  };
}

/** 接到 preload bridge 上的账本。 */
export function createBridgeRenameLedger(b: Pick<HmhBridge, 'sessions' | 'sessionRename'>, saved: (threadId: string) => void): RenameLedger {
  return createRenameLedger({
    list: async () => {
      const r = await b.sessions();
      return 'sessions' in r && Array.isArray(r.sessions) ? r.sessions : null;
    },
    rename: async (recordId, title) => {
      const r = await b.sessionRename(recordId, title);
      return 'ok' in r && r.ok === true;
    },
    saved,
  });
}
