/**
 * v7 O3-5 · D7 远程页签(Windows Inspector.tsx RemotePane L273-309 + panels.css .remote-actions 1:1; 平台差异 D-4)
 *   组「手机远程控制」:
 *     host 状态: w === null → 加载中… / up → 运行中(vX) / 否则 已停止
 *     手机地址: up 时 URL(mono 可复制 → CopyValue, Windows MonoValue)
 *     按钮行位置(.remote-actions: padding 6 10 6 12, 行高 40) → **说明行**(平台差异 D-10, 对照表 §2):
 *       「启动 / 停止远程访问,请在运行内核的电脑上操作」(callout 12 label2 单行)
 *   **没有「开机自启」行与自启按钮**(对照表 D-4: 深开鸿无 Electron main, 无登录自启守护)
 *   note 4 条文案与 Windows 相同(remoteSteps / remoteAutostartHint / remoteStopNote / remoteSecurityNote)
 *
 *   数据源(设备侧无 main 合成 remoteWebStatus, 等价合成):
 *     up      = hostReady(内核在线即 web 服务在跑; 深开鸿本身就是经 http://<kernel>:7788 连的)
 *     version = st.daemonVersion
 *     lanIp / port = GET /api/remote-info(routes/remote.ts L70 {lanIp, token, exposure, port})
 *   POST /api/tunnel/toggle(remote.ts L113)仅 loopback+lan 可调(否则 403 desktop only)且会改全局 config → 本平台不打。
 *   Windows 的 start/stop 经本机 IPC 启停同一台电脑上的 Web 服务; 深开鸿应用只是远程客户端, 服务一停自己也断线,
 *   内核也没有给远程客户端的启停接口 → 点了只刷新的按钮不留(FIX-5), 换成说明行。
 */
import { hilog } from '@kit.PerformanceAnalysisKit'
import { AppStore } from '../model/AppStore'
import { t } from '../model/I18n'
import { Th, Metrics } from '../theme/Theme'
import { RemoteInfo } from '../model/Types'
import { parseRemoteInfo, remoteUrl, remoteRunningText } from '../model/DockBiz'
import { GroupCell, GroupHeading, GroupHairline, KvRow, CopyValue } from '../components/GroupCell'

@Component
export struct RemotePane {
  @Prop hostReady: boolean = false
  @Prop version: string = ''
  @Prop @Watch('onRev') rev: number = 0
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('localeRev') localeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private store: AppStore = AppStore.get()
  @State info: RemoteInfo | null = null

  /** O3-12 K: 方法出口读 this.localeRev → 登记依赖(此前读 store.locale 非响应式, 切语言后检查器残留) */
  private L(key: string): string {
    const lc = this.localeRev >= 0 ? (AppStorage.get<string>('locale') ?? this.store.locale) : this.store.locale
    return t(key, lc === 'en' ? 'en' : 'zh')
  }

  aboutToAppear(): void {
    this.load()
  }

  onRev(): void {
    this.load()   // Windows: 切到远程页签每次都刷(L931-933)
  }

  private async load(): Promise<void> {
    if (!this.hostReady) {
      return
    }
    try {
      const resp = await this.store.api().getJson<Object>('/api/remote-info')
      const r = parseRemoteInfo(resp as Object)
      if (r !== null) {
        this.info = r
      } else if (this.info === null) {
        // 内核在线但 remote-info 形状不对: 仍算 up(连得上), 地址显示 host 占位
        const d: RemoteInfo = { lanIp: '', port: 0, exposure: '', token: '' } as RemoteInfo
        this.info = d
      }
    } catch (e) {
      hilog.info(0xD002200, 'hmh', 'RemotePane.load failed: %{public}s', (e as Error).message)
      if (this.info === null) {
        const d: RemoteInfo = { lanIp: '', port: 0, exposure: '', token: '' } as RemoteInfo
        this.info = d
      }
    }
  }

  /** up = 内核在线 且 remote-info 已到(w === null 对应 Windows「加载中…」) */
  private isUp(): boolean {
    return this.hostReady && this.info !== null
  }

  private lanIp(): string {
    return this.info !== null && this.info !== undefined && typeof this.info.lanIp === 'string' ? this.info.lanIp : ''
  }

  private port(): number {
    return this.info !== null && this.info !== undefined && typeof this.info.port === 'number' ? this.info.port : 0
  }

  private hostText(): string {
    if (this.info === null) {
      return this.L('dock.loading')
    }
    if (!this.hostReady) {
      return this.L('dock.remoteStopped')
    }
    return remoteRunningText(this.L('dock.remoteRunning'), this.L('dock.remoteRunningV'), this.version)
  }

  private urlText(): string {
    const u = remoteUrl(this.lanIp(), this.port(), this.isUp())
    return u === 'http://127.0.0.1:0' ? '' : u   // port 0 = 未拿到, 不显示假地址
  }

  // ================= 说明行(.remote-actions 同几何: padding 6 10 6 12, 行高 40; 平台差异 D-10) =================
  // Windows 此处是「启动 / 停止」按钮 + 自启 ghost 钮; 本平台内核在电脑上、无远程启停接口 → 不留点了没用的按钮。
  @Builder
  hintRow() {
    Row() {
      Text(this.L('dock.remoteControlHint'))
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .maxLines(2)
        .lineHeight(Metrics.calloutLH)
    }
    .width('100%')
    .constraintSize({ minHeight: 40 })
    .padding({ left: 12, right: 10, top: 6, bottom: 6 })
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  cellBody() {
    Column({ space: 0 }) {
      KvRow({ k: this.L('dock.hostState'), v: this.hostText(), mono: false })
      if (this.urlText() !== '') {
        GroupHairline()
        Row({ space: 8 }) {
          Text(this.L('dock.remoteLanUrl'))
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.label2))
            .maxLines(1)
            .flexShrink(0)
          Blank()
          CopyValue({ text: this.urlText() })
        }
        .width('100%')
        .constraintSize({ minHeight: 30 })
        .padding({ left: 12, right: 10, top: 4, bottom: 4 })
        .alignItems(VerticalAlign.Center)
        .opacity(this.themeRev >= 0 ? 1 : 1)
      }
      this.hintRow()
    }
    .width('100%')
  }

  build() {
    Column({ space: 14 }) {
      Column({ space: 6 }) {
        GroupHeading({ text: this.L('dock.remoteTitle') })
        GroupCell({ content: () => { this.cellBody() } })
      }
      .width('100%')
      .flexShrink(0)
      Text(this.L('dock.remoteSteps'))
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .lineHeight(18)
        .width('100%')
        .padding({ left: 4, right: 4 })
      Text(this.L('dock.remoteAutostartHint'))
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .lineHeight(18)
        .width('100%')
        .padding({ left: 4, right: 4 })
      Text(this.L('dock.remoteStopNote'))
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .lineHeight(18)
        .width('100%')
        .padding({ left: 4, right: 4 })
      Text(this.L('dock.remoteSecurityNote'))
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .lineHeight(18)
        .width('100%')
        .padding({ left: 4, right: 4 })
    }
    .width('100%')
    .opacity(this.themeRev >= 0 ? 1 : 1)
  }
}
