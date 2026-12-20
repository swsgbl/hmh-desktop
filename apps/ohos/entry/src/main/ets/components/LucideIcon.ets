/**
 * LucideIcon · v7 棒 O2-a · 路径图标(蓝本 §9 / §10 "字符当图标"反模式的根治)
 *
 * 用 ArkUI Shape + Path().commands(svg path d) 描边绘制; 24 网格, stroke 1.75, 圆端点。
 * path 数据取自 lucide-react(ISC)的 .mjs 图标模块, rect/circle/line/polyline 已转为等价 path。
 * 颜色: color 显式传入(调用方读 Th.c.*), 便于主题切换时重绘; selected=true 时实心填充(选中=实心, SF Symbols 惯例)。
 * 用法: LucideIcon({ name: 'settings', side: 16, color: Th.c.label })
 *       LucideIcon({ name: 'star', side: 14, color: Th.c.orange, selected: this.pinned })
 */
export interface LucideIconOpts {
  name: string;
  side?: number;
  color?: ResourceColor;
  strokeWidth?: number;
  selected?: boolean;
}

/** name → svg path d(只读数据表; 新增图标在此追加一行)
 * 规则(FIX-10): lucide-react 一个图标的多个 <path d> 各自从原点(0,0)起算, 拼成一个字符串后
 * 第 2 个起的子路径必须用绝对 M, 用相对 m 会接着上一子路径终点漂出 24 网格(丢笔画真因)。
 */
const ICON_PATHS: string[][] = [
  ['panel-left', 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2M9 3v18'],
  ['plus', 'M5 12h14M12 5v14'],
  ['chevron-down', 'm6 9 6 6 6-6'],
  ['chevron-right', 'm9 18 6-6-6-6'],
  ['chevron-left', 'm15 18-6-6 6-6'],   // FIX-31 向导「‹ 上一步」(Windows WizardSteps.tsx Icon chevron-left 12)
  ['search', 'm21 21-4.34-4.34M19 11A8 8 0 1 1 3 11A8 8 0 1 1 19 11'],
  ['folder', 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'],
  ['ellipsis', 'M13 12A1 1 0 1 1 11 12A1 1 0 1 1 13 12M20 12A1 1 0 1 1 18 12A1 1 0 1 1 20 12M6 12A1 1 0 1 1 4 12A1 1 0 1 1 6 12'],
  ['settings', 'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915M15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12'],
  ['panel-right', 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2M15 3v18'],
  ['star', 'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z'],
  ['download', 'M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5'],
  ['archive', 'M3 3h18a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-18a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4'],
  ['trash', 'M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
  ['pencil', 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4'],
  ['x', 'M18 6 6 18M6 6l12 12'],
  ['check', 'M20 6 9 17l-5-5'],
  ['loader-circle', 'M21 12a9 9 0 1 1-6.219-8.56'],
  ['triangle-alert', 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01'],
  ['file-check', 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M9 15l2 2 4-4'],
  ['arrow-up', 'm5 12 7-7 7 7M12 19V5'],
  ['square', 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2'],
  ['paperclip', 'm16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551'],
  ['at-sign', 'M16 12A4 4 0 1 1 8 12A4 4 0 1 1 16 12M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8'],
  ['gauge', 'm12 14 4-4M3.34 19a10 10 0 1 1 17.32 0'],
  ['folder-open', 'm6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2'],
  ['file-diff', 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM9 10h6M12 13V7M9 17h6'],
  ['flask-conical', 'M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2M6.453 15h11.094M8.5 2h7'],
  ['scroll-text', 'M15 12h-5M15 8h-5M19 17V5a2 2 0 0 0-2-2H4M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3'],
  ['smartphone', 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-16a2 2 0 0 1 2 -2M12 18h.01'],
  ['panel-left-open', 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2M9 3v18M14 9l3 3-3 3'],
  ['chevrons-up-down', 'M7 15l5 5 5-5M7 9l5-5 5 5'],
  ['git-fork', 'M15 18A3 3 0 1 1 9 18A3 3 0 1 1 15 18M9 6A3 3 0 1 1 3 6A3 3 0 1 1 9 6M21 6A3 3 0 1 1 15 6A3 3 0 1 1 21 6M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9M12 12v3'],
  ['square-pen', 'M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z'],
  ['sparkles', 'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594zM20 2v4M22 4h-4M6 20A2 2 0 1 1 2 20A2 2 0 1 1 6 20'],
  ['rotate-cw', 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5'],
  ['copy', 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'],
  ['keyboard', 'M10 8h.01M12 12h.01M14 8h.01M16 12h.01M18 8h.01M6 8h.01M7 16h10M8 12h.01M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2'],
  ['image', 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2M11 9A2 2 0 1 1 7 9A2 2 0 1 1 11 9M21 15l-3.086-3.086a2 2 0 0 0-2.828 0L6 21'],
  ['folder-plus', 'M12 10v6M9 13h6M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'],
  ['circle-stop', 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M10 9h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1'],
  ['shield-alert', 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zM12 8v4M12 16h.01'],
  // O3-2 B13 ⋯ 菜单图标(lucide-react dist/esm/icons/*.mjs __iconData 原文; info 的 <circle cx=12 cy=12 r=10> 转等价 path)
  ['log-out', 'm16 17 5-5-5-5M21 12H9M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'],
  ['languages', 'M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6'],
  ['refresh', 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5'],
  ['info', 'M12 2A10 10 0 1 0 12 22A10 10 0 1 0 12 2M12 16v-4M12 8h.01'],
  ['circle-alert', 'M12 2A10 10 0 1 0 12 22A10 10 0 1 0 12 2M12 8v4M12 16h.01'],
  // O3-3 C2 侧栏过滤钮(lucide-react list-filter.mjs __iconData 三段 path 原文)
  ['list-filter', 'M2 5h20M6 12h12M9 19h6'],
  // O3-4 D3 文件列表(lucide-react file.mjs __iconData 原文)
  ['file', 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7ZM14 2v4a2 2 0 0 0 2 2h4'],
  // O3-8 G 设置六页签图标(= Windows SettingsPanel TABS: sliders/palette/cog/shield-check; model = sparkles 已有)
  // lucide-react dist/esm/icons/*.mjs __iconData 原文; <circle> 转等价 path
  ['sliders', 'M10 5H3M12 19H3M14 3v4M16 17v4M21 12h-9M21 19h-5M21 5h-7M8 10v4M8 12H3'],
  ['palette', 'M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8zM13.5 6a.5.5 0 1 0 0 1A.5.5 0 1 0 13.5 6M17.5 10a.5.5 0 1 0 0 1A.5.5 0 1 0 17.5 10M6.5 12a.5.5 0 1 0 0 1A.5.5 0 1 0 6.5 12M8.5 7a.5.5 0 1 0 0 1A.5.5 0 1 0 8.5 7'],
  ['cog', 'M11 10.27 7 3.34M11 13.73l-4 6.93M12 22v-2M12 2v2M14 12h8M17 20.66l-1-1.73M17 3.34l-1 1.73M2 12h2M20.66 17l-1.73-1M20.66 7l-1.73 1M3.34 17l1.73-1M3.34 7l1.73 1M14 12a2 2 0 1 0-4 0 2 2 0 0 0 4 0M20 12a8 8 0 1 0-16 0 8 8 0 0 0 16 0'],
  ['shield-check', 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zM9 12l2 2 4-4'],
  // O3-10 E4 会话流工具类别图标(= Windows icons.tsx toolCategory 映射; steps = lucide ListTree)。lucide-react __iconData 原文,
  //   <circle> 转等价 path(M cx-r cy a r r 0 1 0 2r 0 a r r 0 1 0 -2r 0), 多子路径用绝对 M(FIX-10 规则)
  ['terminal', 'M12 19h8M4 17l6-6-6-6'],
  ['globe', 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20'],
  ['wrench', 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z'],
  ['steps', 'M8 5h13M13 12h8M13 19h8M3 10a2 2 0 0 0 2 2h3M3 5v12a2 2 0 0 0 2 2h3'],
  ['link', 'M11 6l1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13M13 18l-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11M9 15l6-6'],
  // FIX-13 向导品牌块(lucide-react hexagon.mjs __iconData 原文; Windows SetupWizard.tsx L218 Icon name=hexagon)
  ['hexagon', 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16'],
  // LOC-F3b 思考块(lucide-react 1.87.0 brain.mjs __iconData 原文, 8 个子路径都用绝对 M; Windows ThinkingBlock.tsx Icon name=brain)
  ['brain', 'M12 18V5M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4M17.707 6.294A3 3 0 1 0 12 5a3 3 0 1 0-5.707 1.294M17.996 5.125a4 4 0 0 1 2.526 5.77M18 18a4 4 0 0 0 2-7.465M19.967 17.482a4 4 0 1 1-7.967.517 4 4 0 1 1-7.967-.517M6 18a4 4 0 0 1-2-7.465M6.004 5.125a4 4 0 0 0-2.526 5.77'],
  // LOC-F3m 取密钥链接的尾图标(lucide-react 1.87.0 external-link.mjs __iconData 原文, 3 个子路径都用绝对 M; Windows ProviderSetup.tsx L143 Icon name=external-link)
  ['external-link', 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
];

function iconPath(name: string): string {
  for (const row of ICON_PATHS) {
    if (row[0] === name) {
      return row[1];
    }
  }
  return 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2'; // fallback: square
}

@Component
export struct LucideIcon {
  name: string = 'square';
  side: number = 16;
  /** LOC-F3h:颜色与「选中」是 @Prop。普通成员只在创建时取一次值 —— ForEach 生成的图标(检查器页签 / 设置页签 / 菜单行 / 命令面板项)
   *  切换选中后底色变了、颜色不变(取证机实测:切过去的页签图标仍是 label2、切走的仍是 label;高亮菜单行的图标与子箭头是灰色压在 accent 上)。
   *  name 不改:Windows 的「+」与「拷贝」图标不随状态换(Composer / CodeBlock 里已写成固定值)。 */
  @Prop color: ResourceColor = '#8a8a8e';
  strokeWidth: number = 1.75;
  /** 选中 = 实心填充(SF Symbols "selected = filled" 惯例) */
  @Prop selected: boolean = false;

  build() {
    Shape() {
      Path()
        .commands(iconPath(this.name))
        .stroke(this.selected && this.name !== 'loader-circle' ? Color.Transparent : this.color)
        .strokeWidth(this.strokeWidth)
        .strokeLineCap(LineCapStyle.Round)
        .strokeLineJoin(LineJoinStyle.Round)
        .fillOpacity(this.selected && this.name !== 'loader-circle' ? 1 : 0)   // LOC-F3h:原先写死 0 → 选中时描边透明 + 填充透明 = 整个图标不画
        .fill(this.color)
    }
    .viewPort({ x: 0, y: 0, width: 24, height: 24 })
    .width(this.side)
    .height(this.side)
    .flexShrink(0)
  }
}
