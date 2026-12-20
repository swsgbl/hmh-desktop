# 鸿蒙版 · 提示词 v7(Apple 设计语言 · 全面重做)

> 签发:Zode · 承接:hmharness 智能体 · 2026-12-03 · 基线:main `47af487`(HAP v0.2.17)
> 用户需求原话:"用苹果系统的审美和交互等等来全面优化这个桌面应用"
> **唯一视觉真相:`docs/prompts/design-language-apple.md`(下称"蓝本")——开工前完整读一遍,逐节对照实现。**

## 0. 任务定性

此前两轮(DSH 蓝本、HIG RFC)只换了色值与个别尺寸,整体仍是"网页感"。本次是**组件级 + 交互级重做**:
统一玻璃工具栏、源列表侧栏、macOS 式系统级控件(分段/开关/弹出按钮/菜单/浮层/Toast)、克制动效、
分组单元格检查器与设置——同时**功能零回退**(v0.2.17 已有的全部功能一项不少)。
三栏信息架构不变:左栏(工作区 + 分组会话)| 中栏(会话流 + 输入区)| 右栏(检查器)。

## 1. 工作区与纪律(全程有效)

- **你的工作树:`G:\hmh-desktop`(主检出)**,分支 **`ui/apple-design-ohos`**(从 main 新建;不 push、不发版、不改版本号)。
  另一个执行者(Claude Code)同时在独立工作树 `G:\hmh-desktop-wtA7` 做 Windows 版——**互不触碰**:
  你只改 `apps/ohos/**`、`apps/ohos/scripts/**`、`docs/prompts/` 下你自己的简报、`evidence/ohos/v7/**`;
  **禁改 `apps/desktop/**`、`packages/**`、`G:\hmharness/**`**。提交时只 `git add` 上述路径,**禁止 `git add -A`/`git commit -a`**。
- **隔离铁律(用户投诉过)**:动虚拟机/深开鸿环境时,绝不动 Windows 全局环境(`npm -g`、全局 config、PATH、
  正在运行的 hmh 进程/7788 服务——那是用户的生产内核)。设备侧操作一律走 hdc。
- 安全不变量:token 只存设备 preferences;不打印密钥到日志;`hilog` 原始日志进证据前先脱敏。
- 诚实条款:没做/没验证的如实写;门未过写"未过 + 现象 + 证据",不许粉饰。

## 2. 先侦查(开工第一步,写进简报)

环境一个月没动过,先实测再动手,别凭记忆:

1. 工具链:DevEco/SDK 实际位置与 API 版本(历史上用过 `G:\ohos-sdk-dl\deveco-sdk-60`=API20 的 SDK 6.0.0.47;
   现在 PATH 上的 hdc 在 `C:\DevEco-Studio\sdk\default\openharmony\toolchains\`,`DEVECO_SDK_HOME` 也变了——
   **以实测为准**);`hvigorw` 能否在 `apps/ohos` 真构建。
2. 设备:`hdc tconn 192.168.161.137:10178`(IP 可能漂移;Zode 于 2026-12-03 14:2x 实测 Connect OK);
   `bm dump -n com.hmh.desktop.ohos` 现装版本;设备上 hmh 内核/web 7788 是否在跑(`hmh-desktop` 命令可用否)。
3. 签名链:OpenHarmony 公共测试签名的材料与脚本现状(`apps/ohos/README-ohos.md`、`apps/ohos/docs/ACCEPTANCE.md`、
   `evidence/ohos/RESUME-STATE-*.md` 有历史配方;`.hm-tmp/` 是 gitignore 的本机暂存,里面可能有旧签名材料)。
   **仓库里带硬编码 `G:/hmh-desktop` 的旧脚本用前先核对路径**。
4. 基线:先按现状构建+签名+装机一次,截图留底(`evidence/ohos/v7/baseline-*.jpeg`),证明链路通,再开改。

## 3. 两棒接力(每棒末尾:单测全绿 + 真构建 + 装机截图 + commit + 断点文件)

### 棒 O1 · 地基(Theme token / 工具栏 / 侧栏 / 菜单 / Toast)

1. `theme/Theme.ets` 按蓝本 §1–§6 重写 token(与 Windows 同一套数值;ArkUI 颜色用 `#AARRGGBB`):
   字阶(系统字体 HarmonyOS Sans,字号/行高按蓝本表)、文字四级、填充、表面、玻璃、强调色与状态色(+文字变体)、
   圆角、动效三档;`Metrics`:工具栏 52、控件 28、会话行 28、图标按钮命中区 ≥48vp 不回退。
2. 统一工具栏(蓝本 §5.8):全宽 52vp 玻璃条(`backdropBlur` + 半透明染色),前导区 = 侧栏开关 + 新建会话
   + 标题(当前会话名,不以应用名作标题);尾随区 = 状态点 / 运行胶囊 / 模型弹出 / 检查器开关 / 设置 / ⋯。
   **系统标题栏不自绘、不加红黄绿灯**。
3. 侧栏(蓝本 §5.9):玻璃底;搜索框(macOS 式,放大镜 + 居中占位符 + 清除钮)+ 过滤弹出按钮;
   工作区行;分组标题(旋转三角 + 文件夹图标 + 名称 + 计数,11 semibold,**不全大写**);
   会话行(单行 28、圆角 6;选中 = 强调色底 + 白字;hover 浅底;运行中 = 12vp 旋转指示器;置顶 = 实心图标)。
   每行现有直接操作按钮(★☆🗄🗑✏)的方案 B 保留——**不要再尝试下拉**(历史上 ForEach 内条件渲染下拉三次失败)。
4. 自绘菜单/右键菜单/浮层/Tooltip/Toast(蓝本 §5.6、§5.13):**全部用 Stack 条件子节点 + `.position()` 绝对定位,
   zIndex 200;绝对禁用 `.overlay()`**。右键菜单先支持鼠标(`onMouse` 右键)与长按(触屏)两种入口。
5. 收尾:`node --import tsx --test apps/ohos/tests`(全绿,只增不减)→ `hvigorw assembleHap` 真构建 →
   签名 → hdc 装机 → 启动 → 浅/深两套截图进 `evidence/ohos/v7/`。

### 棒 O2 · 会话流 / 输入区 / 检查器 / 设置 / 向导

1. 会话流(蓝本 §5.11):用户消息右对齐气泡、助手回答去卡片直接排版、工具卡折叠行(状态符号 + 耗时)、
   审批卡 alert 式(取消橙粗边;主"批准"prominent、次"拒绝"bordered)、交付物中性行、回合汇总 footnote、
   流式光标竖条、空状态(大图标 + 标题 + 说明 + 新建按钮)。
2. 输入区(蓝本 §5.12):浮动输入卡(不透明、圆角 16–18、阴影)、圆形 "+" 附件菜单(@引用/上传/文件夹)、
   圆形发送按钮(运行中变停止)、附件 chip、footnote 提示;**Enter 发送 / Shift+Enter 换行不得回退**。
3. 检查器(蓝本 §5.10):图标页签条(选中 = 实心图标 + 强调色浅染胶囊;现有页签全部保留)+
   分组单元格主体(键 callout secondary 左 / 值 body 右)。
4. 设置(蓝本 §5.13):分组单元格布局 + 分段控件(选中段白底滑块,**不再蓝底白字**)+ 开关;
   新增"减弱动效 / 减少透明度"开关;主体可滚动。
5. 向导(蓝本 §5.13):Setup Assistant 气质(品牌图标渐变块 + title-1 + 单选行 + 底部操作条 + 圆点步骤);
   **触屏整卡可点、选①自动等待连接等 v0.2.13–v0.2.16 的全部修复不得回退**。
6. 窗口失焦态(选中项变灰)、动效三档与减弱动效开关、滚动条细样式。
7. 收尾:单测全绿 → 真构建 → 签名装机 → **浅/深 × 全部页面**截图(侧栏/会话含工具与审批卡/检查器各页签/
   设置/向导/菜单/Toast)→ `apps/ohos/docs/ACCEPTANCE.md` 追加 v7 章节(逐门 + 证据路径)。

## 4. ArkTS/深开鸿已知坑(血泪清单,照做可省半天)

- **`.overlay()` = 鼠标杀手**:PC 模式下透明层拦截全部命中测试 → 永远不用;用 Stack 条件子节点。
- **Index.ets 整文件重写 10+ 次全失败**(花括号失衡 / `../pages/` 应为 `./pages/` / `prefsReady` 不在 AppStore /
  严格模式禁 `as any`)→ 运行时崩溃 OnProcessDied。**只做最小增量编辑**;改坏了 `git checkout -- <file>` 恢复,
  探针代码也必须 `git checkout` 恢复(try/finally 恢复曾失败导致后续构建全是探针)。
- ForEach 的 key 必须包含会变的状态;@Builder 内 @State 条件渲染在 ForEach 上下文不可靠 → 用直接渲染。
- `onDoubleClick` 在 API20 不存在;对象字面量须有类型(`const um: ChatMessage = {...}`),`{ title }` 简写不合法,
  请求体用 **定义在 @Component 外部** 的 class;interface 不能 `new`。
- 菜单定位:`.alignSelf + margin` 无效,要 `.position({ x: 8, y: Metrics.titlebarH })`;嵌在按钮 Column 里会被裁剪。
- 启动:侧载应用**桌面无图标**→ 终端命令 `hmh-desktop`(v0.2.16 起 install.sh 内置)或
  `aa start -a EntryAbility -b com.hmh.desktop.ohos --ps hmhUrl <url>`;**双击 .hap = 系统安装器会卸载应用,严禁**。
- 鼠标:最大化态鼠标命中整体错位(标题栏)→ 应用锁浮动态 1150×720,别改回最大化;自动化点击用
  `uitest uiInput click x y`(6.1.1.10+ 有效);dumpLayout 坐标 = 窗口内坐标。
- `hdc file send` 本地路径必须是**反斜杠绝对路径**;截图 `snapshot_display -f /data/local/tmp/x.jpeg` 后 `hdc file recv`。
- 改了设备上的 config(密钥)后要 `pkill -f "node.*7788"` 再 `hmh web start`,否则 web 读不到新配置。

## 5. 每棒收尾(硬性)

1. commit(只 add 自己的路径;message 纯 ASCII)。
2. 断点文件 **`evidence/ohos/RESUME-STATE-V7.md`**(追加式):蓝本逐节对照 ✅/⚠️/❌、验证原始结果
   (单测 pass 数、构建输出关键行、装机 `bm dump` 版本、截图文件名)、偏离与理由、给下一棒的断点。
3. 棒次预算不够就提交现状 + 写清断点,不要硬凑。

## 6. 验收门(Zode)

| # | 门 | 标准 |
|---|---|---|
| AP-O1 | 功能零回退 | v0.2.17 功能清单逐项在位;单测只增不减全绿;发送/回复/审批/工作区分组/@附件全部可用 |
| AP-O2 | 蓝本符合度 | Zode 用 VM 截图逐节走查;§0 七条铁律零违反;§10 反模式零出现 |
| AP-O3 | 材质与降级 | 玻璃层只用于工具栏/侧栏/页头/菜单;"减少透明度"开 → 不透明回退有截图 |
| AP-O4 | 输入可用 | 鼠标点击与键盘输入实测(uitest 注入 + 截图证据);Enter 发送不回退 |
| AP-O5 | 浅/深 × 全页截图 | `evidence/ohos/v7/` 齐全;ACCEPTANCE.md v7 章节如实 |
