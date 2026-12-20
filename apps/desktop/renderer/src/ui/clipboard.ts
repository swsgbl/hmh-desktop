/** 写入系统剪贴板;返回是否成功(无剪贴板权限 / 非安全上下文时为 false)。 */
export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard.writeText(text).then(() => true, () => false);
}
