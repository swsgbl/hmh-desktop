# HMH Desktop 设计语言蓝本(Apple 风格 · 代码级规范,v7)

> 签发:Zode · 2026-12-03 · 用户需求原话:"用苹果系统的审美和交互等等来全面优化这个桌面应用"
> 两版共用(Windows / 深开鸿);本文是**唯一视觉真相**,与旧蓝本冲突时以本文为准。
> 取代 `design-language-dsh.md`(DSH 风格)与 `design-rfc-apple-hig-2026-10-27.md` 的 token 数值
> (那份 RFC 只落了 token 快照;本次是组件级 + 交互级重做)。

## 0. 依据与标注约定

| 标注 | 含义 |
|---|---|
| **[HIG]** | Apple Human Interface Guidelines 原文(2026-12-03 抓取 `developer.apple.com/tutorials/data/design/human-interface-guidelines/{materials,typography,color,motion,sidebars,toolbars,windows,designing-for-macos}.json`)——逐字可查 |
| **[REF]** | Apple 系统色参考值(HIG「System colors」规格表以色块呈现;十六进制取自 Apple 公开发布的参考值,HIG 明言"仅供设计参考,实际值随版本波动") |
| **[EST]** | Zode 按 macOS 控件观感估定的几何值(控件高度/圆角/阴影)——**非官方数字**,以截图走查为准 |
| **[ELECTRON]** | Electron 44 官方文档(`base-window-options` / `browser-window` / `native-theme`) |

**七条铁律(违反即打回)**

1. **不伪造 macOS**:不自绘红黄绿"红绿灯"、不冒充 mac 应用。Windows 上保留系统原生窗口控制按钮
   (`titleBarOverlay`)——[HIG]Windows:"Avoid creating custom window UI… don't try to replicate the
   system-provided appearance"。我们要的是**审美与交互方式**,不是换皮成别的系统。
2. **不携带 Apple 专有资产**:不打包 SF Pro / SF Symbols(许可证只允许 Apple 平台使用)。字体用
   Inter(OFL-1.1)+ 系统中文;图标用 Lucide(ISC)。
3. **玻璃只给"控件与导航层",绝不给内容层**——[HIG]Materials:"Don't use Liquid Glass in the content
   layer";"Use Liquid Glass effects sparingly"。工具栏/侧栏/检查器页头/菜单/浮层 = 玻璃;
   会话正文/卡片/输入框/设置内容 = **不透明**。
4. **一个强调色,少量使用**:只用于选中、焦点环、主行动(prominent)、链接、侧栏图标。其余一律单色。
   状态必须"符号 + 文字"双通道,不许只靠颜色。
5. **信息架构与三栏布局不变**:左栏(工作区 + 按工作区分组的会话)| 中栏(会话流 + 输入区)|
   右栏(检查器 7 页签)。**功能零回退**——每个现有入口在新设计里必须仍可达(可换位置,不可消失)。
6. **字重只用 Regular / Medium / Semibold**——[HIG]Typography:"avoid Ultralight, Thin, and Light";
   macOS 最小字号 10pt,默认 13pt。
7. **动效克制且可关**:简短、精确、可打断;高频交互不加动效;尊重"减弱动效/减少透明度"。

## 1. 字体

### 1.1 字体栈

```css
--hmh-font-sans: 'Inter Variable', -apple-system, BlinkMacSystemFont, 'SF Pro Text',
  'Segoe UI Variable Text', 'Segoe UI', 'PingFang SC', 'HarmonyOS Sans SC',
  'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif;
--hmh-font-mono: 'SF Mono', 'Cascadia Mono', 'JetBrains Mono', Menlo, Consolas,
  'Microsoft YaHei UI', monospace;
```

- **Inter 本地打包**(Windows 版):`@fontsource-variable/inter`(devDependency,Vite 打进产物)或直接
  vendor `InterVariable.woff2` + `OFL.txt`。**只许本地加载**(CSP `font-src 'self'`),禁止 CDN。
  深开鸿用系统字体(HarmonyOS Sans),不打包 Inter。
- 中文回落系统字体(PingFang / 微软雅黑 UI / HarmonyOS Sans)。数字/时间/计数用 `font-variant-numeric: tabular-nums`。

### 1.2 字阶(逐字取自 [HIG] macOS built-in text styles;px = pt 1:1)

| token | 字重 | 字号/行高 | 用途 | tracking(HIG macOS 表) |
|---|---|---|---|---|
| `--hmh-text-large-title` | 400 | 26/32 | 向导欢迎页大标题 | +0.0031em |
| `--hmh-text-title-1` | 400 | 22/26 | 设置分组大标题/空状态标题 | -0.0055em |
| `--hmh-text-title-2` | 400 / 600 | 17/22 | 页面小标题 | -0.0253em |
| `--hmh-text-title-3` | 400 / 600 | 15/20 | 卡片标题、浮层标题 | -0.0153em |
| `--hmh-text-headline` | 600 | 13/16 | 行标题、按钮文字(强调) | -0.0062em |
| `--hmh-text-body` | 400 / 500 / 600 | 13/16 | **界面默认字号** | -0.0062em |
| `--hmh-text-callout` | 400 | 12/15 | 次级说明、菜单快捷键 | 0 |
| `--hmh-text-subheadline` | 400 | 11/14 | 侧栏分组标题(配 600)、徽标 | +0.0055em |
| `--hmh-text-footnote` | 400 | 10/13 | 时间戳、回合汇总 | +0.012em |

> 偏离说明:HIG 表中 Headline = Bold。中文 13px Bold(微软雅黑)过重,取 **Semibold(600)**
> (= HIG 中 Body 的 emphasized 档),中文观感对齐 macOS 的 PingFang Semibold。

### 1.3 会话正文(阅读层,独立于界面字阶)

| token | 值 | 用途 |
|---|---|---|
| `--hmh-text-prose` | 400 15px/24px | 助手回答正文(长文阅读,比界面字号大一档) |
| `--hmh-text-prose-h1/h2/h3` | 600 20/26 · 600 17/22 · 600 15/20 | 回答内标题 |
| `--hmh-text-code` | 400 12px/18px mono | 代码块/工具输出 |

## 2. 色彩(语义 token;浅 / 深 / 高对比三套)

### 2.1 文字与分隔

| token | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--hmh-label` | `#000000` | `#ffffff` | 主文字 |
| `--hmh-label-secondary` | `#6e6e73` | `#a1a1a6` | 次文字/说明(≥4.5:1) |
| `--hmh-label-tertiary` | `rgb(0 0 0 / 30%)` | `rgb(255 255 255 / 32%)` | **仅限占位符/装饰**;不得承载必读信息 |
| `--hmh-label-quaternary` | `rgb(0 0 0 / 10%)` | `rgb(255 255 255 / 10%)` | 水印 |
| `--hmh-label-on-accent` | `#ffffff` | `#ffffff` | 强调色底上的文字 |
| `--hmh-separator` | `rgb(0 0 0 / 8%)` | `rgb(255 255 255 / 10%)` | 发丝分隔线 |
| `--hmh-separator-opaque` | `#d2d2d7` | `#38383a` | 需要不透明时的分隔 |

### 2.2 填充与表面

| token | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--hmh-fill-tertiary` | `rgb(0 0 0 / 4%)` | `rgb(255 255 255 / 8%)` | hover 底 |
| `--hmh-fill-secondary` | `rgb(0 0 0 / 6%)` | `rgb(255 255 255 / 12%)` | 分段控件轨道/搜索框底 |
| `--hmh-fill-primary` | `rgb(0 0 0 / 10%)` | `rgb(255 255 255 / 18%)` | 按下底/次要按钮底 |
| `--hmh-bg-window` | `#ffffff` | `#1e1e1e` | **内容层(不透明)** |
| `--hmh-bg-elevated` | `#ffffff` | `#2c2c2e` | 输入框/浮动输入卡/卡片 |
| `--hmh-bg-grouped` | `#f2f2f7` | `#1b1b1d` | 检查器主体/设置主体的分组底 |
| `--hmh-bg-grouped-cell` | `#ffffff` | `#2c2c2e` | 分组单元格 |
| `--hmh-bg-glass` | `rgb(246 246 248 / 62%)` | `rgb(40 40 42 / 62%)` | 工具栏/浮层玻璃染色 |
| `--hmh-bg-glass-sidebar` | `rgb(240 240 243 / 72%)` | `rgb(44 44 46 / 72%)` | 侧栏玻璃(比工具栏更实——[HIG]"more opaque in larger elements like sidebars") |
| `--hmh-bg-glass-solid` | `#ebebf0` | `#29292b` | **无材质时的不透明回退**(Win10/减少透明度) |
| `--hmh-bg-scrim` | `rgb(0 0 0 / 18%)` | `rgb(0 0 0 / 40%)` | 浮层遮罩(轻) |
| `--hmh-bg-scrim-strong` | `rgb(0 0 0 / 32%)` | `rgb(0 0 0 / 60%)` | 向导/确认 sheet 遮罩 |

### 2.3 强调色与状态色

| token | 浅色 | 深色 | 说明 |
|---|---|---|---|
| `--hmh-accent` | `#007aff` | `#0a84ff` | [REF] systemBlue:选中/焦点环/prominent 按钮/侧栏图标 |
| `--hmh-accent-text` | `#0066cc` | `#409cff` | 小字号链接文字(≥4.5:1) |
| `--hmh-accent-fill` | `rgb(0 122 255 / 12%)` | `rgb(10 132 255 / 22%)` | 强调色浅染(选中行未聚焦/标记底) |
| `--hmh-selection` | `var(--hmh-accent)` | 同 | 列表选中(窗口激活) |
| `--hmh-selection-unemphasized` | `rgb(0 0 0 / 8%)` | `rgb(255 255 255 / 12%)` | 列表选中(**窗口失焦**——macOS 标志性行为) |

状态色([REF] 系统色)+ **文字变体**(浅色下系统色直接当小字对比度不足 4.5:1,须用 `-text` 变体):

| 语义 | 底色(浅/深) | 文字变体(浅) | 用途 |
|---|---|---|---|
| green | `#34c759` / `#30d158` | `#1b7f3b` | 完成/成功/开关开启 |
| orange | `#ff9500` / `#ff9f0a` | `#c93400` | 等待审批/警告/自动批准徽标 |
| red | `#ff3b30` / `#ff453a` | `#d70015` | 失败/删除 |
| purple | `#af52de` / `#bf5af2` | `#8944ab` | 规划中 |
| indigo | `#5856d6` / `#5e5ce6` | `#4645b8` | 恢复中 |
| teal | `#5ac8fa` / `#64d2ff` | `#0b7a8f` | 验证中 |
| gray | `#8e8e93` / `#8e8e93` | `#6e6e73` | 已取消/停止 |

运行八态映射:planning→purple · running→accent · waiting→orange · verifying→teal · recovering→indigo ·
completed→green · failed→red · cancelled→gray。

### 2.4 对比度门(硬性)

新增单测 `tokens-contrast.test.ts`:解析 `tokens.css`,断言 `--hmh-label`/`-secondary`/`-accent-text`/
全部 `-text` 状态色,在其使用表面(window/grouped-cell/elevated/glass-solid)上 **WCAG ≥ 4.5:1**;
`--hmh-label` 在 `--hmh-accent` 底上 ≥ 4.0:1(白字蓝底为 Apple 系统按钮惯例,如实记录为已知豁免)。
深开鸿在 `tests/` 里加同义的纯逻辑单测。

### 2.5 高对比

`@media (prefers-contrast: more)`:secondary → `rgb(0 0 0/75%)`/`rgb(255 255 255/80%)`;分隔线用 opaque;
所有 0.5px 描边升为 1px 且不透明。深开鸿:`accessibility.isHighContrast` 等价(若 API20 无此能力,
如实登记为"未支持"而非假实现)。

## 3. 材质与层次(Windows 映射)

| 层 | Windows 实现 | 说明 |
|---|---|---|
| L0 窗口底 | `backgroundMaterial: 'acrylic'` [ELECTRON:仅 Win11 22H2+] | 只在玻璃区域透出(桌面透过侧栏/工具栏可见——对应 macOS "behind window" 混合) |
| L1 玻璃层 | CSS:上方染色 + `backdrop-filter: blur(24px) saturate(180%)` + 顶部高光 `inset 0 1px 0 rgb(255 255 255/50%)`(深色 `/8%`) | 工具栏/侧栏/检查器页头/菜单/浮层/Toast |
| L2 内容层 | 不透明 `--hmh-bg-window` | 会话流/设置主体 |
| L3 分组内容 | `--hmh-bg-grouped` + 白色圆角单元格 | 检查器键值行/设置行/工具卡展开区 |
| L4 浮层 | 玻璃 + 阴影 | 菜单/浮层(玻璃);sheet/向导/设置(**不透明** + 窗口级阴影) |

**材质阶梯(必须三级全自动,不许手动分支)**
1. Win11 22H2+ 且系统透明效果开 → acrylic(需 `backgroundColor` 带 alpha 通道,由执行者实测确定
   Electron 44 正确写法;**若与 `transparent`/`vibrancy` 冲突以官方文档为准并如实记录**);
2. 系统关闭透明效果(`nativeTheme.prefersReducedTransparency` [ELECTRON])或应用内"减少透明度"开
   或 Win10 → `--hmh-bg-glass-solid` 不透明;
3. 旋钮 `HMH_DESKTOP_MATERIAL=off|auto`(UIVERIFY 两条路径都要截图取证)。

阴影像([EST],macOS"发丝描边 + 大而柔的投影"):

```css
--hmh-shadow-sm: 0 0 0 0.5px rgb(0 0 0 / 10%), 0 1px 2px rgb(0 0 0 / 6%);
--hmh-shadow-md: 0 0 0 0.5px rgb(0 0 0 / 10%), 0 2px 6px rgb(0 0 0 / 10%), 0 8px 20px rgb(0 0 0 / 8%);
--hmh-shadow-lg: 0 0 0 0.5px rgb(0 0 0 / 12%), 0 12px 32px rgb(0 0 0 / 18%), 0 28px 68px rgb(0 0 0 / 14%);
/* 深色:黑分量升到 22/28/45%,描边换 rgb(255 255 255 / 10%) */
```

深开鸿映射:玻璃 = `backgroundColor` 半透明色 + `backdropBlur(24)`(侧栏/标题栏/菜单/浮层);
**禁止**在会话内容区做模糊;系统"减少透明度"若无对应 API 如实登记。

## 4. 形状与尺寸([EST] 为主)

```css
--hmh-radius-4: 4px; --hmh-radius-6: 6px; --hmh-radius-8: 8px; --hmh-radius-10: 10px;
--hmh-radius-12: 12px; --hmh-radius-16: 16px; --hmh-radius-20: 20px; --hmh-radius-full: 999px;
--hmh-toolbar-h: 52px;          /* 统一工具栏(原 44px 标题栏 + 内容顶栏 两道合一) */
--hmh-control-h: 28px; --hmh-control-h-sm: 22px; --hmh-icon-btn: 28px; /* 命中区仍 ≥36(PR#4 纪律) */
--hmh-list-row-h: 28px;         /* 侧栏会话行(单行) */
```

**同心圆角规则**([HIG]Toolbars:"standard buttons… have corner radii that are concentric with bar corners"):
容器圆角 = 内圆角 + 内边距。分段控件(圆角 8,内边距 2)→ 段圆角 6;菜单(圆角 8,内边距 5)→ 项圆角 5;
检查器分组(圆角 10,内边距 0)→ 首尾单元格继承。

| 元素 | 圆角 |
|---|---|
| 按钮(高 28)/图标按钮 | 8;小号按钮(高 22)6 |
| 输入框/搜索框/弹出按钮 | 6–8 |
| 分段控件 | 容器 8 / 选中段 6 |
| 菜单/右键菜单 | 8(内边距 5) |
| 浮层(popover)/命令面板 | 12 |
| Toast/更新胶囊 | full |
| 浮动输入卡(composer) | 16–18 |
| 用户气泡 | 18(右下角 6——iMessage 式"尾巴"角) |
| 分组单元格/工具卡/审批卡 | 10 |
| 设置面板/向导/sheet | 14(顶部圆角) |

## 5. 控件规范

### 5.1 按钮

| 型 | 外观 | 状态 |
|---|---|---|
| `.btn`(bordered,默认) | 不透明 `--hmh-bg-elevated`,0.5px 发丝描边 + 极浅投影(`shadow-sm`),字 body 13 regular | hover:底色升 1 档;按下:底 `--hmh-fill-primary`、投影收起;禁用:opacity .4 |
| `.btn.primary`(prominent) | 底 `--hmh-accent`,字 13 **medium** 白字,无描边 | hover 亮一档;按下暗一档 |
| `.btn.ghost`(borderless) | 无底无边,字 `--hmh-accent-text` 或 label | hover:`--hmh-fill-tertiary` |
| `.btn.danger` | **仅用于 sheet 内的破坏性确认**:底 red;其他场合的"删除"用红色文字菜单项 | 同 primary |
| `.icon-btn` | 28×28 圆角 8 图标按钮(图标 16,stroke 1.75) | hover `--hmh-fill-tertiary`;`aria-label` 必填 |

**光标**:按钮/列表行/菜单项一律 `cursor: default`(macOS 惯例——箭头不变形);只有正文里的真链接用 `pointer`。

### 5.2 分段控件(Segmented Control)

轨道 `--hmh-fill-secondary`、圆角 8、内边距 2、高 24(大号 28);选中段 = 不透明 `--hmh-bg-elevated`
+ `0 1px 2px rgb(0 0 0/12%), 0 0 0 0.5px rgb(0 0 0/4%)` 投影 + 圆角 6;选中滑块用 `transform` 过渡 200ms
`--hmh-ease-out`。用途:设置里的互斥项(主题/语言/Enter 行为/审批模式)。
**选中段不再是蓝底白字**(现状 `.seg button.on` 蓝底——取消)。

### 5.3 弹出按钮(Pop-up Button)——替换全部原生 `<select>`

外观同 bordered 按钮,文字 + 尾部上下双箭头图标(`ChevronsUpDown`);点击弹玻璃菜单,当前项前打勾
(勾为 `--hmh-accent`);键盘 ↑↓ Enter Esc。适用:状态过滤、检查器里的工作区选择、模型选择。

### 5.4 开关(Toggle)

38×22(小号 32×18),圆角 full;关:`--hmh-fill-secondary` + 0.5px 描边;开:`--hmh-green`;
旋钮白色 20px,投影 `0 1px 3px rgb(0 0 0/25%), 0 0 0 0.5px rgb(0 0 0/4%)`;位移用 200ms `--hmh-ease-out`。
用途:布尔设置(减弱动效/减少透明度/开机自启)。

### 5.5 搜索框与文本框

搜索框:高 24–26、圆角 6–8;静息态底 `--hmh-fill-secondary` + 内描边 `inset 0 0 0 0.5px`
+ 居中占位符带放大镜图标;聚焦:底变不透明 elevated + 焦点环;有内容时显示清除(×)按钮,Esc 清空。
文本框:高 28、圆角 6、不透明 elevated、0.5px 描边;聚焦加环。
**焦点环**(键盘导航时 `:focus-visible` 才出现):`0 0 0 3px var(--hmh-accent-fill)` + 描边转 `--hmh-accent`。

### 5.6 菜单 / 右键菜单 / 浮层

- **全部自绘**(renderer 内 React 组件),不再用 `title` 原生提示、不再用 Electron `Menu.popup`
  做应用内菜单(系统托盘菜单保持原生——那是 OS 层惯例)。
- 菜单:最小宽 200;内边距 5;项高 22、圆角 5、字 body 13;项图标 16(灰,选中项白);快捷键提示
  右对齐 secondary;分隔线 1px `--hmh-separator`(上下各留 5);**hover/键盘选中项 = `--hmh-accent` 底 + 白字**;
  破坏性项文字 `--hmh-red-text`。玻璃底 + `shadow-md`。打开:120ms 淡入 + `scale(.98→1)`(原点 top)。
- 右键菜单:同组件,锚点=光标,视口内自动翻转。
- 浮层(popover):圆角 12、玻璃、`shadow-lg`,150–200ms 淡入 + 缩放;点外部/Esc 关闭。
- Tooltip(macOS help tag):延迟 600ms;圆角 6 小胶囊;11px;玻璃底;`aria-label` 仍保留给读屏。

### 5.7 列表(侧栏会话行,source list)

- 行高 28、圆角 6、水平内缩进 6;单行标题 body 13 省略号;时间戳 footnote 10 右对齐 secondary。
- hover:`--hmh-fill-tertiary`;选中(窗口激活):`--hmh-selection` 底 + **白字**;窗口失焦:
  `--hmh-selection-unemphasized` 底 + 普通字色。
- 运行中:时间戳位置换成 12px 旋转指示器(accent);已置顶:标题前 12px 实心图标。
- hover 时尾部显示操作图标(置顶/导出/归档/删除,各 22×22),同时隐藏时间戳;键盘聚焦同样显示。
- **右键菜单**:重命名 / 置顶·取消置顶 / 导出 Markdown / 归档 / 移到废纸篓(红字)。
- 键盘:↑↓ 在行间移动并打开(同 macOS source list),Enter 打开,Esc 收起右键菜单。
- **行内重命名框**(Windows `Sidebar.tsx` 的 `RenameInput`):打开即拿键盘焦点并全选原来的名字;回车提交,Esc 取消,点到别处提交(输入框失焦),
  只生效一次;每次打开都是当前的名字;输入框取代这一行的内容(字号 13、高 22、限长 120)。触屏上多一对 OK / ×(深开鸿多出来的,记在对照表)。
  深开鸿实现备注(2026-12-19 取证机实测):全选要放在输入框的获焦回调里做(紧跟请求焦点的那一下留不住);触摸点到别处输入框不会失焦
  (鼠标点会)→ 首页根节点把每一次按下的窗口坐标记到 AppStorage,重命名框推迟一步对坐标,不在自己框里就走失焦提交那一条;
  工具栏的按钮区自己拦下触摸,要先报给根再拦。
- **改名的对账**(Windows `rename-reconcile.ts`,NARROW5 + NARROW6):runtime 里还没有的会话(本地新建、没发过第一句话)改名回 404 ——
  名字先上屏、记成待补存、提示按成功;**不按线程号再发**(runtime 从不保存调用方的线程号,它到第一句话发出后才建自己的记录)。每个线程记下
  自己的第一个回合(首句话、起止时刻);待补存 ∧ 第一个回合完整时拿会话列表来比:记录号不是这个线程号、cwd 相同、task 与首句话整串相同、
  createdAt 落在 [起始那一秒 − 1 秒, 结束 + 1 秒] 的行恰好一条,才按记录号改名;零条或多条留着下一次再对,不猜。时机:这个线程的运行结束
  (只取列表来对)、每次列表刷新之后、改名回 404 的那一刻。名字存上之后:Windows 撤掉覆盖表里线程号那一项(名字留在会话行里,看得见);
  深开鸿**留着**(它的工具栏标题与活着的本地线程的占位行正是从这一项读名字,撤了标题就退回「新会话」—— 2026-12-19 取证机上量到,
  LOC-F3v2B)。两端都不往记录号上挪(记录那一行用 runtime 里的名字)。时刻:Windows 取信封的 occurredAt;深开鸿对旧事件名的帧(没有时刻)
  用收到那一刻的本机时钟。深开鸿另把帧在归约之前交给账本(归约会丢掉别的会话的帧)。
- **搜索框的焦点与全选**(Windows `Sidebar.tsx`:`<input type="search">`,浏览器自己的行为):点到搜索框外面 —— 空白处、会话行、清除钮 —— 输入框就失焦,
  搜索的字留着、列表照它过滤;Ctrl+F 聚焦并全选,再打字是替换;Esc 有字先清字、没字失焦。
  深开鸿实现备注(2026-12-19 取证机上三个探针包量出来的):触摸点到别处 TextInput 不失焦 → 走行内重命名框那条路(搜索框记下落在自己里的按下,
  根每报一次按下就对一次坐标),不在框里 → 控制器的 `stopEditing()`(= 失焦,之后的按键归根容器)。**`focusControl.requestFocus('root')` 在这台系统上
  不会让聚焦中的输入框失焦**(只返回 true;按下之后 0 / 60 / 400 毫秒都一样),别拿它当「交还焦点」用;按 Esc 输入框失焦是系统自己的行为。
  Ctrl+F:框已经拿着焦点 → 立刻全选;没拿着 → 先请求焦点,等获焦回调来了再全选(紧跟请求的那一下留不住,同重命名框)。
  触屏上点已聚焦的搜索框里文字右边的空白处,系统会把原来的字全选(再打字是替换;Windows 是把光标放到点的位置)—— 既有行为,记在对照表 LOC-F3w3 一行。
  点清除钮:深开鸿上那一行是透明命中的,搜索框也收到那一次按下 → 判成「在框里」、不失焦(Windows 上按钮拿走焦点,输入框失焦)—— 既有差异,
  没修,记在对照表 LOC-F3w3 一行。

### 5.8 工具栏(统一工具栏,全宽 52px)

```
[侧栏开关] [＋ 新建会话 ▾]  会话标题 ▾ ·············· [● 运行中 ⟳] [停止] [模型 ▾] [检查器] [设置] [⋯]   ─ □ ×
└──────── 前导区 ────────┘└──── 标题 ────┘            └──────────────────── 尾随区 ────────────────────┘  Windows 原生
```

- **玻璃材质,贯穿全宽**(侧栏与检查器在其下方);右侧预留 150px 给原生窗口控制(overlay 高度同步 52)。
- 前导区 [HIG]:侧栏开关图标按钮;**"新建会话"从侧栏移到这里**(bordered prominent 风格,
  图标 + 文字;窗宽 < 1100 时只留图标;其 ▾ = 在指定工作区新建,保留原 `.new-session-group` 的
  类名与事件处理)。
- 标题 = **当前会话标题**(无会话时显示当前工作区名;**不再以应用名作标题**——[HIG]Toolbars:"Don't title
  windows with your app name"),字 callout 12 secondary、超长省略;其后 ▾ 打开"文档菜单"
  (重命名/导出/归档)。
- 尾随区(从左到右,组间距 12px,组内 4px):
  ① 状态组:连接状态点(绿=已连接/红=未连接,技术细节 tooltip + 检查器,不上主栏)、运行状态胶囊
  (`指示器 + 文字`,仅 busy 时)、停止按钮(仅 busy 时)、自动批准徽标(仅 auto 模式:橙色盾牌图标 + tooltip);
  ② 模型弹出按钮(图标 + 模型名);③ 检查器开关图标按钮;④ 设置图标按钮;⑤ ⋯ 更多菜单(可访问名"更多";
  有更新并进 ⋯ 菜单时是"更多(有更新)",⋯ 钮上加一个 6px 强调色小圆点);
  ⑥ 更新胶囊(仅下载中/就绪时:进度环或"重启更新";窄窗放不下时并进 ⋯ 菜单,见 5.8.1)。
- **中|EN 语言切换移出工具栏**(进设置与 ⋯ 菜单);**"收起上下文"文字按钮换成检查器图标按钮**;
  "演示模式"提示缩为标题旁的小徽标(secondary 胶囊,可点开原指引)。
- 整条为拖拽区(`-webkit-app-region: drag`),按钮 `no-drag`。滚动时内容滚到工具栏下缘才出现
  发丝线(滚动边缘效果,P2 可升级为内容从玻璃下穿过)。

#### 5.8.1 窄窗下的让位规矩(窗口最小 560×600)

窗口拖窄时工具栏按优先级让位,记住了的窗口矩形下次启动还原。断点都是**窗口宽**(px),窄的那档叠在宽的那档之上;
两端的数字是同一份(Windows:`components/Toolbar.tsx` 的 `MERGE_AT` / `TEXT_AT` 与 `app.css` 的窄窗分档;深开鸿:`model/ToolbarYield.ets`):

| 窗口宽 | 让出什么 |
| --- | --- |
| < 1100 | 「新建会话」只留图标(见上) |
| < 900 | 模型弹出按钮最宽 172(宽窗 220,下限 48),模型名超出带省略号;运行中(状态胶囊 + 停止钮占位约 100)时标题区整个让给运行状态 —— 标题、▾、徽标都不显示,连接状态点也不显示(运行状态胶囊里已有圆点;没连上时的状态文字照旧),尾随区靠右、组间距 12 → 8 |
| < 800 | 「演示模式 / 未配置模型服务」徽标只留 22 的圆点(文字不显示,提示气泡与可访问名照旧) |
| < 710 | 标题与它后面的 ▾ 一起收起,模型只留图标 |
| 还放不下 | 更新胶囊先、检查器钮后,并进 ⋯ 菜单;⋯ 菜单里多出「收起 / 展开上下文」(同一个命令与快捷键)。⋯ 钮上加一个小圆点(6,强调色)表示「有更新并进去了」;检查器钮并进去不加点 |
| 最后 | 未连接时的状态文字收起,红点留下 |

- **永远留在工具栏上的**:侧栏钮、新建钮、运行状态胶囊(含停止钮)、模型弹出按钮、设置钮、⋯ 钮。
- **「还放不下」按尾随区里还有别的什么分档**(运行中 / 自动批准徽标 / 未连接;名字带 Off 的是未连接),数字是量出来的(中、英文各量
  「从哪个宽度起不再伸进窗口控制区」,取两种语言都要并的那一档)。更新胶囊:运行中 584、自动批准 600、两者都有 624、只未连接 621、
  未连接 + 运行中 600、未连接 + 自动批准 742、未连接 + 两者都有 640;检查器钮:自动批准 566、两者都有 594、只未连接 587、
  未连接 + 运行中 570、未连接 + 自动批准 627、未连接 + 两者都有 610;状态文字:只有「未连接 + 自动批准」这一档要到 579。
  没有列出的档 = 最窄的 560 也放得下;窗口宽 ≥ 1280 时没有哪一档会并进去。
- 两档之间靠标题区的收缩顺序兜底:标题(最窄 24,再窄就整组收起)→ 徽标 → 模型名,谁也不会压到谁。
- **深开鸿上的两条实现备注**(2026-12-19 取证机实测):① 窗口级的尺寸信号在这个系统上收不到(`setWindowLimits` /
  `windowRectChange` 回 801),最小窗口与矩形记忆由应用层自己做 —— 内容区小于 560×600 时拉回正好这个尺寸;拖停 250ms 后记住矩形。
  三个尺寸口径:内容区 = (`windowRect.width`,`windowRect.height` − 37);`resize(w, h)` 得到的矩形 = (w + 10, h + 53)。
  ② 工具栏的宽度只用首页(三栏区)量到并经 AppStorage 发布的那一份 —— 工具栏根节点自己的 `onAreaChange` 在这个系统上永远慢一拍,
  拖停后也不补。

### 5.9 侧栏

玻璃底(§2 `--hmh-bg-glass-sidebar`);顶部一行:搜索框(占满)+ 紧凑过滤弹出按钮(仅图标 `ListFilter`,
tooltip"过滤:全部");其下"工作区"行(文件夹图标 + 名称 + ▾,点击弹工作区菜单,保留原类名与行为);
再下为按工作区分组的会话(分组标题:旋转的展开三角 + 文件夹图标 + 名称 + 计数徽标,字 subheadline
11 **semibold**、句首大写不强制、**不全大写**)。

### 5.10 检查器(右栏)

- 页头(高 40,玻璃):**图标页签条**——7 个图标按钮(总览/文件/变更/证据/日志/远程/仓库,各 28×24,
  图标 16),选中项 = 实心图标 + `--hmh-accent-fill` 胶囊;tooltip 与 `aria-label`/`role=tab` 给出页签名
  (UIVERIFY 断言从文字改为 `aria-selected`)。英文页签名过长不再挤不下。
- 主体:`--hmh-bg-grouped` 底 + **内嵌分组单元格**(白、圆角 10、组内行间发丝线);键 callout 12 secondary
  在左,值 body 13 在右(路径/ID 用 mono + 省略 + 点击复制)。
- 宽度保持 360(min 320 / max 420);P2:拖拽手柄可调并持久化。

### 5.11 会话流(内容层,全部不透明)

| 元素 | 规范 |
|---|---|
| 用户消息 | **右对齐气泡**:底浅 `#e9e9eb`/深 `#3a3a3c`,圆角 18(右下角 6),最大宽 72%,内边距 8×14,字 15/22;内含代码块/附件同理 |
| 助手回答 | **无卡片**:直接排在内容底色上的正文(`--hmh-text-prose`);标题 semibold;链接 `--hmh-accent-text` |
| 代码块 | 底浅 `#f5f5f7`/深 `#2c2c2e`、圆角 8、内边距 10×12、mono 12/18、横向内滚动;hover 右上角出现"拷贝"图标按钮 |
| 行内代码 | `--hmh-fill-secondary` 底、圆角 4、mono 12 |
| 工具活动 | 折叠行:图标(按工具类别)+ mono 12 工具名 + 状态符号(转圈/绿勾/红叉)+ 耗时;展开 = 分组单元格内的参数与输出(mono,最高 220 内滚动);容器 `--hmh-fill-tertiary` 底、圆角 10、**无边框**。P1:连续工具合并为"N 个步骤"可折叠组 |
| 审批卡 | **alert 式卡片**:橙色 `TriangleAlert` 图标 + headline "需要批准:工具名" + 正文说明;目标/权限两行为分组键值;参数预览 mono;按钮右对齐: bordered"拒绝" + prominent"批准"。发丝描边 + `shadow-md`,**取消橙色粗边框** |
| 交付物 | 中性分组行:`FileCheck` 图标(绿)+ 文件名 + secondary 提示;取消绿色染底 |
| 回合汇总 | footnote 10 secondary,左对齐,位于回答下方 |
| 流式光标 | 2×16px accent 圆角竖条,柔和呼吸(1→.25,1s);不用字符 `▍` |
| 空状态 | 居中 44px 线性图标(tertiary)+ title-1 标题 + body secondary 说明 + prominent"新建会话"。说明文字:有当前会话 = 输入提示;没有会话时窗口宽 > 820「新建一个会话,或从左侧选择」,窗口宽 ≤ 820(侧栏收成抽屉)「新建一个会话,或打开会话列表」(英文 `Start a new session, or open the session list`) |
| 自动滚动 | 贴底跟随(规矩见下);用户上滚后底部居中出现玻璃胶囊"↓ 有新内容",点击回到底部 |

**贴底跟随的规矩**(Windows `renderer/src/stream-follow.ts`、`ChatStream.tsx`;深开鸿 `model/StreamFollow.ets`):

- 离底不到 40(`BOTTOM_SLACK`)算贴底;贴底时新内容自动跟到底,不亮「有新内容」。
- **只有用户自己的滚动能把「贴底」清掉**(滚动位置离底 ≥ 40);程序自己落点的滚动事件不算 ——
  否则新内容刚上屏、还没跟到底的那一刻会被当成用户上滚了。
- 不贴底时来新内容只亮「有新内容」;用户滚回底部(离底 < 40)或点了胶囊,胶囊熄灭、回到底部。
- 视口尺寸变了(窗口缩放、检查器收展、输入区长高):原来贴底且此刻离底 ≥ 40 → 跟到底;阈值以内、视口变高、或用户已上滚 →
  只重新量,不抢回到底。
- 深开鸿实现备注(2026-12-19 取证机实测):程序贴底滚动(`scrollEdge`)报的滚动来源是「程序动画」,一次约 51 帧;
  手指拖动是「拖动」+「惯性」—— 在 Scroll 的 `onWillScroll` 里按来源判是不是用户发的,`onDidScroll` 之后才量「离底」。

### 5.12 输入区(浮动输入卡)

- 不透明 elevated 卡片,圆角 16–18,四周内缩 16,`shadow-sm`;聚焦:`shadow-lg` + 焦点环。
- 左下圆形"+"按钮(弹菜单:`@` 引用文件 / 上传文件 / 选择文件夹);多行输入自增高 44→200;
  右下 **圆形 prominent 发送按钮**(`ArrowUp` 图标,28px);运行中变为"停止"(红描边方块图标)。
  原 `@`/📎 文字与图标按钮、`title` 一律并入 "+" 菜单,`aria-label` 保留。
- 卡片下缘 footnote 提示:"Enter 发送 · Shift+Enter 换行"(随设置变化)。
- 附件 chip:圆角 full、`--hmh-fill-secondary` 底、12px、带 ×;图片缩略图 44×44 圆角 8。
- 拖放悬停:整卡覆盖 `--hmh-accent-fill` + 2px accent 圆角环 + 居中说明("松开以添加附件");
  取消虚线 outline。

### 5.13 设置面板 / 向导 / Toast / 命令面板

- **设置**:窗内浮层面板(宽 600,高 min(720, 90vh),圆角 14,`shadow-lg`,轻遮罩;Esc/Ctrl+, 关闭)。
  页头 = 图标页签条(通用 / 外观 / 内核 / 审批 / 模型服务 / 关于)+ 右上关闭图标按钮;
  主体 = 分组底 + 白色单元格,行 = 左标签 body 13 / 右控件(分段·开关·弹出按钮·按钮);
  分组标题 body 13 **semibold secondary、句首大写**(**取消全大写**);主体可滚动(现状底部被裁是 bug)。
  行项:语言、Enter 行为、减弱动效、减少透明度 | 主题 | 内核模式/入口/选择内核/恢复自动/重跑向导 |
  审批模式(选 auto 时橙色提示行)| Provider 列表 + 表单 | 版本/检查更新/开源许可(Inter OFL、Lucide ISC)。
- **设置面板的窄窗规矩**:面板宽 = min(600, 窗口宽 − 32)(窗口比 632 窄时跟着窗口收,两侧各留 16;≥ 632 时排法与宽窗相同)。
  里面的行按窗口宽再分两档:632 设置行标签与控件同一行放不下的,控件换到标签下面(行间距 6);服务商列表的名称可收(省略号,
  最宽占一半),「密钥 ····末四位」不收;「高级」区最窄 200(标签列 64 + 间距 16 + 名称框最窄 120)。355「保存」换到下面、右对齐
  (四周留白 64 + 竖向滚动条 7 + 高级区最窄 200 + 列间距 12 + 保存钮 52)。向导里的紧凑表单不受影响。
- **向导**(Setup Assistant 气质):卡片宽 620、圆角 14;顶部品牌图标 56px 圆角 14 蓝紫渐变底;
  页标题 title-1;选项行 = 14px 单选圆(选中 accent 实心 + 白点)+ 13 medium 标题 + 12 secondary 说明;
  底部操作条(顶部发丝线):左"‹ 上一步/跳过"(borderless),右 prominent;步骤指示改为 5 个圆点;
  窄屏 360 可达性保持不变。
- **Toast**:窗内顶部居中、工具栏下方滑入的玻璃胶囊(图标 + 文字 13 + 可选动作),4s 自动消失,
  `role=status`;审批到达时可带"批准/拒绝"快捷动作(点击即跳转该会话)。
- **命令面板**(Ctrl+K):顶部居中(距顶 20%)宽 560、圆角 12 的 Spotlight 式面板:顶部搜索框 +
  分组结果(分组标题 subheadline semibold)+ ↑↓ Enter 键盘导航;150ms 淡入缩放。
- **快捷键帮助**(Ctrl+/):同一浮层皮;行 = 说明 + 右侧 `kbd` 胶囊(小、`--hmh-fill-secondary` 底)。

### 5.14 发消息之后:等待 / 思考 / 排队 / 出错

> 2026-12-09(WFB1)新增。管的是会话流里从「点发送」到「第一段内容出现」之间的空档,以及模型的思考与运行失败。
> 原则:安静、克制——不弹窗、不遮挡、不加常驻动画;每一刻都让用户知道系统在做什么。Windows 版是基准,深开鸿照本节做。
> 规则的代码出处(Windows):`apps/desktop/renderer/src/run-feedback.ts`(等待状态机、思考块)、`failures.ts`(失败归类与合成)、`local-time.ts`。

**状态机**(每个会话一个等待状态;`reduceWait`)

| 事件 | 等待状态 |
|---|---|
| 点发送 | 立刻进入等待:助手占位 +「正在连接模型…」,从点发送那一刻计时 |
| 内核答复 `queued:true`(会话还在运行) | → 「排队中…」,不计时;这条用户消息旁标「排队中」 |
| `run.started`(本窗口发的,或手机 / TUI / 网页版在同一会话里发的) | 排队中的 → 转回「正在连接模型…」并从这一刻计时,「排队中」标记去掉;已经在等的 → 不变;没在等的 → 进入等待 |
| 第一段内容到了(正文增量 / 思考增量 / 工具活动 / 审批 / 交付物,任一) | 占位撤下 |
| 等待满 5 秒 | 文字换成「模型响应较慢,已等待 N 秒…」,N 为整秒、逐秒递增 |
| 运行结束(完成 / 失败) | 占位撤下;**排队中的任务不撤**(结束的是前一个运行),再过 3 秒还没轮到它开始才撤 |
| 用户点停止、切换或新建会话 | 立刻撤下,「排队中」标记一并去掉 |

内核不暴露"正在重试"的进度(实测:被限流要等 63 秒、连接被断开要等 99 秒才报错)。这段时间就是上面的等待状态,
靠递增的秒数让用户知道还在等,不是卡死了。

**助手占位(等待)**

- 位置:会话流末尾,也就是随后正文出现的位置;左对齐,与助手正文同一起点。
- 结构:三个圆点 + 一行状态文字,间距 10px;整行最小高 30px。
- 圆点:6×6、圆角 full、点间距 4px、颜色 `--hmh-label-tertiary`(浅 rgb(0 0 0 / 30%),深 rgb(255 255 255 / 32%));
  呼吸 = 整组透明度 0.35 → 1 → 0.35,1.6s `ease-in-out` 循环;减弱动效时静止不透明。只在等待期间存在。
- 文字:`--hmh-text-body`,颜色 `--hmh-label-secondary`,秒数 `tabular-nums`。不用转圈、不用强调色、不用红色表示"慢"。
- 读屏:`role="status"`;逐秒在变的秒数对读屏隐藏,只播一次「模型响应较慢」。

**排队标记**

- 用户气泡(右对齐)下方 4px 处一个小胶囊,与气泡右缘对齐:高 18px、左右内边距 7px、圆角 full、底 `--hmh-fill-secondary`,
  字 `--hmh-text-subheadline` medium、颜色 `--hmh-label-secondary`;文字「排队中」。轮到这条任务开始时去掉。

**思考块**(模型的思考与正文分开存、分开渲染;思考内容永不出现在正文里)

- 位置:回答上方;占满整栏,与回答同宽。
- 容器:底 `--hmh-fill-tertiary`、圆角 10、无边框(与 §5.11 工具折叠行同一族)。
- 折叠行:最小高 30px,内边距 4 / 8 / 4 / 10,间距 8px = `Brain` 图标 16(stroke 1.75,`--hmh-label-secondary`)+ 标题
  + 预览 + 尾部 `ChevronRight` 12(`--hmh-label-tertiary`,展开时转 90°)。
- 标题:`--hmh-text-body`,`--hmh-label`。进行中「思考中…」;结束后「思考了 N 秒」(N = 第一片思考到正文 / 工具 / 运行结束
  之间的秒数,四舍五入,最小 1)。
- 预览(只在进行中显示):最新一行思考,`--hmh-text-callout`,`--hmh-label-secondary`,单行省略;超过 80 个字留末尾
  (最新的部分),前面加「…」。
- 展开:分组单元格(`--hmh-bg-grouped-cell`,`shadow-sm`,圆角 8,内边距 8×10,外侧 左右 6 / 下 6);全文保留换行,
  `--hmh-text-body` 行高 1.5、颜色 `--hmh-label-secondary`,最高 220px 内滚动,可选中复制。思考文本只留最近 4 万字符。
- 默认折叠。用户点开过的块保持展开;没点过的在运行结束后仍然折叠,块本身保留。一轮里思考被工具活动打断时,之后的思考另起一块。
  运行失败时,已经发生的思考块留在失败卡上方。
- 折叠行就是原生 `<details>` 的 `summary`(与工具折叠行同一写法):键盘可聚焦、Enter / 空格展开;可访问名 = 行内标题本身
  (「思考中…」/「思考了 N 秒」),**不要**再用固定的 aria-label 盖掉它 —— 读屏要听得出是在思考还是已经想完。预览行对读屏隐藏。

**失败卡**

- 容器:`.turn.system` 不透明 `--hmh-bg-elevated`、圆角 10、`shadow-sm`、内边距 12×16。
- 第一行 = 状态胶囊(符号 + 一句人话标题):`.status-chip`,高 22、圆角 full、底 `--hmh-fill-secondary`、字 `--hmh-text-callout`;
  6px 圆点与文字同色——失败 `--hmh-red-text`,「已停止」`--hmh-gray-text`。
- 地址无效时标题下有一行说明(body 13 / 行高 1.5 / secondary),见文案表 `errModelHint`。
- 动作行(间距 12px):地址无效、连不上时有 bordered 小按钮「去配置」(打开设置 › 模型服务);其后是折叠开关「查看详情」
  (字 callout,`--hmh-accent-text`)。
- 「查看详情」默认折叠。展开后每条失败一个代码块(底 `--hmh-bg-code`、圆角 8、内边距 8×10、mono 12/18、最高 160 内滚动、
  可选中),内容 = 错误码 + 换行 + 原文;多条之间隔 6px。
- 最下方一行溯源(`--hmh-text-code`、secondary):会话 id · 运行 id(同 §5.11)。错误码笼统的(UNKNOWN、RUNTIME_CRASHED)不再显示成标签。

**失败归类**(`classifyFailure`:按原文归类、错误码兜底;先后 = 地址无效 → 限流 → 已停止(只认内核的「调用方取消」原话)→ 连不上 → 已停止(其余措辞)→ 其余)

| 类别 | 判定 | 标题(中) | 标题(英) | 附带 |
|---|---|---|---|---|
| `invalid_url` 地址无效 | 原文含 `provider:` 且含 `Invalid URL`;或错误码 INVALID_URL | 模型服务没有配置好,请到设置里检查 | The model service is not set up correctly. Check it in Settings | 说明行 + 去配置 |
| `rate_limited` 被限流 | `HTTP 429` / `status code 429` / `(429)` / rate limit / too many requests / 限流 / 请求过于频繁;错误码 RATE_LIMITED、TOO_MANY_REQUESTS | 模型服务繁忙,请稍后重试或换一个模型 | The model service is busy. Try again later or switch to another model | — |
| `unreachable` 连不上 | fetch failed / unreachable / ECONNREFUSED / ENOTFOUND / ECONNRESET / ETIMEDOUT / EPIPE / UND_ERR / socket hang up / other side closed / connection closed… / `terminated` / premature close / no response body;内核追加的两句固定提示(`the connection was cut mid-response`、`the provider stopped sending data (idle/timeout)`);连接被断开 / 无法连接 / 连不上 | 连不上模型服务,请检查网络或服务地址 | Can't reach the model service. Check your network or the service address | 去配置 |
| `stopped` 主动停止 | 用户 15 秒内点过停止;或错误码 CANCELLED / INTERRUPTED / ABORTED…;或原文 interrupted / cancelled / aborted / 已取消(超时导致的 aborted 不算);内核的 `request aborted (external signal)`(调用方取消,排在「连不上」之前) | 已停止 | Stopped | 灰色 |
| `send_failed` 发送失败 | 本窗口发出的任务没被受理(错误码 SEND_FAILED) | 发送失败,请重试 | Send failed. Please try again | — |
| `failed` 其余 | 以上都不是 | 任务失败 | Task failed | — |

「连不上」的措辞对照过内核源码(`packages/kernel/src/provider.ts`:重试耗尽时的包装 `provider: failed after N attempts (<地址>): <原文><提示>`,
以及它追加的两句提示)。连接中途被断开的原文,Windows 版内核(undici)下是 `terminated`,深开鸿版内核(node:http 传输)下是
`fetch failed terminated` —— 前者不含 `fetch failed`,只认 `fetch failed` 会把它错归成「任务失败」。内核说 `request aborted (external signal)`
是调用方(用户)取消了请求,算「已停止」,哪怕后面跟着 `terminated`。

**合成一张卡**:同一个运行里接连到来的多条失败并成一张——同一会话,且新到的一条是内核子进程的内部警告
(`task child exit N…`、`(jitless/no-wasm)`、`using node:http transport`)或与前一张卡 runId 相同。标题取几条里最具体的
一类(内部警告说了不算);原文按先后都留在「查看详情」里。一张卡最多并 8 条。

**侧栏会话时间**:内核给的是 ISO 时间,直接截前 16 位显示出来的是 UTC。显示时按本地时区排成 `YYYY-MM-DD HH:MM`
(`formatLocalTime`);排序仍按原始时间戳。

**文案表**(`i18n.ts` 的 `stream` 段)

| 键 | 中 | 英 |
|---|---|---|
| `waitConnecting` | 正在连接模型… | Connecting to the model… |
| `waitSlow(N)` | 模型响应较慢,已等待 N 秒… | The model is responding slowly — waited Ns… |
| `waitSlowLabel`(只给读屏) | 模型响应较慢 | The model is responding slowly |
| `waitQueued` | 排队中… | Queued… |
| `queuedTag` | 排队中 | Queued |
| `thinkingLive` | 思考中… | Thinking… |
| `thinkingDone(N)` | 思考了 N 秒 | Thought for N second / seconds |
| `errDetails` | 查看详情 | View details |
| `errModelHint` | 请到「设置 › 模型服务」检查 Provider 的 Base URL、模型名与密钥;保存后会自动选用。 | Open Settings › Model Providers and check the Base URL, model name and API key of the provider; a saved provider is selected automatically. |
| `errKind` | 见上表六类 | 见上表六类 |

**反模式**(在本节语境下出现即打回):等待期间弹对话框或 Toast;转圈、进度条、百分比;用强调色或红色表示"慢";把思考混进
正文或当代码块显示;把内核原始错误串、错误码直接当标题;同一个运行出两张错误卡;会话时间显示成 UTC。

## 6. 动效

```css
--hmh-dur-fast: 120ms;   /* hover/按下/菜单淡入 */
--hmh-dur-base: 200ms;   /* 浮层/分段滑块/开关 */
--hmh-dur-slow: 320ms;   /* 侧栏/检查器收展 */
--hmh-dur-sheet: 400ms;  /* sheet/向导 */
--hmh-ease: cubic-bezier(0.25, 0.1, 0.25, 1);        /* CoreAnimation 默认曲线 */
--hmh-ease-out: cubic-bezier(0.32, 0.72, 0, 1);      /* 入场(sheet/浮层) */
--hmh-ease-in-out: cubic-bezier(0.42, 0, 0.58, 1);   /* 面板收展 */
```

- [HIG]Motion:"Aim for brevity and precision";"avoid adding motion to UI interactions that occur
  frequently";"Let people cancel motion"。→ 打字/流式输出/滚动不加动效;动画期间界面可继续操作。
- 侧栏/检查器收展:`grid-template-columns` 过渡 320ms(Chromium 107+ 支持)。
- 加载指示器:12/16px 2px 环,**accent 色**,`steps(8)` 离散旋转(模仿 macOS 转圈指示器);
  仅 busy 时存在,不常驻脉冲。
- 减弱动效:`prefers-reduced-motion: reduce` + 应用内开关 → 时长归零、指示器静止(保留既有规则)。

## 7. 滚动条与选择

- 覆盖式滚动条:轨道透明;thumb 宽 7、圆角 full、`rgb(0 0 0/25%)`(深色 `/30%`),hover 加深;
  静止 800ms 后淡出(滚动容器加 `is-scrolling` 类驱动)。深开鸿用 `scrollBar(BarState.Off)` + 细滚动条。
- 文本选区:`::selection` 底 `--hmh-accent-fill`;正文外默认 `user-select: none`,正文与输入区可选。

## 8. 快捷键(Windows 用 Ctrl;对应 macOS 的 ⌘)

| 键 | 动作 | 状态 |
|---|---|---|
| Ctrl+N | 新建会话 | 已有 |
| Ctrl+K | 命令面板 | 已有 |
| Ctrl+/ | 快捷键帮助 | 已有 |
| Ctrl+, | 设置(保留 Ctrl+Shift+P 别名) | 改键 |
| Ctrl+B | 侧栏收展 | **新增** |
| Ctrl+Alt+I | 检查器收展 | **新增** |
| Ctrl+F | 聚焦侧栏搜索框 | 新增/确认 |
| Esc | 关闭最上层浮层/菜单;清空搜索 | 新增/确认 |
| ↑ ↓ Enter | 列表/菜单键盘导航 | **新增** |

菜单项右侧必须显示快捷键提示(Ctrl 显示为 `Ctrl`)。

## 9. 图标

Lucide(`lucide-react`,ISC;Vite tree-shake),24 网格、圆端点;**stroke 1.75**(默认 2 偏重),
选中态用实心变体(`fill="currentColor"`)——对应 SF Symbols 的"选中=实心"惯例。尺寸档:12 / 16 / 20 / 44(空状态)。
映射建议:侧栏 `PanelLeft`/`PanelLeftOpen` · 新建 `SquarePen` · 搜索 `Search` · 展开 `ChevronRight`(旋转 90°)
· 弹出指示 `ChevronsUpDown` · 工作区 `Folder`/`FolderOpen` · 模型 `Sparkles` · 检查器 `PanelRight` ·
设置 `Settings` · 更多 `Ellipsis` · 发送 `ArrowUp` · 停止 `Square` · 附件 `Plus`/`Paperclip`/`AtSign` ·
置顶 `Star`/实心 · 导出 `ArrowDownToLine` · 归档 `Archive` · 删除 `Trash2` · 完成 `Check` · 失败 `X` ·
加载 `LoaderCircle` · 审批 `TriangleAlert`/`ShieldAlert` · 交付物 `FileCheck2` ·
页签 `Gauge`/`FolderOpen`/`FileDiff`/`FlaskConical`/`ScrollText`/`Smartphone`/`GitFork`。
`icon-only` 按钮的 accessible name 100% 保留(i18n `L.*` 既有 aria-label)。

## 10. 反模式清单(出现即打回)

- ❌ 全大写分组标题;❌ 蓝底白字的分段控件;❌ 原生 `<select>`/`title` 提示/Electron 原生弹出菜单出现在应用内交互
- ❌ 橙/绿/红**粗边框卡片**与大面积彩色染底(状态 = 符号 + 文字 + ≤12% 浅染)
- ❌ 内容层玻璃/模糊;❌ 以应用名作窗口标题;❌ 技术细节(IP:端口、runtime 版本串)常驻主栏
- ❌ 字符当图标(`☰ ⚙ ▍ ⚑ 📎`)与 Emoji 图标;❌ 细字重(<400)
- ❌ 常驻脉冲/闪烁动画;❌ 无法关闭的动画;❌ 按钮/列表上的手型光标
- ❌ 新增运行时第三方依赖(lucide-react、@fontsource-variable/inter 仅作 devDependency 由 Vite 打包)
- ❌ 改动 hmharness runtime、IPC 权限语义、安全不变量(CSP / 白名单 / sender 校验;白名单新增方法须同步 security-test)

## 11. 双平台落地差异

| 项 | Windows(Electron + React) | 深开鸿(ArkTS) |
|---|---|---|
| 字体 | Inter 本地打包 + 系统中文 | 系统字体(HarmonyOS Sans) |
| 玻璃 | acrylic + `backdrop-filter` | 半透明色 + `backdropBlur` |
| 窗口控制 | 系统 `titleBarOverlay`(高 52) | 系统标题栏,不自绘 |
| 菜单 | 自绘 React 组件 | 自绘 `Stack` 条件子节点(**禁 `.overlay()`**) |
| 焦点/键盘 | DOM 焦点环 + 快捷键 | 触控优先;外接鼠标键盘同规则 |
| 减弱透明度 | `nativeTheme.prefersReducedTransparency` + 应用开关 | 无系统 API 则仅应用开关,如实登记 |

## 12. 验收证据(双端通用)

浅/深 × 中/英,1440×900:主界面(含用户气泡/工具活动/审批卡/回答/回合汇总)、右键菜单、模型弹出、
检查器各页签、设置各分区、命令面板、向导(欢迎/检测/选择/安装/完成)、输入区拖放态、空状态;
另:窄窗 820 抽屉、窗口失焦态、材质开/关对比。全部进 `evidence/apple-design/`(深开鸿进 `evidence/ohos/v7/`)。
