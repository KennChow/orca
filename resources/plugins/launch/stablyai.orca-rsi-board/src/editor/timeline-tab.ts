// Progress & Timeline tab renderer for the wide-screen RSI board editor.
import type { BoardData } from '../protocol'
import { buildEvolutionTreeSvg, buildMetricChartSvg, buildTimelineSvg } from './charts'
import { computeBoardAnalytics } from './metrics'
import { el, fmtVal } from './styles'

function renderKnowledgeCard(board: BoardData): HTMLElement | null {
  const kbSources = Array.isArray(board.knowledgeSources) ? board.knowledgeSources : []
  const kbStats = Array.isArray(board.knowledgeStats) ? board.knowledgeStats : []
  if (kbSources.length === 0 && kbStats.length === 0) {
    return null
  }
  const kbCard = el('div', 'card')
  kbCard.style.marginBottom = '14px'
  kbCard.append(el('div', 'k', '生效知识源与引用采纳率（按账本统计）'))
  const statsById = new Map(kbStats.map((s) => [s.sourceId, s]))
  const allIds = [...new Set([...kbSources.map((s) => s.id), ...kbStats.map((s) => s.sourceId)])]
  const table = el('table')
  const thead = el('thead')
  const hr = el('tr')
  for (const h of ['知识源', '类型 / 版本', '角色范围', '引用次数', '采纳次数', '采纳率']) {
    hr.append(el('th', undefined, h))
  }
  thead.append(hr)
  const tbody = el('tbody')
  for (const sid of allIds) {
    const src = kbSources.find((s) => s.id === sid)
    const st = statsById.get(sid)
    const verLabel = src
      ? `${src.type}${src.version ? ` @ ${src.version}` : src.ref ? ` @ ${src.ref}` : ''}`
      : '--'
    const tr = el('tr')
    tr.append(
      el('td', 'mono', sid),
      el('td', 'mono muted', verLabel),
      el('td', 'mono muted', src?.roles?.join(', ') || '--'),
      el('td', 'mono', String(st?.citations ?? 0)),
      el('td', 'mono', String(st?.adoptedCitations ?? 0)),
      el('td', 'mono', st && st.citations > 0 ? `${st.adoptionRate}%` : '--')
    )
    tbody.append(tr)
  }
  table.append(thead, tbody)
  kbCard.append(table)
  return kbCard
}

function renderKpiGrid(board: BoardData, replaceCount: number): HTMLElement {
  const ml = board.mainline ?? {}
  const pm = ml.primaryMetric ?? null
  const proposals = board.proposals ?? []
  const analytics = computeBoardAnalytics(board)
  const kpis = el('div', 'kpi-grid')
  const addKpi = (title: string, value: string, sub: string) => {
    const c = el('div', 'card')
    c.append(el('div', 'k', title), el('div', 'v', value), el('div', 'sub', sub))
    kpis.append(c)
  }
  const deltaText =
    analytics.deltaVsBaselinePct !== null
      ? `${analytics.deltaVsBaselinePct > 0 ? '+' : ''}${analytics.deltaVsBaselinePct}% vs V0`
      : '基线待填'
  const progressText =
    analytics.targetProgressPct !== null ? ` · 目标进度 ${analytics.targetProgressPct}%` : ''
  const adopted = proposals.filter((p) => p.status === 'adopted').length
  const dormant = proposals.filter((p) => p.status === 'dormant').length
  const rejected = proposals.filter((p) => p.status === 'closed_rejected').length
  const active = proposals.length - adopted - dormant - rejected
  const pb = analytics.phaseBreakdown

  addKpi('已运行', analytics.wallElapsedText, `${analytics.topicCount} 个议题 · 快照 rev=${board.revision ?? 0}`)
  addKpi(
    '当前主线',
    pm?.name ? `${ml.version ?? '--'} · ${fmtVal(pm.value, pm.unit)}` : `${ml.version ?? '--'} · 主指标待填`,
    pm?.name ? `${pm.name} | ${deltaText}${progressText}` : '等待任务初始化主指标槽位'
  )
  addKpi(
    `提案 ${proposals.length}`,
    `${adopted} / ${dormant} / ${rejected} / ${active}`,
    `采纳 / 挂起 / 拒绝 / 在途${analytics.unlockCandidateIds.length > 0 ? ` · ★可解锁 ${analytics.unlockCandidateIds.length}` : ''}`
  )
  addKpi(
    'NPU 时间',
    analytics.npuRunMs > 0 ? `${analytics.npuRunText} 运行` : `${analytics.totalExperiments} 次作业`,
    `排队 ${analytics.npuQueueText} · 有效 ${analytics.validExperiments} · 无效 ${analytics.invalidExperiments} · ${board.activeJob?.state ?? 'idle'}`
  )
  addKpi(
    '平均每版本',
    analytics.avgVersionText,
    pb.hasData
      ? `讨论 ${pb.discussPct}% · 实施 ${pb.implementPct}% · NPU ${pb.npuPct}% · 复核 ${pb.reviewPct}%`
      : `已采纳版本 ${analytics.adoptedVersionCount} · 外部刷新=${replaceCount}`
  )
  return kpis
}

export function renderTimelineTab(
  board: BoardData,
  options: {
    selectedProposalId: string | null
    replaceCount: number
    onSelectProposal: (id: string) => void
  }
): HTMLElement {
  const body = el('div', 'content')
  const analytics = computeBoardAnalytics(board)
  body.append(renderKpiGrid(board, options.replaceCount))

  const pGrid = el('div', 'progress-grid')
  pGrid.style.marginBottom = '14px'

  const leftCol = el('div')
  const tlCard = el('div', 'card')
  tlCard.style.marginBottom = '14px'
  tlCard.append(el('div', 'k', '多泳道时间线（纯本地 SVG，纵虚线为主线合入点）'), buildTimelineSvg(board))
  const insightEl = el('div', `insight ${analytics.insight.level}`)
  insightEl.append(
    el('b', undefined, `${analytics.insight.title}：`),
    document.createTextNode(analytics.insight.message)
  )
  tlCard.append(insightEl)

  const chartCard = el('div', 'card')
  chartCard.append(el('div', 'k', '主指标演进曲线（实心点为主线版本，空心点为其他实验）'))
  const chartSvg = buildMetricChartSvg(board)
  chartCard.append(
    chartSvg ?? el('div', 'muted', '尚无已验证的主线实测记录，完成基线或候选校验后自动绘制。')
  )
  leftCol.append(tlCard, chartCard)

  const treeCard = el('div', 'card')
  treeCard.append(
    el('div', 'k', '主线配置演化树（每条横带挂载该版本上派生的提案，点击可查看详情）'),
    buildEvolutionTreeSvg(board, {
      width: 410,
      selectedProposalId: options.selectedProposalId,
      onSelectProposal: options.onSelectProposal
    })
  )
  pGrid.append(leftCol, treeCard)
  body.append(pGrid)

  const kbCard = renderKnowledgeCard(board)
  if (kbCard) {
    body.append(kbCard)
  }

  for (const pv of board.packViews ?? []) {
    const pvCard = el('div', 'card')
    pvCard.style.marginBottom = '14px'
    pvCard.append(el('div', 'k', `场景扩展视图 · ${pv.title || pv.id}（${pv.type}）`))
    const verifiedWithDetails = (board.experiments ?? []).filter((e) => e.validatorDetails)
    pvCard.append(
      verifiedWithDetails.length === 0
        ? el('div', 'muted', '已就绪：完成包含明细数据的外部校验后自动渲染此视图。')
        : el(
            'div',
            'sub',
            `已采集 ${verifiedWithDetails.length} 条实验扩展明细（类型：${pv.type}，单位：${pv.unit || '-'}）`
          )
    )
    body.append(pvCard)
  }

  const evCard = el('div', 'card')
  evCard.append(el('div', 'k', '时间线明细（倒序）'))
  const table = el('table')
  const thead = el('thead')
  const hrow = el('tr')
  for (const h of ['ID', '泳道', '关联', '事件', '时间']) {
    hrow.append(el('th', undefined, h))
  }
  thead.append(hrow)
  const tbody = el('tbody')
  for (const ev of (board.timeline ?? []).toReversed()) {
    const tr = el('tr')
    tr.append(
      el('td', 'mono', ev.id),
      el('td', 'mono', ev.lane),
      el('td', 'mono', ev.refId || '--'),
      el('td', undefined, ev.label),
      el('td', 'mono muted', ev.at)
    )
    tbody.append(tr)
  }
  table.append(thead, tbody)
  evCard.append(table)
  body.append(evCard)
  return body
}
