// LOC-F3c(对照表 B11):模型菜单每一项右侧的密钥状态,在真实源码上验 —— toolbar-biz-ets.ts 是 model/ToolbarBiz.ets 的原样拷贝
// (只改 import 路径),不是以前那种手写孪生(tests/toolbar-biz.test.ts 里那一份与产品没有绑定,产品改了它照绿)。
// 2026-12-10 看图查出:菜单条目一直取 /api/state 的 providers(内核只在这份里给 name / model / purposes),密钥状态只在
// providersDetail 里 → 每一项都是「· no key」。Windows App.tsx L480 providers = r.providersDetail,Toolbar.tsx L140 逐项 meta。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelMenuSource, providerMeta, providerHasKey } from './toolbar-biz-ets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

/* ---------- 绑定 ---------- */

test('绑定:tests/toolbar-biz-ets.ts 是 model/ToolbarBiz.ets 的原样拷贝(只改 import 路径)', () => {
  const src = lf(join(etsDir, 'model', 'ToolbarBiz.ets'));
  const copy = lf(join(here, 'toolbar-biz-ets.ts'));
  assert.equal(copy, src.split("from './I18n'").join("from './i18n-dict.ts'"));
});

/* ---------- 数据源(Windows App.tsx L480) ---------- */

test('modelMenuSource:带密钥状态的明细优先;没有明细才退回 providers;两份都没有 = 空', () => {
  const detail = [{ name: 'a', model: 'm', hasKey: true }];
  const plain = [{ name: 'a', model: 'm' }];
  assert.equal(modelMenuSource(plain, detail), detail, '有明细就用明细');
  assert.equal(modelMenuSource(plain, undefined), plain, '没有明细退回 providers');
  assert.equal(modelMenuSource(undefined, detail), detail);
  assert.deepStrictEqual(modelMenuSource(undefined, undefined), []);
  assert.deepStrictEqual(modelMenuSource(plain, []), [], '明细是空表就按空表(Windows 对空表也是空菜单), 不拿另一份凑数');
});

test('B11 菜单 meta:有密钥的只写 provider 名,没有的追加「· no key」(Windows Toolbar.tsx L140 原文)', () => {
  const rows = modelMenuSource(
    [{ name: 'agnes', model: 'glm' }],
    [{ name: 'agnes', model: 'glm', hasKey: true, keyTail: 'abcd' }, { name: 'vm-nokey', model: 'vm', hasKey: false }],
  );
  const metas: string[] = [];
  for (const r of rows) {
    const p = r as Record<string, Object>;
    metas.push(providerMeta(String(p['name']), providerHasKey(p)));
  }
  assert.deepStrictEqual(metas, ['agnes', 'vm-nokey · no key']);
  assert.equal(providerMeta('x', true), 'x');
  assert.equal(providerMeta('x', false), 'x · no key');
  assert.equal(providerHasKey({ hasKey: true }), true);
  assert.equal(providerHasKey({ hasKey: false, apiKey: 'not-a-key' }), false, 'hasKey 显式为假时不看别的字段');
  assert.equal(providerHasKey({}), false);
});

/* ---------- 接线(读源码逐处核对) ---------- */

test('接线:pages/Index.ets 的模型菜单条目走 modelMenuSource(providers, providersDetail), 不再直接取 providers', () => {
  const idx = lf(join(etsDir, 'pages', 'Index.ets'));
  assert.ok(idx.includes('import { providerMeta, providerHasKey, modelMenuSource, '), '引入了 modelMenuSource');
  assert.ok(idx.includes('const arr = st !== null ? modelMenuSource(st.providers, st.providersDetail) : []'), '菜单数据源走 modelMenuSource');
  assert.ok(!idx.includes('st !== null && st.providers !== undefined ? st.providers : []'), '旧写法(只取 providers)不在了');
  assert.ok(idx.includes('m.meta = providerMeta(name, providerHasKey(p))'), 'meta 仍按 hasKey 拼(Windows L140)');
});

test('接线:guardState 把内核的 providersDetail(带 hasKey / keyTail)留在状态里供菜单用', () => {
  const guards = lf(join(etsDir, 'model', 'Guards.ets'));
  assert.ok(guards.includes("const rawPvd: Object | undefined = o['providersDetail']"), '读 providersDetail');
  assert.ok(guards.includes("row['hasKey'] = asBool(r['hasKey'], false)"), '保留 hasKey');
  assert.ok(guards.includes('providersDetail: pvd,'), '放进受控状态');
  const types = lf(join(etsDir, 'model', 'Types.ets'));
  assert.ok(types.includes('providersDetail?: object[]'), '类型里有这一项');
});
