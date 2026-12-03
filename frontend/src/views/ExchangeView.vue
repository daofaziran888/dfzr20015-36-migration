<template>
  <section class="page exchange-page" data-testid="exchange-page">
    <header class="page-head">
      <div>
        <h2>西垄巡检交换文件</h2>
        <p class="page-desc">
          把旧手机导出的无版本 JSON 观察日志迁移为带版本号的巡检交换文件；旧版文件始终可读，
          同一原观察从旧版、新版分别到达时只生效一个正式材料结论。
          <span class="env-badge" data-testid="env-badge">{{ buildEnv }}</span>
        </p>
      </div>
      <div class="page-actions">
        <input
          ref="fileInput"
          type="file"
          accept=".json,application/json"
          data-testid="import-file-input"
          hidden
          @change="onPickFile"
        />
        <button class="btn primary" data-testid="pick-file" type="button" @click="pickFile">导入 JSON 文件</button>
        <button class="btn" data-testid="import-legacy-sample" type="button" @click="loadSample('legacy')">
          载入旧版示例
        </button>
        <button class="btn" data-testid="import-v2-sample" type="button" @click="loadSample('v2')">
          载入新版示例
        </button>
        <button class="btn" data-testid="export-versioned" type="button" @click="exportMigrated">
          导出新版交换文件
        </button>
        <button class="btn ghost" data-testid="reset-ledger" type="button" @click="resetAll">清空台账</button>
      </div>
    </header>

    <section class="drill-panel" data-testid="drill-panel">
      <div class="drill-head">
        <strong>J1 掉线交接演练</strong>
        <span class="muted">复现：旧机导出 → 接班机确认 J1 → 完成回执前关闭页面 → 重开从新版再领用 J1 → 核对找回/续办与异常待核</span>
      </div>
      <div class="page-actions">
        <button class="btn" data-testid="drill-a" type="button" @click="runDrill('committed-recovery')">
          演练 A：已生效 · 重开原样找回
        </button>
        <button class="btn" data-testid="drill-b" type="button" @click="runDrill('interrupted-continue')">
          演练 B：未生效 · 新版继续办理
        </button>
        <button class="btn" data-testid="drill-c" type="button" @click="runDrill('opened-only-reclaim')">
          演练 C：仅打开未领用 · 重新接收续办
        </button>
        <button class="btn ghost" data-testid="reconcile-now" type="button" @click="reconcileNow">重开对账</button>
      </div>
      <ol v-if="drillReport" class="drill-steps" data-testid="drill-steps">
        <li
          v-for="(step, index) in drillReport.steps"
          :key="index"
          :class="step.ok ? 'step-ok' : 'step-bad'"
          :data-testid="`drill-step-${index}`"
        >
          <span class="drill-mark">{{ step.ok ? '✓' : '✗' }}</span>
          <div>
            <strong>{{ step.title }}</strong>
            <p>{{ step.detail }}</p>
          </div>
        </li>
      </ol>
      <p
        v-if="drillReport"
        class="drill-verdict"
        :class="drillReport.passed ? 'ok-text' : 'error-text'"
        data-testid="drill-verdict"
      >
        演练{{ drillReport.passed ? '通过' : '存在未满足步骤' }}：J1 真正交付文件＝
        {{ drillReport.summary.j1EffectiveFile ?? '—' }}；完成回执＝
        {{ drillReport.summary.j1Receipt ?? '—' }}；正式材料结论
        {{ drillReport.summary.effectiveConclusions }} 份（J1 结论数
        {{ drillReport.summary.j1ConclusionCount }}）；异常待核
        {{ drillReport.summary.openAnomalies }} 条；确认时间冲突
        {{ drillReport.summary.openConflicts }} 组。
      </p>
    </section>

    <p v-if="message" class="banner" :class="messageKind === 'ok' ? 'banner-ok' : 'banner-warn'" data-testid="banner">
      {{ message }}
    </p>
    <p v-if="error" class="banner banner-error" data-testid="error-banner">{{ error }}</p>

    <div class="stat-row" data-testid="stats">
      <article class="stat-card">
        <span class="stat-label">接收文件（旧版 / 新版）</span>
        <strong class="stat-value" data-testid="stat-files">{{ stats.files }}（{{ stats.legacyFiles }} / {{ stats.v2Files }}）</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">迁移记录行</span>
        <strong class="stat-value" data-testid="stat-records">{{ stats.records }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">唯一正式材料结论</span>
        <strong class="stat-value" data-testid="stat-effective">{{ stats.effective }} / {{ stats.materials }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">异常材料待核</span>
        <strong class="stat-value" data-testid="stat-anomaly">{{ stats.anomaly }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">确认时间冲突</span>
        <strong class="stat-value" data-testid="stat-conflicts">{{ stats.conflicts }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">回执前中断</span>
        <strong class="stat-value" data-testid="stat-interrupted">{{ stats.interrupted }}</strong>
      </article>
    </div>

    <section v-if="state.conflicts.length" class="panel conflict-panel" data-testid="conflict-list">
      <h3>两种文件格式收到的确认时间冲突</h3>
      <article
        v-for="conflict in state.conflicts"
        :key="conflict.conflictId"
        class="conflict-card"
        :data-testid="`conflict-${conflict.pointCode}`"
      >
        <header class="conflict-head">
          <strong>点位 {{ conflict.pointCode }} · 确认时间冲突</strong>
          <span class="tag" :class="conflict.resolved ? 'tag-ok' : 'tag-warn'">
            {{ conflict.resolved ? '已处理留痕' : '待巡田会核对' }}
          </span>
        </header>
        <p class="reason-cell">{{ conflict.reason }}</p>
        <ul class="conflict-sides">
          <li v-for="side in conflict.sides" :key="`${side.fileId}-${side.at}-${side.channel}`">
            <code>{{ formatTime(side.at) }}</code> ｜ {{ side.formatLabel }}《{{ side.fileName }}》｜ {{ side.channel }}
          </li>
        </ul>
        <div v-if="!conflict.resolved" class="page-actions">
          <button
            class="link"
            type="button"
            :data-testid="`resolve-conflict-${conflict.conflictId}`"
            @click="resolveConflict(conflict.conflictId)"
          >
            确认两组时间并列保留，正式结论以生效回执为准
          </button>
        </div>
        <p v-else class="ok-text">处理结论：{{ conflict.resolution }}</p>
      </article>
    </section>

    <section class="panel" data-testid="file-panel">
      <h3>交换文件接收台账（旧版可读 · 新版带版本）</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>文件</th>
              <th>格式 / 版本</th>
              <th>巡田会</th>
              <th>接班环境接收时间</th>
              <th>记录数</th>
              <th>内容指纹</th>
              <th>原始材料核对</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="file in state.files"
              :key="file.fileId"
              :data-testid="`file-row-${file.fileId}`"
              :data-format="file.format"
            >
              <td><strong>{{ file.fileName }}</strong></td>
              <td>
                <span class="tag" :class="file.format === 'legacy-notebook' ? 'tag-legacy' : 'tag-v2'">
                  {{ file.formatLabel }}<template v-if="file.version === 0">（无版本号）</template>
                </span>
              </td>
              <td>
                {{ file.meetingName || '—' }}
                <small v-if="file.meetingId" class="muted">（{{ file.meetingId }}）</small>
              </td>
              <td>{{ formatTime(file.receivedAt) }}</td>
              <td>{{ file.recordCount }}</td>
              <td><code>{{ file.contentHash.slice(0, 12) }}</code></td>
              <td>
                <a
                  v-if="sampleUrl(file.fileName)"
                  :href="sampleUrl(file.fileName) ?? '#'"
                  target="_blank"
                  rel="noreferrer"
                  data-testid="raw-file-link"
                >
                  在新标签打开原始 JSON
                </a>
                <span v-else class="muted">本机导入文件</span>
              </td>
            </tr>
            <tr v-if="!state.files.length">
              <td colspan="7" class="empty-state">
                尚未接收交换文件：可选择手机导出的 field-notebook.json，或点击上方「载入旧版示例 / 载入新版示例」。
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel" data-testid="material-panel">
      <h3>正式巡检材料（同一原观察重复到达只生效一次）</h3>
      <div class="table-scroll">
        <table class="data-table material-table">
          <thead>
            <tr>
              <th>点位</th>
              <th>旧文件记录 id（迁移保留）</th>
              <th>观察时间（原始值）</th>
              <th>缺定位状态</th>
              <th>来源核对</th>
              <th>真正交付的文件</th>
              <th>材料状态 / 完成回执</th>
              <th>追溯</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="material in materialsView"
              :key="material.observationKey"
              :data-testid="`material-row-${material.pointCode}`"
              :data-status="material.status"
              :class="{ 'row-selected': selectedKey === material.observationKey }"
            >
              <td>
                <button
                  class="link point-link"
                  type="button"
                  :data-testid="`select-${material.pointCode}`"
                  @click="selectMaterial(material.observationKey)"
                >
                  {{ material.pointCode }}
                </button>
                <small v-if="material.pointName" class="muted"><br />{{ material.pointName }}</small>
              </td>
              <td><code class="id-cell">{{ material.originId }}</code></td>
              <td>
                {{ formatTime(material.observedAt) }}
                <br /><small class="muted">原始：{{ material.observedAtRaw }}</small>
              </td>
              <td>
                <span class="tag" :class="material.locationMissing ? 'tag-warn' : 'tag-ok'">
                  {{ material.locationMissing ? '缺定位' : '有坐标' }}
                </span>
                <small v-if="material.location" class="muted">
                  <br />{{ material.location.lat.toFixed(4) }}, {{ material.location.lon.toFixed(4) }}
                </small>
              </td>
              <td>
                <span class="tag" :class="material.sourceVerified ? 'tag-ok' : 'tag-bad'">
                  {{ material.sourceVerified ? '来源已核对' : '来源无法核对' }}
                </span>
                <p v-if="!material.sourceVerified && material.reviewReason" class="reason-cell">{{ material.reviewReason }}</p>
              </td>
              <td>
                <template v-if="material.conclusion">
                  <strong class="ok-text" data-testid="effective-file">{{ material.conclusion.effectiveFileName }}</strong>
                  <br /><small class="muted">交付号 {{ material.conclusion.effectiveDeliveryId }}</small>
                </template>
                <span v-else class="muted">尚无正式结论</span>
              </td>
              <td>
                <span class="tag" :class="statusTagClass(material.status)">{{ statusLabel(material.status) }}</span>
                <p v-if="material.conclusion" class="receipt-cell" :data-testid="`receipt-${material.pointCode}`">
                  回执 {{ material.conclusion.receiptId }}<br />
                  {{ formatTime(material.conclusion.concludedAt) }} · {{ material.conclusion.actor || '接班员' }}
                </p>
              </td>
              <td>
                <button
                  class="link"
                  type="button"
                  :data-testid="`trace-${material.pointCode}`"
                  @click="selectMaterial(material.observationKey)"
                >
                  交付追溯
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="selectedTrace" class="panel trace-panel" data-testid="trace-panel">
      <h3>
        交付追溯：点位 {{ selectedTrace.material?.pointCode ?? selectedTrace.key }}
        <span v-if="selectedTrace.effectiveFile" class="effective-note" data-testid="trace-effective-file">
          真正交付 J1/该观察的文件：{{ selectedTrace.effectiveFile.fileName }}（{{ selectedTrace.effectiveFile.formatLabel }}）
        </span>
      </h3>

      <div class="preserve-checks" data-testid="preserve-checks">
        <div
          v-for="check in selectedTrace.fieldChecks"
          :key="check.field"
          class="preserve-item"
          :data-testid="`preserve-${check.field}`"
        >
          <span class="preserve-label">{{ check.label }}</span>
          <span class="tag" :class="check.preserved ? 'tag-ok' : 'tag-warn'">
            {{ check.preserved ? '迁移保留一致' : '存在差异或缺失' }}
          </span>
          <ul>
            <li v-for="value in check.values" :key="`${value.fileId}-${value.fileName}`">
              {{ value.fileName }}：<code>{{ value.value || '—' }}</code>
            </li>
          </ul>
        </div>
      </div>

      <ol class="chain" data-testid="delivery-chain">
        <li
          v-for="item in selectedTrace.chain"
          :key="item.delivery.deliveryId"
          class="chain-item"
          :class="{ effective: item.isEffective }"
          :data-testid="`chain-${item.delivery.deliveryId}`"
        >
          <div class="chain-head">
            <strong>{{ item.file?.fileName }}</strong>
            <span class="tag" :class="item.file?.format === 'legacy-notebook' ? 'tag-legacy' : 'tag-v2'">
              {{ item.file?.formatLabel }}
            </span>
            <span class="tag" :class="item.isEffective ? 'tag-ok' : 'tag-muted'">
              {{ item.isEffective ? '★ 真正交付并生效' : item.stateLabel }}
            </span>
          </div>
          <p class="muted">
            接收 {{ formatTime(item.file?.receivedAt) }} ｜ 交付号 {{ item.delivery.deliveryId }} ｜ 领用人
            {{ item.delivery.claimedBy ?? '—' }}
          </p>
          <div class="row-actions chain-actions">
            <button
              class="btn small"
              type="button"
              :data-testid="`open-${item.delivery.deliveryId}`"
              @click="runAction(() => store.openDelivery(item.delivery.deliveryId, { actor: actorName }))"
            >
              打开查看
            </button>
            <button
              class="btn small primary"
              type="button"
              :data-testid="`claim-${item.delivery.deliveryId}`"
              @click="claimDelivery(item.delivery.deliveryId)"
            >
              正式领用
            </button>
            <button
              class="btn small"
              type="button"
              :data-testid="`verify-${item.delivery.deliveryId}`"
              :disabled="busyId === item.delivery.deliveryId"
              @click="verifyDelivery(item.delivery.deliveryId)"
            >
              提交巡检核认
            </button>
            <button
              v-if="hasInterrupted(item.delivery)"
              class="btn small warn"
              type="button"
              :data-testid="`continue-${item.delivery.deliveryId}`"
              @click="verifyDelivery(item.delivery.deliveryId)"
            >
              未生效 · 继续办理
            </button>
          </div>
          <ul class="event-log" data-testid="delivery-events">
            <li v-for="event in item.delivery.events" :key="event.seq">
              <time>{{ formatTime(event.at) }}</time>
              <code>{{ event.type }}</code>
              {{ event.message }}
            </li>
          </ul>
        </li>
      </ol>
      <p v-if="!selectedTrace.chain.length" class="empty-state">该观察还没有任何文件交付记录。</p>
    </section>

    <section class="panel" data-testid="review-panel">
      <h3>异常材料回查队列（合格记录单独处理，异常记录独立待核）</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>点位</th>
              <th>回查理由（保留不删）</th>
              <th>状态</th>
              <th>登记时间</th>
              <th>回查处理</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="review in state.reviews"
              :key="review.reviewId"
              :data-testid="`review-row-${review.pointCode}`"
              :data-status="review.status"
            >
              <td><strong>{{ review.pointCode }}</strong></td>
              <td class="reason-cell">{{ review.reason }}</td>
              <td>
                <span class="tag" :class="reviewStatusClass(review.status)">{{ reviewStatusLabel(review.status) }}</span>
                <p v-if="review.resolutionNote" class="muted">{{ review.resolutionNote }}</p>
              </td>
              <td>{{ formatTime(review.createdAt) }}</td>
              <td class="row-actions review-actions">
                <template v-if="review.status === 'open'">
                  <input
                    v-model="reviewNotes[review.reviewId]"
                    class="review-note"
                    type="text"
                    placeholder="回查说明（可留空）"
                    :data-testid="`review-note-${review.pointCode}`"
                  />
                  <button
                    class="link"
                    type="button"
                    :data-testid="`review-qualify-${review.pointCode}`"
                    @click="resolveReviewCase(review.reviewId, 'qualified')"
                  >
                    回查合格 · 放行
                  </button>
                  <button
                    class="link danger"
                    type="button"
                    :data-testid="`review-keep-${review.pointCode}`"
                    @click="resolveReviewCase(review.reviewId, 'keep-anomaly')"
                  >
                    维持异常 · 继续待核
                  </button>
                </template>
                <span v-else class="muted">已办结</span>
              </td>
            </tr>
            <tr v-if="!state.reviews.length">
              <td colspan="5" class="empty-state">暂无异常材料。</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <details class="panel journal-panel" data-testid="journal-panel">
      <summary>交换台账审计流水（{{ state.journal.length }} 条，含每次接收 / 打开 / 领用 / 核认 / 对账）</summary>
      <ol class="journal-log" data-testid="journal-log">
        <li v-for="event in [...state.journal].reverse()" :key="event.seq">
          <time>{{ formatTime(event.at) }}</time>
          <code>{{ event.type }}</code>
          {{ event.message }}
        </li>
      </ol>
    </details>

    <footer class="page-foot exchange-foot">
      <span>台账持久化于浏览器 localStorage（field-patrol:exchange-ledger），刷新或关闭接班页再打开都在。</span>
      <a href="/desk/index.html" data-testid="back-desk">旧手机记录页 /desk（仍可导出无版本日志）</a>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { linkConclusionToInspection } from '@/api/exchange-inspection-link'
import {
  formatTime,
  type Delivery,
  type LedgerState,
  type MaterialStatus,
  type ReviewCase,
} from '@/domain/exchange'
import { runHandoverDrill, type DrillBranch, type DrillReport } from '@/domain/exchange-drill'
import {
  LEGACY_PAYLOAD,
  LEGACY_SAMPLE_FILE,
  V2_PAYLOAD,
  V2_SAMPLE_FILE,
} from '@/data/exchange-samples'
import { exchangeStore as store } from '@/data/exchange-store'

const buildEnv = import.meta.env.DEV ? '本地开发环境 dev' : '上线构建 production'

/** 台账是整体 JSON 状态；每次动作后取一份快照替换 ref，保证界面必然重算 */
function snapshotState(): LedgerState {
  return JSON.parse(JSON.stringify(store.state)) as LedgerState
}

const state = ref<LedgerState>(snapshotState())
const stats = computed(() => {
  void state.value
  return store.stats()
})
const materialsView = computed(() =>
  Object.values(state.value.materials).sort((a, b) => a.pointCode.localeCompare(b.pointCode, 'en')),
)
const selectedKey = ref<string | null>(null)
const selectedTrace = computed(() => {
  void state.value
  return selectedKey.value ? store.trace(selectedKey.value) : null
})

const fileInput = ref<HTMLInputElement | null>(null)
const message = ref('')
const messageKind = ref<'ok' | 'warn'>('ok')
const error = ref('')
const busyId = ref<string | null>(null)
const actorName = ref('接班员·小林')
const reviewNotes = ref<Record<string, string>>({})
const drillReport = ref<DrillReport | null>(null)

function refresh(): void {
  state.value = snapshotState()
}

function notify(text: string, kind: 'ok' | 'warn' = 'ok'): void {
  message.value = text
  messageKind.value = kind
}

function showError(err: unknown): void {
  error.value = err instanceof Error ? err.message : String(err)
}

function clearError(): void {
  error.value = ''
}

onMounted(() => {
  try {
    const report = store.reconcile()
    if (report.interrupted.length > 0) {
      notify(
        `重开对账发现 ${report.interrupted.length} 笔核认在完成回执出现前中断（未生效，可继续办理）；${report.recovered.length} 份已生效材料可原样找回。`,
        'warn',
      )
    } else if (report.recovered.length > 0) {
      notify(`重开对账完成：${report.recovered.length} 份已生效材料与回执已原样找回。`)
    }
    // 便于自动化核对与控制台排查
    ;(window as unknown as { __exchangeStore?: typeof store }).__exchangeStore = store
  } catch (err) {
    showError(err)
  }
  refresh()
})

function pickFile(): void {
  fileInput.value?.click()
}

async function onPickFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  clearError()
  try {
    const text = await file.text()
    const result = store.importText(text, { fileName: file.name })
    notify(result.message, result.duplicated ? 'warn' : 'ok')
    const j1 = Object.values(store.state.materials).find((m) => m.pointCode === 'J1')
    if (j1) selectedKey.value = j1.observationKey
  } catch (err) {
    showError(err)
  } finally {
    input.value = ''
    refresh()
  }
}

function loadSample(kind: 'legacy' | 'v2'): void {
  clearError()
  try {
    const descriptor = kind === 'legacy' ? LEGACY_SAMPLE_FILE : V2_SAMPLE_FILE
    const payload = kind === 'legacy' ? LEGACY_PAYLOAD : V2_PAYLOAD
    const result = store.importPayload(payload, {
      fileName: descriptor.fileName,
      receivedAt: descriptor.receivedAt,
      at: descriptor.receivedAt,
      meetingId: descriptor.meetingId,
      meetingName: descriptor.meetingName,
    })
    notify(result.message, result.duplicated ? 'warn' : 'ok')
    const j1 = Object.values(store.state.materials).find((m) => m.pointCode === 'J1')
    if (j1) selectedKey.value = j1.observationKey
    refresh()
  } catch (err) {
    showError(err)
  }
}

function sampleUrl(fileName: string): string | null {
  if (fileName === LEGACY_SAMPLE_FILE.fileName) return LEGACY_SAMPLE_FILE.url
  if (fileName === V2_SAMPLE_FILE.fileName) return V2_SAMPLE_FILE.url
  return null
}

function selectMaterial(key: string): void {
  selectedKey.value = key
  refresh()
}

function runAction(action: () => unknown): void {
  clearError()
  try {
    action()
    refresh()
  } catch (err) {
    showError(err)
  }
}

function claimDelivery(deliveryId: string): void {
  clearError()
  const result = store.claimDelivery(deliveryId, { actor: actorName.value })
  notify(result.message, result.ok ? 'ok' : 'warn')
  refresh()
}

async function verifyDelivery(deliveryId: string): Promise<void> {
  clearError()
  busyId.value = deliveryId
  try {
    const result = store.submitVerification(deliveryId, { actor: actorName.value })
    if (!result.ok) {
      error.value = result.message
    } else {
      notify(result.message, result.deduped ? 'warn' : 'ok')
      if (result.conclusion && !result.deduped) {
        const link = linkConclusionToInspection(result.conclusion, actorName.value)
        if (!link.duplicated) notify(`${result.message} ｜ ${link.message}`)
      }
    }
  } catch (err) {
    showError(err)
  } finally {
    busyId.value = null
    refresh()
  }
}

function hasInterrupted(delivery: Delivery): boolean {
  return delivery.attempts.some((attempt) => attempt.status === 'interrupted')
}

function resolveReviewCase(reviewId: string, decision: 'qualified' | 'keep-anomaly'): void {
  clearError()
  const note = reviewNotes.value[reviewId] ?? ''
  const result = store.resolveReview(reviewId, decision, note, { actor: actorName.value })
  notify(result.message, result.ok ? 'ok' : 'warn')
  refresh()
}

function resolveConflict(conflictId: string): void {
  clearError()
  const result = store.resolveConflict(conflictId, '两种确认时间并列保留；正式结论以已持久化生效的巡检核认为准，差异交巡田会回查')
  notify(result.message)
  refresh()
}

function reconcileNow(): void {
  clearError()
  const report = store.reconcile()
  notify(
    `对账完成：中断 ${report.interrupted.length} 笔，找回生效回执 ${report.recovered.length} 份，未决冲突 ${report.conflicts} 组。`,
    report.interrupted.length > 0 ? 'warn' : 'ok',
  )
  refresh()
}

function runDrill(branch: DrillBranch): void {
  clearError()
  drillReport.value = null
  try {
    const report = runHandoverDrill(store, branch, {
      reopen: () => {
        store.reload()
      },
    })
    drillReport.value = report
    const j1 = Object.values(store.state.materials).find((m) => m.pointCode === 'J1')
    if (j1) selectedKey.value = j1.observationKey
    notify(report.passed ? '演练脚本全部步骤通过，场景行为符合预期' : '演练存在未通过步骤，请查看步骤明细', report.passed ? 'ok' : 'warn')
  } catch (err) {
    showError(err)
  } finally {
    refresh()
  }
}

function downloadText(fileName: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function exportMigrated(): void {
  clearError()
  if (store.state.files.length === 0) {
    error.value = '台账为空：请先导入或载入新旧交换文件，再导出带版本号迁移文件'
    return
  }
  try {
    const exported = store.exportVersionedEnvelope()
    downloadText(exported.fileName, exported.content)
    notify(`已导出带版本号迁移文件「${exported.fileName}」（v2，${exported.envelope.recordCount} 条唯一观察）`)
  } catch (err) {
    showError(err)
  }
}

function resetAll(): void {
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    const ok = window.confirm('确定清空本机西垄交换台账（含演练数据）吗？此操作只影响本机台账。')
    if (!ok) return
  }
  store.reset()
  drillReport.value = null
  selectedKey.value = null
  reviewNotes.value = {}
  notify('西垄交换台账已清空，可重新导入旧版与新版文件。')
  refresh()
}

function statusLabel(status: MaterialStatus): string {
  switch (status) {
    case 'effective':
      return '已生效材料'
    case 'anomaly':
      return '异常待核'
    case 'qualified':
      return '合格可办理'
    default:
      return '待处理'
  }
}

function statusTagClass(status: MaterialStatus): string {
  switch (status) {
    case 'effective':
      return 'tag-ok'
    case 'anomaly':
      return 'tag-bad'
    case 'qualified':
      return 'tag-v2'
    default:
      return 'tag-muted'
  }
}

function reviewStatusLabel(status: ReviewCase['status']): string {
  if (status === 'open') return '待回查'
  if (status === 'resolved-qualified') return '回查合格'
  return '维持异常'
}

function reviewStatusClass(status: ReviewCase['status']): string {
  if (status === 'open') return 'tag-bad'
  if (status === 'resolved-qualified') return 'tag-ok'
  return 'tag-warn'
}
</script>

<style scoped>
.exchange-page {
  --ex-border: #cfdbd5;
}
.env-badge {
  display: inline-block;
  margin-left: 8px;
  padding: 1px 8px;
  border-radius: 999px;
  background: #dce9cc;
  color: #163e32;
  font-size: 12px;
  font-weight: 700;
  vertical-align: middle;
}
.panel {
  background: #fff;
  border: 1px solid var(--ex-border);
  border-radius: 10px;
  padding: 14px 16px;
  margin: 14px 0;
}
.panel h3 {
  margin: 0 0 10px;
  font-size: 16px;
  color: #173c32;
}
.muted {
  color: var(--muted, #50665e);
  font-size: 12px;
}
.banner {
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  margin: 10px 0;
  border: 1px solid transparent;
}
.banner-ok {
  background: #eaf5e6;
  border-color: #b9d6ac;
  color: #23501c;
}
.banner-warn {
  background: #fdf3e3;
  border-color: #e6c48d;
  color: #7a4d12;
}
.banner-error {
  background: #fdeceb;
  border-color: #f0b4ae;
  color: #b42318;
}
.ok-text {
  color: #1d6b32;
  font-size: 12px;
  margin: 4px 0;
}
.error-text {
  color: #b42318;
  font-size: 12px;
}
.tag {
  display: inline-block;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  white-space: nowrap;
  background: #eef2f7;
  color: #334155;
}
.tag-ok {
  background: #e3f4e4;
  color: #1d6b32;
}
.tag-warn {
  background: #fdf0d9;
  color: #8a5410;
}
.tag-bad {
  background: #fde7e5;
  color: #b42318;
}
.tag-legacy {
  background: #e8eefc;
  color: #274690;
}
.tag-v2 {
  background: #dce9cc;
  color: #163e32;
}
.tag-muted {
  background: #eef2f0;
  color: #50665e;
}
.btn.small {
  min-height: 32px;
  padding: 4px 10px;
  font-size: 12px;
}
.btn.warn {
  border-color: #d99a2b;
  color: #8a5410;
  background: #fdf3e3;
}
.link.danger {
  color: #b42318;
}
.drill-panel {
  background: linear-gradient(180deg, #f4f8f1, #fff);
  border: 1px solid #b9d6ac;
  border-radius: 10px;
  padding: 14px 16px;
  margin: 14px 0;
}
.drill-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
}
.drill-steps {
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 8px;
}
.drill-steps li {
  display: flex;
  gap: 10px;
  border: 1px solid var(--ex-border);
  border-radius: 8px;
  padding: 8px 10px;
  background: #fff;
  font-size: 12px;
}
.drill-steps li.step-ok {
  border-left: 4px solid #2f9e57;
}
.drill-steps li.step-bad {
  border-left: 4px solid #d23b2f;
  background: #fdf3f2;
}
.drill-mark {
  font-weight: 700;
  font-size: 15px;
}
.step-ok .drill-mark {
  color: #2f9e57;
}
.step-bad .drill-mark {
  color: #d23b2f;
}
.drill-steps p {
  margin: 2px 0 0;
  color: #50665e;
  line-height: 1.5;
}
.drill-verdict {
  font-size: 13px;
  font-weight: 700;
  margin: 10px 0 0;
}
.conflict-card {
  border: 1px solid #e6c48d;
  background: #fffaf2;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 10px;
}
.conflict-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.conflict-sides {
  margin: 6px 0 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.8;
}
.reason-cell {
  font-size: 12px;
  color: #7a4d12;
  margin: 4px 0;
  max-width: 34em;
}
.material-table .reason-cell {
  color: #b42318;
}
.id-cell {
  font-size: 11px;
  word-break: break-all;
}
.row-selected {
  background: #f1f7ec;
}
.point-link {
  font-size: 14px;
  font-weight: 700;
}
.receipt-cell {
  font-size: 11px;
  color: #1d6b32;
  margin: 4px 0 0;
  line-height: 1.5;
}
.effective-note {
  display: block;
  font-size: 13px;
  color: #1d6b32;
  font-weight: 400;
  margin-top: 4px;
}
.preserve-checks {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.preserve-item {
  border: 1px solid var(--ex-border);
  border-radius: 8px;
  padding: 10px;
  background: #fafcf9;
}
.preserve-label {
  font-size: 12px;
  font-weight: 700;
  color: #344e40;
  margin-right: 8px;
}
.preserve-item ul {
  margin: 6px 0 0;
  padding-left: 16px;
  font-size: 11px;
  color: #50665e;
  line-height: 1.7;
  word-break: break-all;
}
.chain {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.chain-item {
  border: 1px solid var(--ex-border);
  border-radius: 8px;
  padding: 10px 12px;
  background: #fbfdfa;
}
.chain-item.effective {
  border: 2px solid #2f9e57;
  background: #f2f9f1;
}
.chain-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.chain-actions {
  margin: 8px 0;
}
.event-log {
  list-style: none;
  margin: 8px 0 0;
  padding: 8px 10px;
  background: #1e293b;
  color: #d7e3da;
  border-radius: 6px;
  font-size: 11px;
  line-height: 1.7;
  max-height: 220px;
  overflow-y: auto;
}
.event-log time {
  color: #9ec7b0;
  margin-right: 6px;
}
.event-log code {
  color: #f0c674;
  margin-right: 6px;
}
.review-actions {
  align-items: center;
  gap: 8px;
}
.review-note {
  min-width: 160px;
  font: inherit;
  font-size: 12px;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 6px 8px;
}
.journal-panel summary {
  cursor: pointer;
  font-weight: 700;
  color: #173c32;
}
.journal-log {
  list-style: none;
  margin: 10px 0 0;
  padding: 10px 12px;
  background: #1e293b;
  color: #d7e3da;
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.8;
  max-height: 320px;
  overflow-y: auto;
}
.journal-log time {
  color: #9ec7b0;
  margin-right: 6px;
}
.journal-log code {
  color: #f0c674;
  margin-right: 6px;
}
.exchange-foot {
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
@media (max-width: 720px) {
  .drill-steps {
    grid-template-columns: 1fr;
  }
  .preserve-checks {
    grid-template-columns: 1fr;
  }
  .review-note {
    width: 100%;
  }
}
</style>
