// Board status & bottleneck insight builder for the wide-screen board.
import { getExperimentKindLabel, getJobStateLabel } from '../labels'
import type { BoardData } from '../protocol'
import { formatDurationMs } from './metrics'
import type { MainlineQualification } from './qualification'

export type BoardInsight = {
  level: 'danger' | 'warn' | 'info'
  title: string
  message: string
}

export type BuildInsightParams = {
  unlockCandidateIds: string[]
  pendingDormantReviewIds: string[]
  npuQueueSharePct: number | null
  npuQueueMs: number
  npuRunMs: number
  totalNpuMs: number
  historicalNpuQueueMs?: number
  historicalNpuRunMs?: number
  unresolvedUnrecordedCount: number
  validExperiments: number
  qualifiedExperiments: number
  targetMetExperiments: number
  invalidExperiments: number
  failedExperiments: number
  cancelledExperiments: number
  historicalExperiments: number
  historicalValidExperiments: number
  hasBaseline: boolean
  qualification: MainlineQualification
}

function buildBaselineWaitingInsight(board: BoardData): BoardInsight {
  const exps = Array.isArray(board.experiments) ? board.experiments : []
  const currentExps = exps.filter((e) => !e.staleContract)
  const baseExp = currentExps.toReversed().find((e) => e.kind === 'baseline') ?? null
  if (baseExp) {
    const st = (baseExp.status || '').toLowerCase()
    if (['submitting', 'queued', 'running', 'stopping', 'unreconciled'].includes(st)) {
      return {
        level: st === 'unreconciled' ? 'warn' : 'info',
        title: st === 'unreconciled' ? '基线投递待核实' : '基线测量进行中',
        message: `基线作业 ${baseExp.id}（${baseExp.jobId || '待分配作业号'}）当前处于「${getJobStateLabel(st)}」，等待测量完成并执行确定性校验。`
      }
    }
    if (st === 'failed' || st === 'cancelled') {
      return {
        level: 'warn',
        title: '基线测量未完成',
        message: `基线作业 ${baseExp.id} ${st === 'cancelled' ? '已取消' : '执行失败'}，请核查日志后重新执行 V0 基线冷启动测量。`
      }
    }
    if (!baseExp.verdicts) {
      return {
        level: 'warn',
        title: '待校验基线证据',
        message: `基线作业 ${baseExp.id} 已结束运行，尚待执行确定性校验以确立 V0 基线。`
      }
    }
    if (!baseExp.verdicts.ranking_qualified) {
      return {
        level: 'warn',
        title: '基线未满足实验约束',
        message: `基线作业 ${baseExp.id} 测量有效但未满足当前实验卡约束，请核查约束阈值或重新测基线。`
      }
    }
  }
  const otherActive = currentExps
    .toReversed()
    .find((e) =>
      ['submitting', 'queued', 'running', 'stopping', 'unreconciled'].includes((e.status || '').toLowerCase())
    )
  const queuedProps = (board.proposals ?? []).filter((p) => p.status === 'queued').map((p) => p.id)
  const otherNote = otherActive
    ? `当前运行中的是${getExperimentKindLabel(otherActive.kind)}作业 ${otherActive.id}（${getJobStateLabel(otherActive.status)}），并非基线测量。`
    : ''
  const staleCount = exps.length - currentExps.length
  const staleNote = staleCount > 0 ? `另有 ${staleCount} 次历史口径归档实验不可复用。` : ''
  const waitingText =
    queuedProps.length > 0
      ? `待实施提案 ${queuedProps.join('、')} 需在确立隔离基线并完成初审后执行。`
      : '请先确认独立代码目录并完成 V0 基线冷启动测量。'
  return {
    level: 'warn',
    title: '待确认基线测量',
    message: `尚未确立当期 V0 基线，当期已提交作业 ${currentExps.length} 次。${otherNote}${staleNote}${waitingText}`
  }
}

function buildNormalProgressInsight(board: BoardData, params: BuildInsightParams): BoardInsight {
  const scopePrefix = params.historicalExperiments > 0 ? '当期 ' : ''
  const histNpuTotal = (params.historicalNpuRunMs ?? 0) + (params.historicalNpuQueueMs ?? 0)
  const histNpuNote =
    params.historicalExperiments > 0 && histNpuTotal > 0
      ? `；历史累计 运行 ${formatDurationMs(params.historicalNpuRunMs)} / 排队 ${formatDurationMs(params.historicalNpuQueueMs)}`
      : ''
  const npuSummary =
    params.totalNpuMs > 0
      ? `${scopePrefix}NPU 运行 ${formatDurationMs(params.npuRunMs)} / 排队 ${formatDurationMs(params.npuQueueMs)}（排队占比 ${params.npuQueueSharePct ?? 0}%）${histNpuNote}`
      : `${scopePrefix}尚无 NPU 运行耗时记录${histNpuNote}`
  const failSuffix = [
    params.failedExperiments > 0 ? `失败 ${params.failedExperiments} 次` : null,
    params.cancelledExperiments > 0 ? `取消 ${params.cancelledExperiments} 次` : null
  ]
    .filter(Boolean)
    .join('、')
  const validSummary =
    params.validExperiments !== params.qualifiedExperiments
      ? `测量有效 ${params.validExperiments} 次（满足约束 ${params.qualifiedExperiments} 次、达标 ${params.targetMetExperiments} 次）`
      : `校验通过 ${params.validExperiments} 次`
  const histNote =
    params.historicalExperiments > 0
      ? `，历史归档 ${params.historicalExperiments} 次（通过 ${params.historicalValidExperiments} 次）`
      : ''
  const tailNote = failSuffix ? `，${failSuffix}` : ''
  return {
    level: 'info',
    title: '实验进展正常',
    message: `主线位于 ${board.mainline?.version || 'V0'}，${validSummary}（无效 ${params.invalidExperiments} 次${tailNote}）${histNote}，${npuSummary}。`
  }
}

export function buildInsight(board: BoardData, params: BuildInsightParams): BoardInsight {
  const activeState = board.activeJob?.state ?? 'idle'
  if (activeState === 'blocked') {
    return {
      level: 'danger',
      title: '阻塞告警',
      message: `作业 ${board.activeJob?.experimentId || board.activeJob?.jobId || '当前作业'} 处于阻塞（blocked）状态，请停止继续提交并人工核查服务器 NPU 队列。`
    }
  }
  if (!params.hasBaseline) {
    return buildBaselineWaitingInsight(board)
  }
  if (!params.qualification.rankingQualified) {
    const pmName = board.mainline?.primaryMetric?.name || '主指标'
    const reason = params.qualification.guardViolationText || '排名约束核验未通过'
    return {
      level: 'warn',
      title: '未满足实验约束',
      message: params.qualification.metricReachedTarget
        ? `${pmName}已达到目标，但 ${reason}，实验尚未达标。`
        : `当前主线 ${board.mainline?.version || 'V0'} 未满足现行约束（${reason}），请核查限制或重新测量。`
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
    const scopePrefix = params.historicalExperiments > 0 ? '当期 ' : ''
    if (params.npuQueueSharePct !== null) {
      parts.push(
        `${scopePrefix}NPU 排队占实测总耗时 ${params.npuQueueSharePct}%（排队 ${formatDurationMs(params.npuQueueMs)} / 运行 ${formatDurationMs(params.npuRunMs)}）`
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
  return buildNormalProgressInsight(board, params)
}
