/**
 * 双端 1:1 结构导出:注入页面的 DOM 遍历脚本(在 renderer 里执行,返回 JSON 字符串)。
 * 取值规则见 parity-schema.ts 头注释。regions = [{ id, sel }]:每个区域的根选择器;
 * 元素归属"最近的区域祖先",所以区域嵌套时子区域不会被父区域重复导出。
 */
export interface RegionSelector { id: string; sel: string }

export function dumpDomJs(regions: ReadonlyArray<RegionSelector>): string {
  return `(function(){
  var SPEC = ${JSON.stringify(regions)};
  var roots = [], missing = [];
  SPEC.forEach(function(r){ var el = document.querySelector(r.sel); if (el) roots.push({ id: r.id, el: el }); else missing.push(r.id); });
  var EXPLICIT = /^(button|text|textbox|tab|tablist|menuitem|switch|heading|link|img|combobox|option|dialog|group)$/;
  var CONTAINER = /^(dialog|tablist|group)$/;
  var cache = new Map();
  function style(el){ var s = cache.get(el); if (!s) { s = getComputedStyle(el); cache.set(el, s); } return s; }
  function norm(s){ return (s || '').replace(/\\s+/g, ' ').trim(); }
  function ariaHidden(el){ for (var e = el; e && e.nodeType === 1; e = e.parentElement) { if (e.getAttribute('aria-hidden') === 'true') return true; } return false; }
  function skip(el){
    if (ariaHidden(el) || inClosedDetails(el)) return true;
    var s = style(el);
    return s.visibility === 'hidden' || s.display === 'none' || s.contentVisibility === 'hidden';
  }
  /** 折叠的 <details> 里、summary 之外的内容:浏览器用 content-visibility 隐藏,元素仍报有布局尺寸。 */
  function inClosedDetails(el){
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      if (e.tagName !== 'DETAILS' || e.open || e === el) continue;   // details 自身的 summary 仍然可见
      var inSummary = false;
      for (var p = el; p && p !== e; p = p.parentElement) { if (p.tagName === 'SUMMARY') { inSummary = true; break; } }
      if (!inSummary) return true;
    }
    return false;
  }
  /** 被任一滚动 / 裁剪祖先完全裁掉。 */
  function clipped(el, r){
    for (var e = el.parentElement; e && e.nodeType === 1; e = e.parentElement) {
      var s = style(e);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      var c = e.getBoundingClientRect();
      if (r.right <= c.left + 0.5 || r.left >= c.right - 0.5 || r.bottom <= c.top + 0.5 || r.top >= c.bottom - 0.5) return true;
    }
    return false;
  }
  function semanticRole(el){
    var explicit = el.getAttribute('role');
    if (explicit) {
      if (EXPLICIT.test(explicit)) return explicit;
      if (explicit === 'radio' || explicit === 'checkbox') return 'button';
      if (explicit === 'radiogroup') return 'group';
      return /^(separator|presentation|none)$/.test(explicit) ? 'skip' : null;
    }
    var t = el.tagName;
    if (t === 'BUTTON') return 'button';
    if (t === 'SUMMARY') return 'button';   // 折叠头:可点击展开,无标准 role,按 button 对齐
    if (t === 'A') return el.hasAttribute('href') ? 'link' : null;
    if (/^H[1-6]$/.test(t)) return 'heading';
    if (t === 'IMG') return 'img';
    if (t === 'TEXTAREA') return 'textbox';
    if (t === 'INPUT') {
      var ty = (el.getAttribute('type') || 'text').toLowerCase();
      if (/^(checkbox|radio|button|submit|reset)$/.test(ty)) return 'button';
      if (/^(hidden|file|range)$/.test(ty)) return null;
      return 'textbox';
    }
    if (t === 'SELECT') return 'combobox';
    return null;
  }
  function labelled(el){
    var al = el.getAttribute('aria-label'); if (al && norm(al)) return norm(al);
    var lb = el.getAttribute('aria-labelledby');
    if (lb) { var s = norm(lb.split(/\\s+/).map(function(id){ var x = document.getElementById(id); return x ? x.textContent : ''; }).join(' ')); if (s) return s; }
    return '';
  }
  function visibleText(el){
    var out = '';
    (function collect(n){
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { out += c.nodeValue; continue; }
        if (c.nodeType !== 1 || skip(c)) continue;
        // 块级子元素之间补一个空格(「demo」+「1 个会话」→「demo 1 个会话」)
        var d = style(c).display;
        if (out !== '' && !/^(inline|contents)/.test(d) && !/\\s$/.test(out)) out += ' ';
        collect(c);
      }
    })(el);
    return norm(out);
  }
  function nameOf(el, role, container){
    if (container) return labelled(el);
    var vis = (role === 'img' || role === 'textbox') ? '' : visibleText(el);
    if (vis !== '') return vis;
    if (role === 'img') { var alt = el.getAttribute('alt'); if (alt && norm(alt)) return norm(alt); }
    var lb = labelled(el); if (lb !== '') return lb;
    var ph = el.getAttribute('placeholder'); if (ph && norm(ph)) return norm(ph);
    return vis;
  }
  var out = [];
  function regionOf(el){ for (var e = el; e && e.nodeType === 1; e = e.parentElement) { for (var i = 0; i < roots.length; i++) { if (roots[i].el === e) return roots[i].id; } } return null; }
  function push(region, role, name, r){
    if (r.width < 0.5 || r.height < 0.5) return;
    out.push({ region: region, role: role, name: name, bounds: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] });
  }
  function emit(el, role){
    var r = el.getBoundingClientRect();
    if (r.width < 0.5 || r.height < 0.5 || clipped(el, r)) return;
    var region = regionOf(el); if (!region) return;
    push(region, role, nameOf(el, role, CONTAINER.test(role)), r);
    if (CONTAINER.test(role)) walk(el);
  }
  function flush(run){
    if (run.length === 0) return;
    var name = norm(run.map(function(t){ return t.nodeValue; }).join(''));
    var l = Infinity, t = Infinity, r = -Infinity, b = -Infinity, any = false;
    run.forEach(function(n){
      var rg = document.createRange(); rg.selectNodeContents(n); var c = rg.getBoundingClientRect();
      if (c.width < 1 || c.height < 1) return;
      any = true; l = Math.min(l, c.left); t = Math.min(t, c.top); r = Math.max(r, c.right); b = Math.max(b, c.bottom);
    });
    if (!any || name === '') return;
    var box = { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t };
    var owner = run[0].parentElement;
    if (owner && !clipped(owner, box)) { var region = regionOf(owner); if (region) push(region, 'text', name, box); }
  }
  /** 子节点线性扫描:语义元素整只输出;相邻行内文本并入同一个 run;块级容器另起。 */
  function children(el, run){
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { if (norm(n.nodeValue) !== '') run.push(n); continue; }
      if (n.nodeType !== 1 || skip(n)) continue;
      var role = semanticRole(n);
      if (role === 'skip') continue;
      if (role) { flush(run); emit(n, role); continue; }
      var d = style(n).display;
      if (d === 'inline' || d === 'contents') { children(n, run); continue; }
      flush(run); walk(n);
    }
  }
  function walk(el){ var run = []; children(el, run); flush(run); }
  roots.forEach(function(r){ if (!skip(r.el)) walk(r.el); });
  var regions = SPEC.map(function(r){ return { id: r.id, items: [] }; });
  var byId = {}; regions.forEach(function(r){ byId[r.id] = r; });
  out.forEach(function(o){ byId[o.region].items.push({ role: o.role, name: o.name, bounds: o.bounds }); });
  return JSON.stringify({ regions: regions, missing: missing });
})()`;
}
