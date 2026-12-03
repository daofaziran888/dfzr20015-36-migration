/**
 * 任务叙述的端到端验收测试：
 *  旧手机导出 → 接班机确认 J1 → 完成回执前关闭接班页 →
 *  重开从新版文件再领用 J1 → 已生效领用原样找回 / 未生效可继续 /
 *  同一原观察只有一个正式结论 / J9 异常材料独立待核 /
 *  旧文件 id、点位、时间、缺定位状态在新格式中保留。
 *
 * 另含 public/exchange 静态材料与内置样例的一致性核对，
 * 保证 dev 与 production build 都能打开同一批旧/新材料。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  EXCHANGE_STORAGE_KEY,
  ExchangeStore,
  MemoryStorage,
} from '@/data/exchange-store'
import {
  LEGACY_PAYLOAD,
  LEGACY_SAMPLE_FILE,
  V2_PAYLOAD,
  V2_SAMPLE_FILE,
  XILONG_MEETING_ID,
} from '@/data/exchange-samples'
import { ExchangeLedger, deliveryIdFor, observationKeyFor } from '@/domain/exchange'
import { runHandoverDrill } from '@/domain/exchange-drill'

const HERE = dirname(fileURLToPath(import.meta.url))
const PUBLIC_EXCHANGE = resolve(HERE, '../../public/exchange')

const J1_OLD_ID = '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0001'
const J1_KEY = observationKeyFor(J1_OLD_ID)
const FIXED_CLOCK = () => '2026-12-03T10:30:00+08:00'

const T = {
  legacyReceived: '2026-12-03T10:02:11+08:00',
  claim: '2026-12-03T10:04:00+08:00',
  j1Begin: '2026-12-03T10:15:00+08:00',
  j1Commit: '2026-12-03T10:15:32+08:00',
  v2Received: '2026-12-03T10:22:00+08:00',
  v2Claim: '2026-12-03T10:23:00+08:00',
  v2Verify: '2026-12-03T10:24:00+08:00',
  branchBNew: '2026-12-03T10:40:00+08:00',
}

const OLD_RCP = 'RCP-J1-OLD-101532'
const OLD_INTERRUPT_RCP = 'RCP-J1-OLD-INTERRUPT'
const NEW_DEDUP_RCP = 'RCP-J1-NEW-DEDUP'
const NEW_B_RCP = 'RCP-J1-V2-104000'

/** 同一 MemoryStorage 上先后构造两个 Store，模拟关闭页面后重开 */
function reopenPair() {
  const storage = new MemoryStorage()
  const first = new ExchangeStore(storage, EXCHANGE_STORAGE_KEY, FIXED_CLOCK)
  const reopen = () => new ExchangeStore(storage, EXCHANGE_STORAGE_KEY, FIXED_CLOCK)
  return { storage, first, reopen }
}

function j1DeliveryId(store: ExchangeStore, fileName: string): string {
  const file = store.state.files.find((f) => f.fileName === fileName)!
  return deliveryIdFor(file.fileId, J1_OLD_ID)
}

function processQualifiedOthers(store: ExchangeStore): void {
  const legacy = store.state.files.find((f) => f.fileName === LEGACY_SAMPLE_FILE.fileName)!
  const times: Record<string, string> = {
    J2: '2026-12-03T10:06:00+08:00',
    J3: '2026-12-03T10:09:00+08:00',
    J4: '2026-12-03T10:12:00+08:00',
  }
  for (const point of ['J2', 'J3', 'J4']) {
    const delivery = Object.values(store.state.deliveries).find(
      (d) => d.fileId === legacy.fileId && store.state.materials[d.observationKey]?.pointCode === point,
    )!
    const result = store.submitVerification(delivery.deliveryId, {
      actor: '接班员·小林',
      at: times[point],
      receiptId: `RCP-${point}-LEGACY`,
    })
    expect(result.ok).toBe(true)
    expect(result.deduped).toBe(false)
  }
}

describe('静态交换材料（dev 与 build 都从 public 拷贝提供）', () => {
  it('public/exchange 下的旧版裸数组与内置样例逐字段一致', () => {
    const text = readFileSync(resolve(PUBLIC_EXCHANGE, LEGACY_SAMPLE_FILE.fileName), 'utf8')
    expect(JSON.parse(text)).toEqual(LEGACY_PAYLOAD)
  })

  it('public/exchange 下的新版 v2 信封与内置样例逐字段一致', () => {
    const text = readFileSync(resolve(PUBLIC_EXCHANGE, V2_SAMPLE_FILE.fileName), 'utf8')
    expect(JSON.parse(text)).toEqual(V2_PAYLOAD)
    const parsed = JSON.parse(text) as { format: string; version: number; records: unknown[] }
    expect(parsed.format).toBe('xilong.inspection-exchange')
    expect(parsed.version).toBe(2)
    expect(parsed.records).toHaveLength(5)
  })
})

describe('场景 A：旧版 J1 核认已落盘、回执未显示就关闭 → 重开原样找回，新版再办只去重', () => {
  it('找回同一领用与回执；J1 只有一个结论且真正交付者是旧版文件；J9 独立待核', () => {
    const { first, reopen } = reopenPair()
    first.importPayload(LEGACY_PAYLOAD, {
      fileName: LEGACY_SAMPLE_FILE.fileName,
      receivedAt: T.legacyReceived,
      at: T.legacyReceived,
    })
    processQualifiedOthers(first)

    const oldJ1 = j1DeliveryId(first, LEGACY_SAMPLE_FILE.fileName)
    expect(first.claimDelivery(oldJ1, { actor: '接班员·小林（接班机）', at: T.claim }).ok).toBe(true)
    expect(first.beginVerification(oldJ1, { actor: '接班员·小林（接班机）', at: T.j1Begin, receiptId: OLD_RCP }).ok).toBe(true)
    const committed = first.commitVerification(OLD_RCP, { actor: '接班员·小林（接班机）', at: T.j1Commit })
    expect(committed.ok).toBe(true)
    expect(committed.conclusion?.effectiveFileName).toBe(LEGACY_SAMPLE_FILE.fileName)

    // 关闭接班页（不再持有 first），重开：从 localStorage 重新装载
    const second = reopen()
    const reconcileReport = second.reconcile()
    expect(reconcileReport.interrupted).toHaveLength(0)
    const recovered = reconcileReport.recovered.find((r) => r.receiptId === OLD_RCP)
    expect(recovered).toBeDefined()
    expect(recovered?.effectiveFileName).toBe(LEGACY_SAMPLE_FILE.fileName)

    const j1AfterReopen = second.state.materials[J1_KEY]
    expect(j1AfterReopen.conclusion).toMatchObject({
      materialId: `mat:${J1_OLD_ID}`,
      receiptId: OLD_RCP,
      effectiveDeliveryId: oldJ1,
      effectiveFileId: first.state.files.find((f) => f.fileName === LEGACY_SAMPLE_FILE.fileName)!.fileId,
      concludedAt: T.j1Commit,
    })
    const oldDeliveryAfterReopen = second.state.deliveries[oldJ1]
    expect(oldDeliveryAfterReopen.state).toBe('verified')
    expect(oldDeliveryAfterReopen.attempts[0].status).toBe('committed')

    // 新版文件随后也拿 J1 来办理
    second.importPayload(V2_PAYLOAD, {
      fileName: V2_SAMPLE_FILE.fileName,
      receivedAt: T.v2Received,
      at: T.v2Received,
    })
    const newJ1 = j1DeliveryId(second, V2_SAMPLE_FILE.fileName)
    expect(second.claimDelivery(newJ1, { actor: '接班员·小林（接班机）', at: T.v2Claim }).ok).toBe(true)
    const duplicate = second.submitVerification(newJ1, {
      actor: '接班员·小林（接班机）',
      at: T.v2Verify,
      receiptId: NEW_DEDUP_RCP,
    })
    expect(duplicate.ok).toBe(true)
    expect(duplicate.deduped).toBe(true)
    expect(duplicate.conclusion?.receiptId).toBe(OLD_RCP)
    expect(duplicate.conclusion?.effectiveDeliveryId).toBe(oldJ1)

    // 全局：J1–J4 各一个结论（共 4 份），J9 无结论且回查案件仍开放
    const materials = Object.values(second.state.materials)
    expect(materials).toHaveLength(5)
    const concluded = materials.filter((m) => m.conclusion)
    expect(concluded.map((m) => m.pointCode).sort()).toEqual(['J1', 'J2', 'J3', 'J4'])
    const j1 = second.state.materials[J1_KEY]
    expect(j1.deliveryIds).toHaveLength(2)
    expect(j1.conclusion?.receiptId).toBe(OLD_RCP)

    const j9 = materials.find((m) => m.pointCode === 'J9')!
    expect(j9.status).toBe('anomaly')
    expect(j9.conclusion).toBeUndefined()
    const j9Review = second.state.reviews.find((r) => r.pointCode === 'J9')!
    expect(j9Review.status).toBe('open')
    expect(j9Review.reason).toContain('回查理由')

    // 冲突：旧版核认时间 vs 新版文件携带确认时间（重复核认回执也会作为第三时间来源留痕）
    const conflict = second.state.conflicts.find((c) => c.pointCode === 'J1')!
    const sideFiles = conflict.sides.map((s) => s.fileName)
    expect(sideFiles).toContain(LEGACY_SAMPLE_FILE.fileName)
    expect(sideFiles).toContain(V2_SAMPLE_FILE.fileName)
    const legacyCommitSide = conflict.sides.find((s) => s.fileName === LEGACY_SAMPLE_FILE.fileName && s.channel.includes('回执'))
    expect(legacyCommitSide?.at).toBe(T.j1Commit)
    const v2DeclaredSide = conflict.sides.find((s) => s.fileName === V2_SAMPLE_FILE.fileName && s.channel.includes('文件携带'))
    expect(v2DeclaredSide?.at).toBe('2026-12-03T09:58:00+08:00')
    expect(new Set(conflict.sides.map((s) => s.at)).size).toBeGreaterThanOrEqual(2)

    // 导入界面可追溯：哪份文件真正交付了 J1；四字段迁移一致
    const trace = second.trace('J1')
    expect(trace.chain).toHaveLength(2)
    expect(trace.effectiveFile?.fileName).toBe(LEGACY_SAMPLE_FILE.fileName)
    const effectiveChain = trace.chain.find((c) => c.isEffective)!
    expect(effectiveChain.file?.fileName).toBe(LEGACY_SAMPLE_FILE.fileName)
    for (const field of ['recordId', 'pointCode', 'observedAt', 'locationMissing'] as const) {
      const check = trace.fieldChecks.find((c) => c.field === field)!
      expect(check.preserved, `字段 ${field} 应在新旧文件间保留一致`).toBe(true)
    }
  })
})

describe('场景 B：旧版 J1 提交后掉线、核认未生效 → 重开对账 → 从新版再领用继续办理', () => {
  it('中断提交不产生结论；新版 J1 核认成为唯一且生效的交付', () => {
    const { first, reopen } = reopenPair()
    first.importPayload(LEGACY_PAYLOAD, { fileName: LEGACY_SAMPLE_FILE.fileName, receivedAt: T.legacyReceived, at: T.legacyReceived })
    processQualifiedOthers(first)

    const oldJ1 = j1DeliveryId(first, LEGACY_SAMPLE_FILE.fileName)
    first.claimDelivery(oldJ1, { actor: '接班员·小林', at: T.claim })
    const begun = first.beginVerification(oldJ1, { actor: '接班员·小林', at: T.j1Begin, receiptId: OLD_INTERRUPT_RCP })
    expect(begun.attempt?.status).toBe('in_flight')
    // 没有 commit：完成回执出现前关闭页面

    const second = reopen()
    const report = second.reconcile()
    const interrupted = report.interrupted.find((i) => i.receiptId === OLD_INTERRUPT_RCP)
    expect(interrupted).toBeDefined()
    expect(interrupted?.pointCode).toBe('J1')

    const oldDelivery = second.state.deliveries[oldJ1]
    expect(oldDelivery.state).toBe('claimed')
    expect(oldDelivery.attempts[0].status).toBe('interrupted')
    expect(second.state.materials[J1_KEY].conclusion).toBeUndefined()

    second.importPayload(V2_PAYLOAD, { fileName: V2_SAMPLE_FILE.fileName, receivedAt: T.v2Received, at: T.v2Received })
    const newJ1 = j1DeliveryId(second, V2_SAMPLE_FILE.fileName)
    second.claimDelivery(newJ1, { actor: '接班员·小林', at: T.v2Claim })
    const done = second.submitVerification(newJ1, { actor: '接班员·小林', at: T.branchBNew, receiptId: NEW_B_RCP })
    expect(done.ok).toBe(true)
    expect(done.deduped).toBe(false)
    expect(done.conclusion?.receiptId).toBe(NEW_B_RCP)
    expect(done.conclusion?.effectiveFileName).toBe(V2_SAMPLE_FILE.fileName)
    expect(done.conclusion?.effectiveDeliveryId).toBe(newJ1)

    // 仍然只有一个 J1 结论；旧中断尝试作为历史保留
    expect(second.state.materials[J1_KEY].conclusion?.receiptId).toBe(NEW_B_RCP)
    const allJ1Attempts = Object.values(second.state.deliveries)
      .filter((d) => d.observationKey === J1_KEY)
      .flatMap((d) => d.attempts)
    expect(allJ1Attempts.some((a) => a.receiptId === OLD_INTERRUPT_RCP && a.status === 'interrupted')).toBe(true)

    // J9 依旧独立待核
    const j9 = Object.values(second.state.materials).find((m) => m.pointCode === 'J9')!
    expect(j9.status).toBe('anomaly')
    expect(second.state.reviews.filter((r) => r.status === 'open')).toHaveLength(1)
  })

  it('未生效的旧单本身也可以重新发起核认并继续（续办路径成立）', () => {
    const { first, reopen } = reopenPair()
    first.importPayload(LEGACY_PAYLOAD, { fileName: LEGACY_SAMPLE_FILE.fileName, receivedAt: T.legacyReceived, at: T.legacyReceived })
    const oldJ1 = j1DeliveryId(first, LEGACY_SAMPLE_FILE.fileName)
    first.claimDelivery(oldJ1, { at: T.claim })
    first.beginVerification(oldJ1, { at: T.j1Begin, receiptId: OLD_INTERRUPT_RCP })

    const second = reopen()
    second.reconcile()
    // 对中断的旧交付重新走一次核认（新回执）
    const retry = second.submitVerification(oldJ1, { at: T.j1Commit, receiptId: 'RCP-J1-OLD-RETRY' })
    expect(retry.ok).toBe(true)
    expect(retry.conclusion?.effectiveFileName).toBe(LEGACY_SAMPLE_FILE.fileName)
    expect(retry.conclusion?.receiptId).toBe('RCP-J1-OLD-RETRY')
  })
})

describe('场景 C：旧版 J1 只打开未正式领用 → 重开后由新版重新接收的记录继续办理', () => {
  it('交付链如实记录旧版仅打开，新版领用核认成为唯一结论', () => {
    const { first, reopen } = reopenPair()
    first.importPayload(LEGACY_PAYLOAD, { fileName: LEGACY_SAMPLE_FILE.fileName, receivedAt: T.legacyReceived, at: T.legacyReceived })
    const oldJ1 = j1DeliveryId(first, LEGACY_SAMPLE_FILE.fileName)
    const opened = first.openDelivery(oldJ1, { at: '2026-12-03T10:03:00+08:00' })
    expect(opened.delivery?.state).toBe('opened')

    const second = reopen()
    second.reconcile()
    expect(second.state.deliveries[oldJ1].state).toBe('opened')

    second.importPayload(V2_PAYLOAD, { fileName: V2_SAMPLE_FILE.fileName, receivedAt: T.v2Received, at: T.v2Received })
    const newJ1 = j1DeliveryId(second, V2_SAMPLE_FILE.fileName)
    const done = second.submitVerification(newJ1, { at: T.v2Verify, receiptId: 'RCP-J1-V2-C' })
    expect(done.ok).toBe(true)
    expect(done.conclusion?.effectiveDeliveryId).toBe(newJ1)

    const trace = second.trace('J1')
    const legacyChain = trace.chain.find((c) => c.file?.fileName === LEGACY_SAMPLE_FILE.fileName)!
    expect(legacyChain.delivery.state).toBe('opened')
    expect(legacyChain.isEffective).toBe(false)
    const v2Chain = trace.chain.find((c) => c.file?.fileName === V2_SAMPLE_FILE.fileName)!
    expect(v2Chain.isEffective).toBe(true)
  })
})

describe('一键演练脚本（界面按钮复用同一脚本）', () => {
  it('三个分支的脚本步骤全部通过且汇总计数正确', () => {
    for (const branch of ['committed-recovery', 'interrupted-continue', 'opened-only-reclaim'] as const) {
      const ledger = new ExchangeLedger({ clock: FIXED_CLOCK })
      const report = runHandoverDrill(ledger, branch)
      expect(report.steps.every((s) => s.ok), `${branch} 存在失败步骤：${report.steps.filter((s) => !s.ok).map((s) => `${s.title} → ${s.detail}`).join('；')}`).toBe(true)
      expect(report.passed).toBe(true)
      expect(report.summary.files).toBe(2)
      expect(report.summary.materials).toBe(5)
      expect(report.summary.effectiveConclusions).toBe(4)
      expect(report.summary.openAnomalies).toBe(1)
      expect(report.summary.j1ConclusionCount).toBe(1)
      expect(report.summary.j9Pending).toBe(true)
    }

    const a = runHandoverDrill(new ExchangeLedger({ clock: FIXED_CLOCK }), 'committed-recovery')
    expect(a.summary.j1EffectiveFile).toBe(LEGACY_SAMPLE_FILE.fileName)
    expect(a.summary.j1Receipt).toBe('RCP-J1-LEGACY-20261203-101532')
    const drillLedger = new ExchangeLedger({ clock: FIXED_CLOCK })
    runHandoverDrill(drillLedger, 'committed-recovery')
    expect(drillLedger.state.files.every((f) => f.meetingId === XILONG_MEETING_ID)).toBe(true)
    const b = runHandoverDrill(new ExchangeLedger({ clock: FIXED_CLOCK }), 'interrupted-continue')
    expect(b.summary.j1EffectiveFile).toBe(V2_SAMPLE_FILE.fileName)
    expect(b.summary.j1Receipt).toBe('RCP-J1-V2-20261203-104000')
  })
})
