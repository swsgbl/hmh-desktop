# 随包字体(FIX-28)

深开鸿版随包**一个等宽字体**:JetBrains Mono。本页记:放什么、怎么注册、怎么验证、为什么 Inter 不随包。
Windows 基准:`packages/ui-tokens/src/tokens.css` L10 `--hmh-font-sans` 首项 `'Inter Variable'`,L13 `--hmh-font-mono = 'SF Mono', 'Cascadia Mono', 'JetBrains Mono', Menlo, Consolas, …`。

## 1. 随包文件

`entry/src/main/resources/rawfile/fonts/`

| 文件 | 来源 | 许可 |
| --- | --- | --- |
| `JetBrainsMono-Variable.ttf`(303 144 B) | GitHub Release `JetBrains/JetBrainsMono` **v2.304** `fonts/variable/JetBrainsMono[wght].ttf`,原样改名(方括号不便做 rawfile 名) | SIL Open Font License 1.1 |
| `JetBrainsMono-OFL.txt` | 同 Release 根目录 `OFL.txt` | — |
| `JetBrainsMono-AUTHORS.txt` | 同 Release 根目录 `AUTHORS.txt` | — |

版本、URL、许可证全文见同目录 `LICENSES.md`。取法:临时目录下载 Release zip(不往仓库依赖里加任何字体包;`@fontsource/*` 只有 woff/woff2,且 npm 包不带 OFL 全文,故不用)。

## 2. 注册与引用(`theme/Theme.ets` FontStack,`pages/Index.ets` aboutToAppear)

```
font.registerFont({ familyName: 'JetBrains Mono', familySrc: 'resource://RAWFILE/fonts/JetBrainsMono-Variable.ttf' })
FontStack.mono === 'JetBrains Mono'   // 所有等宽处 .fontFamily(FontStack.mono)
```

引用处:ToolRowCard(工具名 / 状态文字 / 参数 / 输出)、Markdown 代码块与行内代码、GroupCell、ApprovalCard、Composer、DiffPane、FilesPane、FilesPage 等 v7 流(会话 1 把 13 处硬编码 `'monospace'` 统一成 `FontStack.mono`)。
**键帽(CmdkPanels 快捷键面板 / 命令面板)不用等宽**:Windows `panels.css` L154 `.shortcut-key` 虽写 `font: var(--hmh-text-callout) var(--hmh-font-mono)`,但 Windows 基准导出 `Ctrl + K` 键帽宽 **46** = sans 度量(代码块 26 字符 174 才是等宽度量)→ 照 Windows 实测,键帽用正文字体;加等宽会把键帽推到 70(偏差更大)。

## 3. 真机实证(KaihongOS 6.1.1,OpenHarmony API 23,独立探针 HAP + 像素取证)

探针工程不在仓库里(`.hm-tmp/f28-fontprobe`,bundle `com.hmh.fontprobe28`,已卸载);结论如下,可按 §4 复现。

| 问题 | 结论 | 证据 |
| --- | --- | --- |
| registerFont 支持的格式 | **ttf / woff / woff2 全部生效** | 10W+10 数字 20 字符 12px 宽 185(JB)/系统 mono 145;三格式 ink 逐像素相同(124 034) |
| 可变字体 vs 静态多文件 | **结果逐像素一致**;`fontWeight` 才是选字重的依据(注册 SemiBold 文件但 fontWeight 400 → 渲 400) | 可变 [wght].ttf 与静态 400/500/600/700 ink 124 034 / 148 215 / 169 559 / 189 986 相同 |
| **familySrc 路径写法** | **只有 `resource://RAWFILE/…` 生效**。`/rawfile/…`、`rawfile/…` 不抛错、日志打"registered",但**静默不生效**(渲成系统 sans) | 探针 v8:`/rawfile/` → i10=29 W10=116(= Inter);`resource://RAWFILE/` → i10=73 W10=73(等宽) |
| **fontFamily 写法** | **注册字体只能单名引用**(`'JetBrains Mono'`)。带回落项的字串 `'JetBrains Mono', 'Cascadia Mono', Menlo, monospace` **不命中注册字体**,直接落到系统 sans | 探针 v9:单名 24px 10 字符 = 144(等宽);同字体写字栈 = 116(Inter) |
| 注册时机 | 页面 `aboutToAppear`(UI 上下文内)与 `onWindowStageCreate`(loadContent 前)在本机**都执行**,真正的决定因素是上面两条路径 / 字串规则;放在 `Index.aboutToAppear` 是为了与探针一致、且注册失败时能当场把 `FontStack.mono` 切成 `monospace` 回落 | hilog `HMH Desktop font registered: JetBrains Mono` |
| 字重 | 可变字体 400 / 600 / 700 真实分档 | 24px `WWWWWWWWWW` ink 1 453 / — / 1 987;12px `iiiiiiiiii` 400 = 205,600 = 307 |
| `font.getSystemFontList()` | 本机返回空,不能用来核对注册结果 | — |

### Inter 为什么不随包

探针把 Inter 4.1(`InterVariable.ttf`、静态 400–700、去 GSUB/GPOS、woff2 子集等)全部注册后,与 `fontFamily('system')` 在 12 / 13 / 15 / 17 / 22px × 400 / 500 / 600 / 700 共 18 组**宽度全等**(169 / 171 / 174 / 177 / 183 / 188 / 211 / 239 / 309)、ink 差 < 0.6%、逐字 advance 序列相同 → **KaihongOS 默认西文字体本身就是 Inter**。随包 Inter 没有任何增益,反多 860 KB;`FontStack.sans` 首项保留 `'Inter Variable'`(与 Windows tokens.css 同文,本机落到系统 Inter)。
中文字体两端都是系统字体(Windows 微软雅黑、深开鸿 HarmonyOS Sans),微软雅黑不可随包,已登记为平台差异,不在本棒范围。

## 4. 怎么验证(装机后)

1. `hdc shell hilog -x | grep 'font registered'` → 出现 `HMH Desktop font registered: JetBrains Mono`,且没有 `font register failed`。
2. 进演示模式(`aa start -a EntryAbility -b com.hmh.desktop.ohos --ps hmhDemo 1 --ps hmhWin 1150x680` 冷启 + 同参热启),`node apps/ohos/scripts/parity-dump.mjs main light --shot --solid --open "新会话"`:
   - 工具调用卡 `read_file 1ms` 宽 **174**(Windows 基准 170,±4 内;注册不生效时是 156);
   - 代码块 `export const answer = 42;` ink 宽 **177**(Windows 174),逐字 glyph 起点**等距 7px**(比例字体起点不等距);
   - `node scripts/parity-bounds.mjs --all` → 0 个界面 FAIL(容差 4)。
3. 放大图 `evidence/ohos/v7/v7-fix28-fonts-light.jpeg`(4× 裁切:工具调用卡 / 代码块 / 检查器「runtime 版本」行)。

## 5. 度量对照(12px)

| | 每字符 advance | 依据 |
| --- | --- | --- |
| JetBrains Mono(深开鸿随包) | 7.2(0.6em;真机取整 7) | 探针 v9:24px 10 字符 144 |
| Windows 基准实际等宽 | ≈ 6.7 | 导出:代码块 26 字符 174;工具卡文字合计 ≈ 83 |
| KaihongOS `monospace` 回落 | ≈ 7.3 | 探针 v8:`monospace` i10 = 73 |

两端等宽字体每字符相差约 0.5px,工具调用卡整体差 4px(170 → 174),在 ±4 容差内。
