/**
 * 田间巡检核认 ↔ 巡检交换文件处理结果 的关联适配器。
 * 交换台账里的核认结论会同步在既有「田间巡检」模块生成一条已确认记录，
 * 登记编号使用正式材料号（mat:<originId>），备注写明真正交付文件与回执号，
 * 这样在 /inspection 工作台也能追到交换文件的处理结果。
 * 幂等：同一材料号只关联一次。
 */
import { createEntry, listEntries, runAction } from '@/api/local-service'
import type { MaterialConclusion } from '@/domain/exchange'

export interface InspectionLinkResult {
  ok: boolean
  duplicated: boolean
  rowId?: number
  message: string
}

export function linkConclusionToInspection(
  conclusion: MaterialConclusion,
  actor?: string,
): InspectionLinkResult {
  const existing = listEntries('inspection').items.find((row) => String(row['登记编号']) === conclusion.materialId)
  if (existing) {
    return { ok: true, duplicated: true, rowId: Number(existing.id), message: `田间巡检已关联材料 ${conclusion.materialId}` }
  }

  const date = conclusion.concludedAt.length >= 10 ? conclusion.concludedAt.slice(0, 10) : new Date().toISOString().slice(0, 10)
  const created = createEntry('inspection', {
    巡检日期: date,
    作物阶段: '西垄交换核认',
    长势评分: '合格',
    现场照片: '',
    登记编号: conclusion.materialId,
    负责人: actor ?? conclusion.actor ?? '接班员',
    生效版本: `交换文件 v${conclusion.formatVersion}`,
    备注说明: `西垄巡检交换文件核认关联：真正交付文件「${conclusion.effectiveFileName}」，回执 ${conclusion.receiptId}；同一原观察仅一个正式结论。`,
  })
  if (!created.ok) {
    return { ok: false, duplicated: false, message: created.message }
  }

  const row = listEntries('inspection').items.find((item) => String(item['登记编号']) === conclusion.materialId)
  if (!row) {
    return { ok: true, duplicated: false, message: `已登记田间巡检关联（${conclusion.materialId}）` }
  }
  const action = runAction('inspection', Number(row.id), '提交巡检')
  return {
    ok: action.ok,
    duplicated: false,
    rowId: Number(row.id),
    message: action.ok ? `已在「田间巡检」关联并提交确认（记录 #${row.id}）` : action.message,
  }
}
