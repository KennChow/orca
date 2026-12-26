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

function findGuardViolation(board: BoardData, headExp: BoardExperiment | null): string | null {
  if (!headExp) {
    return null
  }
  const guards = Array.isArray(board.scenario?.guards) ? board.scenario.guards : []
  if (guards.length > 0 && headExp.recomputedMetrics) {
    for (const g of guards) {
      const key = g.key || g.metric
      if (!key) {
        continue
      }
      const val = headExp.recomputedMetrics[key]
      if (typeof val !== 'number') {
        continue
      }
      const label = g.name || key
      if (typeof g.max === 'number' && val > g.max) {
        return `${label} ${fmtNum(val, g.unit)}，超过 ${fmtNum(g.max, g.unit)} 上限`
      }
      if (typeof g.min === 'number' && val < g.min) {
        return `${label} ${fmtNum(val, g.unit)}，低于 ${fmtNum(g.min, g.unit)} 下限`
      }
    }
  }
  const failedRecorded = (headExp.guardResults ?? []).find((gr) => !gr.passed)
  if (failedRecorded) {
    const spec = guards.find((g) => (g.key || g.metric) === failedRecorded.metric)
    const unit = spec?.unit
    const label = failedRecorded.name || failedRecorded.metric
    const valStr = typeof failedRecorded.value === 'number' ? fmtNum(failedRecorded.value, unit) : '--'
    if (typeof failedRecorded.max === 'number') {
      return `${label} ${valStr}，超过 ${fmtNum(failedRecorded.max, unit)} 上限`
    }
    if (typeof failedRecorded.min === 'number') {
      return `${label} ${valStr}，低于 ${fmtNum(failedRecorded.min, unit)} 下限`
    }
    return `${label} 未满足约束`
  }
  return null
}

export function evaluateMainlineQualification(
  board: BoardData,
  targetGap: number | null,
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
  const guardViolationText = findGuardViolation(board, headExp)
  const rankingQualified = !guardViolationText && headExp?.verdicts?.ranking_qualified !== false
  const metricReachedTarget = typeof pm.target === 'number' && targetGap !== null && targetGap <= 0
  const backendAllowsTargetMet = headExp?.verdicts ? headExp.verdicts.ranking_qualified !== false : true
  const targetMet = Boolean(rankingQualified && backendAllowsTargetMet && metricReachedTarget)

  let targetStatusText = ''
  if (typeof pm.target === 'number') {
    if (targetMet) {
      targetStatusText = '已达目标'
    } else if (metricReachedTarget && !rankingQualified) {
      targetStatusText = guardViolationText
        ? `${pm.name || '主指标'}已达目标，但 ${guardViolationText}（未达标）`
        : `${pm.name || '主指标'}已达目标，但未满足实验约束（未达标）`
    } else if (guardViolationText) {
      targetStatusText = `${guardViolationText}（未满足约束）`
    } else if (targetGap !== null && targetGap > 0) {
      const pctSuffix = targetProgressPct !== null ? `（已缩小差距 ${targetProgressPct}%）` : ''
      targetStatusText = `距目标差 ${fmtNum(targetGap, pm.unit)}${pctSuffix}`
    }
  } else if (guardViolationText) {
    targetStatusText = `${guardViolationText}（未满足约束）`
  }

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
