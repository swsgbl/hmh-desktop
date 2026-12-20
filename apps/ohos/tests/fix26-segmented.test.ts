// FIX-26: 分段按钮组对齐 Windows .seg(app.css L96-100 / ui.css L98-104 / panels.css L90)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const themeSrc = readFileSync(join(here, '../entry/src/main/ets/theme/Theme.ets'), 'utf8');
const src = readFileSync(join(here, '../entry/src/main/ets/pages/SettingsPage.ets'), 'utf8');

/** Theme.ets 依赖 ArkTS AppStorage, 不能直接 import; 解析源码文本(同 theme-dark.test.ts) */
function themeVal(name: string): string {
  const classDef = new RegExp('^  ' + name + ": string = '(#[0-9a-fA-F]{6,8})'", 'm').exec(themeSrc);
  const darkAsg = new RegExp("v\\." + name + " = '(#[0-9a-fA-F]{6,8})'").exec(themeSrc);
  assert.ok(classDef, 'ThemeVals.' + name + ' default (light) missing');
  assert.ok(darkAsg, 'darkVals v.' + name + ' missing');
  return classDef[1] + '|' + darkAsg[1];
}

test('FIX-26 segmentOn token: light #ffffff / dark #636368 (tokens.css --hmh-segment-on L80/L195)', () => {
  assert.equal(themeVal('segmentOn'), '#ffffff|#636368');
});

test('FIX-26 segmented(): no layoutWeight / width 100% -> hugs content (Windows .seg inline-flex, no width)', () => {
  const start = src.indexOf('  segmented(o: SegOpts) {');
  assert.ok(start > 0, 'segmented builder present');
  const end = src.indexOf(".id('pr-group-'", start);
  const body = src.slice(start, end);
  assert.ok(!/layoutWeight\(/.test(body), 'segments must not layoutWeight(1)');
  assert.ok(!/\.width\('100%'\)/.test(body), 'track must not be width 100%');
  assert.ok(/\.padding\(\{ left: 10, right: 10 \}\)/.test(body), 'button padding 0 10 (app.css L97)');
  assert.ok(/\.borderRadius\(Metrics\.radiusMd\)/.test(body), 'track radius 8 = --hmh-radius-8');
  assert.ok(/\.borderRadius\(Metrics\.radiusSm\)/.test(body), 'button radius 6 = --hmh-radius-6');
  assert.ok(/Th\.c\.segmentOn/.test(body), 'thumb uses --hmh-segment-on');
  assert.ok(/\.fontColor\(this\.tc\(Th\.c\.label\)\)/.test(body), 'unselected also label color (app.css L97)');
  assert.ok(/\.lineHeight\(Metrics\.calloutLH\)/.test(body), 'callout 12/15 line-height');
});

test('FIX-26 call sites: 4 segmented groups, none wrapped in width 62% column (right-aligned by label layoutWeight(1))', () => {
  const calls = src.match(/this\.segmented\(\{/g) || [];
  assert.equal(calls.length, 4, 'language / enterBehavior / theme / approvalMode');
  assert.ok(!/\.width\('62%'\)/.test(src), 'no 62% wrapper remains');
  for (const k of ['set.lang', 'set.enterBehavior', 'set.theme', 'set.approvalMode']) {
    assert.ok(src.includes("key: '" + k + "'"), 'group ' + k + ' present');
  }
});
