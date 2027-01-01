// 重连事件流时接着当前会话(2027-01-01 真机发现): 设置 → 重新配置(安装向导) → 开始使用 之后, 主区变成空会话「描述你的目标」, 侧栏却还高亮着
//   原来的会话。根因: 向导两处与设置页 reconnectNow 都写死 startSse('') —— 空流换掉了当前会话的流。Windows 的向导 / 内核设置保存后
//   都不动当前会话。修法: AppStore.resumeActive() —— 有活动会话就用它的 id 重开(回放历史), 没有就开空流。Index.ets 等是 struct,
//   宿主机跑不了; 这里读源码断言, 并把 resumeActive 取出来转译后在假对象上真跑(做法同 tests/locf3q-settings-width.test.ts)。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const store = lf(join(etsDir, 'model', 'AppStore.ets'));
const wiz = lf(join(etsDir, 'pages', 'Wizard.ets'));
const page = lf(join(etsDir, 'pages', 'SettingsPage.ets'));
const boot = lf(join(etsDir, 'model', 'Bootstrap.ets'));
const count = (s: string, needle: string): number => s.split(needle).length - 1;

test('重连事件流的入口接着当前会话: resumeActive()', () => {
  const head = '\n  resumeActive(): void {';
  const at = store.indexOf(head);
  assert.ok(at >= 0, 'AppStore 缺 resumeActive');
  let depth = 0;
  let end = -1;
  for (let i = store.indexOf('{', at); i < store.length; i++) {
    if (store[i] === '{') depth++;
    else if (store[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  assert.ok(end > at, 'resumeActive 没有配平');
  const js = ts.transpileModule(`class T {\n${store.slice(at + 1, end)}\n}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const fakeStorage: Record<string, string | undefined> = {};
  const AppStorage = { get: (k: string): string | undefined => fakeStorage[k] };
  type Host = { calls: string[]; startSse: (id: string) => void; resumeActive: () => void };
  const T = new Function('AppStorage', `${js}\nreturn T;`)(AppStorage) as new () => Host;
  const self = new T();
  self.calls = [];
  self.startSse = (id: string): void => { self.calls.push(id); };
  fakeStorage['activeSessionId'] = 'sess-7';
  self.resumeActive();
  fakeStorage['activeSessionId'] = '';
  self.resumeActive();
  delete fakeStorage['activeSessionId'];
  self.resumeActive();
  assert.deepEqual(self.calls, ['sess-7', '', ''], '有活动会话 → 用它的 id;没有 / 没建键 → 空流');
});

test('向导与设置页的重连都不再写死空流; 启动引导照旧', () => {
  assert.equal(count(wiz, "this.store.startSse('')"), 0, '向导里不再有空流重连');
  assert.equal(count(wiz, 'this.store.resumeActive()'), 2, '向导两处(采用本机内核 / 保存远程地址)');
  assert.equal(count(page, 'this.store.resumeActive()'), 1, '设置页 reconnectNow');
  assert.ok(page.includes("this.store.api().getJson<Object>('/api/state').then((_st: Object) => {\n      this.store.resumeActive()\n"), 'reconnectNow 连上后接着当前会话');
  assert.ok(boot.includes("store.startSse('')"), '启动引导仍直接开空流(那时没有活动会话)');
});
