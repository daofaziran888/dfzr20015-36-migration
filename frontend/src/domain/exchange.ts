/**
 * 西垄巡检交换文件领域层
 * ---------------------------------------------------------------
 * 背景：旧手机（public/desk）导出的是「无版本号」的 JSON 观察日志
 * （裸数组：{ id, site, note, point|null, created }）。新版巡田会改用
 * 带版本号的西垄巡检交换文件（xilong.inspection-exchange v2）。
 *
 * 本模块只做纯业务计算与台账归约，不依赖 Vue / localStorage，
 * 便于单元测试与两种持久化（内存 / localStorage）复用：
 *
 *  - parseExchangeText / buildImport   旧版无版本格式与新版 v2 格式解析、迁移
 *  - ExchangeLedger                    接收 → 打开 → 领用 → 巡检核认 → 正式材料
 *  - 同一原观察（保留的旧记录 id）跨文件只产生一个正式结论
 *  - 核认两阶段协议（intent / commit）+ reconcile 处理「回执前关闭/掉线」
 *  - 确认时间冲突留痕、来源无法核对的异常材料与回查理由
 */

export const EXCHANGE_FORMAT = 'xilong.inspection-exchange'
export const EXCHANGE_VERSION = 2
export const LEGACY_FORMAT_KIND = 'legacy-notebook'
export const V2_FORMAT_KIND = 'xilong-v2'
export const LEDGER_SCHEMA_VERSION = 1

export const ACTOR_DEFAULT = '接班员'

export type FormatKind = 'legacy-notebook' | 'xilong-v2'

export interface GeoPoint {
  lat: number
  lon: number
  accuracy?: number | null
}

/** 迁移时必须从旧文件保留到新格式的四个字段 */
export interface PreservedFields {
  /** 旧文件记录 id（新版通过 originRecordId 继续携带） */
  recordId: string
  /** 点位编号（旧字段 site / 新字段 pointCode） */
  pointCode: string
  /** 观察时间（旧字段 created / 新字段 observedAt）的原始字符串 */
  observedAtRaw: string
  /** 归一化后的观察时间（ISO  instant） */
  observedAt: string
  /** 缺定位状态（point/location 为 null） */
  locationMissing: boolean
}

export interface NormalizedRecord extends PreservedFields {
  /** 所属交换文件 id（导入时写入，用于交付链追溯） */
  fileId: string
  /** 文件内唯一键，等于保留的原记录 id */
  originId: string
  /** 新版文件自己的记录号（旧版没有） */
  newRecordId?: string
  pointName?: string
  note: string
  location: GeoPoint | null
  /** 文件内携带的确认时间（新版 confirmation.confirmedAt） */
  declaredConfirmedAt?: string
  declaredConfirmedBy?: string
  sourceLineage?: string
  /** 来源是否可核对（能与旧机导出 id 对上，或本身就是旧机导出） */
  sourceVerified: boolean
  /** 来源核对说明；无法核对时即回查理由的来源 */
  sourceReason?: string
  /** 四个保留字段是否齐全 */
  preservedComplete: boolean
  /** 原始记录，便于审计与原样回查 */
  raw: unknown
}

export interface ExchangeFileMeta {
  fileId: string
  fileName: string
  format: FormatKind
  /** 0 表示无版本号的手机导出；2 表示带版本号交换文件 */
  version: number
  formatLabel: string
  meetingId?: string
  meetingName?: string
  issuedAt?: string
  /** 接班环境实际接收/导入时间 */
  receivedAt: string
  /** 文件信封自带的接收时间（如有） */
  envelopeReceivedAt?: string
  importedAt: string
  contentHash: string
  recordCount: number
}

export type DeliveryState = 'received' | 'opened' | 'claimed' | 'verified'

export type AttemptStatus = 'in_flight' | 'committed' | 'interrupted'

export interface VerificationAttempt {
  receiptId: string
  idempotencyKey: string
  deliveryId: string
  actor?: string
  startedAt: string
  committedAt?: string
  status: AttemptStatus
  /** 重复提交命中已有正式结论时标记 */
  deduped?: boolean
  duplicateMaterialId?: string
  note?: string
}

export interface DeliveryEvent {
  seq: number
  at: string
  type: string
  message: string
  actor?: string
}

export interface Delivery {
  deliveryId: string
  fileId: string
  originId: string
  observationKey: string
  state: DeliveryState
  openedAt?: string
  claimedAt?: string
  claimedBy?: string
  attempts: VerificationAttempt[]
  events: DeliveryEvent[]
}

export type MaterialStatus = 'pending' | 'qualified' | 'anomaly' | 'effective'

export interface MaterialConclusion {
  materialId: string
  observationKey: string
  conclusion: '合格归入正式材料'
  /** 真正交付并促成唯一结论的那份文件记录 */
  effectiveDeliveryId: string
  effectiveFileId: string
  effectiveFileName: string
  receiptId: string
  actor?: string
  concludedAt: string
  formatVersion: number
}

export interface ReviewCase {
  reviewId: string
  observationKey: string
  pointCode: string
  /** 回查理由，永久保留，不随后续核对消失 */
  reason: string
  status: 'open' | 'resolved-qualified' | 'kept-anomaly'
  createdAt: string
  resolvedAt?: string
  resolutionNote?: string
}

export interface ConflictSide {
  fileId: string
  fileName: string
  formatLabel: string
  at: string
  channel: string
}

export interface TimeConflict {
  conflictId: string
  observationKey: string
  pointCode: string
  kind: 'confirmation-time'
  detectedAt: string
  sides: ConflictSide[]
  reason: string
  resolved: boolean
  resolution?: string
}

export interface ObservationMaterial {
  observationKey: string
  originId: string
  pointCode: string
  pointName?: string
  observedAt: string
  observedAtRaw: string
  locationMissing: boolean
  location: GeoPoint | null
  note: string
  deliveryIds: string[]
  sourceVerified: boolean
  /** 最近一次来源/回查说明 */
  reviewReason?: string
  status: MaterialStatus
  conclusion?: MaterialConclusion
  reviewId?: string
  updatedAt: string
}

export interface LedgerEvent {
  seq: number
  at: string
  type: string
  message: string
  payload?: Record<string, unknown>
}

export interface LedgerState {
  schemaVersion: number
  createdAt: string
  updatedAt: string
  files: ExchangeFileMeta[]
  records: NormalizedRecord[]
  deliveries: Record<string, Delivery>
  materials: Record<string, ObservationMaterial>
  conflicts: TimeConflict[]
  reviews: ReviewCase[]
  journal: LedgerEvent[]
  seq: number
}

export interface MutationOptions {
  at?: string
  actor?: string
  receiptId?: string
  idempotencyKey?: string
}

export interface ImportOptions {
  fileName?: string
  /** 接班环境接收时间（演练可固定，缺省取当前时钟） */
  receivedAt?: string
  /** 导入动作时间 */
  at?: string
  /** 文本导入时的原始哈希 */
  contentHash?: string
  /** 无信封的旧版裸数组可由接收端补登所属巡田会 */
  meetingId?: string
  meetingName?: string
}

export interface ImportResult {
  ok: boolean
  message: string
  imported: boolean
  duplicated: boolean
  file?: ExchangeFileMeta
  recordCount: number
  materialKeys: string[]
  warnings: string[]
  conflicts: TimeConflict[]
}

export interface OpResult {
  ok: boolean
  message: string
  code?: string
}

export interface ClaimResult extends OpResult {
  delivery?: Delivery
  material?: ObservationMaterial
  already?: boolean
}

export interface VerifyResult extends OpResult {
  receiptId?: string
  attempt?: VerificationAttempt
  delivery?: Delivery
  material?: ObservationMaterial
  conclusion?: MaterialConclusion
  deduped?: boolean
}

export interface ReconcileReport {
  interrupted: Array<{
    deliveryId: string
    receiptId: string
    observationKey: string
    pointCode: string
    reason: string
  }>
  recovered: Array<{
    materialId: string
    observationKey: string
    pointCode: string
    receiptId: string
    effectiveFileId: string
    effectiveFileName: string
    concludedAt: string
  }>
  conflicts: number
}

export interface TraceChainItem {
  delivery: Delivery
  record?: NormalizedRecord
  file?: ExchangeFileMeta
  isEffective: boolean
  stateLabel: string
}

export interface TraceResult {
  key: string
  material?: ObservationMaterial
  chain: TraceChainItem[]
  effectiveFile?: ExchangeFileMeta
  conflicts: TimeConflict[]
  reviews: ReviewCase[]
  fieldChecks: FieldPreservationCheck[]
}

export interface FieldPreservationCheck {
  field: keyof PreservedFields | 'location'
  label: string
  values: Array<{ fileId: string; fileName: string; value: string; missing: boolean }>
  preserved: boolean
}

export type Clock = () => string

/* ------------------------------------------------------------------ */
/* 基础工具                                                            */
/* ------------------------------------------------------------------ */

export class ExchangeParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExchangeParseError'
  }
}

let idCounter = 0
export function makeId(prefix: string): string {
  idCounter += 1
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${Date.now().toString(36)}_${idCounter}_${rand}`
}

/** FNV-1a 32bit，用于内容指纹（非安全场景，仅做幂等与追溯） */
export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`
}

export function parseTime(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : ms
}

export function formatTime(value: string | undefined | null): string {
  if (!value) return '—'
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) return value
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const v = obj[key]
    if (typeof v === 'string' && v.trim() !== '') return v
    if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  }
  return undefined
}

function pickGeo(raw: Record<string, unknown>): GeoPoint | null {
  const direct = asRecord(raw.location ?? raw.point ?? raw.geo ?? raw.coordinates)
  if (direct && typeof direct.lat === 'number' && typeof direct.lon === 'number') {
    return { lat: direct.lat, lon: direct.lon, accuracy: typeof direct.accuracy === 'number' ? direct.accuracy : null }
  }
  if (typeof raw.lat === 'number' && typeof raw.lon === 'number') {
    return { lat: raw.lat, lon: raw.lon, accuracy: typeof raw.accuracy === 'number' ? raw.accuracy : null }
  }
  // 新版可能给 locationMissing=true 且不带坐标
  if (raw.locationMissing === true || raw.missingLocation === true) return null
  return null
}

/* ------------------------------------------------------------------ */
/* 解析与迁移                                                          */
/* ------------------------------------------------------------------ */

export interface BuiltImport {
  file: ExchangeFileMeta
  records: NormalizedRecord[]
  warnings: string[]
}

/** 解析导入文本（文件上传入口），JSON 语法错误转成中文业务错误 */
export function parseExchangeText(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch (error) {
    throw new ExchangeParseError(
      `JSON 解析失败：${error instanceof Error ? error.message : '文件内容不是合法 JSON'}`,
    )
  }
}

function detectKind(raw: unknown): { kind: FormatKind; version: number; envelope: Record<string, unknown> | null; rows: unknown[] } {
  if (Array.isArray(raw)) {
    return { kind: LEGACY_FORMAT_KIND, version: 0, envelope: null, rows: raw }
  }
  const obj = asRecord(raw)
  if (!obj) {
    throw new ExchangeParseError('无法识别的交换文件：顶层既不是观察记录数组，也不是带 format 的交换信封')
  }
  if (obj.format === EXCHANGE_FORMAT || obj.format === 'xilong.exchange' || obj.kind === 'xilong-exchange') {
    const version = typeof obj.version === 'number' ? obj.version : Number(obj.version)
    if (!Number.isFinite(version) || version < 1) {
      throw new ExchangeParseError('新版交换文件缺少有效的版本号（version）')
    }
    const rows = obj.records ?? obj.observations ?? obj.items
    if (!Array.isArray(rows)) {
      throw new ExchangeParseError('新版交换文件缺少 records 记录数组')
    }
    return { kind: V2_FORMAT_KIND, version, envelope: obj, rows }
  }
  // 兼容「{ records: [...] }」之类的无版本容器，按旧版处理
  const rows = obj.records ?? obj.observations ?? obj.items
  if (Array.isArray(rows)) {
    return { kind: LEGACY_FORMAT_KIND, version: 0, envelope: obj, rows }
  }
  throw new ExchangeParseError(
    '不支持的交换文件格式：需要旧手机导出的记录数组（field-notebook.json）或 xilong.inspection-exchange 版本化信封',
  )
}

/**
 * 把任意一种受支持的文件载荷规范化为迁移记录。
 * 旧版四个关键字段（记录 id / 点位 / 时间 / 缺定位状态）在这里强制保留。
 */
export function buildImport(raw: unknown, options: ImportOptions = {}, now: Clock = () => new Date().toISOString()): BuiltImport {
  const { kind, version, envelope, rows } = detectKind(raw)
  const at = options.at ?? now()
  const receivedAt = options.receivedAt ?? at
  const hashInput = options.contentHash ?? stableStringify(raw)
  const contentHash = fnv1aHex(hashInput)
  const fileName = options.fileName?.trim() || (kind === LEGACY_FORMAT_KIND ? 'field-notebook.json' : `xilong-exchange-v${version}.json`)
  const fileId = `file_${kind === LEGACY_FORMAT_KIND ? 'v0' : `v${version}`}_${contentHash.slice(0, 12)}`

  const meetingId =
    options.meetingId?.trim() || pickString(envelope ?? {}, ['meetingId', 'meeting_id', 'exchangeId'])
  const meetingName =
    options.meetingName?.trim() || pickString(envelope ?? {}, ['meetingName', 'meeting_name'])
  const issuedAt = pickString(envelope ?? {}, ['issuedAt', 'issued_at', 'createdAt'])
  const envelopeReceivedAt = pickString(envelope ?? {}, ['receivedAt', 'received_at'])

  const file: ExchangeFileMeta = {
    fileId,
    fileName,
    format: kind,
    version: kind === LEGACY_FORMAT_KIND ? 0 : version,
    formatLabel: kind === LEGACY_FORMAT_KIND ? '旧版·无版本手机导出' : `新版·西垄交换文件 v${version}`,
    meetingId,
    meetingName,
    issuedAt,
    receivedAt,
    envelopeReceivedAt,
    importedAt: at,
    contentHash,
    recordCount: rows.length,
  }

  const warnings: string[] = []
  const records: NormalizedRecord[] = rows.map((row, index) => normalizeRow(row, kind, version, file, index, warnings))

  if (records.length === 0) warnings.push('文件中没有任何观察记录')
  return { file, records, warnings }
}

function normalizeRow(
  row: unknown,
  kind: FormatKind,
  version: number,
  file: ExchangeFileMeta,
  index: number,
  warnings: string[],
): NormalizedRecord {
  const obj = asRecord(row)
  if (!obj) {
    throw new ExchangeParseError(`第 ${index + 1} 条记录不是 JSON 对象，无法迁移`)
  }

  const fileOwnRecordId = pickString(obj, ['recordId', 'id', 'observationId'])
  const originId =
    kind === V2_FORMAT_KIND
      ? pickString(obj, ['originRecordId', 'origin_id', 'sourceRecordId']) ?? fileOwnRecordId
      : fileOwnRecordId
  if (!originId) {
    throw new ExchangeParseError(`第 ${index + 1} 条记录缺少记录 id，无法保留旧文件记录标识`)
  }

  const pointCode = pickString(obj, ['site', 'pointCode', 'point', 'pointName', 'locationName'])
  if (!pointCode) {
    throw new ExchangeParseError(`记录 ${originId} 缺少点位（site/pointCode），无法迁移`)
  }

  const observedAtRaw = pickString(obj, ['created', 'observedAt', 'observed_at', 'time', 'recordedAt']) ?? ''
  const observedMs = parseTime(observedAtRaw)
  if (!observedAtRaw || observedMs === null) {
    throw new ExchangeParseError(`记录 ${originId} 的时间（created/observedAt）缺失或无法解析：${String(observedAtRaw)}`)
  }
  const observedAt = new Date(observedMs).toISOString()

  const location = pickGeo(obj)
  const explicitMissing = obj.locationMissing === true || obj.missingLocation === true || obj.locationMissing === 'true'
  const locationMissing = explicitMissing || location === null
  if (locationMissing && !explicitMissing) {
    warnings.push(`记录 ${originId}（点位 ${pointCode}）未携带坐标，已标记为缺定位状态`)
  }

  const note = pickString(obj, ['note', 'notes', 'observation', 'content', 'remark']) ?? ''
  const pointName = pickString(obj, ['pointName', 'siteName'])

  const confirmation = asRecord(obj.confirmation) ?? asRecord(obj.confirm)
  const declaredConfirmedAt =
    (confirmation && pickString(confirmation, ['confirmedAt', 'at', 'time'])) ??
    pickString(obj, ['confirmedAt', 'confirmationAt'])
  const declaredConfirmedBy = confirmation ? pickString(confirmation, ['confirmedBy', 'by', 'operator']) : undefined
  const source = asRecord(obj.source)
  const sourceLineage = pickString(source ?? {}, ['lineage', 'type', 'channel']) ?? pickString(obj, ['sourceLineage'])

  const newRecordId =
    kind === V2_FORMAT_KIND && fileOwnRecordId && fileOwnRecordId !== originId ? fileOwnRecordId : undefined

  const preservedComplete = Boolean(originId && pointCode && observedAtRaw && (locationMissing === true || location !== null))

  return {
    fileId: file.fileId,
    originId,
    recordId: originId,
    newRecordId,
    pointCode,
    pointName,
    observedAtRaw,
    observedAt,
    locationMissing,
    location,
    note,
    declaredConfirmedAt,
    declaredConfirmedBy,
    sourceLineage,
    sourceVerified: kind === LEGACY_FORMAT_KIND, // 旧机导出本身就是来源底单
    sourceReason: kind === LEGACY_FORMAT_KIND ? '旧手机导出原始记录' : '待与旧版导出记录 id 核对',
    preservedComplete,
    raw: row,
  }
}

/** 生成稳定的交付键与材料键 */
export function deliveryIdFor(fileId: string, originId: string): string {
  return `dlv_${fileId.replace(/^file_/, '').slice(0, 24)}_${fnv1aHex(originId).slice(0, 10)}`
}
export function observationKeyFor(originId: string): string {
  return `obs:${originId}`
}
export function materialIdFor(observationKey: string): string {
  return `mat:${observationKey.replace(/^obs:/, '')}`
}

/* ------------------------------------------------------------------ */
/* 台账                                                                */
/* ------------------------------------------------------------------ */

export function createInitialState(now: Clock = () => new Date().toISOString()): LedgerState {
  const at = now()
  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    createdAt: at,
    updatedAt: at,
    files: [],
    records: [],
    deliveries: {},
    materials: {},
    conflicts: [],
    reviews: [],
    journal: [],
    seq: 0,
  }
}

const STATE_LABEL: Record<DeliveryState, string> = {
  received: '已接收',
  opened: '已打开（未领用）',
  claimed: '已领用',
  verified: '核认已生效',
}

export function deliveryStateLabel(state: DeliveryState): string {
  return STATE_LABEL[state]
}

export class ExchangeLedger {
  state: LedgerState
  private clock: Clock

  constructor(options: { state?: LedgerState; clock?: Clock } = {}) {
    this.clock = options.clock ?? (() => new Date().toISOString())
    this.state = options.state ?? createInitialState(this.clock)
  }

  private now(at?: string): string {
    return at ?? this.clock()
  }

  private nextSeq(): number {
    this.state.seq += 1
    return this.state.seq
  }

  private log(type: string, message: string, payload?: Record<string, unknown>, at?: string): LedgerEvent {
    const event: LedgerEvent = { seq: this.nextSeq(), at: this.now(at), type, message, ...(payload ? { payload } : {}) }
    this.state.journal.push(event)
    this.state.updatedAt = event.at
    return event
  }

  reset(): void {
    this.state = createInitialState(this.clock)
  }

  /* ---------------- 查询 ---------------- */

  fileById(fileId: string): ExchangeFileMeta | undefined {
    return this.state.files.find((f) => f.fileId === fileId)
  }

  recordOf(delivery: Delivery): NormalizedRecord | undefined {
    return this.state.records.find((r) => r.fileId === delivery.fileId && r.originId === delivery.originId)
  }

  findDeliveryByPoint(pointCode: string, fileId?: string): Delivery | undefined {
    const candidates = Object.values(this.state.deliveries).filter((d) => {
      const material = this.state.materials[d.observationKey]
      if (material?.pointCode !== pointCode) return false
      return fileId ? d.fileId === fileId : true
    })
    return candidates[0]
  }

  deliveriesOfPoint(pointCode: string): Delivery[] {
    return Object.values(this.state.deliveries).filter((d) => this.state.materials[d.observationKey]?.pointCode === pointCode)
  }

  stats() {
    const materials = Object.values(this.state.materials)
    const interrupted = Object.values(this.state.deliveries).flatMap((d) =>
      d.attempts.filter((a) => a.status === 'interrupted'),
    ).length
    return {
      files: this.state.files.length,
      legacyFiles: this.state.files.filter((f) => f.format === LEGACY_FORMAT_KIND).length,
      v2Files: this.state.files.filter((f) => f.format === V2_FORMAT_KIND).length,
      records: this.state.records.length,
      materials: materials.length,
      effective: materials.filter((m) => m.status === 'effective').length,
      anomaly: this.state.reviews.filter((r) => r.status === 'open').length,
      conflicts: this.state.conflicts.filter((c) => !c.resolved).length,
      interrupted,
      claimed: Object.values(this.state.deliveries).filter((d) => d.state === 'claimed' || d.state === 'verified').length,
    }
  }

  /** 追溯某个点位 / 观察键：哪份文件真正交付、迁移字段是否一致 */
  trace(keyOrPoint: string): TraceResult {
    const key = keyOrPoint.startsWith('obs:')
      ? keyOrPoint
      : observationKeyFor(this.findOriginIdByPoint(keyOrPoint) ?? keyOrPoint)
    const material = this.state.materials[key]
    const deliveries = material
      ? material.deliveryIds.map((id) => this.state.deliveries[id]).filter(Boolean)
      : this.deliveriesOfPoint(keyOrPoint)

    const chain: TraceChainItem[] = deliveries.map((delivery) => {
      const file = this.fileById(delivery.fileId)
      const record = this.state.records.find((r) => r.fileId === delivery.fileId && r.originId === delivery.originId)
      return {
        delivery,
        file,
        record,
        isEffective: material?.conclusion?.effectiveDeliveryId === delivery.deliveryId,
        stateLabel: deliveryStateLabel(delivery.state),
      }
    })

    const effectiveDeliveryId = material?.conclusion?.effectiveDeliveryId
    const effectiveFile = effectiveDeliveryId
      ? this.fileById(this.state.deliveries[effectiveDeliveryId]?.fileId ?? '')
      : undefined

    const conflicts = this.state.conflicts.filter((c) => c.observationKey === key)
    const reviews = this.state.reviews.filter((r) => r.observationKey === key)
    const fieldChecks = this.buildFieldChecks(chain)
    return { key, material, chain, effectiveFile, conflicts, reviews, fieldChecks }
  }

  private findOriginIdByPoint(pointCode: string): string | undefined {
    return Object.values(this.state.materials).find((m) => m.pointCode === pointCode)?.originId
  }

  private buildFieldChecks(chain: TraceChainItem[]): FieldPreservationCheck[] {
    const items = chain.filter((c) => c.record && c.file)
    const check = (
      field: FieldPreservationCheck['field'],
      label: string,
      read: (r: NormalizedRecord) => string,
    ): FieldPreservationCheck => {
      const values = items.map((c) => ({
        fileId: c.file!.fileId,
        fileName: c.file!.fileName,
        value: read(c.record!),
        missing: read(c.record!) === '',
      }))
      const nonEmpty = values.map((v) => v.value).filter((v) => v !== '')
      const preserved = nonEmpty.length > 0 && new Set(nonEmpty.map((v) => normalizeCompareValue(field, v))).size === 1
      return { field, label, values, preserved: values.length > 0 && preserved }
    }
    return [
      check('recordId', '记录 id（旧 id 保留）', (r) => r.recordId),
      check('pointCode', '点位', (r) => r.pointCode),
      check('observedAt', '观察时间', (r) => r.observedAtRaw),
      check('locationMissing', '缺定位状态', (r) => String(r.locationMissing)),
      {
        field: 'location',
        label: '定位坐标',
        values: items.map((c) => ({
          fileId: c.file!.fileId,
          fileName: c.file!.fileName,
          value: c.record!.location ? `${c.record!.location.lat},${c.record!.location.lon}` : '无坐标（缺定位）',
          missing: !c.record!.location,
        })),
        preserved: true,
      },
    ]
  }

  /* ---------------- 导入 ---------------- */

  importText(text: string, options: ImportOptions = {}): ImportResult {
    const raw = parseExchangeText(text)
    return this.importPayload(raw, options)
  }

  importPayload(raw: unknown, options: ImportOptions = {}): ImportResult {
    const built = buildImport(raw, options, (() => this.clock()) as Clock)
    const { file, records, warnings } = built

    const existing = this.fileById(file.fileId)
    if (existing) {
      this.log('file.reimported', `文件「${file.fileName}」内容指纹未变，重复接收已幂等忽略（${existing.recordCount} 条）`, {
        fileId: file.fileId,
      }, options.at)
      return {
        ok: true,
        message: `文件「${file.fileName}」此前已接收，未重复入账`,
        imported: false,
        duplicated: true,
        file: existing,
        recordCount: existing.recordCount,
        materialKeys: [],
        warnings,
        conflicts: this.state.conflicts.filter((c) => !c.resolved),
      }
    }

    file.importedAt = this.now(options.at)
    file.receivedAt = options.receivedAt ?? file.receivedAt
    this.state.files.push(file)
    this.log(
      'file.imported',
      `接收${file.formatLabel}文件「${file.fileName}」：${records.length} 条记录${file.meetingName ? `，巡田会「${file.meetingName}」` : ''}`,
      { fileId: file.fileId, format: file.format, version: file.version },
      options.at,
    )

    const materialKeys: string[] = []
    for (const record of records) {
      this.state.records.push(record)

      const observationKey = observationKeyFor(record.originId)
      const deliveryId = deliveryIdFor(file.fileId, record.originId)
      if (!this.state.deliveries[deliveryId]) {
        const delivery: Delivery = {
          deliveryId,
          fileId: file.fileId,
          originId: record.originId,
          observationKey,
          state: 'received',
          attempts: [],
          events: [
            {
              seq: this.nextSeq(),
              at: this.now(options.at),
              type: 'delivery.received',
              message: `记录 ${record.pointCode}（原 id ${record.originId}）随文件「${file.fileName}」接收`,
            },
          ],
        }
        this.state.deliveries[deliveryId] = delivery
        this.log('delivery.received', `点位 ${record.pointCode} 的接收交付已登记（${file.fileName}）`, {
          deliveryId,
          fileId: file.fileId,
          pointCode: record.pointCode,
        }, options.at)
      }

      const material = this.upsertMaterial(record, file, options.at)
      if (!materialKeys.includes(observationKey)) materialKeys.push(observationKey)
      if (!material.deliveryIds.includes(deliveryId)) material.deliveryIds.push(deliveryId)
    }

    // 跨文件来源核对 + 状态归并（处理新版先于旧版导入的顺序问题）
    this.reverifySources(options.at)
    for (const key of materialKeys) this.evaluateConflict(key, options.at)

    this.state.updatedAt = this.now(options.at)
    const openConflicts = this.state.conflicts.filter((c) => !c.resolved)
    return {
      ok: true,
      message: `已导入「${file.fileName}」，迁移 ${records.length} 条记录；${this.stats().anomaly} 条异常待核，${openConflicts.length} 组确认时间冲突留痕`,
      imported: true,
      duplicated: false,
      file,
      recordCount: records.length,
      materialKeys,
      warnings,
      conflicts: openConflicts,
    }
  }

  private upsertMaterial(record: NormalizedRecord, file: ExchangeFileMeta, at?: string): ObservationMaterial {
    const key = observationKeyFor(record.originId)
    const existing = this.state.materials[key]
    if (existing) {
      existing.deliveryIds = Array.from(new Set([...existing.deliveryIds, deliveryIdFor(file.fileId, record.originId)]))
      // 以旧版导出的字段为权威回填，缺失才补
      if (file.format === LEGACY_FORMAT_KIND) {
        existing.originId = record.originId
        existing.pointCode = record.pointCode
        existing.observedAt = record.observedAt
        existing.observedAtRaw = record.observedAtRaw
        existing.locationMissing = record.locationMissing
        existing.location = record.location
        if (record.note) existing.note = record.note
      } else {
        if (!existing.pointName && record.pointName) existing.pointName = record.pointName
        if (record.location && !existing.location) existing.location = record.location
        if (record.locationMissing) existing.locationMissing = true
      }
      existing.updatedAt = this.now(at)
      return existing
    }

    const material: ObservationMaterial = {
      observationKey: key,
      originId: record.originId,
      pointCode: record.pointCode,
      pointName: record.pointName,
      observedAt: record.observedAt,
      observedAtRaw: record.observedAtRaw,
      locationMissing: record.locationMissing,
      location: record.location,
      note: record.note,
      deliveryIds: [deliveryIdFor(file.fileId, record.originId)],
      sourceVerified: record.sourceVerified,
      reviewReason: record.sourceReason,
      status: record.sourceVerified ? 'qualified' : 'anomaly',
      updatedAt: this.now(at),
    }
    this.state.materials[key] = material
    if (!record.sourceVerified) this.ensureReview(material, record, at)
    return material
  }

  /**
   * 重新核对所有记录的来源：
   * 旧机导出记录天然可信；新版记录必须能凭保留的 originRecordId
   * 在某个旧版文件中找到同一记录 id，才算来源可核对。
   */
  reverifySources(at?: string): void {
    const legacyOriginIds = new Set(
      this.state.records
        .filter((r) => this.fileById(r.fileId)?.format === LEGACY_FORMAT_KIND)
        .map((r) => r.originId),
    )

    for (const record of this.state.records) {
      const file = this.fileById(record.fileId)
      if (!file) continue
      if (file.format === LEGACY_FORMAT_KIND) {
        record.sourceVerified = true
        record.sourceReason = '旧手机导出原始记录'
        continue
      }
      const matchedLegacy = legacyOriginIds.has(record.originId)
      record.sourceVerified = matchedLegacy
      record.sourceReason = matchedLegacy
        ? `已与旧版文件中的记录 id ${record.originId} 核对一致`
        : `未在任何已接收的旧版无版本导出中找到记录 id ${record.originId}，来源链无法核对`
    }

    for (const material of Object.values(this.state.materials)) {
      const chainRecords = material.deliveryIds
        .map((id) => this.state.deliveries[id])
        .filter(Boolean)
        .map((d) =>
          this.state.records.find((r) => r.fileId === d.fileId && r.originId === d.originId),
        )
        .filter((r): r is NormalizedRecord => Boolean(r))

      const allVerified = chainRecords.every((r) => r.sourceVerified)
      const anyUnverified = chainRecords.some((r) => !r.sourceVerified)
      material.sourceVerified = allVerified

      if (material.conclusion) {
        material.status = 'effective'
        continue
      }
      if (anyUnverified) {
        material.status = 'anomaly'
        const bad = chainRecords.find((r) => !r.sourceVerified)
        material.reviewReason = bad?.sourceReason ?? '来源无法核对'
        this.ensureReview(material, bad ?? chainRecords[0], at)
      } else if (material.status === 'anomaly') {
        // 之前因缺旧版文件被判异常，现在跨文件核对上了 → 自动销项但保留回查理由留痕
        material.status = 'qualified'
        const open = this.state.reviews.find((r) => r.observationKey === material.observationKey && r.status === 'open')
        if (open) {
          open.status = 'resolved-qualified'
          open.resolvedAt = this.now(at)
          open.resolutionNote = `后续接收的旧版文件含同一记录 id ${material.originId}，来源链核对一致，合格记录可单独办理`
          material.reviewId = undefined
          this.log('review.resolved', `点位 ${material.pointCode} 的来源异常已由旧版记录核对销项（回查理由保留）`, {
            reviewId: open.reviewId,
          }, at)
        }
      } else if (material.status === 'pending') {
        material.status = 'qualified'
      }
      material.updatedAt = this.now(at)
    }
  }

  private ensureReview(material: ObservationMaterial, record: NormalizedRecord | undefined, at?: string): ReviewCase {
    const existing = this.state.reviews.find(
      (r) => r.observationKey === material.observationKey && r.status === 'open',
    )
    if (existing) {
      material.reviewId = existing.reviewId
      return existing
    }
    const reason =
      record?.sourceReason ??
      `记录 ${material.originId}（点位 ${material.pointCode}）来源无法核对：缺少可对上的旧手机导出记录 id 或巡田会签发链，需回查签发底单与旧机导出包`
    const review: ReviewCase = {
      reviewId: makeId('rev'),
      observationKey: material.observationKey,
      pointCode: material.pointCode,
      reason: `【回查理由】${reason}。处理要求：合格记录可单独办理；本异常材料在回查结论登记前独立待核，不与其他记录合并出结论。`,
      status: 'open',
      createdAt: this.now(at),
    }
    this.state.reviews.push(review)
    material.reviewId = review.reviewId
    this.log('review.opened', `点位 ${material.pointCode} 登记为异常材料，保留回查理由并独立待核`, {
      reviewId: review.reviewId,
      observationKey: material.observationKey,
    }, at)
    return review
  }

  /** 人工回查结论：核对合格 → 放行；维持异常 → 继续独立待核 */
  resolveReview(reviewId: string, decision: 'qualified' | 'keep-anomaly', note: string, options: MutationOptions = {}): OpResult {
    const review = this.state.reviews.find((r) => r.reviewId === reviewId)
    if (!review) return { ok: false, message: '没有找到对应的回查案件', code: 'REVIEW_NOT_FOUND' }
    if (review.status !== 'open') return { ok: false, message: '该回查案件已有结论', code: 'REVIEW_CLOSED' }
    review.resolvedAt = this.now(options.at)
    review.resolutionNote = note.trim() || (decision === 'qualified' ? '回查确认来源真实，准予归入' : '回查仍无法核对，维持异常待核')
    const material = this.state.materials[review.observationKey]
    if (decision === 'qualified') {
      review.status = 'resolved-qualified'
      if (material && !material.conclusion) {
        material.status = 'qualified'
        material.sourceVerified = true
      }
      this.log('review.resolved', `点位 ${review.pointCode} 回查合格：${review.resolutionNote}`, { reviewId }, options.at)
      return { ok: true, message: `异常材料 ${review.pointCode} 已回查合格，可继续领用核认` }
    }
    review.status = 'kept-anomaly'
    if (material) material.status = 'anomaly'
    this.log('review.kept', `点位 ${review.pointCode} 维持异常待核：${review.resolutionNote}`, { reviewId }, options.at)
    return { ok: true, message: `点位 ${review.pointCode} 维持异常，继续独立待核` }
  }

  /* ---------------- 领用 / 核认 ---------------- */

  private requireDelivery(deliveryId: string): Delivery | undefined {
    return this.state.deliveries[deliveryId]
  }

  /** 打开查看一条交付记录（只打开 ≠ 正式领用） */
  openDelivery(deliveryId: string, options: MutationOptions = {}): ClaimResult {
    const delivery = this.requireDelivery(deliveryId)
    if (!delivery) return { ok: false, message: '没有找到该交付记录', code: 'DELIVERY_NOT_FOUND' }
    const wasReceived = delivery.state === 'received'
    if (wasReceived) {
      delivery.state = 'opened'
      delivery.openedAt = this.now(options.at)
      delivery.events.push({ seq: this.nextSeq(), at: delivery.openedAt, type: 'delivery.opened', message: '接班界面打开查看，尚未正式领用' })
      this.log('delivery.opened', `点位 ${this.pointOf(delivery)} 的记录被打开查看（未领用）`, { deliveryId }, options.at)
    }
    return { ok: true, message: '已打开记录（仅查看，未领用）', delivery, material: this.state.materials[delivery.observationKey], already: !wasReceived }
  }

  /** 正式领用：把某份文件对某条原观察的交付领到接班人名下 */
  claimDelivery(deliveryId: string, options: MutationOptions = {}): ClaimResult {
    const delivery = this.requireDelivery(deliveryId)
    if (!delivery) return { ok: false, message: '没有找到该交付记录', code: 'DELIVERY_NOT_FOUND' }
    const actor = options.actor?.trim() || ACTOR_DEFAULT
    if (delivery.state === 'verified') {
      return { ok: true, message: `该交付已核认生效（${this.pointOf(delivery)}）`, delivery, material: this.state.materials[delivery.observationKey], already: true }
    }
    if (delivery.state === 'claimed') {
      return { ok: true, message: `该记录已由 ${delivery.claimedBy ?? actor} 领用，可继续提交核认`, delivery, material: this.state.materials[delivery.observationKey], already: true }
    }
    delivery.state = 'claimed'
    delivery.claimedAt = this.now(options.at)
    delivery.claimedBy = actor
    delivery.events.push({
      seq: this.nextSeq(),
      at: delivery.claimedAt,
      type: 'delivery.claimed',
      message: `正式领用（领用人：${actor}）`,
      actor,
    })
    this.log('delivery.claimed', `点位 ${this.pointOf(delivery)} 已由 ${actor} 从文件「${this.fileNameOf(delivery)}」正式领用`, {
      deliveryId,
      fileId: delivery.fileId,
      actor,
    }, options.at)
    return { ok: true, message: `已领用 ${this.pointOf(delivery)}（来源文件：${this.fileNameOf(delivery)}）`, delivery, material: this.state.materials[delivery.observationKey] }
  }

  /**
   * 核认第一阶段：登记提交意图与回执号。
   * 若页面在这之后、commit 之前关闭/掉线，reconcile 会把它判为未生效中断。
   */
  beginVerification(deliveryId: string, options: MutationOptions = {}): VerifyResult {
    const delivery = this.requireDelivery(deliveryId)
    if (!delivery) return { ok: false, message: '没有找到该交付记录', code: 'DELIVERY_NOT_FOUND' }
    const committed = delivery.attempts.find((a) => a.status === 'committed')
    if (committed) {
      return { ok: true, message: '该交付已有生效核认，无需重复提交', receiptId: committed.receiptId, attempt: committed, delivery, material: this.state.materials[delivery.observationKey], deduped: true }
    }
    const inFlight = delivery.attempts.find((a) => a.status === 'in_flight')
    if (inFlight) {
      return { ok: true, message: '已有一笔核认提交在途，沿用原回执号', receiptId: inFlight.receiptId, attempt: inFlight, delivery, material: this.state.materials[delivery.observationKey] }
    }
    if (delivery.state === 'received' || delivery.state === 'opened') {
      this.claimDelivery(deliveryId, options)
    }
    const receiptId = options.receiptId ?? makeId('rcp')
    const attempt: VerificationAttempt = {
      receiptId,
      idempotencyKey: options.idempotencyKey ?? receiptId,
      deliveryId,
      actor: options.actor?.trim() || delivery.claimedBy || ACTOR_DEFAULT,
      startedAt: this.now(options.at),
      status: 'in_flight',
    }
    delivery.attempts.push(attempt)
    delivery.events.push({ seq: this.nextSeq(), at: attempt.startedAt, type: 'verification.started', message: `提交巡检核认，等待完成回执（回执号 ${receiptId}）`, actor: attempt.actor })
    this.log('verification.started', `点位 ${this.pointOf(delivery)} 的巡检核认已提交，回执 ${receiptId}（提交后若掉线，重开可对账）`, {
      deliveryId,
      receiptId,
      observationKey: delivery.observationKey,
    }, options.at)
    return { ok: true, message: '核认已提交，等待完成回执', receiptId, attempt, delivery, material: this.state.materials[delivery.observationKey] }
  }

  /** 核认第二阶段：回执落盘，归并出唯一正式材料结论 */
  commitVerification(receiptIdOrDeliveryId: string, options: MutationOptions = {}): VerifyResult {
    const { delivery, attempt } = this.findAttempt(receiptIdOrDeliveryId)
    if (!delivery || !attempt) return { ok: false, message: '没有找到对应的核认提交或回执', code: 'RECEIPT_NOT_FOUND' }
    if (attempt.status === 'committed') {
      const material = this.state.materials[delivery.observationKey]
      return {
        ok: true,
        message: '该回执已完成，结论原样有效',
        receiptId: attempt.receiptId,
        attempt,
        delivery,
        material,
        conclusion: material?.conclusion,
        deduped: Boolean(material?.conclusion?.effectiveDeliveryId !== delivery.deliveryId),
      }
    }
    if (attempt.status === 'interrupted') {
      return { ok: false, message: '该提交已因掉线中断，请重新发起核认', code: 'ATTEMPT_INTERRUPTED', receiptId: attempt.receiptId, attempt, delivery }
    }

    const material = this.state.materials[delivery.observationKey]
    if (material && material.status === 'anomaly' && material.reviewId) {
      const review = this.state.reviews.find((r) => r.reviewId === material.reviewId && r.status === 'open')
      if (review) {
        return {
          ok: false,
          code: 'SOURCE_UNVERIFIED',
          message: `点位 ${material.pointCode} 来源无法核对，异常材料须先登记回查结论，不能直接核认归入`,
          delivery,
          material,
        }
      }
    }

    attempt.status = 'committed'
    attempt.committedAt = this.now(options.at)
    attempt.actor = options.actor?.trim() || attempt.actor
    delivery.state = 'verified'
    delivery.events.push({ seq: this.nextSeq(), at: attempt.committedAt, type: 'verification.committed', message: `完成回执到达（${attempt.receiptId}），巡检核认生效`, actor: attempt.actor })
    this.log('verification.committed', `点位 ${this.pointOf(delivery)} 核认完成，回执 ${attempt.receiptId} 已落盘`, {
      deliveryId: delivery.deliveryId,
      receiptId: attempt.receiptId,
    }, options.at)

    // 同一原观察已有正式结论 → 只登记重复核认，绝不再出第二份结论
    if (material?.conclusion) {
      attempt.deduped = true
      attempt.duplicateMaterialId = material.conclusion.materialId
      delivery.events.push({
        seq: this.nextSeq(),
        at: attempt.committedAt,
        type: 'verification.duplicate',
        message: `同一原观察已由文件「${material.conclusion.effectiveFileName}」交付并出具结论（回执 ${material.conclusion.receiptId}），本次重复提交不产生新结论`,
        actor: attempt.actor,
      })
      this.log('material.duplicate', `点位 ${material.pointCode} 经另一文件重复核认，正式材料结论保持唯一（${material.conclusion.materialId}）`, {
        observationKey: material.observationKey,
        effectiveDeliveryId: material.conclusion.effectiveDeliveryId,
        duplicateDeliveryId: delivery.deliveryId,
      }, options.at)
      this.evaluateConflict(material.observationKey, options.at)
      return {
        ok: true,
        message: `同一原观察 ${material.pointCode} 已由文件「${material.conclusion.effectiveFileName}」交付并出具结论（回执 ${material.conclusion.receiptId}），本次重复提交不产生新结论`,
        receiptId: attempt.receiptId,
        attempt,
        delivery,
        material,
        conclusion: material.conclusion,
        deduped: true,
      }
    }

    const file = this.fileById(delivery.fileId)
    const conclusion: MaterialConclusion = {
      materialId: materialIdFor(delivery.observationKey),
      observationKey: delivery.observationKey,
      conclusion: '合格归入正式材料',
      effectiveDeliveryId: delivery.deliveryId,
      effectiveFileId: delivery.fileId,
      effectiveFileName: file?.fileName ?? delivery.fileId,
      receiptId: attempt.receiptId,
      actor: attempt.actor,
      concludedAt: attempt.committedAt,
      formatVersion: file?.version ?? 0,
    }
    if (material) {
      material.conclusion = conclusion
      material.status = 'effective'
      material.updatedAt = attempt.committedAt
      const openReview = this.state.reviews.find((r) => r.observationKey === material.observationKey && r.status === 'open')
      if (openReview) {
        openReview.status = 'resolved-qualified'
        openReview.resolvedAt = attempt.committedAt
        openReview.resolutionNote = '核认生效，材料正式归入'
        material.reviewId = undefined
      }
    }
    this.log('material.concluded', `点位 ${this.pointOf(delivery)} 正式归入巡检材料：${conclusion.materialId}，唯一结论，交付文件「${conclusion.effectiveFileName}」`, {
      materialId: conclusion.materialId,
      observationKey: delivery.observationKey,
      effectiveDeliveryId: delivery.deliveryId,
      receiptId: attempt.receiptId,
    }, options.at)
    this.evaluateConflict(delivery.observationKey, options.at)
    return {
      ok: true,
      message: `巡检核认完成，${this.pointOf(delivery)} 已正式归入材料（回执 ${attempt.receiptId}）`,
      receiptId: attempt.receiptId,
      attempt,
      delivery,
      material,
      conclusion,
      deduped: false,
    }
  }

  /** 高层动作：领用（如需）→ 提交 → 落盘回执，一次完成 */
  submitVerification(deliveryId: string, options: MutationOptions = {}): VerifyResult {
    const delivery = this.requireDelivery(deliveryId)
    if (!delivery) return { ok: false, message: '没有找到该交付记录', code: 'DELIVERY_NOT_FOUND' }
    if (delivery.state !== 'claimed') {
      const claimed = this.claimDelivery(deliveryId, options)
      if (!claimed.ok) return { ok: false, message: claimed.message }
    }
    const begun = this.beginVerification(deliveryId, options)
    if (!begun.ok || !begun.receiptId) return begun
    return this.commitVerification(begun.receiptId, options)
  }

  /**
   * 重开/加载时对账：
   *  - 只有 intent 没有 commit 的核认 → 标记中断（未生效，可继续）
   *  - 已 commit 的结论 → 作为可原样找回的完成回执返回
   */
  reconcile(at?: string): ReconcileReport {
    const report: ReconcileReport = { interrupted: [], recovered: [], conflicts: this.state.conflicts.filter((c) => !c.resolved).length }
    let changed = false
    for (const delivery of Object.values(this.state.deliveries)) {
      const point = this.pointOf(delivery)
      for (const attempt of delivery.attempts) {
        if (attempt.status === 'in_flight') {
          attempt.status = 'interrupted'
          delivery.events.push({
            seq: this.nextSeq(),
            at: this.now(at),
            type: 'verification.interrupted',
            message: `重开对账：回执 ${attempt.receiptId} 在完成前未获落盘确认，本次核认未生效，可从重新接收的记录继续办理`,
          })
          this.log('verification.interrupted', `点位 ${point} 的核认 ${attempt.receiptId} 因页面关闭/掉线中断，未产生正式结论`, {
            deliveryId: delivery.deliveryId,
            receiptId: attempt.receiptId,
          }, at)
          report.interrupted.push({
            deliveryId: delivery.deliveryId,
            receiptId: attempt.receiptId,
            observationKey: delivery.observationKey,
            pointCode: point,
            reason: '完成回执出现前关闭接班页或掉线，提交意图已留痕但核认未生效',
          })
          changed = true
        }
      }
      const material = this.state.materials[delivery.observationKey]
      if (material?.conclusion && material.conclusion.effectiveDeliveryId === delivery.deliveryId) {
        report.recovered.push({
          materialId: material.conclusion.materialId,
          observationKey: material.observationKey,
          pointCode: material.pointCode,
          receiptId: material.conclusion.receiptId,
          effectiveFileId: material.conclusion.effectiveFileId,
          effectiveFileName: material.conclusion.effectiveFileName,
          concludedAt: material.conclusion.concludedAt,
        })
      }
    }
    this.reverifySources(at)
    for (const key of Object.keys(this.state.materials)) this.evaluateConflict(key, at)
    report.conflicts = this.state.conflicts.filter((c) => !c.resolved).length
    if (changed) this.log('ledger.reconciled', `重开对账完成：${report.interrupted.length} 笔中断待续，${report.recovered.length} 份生效材料可找回`, undefined, at)
    return report
  }

  resolveConflict(conflictId: string, resolution: string, at?: string): OpResult {
    const conflict = this.state.conflicts.find((c) => c.conflictId === conflictId)
    if (!conflict) return { ok: false, message: '没有找到该冲突记录', code: 'CONFLICT_NOT_FOUND' }
    conflict.resolved = true
    conflict.resolution = resolution.trim() || '两种确认时间并列保留，正式结论以已持久化生效的核认为准'
    this.log('conflict.resolved', `点位 ${conflict.pointCode} 的确认时间冲突已处理：${conflict.resolution}`, { conflictId }, at)
    return { ok: true, message: '冲突处理结论已留痕' }
  }

  /* ---------------- 冲突检测 ---------------- */

  private evaluateConflict(observationKey: string, at?: string): void {
    const material = this.state.materials[observationKey]
    if (!material) return
    const chain = this.trace(observationKey)
    const sides: ConflictSide[] = []
    for (const item of chain.chain) {
      if (!item.file) continue
      if (item.record?.declaredConfirmedAt) {
        sides.push({
          fileId: item.file.fileId,
          fileName: item.file.fileName,
          formatLabel: item.file.formatLabel,
          at: item.record.declaredConfirmedAt,
          channel: item.file.format === V2_FORMAT_KIND ? '新版文件携带的巡田会确认时间' : '旧版文件携带的确认时间',
        })
      }
      for (const attempt of item.delivery.attempts) {
        if (attempt.status === 'committed' && attempt.committedAt) {
          sides.push({
            fileId: item.file.fileId,
            fileName: item.file.fileName,
            formatLabel: item.file.formatLabel,
            at: attempt.committedAt,
            channel: '接班机巡检核认完成回执时间',
          })
        }
      }
    }
    // 同一文件同一时间来源去重
    const dedupSides = sides.filter(
      (side, index) => sides.findIndex((s) => s.fileId === side.fileId && s.at === side.at && s.channel === side.channel) === index,
    )
    const distinctTimes = new Set(dedupSides.map((s) => normalizeCompareValue('observedAt', s.at)))
    const conflictId = `cf_${observationKey.replace(/^obs:/, '')}_confirmation`
    if (dedupSides.length >= 2 && distinctTimes.size >= 2) {
      const existing = this.state.conflicts.find((c) => c.conflictId === conflictId)
      const conflict: TimeConflict = {
        conflictId,
        observationKey,
        pointCode: material.pointCode,
        kind: 'confirmation-time',
        detectedAt: existing?.detectedAt ?? this.now(at),
        sides: dedupSides,
        reason: this.buildConflictReason(material.pointCode, dedupSides),
        resolved: existing?.resolved ?? false,
        resolution: existing?.resolution,
      }
      if (existing) {
        Object.assign(existing, conflict)
      } else {
        this.state.conflicts.push(conflict)
        this.log('conflict.detected', `点位 ${material.pointCode} 的两种文件格式确认时间冲突，已并列留痕`, {
          conflictId,
          observationKey,
          sides: dedupSides.map((s) => `${s.fileName}@${s.at}`),
        }, at)
      }
    } else if (existingConflict(this.state.conflicts, conflictId) && dedupSides.length < 2) {
      // 时间来源消失（一般不会），保留冲突记录不删除
    }
  }

  private buildConflictReason(pointCode: string, sides: ConflictSide[]): string {
    const parsed = sides
      .map((s) => ({ ...s, ms: parseTime(s.at) }))
      .filter((s): s is ConflictSide & { ms: number } => s.ms !== null)
    let deltaText = ''
    if (parsed.length >= 2) {
      const sorted = [...parsed].sort((a, b) => a.ms - b.ms)
      const deltaMin = Math.round((sorted[sorted.length - 1].ms - sorted[0].ms) / 60000)
      if (deltaMin > 0) deltaText = `，最早与最晚相差约 ${deltaMin} 分钟`
    }
    return `同一原观察 ${pointCode} 从旧版/新版两种西垄交换文件到达，收到的确认时间不一致${deltaText}；两个时间与来源文件均并列保留，正式材料只采用已持久化生效的核认结论，冲突待巡田会回查。`
  }

  /* ---------------- 导出新版迁移文件 ---------------- */

  /** 把当前台账迁移结果导出为带版本号的 v2 交换文件（同一原观察只出一条） */
  exportVersionedEnvelope(options: { exportedAt?: string; fileName?: string } = {}): { fileName: string; content: string; envelope: Record<string, unknown> } {
    const at = options.exportedAt ?? this.clock()
    const meetingIds = Array.from(new Set(this.state.files.map((f) => f.meetingId).filter((v): v is string => Boolean(v))))
    const meetingNames = Array.from(new Set(this.state.files.map((f) => f.meetingName).filter((v): v is string => Boolean(v))))
    const records = Object.values(this.state.materials).map((m) => {
      const chain = this.trace(m.observationKey).chain
      const sourceFiles = chain.map((c) => c.file).filter((f): f is ExchangeFileMeta => Boolean(f))
      return {
        recordId: materialIdFor(m.observationKey),
        originRecordId: m.originId,
        pointCode: m.pointCode,
        pointName: m.pointName ?? undefined,
        observedAt: m.observedAt,
        observedAtRaw: m.observedAtRaw,
        locationMissing: m.locationMissing,
        location: m.location,
        note: m.note,
        materialStatus: m.status,
        conclusion: m.conclusion ? { receiptId: m.conclusion.receiptId, effectiveFile: m.conclusion.effectiveFileName, concludedAt: m.conclusion.concludedAt } : undefined,
        provenance: {
          migratedFrom: sourceFiles.map((f) => ({ fileId: f.fileId, fileName: f.fileName, format: f.format, version: f.version })),
          dedupedDeliveries: m.deliveryIds.length,
          migratedAt: at,
        },
      }
    })
    const envelope = {
      format: EXCHANGE_FORMAT,
      version: EXCHANGE_VERSION,
      exchangeId: `XL-MIGRATED-${at.replace(/[:.-]/g, '').slice(0, 15)}`,
      meetingId: meetingIds[0],
      meetingName: meetingNames[0],
      exportedAt: at,
      exporter: '田间巡检记录助手·西垄交换迁移台账',
      sourceSchema: 'field-notebook versionless array + xilong.inspection-exchange v2',
      recordCount: records.length,
      records,
    }
    const fileName = options.fileName ?? `xilong-exchange-v2-migrated-${at.slice(0, 10)}.json`
    return { fileName, content: JSON.stringify(envelope, null, 2), envelope }
  }

  /* ---------------- 内部小工具 ---------------- */

  private pointOf(delivery: Delivery): string {
    return this.state.materials[delivery.observationKey]?.pointCode ?? delivery.originId
  }

  private fileNameOf(delivery: Delivery): string {
    return this.fileById(delivery.fileId)?.fileName ?? delivery.fileId
  }

  private findAttempt(receiptIdOrDeliveryId: string): { delivery?: Delivery; attempt?: VerificationAttempt } {
    for (const delivery of Object.values(this.state.deliveries)) {
      const byReceipt = delivery.attempts.find((a) => a.receiptId === receiptIdOrDeliveryId)
      if (byReceipt) return { delivery, attempt: byReceipt }
      if (delivery.deliveryId === receiptIdOrDeliveryId) {
        const latest = [...delivery.attempts].reverse().find((a) => a.status !== 'interrupted') ?? delivery.attempts.at(-1)
        return { delivery, attempt: latest }
      }
    }
    return {}
  }
}

function existingConflict(conflicts: TimeConflict[], conflictId: string): TimeConflict | undefined {
  return conflicts.find((c) => c.conflictId === conflictId)
}

/** 冲突字段比较：时间按 instant 比较，其余按字符串 */
function normalizeCompareValue(field: string, value: string): string {
  if (field === 'observedAt') {
    const ms = parseTime(value)
    return ms === null ? value : new Date(ms).toISOString()
  }
  if (field === 'locationMissing') return value === 'true' ? 'true' : 'false'
  return value.trim()
}
