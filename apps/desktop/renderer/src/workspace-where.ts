/**
 * 工作区菜单里「路径」一栏显示什么(POL2;与深开鸿 DockFiles.whereOfPath 同一条规则,分隔符 / 与 \ 都认)。
 * 整个路径放得下(≤ max 个字符)→ 原样;放不下就只显示所在位置 —— 去掉最后一级目录(那一行左边已经写着名字了)
 * 的上级路径,取「从某个分隔符开始、放得下的最长一段」(整级目录,不从目录名中间断),开头一个省略号,总共不超过 max 个字符;
 * 只有一级目录就超过上限时才按字符硬截。
 * 例:C:/demo → C:/demo;/data/local/home/loc3r-ws → …/local/home;/data/service/…/Documents/loc3-picked → …/Documents。
 * 截断放在文字这一层而不是交给省略号:一列工作区的路径开头都一样,省略号砍的是结尾,砍掉就分不出谁是谁。
 */
const isSeparator = (ch: string): boolean => ch === '/' || ch === '\\';

export function whereOfPath(path: string, max: number = 13): string {
  if (path.length <= max) return path;
  let cut = -1;
  for (let i = path.length - 1; i > 0; i--) {
    const ch = path[i];
    if (ch !== undefined && isSeparator(ch)) {
      cut = i;
      break;
    }
  }
  const parent = cut > 0 ? path.slice(0, cut) : path;
  if (parent.length + 1 <= max) return `…${parent}`;
  // 开头那个分隔符(索引 0)不算:从它开始的整条放不下才走到这里
  for (let i = 1; i < parent.length; i++) {
    const ch = parent[i];
    if (ch !== undefined && isSeparator(ch) && parent.length - i <= max - 1) return `…${parent.slice(i)}`;
  }
  return `…${parent.slice(parent.length - (max - 1))}`;
}

/**
 * 两条路径指不指同一个工作区:不分大小写,/ 与 \ 当同一种分隔符,结尾的分隔符不计 ——
 * 内核存的是规范过的路径(resolve 过),用户在输入框里手输的写法可以不一样。空路径不等于任何路径。
 */
export function sameWorkspacePath(a: string, b: string): boolean {
  if (a === '' || b === '') return false;
  const norm = (p: string): string => p.replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
  return norm(a) === norm(b);
}
