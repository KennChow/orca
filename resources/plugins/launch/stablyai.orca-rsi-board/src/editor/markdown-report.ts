// Local Markdown summary report exporter for the RSI board.
import { getRootCauseLabel, getStatusLabel } from '../labels'
import type { BoardData } from '../protocol'
import { computeBoardAnalytics, formatExperimentBreakdown } from './metrics'

function fmtMetricVal(val: number | null | undefined, unit?: string): string {
  if (typeof val !== 'number') {
    return '--'
  }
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

export function buildBoardMarkdownReport(board: BoardData, trackName = 'main'): string {
  const analytics = computeBoardAnalytics(board)
  const pm = board.mainline?.primaryMetric
  const lines: string[] = []
  const cardId = board.scenario?.experimentCard?.id
  const cardVer = board.scenario?.experimentCard?.cardVersion
  const ruleVer = board.scenario?.ruleVersion
  const verMeta = [
    typeof cardVer === 'number' ? `卡 v${cardVer}` : null,
    typeof ruleVer === 'number' ? `规则 r${ruleVer}` : null
  ]
    .filter(Boolean)
    .join(' / ')

  lines.push(`# ${board.project || '调优实验摘要'}`, '')
  lines.push(
    `- **实验与轨道**：${cardId ? `${cardId} · ` : ''}轨道 \`${trackName}\`${verMeta ? ` · ${verMeta}` : ''} · rev=${board.revision ?? 0} · 最近业务更新 ${analytics.lastBusinessAt || '--'}${analytics.lastAuditAt ? ` · 最近巡检 ${analytics.lastAuditAt}` : ''}`
  )
  if (board.scenario?.hardware) {
    const fw = board.scenario.envProfile?.framework
    lines.push(`- **运行环境**：${board.scenario.hardware}${fw ? ` · 框架 ${fw}` : ''}`)
  }
  if (board.scenario?.objective) {
    lines.push(`- **实验目标**：${board.scenario.objective}`)
  }
  const deltaText =
    analytics.deltaVsBaselinePct !== null
      ? `（较 V0 ${analytics.deltaVsBaselinePct > 0 ? '+' : ''}${analytics.deltaVsBaselinePct}%）`
      : ''
  const targetText =
    pm && typeof pm.target === 'number'
      ? ` · 目标 ${fmtMetricVal(pm.target, pm.unit)}${analytics.qualification.targetStatusText ? `（${analytics.qualification.targetStatusText}）` : ''}`
      : ''
  lines.push(
    `- **当前主线**：${board.mainline?.version || 'V0'} · ${pm?.name || '主指标'} ${fmtMetricVal(pm?.value, pm?.unit)}${deltaText}${targetText}`
  )
  const npuText =
    analytics.historicalExperiments > 0
      ? `当期 NPU 运行 ${analytics.currentNpuRunText} / 排队 ${analytics.currentNpuQueueText}${analytics.currentNpuQueueSharePct !== null ? `（排队占比 ${analytics.currentNpuQueueSharePct}%）` : ''} · 历史累计 运行 ${analytics.npuRunText} / 排队 ${analytics.npuQueueText}`
      : `NPU 运行 ${analytics.npuRunText} / 排队 ${analytics.npuQueueText}${analytics.npuQueueSharePct !== null ? `（排队占比 ${analytics.npuQueueSharePct}%）` : ''}`
  lines.push(
    `- **历时与作业**：实验历时 ${analytics.wallElapsedText} · ${formatExperimentBreakdown(analytics)} · ${npuText}`
  )
  lines.push(`- **${analytics.insight.title}**：${analytics.insight.message}`, '')

  appendMainlineMarkdown(lines, board, pm?.unit)
  appendProposalsMarkdown(lines, board)
  appendAppendixMarkdown(lines, board)

  lines.push('')
  return `${lines.join('\n')}\n`
}
