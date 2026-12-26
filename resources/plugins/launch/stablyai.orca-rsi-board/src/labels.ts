// Single source of truth for natural Chinese display labels across all board surfaces.
// Storage keeps stable English enum keys; UI and Markdown export always show Chinese labels,
// preferring pack.yaml overrides (scenario.packConfig.statusLabels / rootCauseLabels) when present.
import type { BoardData, BoardProposal } from './protocol'

export type StatusStyleMeta = {
  label: string
  color: string
  dashed: boolean
}

export type KanbanColumn = {
  key: string
  title: string
  statuses: readonly string[]
}

export const DEFAULT_STATUS_META: Record<string, StatusStyleMeta> = {
  discussing: { label: '讨论中', color: '#a78bfa', dashed: false },
  queued: { label: '待实施', color: '#38bdf8', dashed: false },
  implementing: { label: '实施中', color: '#60a5fa', dashed: false },
  testing: { label: '实测中', color: '#f59e0b', dashed: false },
  reviewing: { label: '复测中', color: '#2dd4bf', dashed: false },
  rework: { label: '修改中', color: '#fb923c', dashed: true },
  adopted: { label: '已采纳', color: '#34d399', dashed: false },
  dormant: { label: '已挂起', color: '#fbbf24', dashed: true },
  closed_rejected: { label: '已拒绝', color: '#f87171', dashed: true }
}

export const DEFAULT_ROOT_CAUSE_LABELS: Record<string, string> = {
  verified_gain: '实测有效',
  physical_impossible: '方案不可行',
  constraint_violation: '不满足约束',
  already_covered: '已有同类优化',
  impl_failed: '实现失败',
  masked_no_diff: '当前无明显收益'
}

export const KANBAN_COLUMNS: readonly KanbanColumn[] = [
  { key: 'discussing', title: '讨论中', statuses: ['discussing', 'rework'] },
  { key: 'queued', title: '待实施', statuses: ['queued'] },
  { key: 'implementing', title: '实施中', statuses: ['implementing'] },
  { key: 'testing', title: '实测 / 复测', statuses: ['testing', 'reviewing'] },
  { key: 'adopted', title: '已采纳', statuses: ['adopted'] },
  { key: 'dormant', title: '已挂起', statuses: ['dormant'] },
  { key: 'closed_rejected', title: '已拒绝', statuses: ['closed_rejected'] }
]

export const STATUS_FILTER_KEYS = [
  'discussing',
  'queued',
  'implementing',
  'testing',
  'reviewing',
  'adopted',
  'dormant',
  'closed_rejected'
] as const

export const LANE_LABELS: Record<string, string> = {
  fast: '常规流程',
  slow: '重点评审'
}

export const REVIEW_VERDICT_LABELS: Record<string, string> = {
  approve: '同意',
  concern: '存疑',
  reject: '反对'
}

export const EXPERIMENT_KIND_LABELS: Record<string, string> = {
  baseline: '基线',
  candidate: '候选自测',
  independent_retest: '独立复测',
  diagnostic: '诊断'
}

export const JOB_STATE_LABELS: Record<string, string> = {
  idle: '空闲',
  submitting: '提交中',
  queued: '排队中',
  waiting: '排队中',
  pending: '排队中',
  running: '运行中',
  stopping: '停止中',
  unreconciled: '待核实',
  blocked: '阻塞',
  completed: '已完成',
  done: '已完成',
  finished: '已完成',
  verified: '已通过',
  invalid: '校验未通过',
  failed: '失败',
  cancelled: '已取消',
  canceled: '已取消',
  unknown: '未知'
}

export const TARGET_SOURCE_LABELS: Record<string, string> = {
  settings: '插件设置覆写',
  query: '页面指定',
  board: '实验账本',
  env_yaml: '环境档案 env.yaml',
  none: '未配置'
}

export function getStatusLabel(status?: string | null, board?: BoardData | null): string {
  if (!status) {
    return '--'
  }
  const custom = board?.scenario?.packConfig?.statusLabels?.[status]
  if (custom) {
    return custom
  }
  return DEFAULT_STATUS_META[status]?.label ?? status
}

export function getStatusMeta(status?: string | null, board?: BoardData | null): StatusStyleMeta {
  const base = (status && DEFAULT_STATUS_META[status]) || {
    label: status || '--',
    color: '#94a3b8',
    dashed: false
  }
  return { ...base, label: getStatusLabel(status, board) }
}

export function buildKanbanColumns(proposals: BoardProposal[], board?: BoardData | null): KanbanColumn[] {
  const knownStatuses = new Set(KANBAN_COLUMNS.flatMap((c) => c.statuses))
  const extraStatuses = [...new Set(proposals.map((p) => p.status).filter((s) => s && !knownStatuses.has(s)))]
  if (extraStatuses.length === 0) {
    return [...KANBAN_COLUMNS]
  }
  return [
    ...KANBAN_COLUMNS,
    ...extraStatuses.map((s) => ({
      key: `custom-${s}`,
      title: getStatusLabel(s, board),
      statuses: [s]
    }))
  ]
}

export function getRootCauseLabel(rootCause?: string | null, board?: BoardData | null): string {
  if (!rootCause) {
    return '--'
  }
  const custom = board?.scenario?.packConfig?.rootCauseLabels?.[rootCause]
  if (custom) {
    return custom
  }
  return DEFAULT_ROOT_CAUSE_LABELS[rootCause] ?? rootCause
}

export function getLaneLabel(lane?: string | null): string {
  if (!lane) {
    return ''
  }
  return LANE_LABELS[lane] ?? lane
}

export function getReviewVerdictLabel(verdict?: string | null): string {
  if (!verdict) {
    return ''
  }
  return REVIEW_VERDICT_LABELS[verdict] ?? verdict
}

export function getExperimentKindLabel(kind?: string | null): string {
  if (!kind) {
    return '--'
  }
  return EXPERIMENT_KIND_LABELS[kind] ?? kind
}

export function getJobStateLabel(state?: string | null): string {
  if (!state) {
    return '空闲'
  }
  return JOB_STATE_LABELS[state.toLowerCase()] ?? state
}
