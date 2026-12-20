/**
 * UI 无障碍合同测试(静态)—— 验收缺口:图标按钮 accessible name / reduce-motion /
 * focus-visible / 颜色外状态编码,四类断言防回归。
 *
 * 边界(如实声明):本文件是**静态合同测试**(扫 TSX/CSS 源码),不做运行时 DOM 断言;
 * 动态键盘全流程与 axe 自动扫描属后续轮(uiverify 覆盖键盘流,axe 待引入)。
 * 扫描对象:apps/desktop/renderer/src 下全部 .tsx(递归:组件已拆到 components/ 与 ui/)
 * + app.css(Windows renderer 主界面)。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const rendererDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'desktop', 'renderer', 'src');
const css = readFileSync(join(rendererDir, 'app.css'), 'utf8');

/** 递归收集 renderer/src 下全部 .tsx(键 = 相对路径,如 components/Sidebar.tsx)。 */
function collectTsx(dir) {
  const out = {};
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) Object.assign(out, collectTsx(full));
    else if (name.endsWith('.tsx')) out[relative(rendererDir, full).split('\\').join('/')] = readFileSync(full, 'utf8');
  }
  return out;
}
const tsx = collectTsx(rendererDir);
const allTsx = Object.values(tsx).join('\n');

/* ---------- 工具:提取 <button>...</button> 元素串(代码库中按钮不嵌套) ---------- */
function extractButtons(source) {
  const out = [];
  const re = /<button\b[\s\S]*?<\/button>/g;
  let m;
  while ((m = re.exec(source)) !== null) out.push(m[0]);
  return out;
}
/** 剥离全部 JSX 标签后的可见内容(保留 {} 表达式痕迹:动态文字也算有字) */
function visibleText(element) {
  return element
    .replace(/=>/g, '==') // 箭头函数防截断
    .replace(/^<button\b[^>]*>/, '')
    .replace(/<\/button>$/, '')
    .replace(/<[^>]*>/g, '')
    .trim();
}
function hasAccessibleName(openingTag) {
  return /\baria-label(?:ledby)?\s*=/.test(openingTag);
}

/* ---------- 1. icon-only 按钮必有 aria-label / aria-labelledby ---------- */
test('a11y 合同:icon-only 按钮必有 accessible name(aria-label/labelledby)', () => {
  const offenders = [];
  let scanned = 0;
  for (const [file, src] of Object.entries(tsx)) {
    for (const btn of extractButtons(src)) {
      scanned += 1;
      const safe = btn.replace(/=>/g, '==');
      const open = safe.match(/^<button\b[^>]*>/)?.[0] ?? '';
      if (hasAccessibleName(open)) continue;
      const text = visibleText(btn);
      // 残留非空白文字或 {表达式}(动态文字)→ 非 icon-only,放行
      if (text !== '') continue;
      offenders.push(`${file}: <button …>${btn.slice(0, 90).replace(/\s+/g, ' ')}…(无 aria-label 且无可见文字)`);
    }
  }
  // 选择器失效保护:拆分组件后按钮分布在 App / components / ui 三处,任何一处扫不到都说明扫描面退化
  assert.ok(scanned >= 60, `按钮扫描面退化:只扫到 ${scanned} 个 <button>(选择器或目录结构变了?需同步测试)`);
  for (const f of ['App.tsx', 'components/Toolbar.tsx', 'components/Sidebar.tsx', 'ui/Menu.tsx']) {
    assert.ok(tsx[f] !== undefined, `未扫描到 ${f}(递归扫描失效?)`);
  }
  assert.deepStrictEqual(offenders, [], `icon-only 按钮缺 accessible name:\n${offenders.join('\n')}`);
});

/* ---------- 2. prefers-reduced-motion 存在且真正关断动画 ---------- */
test('a11y 合同:prefers-reduced-motion 全局关断 + 停 pulse/blink(防回归)', () => {
  const m = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/);
  assert.ok(m, 'app.css 缺 @media (prefers-reduced-motion: reduce) 块');
  const block = css.slice(m.index);
  assert.match(block, /animation-duration:\s*0\.01ms\s*!important/, 'reduce-motion 未把动画时长压到 ~0(全局)');
  assert.match(block, /transition-duration:\s*0\.01ms\s*!important/, 'reduce-motion 未把过渡时长压到 ~0(全局)');
  assert.match(block, /\.session-running-dot[\s\S]{0,120}animation:\s*none\s*!important/, 'reduce-motion 未停 .session-running-dot pulse');
  assert.match(block, /\.cursor[\s\S]{0,160}animation:\s*none\s*!important/, 'reduce-motion 未停 .cursor 闪烁');
});

/* ---------- 2b. 等待占位的圆点呼吸(WFB1)同样可关:系统设置与应用内开关两条规则都要有 ---------- */
test('a11y 合同:等待圆点的呼吸动画在减弱动效时静止(prefers-reduced-motion 与应用内开关)', () => {
  const panels = readFileSync(join(rendererDir, 'panels.css'), 'utf8');
  assert.match(css, /\.wait-dots[\s\S]{0,80}animation:\s*none\s*!important/, 'reduce-motion 未停 .wait-dots 呼吸');
  assert.match(panels, /data-reduce-motion='true'\] \.wait-dots \{\s*animation:\s*none\s*!important/, '应用内「减弱动效」未停 .wait-dots 呼吸');
});

/* ---------- 2c. 思考块折叠行(WFB1):可访问名 = 行内标题(思考中… / 思考了 N 秒),不被固定 aria-label 盖掉 ---------- */
test('a11y 合同:思考块的折叠行以行内标题作可访问名(读屏听得出在思考还是想完);逐行变化的预览对读屏隐藏', () => {
  const src = tsx['components/stream/ThinkingBlock.tsx'];
  assert.ok(src !== undefined, '未扫描到 components/stream/ThinkingBlock.tsx(递归扫描失效?)');
  const summary = src.match(/<summary\b[^>]*>/)?.[0] ?? '';
  assert.match(summary, /think-row/, '思考块的 <summary> 找不到(结构变了?需同步测试)');
  assert.doesNotMatch(summary, /\baria-label(?:ledby)?\s*=/, '折叠行不该用固定 aria-label 盖掉标题');
  assert.match(src, /className="think-title">\{title\}<\/span>/, '折叠行里没有标题文字');
  assert.match(src, /className="think-preview" aria-hidden="true"/, '思考预览应对读屏隐藏');
});

/* ---------- 3. :focus-visible 样式存在(键盘可见性,防回归) ---------- */
test('a11y 合同:键盘 focus-visible 焦点环存在(2px 实线 + 偏移)', () => {
  assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*2px\s+solid/, 'app.css 缺全局 :focus-visible outline 规则');
});

/* ---------- 4. 状态不靠颜色单独编码 ---------- */
test('a11y 合同:diff 状态 = 字母 + aria-label(读屏)+ Tooltip + 可见文字标签(颜色外双通道)', () => {
  // W2 起原生 title= 提示全部换成自绘 Tooltip(ui/Tooltip.tsx)。新合同:每处 .diff-state(字母位)
  //   ① 带 aria-label —— 读屏文本(原生 title 没了,可访问说明不能跟着没了);
  //   ② 被 <Tip label=…> 包住 —— 可视悬停提示(取代 title 的那一半);
  //   ③ 同一行渲染 .diff-state-label 可见文字标签。
  const uses = allTsx.match(/className=\{`diff-state [^`]*`\}/g) ?? [];
  assert.ok(uses.length >= 1, '未找到 diff-state 用法(选择器失效?需同步测试)');
  const wrapped = allTsx.match(/<Tip label=\{[\s\S]*?\}>\s*<span\b[^>]*className=\{`diff-state [^`]*`\}[^>]*>/g) ?? [];
  assert.strictEqual(wrapped.length, uses.length, `有 ${uses.length - wrapped.length} 处 .diff-state 未被 <Tip> 包住(悬停提示缺失)`);
  const noLabel = wrapped.filter((s) => !/\baria-label\s*=/.test(s));
  assert.deepStrictEqual(noLabel, [], `diff-state 缺 aria-label(读屏说明):\n${noLabel.join('\n')}`);
  assert.match(allTsx, /diff-state-label/, 'diff 行未渲染 diff-state-label 文字标签');
  // 状态文字标签存在且双语字典齐全(i18n zh/en 同形)
  for (const key of ['diffStateAdd', 'diffStateMod', 'diffStateDel']) {
    const i18n = readFileSync(join(rendererDir, 'i18n.ts'), 'utf8');
    const zh = new RegExp(`${key}:\\s*'[^']+'`).test(i18n);
    assert.ok(zh, `i18n.ts 缺 ${key}(zh)`);
    const enCount = (i18n.match(new RegExp(`${key}:\\s*'[^']+'`, 'g')) ?? []).length;
    assert.ok(enCount >= 2, `i18n.ts 的 ${key} 未在 zh/en 双语同时出现(现 ${enCount} 处)`);
  }
});

test('a11y 合同:status-chip 状态 = dot(装饰) + 文字,非仅颜色', () => {
  // 工具栏运行状态胶囊(<span>)在 components/Toolbar.tsx,错误卡(<div>)在 components/ChatStream.tsx:扫全部 tsx
  const chipRe = /<(?:span|div)[^>]*className=\{?['"`]status-chip/g;
  const chips = allTsx.match(chipRe) ?? [];
  assert.strictEqual(chips.length, 2, `status-chip 用法应为 2 处(运行胶囊 + 错误卡;现 ${chips.length};选择器失效或新增用法则需同步测试)`);
  // status-chip 元素体内必须有 {…}(状态文字渲染);逐个抓完整元素串验证(闭合标签与开标签同类)
  const full = allTsx.match(/<(span|div)[^>]*status-chip[^>]*>[\s\S]{0,200}?<\/\1>/g) ?? [];
  assert.strictEqual(full.length, chips.length, `未抓全 status-chip 完整元素串(${full.length}/${chips.length};选择器失效?需同步测试)`);
  const noText = full.filter((s) => !visibleText(s) && !/\{/.test(s.replace(/^<(span|div)[^>]*>/, '').replace(/<\/(span|div)>$/, '')));
  assert.deepStrictEqual(noText, [], `status-chip 仅剩颜色 dot、无文字:\n${noText.join('\n')}`);
});

/* ---------- 5. 蓝本 §10 反模式(源码级):应用内不出现原生 <select> / title= 提示 ---------- */
/** 去掉块注释与整行注释(JSDoc / //)后再扫,免得注释里的 "<select>" 误报。 */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
}
test('a11y 合同:应用内无原生 <select>、无 title= 原生提示(蓝本 §5.6 / §10)', () => {
  // <select 后必须紧跟空白或 >(JSX 用法)
  const selects = Object.entries(tsx).filter(([, src]) => /<select[\s>]/.test(stripComments(src))).map(([f]) => f);
  assert.deepStrictEqual(selects, [], `原生 <select> 回潮:${selects.join(', ')}(一律用 ui/Menu.tsx 的 PopupButton)`);
  // JSX 属性 title= / title: "…"(不含 SVG 子元素 <title>、aria-label 之类)
  const titled = [];
  for (const [file, src] of Object.entries(tsx)) {
    const lines = stripComments(src).split('\n').filter((l) => /\stitle=\{?["'`]/.test(l) || /^\s*title:\s*["'`]/.test(l));
    for (const l of lines) titled.push(`${file}: ${l.trim().slice(0, 90)}`);
  }
  assert.deepStrictEqual(titled, [], `原生 title= 提示回潮:\n${titled.join('\n')}(一律用 ui/Tooltip.tsx 的 <Tip>)`);
});
