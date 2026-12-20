/**
 * v7 设计语言: Apple 风格 · 深开鸿版
 * 蓝本: docs/prompts/design-language-apple.md §1-§4(唯一视觉真相)
 *
 * 结构说明(兼容层, 勿删):
 *   - ThemeVals 的旧字段名(bg/l1/l2/text/text2/text3/dim/brand/... )被 10 个页面消费(text3 73 处),
 *     v7 只换"值"不换"名", 避免大面积改页面引入回归。
 *   - 新增 Apple 命名字段(label/label2/separator/fillHover/glass/...)供 O1 新写的工具栏/侧栏/菜单使用。
 *   - 颜色统一 #AARRGGBB; 半透明用 #AARRGGBB 的 alpha 表示(如 8% 黑 = #14000000)。
 */

// ---------- 色值工具 ----------
export function alpha(hex: string, a: number): string {
  // '#RRGGBB' + 0~255 → '#AARRGGBB'
  const h = hex.replace('#', '')
  const aa = Math.round(a).toString(16).padStart(2, '0')
  return '#' + aa + h
}

/** LOC-F3h:两个 #RRGGBB(或 #AARRGGBB, 不看透明度)按权重 t 混合(t = front 占的比例)→ '#RRGGBB'。
 *  禁用态的底色 / 图标色各自用它算不透明等效色:Windows 的 .x:disabled { opacity: 0.4 } 是把整个钮按 40% 合成到背后的底色上,
 *  这个平台的 .opacity 是逐个节点叠(发送钮的白箭头会被压到几乎看不见, 见 Composer.sendBg)。 */
export function mix(back: string, front: string, t: number): string {
  const ch = (h: string, i: number): number => parseInt(h.replace('#', '').slice(-6).slice(i * 2, i * 2 + 2), 16)
  const out = [0, 1, 2].map((i) => Math.round(ch(back, i) + (ch(front, i) - ch(back, i)) * t).toString(16).padStart(2, '0'))
  return '#' + out.join('')
}

// ---------- 双主题 token ----------
export class ThemeVals {
  // ===== 旧字段名(兼容层, 值已换 Apple token) =====
  bg: string = '#f2f2f7'          // = bg_grouped: 侧栏/检查器/分组底
  l1: string = '#ffffff'          // = bg_window / bg_elevated: 内容层、卡片
  l2: string = '#f2f2f7'          // = bg_grouped: 次级面板
  text: string = '#000000'        // = label
  text2: string = '#636368'       // = label_secondary(W3 tokens.css #636368, O3-12 J)
  text3: string = '#8e8e93'       // = label_tertiary(实色, 旧代码当次级灰用)
  dim: string = '#b0b0b5'         // 占位符
  brand: string = '#007aff'       // = accent
  brandHover: string = '#0066cc'  // = accent_text(深一档)
  onBrand: string = '#ffffff'     // = label_on_accent
  border: string = '#14000000'    // = separator(8% 黑)
  border2: string = '#14000000'   // = separator(同值; Apple 只有一级发丝线)
  hover: string = '#0a000000'     // = fill_tertiary(4%)
  active: string = '#1a000000'    // = fill_primary(10%)
  success: string = '#1a7938'     // = green_text(4.5:1 可读)
  warn: string = '#c33200'        // = orange_text
  danger: string = '#d70015'      // = red_text
  successBg: string = '#eafaf0'
  dangerBg: string = '#ffefee'
  warnBg: string = '#fff4e5'
  brandBg: string = '#1f007aff'   // = accent_fill(12% accent)
  // 业务状态
  userTurn: string = '#1f007aff'  // 旧: accent_fill 染底(v7 §5.11 起不再用于气泡, 保留给 @ 搜索选中态)
  userBubble: string = '#e9e9eb'  // v7 §5.11 用户消息气泡底(浅 #e9e9eb / 深 #3a3a3c)
  running: string = '#007aff'     // = accent
  completed: string = '#34c759'   // = green(圆点, 非文字)
  failed: string = '#ff3b30'      // = red(圆点)
  planning: string = '#af52de'    // = purple(FIX-37: 浅色 = tokens.css L105 --hmh-purple #af52de; 深色覆盖见 darkVals)
  waiting: string = '#ff9500'     // = orange
  cancelled: string = '#8e8e93'   // = gray

  // ===== 新字段(Apple 命名, O1 新代码用) =====
  label: string = '#000000'
  label2: string = '#636368'
  label3: string = '#b2b2b2'            // 30% 黑等效不透明(KaihongOS 低alpha黑 ARGB 字符串不渲染, O2-f 实测), 仅装饰
  label4: string = '#e6e6e6'            // 10% 黑等效不透明(同上), 水印
  label3OnFill: string = '#9b9b9e'      // LOC-F3h:label-tertiary(30% 黑)叠在 fill-secondary 叠 #EBEBF0 上的不透明等效色 —— 侧栏搜索框里的放大镜 / 清除钮(app.css L122 / L131; 令牌 tokens.css L49 / L60 / L75; Windows 活的应用上量到的像素 155,155,158)
  onAccent: string = '#ffffff'
  accentHover: string = '#0a7aff'    // O3-2 B2 分裂钮 hover(Windows --hmh-accent-hover)
  accentActive: string = '#0066d6'   // 分裂钮 ▾ 按下/展开(--hmh-accent-active)
  onAccentSep: string = '#4dffffff'  // 分裂钮左缘 0.5 白 30%(--hmh-label-on-accent 30%); 实际取 30%
  orangeFill: string = '#24ff9500'   // B6 warn 胶囊 14% 橙底(color-mix orange 14%)
  separator: string = '#14000000'
  separatorOpaque: string = '#d2d2d7'
  stroke: string = '#e0e0e0'       // FIX-40: 控件描边 border(12% 黑)叠白卡的不透明等效色; Windows 0.5px 描边渲染成 1px 满色, ArkUI 0.5 宽半透明被抗锯齿摊淡 → 一律 width 1 + 此值
  hairline: string = '#ebebeb'       // FIX-39: separator 8% 黑叠白卡的不透明等效色; KaihongOS Divider 对 #14000000 渲染成 #FDFDFD 近不可见, Divider 用此值
  glassStroke: string = '#1a000000'  // FIX-41: 玻璃浮层(命令面板 / 快捷键面板 / Toast / Tooltip)的 0.5px 描边, 10% 黑; Windows 玻璃层用 --hmh-glass-highlight(内 1px 白), ArkUI 玻璃叠透明背景需等价暗描边
  fillTertiary: string = '#0a000000'    // hover
  fillSecondary: string = '#0f000000'   // 6% 搜索框/分段轨道
  fillPrimary: string = '#1a000000'     // 10% 按下
  bgWindow: string = '#ffffff'
  bgElevated: string = '#ffffff'
  segmentOn: string = '#ffffff'      // 分段滑块(tokens.css --hmh-segment-on 浅 #ffffff / 深 #636368)
  bgGrouped: string = '#f2f2f7'
  bgGroupedCell: string = '#ffffff'
  bgCode: string = '#f5f5f7'            // v7 O3-10 E3 代码块底(W3 tokens.css 浅 #f5f5f7 / 深 #2c2c2e)
  bgGlass: string = '#b8f6f6f8'         // 72% rgb(246 246 248)(tokens.css L73, O3-12 J)
  bgGlassSidebar: string = '#ccf0f0f3'  // 80% rgb(240 240 243)(tokens.css L74)
  bgGlassSolid: string = '#ebebf0'
  bgScrim: string = '#2e000000'         // 18%
  bgScrimStrong: string = '#52000000'   // 32%
  accent: string = '#007aff'
  accentText: string = '#0066cc'
  accentFill: string = '#1f007aff'      // 12%
  onAccentKbd: string = '#2effffff'      // O3-7 命令面板选中行键帽底(Windows .cmdk-item.is-active .shortcut-key = on-accent 18%; 深浅同值)
  selection: string = '#007aff'
  selectionUnfocused: string = '#14000000'
  green: string = '#34c759'
  orange: string = '#ff9500'
  red: string = '#ff3b30'
  purple: string = '#af52de'   // tokens.css L105
  indigo: string = '#5856d6'
  teal: string = '#5ac8fa'
  gray: string = '#8e8e93'
  greenText: string = '#1a7938'   // tokens.css L100
  orangeText: string = '#c33200'   // tokens.css L102
  redText: string = '#d70015'
  purpleText: string = '#8944ab'
  indigoText: string = '#4645b8'
  tealText: string = '#0a7386'   // tokens.css L110
  grayText: string = '#636368'   // tokens.css L112 --hmh-gray-text
  toggleKnob: string = '#ffffff'   // FIX-35: Windows --hmh-toggle-knob(开关圆钮, 浅深同)
  toggleStroke: string = '#1f000000'   // FIX-35: Windows .toggle inset 0 0 0 0.5 border(浅 黑 12%)
}

export function lightVals(): ThemeVals {
  return new ThemeVals()
}

export function darkVals(): ThemeVals {
  const v = new ThemeVals()
  // 旧字段
  v.bg = '#1b1b1d'; v.l1 = '#1e1e1e'; v.l2 = '#1b1b1d'
  v.text = '#ffffff'; v.text2 = '#a1a1a6'; v.text3 = '#8e8e93'; v.dim = '#5a5a5f'
  v.brand = '#0a84ff'; v.brandHover = '#409cff'; v.onBrand = '#ffffff'
  v.border = '#1affffff'; v.border2 = '#1affffff'   // 10% 白
  v.hover = '#14ffffff'; v.active = '#2effffff'   // 深色: 白 8% / 18%
  v.success = '#30d158'; v.warn = '#ff9f0a'; v.danger = '#ff6b60'   // FIX-37: danger = dark red_text(tokens.css L209); failed 圆点仍 --hmh-red #ff453a
  v.successBg = '#0f2a18'; v.dangerBg = '#2d1416'; v.warnBg = '#2b2114'
  v.brandBg = '#380a84ff'
  v.userTurn = '#380a84ff'; v.userBubble = '#3a3a3c'
  v.running = '#0a84ff'; v.completed = '#30d158'; v.failed = '#ff453a'
  v.planning = '#bf5af2'; v.waiting = '#ff9f0a'; v.cancelled = '#8e8e93'   // planning = dark purple(L210)
  // 新字段
  v.label = '#ffffff'; v.label2 = '#a1a1a6'; v.label3 = '#52ffffff'; v.label4 = '#1affffff'
  v.label3OnFill = '#7f7f80'   // LOC-F3h:32% 白叠在 12% 白叠 #29292B 上(深色令牌 tokens.css L173 label-tertiary 32% 白、L180 fill-secondary 12% 白、L193 bg-glass-solid #29292b; 逐通道 41→67→127 / 43→68→128; 按令牌推算, 没在深色下实测)
  v.onAccent = '#ffffff'
  v.accentHover = '#409cff'; v.accentActive = '#0071e3'; v.onAccentSep = '#4dffffff'; v.orangeFill = '#24ff9f0a'
  v.separator = '#1affffff'; v.separatorOpaque = '#38383a'; v.hairline = '#3f3f41'; v.stroke = '#4e4e4e'   // FIX-40: 16% 白叠 #2c2c2e 卡
  v.glassStroke = '#1affffff'   // FIX-41: 玻璃浮层描边 10% 白
  v.toggleStroke = '#29ffffff'   // FIX-35: 深色开关描边 白 16%(Windows app.css L103 深色 rgb(255 255 255 / 16%))
  v.fillTertiary = '#14ffffff'; v.fillSecondary = '#1fffffff'; v.fillPrimary = '#2effffff'   // 白 8% / 12% / 18%
  v.segmentOn = '#636368'
  v.bgWindow = '#1e1e1e'; v.bgElevated = '#2c2c2e'; v.bgGrouped = '#1b1b1d'; v.bgGroupedCell = '#2c2c2e'
  v.bgCode = '#2c2c2e'
  v.bgGlass = '#d128282a'; v.bgGlassSidebar = '#e02c2c2e'; v.bgGlassSolid = '#29292b'   // 82% / 88%(tokens.css L191-192)
  v.bgScrim = '#66000000'; v.bgScrimStrong = '#99000000'   // 40% / 60%
  v.accent = '#0a84ff'; v.accentText = '#409cff'; v.accentFill = '#380a84ff'
  v.selection = '#0a84ff'; v.selectionUnfocused = '#1effffff'
  v.green = '#30d158'; v.orange = '#ff9f0a'; v.red = '#ff453a'; v.purple = '#bf5af2'   // purple = dark --hmh-purple(L210)
  v.indigo = '#5e5ce6'; v.teal = '#64d2ff'; v.gray = '#8e8e93'
  v.greenText = '#30d158'; v.orangeText = '#ff9f0a'; v.redText = '#ff6b60'   // red_text L209
  v.purpleText = '#c76ef4'; v.indigoText = '#8b89f0'; v.tealText = '#64d2ff'; v.grayText = '#98989d'   // tokens.css L211/L213/L215/L217
  return v
}

// ---------- 字体栈(蓝本 §1.1): ArkUI fontFamily 接受逗号串 ----------
// FIX-28(字体随包对齐 Windows tokens.css L13): 等宽 = 随包 JetBrains Mono(rawfile/fonts, 启动时
// font.registerFont 注册)。KaihongOS 两条实证(探针 v8/v9, 见 apps/ohos/docs/FONTS.md):
//   ① familySrc 必须写 resource://RAWFILE/… 前缀 —— /rawfile/… 与 rawfile/… 不抛错但静默不生效(渲成 Inter);
//   ② 注册字体只能用**单名** fontFamily 引用 —— 带回落项的字串 'JetBrains Mono', Menlo, monospace 不命中注册字体,
//      直接落到系统 sans。故 mono 只写一个名字; 注册失败时页面内改用 FontStack.monoFallback(monospace, 本机
//      系统 monospace 同为 ~7.3px/字符)。JetBrains Mono 与 Windows 基准同 0.6em advance。
export class FontStack {
  static readonly sans: string = "'Inter Variable', 'PingFang SC', 'HarmonyOS Sans SC', 'Microsoft YaHei UI', sans-serif"
  static mono: string = 'JetBrains Mono'   // 非 readonly: 注册失败时 Index 回落为 monoFallback
  /** 随包等宽字体的注册名(与 rawfile 字体内部 family 名一致) */
  static readonly monoFamily: string = 'JetBrains Mono'
  static readonly monoRawfile: string = 'fonts/JetBrainsMono-Variable.ttf'   // familySrc 前缀见 FontStack.monoSrc
  static readonly monoSrc: string = 'resource://RAWFILE/' + FontStack.monoRawfile
  static readonly monoFallback: string = 'monospace'
}

// ---------- 动效(蓝本 §6) ----------
export class Motion {
  static readonly fast: number = 120      // hover/按下/菜单淡入
  static readonly base: number = 200      // 浮层/分段滑块/开关
  static readonly slow: number = 320      // 侧栏/检查器收展
  static readonly sheet: number = 400     // sheet/向导
  static readonly ease: string = 'cubic-bezier(0.25, 0.1, 0.25, 1)'
  static readonly easeOut: string = 'cubic-bezier(0.32, 0.72, 0, 1)'
  static readonly easeSpring: string = 'cubic-bezier(0.34, 1.56, 0.64, 1)'   // 菜单弹出轻微回弹
  static readonly springScale: number = 0.96   // 菜单从 0.96→1
}

// ---------- 阴影 token(O3-12 J: tokens.css L125-127 浅 / L219-221 深) ----------
// Windows 每档 = 0.5px 发丝描边 + 1~2 层投影; ArkUI .shadow() 只有一层 → 这里给**主投影层**, 发丝描边另用 .border()
// (Shadow.stroke)。减少透明度 / 深浅切换: 经 Th.shadow() 取当前主题值。
export class ShadowTok {
  radius: number
  offsetY: number
  color: string
  stroke: string
  constructor(radius: number, offsetY: number, color: string, stroke: string) {
    this.radius = radius
    this.offsetY = offsetY
    this.color = color
    this.stroke = stroke
  }
  /** 主投影的 radius 近似 = blur/2(CSS blur半径 → ArkUI radius)。
   *  FIX-41 B1: sm 档浅色改为 offsetY 1 + radius 0 + 10% 黑, 对齐 Windows shadow-sm 底边线
   *  (白卡上按钮 y+1 = #E8E8E8; #F2F2F7 面板上的卡片 y+1 = #DCDCE0)。
   *  实测(KaihongOS, 文件页弹出钮底边 y+1): radius 1 / 6% 黑 → #F8F8F8(白卡上只暗 7 级, 模糊把 1px 摊到 3 行);
   *  radius 0 → 阴影完全不画(#FFFFFF); radius 1 / 20% 黑 → #D7D7D7(过头 16 级);
   *  radius 1 / 10% 黑 → #F2F2F2(差 10); 14% 黑 → y+1 对齐 Windows #E8E8E8(单层 Blur 模拟双层 CSS,
   *  y+2 比 Windows #FBFBFB 偏暗 ~10 级, 取 y+1 为主)。深色档不动。实测见 FIX-41 对账表。 */
  static lightSm(): ShadowTok { return new ShadowTok(1, 1, '#24000000', '#1a000000') }     // FIX-41: 0 1px 2px 14% + 0.5px 10%(底边线)
  static lightMd(): ShadowTok { return new ShadowTok(10, 8, '#14000000', '#1a000000') }   // 0 8px 20px 8%
  static lightLg(): ShadowTok { return new ShadowTok(34, 28, '#24000000', '#1f000000') }  // 0 28px 68px 14% + 0.5px 12%
  static darkSm(): ShadowTok { return new ShadowTok(1, 1, '#38000000', '#1affffff') }     // 0 1px 2px 22% + 0.5px 白10%
  static darkMd(): ShadowTok { return new ShadowTok(10, 8, '#3d000000', '#1affffff') }    // 0 8px 20px 24%
  static darkLg(): ShadowTok { return new ShadowTok(34, 28, '#5c000000', '#1affffff') }   // 0 28px 68px 36%
}

// ---------- 全局主题单例: 页面一律 Th.c.xxx 读当前值 ----------
export class Th {
  static c: ThemeVals = lightVals()
  static isDark: boolean = false
  static reduceMotion: boolean = false

  static setDark(on: boolean): void {
    Th.isDark = on
    Th.c = on ? darkVals() : lightVals()
    const rev = (AppStorage.get<number>('themeRev') ?? 0) + 1
    AppStorage.setOrCreate('themeRev', rev)
  }

  /** v7 O1b-7: 减少透明度(玻璃材质→不透明回退 bgGlassSolid) */
  static reduceTransparency: boolean = false

  static setReduceTransparency(on: boolean): void {
    Th.reduceTransparency = on
    const rev = (AppStorage.get<number>('transRev') ?? 0) + 1
    AppStorage.setOrCreate('transRev', rev)
  }

  /**
   * 饱和色的「不透明纯色」底。这台 KaihongOS 6.1 上 .backgroundColor 的纯色会被系统按 sRGB→Display P3 换算(accent #007aff 画出来是 52,120,246,
   *  红 / 绿 / 橙同样偏), 渐变、描边、文字色不换算;两段同色的渐变画出来是精确的, 挂 .animation 之后颜色变化照样渐变(LOC-F3i, 探针包实测)。
   *  只给能取到饱和色的位置用(Th.c.accent / selection / green / red / orange …);灰、白、黑加透明度这类中性色不受影响, 仍用 .backgroundColor。
   *  用法:.linearGradient(Th.solid(this.tc(Th.c.accent)))
   */
  static solid(c: ResourceColor): LinearGradientOptions {
    const colors: Array<[ResourceColor, number]> = [[c, 0], [c, 1]]
    const o: LinearGradientOptions = { angle: 90, colors: colors }
    return o
  }

  /** 玻璃材质取值: "减少透明度"开启 → 不透明回退 bgGlassSolid; sidebar=true 取侧栏玻璃(更实) */
  /** O3-2 B8: 运行态 → 点色(Windows --hmh-status-*: planning purple / running accent / waiting orange / verifying teal /
   *  recovering indigo / completed green / failed red / cancelled gray) */
  static statusColor(s: string): string {
    if (s === 'running') { return Th.c.accent }
    if (s === 'waiting_approval') { return Th.c.orange }
    if (s === 'verifying') { return Th.c.teal }
    if (s === 'recovering') { return Th.c.indigo }
    if (s === 'completed') { return Th.c.green }
    if (s === 'failed') { return Th.c.red }
    if (s === 'cancelled') { return Th.c.gray }
    return Th.c.planning   // planning / 默认
  }

  static glass(sidebar: boolean = false): string {
    if (Th.reduceTransparency) {
      return Th.c.bgGlassSolid
    }
    return sidebar ? Th.c.bgGlassSidebar : Th.c.bgGlass
  }

  /** FIX-25: 浮层(命令面板 / 快捷键面板)材质随档位,与 Windows `--hmh-glass-float`(tokens.css L86 / L231)
   *  一档一起切: 「减少透明度」开 → 不透明回退 bgGlassSolid(data-material 非 acrylic 档);
   *  关 → 与 Menu 同一档的玻璃色 bgGlass(data-material=acrylic 档,浅色 72%)。
   *  FIX-24 的教训仍有效: 面板保留 backdropBlur(24),关档下底下的 accent 按钮会晕成柔和色团(材质正常表现)。 */
  static glassFloat(): string {
    if (Th.reduceTransparency) {
      return Th.c.bgGlassSolid
    }
    return Th.c.bgGlass
  }

  static setReduceMotion(on: boolean): void {
    Th.reduceMotion = on
    const rev = (AppStorage.get<number>('motionRev') ?? 0) + 1
    AppStorage.setOrCreate('motionRev', rev)
  }

  // 'light' | 'dark' | 'system' → 应用(浅色默认:非法值也落浅色)
  static apply(pref: string): void {
    AppStorage.setOrCreate('themePref', pref)
    if (pref === 'dark') {
      Th.setDark(true)
    } else if (pref === 'system') {
      const sysDark = AppStorage.get<boolean>('systemDark') ?? false
      Th.setDark(sysDark)
    } else {
      Th.setDark(false)
    }
    if (Th.onColorMode !== null) {
      Th.onColorMode(pref)
    }
  }

  /** v7 FIX-4(2): 外观偏好 → 系统色彩模式钩子。EntryAbility 注册 → applicationContext.setColorMode(),
   *   让**系统标题栏**(应用外节点)跟随应用外观: dark → COLOR_MODE_DARK / light → COLOR_MODE_LIGHT /
   *   system → COLOR_MODE_NOT_SET。回环防护: setColorMode 触发的 onConfigurationUpdate 只走
   *   onSystemColorMode(), 而后者仅在 themePref==='system' 时才 setDark → 显式 light/dark 不会被系统回调改写。 */
  static onColorMode: ((pref: string) => void) | null = null
  static onSystemColorMode(sysDark: boolean): void {
    AppStorage.setOrCreate('systemDark', sysDark)
    if (AppStorage.get<string>('themePref') === 'system') {
      Th.setDark(sysDark)
    }
  }

  /** 阴影 token 出口: Th.shadow('sm'|'md'|'lg') → 当前主题的 ShadowTok; 用法 .shadow({radius,y,color,type:ShadowType.Blur}) */
  static shadow(tier: string): ShadowTok {
    if (Th.isDark) {
      return tier === 'lg' ? ShadowTok.darkLg() : (tier === 'md' ? ShadowTok.darkMd() : ShadowTok.darkSm())
    }
    return tier === 'lg' ? ShadowTok.lightLg() : (tier === 'md' ? ShadowTok.lightMd() : ShadowTok.lightSm())
  }

  /** 动效时长(减弱动效时归零) */
  static dur(ms: number): number {
    return Th.reduceMotion ? 0 : ms
  }
}

// ---------- 尺寸与字阶(蓝本 §1.2 / §4 / §5) ----------
export class Metrics {
  // ---- 布局 ----
  static readonly titlebarH: number = 52     // 工具栏 52 贯穿全宽(蓝本 §5.8)
  static readonly toolbarH: number = 52
  static readonly sidebarW: number = 264
  static readonly sidebarMin: number = 250
  static readonly sidebarMax: number = 280
  static readonly dockW: number = 360
  static readonly dockMin: number = 320
  static readonly dockMax: number = 420
  static readonly sidebarHeadPad: number = 12
  static readonly sessionListPad: number = 8
  static readonly streamPad: number = 24
  static readonly streamGap: number = 12
  static readonly turnMaxW: number = 760
  static readonly turnPadH: number = 16
  static readonly turnPadV: number = 12
  static readonly composerPadH: number = 16
  static readonly composerPadV: number = 12
  static readonly topbarPadH: number = 16
  static readonly topbarPadV: number = 8
  static readonly dockBodyPad: number = 12
  static readonly dockTabsPad: number = 8

  // ---- 圆角(蓝本 §4: 控件 6/8 · 浮层 12 · 卡片 10 · 输入卡 16) ----
  static readonly radiusXs: number = 4
  static readonly radiusSm: number = 6
  static readonly radiusMd: number = 8     // 图标按钮 / 菜单
  static readonly radiusCard: number = 10
  static readonly radiusLg: number = 12    // 浮层 / popover
  static readonly radiusSheet: number = 14
  static readonly radiusInput: number = 16 // 浮动输入卡(旧名)
  static readonly radius18: number = 18    // O3-12 J: tokens.css L136(composer-card r18 / 侧栏搜索 r18)
  static readonly radius20: number = 20    // O3-12 J: tokens.css L137(大卡片 / 浮层)
  static readonly radiusFull: number = 9999
  // 旧名兼容
  static readonly radiusControl: number = 8
  static readonly radiusOverlay: number = 12
  static readonly radiusPanel: number = 16

  // ---- 控件 ----
  static readonly controlH: number = 28        // 控件统一高
  static readonly controlHSm: number = 22      // 小控件 / 开关
  static readonly iconBtn: number = 28         // 图标按钮 28×28 圆角 8
  static readonly iconBtnHit: number = 36      // 命中区(透明外扩)
  static readonly listRowH: number = 28        // 侧栏会话行
  static readonly listItemH: number = 28       // 旧名兼容(原 48)
  static readonly btnH: number = 28
  static readonly btnRadius: number = 8
  static readonly btnPadH: number = 14
  static readonly inputH: number = 28
  static readonly inputRadius: number = 6
  static readonly pillH: number = 24
  static readonly pillRadius: number = 12
  static readonly segmentedH: number = 24
  static readonly toggleH: number = 22
  static readonly toggleW: number = 38
  static readonly toggleKnob: number = 20   // FIX-36: Windows app.css L103-106 圆钮 20x20
  static readonly menuRadius: number = 8
  static readonly menuPad: number = 5          // 菜单内边距(Windows ui.css L11 .menu padding 5; radius 8)
  static readonly menuItemH: number = 22       // O3-6 F1: = controlHSm 22(Windows .menu-item height control-h-sm)
  static readonly menuItemRadius: number = 5   // O3-6 F1: Windows .menu-item border-radius 5
  static readonly popoverRadius: number = 12
  static readonly cardRadius: number = 10
  static readonly sendH: number = 28
  static readonly spinnerSize: number = 16

  // ---- 字阶(蓝本 §1.2, px=vp) ----
  static readonly fontFootnote: number = 10;  static readonly footnoteLH: number = 13   // 时间戳/角标
  static readonly fontSubhead: number = 11;   static readonly subheadLH: number = 14    // 侧栏行副文
  static readonly fontCallout: number = 12;   static readonly calloutLH: number = 15    // 会话标题
  static readonly fontBody: number = 13;      static readonly bodyLH: number = 16       // UI 正文
  static readonly fontHeadline: number = 13;  static readonly headlineLH: number = 16   // 加粗正文
  static readonly fontTitle3: number = 15;    static readonly title3LH: number = 20
  static readonly fontTitle2: number = 17;    static readonly title2LH: number = 22    // 面板标题
  static readonly fontTitle1: number = 22;    static readonly title1LH: number = 26    // 页面大标题
  // prose 阅读层(蓝本 §1.3)
  static readonly fontProse: number = 15;     static readonly proseLH: number = 24
  static readonly fontProseH1: number = 20;   static readonly proseH1LH: number = 26
  static readonly fontProseH2: number = 17;   static readonly proseH2LH: number = 22
  static readonly fontProseH3: number = 15;   static readonly proseH3LH: number = 20
  static readonly fontCode: number = 12;      static readonly codeLH: number = 18
  // 旧名兼容(SettingsPage 等在用)
  static readonly fontCaption: number = 10;   static readonly fontCaptionLH: number = 13
  static readonly fontSubtle: number = 11;    static readonly fontSubtleLH: number = 14
  static readonly fontBodyLH: number = 16
  static readonly fontHeading: number = 17;   static readonly fontHeadingLH: number = 22
  static readonly fontTitle: number = 22;     static readonly fontTitleLH: number = 26
}
