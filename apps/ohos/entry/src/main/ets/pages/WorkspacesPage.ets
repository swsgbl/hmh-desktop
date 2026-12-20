/**
 * M-O4 工作区:列表 + 当前标记 + 切换(POST /api/workspaces/use;busy 409 提示)
 */
import { Th } from '../theme/Theme'
import { AppStore } from '../model/AppStore'
import { guardWorkspacesResp } from '../model/Guards'
import { WorkspacesResp, WorkspaceInfo, WsUseReq } from '../model/Types'
import { ApiError, toApiError } from '../net/ApiClient'
import { MotionSpinner } from '../components/MotionSpinner'

@Component
export struct WorkspacesPage {
  @StorageProp('themeRev') themeRev: number = 0   // O2-e: 深色依赖
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @State data: WorkspacesResp = { current: '', items: [] } as WorkspacesResp
  @State loading: boolean = false
  @State errMsg: string = ''
  @State notice: string = ''
  private store: AppStore = AppStore.get()

  aboutToAppear(): void {
    this.refresh()
  }

  build() {
    Column({ space: 12 }) {
      Row({ space: 12 }) {
        Text('工作区')
          .fontSize(22)
          .fontWeight(FontWeight.Bold)
          .layoutWeight(1)
        Button('刷新')
          .fontSize(13)
          .height(36)
          .onClick(() => this.refresh())
      }
      .width('100%')

      if (this.data.current !== '') {
        Text(`当前: ${this.data.current}`)
          .fontSize(14)
          .fontColor(this.tc(Th.c.success))
          .width('100%')
      }
      if (this.notice !== '') {
        Text(this.notice).fontSize(13).fontColor(this.tc(Th.c.brand)).width('100%')
      }
      if (this.errMsg !== '') {
        Text(this.errMsg).fontSize(13).fontColor(this.tc(Th.c.danger)).width('100%')
      }
      if (this.loading) {
        MotionSpinner({ side: 28 })
      }

      Scroll() {
        Column({ space: 10 }) {
          ForEach(this.data.items, (w: WorkspaceInfo) => {
            Column({ space: 4 }) {
              Row({ space: 8 }) {
                Text(w.name)
                  .fontSize(15)
                  .fontWeight(FontWeight.Medium)
                  .layoutWeight(1)
                if (w.id === this.data.current) {
                  Text('● 当前')
                    .fontSize(12)
                    .fontColor(this.tc(Th.c.success))
                } else {
                  Button('切换')
                    .fontSize(12)
                    .height(32)
                    .onClick(() => this.doUse(w.id))
                }
              }
              .width('100%')
              Text(w.path)
                .fontSize(11)
                .fontColor(this.tc(Th.c.text3))
                .width('100%')
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .padding(12)
            .backgroundColor(this.tc(Th.c.l1))
            .borderRadius(12)
            .width('100%')
          }, (w: WorkspaceInfo) => w.id)
        }
        .width('100%')
      }
      .layoutWeight(1)
      .width('100%')
    }
    .opacity(this.themeRev >= 0 ? 1 : 1)   // O2-e: 主题依赖(themeRev 变 → 重绘 Th.c.*)
    .padding(16)
    .width('100%')
    .height('100%')
  }

  private async refresh(): Promise<void> {
    this.loading = true
    this.errMsg = ''
    this.notice = ''
    try {
      const resp = await this.store.api().getJson<Object>('/api/workspaces')
      this.data = guardWorkspacesResp(resp)
    } catch (e) {
      this.errMsg = this.errText(e)
    }
    this.loading = false
  }

  private async doUse(id: string): Promise<void> {
    this.notice = ''
    this.errMsg = ''
    try {
      const req: WsUseReq = { id: id }
      const resp = await this.store.api().postJson<Object>('/api/workspaces/use', req)
      this.data = guardWorkspacesResp(resp)
      this.notice = `已切换到 ${id}`
    } catch (e) {
      const err = e instanceof ApiError ? e as ApiError : toApiError(e)
      if (err.status === 409) {
        this.errMsg = '有任务运行中,不能切换工作区(409)'
      } else {
        this.errMsg = this.errText(e)
      }
    }
  }

  private errText(e: object): string {
    const err = e instanceof ApiError ? e as ApiError : toApiError(e)
    if (err.code === 'auth-required') {
      return '令牌无效 (403),请到设置页核对'
    }
    if (err.status === 0) {
      return '网络不可达,检查服务器地址'
    }
    return `HTTP ${err.status}: ${err.message}`
  }
}
