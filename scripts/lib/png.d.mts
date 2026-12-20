/** png.mjs 的类型声明(主进程取证钩子经 esbuild 打包引用;源文件是纯 JS)。 */
export interface DecodedPng {
  width: number;
  height: number;
  /** RGBA,每像素 4 字节。 */
  data: Uint8Array;
}
export declare function decodePng(buf: Uint8Array): DecodedPng;
export declare function encodePng(width: number, height: number, rgba: Uint8Array): Buffer;
