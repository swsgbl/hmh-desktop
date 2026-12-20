/**
 * v7 O3-5 · D8 仓库页签(对照表 D-5 平台差异: 说明性空状态, 不是「无数据」)
 *   Windows 是 gh / ag 仓库列表 / PR / issue 操作, 深开鸿没有这两个可执行文件 →
 *   保留页签, 内容 = git-fork 图标 + 「仓库功能需要电脑端的 gh / ag 命令行」+「请在 Windows 版的检查器里使用」+ 次要说明。
 *   样式沿用蓝本空态: 居中列, 图标 28 label3, 标题 body semibold label, 正文 callout label2。
 */
import { AppStore } from '../model/AppStore'
import { t } from '../model/I18n'
import { Th, Metrics } from '../theme/Theme'
import { LucideIcon } from '../components/LucideIcon'

@Component
export struct RepoPane {
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('localeRev') localeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private store: AppStore = AppStore.get()

  /** O3-12 K: 方法出口读 this.localeRev → 登记依赖(此前读 store.locale 非响应式, 切语言后检查器残留) */
  private L(key: string): string {
    const lc = this.localeRev >= 0 ? (AppStorage.get<string>('locale') ?? this.store.locale) : this.store.locale
    return t(key, lc === 'en' ? 'en' : 'zh')
  }

  build() {
    Column({ space: 8 }) {
      LucideIcon({ name: 'git-fork', side: 28, color: this.tc(Th.c.label3) })
      Text(this.L('dock.repoEmptyTitle'))
        .fontSize(Metrics.fontBody)
        .fontWeight(600)
        .fontColor(this.tc(Th.c.label))
        .textAlign(TextAlign.Center)
      Text(this.L('dock.repoEmptyBody'))
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .textAlign(TextAlign.Center)
      Text(this.L('dock.repoEmptyNote'))
        .fontSize(Metrics.fontFootnote)
        .fontColor(this.tc(Th.c.label3))
        .lineHeight(16)
        .textAlign(TextAlign.Center)
        .width('100%')
    }
    .width('100%')
    .padding({ left: 24, right: 24, top: 36, bottom: 24 })
    .alignItems(HorizontalAlign.Center)
    .opacity(this.themeRev >= 0 ? 1 : 1)
  }
}
