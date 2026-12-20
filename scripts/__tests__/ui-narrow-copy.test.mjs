/**
 * NARROW4:两处随窄窗布局变化的可访问名字与文案(蓝本 §5.8 ⋯ 钮、§5.11 空状态)。
 *   - ⋯ 钮:更新胶囊并进 ⋯ 菜单时可访问名字带上「有更新」;没并进去时是原来的;提示条文字不变;检查器钮并进去不改名字。
 *   - 没有会话时的副标题:窗口宽 ≤ 820(侧栏已收成抽屉)用不依赖方向的说法;> 820 原文一字不变。
 * 纯函数 + 静态渲染(react-dom/server,不起 Electron)。规则的出处:renderer/src/narrow-copy.ts、i18n.ts、components/ChatStream.tsx。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { moreButtonName, emptyBodyNoSession } from '../../apps/desktop/renderer/src/narrow-copy.ts';
import { ChatStream } from '../../apps/desktop/renderer/src/components/ChatStream.tsx';
import { ToastHost } from '../../apps/desktop/renderer/src/ui/Toast.tsx';
import { stringsFor } from '../../apps/desktop/renderer/src/i18n.ts';

const zh = stringsFor('zh');
const en = stringsFor('en');
const emptyText = (L, sidebarIsDrawer) => {
  const html = renderToStaticMarkup(h(ToastHost, null, h(ChatStream, { L, items: [], streaming: '', wait: null, queuedId: null, activeSession: '', approvalBusy: false, approve: () => {}, onNewSession: () => {}, sidebarIsDrawer })));
  const m = html.match(/<p class="stream-empty-text">(.*?)<\/p>/);
  assert.ok(m, 'empty state subtitle rendered');
  return m[1];
};

/* ---------- ⋯ 钮的可访问名字 ---------- */

test('⋯ 钮:更新并进 ⋯ 菜单 → 中文名「更多(有更新)」', () => {
  assert.equal(moreButtonName(zh.toolbar, true), '更多(有更新)');
});

test('⋯ 钮:更新没并进去(含检查器钮并进去的情况)→ 中文名还是「更多」', () => {
  assert.equal(moreButtonName(zh.toolbar, false), '更多');
});

test('⋯ 钮:更新并进 ⋯ 菜单 → 英文名 More (update available)', () => {
  assert.equal(moreButtonName(en.toolbar, true), 'More (update available)');
});

test('⋯ 钮:更新没并进去 → 英文名还是 More', () => {
  assert.equal(moreButtonName(en.toolbar, false), 'More');
});

test('⋯ 钮:提示条文字不变(中 / 英)', () => {
  assert.equal(zh.toolbar.moreTitle, '更多(新建会话、设置、语言、更新…)');
  assert.equal(en.toolbar.moreTitle, 'More (new session, settings, language, updates…)');
});

test('⋯ 钮:原来的名字没改(中 / 英)', () => {
  assert.equal(zh.toolbar.moreAria, '更多');
  assert.equal(en.toolbar.moreAria, 'More');
});

/* ---------- 空状态副标题 ---------- */

test('副标题:窄窗(≤ 820,侧栏是抽屉)→ 中文「新建一个会话,或打开会话列表」', () => {
  assert.equal(emptyBodyNoSession(zh.stream, true), '新建一个会话,或打开会话列表');
});

test('副标题:宽窗(> 820)→ 中文原文一字不变', () => {
  assert.equal(emptyBodyNoSession(zh.stream, false), '新建一个会话,或从左侧选择');
});

test('副标题:窄窗 → 英文 Start a new session, or open the session list', () => {
  assert.equal(emptyBodyNoSession(en.stream, true), 'Start a new session, or open the session list');
});

test('副标题:宽窗 → 英文原文一字不变', () => {
  assert.equal(emptyBodyNoSession(en.stream, false), 'Create a session, or pick one from the left');
});

test('副标题:两条新文案里不再有方向词(左 / left)', () => {
  assert.ok(!/左|右|left|right/i.test(zh.stream.emptyBodyNoSessionNarrow));
  assert.ok(!/left|right/i.test(en.stream.emptyBodyNoSessionNarrow));
});

test('会话流渲染:侧栏是抽屉时上屏的是窄窗那句(中)', () => {
  assert.equal(emptyText(zh, true), '新建一个会话,或打开会话列表');
});

test('会话流渲染:侧栏是抽屉时上屏的是窄窗那句(英)', () => {
  assert.equal(emptyText(en, true), 'Start a new session, or open the session list');
});

test('会话流渲染:没传这个标记时上屏的是原文(中 / 英)', () => {
  assert.equal(emptyText(zh, undefined), '新建一个会话,或从左侧选择');
  assert.equal(emptyText(en, undefined), 'Create a session, or pick one from the left');
});

test('会话流渲染:侧栏是一列时上屏的是原文(中 / 英)', () => {
  assert.equal(emptyText(zh, false), '新建一个会话,或从左侧选择');
  assert.equal(emptyText(en, false), 'Create a session, or pick one from the left');
});

test('会话流渲染:有会话时的副标题不受这个标记影响(中 / 英)', () => {
  const withSession = (L, sidebarIsDrawer) => {
    const html = renderToStaticMarkup(h(ToastHost, null, h(ChatStream, { L, items: [], streaming: '', wait: null, queuedId: null, activeSession: 's-1', approvalBusy: false, approve: () => {}, onNewSession: () => {}, sidebarIsDrawer })));
    return html.match(/<p class="stream-empty-text">(.*?)<\/p>/)?.[1];
  };
  assert.equal(withSession(zh, true), zh.stream.emptyBodyWithSession);
  assert.equal(withSession(en, true), en.stream.emptyBodyWithSession);
});
