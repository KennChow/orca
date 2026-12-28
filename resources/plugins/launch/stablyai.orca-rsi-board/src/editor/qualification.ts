// Authoritative mainline qualification & target-met evaluation shared across KPI cards, charts, insight, and Markdown export.
import type { BoardData, BoardExperiment } from '../protocol'

export type MainlineQualification = {
  hasValidMainline: boolean
  rankingQualified: boolean
  metricReachedTarget: boolean
  targetMet: boolean
  guardViolationText: string | null
  targetStatusText: string
}

function fmtNum(val: number, unit?: string): string {
  const s = Number.isInteger(val) ? String(val) : Number(val.toFixed(2)).toString()
  return unit ? `${s} ${unit}` : s
}

function fmtGap(val: number, unit?: string): string {
  const abs = Math.abs(val)
  const s =
    abs > 0 && abs < 0.01
      ? Number(val.toFixed(6)).toString()
      : Number.isInteger(val)
        ? String(val)
        : Number(val.toFixed(2)).toString()
  return unit ? `${s} ${unit}` : s
}

function findGuardViolation(board: BoardData, headExp: BoardExperiment | null): {
  violation: string | null
  evaluatedLive: boolean
} {
  if (!headExp) {
    return { violation: null, evaluatedLive: false }
  }
  const hasExplicitGuards = Array.isArray(board.scenario?.guards)
  if (hasExplicitGuards) {
    const guards = board.scenario!.guards!
    if (guards.length === 0) {
      // Explicit empty guards list means all previous guards were revoked — never resurface stale guardResults
      return { violation: null, evaluatedLive: true }
    }
    const metrics = headExp.recomputedMetrics ?? null
    for (const g of guards) {
      const key = g.key || g.metric
      if (!key) {
        continue
      }
      const label = g.name || key
      const val = metrics ? metrics[key] : undefined
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return { violation: `缺少必检护栏指标 ${label}，暂不能判定达标`, evaluatedLive: true }
      }
      if (typeof g.max === 'number' && val > g.max) {
        return { violation: `${label} ${fmtNum(val, g.unit)}，超过 ${fmtNum(g.max, g.unit)} 上限`, evaluatedLive: true }
      }
      if (typeof g.min === 'number' && val < g.min) {
        return { violation: `${label} ${fmtNum(val, g.unit)}，低于 ${fmtNum(g.min, g.unit)} 下限`, evaluatedLive: true }
      }
    }
    return { violation: null, evaluatedLive: true }
  }
  const failedRecorded = (headExp.guardResults ?? []).find((gr) => !gr.passed)
  if (failedRecorded) {
    const label = failedRecorded.name || failedRecorded.metric
    const valStr = typeof failedRecorded.value === 'number' ? fmtNum(failedRecorded.value) : '--'
    if (failedRecorded.value === null) {
      return { violation: `缺少必检护栏指标 ${label}，暂不能判定达标`, evaluatedLive: false }
    }
    if (typeof failedRecorded.max === 'number') {
      return { violation: `${label} ${valStr}，超过 ${fmtNum(failedRecorded.max)} 上限`, evaluatedLive: false }
    }
    if (typeof failedRecorded.min === 'number') {
      return { violation: `${label} ${valStr}，低于 ${fmtNum(failedRecorded.min)} 下限`, evaluatedLive: false }
    }
    return { violation: `${label} 未满足约束`, evaluatedLive: false }
  }
  return { violation: null, evaluatedLive: false }
}

function findExtraRankingViolation(
  headExp: BoardExperiment | null,
  guardEvaluatedLive: boolean,
  accEvaluatedLive: boolean
): string | null {
  if (!headExp) {
    return null
  }
  if (headExp.extraRankingConstraintsPassed === false) {
    return '额外排名约束未通过'
  }
  if (headExp.verdicts?.ranking_qualified === false) {
    const hadRecordedGuardFail = (headExp.guardResults ?? []).some((gr) => !gr.passed)
    const hadRecordedAccFail = headExp.accuracyPassed === false
    if (!hadRecordedGuardFail && !hadRecordedAccFail) {
      return '额外排名约束未通过'
    }
    if (hadRecordedGuardFail && !guardEvaluatedLive) {
      return '排名护栏约束未通过'
    }
    if (hadRecordedAccFail && !accEvaluatedLive) {
      return '精度约束未通过'
    }
  }
  return null
}

function findAccuracyViolation(board: BoardData, headExp: BoardExperiment | null): {
  violation: string | null
  evaluatedLive: boolean
} {
  const pol = board.scenario?.accuracyPolicy
  if (!pol || !headExp) {
    return { violation: null, evaluatedLive: false }
  }
  const det = headExp.accuracyDetail
  if (!det) {
    return { violation: headExp.accuracyPassed === false ? '精度核验未通过' : null, evaluatedLive: false }
  }
  const checks = Array.isArray(det.checks) ? det.checks : []
  const getCheckNum = (k: string): number | null => {
    const v = checks.find((c) => c.check === k)?.value
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  }
  const correctCount = typeof det.correctCount === 'number' ? det.correctCount : getCheckNum('correct_count')
  const errorCount = typeof det.errorCount === 'number' ? det.errorCount : getCheckNum('error_count')
  const samplesCount = typeof det.samplesCount === 'number' ? det.samplesCount : null
  const correctRate =
    typeof det.correctRate === 'number'
      ? det.correctRate
      : getCheckNum('correct_rate') ??
        (typeof correctCount === 'number' && typeof samplesCount === 'number' && samplesCount > 0
          ? correctCount / samplesCount
          : null)
  if (typeof pol.min_correct === 'number' && (correctCount === null || correctCount < pol.min_correct)) {
    return {
      violation: `精度答对 ${correctCount ?? '--'} 题，低于 ${pol.min_correct} 题下限`,
      evaluatedLive: true
    }
  }
  if (typeof pol.min === 'number' && (correctRate === null || correctRate < pol.min)) {
    const gotPct = correctRate !== null ? `${Number((correctRate * 100).toFixed(2))}%` : '--'
    const minPct = `${Number((pol.min * 100).toFixed(2))}%`
    return { violation: `精度正确率 ${gotPct}，低于 ${minPct} 下限`, evaluatedLive: true }
  }
  if (typeof pol.max_errors === 'number' && (errorCount === null || errorCount > pol.max_errors)) {
    return {
      violation: `精度异常 ${errorCount ?? '--'} 次，超过 ${pol.max_errors} 次上限`,
      evaluatedLive: true
    }
  }
  return { violation: null, evaluatedLive: true }
}

function formatTargetStatusText(
  pm: NonNullable<NonNullable<BoardData['mainline']>['primaryMetric']>,
  rawGap: number | null,
  targetProgressPct: number | null,
  targetMet: boolean,
  metricReachedTarget: boolean,
  rankingQualified: boolean,
  guardViolationText: string | null
): string {
  if (typeof pm.target !== 'number') {
    return guardViolationText ? `${guardViolationText}（未满足约束）` : ''
  }
  if (targetMet) {
    return '已达目标'
  }
  if (metricReachedTarget && !rankingQualified) {
    return guardViolationText
      ? `${pm.name || '主指标'}已达目标，但 ${guardViolationText}（未达标）`
      : `${pm.name || '主指标'}已达目标，但未满足实验约束（未达标）`
  }
  if (guardViolationText) {
    return `${guardViolationText}（未满足约束）`
  }
  if (rawGap !== null && rawGap > 0) {
    const pctSuffix = targetProgressPct !== null ? `（已缩小差距 ${targetProgressPct}%）` : ''
    return `距目标差 ${fmtGap(rawGap, pm.unit)}${pctSuffix}`
  }
  return ''
}

export function evaluateMainlineQualification(
  board: BoardData,
  rawTargetGap: number | null,
  targetProgressPct: number | null
): MainlineQualification {
  const history = Array.isArray(board.mainline?.history) ? board.mainline.history : []
  const pm = board.mainline?.primaryMetric ?? null
  const hasValidMainline =
    history.length > 0 && typeof pm?.value === 'number' && !board.mainline?.baselineInvalidated
  if (!hasValidMainline || !pm) {
    return {
      hasValidMainline: false,
      rankingQualified: false,
      metricReachedTarget: false,
      targetMet: false,
      guardViolationText: null,
      targetStatusText: ''
    }
  }

  const headEntry = history.at(-1) ?? null
  const headExp = headEntry?.experimentId
    ? (board.experiments ?? []).find((e) => e.id === headEntry.experimentId) ?? null
    : null
  const metricReachedTarget = typeof pm.target === 'number' && rawTargetGap !== null && rawTargetGap <= 0
  if (headExp?.staleContract) {
    return {
      hasValidMainline,
      rankingQualified: false,
      metricReachedTarget,
      targetMet: false,
      guardViolationText: '当前主线基于旧实验规则，待按现行口径确认',
      targetStatusText: '旧规则结果，待按现行口径确认'
    }
  }
  const guardCheck = findGuardViolation(board, headExp)
  const accCheck = findAccuracyViolation(board, headExp)
  const extraViolation = findExtraRankingViolation(headExp, guardCheck.evaluatedLive, accCheck.evaluatedLive)
  const guardViolationText = guardCheck.violation ?? accCheck.violation ?? extraViolation
  const rankingQualified = !guardViolationText
  const targetMet = Boolean(rankingQualified && metricReachedTarget)
  const targetStatusText = formatTargetStatusText(
    pm,
    rawTargetGap,
    targetProgressPct,
    targetMet,
    metricReachedTarget,
    rankingQualified,
    guardViolationText
  )

  return {
    hasValidMainline,
    rankingQualified,
    metricReachedTarget,
    targetMet,
    guardViolationText,
    targetStatusText
  }
}

export type ExperimentBreakdownCounts = {
  totalExperiments: number
  validExperiments: number
  qualifiedExperiments: number
  targetMetExperiments: number
  failedExperiments: number
  cancelledExperiments: number
  invalidExperiments: number
  activeExperiments: number
  unverifiedExperiments: number
  historicalExperiments: number
  historicalValidExperiments: number
  historicalFailedExperiments: number
}

export function formatExperimentBreakdown(a: ExperimentBreakdownCounts): string {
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
