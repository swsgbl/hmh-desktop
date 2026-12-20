/**
 * runtime-resolve.ts 单测(WFIX1)—— startHost() 的 runtime 入口解析。
 *
 * 覆盖:既有发现顺序(显式演示 > 保存的入口 > 内置开关 > 外部发现 > 内置兜底)的回归,
 * 以及保存的入口失效时的改道:丢弃失效项 → 外部发现 → 内置,给出要落盘的修正配置,
 * mode 不为 fake。exists 走真实临时目录;外部发现走注入 seam,不碰 PATH / npm / 用户配置。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { resolveRuntime } from '../../apps/desktop/electron/main/runtime-resolve.ts';
import { stringsFor } from '../../apps/desktop/renderer/src/i18n.ts';

const tmp =mkdtempSync(join(tmpdir(), 'hmh-runtime-resolve-'));
/** 在临时目录里放一个空文件并返回绝对路径(代表"存在")。 */
const touch = (rel) => {
  const p = join(tmp, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, '');
  return p;
};
const missing = (rel) => join(tmp, 'missing', rel);

/** 已装 CLI 的 hoisted 布局入口(实测案例:全局 CLI 11-27 更新后的位置)。 */
const CLI_ENTRY = touch('npm/node_modules/@hmharness/web/dist/desktop-host.js');
const BUNDLED = touch('resources/runtime/runtime.cjs');
const ADJACENT = join(tmp, 'hmharness', 'packages', 'web', 'src', 'desktop-host.ts');
/** 实测案例:10-30 保存的 nested 布局入口,CLI 更新后已不存在。 */
const STALE = missing('npm/node_modules/@hmharness/cli/node_modules/@hmharness/web/dist/desktop-host.js');

/** 默认=打包版、无保存入口、外部什么都没发现。 */
function run(over = {}) {
  const logs = [];
  const plan = resolveRuntime({
    forceFake: false,
    forceBundled: false,
    savedEntry: '',
    packaged: true,
    adjacent: ADJACENT,
    bundled: BUNDLED,
    exists: existsSync,
    detectExternal: () => '',
    log: (m) => logs.push(m),
    ...over,
  });
  return { plan, logs };
}
/** 改动前就有的三个字段(回归断言只用它们)。 */
const core = ({ entry, bundled, mode }) => ({ entry, bundled, mode });

test.after(() => rmSync(tmp, { recursive: true, force: true }));

/* ---------- 1. 既有发现顺序(回归,改动前就应成立) ---------- */
test('显式演示(forceFake)进 fake,即使保存的入口仍在', () => {
  assert.deepEqual(core(run({ forceFake: true, savedEntry: CLI_ENTRY }).plan), { entry: '', bundled: false, mode: 'fake' });
});

test('保存的入口仍存在 → 直接使用,不再探测', () => {
  const { plan, logs } = run({ savedEntry: CLI_ENTRY, detectExternal: () => { throw new Error('不应探测'); } });
  assert.deepEqual(core(plan), { entry: CLI_ENTRY, bundled: false, mode: 'real' });
  assert.equal(logs.length, 0);
});

test('保存的入口 = 内置路径(向导"内置精简内核"的持久形态)→ 内置', () => {
  assert.deepEqual(core(run({ savedEntry: BUNDLED }).plan), { entry: BUNDLED, bundled: true, mode: 'real' });
});

test('无保存入口 + HMH_DESKTOP_BUNDLED=1:内置就绪 → 内置;内置缺失 → fake 且记一行日志', () => {
  assert.deepEqual(core(run({ forceBundled: true }).plan), { entry: BUNDLED, bundled: true, mode: 'real' });
  const off = run({ forceBundled: true, bundled: missing('runtime.cjs') });
  assert.deepEqual(core(off.plan), { entry: '', bundled: false, mode: 'fake' });
  assert.equal(off.logs.length, 1);
});

test('无保存入口:外部发现命中 → 外部;未命中 → 内置兜底', () => {
  assert.deepEqual(core(run({ detectExternal: () => CLI_ENTRY }).plan), { entry: CLI_ENTRY, bundled: false, mode: 'real' });
  assert.deepEqual(core(run({}).plan), { entry: BUNDLED, bundled: true, mode: 'real' });
});

test('dev 相邻源码仓优先于外部发现;打包版不看相邻仓', () => {
  mkdirSync(dirname(ADJACENT), { recursive: true });
  writeFileSync(ADJACENT, '');
  assert.equal(run({ packaged: false, detectExternal: () => CLI_ENTRY }).plan.entry, ADJACENT);
  assert.equal(run({ packaged: true, detectExternal: () => CLI_ENTRY }).plan.entry, CLI_ENTRY);
});

test('外部发现返回不存在的路径(显式 env 指错)→ 维持原行为:fake', () => {
  assert.equal(run({ detectExternal: () => STALE }).plan.mode, 'fake');
});

/* ---------- 2. 保存的入口失效(WFIX1) ---------- */
test('保存的入口不存在 + 外部发现命中 → 改用发现的入口,mode=real,持久化修正,日志一行', () => {
  const { plan, logs } = run({ savedEntry: STALE, detectExternal: () => CLI_ENTRY });
  assert.deepEqual(core(plan), { entry: CLI_ENTRY, bundled: false, mode: 'real' });
  assert.deepEqual(plan.fallback, { stale: STALE, entry: CLI_ENTRY, kind: 'external' });
  assert.deepEqual(plan.persist, { entry: CLI_ENTRY, demo: false });
  assert.equal(logs.length, 1);
  assert.ok(logs[0].includes(STALE), `日志应点名失效的入口:${logs[0]}`);
  assert.ok(logs[0].includes(CLI_ENTRY), `日志应点名改用后的入口:${logs[0]}`);
});

test('保存的入口不存在 + 外部未命中 + 内置就绪 → 退到内置 runtime,mode=real', () => {
  const { plan } = run({ savedEntry: STALE });
  assert.deepEqual(core(plan), { entry: BUNDLED, bundled: true, mode: 'real' });
  assert.deepEqual(plan.fallback, { stale: STALE, entry: BUNDLED, kind: 'bundled' });
  assert.deepEqual(plan.persist, { entry: BUNDLED, demo: false });
});

test('保存的入口不存在 + 外部与内置都没有 → 清掉失效项(下次启动走正常发现,不反复猜)', () => {
  const { plan, logs } = run({ savedEntry: STALE, bundled: missing('runtime.cjs') });
  assert.deepEqual(core(plan), { entry: '', bundled: false, mode: 'fake' });
  assert.deepEqual(plan.fallback, { stale: STALE, entry: '', kind: 'none' });
  assert.deepEqual(plan.persist, { entry: '', demo: false });
  assert.equal(logs.length, 1);
});

test('改道后按修正配置再启动:等同"保存的入口仍存在",不再报改道、不再写盘、不再探测', () => {
  const first = run({ savedEntry: STALE, detectExternal: () => CLI_ENTRY });
  const second = run({ savedEntry: first.plan.persist.entry, detectExternal: () => { throw new Error('不应再探测'); } });
  assert.equal(second.plan.mode, 'real');
  assert.equal(second.plan.entry, CLI_ENTRY);
  assert.equal(second.plan.fallback, null);
  assert.equal(second.plan.persist, null);
});

test('显式演示优先于失效改道:demo / HMH_DESKTOP_FAKE 仍进 fake,且不动配置', () => {
  const { plan, logs } = run({ forceFake: true, savedEntry: STALE, detectExternal: () => CLI_ENTRY });
  assert.equal(plan.mode, 'fake');
  assert.equal(plan.fallback, null);
  assert.equal(plan.persist, null);
  assert.equal(logs.length, 0);
});

test('失效入口被丢弃后,内置开关仍然生效(顺序不变:内置开关 > 外部发现 > 内置兜底)', () => {
  const { plan } = run({ savedEntry: STALE, forceBundled: true, detectExternal: () => CLI_ENTRY });
  assert.deepEqual(core(plan), { entry: BUNDLED, bundled: true, mode: 'real' });
});

test('dev:失效后同样先看相邻源码仓', () => {
  mkdirSync(dirname(ADJACENT), { recursive: true });
  writeFileSync(ADJACENT, '');
  const { plan } = run({ savedEntry: STALE, packaged: false, detectExternal: () => CLI_ENTRY });
  assert.deepEqual(core(plan), { entry: ADJACENT, bundled: false, mode: 'real' });
  assert.deepEqual(plan.persist, { entry: ADJACENT, demo: false });
});

/* ---------- 3. 界面可见说明(改道不能悄悄发生;文案走 i18n 字典,不硬编码) ---------- */
const STALE_PATH = 'C:\\Users\\u\\npm\\node_modules\\@hmharness\\cli\\node_modules\\@hmharness\\web\\dist\\desktop-host.js';
const NEW_PATH = 'C:\\Users\\u\\npm\\node_modules\\@hmharness\\web\\dist\\desktop-host.js';
const LOCALES = ['zh', 'en'];
const KIND_TEXT = { external: 'switchedExternal', bundled: 'switchedBundled', none: 'switchedNone' };

test('i18n:入口失效改道的说明文案 zh / en 都有,且两种语言各写各的', () => {
  for (const loc of LOCALES) {
    const S = stringsFor(loc).runtimeFallback;
    for (const k of [...Object.values(KIND_TEXT), 'settingsAction']) {
      assert.equal(typeof S?.[k], 'string', `i18n ${loc}.runtimeFallback.${k} 缺失`);
      assert.notEqual(S[k], '', `i18n ${loc}.runtimeFallback.${k} 为空`);
    }
    for (const k of ['settingsNote', 'settingsNoteNone']) assert.equal(typeof S?.[k], 'function', `i18n ${loc}.runtimeFallback.${k} 缺失`);
  }
  for (const k of Object.values(KIND_TEXT)) {
    assert.notEqual(stringsFor('zh').runtimeFallback[k], stringsFor('en').runtimeFallback[k], `${k} 中英是同一份文案`);
  }
});

test('Toast 文案按改道结果取:外部 / 内置 / 无可用运行时;是短句,不夹带完整路径', async () => {
  const { runtimeFallbackToast } = await import('../../apps/desktop/renderer/src/runtime-fallback.ts');
  for (const loc of LOCALES) {
    const S = stringsFor(loc).runtimeFallback;
    for (const [kind, k] of Object.entries(KIND_TEXT)) {
      const text = runtimeFallbackToast(stringsFor(loc), { stale: STALE_PATH, entry: kind === 'none' ? '' : NEW_PATH, kind });
      assert.equal(text, S[k], `${loc} / ${kind} 取错文案`);
      assert.ok(!text.includes('C:\\'), `${loc} / ${kind} 的 Toast 不该带完整路径:${text}`);
    }
  }
});

test('设置「内核」里的说明点名失效的入口(用户能看出是哪一条被换掉)', async () => {
  const { runtimeFallbackDetail } = await import('../../apps/desktop/renderer/src/runtime-fallback.ts');
  for (const loc of LOCALES) {
    const S = stringsFor(loc).runtimeFallback;
    assert.equal(runtimeFallbackDetail(stringsFor(loc), { stale: STALE_PATH, entry: NEW_PATH, kind: 'bundled' }), S.settingsNote(STALE_PATH));
    assert.equal(runtimeFallbackDetail(stringsFor(loc), { stale: STALE_PATH, entry: '', kind: 'none' }), S.settingsNoteNone(STALE_PATH));
    for (const kind of ['external', 'none']) {
      assert.ok(runtimeFallbackDetail(stringsFor(loc), { stale: STALE_PATH, entry: NEW_PATH, kind }).includes(STALE_PATH), `${loc} / ${kind} 的说明没点名失效入口`);
    }
  }
});
