/**
 * 「J1 掉线交接」场景演练脚本。
 * 用同一条确定性脚本把任务叙述的关键路径跑一遍，供界面一键演练与测试复用：
 *
 *  A. committed-recovery：旧版 J1 核认已落盘、完成回执未显示就关闭页面
 *     → 重开后已生效领用与回执原样找回；新版 J1 再领用核认只去重，
 *       真正交付 J1 的仍是旧版文件；J9 异常材料独立待核。
 *  B. interrupted-continue：旧版 J1 只提交意图、commit 前掉线
 *     → 重开对账判定未生效；从新版文件重新接收并领用 J1 后继续办理，
 *       唯一结论由新版文件交付。
 *  C. opened-only-reclaim：旧版 J1 仅打开未正式领用
 *     → 重开后由新版记录领用核认，交付链如实显示旧版只打开。
 */
import type {
  ClaimResult,
  ImportOptions,
  ImportResult,
  LedgerState,
  MutationOptions,
  ReconcileReport,
  VerifyResult,
} from './exchange'
import { LEGACY_SAMPLE_FILE, V2_SAMPLE_FILE, LEGACY_PAYLOAD, V2_PAYLOAD } from '@/data/exchange-samples'

export type DrillBranch = 'committed-recovery' | 'interrupted-continue' | 'opened-only-reclaim'

export interface DrillStep {
  title: string
  detail: string
  ok: boolean
}

export interface DrillSummary {
  files: number
  materials: number
  effectiveConclusions: number
  openAnomalies: number
  openConflicts: number
  j1EffectiveFile: string | null
  j1Receipt: string | null
  j1ConclusionCount: number
  j9Pending: boolean
  interrupted: number
}

export interface DrillReport {
  branch: DrillBranch
  steps: DrillStep[]
  passed: boolean
  summary: DrillSummary
}

/** ExchangeLedger 与 ExchangeStore 共同满足的最小操作面 */
export interface DrillApi {
  state: LedgerState
  reset(): void
  importPayload(raw: unknown, options?: ImportOptions): ImportResult
  openDelivery(deliveryId: string, options?: MutationOptions): ClaimResult
  claimDelivery(deliveryId: string, options?: MutationOptions): ClaimResult
  beginVerification(deliveryId: string, options?: MutationOptions): VerifyResult
  commitVerification(receiptIdOrDeliveryId: string, options?: MutationOptions): VerifyResult
  submitVerification(deliveryId: string, options?: MutationOptions): VerifyResult
  reconcile(at?: string): ReconcileReport
}

export interface DrillHooks {
  /** 在「关闭页面 → 重开」点执行（浏览器端可调用 store.reopen()） */
  reopen?: () => void
}

const T = {
  legacyReceived: '2026-12-03T10:02:11+08:00',
  legacyOpened: '2026-12-03T10:03:00+08:00',
  legacyClaimed: '2026-12-03T10:04:00+08:00',
  j1Begin: '2026-12-03T10:15:00+08:00',
  j1Committed: '2026-12-03T10:15:32+08:00',
  v2Received: '2026-12-03T10:22:00+08:00',
  v2Claimed: '2026-12-03T10:23:00+08:00',
  v2Verified: '2026-12-03T10:24:00+08:00',
  branchBNewVerified: '2026-12-03T10:40:00+08:00',
}

const OLD_J1_RECEIPT = 'RCP-J1-LEGACY-20261203-101532'
const OLD_J1_INTERRUPT_RECEIPT = 'RCP-J1-LEGACY-20261203-INTERRUPT'
const NEW_J1_RECEIPT_B = 'RCP-J1-V2-20261203-104000'

function pointDeliveryId(api: DrillApi, point: string, fileName: string): string {
  const file = api.state.files.find((f) => f.fileName === fileName)
  if (!file) throw new Error(`演练缺少文件 ${fileName}`)
  const delivery = Object.values(api.state.deliveries).find((d) => {
    const material = api.state.materials[d.observationKey]
    return d.fileId === file.fileId && material?.pointCode === point
  })
  if (!delivery) throw new Error(`演练缺少 ${fileName} 中的 ${point} 交付记录`)
  return delivery.deliveryId
}

function j1Material(api: DrillApi) {
  return Object.values(api.state.materials).find((m) => m.pointCode === 'J1')
}

function j9ReviewOpen(api: DrillApi): boolean {
  return api.state.reviews.some((r) => r.pointCode === 'J9' && r.status === 'open')
}

/** 把 J2/J3/J4 等合格记录按条单独核认，证明合格记录不受 J1/J9 影响 */
function processOtherQualified(api: DrillApi, excludeFile: string): DrillStep[] {
  const steps: DrillStep[] = []
  const file = api.state.files.find((f) => f.fileName === excludeFile)
  if (!file) return steps
  const times: Record<string, string> = {
    J2: '2026-12-03T10:06:00+08:00',
    J3: '2026-12-03T10:09:00+08:00',
    J4: '2026-12-03T10:12:00+08:00',
  }
  for (const point of ['J2', 'J3', 'J4']) {
    const delivery = Object.values(api.state.deliveries).find((d) => {
      const material = api.state.materials[d.observationKey]
      return d.fileId === file.fileId && material?.pointCode === point
    })
    if (!delivery) continue
    const result = api.submitVerification(delivery.deliveryId, {
      actor: '接班员·小林',
      at: times[point],
      receiptId: `RCP-${point}-LEGACY-20261203`,
    })
    steps.push({
      title: `合格记录 ${point} 单独办理`,
      detail: result.ok ? result.message : `办理失败：${result.message}`,
      ok: result.ok && !result.deduped,
    })
  }
  return steps
}

export function runHandoverDrill(api: DrillApi, branch: DrillBranch, hooks: DrillHooks = {}): DrillReport {
  const steps: DrillStep[] = []
  api.reset()

  // 1) 旧手机导出的无版本 JSON 在接班环境接收
  const legacyImport = api.importPayload(LEGACY_PAYLOAD, {
    fileName: LEGACY_SAMPLE_FILE.fileName,
    receivedAt: T.legacyReceived,
    at: T.legacyReceived,
    meetingId: LEGACY_SAMPLE_FILE.meetingId,
    meetingName: LEGACY_SAMPLE_FILE.meetingName,
  })
  steps.push({
    title: '接收旧手机无版本导出（旧版西垄文件）',
    detail: legacyImport.message,
    ok: legacyImport.ok && legacyImport.recordCount === 4,
  })

  // J2 缺定位等合格记录先单独办理
  steps.push(...processOtherQualified(api, LEGACY_SAMPLE_FILE.fileName))

  const oldJ1 = pointDeliveryId(api, 'J1', LEGACY_SAMPLE_FILE.fileName)

  if (branch === 'opened-only-reclaim') {
    const opened = api.openDelivery(oldJ1, { at: T.legacyOpened })
    steps.push({
      title: '接班页打开旧版 J1（仅查看，未正式领用）',
      detail: opened.message,
      ok: opened.ok && opened.delivery?.state === 'opened',
    })
  } else {
    const claimed = api.claimDelivery(oldJ1, { actor: '接班员·小林（接班机）', at: T.legacyClaimed })
    steps.push({
      title: '接班机选择并正式领用旧版中的 J1',
      detail: claimed.message,
      ok: claimed.ok && claimed.delivery?.state === 'claimed',
    })
  }

  let expectedEffectiveFile: string = V2_SAMPLE_FILE.fileName
  let expectedReceipt: string | null = null

  if (branch === 'committed-recovery') {
    // 2A) 提交核认：intent + commit 均已落盘，但完成回执还没渲染页面就关闭
    const begun = api.beginVerification(oldJ1, {
      actor: '接班员·小林（接班机）',
      at: T.j1Begin,
      receiptId: OLD_J1_RECEIPT,
    })
    const committed = api.commitVerification(OLD_J1_RECEIPT, { actor: '接班员·小林（接班机）', at: T.j1Committed })
    steps.push({
      title: '提交巡检核认后在完成回执出现前关闭接班页（核认已落盘）',
      detail: `回执 ${OLD_J1_RECEIPT}：${committed.message}`,
      ok: begun.ok && committed.ok && Boolean(committed.conclusion) && committed.conclusion?.receiptId === OLD_J1_RECEIPT,
    })
    expectedEffectiveFile = LEGACY_SAMPLE_FILE.fileName
    expectedReceipt = OLD_J1_RECEIPT

    // 3A) 重开页面：从持久化对账，生效领用原样找回
    hooks.reopen?.()
    const report = api.reconcile()
    const recovered = report.recovered.find((r) => r.receiptId === OLD_J1_RECEIPT)
    const materialAfterReopen = j1Material(api)
    steps.push({
      title: '重开接班页对账：已生效的 J1 领用与回执原样找回',
      detail: recovered
        ? `找回回执 ${recovered.receiptId}，真正交付文件：${recovered.effectiveFileName}，结论时间 ${recovered.concludedAt}`
        : '未找回已生效回执',
      ok: Boolean(recovered) && materialAfterReopen?.conclusion?.receiptId === OLD_J1_RECEIPT,
    })
  }

  if (branch === 'interrupted-continue') {
    // 2B) 只登记提交意图，commit 前掉线/关闭
    const begun = api.beginVerification(oldJ1, {
      actor: '接班员·小林（接班机）',
      at: T.j1Begin,
      receiptId: OLD_J1_INTERRUPT_RECEIPT,
    })
    steps.push({
      title: '提交巡检核认后掉线：仅留下提交意图，完成回执未出现',
      detail: `意图回执 ${OLD_J1_INTERRUPT_RECEIPT} 已留痕，尚未 commit`,
      ok: begun.ok && begun.attempt?.status === 'in_flight',
    })

    // 3B) 重开对账 → 判定未生效
    hooks.reopen?.()
    const report = api.reconcile()
    const interrupted = report.interrupted.find((i) => i.receiptId === OLD_J1_INTERRUPT_RECEIPT)
    const materialAfterReopen = j1Material(api)
    steps.push({
      title: '重开对账：旧版 J1 核认判定未生效，可继续办理',
      detail: interrupted ? interrupted.reason : '没有发现中断提交',
      ok: Boolean(interrupted) && !materialAfterReopen?.conclusion,
    })
    expectedReceipt = NEW_J1_RECEIPT_B
  }

  // 4) 同一次巡田会的新版 v2 文件到达，J1 再次被拿来办理
  const v2Import = api.importPayload(V2_PAYLOAD, {
    fileName: V2_SAMPLE_FILE.fileName,
    receivedAt: T.v2Received,
    at: T.v2Received,
  })
  steps.push({
    title: '接收同次巡田会的新版带版本号西垄文件（也含 J1）',
    detail: v2Import.message,
    ok: v2Import.ok && v2Import.recordCount === 5,
  })

  const newJ1 = pointDeliveryId(api, 'J1', V2_SAMPLE_FILE.fileName)
  const claimNew = api.claimDelivery(newJ1, { actor: '接班员·小林（接班机）', at: T.v2Claimed })
  steps.push({
    title: '从新版文件重新领用 J1',
    detail: claimNew.message,
    ok: claimNew.ok && claimNew.delivery?.state === 'claimed',
  })

  if (branch === 'opened-only-reclaim') {
    // 旧版仅打开，新版领用后直接核认
    const verified = api.submitVerification(newJ1, {
      actor: '接班员·小林（接班机）',
      at: T.v2Verified,
      receiptId: 'RCP-J1-V2-20261203-C',
    })
    expectedEffectiveFile = V2_SAMPLE_FILE.fileName
    expectedReceipt = 'RCP-J1-V2-20261203-C'
    steps.push({
      title: '新版 J1 提交巡检核认并出具唯一正式结论',
      detail: verified.message,
      ok: verified.ok && Boolean(verified.conclusion) && !verified.deduped,
    })
  } else if (branch === 'interrupted-continue') {
    const verified = api.submitVerification(newJ1, {
      actor: '接班员·小林（接班机）',
      at: T.branchBNewVerified,
      receiptId: NEW_J1_RECEIPT_B,
    })
    steps.push({
      title: '未生效的旧单不再阻塞：新版 J1 继续核认并归入材料',
      detail: verified.message,
      ok: verified.ok && Boolean(verified.conclusion) && verified.conclusion?.effectiveFileName === V2_SAMPLE_FILE.fileName && !verified.deduped,
    })
  } else {
    // A：旧结论已存在，新版重复核认必须去重
    const verified = api.submitVerification(newJ1, {
      actor: '接班员·小林（接班机）',
      at: T.v2Verified,
      receiptId: 'RCP-J1-V2-20261203-DEDUP',
    })
    steps.push({
      title: '新版 J1 重复核认：同一原观察只保留一个正式结论',
      detail: verified.message,
      ok: verified.ok && verified.deduped === true && verified.conclusion?.receiptId === OLD_J1_RECEIPT,
    })
  }

  // 5) 冲突与异常核对
  const j1 = j1Material(api)
  const j1ConclusionCount = j1?.conclusion ? 1 : 0
  const j1Conflict = api.state.conflicts.find((c) => c.observationKey === j1?.observationKey && c.kind === 'confirmation-time')
  steps.push({
    title: '两种文件格式的 J1 确认时间冲突已并列留痕',
    detail: j1Conflict ? j1Conflict.reason : '未检测到冲突',
    ok: Boolean(j1Conflict) && (j1Conflict?.sides.length ?? 0) >= 2,
  })

  steps.push({
    title: '异常材料 J9 保留回查理由并独立待核',
    detail: api.state.reviews.find((r) => r.pointCode === 'J9')?.reason ?? '缺少 J9 回查案件',
    ok: j9ReviewOpen(api) && !Object.values(api.state.materials).find((m) => m.pointCode === 'J9')?.conclusion,
  })

  const stats = api.state
  const summary: DrillSummary = {
    files: stats.files.length,
    materials: Object.keys(stats.materials).length,
    effectiveConclusions: Object.values(stats.materials).filter((m) => m.conclusion).length,
    openAnomalies: stats.reviews.filter((r) => r.status === 'open').length,
    openConflicts: stats.conflicts.filter((c) => !c.resolved).length,
    j1EffectiveFile: j1?.conclusion?.effectiveFileName ?? null,
    j1Receipt: j1?.conclusion?.receiptId ?? null,
    j1ConclusionCount,
    j9Pending: j9ReviewOpen(api),
    interrupted: stats.deliveries
      ? Object.values(stats.deliveries).flatMap((d) => d.attempts).filter((a) => a.status === 'interrupted').length
      : 0,
  }

  const criticalPassed =
    summary.files === 2 &&
    summary.materials === 5 &&
    summary.effectiveConclusions === 4 &&
    summary.openAnomalies === 1 &&
    summary.j1ConclusionCount === 1 &&
    summary.j1EffectiveFile === expectedEffectiveFile &&
    summary.j1Receipt === expectedReceipt &&
    summary.j9Pending &&
    steps.every((s) => s.ok)

  return { branch, steps, passed: criticalPassed, summary }
}
