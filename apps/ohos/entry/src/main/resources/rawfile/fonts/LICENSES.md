# 随包字体许可证

深开鸿版(`apps/ohos`)随包的字体文件与许可证。全部本地打包,运行时不从网络加载任何字体。
西文界面字体 Inter **不随包**(KaihongOS 系统西文字体本身就是 Inter,见 `apps/ohos/docs/FONTS.md` §3);中文字体两端均为系统字体。

## JetBrains Mono

- 名称:JetBrains Mono(可变字体,weight 轴 100–800)
- 版本:**2.304**(2023-01)
- 文件:`JetBrainsMono-Variable.ttf`(303 144 B;Release 包内 `fonts/variable/JetBrainsMono[wght].ttf`,原样改名)
- 来源:GitHub Release <https://github.com/JetBrains/JetBrainsMono/releases/tag/v2.304>(`JetBrainsMono-2.304.zip`)
  - 许可证全文:同 zip 根目录 `OFL.txt` → `JetBrainsMono-OFL.txt`
  - 作者清单:同 zip 根目录 `AUTHORS.txt` → `JetBrainsMono-AUTHORS.txt`
- 许可证:**SIL Open Font License, Version 1.1**(<https://openfontlicense.org>);Copyright 2020 The JetBrains Mono Project Authors
- 用途:代码块、行内代码、工具名、工具状态 / 参数 / 输出等所有等宽处(`FontStack.mono`),与 Windows 基准 `--hmh-font-mono` 同为 OFL-1.1 等宽字体,12px advance 0.6em
- 完整性:文件未修改(未子集化、未改字形),仅改文件名

## 校验

| 文件 | 大小(B) |
| --- | --- |
| `JetBrainsMono-Variable.ttf` | 303 144 |
| `JetBrainsMono-OFL.txt` | 4 399 |
| `JetBrainsMono-AUTHORS.txt` | 350 |
