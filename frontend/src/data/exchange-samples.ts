/**
 * 西垄巡田会演练材料（单一事实源）。
 *  - LEGACY_PAYLOAD：旧手机 /desk 导出的「无版本 JSON 观察日志」，
 *    形状与 public/desk/main.js 的导出完全一致：裸数组，
 *    每条 { id, site, note, point: {lat,lon,accuracy}|null, created }。
 *  - V2_PAYLOAD：同一次巡田会发出的带版本号西垄交换文件 v2，
 *    通过 originRecordId 原样保留旧记录 id，并保留点位/时间/缺定位状态。
 * public/exchange/ 下另有同名静态 JSON 副本，供 dev 与生产构建直接打开核对。
 */
import { EXCHANGE_FORMAT, EXCHANGE_VERSION } from '@/domain/exchange'

export const XILONG_MEETING_ID = 'XL-MEET-20261203'
export const XILONG_MEETING_NAME = '西垄地块同次巡田会'

export const LEGACY_SAMPLE_FILE = {
  key: 'legacy',
  fileName: 'xilong-legacy-20261203.json',
  url: `${import.meta.env.BASE_URL}exchange/xilong-legacy-20261203.json`,
  /** 接班环境接收旧版文件的固定演练时间 */
  receivedAt: '2026-12-03T10:02:11+08:00',
  meetingId: XILONG_MEETING_ID,
  meetingName: XILONG_MEETING_NAME,
  label: '旧版·无版本手机导出',
  description: '旧手机 field-notebook 导出的裸数组 JSON（v0 无版本号），含 J1–J4。',
} as const

export const V2_SAMPLE_FILE = {
  key: 'v2',
  fileName: 'xilong-exchange-v2-20261203.json',
  url: `${import.meta.env.BASE_URL}exchange/xilong-exchange-v2-20261203.json`,
  receivedAt: '2026-12-03T10:08:42+08:00',
  meetingId: XILONG_MEETING_ID,
  meetingName: XILONG_MEETING_NAME,
  label: '新版·西垄交换文件 v2',
  description: '带 format/version 的版本化交换文件，J1–J4 凭 originRecordId 对应旧记录，另含来源待核的 J9。',
} as const

/** 旧手机导出包：无版本、裸数组（与 public/desk/main.js 导出格式一致） */
export const LEGACY_PAYLOAD: unknown[] = [
  {
    id: '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0001',
    site: 'J1',
    note: '西垄一号田 J1 样点：水稻分蘖期，叶色浓绿，未见明显病虫；接班机核对的第一条观察。',
    point: { lat: 30.57281, lon: 114.30552, accuracy: 12 },
    created: '2026-12-02T07:20:00.000Z',
  },
  {
    id: '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0002',
    site: 'J2',
    note: 'J2 田埂边样点：旧手机未取得定位，手工填写点位编号，缺定位状态待补。',
    point: null,
    created: '2026-12-02T08:05:00.000Z',
  },
  {
    id: '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0003',
    site: 'J3',
    note: '西垄二号田 J3：稻株整齐，稗草少量，建议后续安排除草。',
    point: { lat: 30.57512, lon: 114.31024, accuracy: 18 },
    created: '2026-12-02T08:40:00.000Z',
  },
  {
    id: '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0004',
    site: 'J4',
    note: '西垄二号田 J4：灌溉沟有水，土壤墒情良好，无需补灌。',
    point: { lat: 30.57603, lon: 114.30891, accuracy: 9 },
    created: '2026-12-02T09:12:00.000Z',
  },
]

/** 新版带版本号西垄交换文件 */
export const V2_PAYLOAD: Record<string, unknown> = {
  format: EXCHANGE_FORMAT,
  version: EXCHANGE_VERSION,
  exchangeId: 'XL-MEET-20261203-XILONG-V2',
  meetingId: XILONG_MEETING_ID,
  meetingName: XILONG_MEETING_NAME,
  issuedAt: '2026-12-03T09:00:00+08:00',
  issuedBy: '西垄巡田会工作组',
  fileNote: '新版带版本号巡检交换文件，由旧版无版本手机导出日志迁移并补充签发与确认元数据。',
  records: [
    {
      recordId: 'XL2-J1-20261203-01',
      originRecordId: '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0001',
      pointCode: 'J1',
      pointName: '西垄一号田 J1 样点',
      observedAt: '2026-12-02T15:20:00+08:00',
      locationMissing: false,
      location: { lat: 30.57281, lon: 114.30552, accuracy: 12 },
      note: '西垄一号田 J1 样点：水稻分蘖期，叶色浓绿，未见明显病虫；接班机核对的第一条观察。',
      confirmation: { channel: 'xilong-exchange-v2', confirmedAt: '2026-12-03T09:58:00+08:00', confirmedBy: '巡田会签收' },
      source: { meetingId: XILONG_MEETING_ID, lineage: 'phone-notebook-export' },
    },
    {
      recordId: 'XL2-J2-20261203-02',
      originRecordId: '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0002',
      pointCode: 'J2',
      pointName: 'J2 田埂边样点',
      observedAt: '2026-12-02T16:05:00+08:00',
      locationMissing: true,
      location: null,
      note: 'J2 田埂边样点：旧手机未取得定位，手工填写点位编号，缺定位状态待补。',
      confirmation: { channel: 'xilong-exchange-v2', confirmedAt: '2026-12-03T09:59:00+08:00', confirmedBy: '巡田会签收' },
      source: { meetingId: XILONG_MEETING_ID, lineage: 'phone-notebook-export' },
    },
    {
      recordId: 'XL2-J3-20261203-03',
      originRecordId: '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0003',
      pointCode: 'J3',
      pointName: '西垄二号田 J3',
      observedAt: '2026-12-02T16:40:00+08:00',
      locationMissing: false,
      location: { lat: 30.57512, lon: 114.31024, accuracy: 18 },
      note: '西垄二号田 J3：稻株整齐，稗草少量，建议后续安排除草。',
      confirmation: { channel: 'xilong-exchange-v2', confirmedAt: '2026-12-03T10:00:00+08:00', confirmedBy: '巡田会签收' },
      source: { meetingId: XILONG_MEETING_ID, lineage: 'phone-notebook-export' },
    },
    {
      recordId: 'XL2-J4-20261203-04',
      originRecordId: '7d31c9a4-2b6e-4f08-9a1d-5c2e7b8f0004',
      pointCode: 'J4',
      pointName: '西垄二号田 J4',
      observedAt: '2026-12-02T17:12:00+08:00',
      locationMissing: false,
      location: { lat: 30.57603, lon: 114.30891, accuracy: 9 },
      note: '西垄二号田 J4：灌溉沟有水，土壤墒情良好，无需补灌。',
      confirmation: { channel: 'xilong-exchange-v2', confirmedAt: '2026-12-03T10:00:30+08:00', confirmedBy: '巡田会签收' },
      source: { meetingId: XILONG_MEETING_ID, lineage: 'phone-notebook-export' },
    },
    {
      recordId: 'XL2-J9-20261203-09',
      originRecordId: 'a93f7c21-5d04-4e6b-9c77-2f6b1d8e0909',
      pointCode: 'J9',
      pointName: '西垄三号田 J9 临时样点',
      observedAt: '2026-12-02T17:42:00+08:00',
      locationMissing: false,
      location: { lat: 30.58044, lon: 114.31876, accuracy: 25 },
      note: '新版文件新增 J9：旧手机导出包中没有该记录，签发底单与来源链待回查。',
      confirmation: { channel: 'xilong-exchange-v2', confirmedAt: '2026-12-03T10:01:00+08:00', confirmedBy: '巡田会签收' },
      source: { meetingId: XILONG_MEETING_ID, lineage: 'new-point-unverified' },
    },
  ],
}
