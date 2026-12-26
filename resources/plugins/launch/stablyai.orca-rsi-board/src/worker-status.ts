// Status bar formatter for the RSI board plugin worker.
import { getJobStateLabel } from './labels'
import type { BoardMetricSlot, BoardSnapshotMessage } from './protocol'

export function formatMetricBrief(metric?: BoardMetricSlot | null): string {
  if (!metric || !metric.name) {
    return '指标待填'
  }
  const unit = metric.unit ? ` ${metric.unit}` : ''
  const val =
    typeof metric.value === 'number'
      ? `${Number.isInteger(metric.value) ? metric.value : Number(metric.value.toFixed(2))}${unit}`
      : '--'
  if (
    typeof metric.value === 'number' &&
    typeof metric.baseline === 'number' &&
    metric.baseline !== 0
  ) {
    const pct = ((metric.value - metric.baseline) / Math.abs(metric.baseline)) * 100
    const sign = pct > 0 ? '+' : ''
    return `${metric.name} ${val} (${sign}${pct.toFixed(1)}%)`
  }
  return `${metric.name} ${val}`
}

export function formatStatusBar(snapshot: BoardSnapshotMessage): {
  text: string
  tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
  tooltip: string
} {
  if (!snapshot.path) {
    return {
      text: 'RSI 看板 · 待配置',
      tone: 'neutral',
      tooltip: '打开右侧「RSI 看板」面板并设置 *.serving-board.json / *.rsi-board.json 路径'
    }
  }
  if (!snapshot.ok || !snapshot.board) {
    return {
      text: 'RSI 看板 · 未加载',
      tone: 'warning',
      tooltip: `无法读取 ${snapshot.path}: ${snapshot.error ?? 'unknown error'}`
    }
  }
  const ml = snapshot.board.mainline
  const version = ml?.version?.trim() || '--'
  const metric = formatMetricBrief(ml?.primaryMetric)
  const rev = snapshot.board.revision ?? 0
  const rawJob = snapshot.board.activeJob?.state?.trim() || 'idle'
  const q = snapshot.npuQueue
  let statusSuffix = getJobStateLabel(rawJob)
  let tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' =
    rawJob === 'blocked' ? 'danger' : rawJob === 'running' ? 'accent' : 'neutral'
  let queueTip = ''
  if (q?.configured) {
    if (q.ok) {
      if (q.blockedCount > 0) {
        statusSuffix = `阻塞 ${q.blockedCount}`
        tone = 'danger'
      } else if (q.activeCount > 0 || q.queuedCount > 0) {
        statusSuffix = `NPU 运行${q.activeCount}/排${q.queuedCount}`
        if (q.activeJobs.some((j) => j.isOwnUser)) {
          tone = 'accent'
        }
      }
      const freeCards = q.cards.filter((c) => c.state === 'available').length
      queueTip = `\nNPU 服务器(${q.sshTarget}): 空闲卡 ${freeCards}/${q.cards.length || '-'} · 运行 ${q.activeCount} · 排队 ${q.queuedCount} · 阻塞 ${q.blockedCount}`
    } else if (q.error) {
      queueTip = `\nNPU 服务器(${q.sshTarget}): ${q.error}`
    }
  }
  return {
    text: `${version} · ${metric} · r${rev} (${statusSuffix})`.slice(0, 64),
    tone,
    tooltip: `路径: ${snapshot.path}\n更新时间: ${snapshot.loadedAt}\n监听触发次数: ${snapshot.watchHits}${queueTip}`
  }
}
