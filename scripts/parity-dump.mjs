/**
 * 双端 1:1 结构导出 + 同尺寸截图(对照表 docs/prompts/parity-matrix-v7.md §3;棒 W-P)。
 * 用法:node scripts/parity-dump.mjs [--surface <s|all>] [--theme <light|dark|all>] [--size 1160x696] [--lang zh|en]
 *                                      [--dev|--packaged] [--out <dir>]
 *   界面清单(all = 全部 29 个):main / title-menu / more-menu / workspace-menu / model-menu / session-menu / composer-menu /
 *     inspector-{overview,files,diff,evidence,logs,remote,repos} / settings-{general,appearance,kernel,approval,providers,about} /
 *     palette / shortcuts / wizard-{welcome,detect,select,install,config,done} / toast
 * 输出:evidence/parity/win-<surface>-<theme>[-en].json(结构:文档顺序 + role + name + bounds)与同名 .png(内容区同尺寸)。
 * 运行在 fake host + 向导构造模式下:数据确定,检测可伪造,安装为模拟进度,不碰磁盘与网络,不花模型额度。
 * 截图为不透明材质档(--material off,默认):两个平台都用各自的不透明回退色,并排时只有界面差异。
 * 取值规则见 apps/desktop/electron/main/parity-schema.ts 头注释。
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runParityDump } from './lib/parity-run.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? '') : fallback;
};
const surface = arg('--surface', 'all');
const theme = arg('--theme', 'all');
const size = arg('--size', '1160x696');
const lang = arg('--lang', 'zh');
const material = arg('--material', 'off');
const out = join(root, arg('--out', 'evidence/parity'));
const layout = process.argv.includes('--packaged') ? 'packaged' : 'dev';

const bad = (msg) => { console.error(`parity-dump: ${msg}`); process.exit(2); };
if (!/^\d+x\d+$/.test(size)) bad(`bad --size ${size} (expect <w>x<h>, e.g. 1160x696)`);
if (theme !== 'light' && theme !== 'dark' && theme !== 'all') bad(`bad --theme ${theme} (light|dark|all)`);
if (lang !== 'zh' && lang !== 'en') bad(`bad --lang ${lang} (zh|en)`);
if (material !== 'off' && material !== 'auto') bad(`bad --material ${material} (off|auto)`);

const code = await runParityDump({ surface, theme, size, lang, out, layout, material, timeoutMs: 30_000 + (theme === 'all' ? 2 : 1) * 120_000 });
process.exit(code);
