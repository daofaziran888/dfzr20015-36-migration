# 田间巡检记录助手

农技员在田间进行作物长势巡检、病虫害调查和农事记录，支持离线拍摄、GPS定位标记和恢复草稿，返回工作站后同步上传巡检成果。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 地块档案 | `plot` | 地块 | 地块编号、种植作物、播种日期 |
| 田间巡检 | `inspection` | 巡检记录 | 巡检日期、作物阶段、长势评分 |
| 病虫害记录 | `pest` | 虫害记录 | 发现日期、病虫种类、发生程度 |
| 植保措施 | `treatment` | 防治记录 | 药剂名称、施药用量、施用日期 |
| 施肥管理 | `fertilizer` | 施肥记录 | 肥料名称、施肥方式、用量公斤 |
| 灌溉记录 | `irrigation` | 浇灌记录 | 灌溉方式、水量立方、灌溉日期 |
| 生长监测 | `growth` | 监测数据 | 株高厘米、叶片数量、果穗状态 |
| 播种记录 | `sowing` | 播种档案 | 种子品种、播种方式、播种密度 |
| 土壤检测 | `soil` | 检测报告 | 取样地点、pH值、有机质 |
| 收割测产 | `harvest` | 测产记录 | 地块编号、理论亩产、实际亩产 |
| 离线草稿 | `draft` | 草稿箱 | 草稿类型、创建时间、最后编辑 |
| 同步队列 | `sync_queue` | 待同步 | 记录类型、数据大小、创建时间 |
| 设备管理 | `equipment` | 设备档案 | 设备名称、设备型号、购置日期 |
| 任务派发 | `task_assign` | 巡检任务 | 任务内容、执行人员、截止日期 |
| GPS标点 | `marker` | 坐标标记 | 经度坐标、纬度坐标、标记描述 |
| 影像相册 | `photo_album` | 照片记录 | 拍摄时间、拍摄地点、影像描述 |
| 总结报告 | `report` | 巡检报告 | 报告周期、覆盖地块、问题汇总 |
| 离线缓存 | `offline_cache` | 缓存数据 | 数据模块、缓存时间、数据大小 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `field-patrol:entries` 这一项，或调用 `resetModule(模块)`。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。

## 西垄巡检交换文件迁移与 J1 掉线交接（/exchange）

针对「旧手机导出的无版本 JSON 观察日志 → 带版本号巡检交换文件」的迁移、接收、领用、巡检核认与去重台账，入口为左侧导航「西垄交换文件」（路由 `/exchange`），在 `npm run dev` 与 `npm run build`（`vite preview`）下行为一致。

### 两种文件格式

- **旧版（v0，无版本号）**：与 `public/desk/main.js` 的导出完全同形——顶层裸数组，每条 `{ id, site, note, point: {lat, lon, accuracy} | null, created }`。解析器永久保留该格式的可读性，旧手机 `/desk` 环境不作改动、仍可继续导出与办理旧文件。
- **新版（v2，带版本号）**：信封 `{ format: "xilong.inspection-exchange", version: 2, meetingId, meetingName, issuedAt, records: [...] }`，记录用 `originRecordId` 原样携带旧记录 id，并保留点位 `pointCode`、时间 `observedAt`、缺定位状态 `locationMissing`（坐标为 null 即缺定位）。
- 演练材料（dev 与构建后均可直接打开核对）：
  - `public/exchange/xilong-legacy-20261203.json`（旧版裸数组，含 J1–J4，其中 J2 缺定位）
  - `public/exchange/xilong-exchange-v2-20261203.json`（新版 v2，J1–J4 凭 `originRecordId` 对应旧记录，另含来源无法核对的异常记录 J9）

### 业务规则（与验收叙述一一对应）

1. **字段保留**：导入新格式时，旧记录 id、点位、时间（原始字符串与时点归一化）、缺定位状态逐项保留；交付追溯面板对每个字段做新旧一致性核对。
2. **同一原观察只生效一次**：去重键为保留的旧记录 id（`obs:<旧id>`）。旧版与新版两份文件中的 J1 归并到同一份正式材料；任一交付完成巡检核认即出具唯一结论，另一文件的重复核认只登记 `deduped` 流水，不再产生第二份结论。界面可追到「★ 真正交付并生效」的那份文件与完成回执。
3. **来源核对与异常独立待核**：旧机导出记录天然可信；新版记录必须凭 `originRecordId` 在已接收的旧版文件中对上同一 id 才算来源可核对。对不上的记录（如 J9）成为异常材料，永久保留**回查理由**，进入回查队列独立待核，不阻塞 J1–J4 等合格记录单独领用核认；人工可「回查合格放行」或「维持异常」。旧版后到时会自动核对销项，但回查理由留痕。
4. **确认时间冲突**：同一观察在两种格式中的确认时间（旧路径核认回执时间 vs 新版文件携带的巡田会确认时间等）不一致时，生成冲突卡片并列保留全部时间、来源文件与说明，不覆盖、不打断已生效结论。
5. **掉线/回执前关闭的对账**：核认采用 `verification.started`（意图+回执号）→ `verification.committed`（落盘出结论）两阶段留痕，台账整体持久化在 `localStorage` 的 `field-patrol:exchange-ledger`。页面重开时 `reconcile()` 把只有意图没有 commit 的提交判为「中断未生效」，可从原交付或重新接收的新版记录继续；已 commit 的结论与回执原样找回。
6. **与田间巡检模块关联**：首次生效的核认结论会在既有「田间巡检」模块生成一条「已确认」记录，登记编号为材料号 `mat:<旧id>`，备注写明真正交付文件与回执号（幂等），可在 `/inspection` 追溯交换文件处理结果。
7. **迁移产物**：「导出新版交换文件」把当前台账（同一原观察一条）导出为 v2 信封，含 `provenance` 来源文件链与去重交付数，导出文件可再次导入。

### 一键演练与测试

界面「J1 掉线交接演练」提供三条确定性脚本（脚本实现在 `src/domain/exchange-drill.ts`，界面与测试共用）：

- **演练 A（已生效·重开找回）**：旧版 J1 核认落盘后模拟关闭重开 → 回执与领用原样找回；新版 J1 再核认被去重，真正交付者仍是旧版文件；J9 独立待核。
- **演练 B（未生效·新版继续）**：旧版 J1 仅提交意图即掉线 → 重开对账判未生效；从新版文件重新领用 J1 并核认，唯一结论由新版交付。
- **演练 C（仅打开未领用）**：旧版 J1 只打开查看 → 重开后由新版记录领用核认，交付链如实显示旧版「已打开（未领用）」。

自动化验收：

```bash
cd frontend
npm test          # 75 个用例：既有 51 + 交换领域/交接/界面 24
npm run build     # vue-tsc 类型检查 + 生产构建（含 public/exchange 材料）
```

相关代码：`src/domain/exchange.ts`（解析/迁移/台账归约）、`src/domain/exchange-drill.ts`（场景脚本）、`src/data/exchange-store.ts`（持久化与重开）、`src/data/exchange-samples.ts`（样例单一事实源）、`src/api/exchange-inspection-link.ts`（关联田间巡检）、`src/views/ExchangeView.vue`（导入与追溯界面）、`src/__tests__/exchange-*.test.ts`。

