/**
 * is-main.mjs — 「本模块是不是被 node 直接当命令行跑」的跨平台判定。纯函数、零依赖。
 *
 * 用法(脚本文件末尾): if (isMain(process.argv[1], import.meta.url)) { …主流程… }
 *
 * 规则: argv1(process.argv[1], 主脚本路径)与 moduleUrl(import.meta.url)指向同一个文件 → true, 否则 false。
 * - 比的是 file URL: argv1 转成 file URL 后与 moduleUrl 比, 转换用的就是 Node 给 import.meta.url 用的 pathToFileURL,
 *   所以盘符 / 分隔符 / 百分号编码都与 Node 一致。
 * - 以单个 '/' 开头的 argv1 是 POSIX 绝对路径, 与主机平台无关, 在 Windows 上也算得出 file:///data/…。
 *   不能直接交给 pathToFileURL: 它内部先 path.resolve(), Windows 上会给这种路径添上当前盘符
 *   ('/data/x.mjs' → file:///G:/data/x.mjs); 所以先挂一个占位盘符、转完再切掉, 结果不随 cwd 变。
 * - 以 '//' 开头的不算 POSIX 绝对路径(UNC 的正斜杠写法), 与其余形状(Windows 的 'G:\x\y.mjs'、'\\server\share\x.mjs')
 *   一样交给 pathToFileURL 按主机平台自己的规则转。
 * - 相对路径('./x.mjs')由 pathToFileURL 按**当前工作目录**补成绝对路径再比, 与 Node 启动时补全主脚本路径的做法一致;
 *   所以只有 moduleUrl 正好指向 <cwd>/x.mjs 时才是 true。
 * - argv1 不是字符串(例如 `node -e` / `node -` 时 argv[1] 是 undefined)→ false。
 */
import { pathToFileURL } from 'node:url';

const POSIX_ABSOLUTE = /^\/(?!\/)/;
const PLACEHOLDER_DRIVE = 'X:';

function scriptUrl(argv1) {
  if (process.platform !== 'win32' || !POSIX_ABSOLUTE.test(argv1)) return pathToFileURL(argv1).href;
  const url = pathToFileURL(PLACEHOLDER_DRIVE + argv1);
  url.pathname = url.pathname.slice(PLACEHOLDER_DRIVE.length + 1);
  return url.href;
}

export function isMain(argv1, moduleUrl) {
  if (typeof argv1 !== 'string') return false;
  return scriptUrl(argv1) === moduleUrl;
}
