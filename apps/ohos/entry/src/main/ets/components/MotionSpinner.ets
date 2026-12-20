/**
 * HIG B-4: 动效降级包装 spinner —— Th.reduceMotion(应用内"减弱动效"开关,
 * 鸿蒙无系统级等价物)开启时渲染静态占位,替代 LoadingProgress 旋转动画。
 * motionRev 经 AppStorage 驱动 @StorageProp 即时刷新。
 */
import { Th } from '../theme/Theme'

@Component
export struct MotionSpinner {
  @StorageProp('themeRev') themeRev: number = 0   // O2-e: 深色依赖(未传色时取 this.tc(Th.c.accent) 须随主题重绘)
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @StorageProp('motionRev') motionRev: number = 0
  side: number = 20
  color: ResourceColor = ''   // 空 = this.tc(Th.c.accent)(未传色时随主题)

  build() {
    if (this.themeRev >= 0 && Th.reduceMotion) {   // O2-e: 读 themeRev 建立主题依赖
      // 静态:空心圆点(无动画)
      Circle({ width: this.side * 0.6, height: this.side * 0.6 })
        .fill(Color.Transparent)
        .stroke(this.color === '' ? this.tc(Th.c.accent) : this.color)
        .strokeWidth(1.5)
    } else {
      LoadingProgress().width(this.side).height(this.side).color(this.color === '' ? this.tc(Th.c.accent) : this.color)
    }
  }
}
