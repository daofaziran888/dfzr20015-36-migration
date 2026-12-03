/**
 * 西垄交换台账的本地持久化层。
 * 台账是纯 JSON 状态，整体写入 localStorage：刷新、关闭接班页再重开都能原样找回。
 * 测试可注入内存 Storage 与固定时钟，模拟「关闭页面 → 新实例重开」。
 */
import {
  ExchangeLedger,
  LEDGER_SCHEMA_VERSION,
  type Clock,
  type ClaimResult,
  type ImportOptions,
  type ImportResult,
  type LedgerState,
  type MutationOptions,
  type ReconcileReport,
  type VerifyResult,
} from '@/domain/exchange'

export const EXCHANGE_STORAGE_KEY = 'field-patrol:exchange-ledger'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export class MemoryStorage implements StorageLike {
  private map = new Map<string, string>()
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
}

export class ExchangeStore {
  readonly storageKey: string
  private storage: StorageLike | null
  private clock: Clock
  private ledger: ExchangeLedger

  constructor(storage?: StorageLike | null, storageKey: string = EXCHANGE_STORAGE_KEY, clock?: Clock) {
    this.storageKey = storageKey
    this.storage = storage === undefined ? defaultBrowserStorage() : storage
    this.clock = clock ?? (() => new Date().toISOString())
    this.ledger = new ExchangeLedger({ state: this.readState() ?? undefined, clock: this.clock })
  }

  get state(): LedgerState {
    return this.ledger.state
  }

  /** 暴露纯领域台账（演练脚本 / 高级用法） */
  get ledgerInstance(): ExchangeLedger {
    return this.ledger
  }

  private readState(): LedgerState | null {
    if (!this.storage) return null
    const raw = this.storage.getItem(this.storageKey)
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as LedgerState
      if (!parsed || parsed.schemaVersion !== LEDGER_SCHEMA_VERSION || !Array.isArray(parsed.files)) {
        return null
      }
      return parsed
    } catch {
      return null
    }
  }

  private save(): void {
    if (!this.storage) return
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.ledger.state))
    } catch {
      // 配额不足等情况下保留内存态，界面会提示；不阻断当前办理
    }
  }

  /** 仅从持久化重新装载台账（模拟关闭页面后重开，但不触发对账） */
  reload(): void {
    this.ledger = new ExchangeLedger({ state: this.readState() ?? undefined, clock: this.clock })
  }

  /** 模拟/执行「关闭页面后重新打开」：从持久化重新装载台账并立即对账 */
  reopen(): ReconcileReport {
    this.reload()
    const report = this.ledger.reconcile()
    this.save()
    return report
  }

  reset(): void {
    this.ledger.reset()
    this.save()
  }

  importText(text: string, options?: ImportOptions): ImportResult {
    const result = this.ledger.importText(text, options)
    this.save()
    return result
  }

  importPayload(raw: unknown, options?: ImportOptions): ImportResult {
    const result = this.ledger.importPayload(raw, options)
    this.save()
    return result
  }

  openDelivery(deliveryId: string, options?: MutationOptions): ClaimResult {
    const result = this.ledger.openDelivery(deliveryId, options)
    this.save()
    return result
  }

  claimDelivery(deliveryId: string, options?: MutationOptions): ClaimResult {
    const result = this.ledger.claimDelivery(deliveryId, options)
    this.save()
    return result
  }

  beginVerification(deliveryId: string, options?: MutationOptions): VerifyResult {
    const result = this.ledger.beginVerification(deliveryId, options)
    this.save()
    return result
  }

  commitVerification(receiptIdOrDeliveryId: string, options?: MutationOptions): VerifyResult {
    const result = this.ledger.commitVerification(receiptIdOrDeliveryId, options)
    this.save()
    return result
  }

  submitVerification(deliveryId: string, options?: MutationOptions): VerifyResult {
    const result = this.ledger.submitVerification(deliveryId, options)
    this.save()
    return result
  }

  reconcile(at?: string): ReconcileReport {
    const report = this.ledger.reconcile(at)
    this.save()
    return report
  }

  resolveReview(reviewId: string, decision: 'qualified' | 'keep-anomaly', note: string, options?: MutationOptions) {
    const result = this.ledger.resolveReview(reviewId, decision, note, options)
    this.save()
    return result
  }

  resolveConflict(conflictId: string, resolution: string, at?: string) {
    const result = this.ledger.resolveConflict(conflictId, resolution, at)
    this.save()
    return result
  }

  exportVersionedEnvelope(options?: { exportedAt?: string; fileName?: string }) {
    return this.ledger.exportVersionedEnvelope(options)
  }

  trace(keyOrPoint: string) {
    return this.ledger.trace(keyOrPoint)
  }

  stats() {
    return this.ledger.stats()
  }
}

function defaultBrowserStorage(): StorageLike | null {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage as unknown as StorageLike
  if (typeof globalThis !== 'undefined' && (globalThis as { localStorage?: StorageLike }).localStorage) {
    return (globalThis as { localStorage: StorageLike }).localStorage
  }
  return null
}

/** 浏览器单例：Vue 界面与跨模块联动共用同一份台账 */
export const exchangeStore = new ExchangeStore()
