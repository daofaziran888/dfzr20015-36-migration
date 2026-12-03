/**
 * ExchangeView 界面装配测试：
 * 通过真实 Vue 组件 + happy-dom 点击按钮，核对导入、材料行、
 * 一键演练 A 的界面结论、异常行与跨模块巡检关联。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

import ExchangeView from '@/views/ExchangeView.vue'
import { exchangeStore } from '@/data/exchange-store'
import { listEntries } from '@/api/local-service'
import { LEGACY_SAMPLE_FILE, V2_SAMPLE_FILE } from '@/data/exchange-samples'

describe('ExchangeView 导入与演练界面', () => {
  beforeEach(() => {
    window.localStorage.clear()
    exchangeStore.reset()
  })

  afterEach(() => {
    window.localStorage.clear()
    exchangeStore.reset()
  })

  it('载入新旧示例后渲染 J1–J4 与异常 J9 材料行', async () => {
    const wrapper = mount(ExchangeView)
    await wrapper.find('[data-testid="import-legacy-sample"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="material-row-J1"]').exists()).toBe(true)

    await wrapper.find('[data-testid="import-v2-sample"]').trigger('click')
    await flushPromises()

    for (const point of ['J1', 'J2', 'J3', 'J4', 'J9']) {
      expect(wrapper.find(`[data-testid="material-row-${point}"]`).exists(), `缺少 ${point} 行`).toBe(true)
    }
    const j9Row = wrapper.find('[data-testid="material-row-J9"]')
    expect(j9Row.attributes('data-status')).toBe('anomaly')
    expect(wrapper.find('[data-testid="review-row-J9"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="conflict-list"]').exists()).toBe(false) // 尚未核认，无冲突时间对
    wrapper.unmount()
  })

  it('点击演练 A 后界面显示通过、J1 归属旧版文件、J9 独立待核', async () => {
    const wrapper = mount(ExchangeView)
    await wrapper.find('[data-testid="drill-a"]').trigger('click')
    await flushPromises()

    const verdict = wrapper.find('[data-testid="drill-verdict"]')
    expect(verdict.text()).toContain('演练通过')
    expect(verdict.text()).toContain(LEGACY_SAMPLE_FILE.fileName)

    const j1Row = wrapper.find('[data-testid="material-row-J1"]')
    expect(j1Row.attributes('data-status')).toBe('effective')
    expect(wrapper.find('[data-testid="receipt-J1"]').text()).toContain('RCP-J1-LEGACY-20261203-101532')
    expect(wrapper.find('[data-testid="effective-file"]').text()).toContain(LEGACY_SAMPLE_FILE.fileName)

    const j9Row = wrapper.find('[data-testid="material-row-J9"]')
    expect(j9Row.attributes('data-status')).toBe('anomaly')
    expect(wrapper.find('[data-testid="review-row-J9"]').attributes('data-status')).toBe('open')

    // 冲突面板列出两种格式的时间来源
    const conflict = wrapper.find('[data-testid="conflict-J1"]')
    expect(conflict.exists()).toBe(true)
    expect(conflict.text()).toContain(V2_SAMPLE_FILE.fileName)

    // 追溯面板展示迁移四字段核对与两条交付链
    expect(wrapper.find('[data-testid="trace-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="preserve-recordId"]').text()).toContain('迁移保留一致')
    expect(wrapper.find('[data-testid="preserve-locationMissing"]').text()).toContain('迁移保留一致')
    const chains = wrapper.findAll('[data-testid="delivery-chain"] .chain-item')
    expect(chains).toHaveLength(2)
    expect(wrapper.find('[data-testid="trace-effective-file"]').text()).toContain(LEGACY_SAMPLE_FILE.fileName)

    // 审计流水记录了关键动作
    const journal = wrapper.find('[data-testid="journal-log"]').text()
    expect(journal).toContain('file.imported')
    expect(journal).toContain('material.concluded')
    wrapper.unmount()
  })

  it('手动领用并核认 J1 时联动生成「田间巡检」已确认记录', async () => {
    const wrapper = mount(ExchangeView)
    await wrapper.find('[data-testid="import-legacy-sample"]').trigger('click')
    await flushPromises()

    const j1Delivery = Object.values(exchangeStore.state.deliveries).find((d) => {
      const material = exchangeStore.state.materials[d.observationKey]
      return material?.pointCode === 'J1'
    })!
    expect(j1Delivery).toBeTruthy()

    await wrapper.find(`[data-testid="claim-${j1Delivery.deliveryId}"]`).trigger('click')
    await wrapper.find(`[data-testid="verify-${j1Delivery.deliveryId}"]`).trigger('click')
    await flushPromises()

    const j1 = Object.values(exchangeStore.state.materials).find((m) => m.pointCode === 'J1')!
    expect(j1.conclusion).toBeTruthy()
    const linked = listEntries('inspection').items.find((row) => String(row['登记编号']) === j1.conclusion!.materialId)
    expect(linked).toBeTruthy()
    expect(linked?.status).toBe('已确认')
    expect(String(linked?.['备注说明'])).toContain(LEGACY_SAMPLE_FILE.fileName)

    expect(wrapper.find('[data-testid="receipt-J1"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('演练 B 后 J1 真正交付文件为新版，中断步骤在界面留痕', async () => {
    const wrapper = mount(ExchangeView)
    await wrapper.find('[data-testid="drill-b"]').trigger('click')
    await flushPromises()

    const verdict = wrapper.find('[data-testid="drill-verdict"]')
    expect(verdict.text()).toContain('演练通过')
    expect(verdict.text()).toContain(V2_SAMPLE_FILE.fileName)
    const j1Row = wrapper.find('[data-testid="material-row-J1"]')
    expect(j1Row.attributes('data-status')).toBe('effective')
    expect(wrapper.find('[data-testid="receipt-J1"]').text()).toContain('RCP-J1-V2-20261203-104000')

    const journal = wrapper.find('[data-testid="journal-log"]').text()
    expect(journal).toContain('verification.interrupted')
    wrapper.unmount()
  })
})
