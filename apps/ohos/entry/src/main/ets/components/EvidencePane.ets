/**
 * v7 O3-5 · D5 证据页签(Windows Inspector.tsx EvidencePane L234-253 1:1)
 *   组「认知数据」8 行: 记忆层 / 记忆条目 / 轨迹数 / 审计事件 / 世界模型版本 / WM Brier / 校准预测数 / 校准可靠性
 *   值 = num(pick(o, path)): 只有 typeof number && isFinite 才显示, 否则「无数据」—— 不假填 0(Windows L100)
 *   c === null → 全部「加载中…」
 *   note = dock.evidenceNote 原文
 *   数据源: GET /api/cognitive(App.tsx L918-922); 加载时机 = Windows L934-937: 切到页签 且 cog === null 且 host ready(仅首次)
 *   平台坑: 认知数据是任意 JSON → 以 Record<string, Object> 持有, 取值走 pickCog 逐层守卫; 颜色一律走 tc()。
 */
import { hilog } from '@kit.PerformanceAnalysisKit'
import { AppStore } from '../model/AppStore'
import { t } from '../model/I18n'
import { Th, Metrics } from '../theme/Theme'
import { GroupCell, GroupHeading, GroupHairline, KvRow } from '../components/GroupCell'
import { evidenceNum, pickCog } from '../model/DockBiz'

/** 8 行定义(Windows L239-246 顺序): 键 i18n → 取值路径 */
class CogRowDef {
  key: string = ''
  path: string[] = []
}

function cogRows(): CogRowDef[] {
  const raw: string[][] = [
    ['dock.memoryLayers', 'memory', 'layers'],
    ['dock.memoryEntries', 'memory', 'entries'],
    ['dock.trajectories', 'trajectories'],
    ['dock.auditEvents', 'auditEvents'],
    ['dock.worldModelVer', 'worldModel', 'version'],
    ['dock.wmBrier', 'worldModel', 'brier'],
    ['dock.calibPreds', 'calibration', 'predictions'],
    ['dock.calibReli', 'calibration', 'reliability']
  ]
  const out: CogRowDef[] = []
  for (let i = 0; i < raw.length; i++) {
    const d = new CogRowDef()
    d.key = raw[i][0]
    d.path = raw[i].slice(1)
    out.push(d)
  }
  return out
}

@Component
export struct EvidencePane {
  @Prop hostReady: boolean = false
  @Prop @Watch('onRev') rev: number = 0
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('localeRev') localeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private store: AppStore = AppStore.get()
  @State loaded: boolean = false
  @State cog: Record<string, Object> | null = null
  private rowsDef: CogRowDef[] = cogRows()

  /** O3-12 K: 方法出口读 this.localeRev → 登记依赖(此前读 store.locale 非响应式, 切语言后检查器残留) */
  private L(key: string): string {
    const lc = this.localeRev >= 0 ? (AppStorage.get<string>('locale') ?? this.store.locale) : this.store.locale
    return t(key, lc === 'en' ? 'en' : 'zh')
  }

  aboutToAppear(): void {
    this.ensureLoaded()
  }

  onRev(): void {
    this.ensureLoaded()
  }

  /** Windows L934-937: 仅 cog === null 时加载(切走再切回不重拉) */
  private ensureLoaded(): void {
    if (!this.hostReady || this.loaded) {
      return
    }
    this.load()
  }

  private async load(): Promise<void> {
    try {
      const resp = await this.store.api().getJson<Object>('/api/cognitive')
      if (typeof resp === 'object' && resp !== null && !Array.isArray(resp)) {
        this.cog = resp as Record<string, Object>
      } else {
        this.cog = {} as Record<string, Object>   // 形状不对 → 8 行全「无数据」, 不假填
      }
    } catch (e) {
      hilog.info(0xD002200, 'hmh', 'EvidencePane.load failed: %{public}s', (e as Error).message)
      this.cog = {} as Record<string, Object>
    }
    this.loaded = true
  }

  private rowValue(d: CogRowDef): string {
    if (this.cog === null || this.cog === undefined) {
      return this.L('dock.loading')
    }
    return evidenceNum(pickCog(this.cog as Object, d.path), this.L('dock.noData'))
  }

  build() {
    Column({ space: 14 }) {
      Column({ space: 6 }) {
        GroupHeading({ text: this.L('dock.groupMemory') })
        GroupCell({ content: () => { this.cellBody() } })
      }
      .width('100%')
      .flexShrink(0)
      Text(this.L('dock.evidenceNote'))
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .lineHeight(18)
        .width('100%')
        .padding({ left: 4, right: 4 })
    }
    .width('100%')
    .opacity(this.themeRev >= 0 ? 1 : 1)
  }

  @Builder
  cellBody() {
    Column({ space: 0 }) {
      ForEach(this.rowsDef, (d: CogRowDef, idx: number) => {
        KvRow({ k: this.L(d.key), v: this.rowValue(d), mono: false })
        if (idx < this.rowsDef.length - 1) {
          GroupHairline()
        }
      }, (d: CogRowDef) => d.key)
    }
    .width('100%')
  }
}
