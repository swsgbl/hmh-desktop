# HMH Desktop Windows 版 · 提示词 v7(Apple 设计语言 · 全面重做)

> 签发:Zode · 承接:Claude Code · 2026-12-03 · 基线:main `47af487`(v0.2.12;UIVERIFY fake 40/40 基线已由 Zode 实测)
> 用户需求原话:"用苹果系统的审美和交互等等来全面优化这个桌面应用"
> **唯一视觉真相:`docs/prompts/design-language-apple.md`(下称"蓝本")——开工前完整读一遍,逐节对照实现。**

## 0. 这是什么任务(先读懂再动手)

这不是"换 token 颜色"。2026-10-27 那份 HIG RFC 只落了 token 快照,组件与交互没动,用户仍然觉得丑。
本次是**组件级 + 交互级重做**:把一个"网页仪表盘"观感的 Electron 应用,重做成一个**在 Windows 上
长得、动得像高质量 mac 原生应用**的工作台(统一玻璃工具栏 / 源列表侧栏 / 检查器 / 系统级控件 /
克制动效 / 键盘优先),同时**功能零回退、安全不变量零松动**。

Zode 实测的现状问题(截图 `ui-verify-shots-fake/fake-02-run-completed.png`、`fake-04-ws-menu.png`):
双标题栏(`☰ HMH Desktop` + 内容顶栏两道)、原生 `<select>` 下拉框、`runtime fake-0.0.0 · 127.0.0.1:49152`
这类技术串常驻主栏、满屏白卡无层级、橙/绿粗边框卡片、蓝底白字分段控件、全大写分组标题、
设置弹窗底部被窗口裁掉、字符当图标(`@` `☰` `▍` `×` `✓`)、Segoe UI 无字阶节奏。

## 1. 分支与纪律(全程有效)

- **你的工作树:`G:\hmh-desktop-wtA7`(git worktree),分支 `ui/apple-design`**(Zode 已从 main 建好并装好依赖;
  所有命令在此目录执行;**不 push、不改版本号、不发版**,Zode 验收后合并)。
- 另一个执行者(hmharness 智能体)同时在主检出 `G:\hmh-desktop`(分支 `ui/apple-design-ohos`)做深开鸿版——
  **互不触碰**:你不要进 `G:\hmh-desktop` 改任何东西;提交时只 `git add` 自己的路径,禁止 `git add -A` / `git commit -a`。
- **禁改**:`apps/ohos/**`、`G:\hmharness/**`(只读也不必)、任何全局环境(`npm -g`、全局 config、PATH、
  正在运行的 hmh 进程/7788 服务——那是用户的 TUI/生产内核,动了会出事故)。
- 允许新增的依赖**仅限** devDependency:`lucide-react`(图标)、`@fontsource-variable/inter`(字体)。
  registry 失败用 `--registry=https://registry.npmmirror.com`。若两者都装不上:字体退回系统栈,
  图标在现有 `icons.tsx` 自绘集上补齐——**如实写进简报**,不要假装用了 Lucide。
- 安全不变量(README「安全不变量」六条)一条不许松:renderer 无 Node、CSP 不放宽(字体只许 `'self'`)、
  IPC 白名单 + sender 校验、不新增任何远程加载。新增 preload/IPC 方法**必须**同步 `security-test` 白名单。
- 所有现有功能入口必须仍可达(可换位置):新建会话/选工作区新建、搜索、状态过滤、工作区切换与添加、
  分组收展、置顶/导出/归档/删除、模型切换、审批模式、设置全部项、语言切换、Ctrl+K、Ctrl+/、
  检查器 7 页签、更新横幅三态、首启向导重入、演示模式指引、手机远程、@引用/上传/粘贴/拖放图片。
- 测试断言依赖类名/文案/`data-testid`/`aria-*`:改结构必须同步改 `electron/main/uiverify.ts`、
  `scripts/__tests__`、`security-test.mjs`。**不许用删测试、放宽断言的方式变绿。**

## 2. 三棒接力(顺序执行;每棒末尾必须"全绿 + 截图证据 + commit + 简报")

### 棒 W1 · 地基(材质 / 字体 / 色彩 / 控件基类 / 统一工具栏)

1. 依赖与资产:装 `lucide-react`、`@fontsource-variable/inter`;`icons.tsx` 改为 Lucide 薄封装
   (保留 `<Icon name=…/>` 调用面,内部映射到 Lucide 组件;stroke 1.75;补齐蓝本 §9 的全部图标名);
   Inter 本地 `@font-face`(或包内 CSS import),`OFL` 许可证文件随包。
2. `packages/ui-tokens/src/tokens.css` 按蓝本 §1–§6 **重写**:Apple 语义 token(字阶/文字四级/填充/表面/
   玻璃/强调/状态+文字变体/阴影/圆角/动效),浅色 `:root` + 深色 `[data-theme='dark']` + 高对比
   `@media (prefers-contrast: more)`。旧 `--hmh-*` 别名若组件仍在用则指向新值;**DSH 字面色值
   (`#3964fe` `#f9fafb` `#0f1115` 等)最终必须零残留**(`grep` 证明)。`index.ts` 同源导出同步。
3. 对比度单测 `tokens-contrast.test.ts`(蓝本 §2.4)。
4. 主进程(`electron/main/index.ts`):
   - **材质阶梯**(蓝本 §3):Win11 22H2+ 且 `nativeTheme.prefersReducedTransparency === false`
     且应用开关关 → `backgroundMaterial: 'acrylic'`;否则不透明。旋钮 `HMH_DESKTOP_MATERIAL=off|auto`。
     Electron 44 的正确写法**以官方文档 + 实测为准**(WebFetch `https://www.electronjs.org/docs/latest/api/browser-window`
     的 `setBackgroundMaterial` 段);两种状态各截一张**桌面级截图**(PowerShell `CopyFromScreen` 截窗口区域,
     `webContents.capturePage` 截不到系统材质)证明:开 = 侧栏透出桌面模糊;关 = 不透明回退。
     若 acrylic 在本机 Electron 44 实测不生效/异常 → 自动落到不透明档并在简报如实记录现象与证据,
     **不许留半透明黑窗/白窗**。
   - `titleBarOverlay.height` 44→52,颜色随主题与材质档(`chromeFor` 换新值);
   - 窗口激活/失焦 IPC(`win.on('focus'/'blur')` → renderer `data-window-active`),
     失焦时列表选中换 `--hmh-selection-unemphasized`(蓝本 §2.3);
   - `setReduceTransparency` IPC(持久化到 preferences)+ `nativeTheme.on('updated')` 联动;
     security-test 白名单同步。
5. 窗口骨架:`.titlebar` 与 `.topbar` **合并为一条全宽 52px 统一工具栏**(蓝本 §5.8 逐项:前导区
   侧栏开关 + "新建会话"(从侧栏移上来,保留 `.new-session-group` 类名与事件)+ 标题=当前会话名(非应用名)
   + ▾ 文档菜单;尾随区 状态组 / 模型弹出 / 检查器开关图标 / 设置 / ⋯ / 更新胶囊;右侧留 150px 给原生
   窗口控制;整条 drag 区)。中|EN 语言切换移入设置与 ⋯ 菜单;"收起上下文"文字按钮换图标按钮。
6. `app.css` 基类:滚动条、`::selection`、`cursor: default`、焦点环、按钮四型、输入/搜索框、分段控件、
   开关、弹出按钮、列表行、菜单/浮层/Tooltip 皮、Toast 皮、动效 token(蓝本 §5.1–5.7、§6、§7)。
7. 本棒必须绿:`npm run typecheck`、`npm test`、`npm run build`、`npm run security-test`、
   `node scripts/ui-verify.mjs --dev --fake`、`node scripts/ui-verify.mjs --packaged --fake`
   (UIVERIFY 现有步随结构同步修正,例如标题栏高度断言 44→52;步数只增不减)。

### 棒 W2 · 组件与交互(菜单 / 右键 / 键盘 / 检查器 / 设置 / Toast / 命令面板)

1. 自绘 `Menu` / `ContextMenu` / `Popover` / `Tooltip` 组件(蓝本 §5.6),替换:`ws-menu`、`model-menu`、
   标题栏 ☰(原生 `Menu.popup` → 自绘;原生菜单保留 Alt 呼出)、所有 `title=` 提示、所有 `<select>`
   (状态过滤、检查器工作区选择 → 弹出按钮)。
2. 会话行:右键菜单(重命名 / 置顶 / 导出 / 归档 / 移到废纸篓)、↑↓ Enter 键盘导航、hover 操作图标;
   重命名走 runtime 既有 `POST /api/sessions/:id/rename {title}` → 新增 bridge 方法 + IPC + 白名单。
3. 检查器:图标页签条 + 分组单元格主体(蓝本 §5.10);7 页签内容全部重新排版(Files/Diff/Logs/Remote/
   Repos 面板同皮)。
4. 设置面板重做(蓝本 §5.13:窗内浮层、图标页签、分组单元格、主体可滚动——**修掉底部被裁的 bug**),
   新增"减弱动效 / 减少透明度"开关;Ctrl+, 打开。
5. Toast 组件(替换 `export-hint` 等散落状态文字;审批到达可带快捷动作);更新流程三态并入工具栏更新胶囊
   + 浮层(保留 `update-banner` 的 `data-testid` 语义或同步改测试);Ctrl+K 改 Spotlight 式可搜索面板;
   快捷键帮助浮层;新增 Ctrl+B / Ctrl+Alt+I / Ctrl+F 聚焦搜索 / Esc 层级关闭。
6. UIVERIFY 新增步(只增不减):工具栏几何(52px、drag 区、overlay 高度一致)、右键菜单打开与选择、
   ↑↓+Enter 导航、设置面板滚到底最后分区可达、减少透明度开关→不透明档、检查器图标页签
   (`aria-selected` 切换)、Ctrl+B、Toast 出现与自动消失、无原生 `<select>`/无 `title=` 残留断言。
7. 本棒同样全绿(同 W1 第 7 条)+ `node scripts/ui-verify.mjs --dev --real`(只读步,连本机 7788 真实内核;
   **不要跑 `--real-task`**,那会花用户的模型额度,留给 Zode 终验)。

### 棒 W3 · 会话流 / 输入区 / 向导 / 收尾

1. 会话流(蓝本 §5.11 逐项):用户气泡右对齐、助手回答去卡片、代码块拷贝按钮、工具活动折叠行
   (+P1 连续工具合并"N 个步骤")、审批卡 alert 式(取消橙粗边)、交付物中性行、流式光标竖条、
   空状态、"↓ 有新内容"回底胶囊。
2. 输入区(蓝本 §5.12):浮动输入卡、圆形 "+" 附件菜单、圆形发送/停止按钮、chip、拖放覆盖层、footnote 提示。
3. 首启向导(蓝本 §5.13):Setup Assistant 气质;360px 窄窗全元素可达**不得回退**(既有 WZ 步)。
4. 窗口失焦态、滚动边缘发丝线、性能自检(无空闲时常驻动画;`backdrop-filter` 只在玻璃层;
   打开 DevTools Performance 录 10s 空闲,CPU 占用与基线对比如实写进简报)。
5. **证据图库**:新增 `scripts/apple-gallery.mjs`(或 UIVERIFY `--gallery`)在 1440×900 下输出
   浅/深 × 中/英 四组到 `evidence/apple-design/`:主界面(含用户气泡/工具/审批卡/回答/回合汇总)、
   右键菜单、模型弹出、检查器 7 页签、设置各分区、命令面板、向导(欢迎/检测/选择/安装/完成)、
   拖放态、空状态;另加 820 窄窗抽屉、窗口失焦态、材质开/关对比。
6. 全量回归:W1 第 7 条全部 + `--dev --real` + `node scripts/install-verify.mjs` 不在本棒跑(Zode 终验跑)。

## 3. 每棒收尾(硬性)

1. 全绿后才 commit(小步多次 commit,每个绿里程碑一次;中文说明可用,**commit message 保持纯 ASCII**——
   含中文长破折号曾致 git exit 129)。格式 `feat(ui): …` / `fix(ui): …` / `test(ui): …`。
2. 写简报 **`.hm-tmp/brief-apple-w1.md`**(w2/w3 同名规则),内容:
   - 蓝本逐节对照表(§1–§12):✅ 已做(给 `文件:行号`)/ ⚠️ 部分做(缺什么)/ ❌ 未做(为什么);
   - 验证命令与**原始结果行**(pass=…/…,不转述);
   - 偏离蓝本之处与理由;已知问题;给下一棒的建议;
   - **如实条款**:没做的说没做,没验证的说没验证;不许用"应该可以"代替实测;
     截图不存在就不要写"已截图"。
3. 棒次时间不够时:把当前状态提交 + 简报写清断点,留给下一棒(下一棒先读上一棒简报与 `git log`)。

## 4. Windows shell 已知坑(照做可省半小时)

- 多行 `node -e` 会吞输出 → 一律写脚本文件再跑;`;` `>` `|` 会被当 argv 传给 npm → 重定向要加引号或用 node 脚本;
- `npm run typecheck` 等**干净单跑**,别与 `findstr`/重定向串联(TS5042);
- Electron 单实例锁:连续跑 UIVERIFY/install-verify 前先确认无残留 `HMH Desktop.exe`;
- 测试/冒烟一律 `HMH_DESKTOP_FAKE=1`(UIVERIFY 的 fake 模式已自带),避免自动连真实 host 拖慢探针;
- PowerShell 脚本含中文要带 BOM(或纯 ASCII);
- `waitFor` 的 predicate 不要自带 IIFE(三次踩坑)。

## 5. 验收门(Zode)

| # | 门 | 标准 |
|---|---|---|
| AP-W1 | 功能零回退 | typecheck 0 / `npm test` 全过 / security 全过 / UIVERIFY fake ≥ 40 + real ≥ 11 / 新增步全过 |
| AP-W2 | 蓝本符合度 | Zode 逐节对照截图走查;§0 七条铁律零违反;§10 反模式清单零出现 |
| AP-W3 | 材质阶梯 | 开/关两态桌面级截图;系统关闭透明效果自动降级;无半透明异常窗 |
| AP-W4 | 对比度与可达性 | 对比度单测绿;键盘全流程可达(启动→会话→发送→审批→检查器→设置);icon-only 均有 accessible name |
| AP-W5 | 装机级 | `npm run package` → `install-verify` 7/7(Zode 终验)→ `--exe "<安装路径>" --real --real-task` |
| AP-W6 | 性能 | 空闲 CPU 不高于基线;无空闲时常驻动画;冷启动 ≤ 5s |

未过的门如实写进简报,不许粉饰。

**官方驱动 + 隔离开关(2026-12-10,WDRV1)**:官方验收驱动现在可以带两个可选的隔离开关,不传时行为一个字不变 —
`node scripts/ui-verify.mjs --dev --fake --user-data-dir <.hm-tmp 下的新目录>`(userData 不再是 `%APPDATA%\@hmh-desktop\app` 下的真实配置,
也不与用户开着的已安装应用抢单实例锁);`node scripts/security-test.mjs --user-data-dir <目录>` 同理。
只在 `--dev --real` 下还可以再加 `--runtime http://127.0.0.1:<端口>`:dev 形态的 Electron 主进程附着到这个地址上**已经在运行**的内核,
而不是自己 spawn 一个(经 dev 专用环境变量 `HMH_DESKTOP_DEV_RUNTIME` 交给主进程,打包形态不认它);内核若是 desktop-host 形态,另设环境变量
`HMH_DESKTOP_DEV_RUNTIME_TOKEN=<该内核的会话 token>`。传了却用不了(例如 `--runtime` 配 `--fake`、`--user-data-dir` 没带值)驱动直接报错退出(exit 2),
不会悄悄落到真实配置或真实内核上。替身模型服务见 `scripts/dev/fake-provider.mjs`(开发工具,不随产品发布)。
