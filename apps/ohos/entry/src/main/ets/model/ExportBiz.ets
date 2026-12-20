/**
 * v7 O3-11 导出 Markdown(Windows 基准 App.tsx L356-362 exportSession + main L1131-1144):
 *   GET /api/sessions/<id>/export.md(运行时已生成全文, 前端不重拼)
 *   → 系统保存对话框(DocumentViewPicker.save, newFileNames=[hmh-<sid>.md]; Windows showSaveDialog defaultPath 同名)
 *   → 写文件 → Toast「已导出:{path}」; 取消静默; 失败 Toast「导出失败:{e}」
 *   不可用退路(选择器不可用/保存返回空/写失败): 写应用沙箱 exports/hmh-<sid>.md + Toast 完整路径。
 *
 * 纯函数 exportFileName / exportToastText / exportFallbackPath 与 tests/export-biz.ts 同构(单测锁定)。
 * 三个入口(侧栏行下载钮 / 行右键菜单 / 工具栏文档菜单)都走 exportSessionMarkdown。
 */
import { picker } from '@kit.CoreFileKit'
import { fileIo } from '@kit.CoreFileKit'
import { AppStore } from './AppStore'
import { toast } from '../components/Toast'
import { t } from './I18n'
import { WinEnv } from './WinEnv'
import { hilog } from '@kit.PerformanceAnalysisKit'

const TAG = 'HMH-EXPORT'

/** Windows showSaveDialog defaultPath `hmh-<sid>.md` */
export function exportFileName(sid: string): string {
  const s = typeof sid === 'string' ? sid : ''
  const safe = s.replace(/[^A-Za-z0-9._-]/g, '_')
  return 'hmh-' + safe + '.md'
}

/** Toast 文案: 成功「已导出:{path}」/ 失败「导出失败:{e}」(Windows sidebar.exported / exportFailed 原文) */
export function exportToastText(ok: boolean, pathOrErr: string, locale: string): string {
  const loc = locale === 'en' ? 'en' : 'zh'
  if (ok) {
    return t('side.exported', loc).replace('{path}', pathOrErr)
  }
  return t('side.exportFailed', loc).replace('{e}', pathOrErr)
}

/** 退路路径: 沙箱 filesDir/exports/<文件名>(exportDir 由调用方传入) */
export function exportFallbackPath(filesDir: string, fileName: string): string {
  const dir = typeof filesDir === 'string' ? filesDir : ''
  const sep = dir.endsWith('/') ? '' : '/'
  return dir + sep + 'exports' + '/' + fileName
}

/** 沙箱内写文件(建目录 + 覆盖写); 返回实际路径 */
export function writeSandboxFile(filesDir: string, fileName: string, text: string): string {
  const p = exportFallbackPath(filesDir, fileName)
  const dir = p.substring(0, p.lastIndexOf('/'))
  if (!fileIo.accessSync(dir)) {
    fileIo.mkdirSync(dir, true)
  }
  const f = fileIo.openSync(p, fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC)
  fileIo.writeSync(f.fd, text)
  fileIo.closeSync(f)
  return p
}

/**
 * 导出会话为 Markdown。返回 Toast 用的(已)结果, 由调用方 showToast。
 * picker 抛错 / 返回空 URI / 写失败 → 退路沙箱 exports/ + Toast 完整路径; 连退路也失败 → Toast「导出失败:{e}」。
 */
export async function exportSessionMarkdown(store: AppStore, sid: string, locale: string): Promise<void> {
  const loc = locale === 'en' ? 'en' : 'zh'
  const say = (ok: boolean, s: string): void => {
    toast(exportToastText(ok, s, loc), ok ? 'success' : 'error')
  }
  if (sid === '') {
    say(false, 'no session')
    return
  }
  let md = ''
  try {
    md = await store.api().getText('/api/sessions/' + encodeURIComponent(sid) + '/export.md')
  } catch (e) {
    say(false, errText(e))
    return
  }
  const name = exportFileName(sid)
  // 首选: 系统保存对话框(picker SAVE 模式, 免权限)。
  //   用户取消 = 返回空数组(Windows canceled 静默); 选择器抛错(本系统无该能力)= 退路沙箱。
  hilog.info(0, TAG, 'md %{public}d bytes, file=%{public}s', md.length, name)
  let pickerBroken = false
  const ctx = WinEnv.ctx
  if (ctx !== null) {
  try {
    const docPicker = new picker.DocumentViewPicker(ctx)
    const uris = await docPicker.save({
      newFileNames: [name],
      fileSuffixChoices: ['文档(.md)'],
    } as picker.DocumentSaveOptions)
    hilog.info(0, TAG, 'picker returned %{public}d uris', Array.isArray(uris) ? uris.length : -1)
    if (!Array.isArray(uris) || uris.length === 0 || typeof uris[0] !== 'string' || uris[0] === '') {
      return   // 用户取消: 静默
    }
    hilog.info(0, TAG, 'save uri=%{public}s', uris[0])
    try {
      const f = fileIo.openSync(uris[0], fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC)
      fileIo.writeSync(f.fd, md)
      fileIo.closeSync(f)
      hilog.info(0, TAG, 'written ok %{public}d bytes', md.length)
      say(true, decodeURIComponent(uris[0]))
      return
    } catch (we) {
      hilog.error(0, TAG, 'write failed %{public}s', JSON.stringify(we))
      // 写 picker URI 失败 → 退路
    }
  } catch (e) {
    pickerBroken = true
    hilog.error(0, TAG, 'picker threw %{public}s', JSON.stringify(e))
  }
  }
  // 退路: 沙箱 exports/(选择器不可用 / 写失败)
  try {
    const filesDir = ctx === null ? '' : ctx.filesDir
    if (filesDir === '') {
      say(false, pickerBroken ? errText(null) : 'no filesDir')
      return
    }
    const p = writeSandboxFile(filesDir, name, md)
    hilog.info(0, TAG, 'fallback sandbox %{public}s', p)
    say(true, p)
  } catch (e2) {
    hilog.error(0, TAG, 'fallback failed %{public}s', JSON.stringify(e2))
    say(false, errText(e2))
  }
}

function errText(e: object | null): string {
  if (e === null) {
    return 'picker unavailable'
  }
  const r = e as Record<string, Object>
  const m = r['message']
  return typeof m === 'string' ? m : 'error'
}
