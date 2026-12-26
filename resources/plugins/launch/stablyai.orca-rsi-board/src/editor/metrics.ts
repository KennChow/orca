// Pure board analytics & local Markdown summary generator for the wide-screen board.
// Zero hardcoded task metrics, zero network access, zero eval.
import { getJobStateLabel, getRootCauseLabel, getStatusLabel } from '../labels'
import type { BoardData, BoardMetricSlot, BoardTimelineItem } from '../protocol'

export type PhaseBreakdown = {
  discussPct: number
  implementPct: number
  npuPct: number
  reviewPct: number
  hasData: boolean
}

export type BoardInsight = {
  level: 'danger' | 'warn' | 'info'
  title: string
  message: string
}

export type BoardAnalytics = {
  wallElapsedMs: number
  wallElapsedText: string
  topicCount: number
  targetProgressPct: number | null
  deltaVsBaselinePct: number | null
  npuQueueMs: number
  npuRunMs: number
  npuQueueSharePct: number | null
  npuQueueText: string
  npuRunText: string
  validExperiments: number
  invalidExperiments: number
  totalExperiments: number
  adoptedVersionCount: number
  avgVersionMs: number | null
  avgVersionText: string
  phaseBreakdown: PhaseBreakdown
  unlockCandidateIds: string[]
  unresolvedUnrecordedCount: number
  insight: BoardInsight
}

function parseMs(ts?: string | null): number | null {
  if (!ts) {return null}
  const ms = Date.parse(ts)
  return Number.isFinite(ms) ? ms : null
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {return '0m'}
  const totalSec = Math.round(ms / 1000)
  if (totalSec < 60) {return `${totalSec}s`}
  const totalMin = Math.round(totalSec / 60)
  if (totalMin < 60) {return `${totalMin}m`}
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return m > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${h}h`
}

function classifyJobEvent(ev: BoardTimelineItem): 'queued' | 'running' | 'blocked' | 'terminal' {
  const text = `${ev.label || ''}`.toLowerCase()
  if (/\bblocked\b/.test(text) || text.includes('阻塞')) {return 'blocked'}
  if (/\brunning\b/.test(text) || text.includes('运行中')) {return 'running'}
  if (
    /\b(finished|completed|done|failed|cancelled|canceled|verified)\b/.test(text) ||
    text.includes('完成') ||
    text.includes('失败')
  ) {
    return 'terminal'
  }
  return 'queued'
}

function classifyPhase(ev: BoardTimelineItem): 'discuss' | 'implement' | 'npu' | 'review' {
  const lane = (ev.lane || '').toLowerCase()
  const cat = (ev.category || '').toLowerCase()
  if (cat === 'job' || lane === 'npu') {return 'npu'}
  if (
    cat === 'review' ||
    cat === 'measurement' ||
    cat === 'audit' ||
    lane.includes('review') ||
    lane.includes('audit')
  ) {
    return 'review'
  }
  if (lane.includes('implement')) {return 'implement'}
  return 'discuss'
}

function computePrimaryProgress(pm: BoardMetricSlot | null | undefined): {
  targetProgressPct: number | null
  deltaVsBaselinePct: number | null
} {
  if (!pm || typeof pm.value !== 'number' || typeof pm.baseline !== 'number' || pm.baseline === 0) {
    return { targetProgressPct: null, deltaVsBaselinePct: null }
  }
  const deltaVsBaselinePct = Number(
    (((pm.value - pm.baseline) / Math.abs(pm.baseline)) * 100).toFixed(1)
  )
  let targetProgressPct: number | null = null
  if (typeof pm.target === 'number' && pm.target !== pm.baseline) {
    targetProgressPct = Math.round(((pm.value - pm.baseline) / (pm.target - pm.baseline)) * 100)
  }
  return { targetProgressPct, deltaVsBaselinePct }
}

function computeNpuDurations(board: BoardData, maxTs: number): { npuQueueMs: number; npuRunMs: number } {
  const timeline = Array.isArray(board.timeline) ? board.timeline : []
  const experiments = Array.isArray(board.experiments) ? board.experiments : []
  const jobEventsByExp = new Map<
    string,
    { ms: number; kind: 'queued' | 'running' | 'blocked' | 'terminal' }[]
  >()
  for (const ev of timeline) {
    if ((ev.category !== 'job' && ev.lane !== 'npu') || !ev.refId) {continue}
    const ms = parseMs(ev.startAt || ev.at)
    if (ms === null) {continue}
    const list = jobEventsByExp.get(ev.refId) ?? []
    list.push({ ms, kind: classifyJobEvent(ev) })
    jobEventsByExp.set(ev.refId, list)
  }

  let npuQueueMs = 0
  let npuRunMs = 0
  for (const [expId, list] of jobEventsByExp.entries()) {
    list.sort((a, b) => a.ms - b.ms)
    for (let i = 0; i < list.length - 1; i += 1) {
      const dt = Math.max(0, list[i + 1].ms - list[i].ms)
      if (list[i].kind === 'queued') {npuQueueMs += dt}
      else if (list[i].kind === 'running') {npuRunMs += dt}
    }
    const last = list.at(-1)
    if (last && board.activeJob?.experimentId === expId && maxTs > last.ms) {
      if (board.activeJob.state === 'queued' && last.kind === 'queued') {npuQueueMs += maxTs - last.ms}
      else if (board.activeJob.state === 'running' && last.kind === 'running') {npuRunMs += maxTs - last.ms}
    }
  }

  if (npuQueueMs === 0 && npuRunMs === 0) {
    for (const exp of experiments) {
      const s = parseMs(exp.startedAt)
      const f = parseMs(exp.finishedAt)
      if (s !== null && f !== null && f > s) {npuRunMs += f - s}
    }
  }
  return { npuQueueMs, npuRunMs }
}

function computePhaseBreakdown(timeline: BoardTimelineItem[]): PhaseBreakdown {
  const MAX_GAP_MS = 30 * 60 * 1000
  const phaseMs = { discuss: 0, implement: 0, npu: 0, review: 0 }
  const datedEvents = timeline
    .map((ev) => ({ ev, ms: parseMs(ev.startAt || ev.at) }))
    .filter((x): x is { ev: BoardTimelineItem; ms: number } => x.ms !== null)
    .sort((a, b) => a.ms - b.ms)

  for (let i = 0; i < datedEvents.length - 1; i += 1) {
    const dt = Math.min(MAX_GAP_MS, Math.max(0, datedEvents[i + 1].ms - datedEvents[i].ms))
    if (dt === 0) {continue}
    phaseMs[classifyPhase(datedEvents[i].ev)] += dt
  }
  const total = phaseMs.discuss + phaseMs.implement + phaseMs.npu + phaseMs.review
  if (total <= 0) {
    return { discussPct: 0, implementPct: 0, npuPct: 0, reviewPct: 0, hasData: false }
  }
  const discussPct = Math.round((phaseMs.discuss / total) * 100)
  const implementPct = Math.round((phaseMs.implement / total) * 100)
  const npuPct = Math.round((phaseMs.npu / total) * 100)
  return {
    discussPct,
    implementPct,
    npuPct,
    reviewPct: Math.max(0, 100 - discussPct - implementPct - npuPct),
    hasData: true
  }
}

function buildInsight(
  board: BoardData,
  params: {
    unlockCandidateIds: string[]
    pendingDormantReviewIds: string[]
    npuQueueSharePct: number | null
    npuQueueMs: number
    npuRunMs: number
    totalNpuMs: number
    unresolvedUnrecordedCount: number
    validExperiments: number
    invalidExperiments: number
  }
): BoardInsight {
  const activeState = board.activeJob?.state ?? 'idle'
  if (activeState === 'blocked') {
    return {
      level: 'danger',
      title: '阻塞告警',
      message: `作业 ${board.activeJob?.experimentId || board.activeJob?.jobId || '当前作业'} 处于阻塞（blocked）状态，请停止继续提交并人工核查服务器 NPU 队列。`
    }
  }
  if (params.unlockCandidateIds.length > 0) {
    return {
      level: 'warn',
      title: '可重新评估',
      message: `已挂起提案 ${params.unlockCandidateIds.join('、')} 满足恢复条件（★ 可重测），建议由 Coordinator 组织评估是否重新启用并复测。`
    }
  }
  if (params.pendingDormantReviewIds.length > 0) {
    return {
      level: 'warn',
      title: '待重新评估',
      message: `主线已更新至 ${board.mainline?.version || 'V0'}，已挂起提案 ${params.pendingDormantReviewIds.join('、')} 尚未按当前主线复查恢复条件，待 Auditor 巡检评估。`
    }
  }
  if (activeState === 'queued' || (params.npuQueueSharePct !== null && params.npuQueueSharePct >= 40)) {
    const parts: string[] = []
    if (params.npuQueueSharePct !== null) {
      parts.push(
        `NPU 排队占实测总耗时 ${params.npuQueueSharePct}%（排队 ${formatDurationMs(params.npuQueueMs)} / 运行 ${formatDurationMs(params.npuRunMs)}）`
      )
    }
    if (activeState === 'queued' || activeState === 'running') {
      parts.push(`当前活跃作业 ${board.activeJob?.experimentId || ''}（${getJobStateLabel(activeState)}）`)
    }
    if (params.unresolvedUnrecordedCount > 0) {
      parts.push(`另有 ${params.unresolvedUnrecordedCount} 条未入账结论待补充`)
    }
    return {
      level: 'warn',
      title: '瓶颈提示',
      message: `${parts.join('；')}。等待排队期间可先做 CPU 侧源码分析与候选准备。`
    }
  }
  if (params.unresolvedUnrecordedCount > 0) {
    return {
      level: 'warn',
      title: '待补记录',
      message: `有 ${params.unresolvedUnrecordedCount} 条群内提到的结论尚未写入账本，请在提案页点击“未入账结论”补充编号与依据。`
    }
  }
  const npuSummary =
    params.totalNpuMs > 0
      ? `NPU 运行 ${formatDurationMs(params.npuRunMs)} / 排队 ${formatDurationMs(params.npuQueueMs)}（排队占比 ${params.npuQueueSharePct ?? 0}%）`
      : '尚无 NPU 运行耗时记录'
  return {
    level: 'info',
    title: '运行正常',
    message: `主线位于 ${board.mainline?.version || 'V0'}，已完成 ${params.validExperiments} 次有效校验（无效 ${params.invalidExperiments} 次），${npuSummary}。`
  }
}

export function computeBoardAnalytics(board: BoardData): BoardAnalytics {
  const timeline = Array.isArray(board.timeline) ? board.timeline : []
  const experiments = Array.isArray(board.experiments) ? board.experiments : []
  const proposals = Array.isArray(board.proposals) ? board.proposals : []
  const history = Array.isArray(board.mainline?.history) ? board.mainline.history : []

  const allTs: number[] = []
  for (const ev of timeline) {
    const ms = parseMs(ev.startAt || ev.at)
    if (ms !== null) {allTs.push(ms)}
  }
  for (const h of history) {
    const ms = parseMs(h.adoptedAt)
    if (ms !== null) {allTs.push(ms)}
  }
  const updatedMs = parseMs(board.updatedAt)
  if (updatedMs !== null) {allTs.push(updatedMs)}

  const minTs = allTs.length > 0 ? Math.min(...allTs) : 0
  const maxTs = allTs.length > 0 ? Math.max(...allTs) : 0
  const wallElapsedMs = allTs.length >= 2 ? Math.max(0, maxTs - minTs) : 0

  const { npuQueueMs, npuRunMs } = computeNpuDurations(board, maxTs)
  const totalNpuMs = npuQueueMs + npuRunMs
  const npuQueueSharePct = totalNpuMs > 0 ? Math.round((npuQueueMs / totalNpuMs) * 100) : null

  const adoptedVersionCount = Math.max(0, history.length - 1)
  let avgVersionMs: number | null = null
  if (adoptedVersionCount > 0) {
    const firstAdopted = parseMs(history[0]?.adoptedAt)
    const lastAdopted = parseMs(history.at(-1)?.adoptedAt)
    if (firstAdopted !== null && lastAdopted !== null && lastAdopted > firstAdopted) {
      avgVersionMs = Math.round((lastAdopted - firstAdopted) / adoptedVersionCount)
    } else if (wallElapsedMs > 0) {
      avgVersionMs = Math.round(wallElapsedMs / adoptedVersionCount)
    }
  }

  const validExperiments = experiments.filter((e) => e.verdicts?.search_valid).length
  const invalidExperiments = experiments.filter((e) => e.verdicts && !e.verdicts.search_valid).length
  const unlockCandidateIds = proposals
    .filter((p) => p.status === 'dormant' && p.unlockCandidate)
    .map((p) => p.id)
  const pendingDormantReviewIds = Array.isArray(board.pendingDormantReview)
    ? board.pendingDormantReview.filter((id) =>
        proposals.some((p) => p.id === id && p.status === 'dormant' && !p.unlockCandidate)
      )
    : []
  const unresolvedUnrecordedCount = (board.unrecordedNotes ?? []).filter((n) => !n.resolved).length
  const { targetProgressPct, deltaVsBaselinePct } = computePrimaryProgress(board.mainline?.primaryMetric)
  const insight = buildInsight(board, {
    unlockCandidateIds,
    pendingDormantReviewIds,
    npuQueueSharePct,
    npuQueueMs,
    npuRunMs,
    totalNpuMs,
    unresolvedUnrecordedCount,
    validExperiments,
    invalidExperiments
  })

  return {
    wallElapsedMs,
    wallElapsedText: formatDurationMs(wallElapsedMs),
    topicCount: Array.isArray(board.topics) ? board.topics.length : 0,
    targetProgressPct,
    deltaVsBaselinePct,
    npuQueueMs,
    npuRunMs,
    npuQueueSharePct,
    npuQueueText: formatDurationMs(npuQueueMs),
    npuRunText: formatDurationMs(npuRunMs),
    validExperiments,
    invalidExperiments,
    totalExperiments: experiments.length,
    adoptedVersionCount,
    avgVersionMs,
    avgVersionText: avgVersionMs !== null ? formatDurationMs(avgVersionMs) : '--',
    phaseBreakdown: computePhaseBreakdown(timeline),
    unlockCandidateIds,
    unresolvedUnrecordedCount,
    insight
  }
}

function fmtMetricVal(val: number | null | undefined, unit?: string): string {
  if (typeof val !== 'number') {return '--'}
  const numStr = Number.isInteger(val) ? String(val) : Number(val.toFixed(2)).toString()
  return unit ? `${numStr} ${unit}` : numStr
}

function appendMainlineMarkdown(lines: string[], board: BoardData, unit?: string): void {
  const pm = board.mainline?.primaryMetric
  lines.push('## 主线演进历史', '')
  lines.push(`| 版本 | 提案 | 复测实验 | ${pm?.name || '主指标'} | 较 V0 | Commit | 配置摘要 |`)
  lines.push('| --- | --- | --- | --- | --- | --- | --- |')
  for (const h of board.mainline?.history ?? []) {
    const delta = typeof h.deltaPct === 'number' ? `${h.deltaPct > 0 ? '+' : ''}${h.deltaPct}%` : '--'
    const sha = h.commitSha ? h.commitSha.slice(0, 8) : '--'
    const cfg = h.configurationSha256 ? h.configurationSha256.slice(0, 8) : '--'
    lines.push(
      `| ${h.version} | ${h.proposalId || '基线'} | ${h.experimentId || '--'} | ${fmtMetricVal(h.primaryValue, unit)} | ${delta} | \`${sha}\` | \`${cfg}\` |`
    )
  }
  lines.push('')
}

function appendProposalsMarkdown(lines: string[], board: BoardData): void {
  lines.push('## 提案台账与最终结论', '')
  lines.push('| 提案 | 议题 | 状态 | 根因 | 关联实验 | 结论与依据 |')
  lines.push('| --- | --- | --- | --- | --- | --- |')
  for (const p of board.proposals ?? []) {
    const rationale = (p.rationale || p.hypothesis || '--').replace(/\s+/g, ' ').replace(/\|/g, '\\|')
    const title = (p.title || '').replace(/\|/g, '\\|')
    const exps = (p.experiments ?? []).join(', ') || '--'
    const star = p.status === 'dormant' && p.unlockCandidate ? ' ★可重测' : ''
    lines.push(
      `| ${p.id} ${title} | ${p.topicId || '--'} | ${getStatusLabel(p.status, board)}${star} | ${getRootCauseLabel(p.rootCause, board)} | ${exps} | ${rationale} |`
    )
  }
}

function appendAppendixMarkdown(lines: string[], board: BoardData): void {
  const unrecorded = (board.unrecordedNotes ?? []).filter((n) => !n.resolved)
  if (unrecorded.length > 0) {
    lines.push('', '## 未入账结论', '')
    for (const n of unrecorded) {
      lines.push(`- [${n.id}] ${n.summary}（登记：${n.reportedBy || '--'} · ${n.at}）`)
    }
  }

  const kbStats = Array.isArray(board.knowledgeStats) ? board.knowledgeStats : []
  if (kbStats.length > 0) {
    lines.push('', '## 知识源引用与采纳率', '')
    lines.push('| 知识源 | 引用次数 | 采纳次数 | 采纳率 |')
    lines.push('| --- | --- | --- | --- |')
    for (const ks of kbStats) {
      lines.push(`| ${ks.sourceId} | ${ks.citations} | ${ks.adoptedCitations} | ${ks.adoptionRate}% |`)
    }
  }
}

export function buildBoardMarkdownReport(board: BoardData): string {
  const analytics = computeBoardAnalytics(board)
  const pm = board.mainline?.primaryMetric
  const lines: string[] = []

  lines.push(`# ${board.project || '调优实验摘要'}`, '')
  lines.push(`- **快照版本**：rev=${board.revision ?? 0}（更新于 ${board.updatedAt || '--'}）`)
  if (board.scenario?.hardware) {
    lines.push(`- **运行环境**：${board.scenario.hardware}`)
  }
  if (board.scenario?.objective) {
    lines.push(`- **实验目标**：${board.scenario.objective}`)
  }
  const deltaText =
    analytics.deltaVsBaselinePct !== null
      ? `（较 V0 ${analytics.deltaVsBaselinePct > 0 ? '+' : ''}${analytics.deltaVsBaselinePct}%）`
      : ''
  const targetText =
    pm && typeof pm.target === 'number' ? ` · 目标 ${fmtMetricVal(pm.target, pm.unit)}` : ''
  lines.push(
    `- **当前主线**：${board.mainline?.version || 'V0'} · ${pm?.name || '主指标'} ${fmtMetricVal(pm?.value, pm?.unit)}${deltaText}${targetText}`
  )
  const shareText =
    analytics.npuQueueSharePct !== null ? `（排队占比 ${analytics.npuQueueSharePct}%）` : ''
  lines.push(
    `- **耗时与作业**：已运行 ${analytics.wallElapsedText} · NPU 运行 ${analytics.npuRunText} / 排队 ${analytics.npuQueueText}${shareText} · 平均每版本 ${analytics.avgVersionText}`
  )
  lines.push(`- **${analytics.insight.title}**：${analytics.insight.message}`, '')

  appendMainlineMarkdown(lines, board, pm?.unit)
  appendProposalsMarkdown(lines, board)
  appendAppendixMarkdown(lines, board)

  lines.push('')
  return `${lines.join('\n')}\n`
}
