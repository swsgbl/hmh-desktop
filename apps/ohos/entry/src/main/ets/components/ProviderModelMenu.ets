/**
 * 配置模型服务里的「模型」下拉(LOC-F3m, 2026-12-13)—— 画在本页根层(Index.ets)。表单在设置页的滚动区里、在向导的卡片里,
 *   菜单画在表单自己身上会被裁;所以照输入区「+」菜单的先例挪到根层(AppStorage pvMenuOpen / pvMenuBox / pvMenuItems)。
 *   菜单本体还是 AppMenu:外观、键盘导航、勾, 与其它菜单同一份。定位与滚动的算法在 model/ProviderSetupView.ets(有单测)。
 * 长列表(Windows ui.css L11 .menu overflow-y auto + Menu.tsx L195 maxHeight):AppMenu 自己不滚动, 所以自然高度超过上限时
 *   把它放进一个限高的 Scroll;高度上限与位置由表单算好传进来。
 * 键盘(Windows Menu.tsx 的 scrollIntoView nearest):光标移出视野就滚回来 —— AppMenu 光标一动就写 AppStorage pvMenuCursor, 这里跟着滚。
 */
import { Metrics } from '../theme/Theme'
import { AppMenu, MenuItem } from './Menu'
import { ModelMenuBox, modelMenuScroll } from '../model/ProviderSetupView'

@Component
export struct ProviderModelMenu {
  @Prop items: MenuItem[] = []
  /** 打开的那一刻定下来的位置与高度 */
  @Prop box: ModelMenuBox = new ModelMenuBox()
  @Prop menuW: number = 200
  /** AppMenu 的光标到了第几项(-1 = 还没有);跟着它把光标行滚进视野 */
  @StorageProp('pvMenuCursor') @Watch('onCursor') cursor: number = -1
  private scroller: Scroller = new Scroller()
  onClose: () => void = () => {}

  private onCursor(): void {
    if (this.cursor < 0 || this.box.maxH <= 0 || this.box.naturalH <= this.box.maxH) {
      return
    }
    const y = this.scroller.currentOffset().yOffset
    const to = modelMenuScroll(this.cursor, this.box.maxH, y)
    if (to !== y) {
      this.scroller.scrollTo({ xOffset: 0, yOffset: to })
    }
  }

  build() {
    if (this.box.maxH > 0 && this.box.naturalH > this.box.maxH) {
      Scroll(this.scroller) {
        AppMenu({
          items: this.items, signalKey: 'pvMenuPick', menuW: this.menuW, cursorKey: 'pvMenuCursor',
          startAtFirst: this.box.startAtFirst, focusId: 'mk-pv-model', returnFocusId: 'pv-model', onClose: () => { this.onClose() }
        })
      }
        .width(this.menuW)
        .constraintSize({ maxHeight: this.box.maxH })
        .scrollable(ScrollDirection.Vertical)
        .scrollBar(BarState.Auto)
        .edgeEffect(EdgeEffect.None)
        .align(Alignment.TopStart)
        .borderRadius(Metrics.menuRadius)
        .shadow({ radius: 20, color: '#14000000', offsetY: 8 })   // 菜单自己的投影被滚动容器裁掉, 由容器来画(同 AppMenu 那一层)
        .id('p-menu-provider-model')
    } else {
      AppMenu({
        items: this.items, signalKey: 'pvMenuPick', menuW: this.menuW, cursorKey: 'pvMenuCursor',
        startAtFirst: this.box.startAtFirst, focusId: 'mk-pv-model', returnFocusId: 'pv-model', onClose: () => { this.onClose() }
      })
        .id('p-menu-provider-model')
    }
  }
}
