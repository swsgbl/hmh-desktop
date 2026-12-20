/**
 * v7 O3-10 E10「有新内容」(基准 W3 15f63cf ChatStream.tsx + stream.css L115-124):
 *   .stream-unread: absolute 底部居中(bottom 12), h28, pad 0 12 0 10, gap 5, r-full, glass-float + shadow-md,
 *   callout medium label 色; chevron-down 12 + 「有新内容」; 点击 → scrollEdge(Bottom) + unread=false。
 *   触发(Windows ChatStream): 用户上滚(离底 > BOTTOM_SLACK 40)后新内容到达 → unread=true; 贴底时置 false。
 *   悬停 accent-text(本平台 hover 不可靠, 保留 onHover)。
 *   禁 .overlay(): 放在 WorkspacePane 的 Stack 里(Scroll + 此胶囊)。
 */
import { Th, Metrics, Motion } from '../../theme/Theme'
import { LucideIcon } from '../LucideIcon'
import { t } from '../../model/I18n'

@Component
export struct StreamUnread {
  @Prop visible: boolean = false
  @Prop locale: string = 'zh'
  onTap: () => void = () => {}
  @State hover: boolean = false
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('transRev') transRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  build() {
    if (this.visible) {
      Row({ space: 5 }) {
        LucideIcon({ name: 'chevron-down', side: 12, color: this.tc(this.hover ? Th.c.accentText : Th.c.label) })
        Text(this.locale === 'en' ? t('stream.newContent', 'en') : t('stream.newContent', 'zh'))
          .fontSize(Metrics.fontCallout)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.tc(this.hover ? Th.c.accentText : Th.c.label))
      }
      .height(28)
      .padding({ left: 10, right: 12 })
      .borderRadius(Metrics.radiusFull)
      .backgroundColor(this.tc(Th.glass(false)))
      .border({ width: 0.5, color: this.tc(Th.c.separator) })
      .shadow({ radius: 12, color: '#22000000', offsetX: 0, offsetY: 4 } as ShadowOptions)
      .alignItems(VerticalAlign.Center)
      .onClick(() => this.onTap())
      .onHover((h: boolean) => {
        this.hover = h
      })
      .transition(TransitionEffect.OPACITY.animation({ duration: Th.dur(Motion.base), curve: Motion.easeOut }))
    }
  }
}
