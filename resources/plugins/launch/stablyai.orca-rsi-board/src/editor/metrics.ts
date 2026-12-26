// Pure board analytics & local Markdown summary generator for the wide-screen board.
// Zero hardcoded task metrics, zero network access, zero eval.
import type { BoardData, BoardMetricSlot, BoardTimelineItem } from '../protocol'
import { buildInsight, type BoardInsight } from './insight'

export type { BoardInsight } from './insight'
export { buildBoardMarkdownReport } from './markdown-report'

export type PhaseBreakdown = {
  discussPct: number
  implementPct: number
  npuPct: number
  reviewPct: number
  hasData: boolean
  isEstimated: boolean
}

export type BoardAnalytics = {
  wallElapsedMs: number
  wallElapsedText: string
  lastBusinessAt: string | null
  lastAuditAt: string | null
  topicCount: number
  targetProgressPct: number | null
  targetGap: number | null
  deltaVsBaselinePct: number | null
  npuQueueMs: number
  npuRunMs: number
  npuQueueSharePct: number | null
  npuQueueText: string
  npuRunText: string
  npuMeasuredJobCount: number
  validExperiments: number
  qualifiedExperiments: number
  targetMetExperiments: number
  invalidExperiments: number
  failedExperiments: number
  cancelledExperiments: number
  activeExperiments: number
  unverifiedExperiments: number
  pendingExperiments: number
  historicalExperiments: number
  historicalValidExperiments: number
  historicalFailedExperiments: number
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
  if (!ts) {
    return null
  }
  const ms = Date.parse(ts)
  return Number.isFinite(ms) ? ms : null
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
    return '0m'
  }
  const totalSec = Math.round(ms / 1000)
  if (totalSec < 60) {
    return `${totalSec}s`
  }
  const totalMin = Math.round(totalSec / 60)
  if (totalMin < 60) {
    return `${totalMin}m`
  }
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return m > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${h}h`
}

function classifyJobEvent(ev: BoardTimelineItem): 'queued' | 'running' | 'blocked' | 'terminal' | 'unknown' {
  // Prefer structured jobState persisted by ledger over fragile text matching
  const rawState = (ev.jobState || '').trim().toLowerCase()
  if (rawState) {
    if (rawState === 'blocked') {
      return 'blocked'
    }
    if (rawState === 'running') {
      return 'running'
    }
    if (['queued', 'waiting', 'pending', 'submitting'].includes(rawState)) {
      return 'queued'
    }
    if (['finished', 'completed', 'done', 'failed', 'cancelled', 'canceled', 'verified', 'invalid'].includes(rawState)) {
      return 'terminal'
    }
  }
  // Legacy fallback for historical events recorded before structured jobState
  const text = `${ev.label || ''}`.toLowerCase()
  if (/\bblocked\b/.test(text) || text.includes('阻塞')) {
    return 'blocked'
  }
  if (/\brunning\b/.test(text) || text.includes('运行中')) {
    return 'running'
  }
  if (
    /\b(finished|completed|done|failed|cancelled|canceled|verified)\b/.test(text) ||
    text.includes('完成') ||
    text.includes('失败') ||
    text.includes('取消')
  ) {
    return 'terminal'
  }
  if (/\b(queued|waiting|pending|submitting)\b/.test(text) || text.includes('排队') || text.includes('提交作业')) {
    return 'queued'
  }
  return 'unknown'
}

function classifyPhase(ev: BoardTimelineItem): 'discuss' | 'implement' | 'npu' | 'review' {
  const lane = (ev.lane || '').toLowerCase()
  const cat = (ev.category || '').toLowerCase()
  if (cat === 'job' || lane === 'npu') {
    return 'npu'
  }
  if (
    cat === 'review' ||
    cat === 'measurement' ||
    cat === 'audit' ||
    lane.includes('review') ||
    lane.includes('audit')
  ) {
    return 'review'
  }
  if (lane.includes('implement')) {
    return 'implement'
  }
  return 'discuss'
}

function computePrimaryProgress(pm: BoardMetricSlot | null | undefined): {
  targetProgressPct: number | null
  targetGap: number | null
  deltaVsBaselinePct: number | null
} {
  let targetGap: number | null = null
  if (pm && typeof pm.value === 'number' && typeof pm.target === 'number') {
    const rawGap = pm.direction === 'higher_is_better' ? pm.target - pm.value : pm.value - pm.target
    targetGap = Number(rawGap.toFixed(2))
  }
  if (!pm || typeof pm.value !== 'number' || typeof pm.baseline !== 'number' || pm.baseline === 0) {
    return { targetProgressPct: null, targetGap, deltaVsBaselinePct: null }
  }
  const deltaVsBaselinePct = Number(
    (((pm.value - pm.baseline) / Math.abs(pm.baseline)) * 100).toFixed(1)
  )
  let targetProgressPct: number | null = null
  if (typeof pm.target === 'number' && pm.target !== pm.baseline) {
    targetProgressPct = Math.round(((pm.value - pm.baseline) / (pm.target - pm.baseline)) * 100)
  }
  return { targetProgressPct, targetGap, deltaVsBaselinePct }
}

function computeNpuDurations(
  board: BoardData,
  maxTs: number
): { npuQueueMs: number; npuRunMs: number; measuredJobCount: number } {
  const timeline = Array.isArray(board.timeline) ? board.timeline : []
  const experiments = Array.isArray(board.experiments) ? board.experiments : []
  const jobEventsByExp = new Map<
    string,
    { ms: number; kind: 'queued' | 'running' | 'blocked' | 'terminal' | 'unknown' }[]
  >()
  for (const ev of timeline) {
    if ((ev.category !== 'job' && ev.lane !== 'npu') || !ev.refId) {
      continue
    }
    const ms = parseMs(ev.startAt || ev.at)
    if (ms === null) {
      continue
    }
    const list = jobEventsByExp.get(ev.refId) ?? []
    list.push({ ms, kind: classifyJobEvent(ev) })
    jobEventsByExp.set(ev.refId, list)
  }

  let npuQueueMs = 0
  let npuRunMs = 0
  let measuredJobCount = 0
  for (const [expId, list] of jobEventsByExp.entries()) {
    list.sort((a, b) => a.ms - b.ms)
    let jobContributed = false
    for (let i = 0; i < list.length - 1; i += 1) {
      const dt = Math.max(0, list[i + 1].ms - list[i].ms)
      if (list[i].kind === 'queued') {
        npuQueueMs += dt
        jobContributed = true
      } else if (list[i].kind === 'running') {
        npuRunMs += dt
        jobContributed = true
      }
    }
    const last = list.at(-1)
    if (last && board.activeJob?.experimentId === expId && maxTs > last.ms) {
      if (board.activeJob.state === 'queued' && last.kind === 'queued') {
        npuQueueMs += maxTs - last.ms
        jobContributed = true
      } else if (board.activeJob.state === 'running' && last.kind === 'running') {
        npuRunMs += maxTs - last.ms
        jobContributed = true
      }
    }
    if (jobContributed) {
      measuredJobCount += 1
    }
  }

  if (npuQueueMs === 0 && npuRunMs === 0) {
    for (const exp of experiments) {
      const s = parseMs(exp.startedAt)
      const f = parseMs(exp.finishedAt)
      if (s !== null && f !== null && f > s) {
        npuRunMs += f - s
        measuredJobCount += 1
      }
    }
  }
  return { npuQueueMs, npuRunMs, measuredJobCount }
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
    if (dt === 0) {
      continue
    }
    phaseMs[classifyPhase(datedEvents[i].ev)] += dt
  }
  const total = phaseMs.discuss + phaseMs.implement + phaseMs.npu + phaseMs.review
  if (total <= 0) {
    return { discussPct: 0, implementPct: 0, npuPct: 0, reviewPct: 0, hasData: false, isEstimated: true }
  }
  const discussPct = Math.round((phaseMs.discuss / total) * 100)
  const implementPct = Math.round((phaseMs.implement / total) * 100)
  const npuPct = Math.round((phaseMs.npu / total) * 100)
  return {
    discussPct,
    implementPct,
    npuPct,
    reviewPct: Math.max(0, 100 - discussPct - implementPct - npuPct),
    hasData: true,
    isEstimated: true
  }
}

function computeBusinessSpan(board: BoardData, timeline: BoardTimelineItem[]): {
  wallElapsedMs: number
  effectiveMaxTs: number
  lastBusinessAt: string | null
  lastAuditAt: string | null
} {
  const history = Array.isArray(board.mainline?.history) ? board.mainline.history : []
  const bizTs: { ms: number; iso: string }[] = []
  for (const ev of timeline) {
    const iso = ev.startAt || ev.at
    const ms = parseMs(iso)
    if (ms !== null) {
      bizTs.push({ ms, iso })
    }
  }
  for (const h of history) {
    const ms = parseMs(h.adoptedAt)
    if (ms !== null) {
      bizTs.push({ ms, iso: h.adoptedAt })
    }
  }
  bizTs.sort((a, b) => a.ms - b.ms)

  const minTs = bizTs[0]?.ms ?? 0
  const maxBizTs = bizTs.at(-1)?.ms ?? 0
  const isJobActive = board.activeJob?.state === 'queued' || board.activeJob?.state === 'running'
  const updatedMs = parseMs(board.updatedAt)
  const effectiveMaxTs = isJobActive && updatedMs !== null && updatedMs > maxBizTs ? updatedMs : maxBizTs
  const wallElapsedMs =
    bizTs.length >= 2 || (bizTs.length === 1 && effectiveMaxTs > minTs)
      ? Math.max(0, effectiveMaxTs - minTs)
      : 0
  const lastBusinessAt = bizTs.at(-1)?.iso ?? null
  const auditorMember = (board.members ?? []).find(
    (m) => (m.role || '').toLowerCase() === 'auditor' || (m.name || '').toLowerCase().includes('auditor')
  )
  const lastAuditAt =
    auditorMember?.updatedAt ||
    (board.updatedAt && board.updatedAt !== lastBusinessAt ? board.updatedAt : null)
  return { wallElapsedMs, effectiveMaxTs, lastBusinessAt, lastAuditAt }
}

function countExperimentOutcomes(experiments: NonNullable<BoardData['experiments']>): {
  validExperiments: number
  qualifiedExperiments: number
  targetMetExperiments: number
  invalidExperiments: number
  failedExperiments: number
  cancelledExperiments: number
  activeExperiments: number
  unverifiedExperiments: number
  pendingExperiments: number
  historicalExperiments: number
  historicalValidExperiments: number
  historicalFailedExperiments: number
} {
  const current = experiments.filter((e) => !e.staleContract)
  const historical = experiments.filter((e) => Boolean(e.staleContract))
  const validExperiments = current.filter((e) => e.verdicts?.search_valid).length
  const qualifiedExperiments = current.filter(
    (e) => e.verdicts?.search_valid && e.verdicts?.ranking_qualified
  ).length
  const targetMetExperiments = current.filter(
    (e) => e.verdicts?.search_valid && e.verdicts?.ranking_qualified && e.verdicts?.target_met
  ).length
  const invalidExperiments = current.filter((e) => e.verdicts && !e.verdicts.search_valid).length
  const failedExperiments = current.filter((e) => !e.verdicts && e.status === 'failed').length
  const cancelledExperiments = current.filter((e) => !e.verdicts && e.status === 'cancelled').length
  const activeStates = new Set(['submitting', 'queued', 'running', 'stopping', 'blocked', 'unreconciled'])
  const activeExperiments = current.filter((e) => !e.verdicts && activeStates.has(e.status || '')).length
  const unverifiedExperiments = Math.max(
    0,
    current.length -
      validExperiments -
      invalidExperiments -
      failedExperiments -
      cancelledExperiments -
      activeExperiments
  )
  const historicalValidExperiments = historical.filter((e) => e.verdicts?.search_valid).length
  const historicalFailedExperiments = historical.filter((e) => !e.verdicts && e.status === 'failed').length
  return {
    validExperiments,
    qualifiedExperiments,
    targetMetExperiments,
    invalidExperiments,
    failedExperiments,
    cancelledExperiments,
    activeExperiments,
    unverifiedExperiments,
    pendingExperiments: activeExperiments + unverifiedExperiments,
    historicalExperiments: historical.length,
    historicalValidExperiments,
    historicalFailedExperiments
  }
}

export function formatExperimentBreakdown(a: BoardAnalytics): string {
  const parts: string[] = [`共 ${a.totalExperiments} 次`]
  const prefix = a.historicalExperiments > 0 ? '当期' : ''
  if (a.validExperiments > 0 && a.qualifiedExperiments !== a.validExperiments) {
    parts.push(`${prefix}测量有效 ${a.validExperiments}`, `${prefix}满足约束 ${a.qualifiedExperiments}`)
  } else {
    parts.push(`${prefix}通过 ${a.validExperiments}`)
  }
  if (a.targetMetExperiments > 0) {
    parts.push(`达标 ${a.targetMetExperiments}`)
  }
  if (a.failedExperiments > 0) {
    parts.push(`${prefix}失败 ${a.failedExperiments}`)
  }
  if (a.cancelledExperiments > 0) {
    parts.push(`${prefix}取消 ${a.cancelledExperiments}`)
  }
  if (a.invalidExperiments > 0) {
    parts.push(`${prefix}无效 ${a.invalidExperiments}`)
  }
  if (a.activeExperiments > 0) {
    parts.push(`进行中 ${a.activeExperiments}`)
  }
  if (a.unverifiedExperiments > 0) {
    parts.push(`待验 ${a.unverifiedExperiments}`)
  }
  if (a.historicalExperiments > 0) {
    const histSub = [
      a.historicalValidExperiments > 0 ? `通过 ${a.historicalValidExperiments}` : null,
      a.historicalFailedExperiments > 0 ? `失败 ${a.historicalFailedExperiments}` : null
    ]
      .filter(Boolean)
      .join('、')
    parts.push(`历史归档 ${a.historicalExperiments}${histSub ? `（${histSub}）` : ''}`)
  }
  return parts.join(' · ')
}

export function computeBoardAnalytics(board: BoardData): BoardAnalytics {
  const timeline = Array.isArray(board.timeline) ? board.timeline : []
  const experiments = Array.isArray(board.experiments) ? board.experiments : []
  const proposals = Array.isArray(board.proposals) ? board.proposals : []
  const history = Array.isArray(board.mainline?.history) ? board.mainline.history : []

  const { wallElapsedMs, effectiveMaxTs, lastBusinessAt, lastAuditAt } = computeBusinessSpan(board, timeline)
  const { npuQueueMs, npuRunMs, measuredJobCount } = computeNpuDurations(board, effectiveMaxTs)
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

  const counts = countExperimentOutcomes(experiments)
  const unlockCandidateIds = proposals
    .filter((p) => p.status === 'dormant' && p.unlockCandidate)
    .map((p) => p.id)
  const pendingDormantReviewIds = Array.isArray(board.pendingDormantReview)
    ? board.pendingDormantReview.filter((id) =>
        proposals.some((p) => p.id === id && p.status === 'dormant' && !p.unlockCandidate)
      )
    : []
  const unresolvedUnrecordedCount = (board.unrecordedNotes ?? []).filter((n) => !n.resolved).length
  const { targetProgressPct, targetGap, deltaVsBaselinePct } = computePrimaryProgress(
    board.mainline?.primaryMetric
  )
  const insight = buildInsight(board, {
    unlockCandidateIds,
    pendingDormantReviewIds,
    npuQueueSharePct,
    npuQueueMs,
    npuRunMs,
    totalNpuMs,
    unresolvedUnrecordedCount,
    validExperiments: counts.validExperiments,
    qualifiedExperiments: counts.qualifiedExperiments,
    targetMetExperiments: counts.targetMetExperiments,
    invalidExperiments: counts.invalidExperiments,
    failedExperiments: counts.failedExperiments,
    cancelledExperiments: counts.cancelledExperiments,
    historicalExperiments: counts.historicalExperiments,
    historicalValidExperiments: counts.historicalValidExperiments,
    hasBaseline: history.length > 0 && typeof board.mainline?.primaryMetric?.value === 'number'
  })

  return {
    wallElapsedMs,
    wallElapsedText: formatDurationMs(wallElapsedMs),
    lastBusinessAt,
    lastAuditAt,
    topicCount: Array.isArray(board.topics) ? board.topics.length : 0,
    targetProgressPct,
    targetGap,
    deltaVsBaselinePct,
    npuQueueMs,
    npuRunMs,
    npuQueueSharePct,
    npuQueueText: formatDurationMs(npuQueueMs),
    npuRunText: formatDurationMs(npuRunMs),
    npuMeasuredJobCount: measuredJobCount,
    ...counts,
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
