/**
 * parity-map.mjs — 把一份 `hdc shell uitest dumpLayout` 的 JSON 映射成双端结构对照表文档
 * (docs/prompts/parity-matrix-v7.md §3;与 Windows apps/desktop/electron/main/parity-schema.ts 同 schema)。
 *
 * 纯函数、零依赖。用法(import): parityMap(dumpJson, { theme: 'light'|'dark', locale?: 'zh'|'en' })
 *
 * 取值规则(与 parity-schema.ts 头注释同义;本机 KaihongOS 6.1.1.17 uitest dump 实测,见 RESUME O3-13 断点 C):
 * - dump 节点 = { attributes:{ type,id,text,hint,bounds:"[x1,y1][x2,y2]",clickable,visible,enabled,… }, children:[…] };
 *   `hint` 只承载 TextInput/TextArea 的占位文字;**accessibilityText 不在 dump 里**(hint/description 对带 a11y 的 Row 全空),
 *   所以图标按钮的名字走 ID_NAMES 表(组件 id → 名字,文案与 Windows aria-label / placeholder 同源)。
 * - 区域根 = id 以 `p-` 开头的节点(JSON 区域 id 不带前缀)。只输出 PARITY_REGION_IDS 里的区域;`p-inspector` 是容器
 *   (页签条 + 当前页签各成区域),不单独输出。区域不在屏幕上(不在 dump 里)就不输出。
 * - viewport = `p-root` 的尺寸;所有 bounds 减 `p-root` 左上角,取整,格式 [x, y, w, h]。
 * - role / name:Button → button;可点且带名字(自身文字 / 后代文字 / ID_NAMES)的 Image / Shape / Path / Circle / Row / Column → button;
 *   `tip-host`(host 连接指示点)→ img;**可点且带自身文字的 Text → button(FIX-22:Windows 里带文字的 <button>/<span onClick> 都是 button;
 *   深开鸿 CopyValue「当前会话」/ 代码块拷贝钮等是 Text+onClick,dump 里 clickable="true";但 copyable 文本 longClickable="true" 的仍是 text —— FIX-22 重拍实证)**;其余 Text → text;
 *   TextInput / TextArea → textbox(名字 = ID_NAMES 的 aria-label,退到 hint 占位,再退到 text);
 *   Toggle → switch;id 以 `tip-dock-` 开头 → tab;`menu-*` 区域里可点的容器 → menuitem(名字 = 自身与后代可见文字
 *   按顺序用空格连起来,如「新建会话 Ctrl+N」);其余带文字的节点 → text。
 * - FIX-22 显式角色 id(前缀 `pr-`,只用于导出,不改可见界面;dump 不带 a11y role,Windows 的 h1-h6 / role=group / role=option
 *   在 ArkUI 没有等价物):`pr-heading` → heading、`pr-group` → group、`pr-option` → option。名字照 nameFor(自身文字 → 后代文字 → 表)。
 * - 没文字也没名字的节点不输出(容器本身不输出);一个可点容器的名字来自后代时只输出这一条,不再输出它的后代文字;
 *   文字折叠空白;visible=false 或宽高为 0 的节点不输出。
 */
import { isMain } from './lib/is-main.mjs';

export const PARITY_ROLES = ['button', 'text', 'textbox', 'tab', 'tablist', 'menuitem', 'switch', 'heading', 'link', 'img', 'combobox', 'option', 'dialog', 'group'];
export const PARITY_REGION_IDS = [
  'toolbar', 'sidebar', 'stream', 'inspector-tabs',
  'inspector-overview', 'inspector-files', 'inspector-diff', 'inspector-evidence', 'inspector-logs', 'inspector-remote', 'inspector-repos',
  'composer',
  'menu-title', 'menu-more', 'menu-workspace', 'menu-model', 'menu-session', 'menu-composer',
  'settings-tabs', 'settings-general', 'settings-appearance', 'settings-kernel', 'settings-approval', 'settings-providers', 'settings-about',
  'palette', 'shortcuts', 'wizard', 'toast',
];
/** 浮层区域: 永远独立输出(即使嵌套在别的白名单区域内) */
export const PARITY_FLOATER_IDS = PARITY_REGION_IDS.filter((id) => id.startsWith('menu-') || id === 'palette' || id === 'shortcuts' || id === 'toast');
/** 区域根前缀 */ export const REGION_PREFIX = 'p-';
/** FIX-22 显式角色 id(只用于导出):ArkUI 没有 h1-h6 / role=group / role=option 的等价物,dump 也不带 a11y role,
 *  给节点加这些 id 让导出侧按 Windows a11y 语义定角色;不改可见界面。 */
export const PR_ROLE_IDS = { 'pr-heading': 'heading', 'pr-group': 'group', 'pr-option': 'option' };

/**
 * 组件 id → 名字(中文 / 英文)。dump 不带 accessibilityText,图标按钮 / 输入框的名字只能从这里来。
 * 文案与 Windows aria-label / placeholder 同源(G:\hmh-desktop-wtA7 apps/desktop/renderer/src/i18n.ts:
 * collapseSidebar / pickWsFirst / docMenuAria / moreAria / collapseDock / inputAria / addAria / sendAria)。
 * 动态名(tip-host 连接态、tip-model 当前模型)优先取节点自身/后代文字,表值只是兜底。
 */
export const ID_NAMES = {
  'tip-sidebar': { zh: '收起侧栏', en: 'Collapse sidebar' },
  'tip-new': { zh: '新建会话', en: 'New session' },
  'tip-ws': { zh: '选择工作区', en: 'Pick workspace' },
  'tip-doc': { zh: '会话操作', en: 'Session actions' },
  'tip-host': { zh: '已连接', en: 'Connected' },
  'tip-stop': { zh: '停止', en: 'Stop' },
  'tip-approval': { zh: '自动批准已开启 · 点击打开设置', en: 'Auto-approve is on · click to open settings' },
  'tip-model': { zh: '切换模型', en: 'Switch model' },
  'tip-inspector': { zh: '收起上下文', en: 'Collapse context' },
  'tip-settings': { zh: '设置', en: 'Settings' },
  'tip-more': { zh: '更多', en: 'More' },
  'tip-sb-filter': { zh: '按状态过滤会话', en: 'Filter sessions by status' },
  'sb-search': { zh: '搜索会话…', en: 'Search sessions…' },
  'tip-composer-add': { zh: '添加附件', en: 'Add attachment' },
  'tip-cmdk-search': { zh: '搜索命令', en: 'Search commands' },   // O3-14: Windows cmdk.searchAria(placeholder「输入命令…」只是占位)
  'tip-composer-send': { zh: '发送', en: 'Send' },
  'composer-input': { zh: '任务输入', en: 'Task input' },
  // FIX-22: 代码块右上角拷贝钮(CodeBlock.ets Row+图标, Windows markdown.tsx .code-copy aria-label = S.copyCodeAria)
  'tip-code-copy': { zh: '拷贝代码', en: 'Copy code' },
  // 检查器页签(Windows inspector-tabs aria-label = 页签名;与 I18n dock.* 同源)
  'tip-dock-0': { zh: '总览', en: 'Overview' },
  'tip-dock-1': { zh: '文件', en: 'Files' },
  'tip-dock-2': { zh: '变更', en: 'Changes' },
  'tip-dock-3': { zh: '证据', en: 'Evidence' },
  'tip-dock-4': { zh: '日志', en: 'Logs' },
  'tip-dock-5': { zh: '远程', en: 'Remote' },
  'tip-dock-6': { zh: '仓库', en: 'Repos' },
  // O3-15: 设置页 6 个图标页签(Windows SettingsPanel.tsx role=tab aria-label = 页签名;与 I18n set.tab* 同源)
  'tip-set-0': { zh: '通用', en: 'General' },
  'tip-set-1': { zh: '外观', en: 'Appearance' },
  'tip-set-2': { zh: '内核', en: 'Kernel' },
  'tip-set-3': { zh: '审批', en: 'Approval' },
  'tip-set-4': { zh: '模型服务', en: 'Providers' },
  'tip-set-5': { zh: '关于', en: 'About' },
  // FIX-32: 设置页关闭钮(Windows SettingsPanel.tsx L112 .icon-btn aria-label = S.closeAria)
  'settings-close': { zh: '关闭设置', en: 'Close settings' },
  // O3-15: 分段控件容器 pr-group-<key> → role=group,名 = 左侧行标签(Windows .seg role="group" aria-label=行标签)
  'pr-group-set.lang': { zh: '语言', en: 'Language' },
  'pr-group-set.enterBehavior': { zh: 'Enter 键行为', en: 'Enter key behavior' },
  'pr-group-set.theme': { zh: '外观', en: 'Appearance' },
  'pr-group-set.approvalMode': { zh: '审批模式', en: 'Approval mode' },
  // O3-15: 开关 pr-switch-<key> → role=switch,名 = 行标签(Windows <input type=switch aria-label=行标签>)
  'pr-switch-set.reduceMotion': { zh: '减弱动效', en: 'Reduce motion' },
  'pr-switch-set.reduceTransparency': { zh: '减少透明度', en: 'Reduce transparency' },
  // LOC-F3m: 添加模型服务(components/ProviderSetup.ets)的 4 个输入框 → textbox,名 = Windows aria-label(ProviderSetup.tsx:S.setupApiKey / setupModel / setupName / setupBaseUrl;
  //   placeholder 只是占位示例, 不是名)。模型认出来之后 pv-model 是弹出钮(可点容器 → button,名 = 它显示的模型 ID, 与 Windows .pop-up 的可见文字同源)
  'pv-key': { zh: 'API Key', en: 'API Key' },
  'pv-model': { zh: '模型', en: 'Model' },
  'pv-name': { zh: '名称', en: 'Name' },
  'pv-url': { zh: '接口地址', en: 'Server address' },
  // LOC-F3m: 服务商 chips 的容器 = Windows .setup-chips role="radiogroup" aria-labelledby=「服务商」(ProviderSetup.tsx L135);chips 本身是带文字的可点容器 → button(Windows role=radio → button)
  'pr-group-pv-chips': { zh: '服务商', en: 'Provider' },
  // O3-16: 文件页「添加工作区」输入框 → textbox, 名 = Windows addWsAria(Inspector.tsx L162 placeholder「添加工作区(绝对路径)…」只是占位, 不是名)
  'tip-ws-add': { zh: '添加工作区路径', en: 'Add workspace path' },
  // O3-15: 向导选择页单选组 pr-group-wiz.select → role=group(Windows .wizard-opts aria-label=选择运行时 = wiz.selectTitle)
  'pr-group-wiz.select': { zh: '选择运行时', en: 'Choose runtime' },
};

const CLICKABLE_TYPES = new Set(['Image', 'Shape', 'Path', 'Circle', 'Row', 'Column', 'Stack', '__Common__', 'RelativeContainer', 'Blank']);
const TEXT_TYPES = new Set(['Text', 'TextInput', 'TextArea', 'Toggle', 'Button', 'Search', 'SearchField']);

const parseBounds = (s) => {
  const m = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(String(s || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] : null;
};
const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const truthy = (v) => v === true || v === 'true';
const falsy = (v) => v === false || v === 'false';
const sizeOf = (b) => (b ? [b[2] - b[0], b[3] - b[1]] : [0, 0]);
const isShown = (a) => { const b = parseBounds(a.bounds); const [w, h] = sizeOf(b); return !falsy(a.visible) && w > 0 && h > 0; };

/** 自身可见文字:Text/TextInput/TextArea 的 text(折叠空白)。 */
const ownText = (a) => (TEXT_TYPES.has(a.type) ? collapse(a.text) : '');

/** 后代可见文字按文档顺序拼接(跳过零尺寸/不可见子树)。 */
function descendantText(node) {
  const out = [];
  (function walk(n) {
    for (const c of n.children || []) {
      const a = c.attributes || {};
      if (!isShown(a)) continue;
      const t = ownText(a);
      if (t) out.push(t);
      walk(c);
    }
  })(node);
  return collapse(out.join(' '));
}

/** 节点名字:自身文字 → 后代文字 → ID_NAMES(页签/图标按钮)。 */
function nameFor(node, locale) {
  const a = node.attributes || {};
  const own = ownText(a);
  if (own) return own;
  const id = String(a.id || '');
  if (id.startsWith('tip-dock-')) return ID_NAMES[id]?.[locale] ?? '';   // 页签:图标无文字,只查表
  const desc = descendantText(node);
  if (desc) return desc;
  return ID_NAMES[id]?.[locale] ?? '';
}

/**
 * uitest dump → 对照表文档。
 * @param {object} dump dumpLayout JSON
 * @param {{theme:'light'|'dark', locale?:'zh'|'en'}} opts
 * @returns {{platform:'ohos', theme:string, viewport:{w:number,h:number}, regions:{id:string, items:object[]}[]}}
 */
export function parityMap(dump, opts = {}) {
  const locale = opts.locale === 'en' ? 'en' : 'zh';
  const theme = opts.theme === 'dark' ? 'dark' : 'light';
  // 1. 收集所有节点 + 祖先链
  const all = [];
  (function walk(n, ancestors) {
    const id = String((n.attributes || {}).id || '');
    all.push({ n, id, regionAncestors: ancestors });
    const next = id.startsWith(REGION_PREFIX) && id !== 'p-root' ? [...ancestors, id] : ancestors;
    for (const c of n.children || []) walk(c, next);
  })(dump, []);
  const rootEntry = all.find((e) => e.id === 'p-root');
  if (!rootEntry) throw new Error('parity-map: dump has no node with id "p-root" (app not in foreground?)');
  const rb = parseBounds(rootEntry.n.attributes.bounds) || [0, 0, 0, 0];
  const ox = rb[0], oy = rb[1];
  const viewport = { w: rb[2] - rb[0], h: rb[3] - rb[1] };

  // 2. 区域根:屏幕上存在的每个 p-* 节点;嵌套在别的白名单区域里的不重复输出
  const regions = [];
  for (const re of all) {
    if (!re.id.startsWith(REGION_PREFIX) || re.id === 'p-root') continue;
    const rid = re.id.slice(REGION_PREFIX.length);
    if (!PARITY_REGION_IDS.includes(rid)) continue;
    // O3-14: 浮层区域(menu-* / palette / shortcuts / toast)是 Stack 顶层弹层, Windows 侧为 portal 独立区域;
    //   深开鸿把它们渲染在触发组件内部(如 p-menu-composer 在 p-composer 里), 嵌套时仍要独立输出, 否则被容器"吞掉"。
    if (!PARITY_FLOATER_IDS.includes(rid) && re.regionAncestors.some((p) => PARITY_REGION_IDS.includes(p.slice(REGION_PREFIX.length)))) continue;
    const items = [];
    const isMenu = rid.startsWith('menu-');
    // O3-14: 命令面板按 Windows a11y 语义定角色 —— <input role="combobox" aria-label=searchAria> / <div role="group" aria-label=组名> / <div role="option">
    const isPalette = rid === 'palette';
    const emit = (node, name, role) => {
      const b = parseBounds(node.attributes.bounds);
      const [w, h] = sizeOf(b);
      if (w <= 0 || h <= 0) return;
      items.push({ role, name: collapse(name), bounds: [b[0] - ox, b[1] - oy, w, h] });
    };
    // 3. 文档顺序遍历区域子树
    (function visit(n) {
      for (const c of n.children || []) {
        const a = c.attributes || {};
        if (!isShown(a)) continue;                                  // 不可见 / 零尺寸不输出
        if (String(a.id || '').startsWith(REGION_PREFIX)) continue;  // 嵌套区域根:由它自己的区域输出
        if (a.type === 'Button') { const nm = nameFor(c, locale); if (nm) emit(c, nm, 'button'); continue; }
        if (a.id === 'tip-host') { emit(c, nameFor(c, locale), 'img'); continue; }   // host 连接指示点 = Windows <img alt="已连接 · runtime …">
        // O3-16: 变更页状态字母 = Windows .diff-state role="img" aria-label="<标签> (<字母>)"(Inspector.tsx L218)。
        //   dump 里没有 accessibilityText, 标签从下一个兄弟 Text(状态文字)取; 字母 = 自身文字。
        if (typeof a.id === 'string' && a.id.startsWith('tip-diff-state')) {
          const next = (n.children || []).find((s) => s !== c && isShown(s.attributes || {}) && ownText(s.attributes || {}));
          const nm = `${next ? ownText(next.attributes) : ''} (${ownText(a) || 'M'})`;
          emit(c, nm, 'img'); continue;
        }
        // O3-14: 命令面板组标题 = Windows role="group" 容器 + 其内可见文字 text 两个节点; 深开鸿单个 Text 两个都导出
        if (a.id === 'cmdk-group') { const t = ownText(a) || descendantText(c); if (t) { emit(c, t, 'group'); emit(c, t, 'text'); } continue; }
        if (typeof a.id === 'string' && PR_ROLE_IDS[a.id]) { const nm = nameFor(c, locale); if (nm) emit(c, nm, PR_ROLE_IDS[a.id]); continue; }   // FIX-22: 显式角色 id
        if (typeof a.id === 'string' && a.id.startsWith('tip-dock-')) { emit(c, nameFor(c, locale), 'tab'); continue; }
        // O3-15: 设置页图标页签 tip-set-N → tab(与 tip-dock- 同规则)
        if (typeof a.id === 'string' && a.id.startsWith('tip-set-')) { emit(c, nameFor(c, locale), 'tab'); continue; }
        // O3-15: 分段控件容器 pr-group-<key> → group(选项在子树里, 输出容器后继续下钻); 开关 pr-switch-<key> → switch(叶子)。
        //   名只查表: 自身/后代文字是选项文字, 不是行标签(Windows role=group / input[type=switch] 的 aria-label = 行标签)
        if (typeof a.id === 'string' && a.id.startsWith('pr-group-')) {
          const nm = ID_NAMES[a.id]?.[locale] ?? '';
          if (nm) emit(c, nm, 'group');
          visit(c); continue;
        }
        if (typeof a.id === 'string' && a.id.startsWith('pr-switch-')) {
          const nm = ID_NAMES[a.id]?.[locale] ?? '';
          if (nm) emit(c, nm, 'switch');
          continue;
        }
        if (truthy(a.clickable) && CLICKABLE_TYPES.has(a.type)) {
          const nm = isMenu || isPalette ? collapse([ownText(a), descendantText(c)].filter(Boolean).join(' ')) : nameFor(c, locale);
          if (nm) { emit(c, nm, isMenu ? 'menuitem' : (isPalette ? 'option' : 'button')); continue; }
          if (isMenu) continue;                                      // 菜单里无名可点容器(分隔/勾位等)不输出
        }
        if (a.type === 'TextInput' || a.type === 'TextArea') {
          // 名字 = aria-label(表, 与 Windows 同源)→ hint 占位 → 自身文字
          const tbl = ID_NAMES[String(a.id || '')]?.[locale];
          emit(c, tbl || collapse(a.hint) || ownText(a) || '', isPalette ? 'combobox' : 'textbox'); continue;   // O3-14: 命令面板搜索框 = Windows role="combobox"
        }
        if (a.type === 'Toggle') { const nm = nameFor(c, locale); if (nm) emit(c, nm, 'switch'); continue; }
        if (a.type === 'Text') {
          const t = ownText(a);
          if (!t) continue;
          // FIX-22: 可点且带自身文字的 Text = Windows 带文字的 button(CopyValue「当前会话」等); 没有可点文字的 Text 才是 text
          // FIX-22: copyable 文本(用户消息 / Markdown 段落 / 列表项 / 代码行)dump 里也是 clickable=true, 但带 longClickable=true(长按选择);
    //   Windows 里这些是普通 text(只有「拷贝代码」等按钮是 button)。可点 + 非长按 → button;其余 → text。
    // FIX-22: 列表符号(• / · / ◦ / ■ / ● / - / * 单字符装饰; Windows 用 CSS ::marker, 不进 a11y 树)不输出
    if (t.length <= 1 && /^[\u2022\u00b7\u25e6\u25aa\u25cf\-*]$/.test(t)) continue
    const btn = truthy(a.clickable) && !truthy(a.longClickable)
    emit(c, btn ? nameFor(c, locale) : t, btn ? 'button' : 'text'); continue;
        }
        visit(c);                                                    // 其余容器:继续下钻
      }
    })(re.n);
    regions.push({ id: rid, items });
  }
  // rootBounds = p-root 在屏幕上的 [x, y](裁图用); viewport 仍是 p-root 的宽高。
  return { platform: 'ohos', theme, viewport, rootBounds: [ox, oy], regions };
}

/** 命令行:node parity-map.mjs <dump.json> <light|dark> [--en] → stdout JSON */
// 命令行入口判定要跨平台: 旧写法 `file:///${argv[1]}` 只在 Windows 路径下成立, POSIX 路径(/data/… 或 ./x.mjs)下
// 不触发主流程(LOC-4 在深开鸿虚拟机里发现)。规则与原因都在 lib/is-main.mjs。
if (isMain(process.argv[1], import.meta.url)) {
  const fs = await import('node:fs');
  const [file, theme] = process.argv.slice(2);
  const dump = JSON.parse(fs.readFileSync(file, 'utf8'));
  process.stdout.write(JSON.stringify(parityMap(dump, { theme, locale: process.argv.includes('--en') ? 'en' : 'zh' }), null, 2) + '\n');
}
