/**
 * 西垄交换文件领域层测试：
 * 旧版无版本格式解析与四字段保留、新版 v2 解析、幂等接收、
 * 去重结论、确认时间冲突、来源核对与异常回查、迁移导出往返。
 */
import { describe, expect, it } from 'vitest'

import {
  ExchangeLedger,
  ExchangeParseError,
  buildImport,
  deliveryIdFor,
  formatTime,
  observationKeyFor,
  parseExchangeText,
} from '@/domain/exchange'
import { LEGACY_PAYLOAD, V2_PAYLOAD, LEGACY_SAMPLE_FILE, V2_SAMPLE_FILE } from '@/data/exchange-samples'

const J1_OLD_ID = '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0001'
const J2_OLD_ID = '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0002'

function ledgerWithBoth(): ExchangeLedger {
  const ledger = new ExchangeLedger({ clock: () => '2026-12-03T10:30:00+08:00' })
  ledger.importPayload(LEGACY_PAYLOAD, {
    fileName: LEGACY_SAMPLE_FILE.fileName,
    receivedAt: LEGACY_SAMPLE_FILE.receivedAt,
    at: LEGACY_SAMPLE_FILE.receivedAt,
  })
  ledger.importPayload(V2_PAYLOAD, {
    fileName: V2_SAMPLE_FILE.fileName,
    receivedAt: V2_SAMPLE_FILE.receivedAt,
    at: '2026-12-03T10:22:00+08:00',
  })
  return ledger
}

describe('旧版无版本手机导出解析与字段保留', () => {
  it('接受与 /desk 导出完全同形的裸数组', () => {
    const built = buildImport(LEGACY_PAYLOAD, { fileName: 'field-notebook.json' })
    expect(built.file.format).toBe('legacy-notebook')
    expect(built.file.version).toBe(0)
    expect(built.file.formatLabel).toContain('无版本')
    expect(built.records).toHaveLength(4)
  })

  it('完整保留 J1 的记录 id、点位、时间与坐标', () => {
    const built = buildImport(LEGACY_PAYLOAD)
    const j1 = built.records.find((r) => r.pointCode === 'J1')!
    expect(j1.recordId).toBe(J1_OLD_ID)
    expect(j1.originId).toBe(J1_OLD_ID)
    expect(j1.pointCode).toBe('J1')
    expect(j1.observedAtRaw).toBe('2026-12-02T07:20:00.000Z')
    expect(j1.observedAt).toBe(new Date('2026-12-02T07:20:00.000Z').toISOString())
    expect(j1.locationMissing).toBe(false)
    expect(j1.location?.lat).toBeCloseTo(30.57281, 5)
    expect(j1.preservedComplete).toBe(true)
  })

  it('J2 的缺定位状态（point=null）被保留为 locationMissing', () => {
    const built = buildImport(LEGACY_PAYLOAD)
    const j2 = built.records.find((r) => r.pointCode === 'J2')!
    expect(j2.recordId).toBe(J2_OLD_ID)
    expect(j2.location).toBeNull()
    expect(j2.locationMissing).toBe(true)
  })

  it('解析文本时非法 JSON 与未知格式给出中文业务错误', () => {
    expect(() => parseExchangeText('{not json')).toThrow(ExchangeParseError)
    const ledger = new ExchangeLedger()
    expect(() => ledger.importText('{"foo":1}')).toThrow(/无法识别|不支持的交换文件格式/)
    expect(() => ledger.importText('{"format":"xilong.inspection-exchange","version":2}')).toThrow(/records/)
    expect(() =>
      ledger.importText('{"format":"xilong.inspection-exchange","version":1,"records":[]}'),
    ).not.toThrow()
  })

  it('同一内容重复导入按内容指纹幂等，不产生重复交付', () => {
    const ledger = new ExchangeLedger()
    const first = ledger.importPayload(LEGACY_PAYLOAD, { fileName: 'a.json' })
    const second = ledger.importPayload(LEGACY_PAYLOAD, { fileName: 'a.json' })
    expect(first.imported).toBe(true)
    expect(second.duplicated).toBe(true)
    expect(ledger.state.files).toHaveLength(1)
    expect(Object.keys(ledger.state.deliveries)).toHaveLength(4)
  })
})

describe('新版 v2 交换文件迁移', () => {
  it('识别版本号信封并保留 originRecordId 作为旧记录 id', () => {
    const built = buildImport(V2_PAYLOAD)
    expect(built.file.format).toBe('xilong-v2')
    expect(built.file.version).toBe(2)
    const j1 = built.records.find((r) => r.pointCode === 'J1')!
    expect(j1.recordId).toBe(J1_OLD_ID)
    expect(j1.originId).toBe(J1_OLD_ID)
    expect(j1.newRecordId).toBe('XL2-J1-20261203-01')
    // 不同时区写法表示同一时刻，归一化后一致
    expect(j1.observedAt).toBe(new Date('2026-12-02T15:20:00+08:00').toISOString())
    const j2 = built.records.find((r) => r.pointCode === 'J2')!
    expect(j2.locationMissing).toBe(true)
    expect(j2.location).toBeNull()
  })

  it('新旧文件都导入后，J1–J4 凭旧 id 核对为同一原观察，J9 来源无法核对', () => {
    const ledger = ledgerWithBoth()
    const j1 = ledger.state.materials[observationKeyFor(J1_OLD_ID)]
    expect(j1.deliveryIds).toHaveLength(2)
    expect(j1.sourceVerified).toBe(true)
    expect(j1.status).toBe('qualified')

    const j9 = Object.values(ledger.state.materials).find((m) => m.pointCode === 'J9')!
    expect(j9.sourceVerified).toBe(false)
    expect(j9.status).toBe('anomaly')
    expect(j9.reviewReason).toContain('a93f7c21-5d04-4e6b-9c77-2f6b1d8e0909')
    const review = ledger.state.reviews.find((r) => r.pointCode === 'J9')!
    expect(review.status).toBe('open')
    expect(review.reason).toContain('回查理由')
  })

  it('新版先到、旧版后到时，来源异常会被后续旧记录核对销项，理由留痕', () => {
    const ledger = new ExchangeLedger()
    ledger.importPayload(V2_PAYLOAD, { fileName: V2_SAMPLE_FILE.fileName })
    let j1 = Object.values(ledger.state.materials).find((m) => m.pointCode === 'J1')!
    expect(j1.status).toBe('anomaly')
    const autoReview = ledger.state.reviews.find((r) => r.observationKey === j1.observationKey)!
    expect(autoReview.status).toBe('open')

    ledger.importPayload(LEGACY_PAYLOAD, { fileName: LEGACY_SAMPLE_FILE.fileName })
    j1 = ledger.state.materials[j1.observationKey]
    expect(j1.status).toBe('qualified')
    const resolved = ledger.state.reviews.find((r) => r.reviewId === autoReview.reviewId)!
    expect(resolved.status).toBe('resolved-qualified')
    expect(resolved.reason).toContain('回查理由')
  })
})

describe('去重结论与确认时间冲突', () => {
  it('同一原观察经两份文件重复核认只产生一个正式结论，且归属首次生效交付', () => {
    const ledger = ledgerWithBoth()
    const legacyJ1 = deliveryIdFor(ledger.state.files.find((f) => f.fileName === LEGACY_SAMPLE_FILE.fileName)!.fileId, J1_OLD_ID)
    const v2J1 = deliveryIdFor(ledger.state.files.find((f) => f.fileName === V2_SAMPLE_FILE.fileName)!.fileId, J1_OLD_ID)

    const first = ledger.submitVerification(legacyJ1, { actor: '接班员·小林', at: '2026-12-03T10:15:32+08:00', receiptId: 'RCP-J1-OLD' })
    expect(first.ok).toBe(true)
    expect(first.deduped).toBe(false)
    expect(first.conclusion?.effectiveFileName).toBe(LEGACY_SAMPLE_FILE.fileName)

    const second = ledger.submitVerification(v2J1, { actor: '接班员·小林', at: '2026-12-03T10:24:00+08:00', receiptId: 'RCP-J1-NEW' })
    expect(second.ok).toBe(true)
    expect(second.deduped).toBe(true)
    expect(second.conclusion?.receiptId).toBe('RCP-J1-OLD')
    expect(second.conclusion?.effectiveDeliveryId).toBe(legacyJ1)

    const conclusions = Object.values(ledger.state.materials).filter((m) => m.conclusion)
    expect(conclusions).toHaveLength(1)
    const j1 = ledger.state.materials[observationKeyFor(J1_OLD_ID)]
    expect(j1.conclusion?.materialId).toBe(`mat:${J1_OLD_ID}`)
  })

  it('旧版生效确认时间（10:15:32）与新版携带确认时间（09:58）冲突被留痕', () => {
    const ledger = ledgerWithBoth()
    const legacyJ1 = deliveryIdFor(ledger.state.files.find((f) => f.fileName === LEGACY_SAMPLE_FILE.fileName)!.fileId, J1_OLD_ID)
    ledger.submitVerification(legacyJ1, { at: '2026-12-03T10:15:32+08:00', receiptId: 'RCP-J1-OLD' })

    const conflict = ledger.state.conflicts.find((c) => c.pointCode === 'J1')!
    expect(conflict.kind).toBe('confirmation-time')
    expect(conflict.sides).toHaveLength(2)
    const fileNames = conflict.sides.map((s) => s.fileName).sort()
    expect(fileNames).toEqual([LEGACY_SAMPLE_FILE.fileName, V2_SAMPLE_FILE.fileName].sort())
    expect(conflict.reason).toContain('确认时间不一致')

    const trace = ledger.trace('J1')
    expect(trace.effectiveFile?.fileName).toBe(LEGACY_SAMPLE_FILE.fileName)
    const idCheck = trace.fieldChecks.find((c) => c.field === 'recordId')!
    expect(idCheck.preserved).toBe(true)
    const timeCheck = trace.fieldChecks.find((c) => c.field === 'observedAt')!
    expect(timeCheck.preserved).toBe(true)
    const missingCheck = trace.fieldChecks.find((c) => c.field === 'locationMissing')!
    expect(missingCheck.preserved).toBe(true)
  })

  it('来源未核对的 J9 不能直接核认；人工回查合格后才可办理', () => {
    const ledger = new ExchangeLedger()
    ledger.importPayload(V2_PAYLOAD, { fileName: V2_SAMPLE_FILE.fileName })
    const j9 = Object.values(ledger.state.materials).find((m) => m.pointCode === 'J9')!
    const j9Delivery = j9.deliveryIds[0]

    const blocked = ledger.submitVerification(j9Delivery, { actor: '小林' })
    expect(blocked.ok).toBe(false)
    expect(blocked.code).toBe('SOURCE_UNVERIFIED')
    expect(j9.conclusion).toBeUndefined()

    const review = ledger.state.reviews.find((r) => r.pointCode === 'J9')!
    const resolved = ledger.resolveReview(review.reviewId, 'qualified', '回查巡田会签发底单，确认为临时样点新增记录')
    expect(resolved.ok).toBe(true)

    const done = ledger.submitVerification(j9Delivery, { at: '2026-12-03T11:00:00+08:00', receiptId: 'RCP-J9-OK' })
    expect(done.ok).toBe(true)
    expect(done.conclusion?.effectiveFileName).toBe(V2_SAMPLE_FILE.fileName)
  })

  it('导出的 v2 迁移文件保留全部字段且可再次导入同一观察键', () => {
    const ledger = ledgerWithBoth()
    const exported = ledger.exportVersionedEnvelope({ exportedAt: '2026-12-03T11:30:00+08:00' })
    expect(exported.envelope.format).toBe('xilong.inspection-exchange')
    expect(exported.envelope.version).toBe(2)
    const records = exported.envelope.records as Array<Record<string, unknown>>
    expect(records).toHaveLength(5)
    const j1 = records.find((r) => r.pointCode === 'J1')!
    expect(j1.originRecordId).toBe(J1_OLD_ID)
    expect(j1.observedAt).toBe(new Date('2026-12-02T15:20:00+08:00').toISOString())
    const j2 = records.find((r) => r.pointCode === 'J2')!
    expect(j2.locationMissing).toBe(true)

    const reimport = new ExchangeLedger()
    const result = reimport.importPayload(JSON.parse(exported.content), { fileName: exported.fileName })
    expect(result.ok).toBe(true)
    expect(Object.keys(reimport.state.materials)).toHaveLength(5)
  })
})

describe('时间展示工具', () => {
  it('formatTime 兼容 ISO 与原始字符串', () => {
    expect(formatTime('2026-12-03T10:15:32+08:00')).toContain('2026-12-03')
    expect(formatTime(undefined)).toBe('—')
  })
})
