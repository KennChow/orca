// Timeline & Progress tab renderer for the wide-screen board editor.
import { getJobStateLabel } from '../labels'
import type { BoardData, BoardNpuQueueSnapshot } from '../protocol'
import { buildEvolutionTreeSvg, buildMetricChartSvg, buildTimelineSvg } from './charts'
import { computeBoardAnalytics, type BoardAnalytics } from './metrics'
import { renderNpuQueueCard } from './npu-queue-card'
import { el, fmtVal } from './styles'

export type TimelineTabOptions = {
  replaceCount: number
  selectedProposalId: string | null
  npuQueue: BoardNpuQueueSnapshot | null
  npuQueueLoading: boolean
  onRefreshNpuQueue: () => void
  onSelectProposal: (proposalId: string) => void
}

function fmtShortTs(iso?: string | null): string {
  if (!iso) {
    return '--'
  }
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) {
    return iso
  }
  const d = new Date(ms)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

function renderKpiStrip(board: BoardData, analytics: BoardAnalytics): HTMLElement {
  const ml = board.mainline ?? {}
  const pm = ml.primaryMetric ?? null
  const proposals = board.proposals ?? []
  const kpis = el('div', 'kpi-grid')
  const addKpi = (title: string, value: string, sub: string) => {
    const c = el('div', 'card')
    c.append(el('div', 'k', title), el('div', 'v', value), el('div', 'sub', sub))
    kpis.append(c)
  }

  const auditNote = analytics.lastAuditAt ? ` · 最近巡检 ${fmtShortTs(analytics.lastAuditAt)}` : ''
  addKpi(
    '实验历时',
    analytics.wallElapsedText,
    `最近业务 ${fmtShortTs(analytics.lastBusinessAt)}${auditNote}`
  )

  const deltaText =
    analytics.deltaVsBaselinePct !== null
      ? `较 V0 ${analytics.deltaVsBaselinePct > 0 ? '+' : ''}${analytics.deltaVsBaselinePct}%`
      : '基线待确认'
  const gapText =
    analytics.targetGap !== null && pm
      ? analytics.targetGap > 0
        ? ` · 距目标差 ${fmtVal(analytics.targetGap, pm.unit)}${analytics.targetProgressPct !== null ? `（已缩小差距 ${analytics.targetProgressPct}%）` : ''}`
        : ' · 已达目标'
      : ''
  addKpi(
    '当前主线',
    pm?.name ? `${ml.version ?? '--'} · ${fmtVal(pm.value, pm.unit)}` : `${ml.version ?? '--'} · 主指标待填`,
    pm?.name ? `${deltaText}${gapText}` : '等待初始化主指标'
  )

  const adopted = proposals.filter((p) => p.status === 'adopted').length
  const dormant = proposals.filter((p) => p.status === 'dormant').length
  const rejected = proposals.filter((p) => p.status === 'closed_rejected').length
  const active = proposals.length - adopted - dormant - rejected
  const unlockSuffix =
    analytics.unlockCandidateIds.length > 0 ? ` · ★可重测 ${analytics.unlockCandidateIds.length}` : ''
  addKpi(
    `提案 ${proposals.length}`,
    `${adopted} / ${dormant} / ${rejected} / ${active}`,
    `采纳 / 挂起 / 拒绝 / 进行中${unlockSuffix}`
  )

  const jobLabel = getJobStateLabel(board.activeJob?.state ?? 'idle')
  const expBreakdown = [
    `共 ${analytics.totalExperiments} 次`,
    `通过 ${analytics.validExperiments}`,
    analytics.failedExperiments > 0 ? `失败 ${analytics.failedExperiments}` : null,
    analytics.cancelledExperiments > 0 ? `取消 ${analytics.cancelledExperiments}` : null,
    analytics.invalidExperiments > 0 ? `无效 ${analytics.invalidExperiments}` : null,
    analytics.pendingExperiments > 0 ? `待验 ${analytics.pendingExperiments}` : null,
    jobLabel
  ]
    .filter(Boolean)
    .join(' · ')
  const npuHead =
    analytics.npuRunMs > 0
      ? `运行 ${analytics.npuRunText} / 排队 ${analytics.npuQueueText}`
      : `${analytics.totalExperiments} 次作业`
  addKpi('NPU 作业与耗时', npuHead, expBreakdown)

  const pb = analytics.phaseBreakdown
  const phaseSub = pb.hasData
    ? `事件间隔估算：讨论 ${pb.discussPct}% · NPU ${pb.npuPct}% · 复测 ${pb.reviewPct}%`
    : `已采纳版本 ${analytics.adoptedVersionCount} · ${analytics.topicCount} 个议题`
  addKpi('平均每版本', analytics.avgVersionText, phaseSub)
  return kpis
}

function renderKnowledgeTable(board: BoardData): HTMLElement | null {
  const kbSources = Array.isArray(board.knowledgeSources) ? board.knowledgeSources : []
  const kbStats = Array.isArray(board.knowledgeStats) ? board.knowledgeStats : []
  if (kbSources.length === 0 && kbStats.length === 0) {
    return null
  }
  const kbCard = el('div', 'card')
  kbCard.style.marginBottom = '14px'
  kbCard.append(el('div', 'k', '生效知识源与引用采纳率（按当前轨道统计）'))
  const statsById = new Map(kbStats.map((s) => [s.sourceId, s]))
  const allIds = [...new Set([...kbSources.map((s) => s.id), ...kbStats.map((s) => s.sourceId)])]
  const kbTable = el('table')
  const kbHead = el('thead')
  const kbHr = el('tr')
  for (const [h, cls] of [
    ['知识源', ''],
    ['类型 / 版本', ''],
    ['角色范围', ''],
    ['引用次数', 'num'],
    ['采纳次数', 'num'],
    ['采纳率', 'num']
  ] as const) {
    kbHr.append(el('th', cls || undefined, h))
  }
  kbHead.append(kbHr)
  kbTable.append(kbHead)
  const kbBody = el('tbody')
  for (const sid of allIds) {
    const src = kbSources.find((s) => s.id === sid)
    const st = statsById.get(sid)
    const tr = el('tr')
    tr.style.cursor = 'default'
    const versionSuffix = src?.version ? ` @ ${src.version}` : src?.ref ? ` @ ${src.ref}` : ''
    tr.append(
      el('td', 'mono', sid),
      el('td', 'mono muted', src ? `${src.type}${versionSuffix}` : '--'),
      el('td', 'mono muted', src?.roles?.join(', ') || '--'),
      el('td', 'mono num', String(st?.citations ?? 0)),
      el('td', 'mono num', String(st?.adoptedCitations ?? 0)),
      el('td', 'mono num', st && st.citations > 0 ? `${st.adoptionRate}%` : '--')
    )
    kbBody.append(tr)
  }
  kbTable.append(kbBody)
  kbCard.append(kbTable)
  return kbCard
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function renderPackViews(board: BoardData): HTMLElement[] {
  const packViews = Array.isArray(board.packViews) ? board.packViews : []
  return packViews.map((pv) => {
    const pvCard = el('div', 'card')
    pvCard.style.marginBottom = '14px'
    pvCard.append(el('div', 'k', `场景扩展明细 · ${pv.title || pv.id}`))
    const verifiedWithDetails = (board.experiments ?? []).filter((e) => isPlainObj(e.validatorDetails))
    if (verifiedWithDetails.length === 0) {
      pvCard.append(el('div', 'muted', '已就绪：完成包含明细数据的外部校验后自动展示。'))
      return pvCard
    }
    const latestExp = verifiedWithDetails.at(-1)!
    const details = latestExp.validatorDetails!
    const rowsKey = pv.rowsKey && Array.isArray(details[pv.rowsKey]) ? pv.rowsKey : null
    const arrayKey = rowsKey || Object.keys(details).find((k) => Array.isArray(details[k]))
    const rawRows = arrayKey ? details[arrayKey] : null
    if (Array.isArray(rawRows) && rawRows.length > 0 && rawRows.every((r) => isPlainObj(r))) {
      const cols = [...new Set(rawRows.flatMap((r) => Object.keys(r)))]
      const sub = el('div', 'sub', `最新校验 ${latestExp.id}（共 ${rawRows.length} 项${pv.unit ? ` · 单位 ${pv.unit}` : ''}）`)
      sub.style.marginBottom = '6px'
      pvCard.append(sub)
      const table = el('table')
      const thead = el('thead')
      const hr = el('tr')
      for (const c of cols) {
        hr.append(el('th', undefined, c))
      }
      thead.append(hr)
      table.append(thead)
      const tbody = el('tbody')
      for (const row of rawRows) {
        const tr = el('tr')
        tr.style.cursor = 'default'
        for (const c of cols) {
          const val = row[c]
          const isNum = typeof val === 'number'
          const text = isNum ? `${Number(val.toFixed(3))}${pv.unit && c !== 'shape' ? ` ${pv.unit}` : ''}` : String(val ?? '--')
          tr.append(el('td', isNum ? 'mono num' : 'mono', text))
        }
        tbody.append(tr)
      }
      table.append(tbody)
      pvCard.append(table)
    } else {
      pvCard.append(
        el(
          'div',
          'sub',
          `已采集 ${verifiedWithDetails.length} 条实验扩展明细（最新 ${latestExp.id}：${JSON.stringify(details).slice(0, 180)}）`
        )
      )
    }
    return pvCard
  })
}

function renderEventTable(board: BoardData): HTMLElement {
  const evCard = el('div', 'card')
  evCard.append(el('div', 'k', '时间线明细（倒序）'))
  const table = el('table')
  const thead = el('thead')
  const hrow = el('tr')
  for (const h of ['ID', '泳道', '关联', '事件', '时间']) {
    hrow.append(el('th', undefined, h))
  }
  thead.append(hrow)
  table.append(thead)
  const tbody = el('tbody')
  for (const ev of (board.timeline ?? []).toReversed()) {
    const tr = el('tr')
    tr.style.cursor = 'default'
    tr.append(
      el('td', 'mono', ev.id),
      el('td', 'mono', ev.lane),
      el('td', 'mono', ev.refId || '--'),
      el('td', undefined, ev.label),
      el('td', 'mono muted', ev.at)
    )
    tbody.append(tr)
  }
  table.append(tbody)
  evCard.append(table)
  return evCard
}

export function renderTimelineTab(board: BoardData, options: TimelineTabOptions): HTMLElement {
  const body = el('div', 'content')
  const analytics = computeBoardAnalytics(board)
  body.append(renderKpiStrip(board, analytics))

  const experimentJobIds = new Set<string>(
    (board.experiments ?? [])
      .flatMap((e) => [e.jobId, e.evidenceJobId])
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  )
  const queueCard = renderNpuQueueCard({
    snapshot: options.npuQueue,
    loading: options.npuQueueLoading,
    experimentJobIds,
    onRefresh: options.onRefreshNpuQueue
  })
  if (queueCard) {
    body.append(queueCard)
  }

  const pGrid = el('div', 'progress-grid')
  pGrid.style.marginBottom = '14px'

  const leftCol = el('div')
  const tlCard = el('div', 'card')
  tlCard.style.marginBottom = '14px'
  tlCard.append(
    el('div', 'k', '实验时间线 · 纵虚线为版本合入'),
    buildTimelineSvg(board)
  )
  const insightEl = el('div', `insight ${analytics.insight.level}`)
  insightEl.append(
    el('b', undefined, `${analytics.insight.title}：`),
    document.createTextNode(analytics.insight.message)
  )
  tlCard.append(insightEl)
  leftCol.append(tlCard)

  const chartCard = el('div', 'card')
  chartCard.append(el('div', 'k', '主指标演进曲线 · 实心为主线合入，空心为自测/复测，红叉为失败'))
  const chartSvg = buildMetricChartSvg(board)
  chartCard.append(
    chartSvg ?? el('div', 'muted', '尚无已验证的主线实测记录，完成基线或候选校验后自动绘制。')
  )
  leftCol.append(chartCard)

  const treeCard = el('div', 'card')
  treeCard.append(
    el('div', 'k', '主线配置演化树（含后续版本重测记录，点击查看详情）'),
    buildEvolutionTreeSvg(board, {
      width: 410,
      selectedProposalId: options.selectedProposalId,
      onSelectProposal: options.onSelectProposal
    })
  )

  pGrid.append(leftCol, treeCard)
  body.append(pGrid)

  const kbTable = renderKnowledgeTable(board)
  if (kbTable) {
    body.append(kbTable)
  }
  for (const pvCard of renderPackViews(board)) {
    body.append(pvCard)
  }
  body.append(renderEventTable(board))
  return body
}
