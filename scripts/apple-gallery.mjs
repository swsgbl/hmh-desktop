/**
 * 证据图库(任务书 W3-5;蓝本 §12):1440×900 下浅/深 × 中/英 四组,输出到 evidence/apple-design/gallery/。
 * 用法:node scripts/apple-gallery.mjs [--lang zh|en] [--theme light|dark] [--dev|--packaged] [--skip-material] [--material auto] [--out <dir>]
 * 每组 = 主界面(用户气泡 / 工具行 / 回答 / 回合汇总)+ 空状态 + 输入区拖放态 + 审批卡 + 820 窄窗抽屉 + 窗口失焦态;
 * 其余界面(菜单 / 检查器 7 页签 / 设置 6 页签 / 命令面板 / 快捷键 / 向导 6 步 / Toast)由 node scripts/parity-dump.mjs 出图。
 * 每张图都配一份结构 JSON(同一套导出器);每组结束做一次空闲性能采样(无任务运行时的常驻动画 + 10 秒 CPU)。
 * 最后重跑材质开 / 关对比(evidence/apple-design/material/,桌面级截图);--skip-material 跳过。
 * 全程 fake host + 向导构造模式,不碰磁盘与网络,不花模型额度。
 */
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runParityDump } from './lib/parity-run.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? '') : '';
};
const onlyLang = arg('--lang');
const onlyTheme = arg('--theme');
const layout = process.argv.includes('--packaged') ? 'packaged' : 'dev';
const langs = onlyLang === 'en' ? ['en'] : onlyLang === 'zh' ? ['zh'] : ['zh', 'en'];
const themes = onlyTheme === 'light' ? ['light'] : onlyTheme === 'dark' ? ['dark'] : ['light', 'dark'];
const outIdx = process.argv.indexOf('--out');
const out = outIdx >= 0 ? join(root, process.argv[outIdx + 1] ?? '') : join(root, 'evidence', 'apple-design', 'gallery');
// 截图默认用不透明材质档(glass 区不带 alpha);--material auto = 默认运行档位(acrylic),用于在真实档位下做空闲采样
const material = arg('--material') === 'auto' ? 'auto' : 'off';
const SURFACES = 'main,gallery-approval,gallery-empty,gallery-drop,gallery-narrow-820,gallery-unfocused';

const runs = [];
for (const lang of langs) {
  for (const theme of themes) {
    console.log(`GALLERY run lang=${lang} theme=${theme} material=${material}`);
    runs.push([`${lang}/${theme}`, await runParityDump({ surface: SURFACES, theme, size: '1440x900', lang, out, layout, gallery: true, material, timeoutMs: 180_000 })]);
  }
}
const withMaterial = !process.argv.includes('--skip-material');
let materialOk = true;
if (withMaterial) {
  const m = spawnSync(process.execPath, [join(root, 'scripts', 'material-shots.mjs')], { cwd: root, encoding: 'utf8' });
  const lines = (m.stdout ?? '').split(/\r?\n/).filter((l) => l.includes('MATERIAL-SHOTS SUMMARY'));
  console.log(lines.join('\n') || `material-shots exit=${m.status} (no summary line)`);
  materialOk = m.status === 0;
}
const failed = runs.filter(([, code]) => code !== 0);
const total = runs.length + (withMaterial ? 1 : 0);
const passed = runs.length - failed.length + (withMaterial && materialOk ? 1 : 0);
console.log(`GALLERY SUMMARY pass=${passed}/${total} out=${out}${withMaterial ? '' : ' (material skipped)'}${failed.length > 0 ? ` failed=${failed.map(([k]) => k).join(',')}` : ''}${!materialOk ? ' material=FAILED' : ''}`);
process.exit(failed.length === 0 && materialOk ? 0 : 1);
