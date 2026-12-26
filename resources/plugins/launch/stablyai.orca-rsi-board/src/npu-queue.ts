// Read-only server NPU queue parser for `qrun-next` outputs.
import type { BoardNpuCardSlot, BoardNpuQueueJob, BoardNpuTargetSource } from './protocol'

export { fetchNpuQueueSnapshot, resolveNpuServer, type SshCommandRunner } from './npu-queue-runner'

export type ResolvedNpuServer = {
  configured: boolean
  sshTarget: string | null
  sshUser: string | null
  queueTool: string
  targetSource: BoardNpuTargetSource
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeCardState(raw: string): BoardNpuCardSlot['state'] {
  const s = raw.trim().toLowerCase()
  if (s === 'available' || s === 'free' || s === 'idle') {
    return 'available'
  }
  if (s === 'blocked' || s === 'error' || s === 'offline' || s === 'fault') {
    return 'blocked'
  }
  if (s === 'busy' || s === 'allocated' || s === 'running' || s === 'occupied' || s === 'in_use') {
    return 'busy'
  }
  return 'unknown'
}

export function parseQrunDevicesJson(raw: string): BoardNpuCardSlot[] {
  const text = raw.trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) {
    return []
  }
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1))
    if (!isRecord(parsed) || !Array.isArray(parsed.cards)) {
      return []
    }
    const slots: BoardNpuCardSlot[] = []
    for (const item of parsed.cards) {
      if (!isRecord(item)) {
        continue
      }
      const id = typeof item.id === 'number' ? item.id : Number(item.runtime_id ?? item.id)
      if (!Number.isFinite(id)) {
        continue
      }
      const rawState = String(item.state ?? item.status ?? 'unknown')
      slots.push({
        id,
        state: normalizeCardState(rawState),
        rawState,
        jobId:
          typeof item.job_id === 'string'
            ? item.job_id
            : typeof item.jobId === 'string'
              ? item.jobId
              : null,
        user: typeof item.user === 'string' ? item.user : null
      })
    }
    return slots.sort((a, b) => a.id - b.id)
  } catch {
    return []
  }
}

function normalizeJobStatus(raw: string): BoardNpuQueueJob['status'] {
  const s = raw.replace(/\([^)]*\)/g, '').trim().toLowerCase()
  if (s === 'running' || s === 'active' || s === '运行中') {
    return 'running'
  }
  if (s === 'queued' || s === 'waiting' || s === 'pending' || s === '排队中') {
    return 'queued'
  }
  if (s === 'stopping' || s === '停止中' || s === '正在停止') {
    return 'stopping'
  }
  if (s === 'blocked' || s === '阻塞') {
    return 'blocked'
  }
  if (s === 'finished' || s === 'completed' || s === 'done' || s === '已完成' || s === '成功') {
    return 'finished'
  }
  if (s === 'failed' || s === 'error' || s === 'timeout' || s === '失败' || s === '超时') {
    return 'failed'
  }
  if (s === 'cancelled' || s === 'canceled' || s === '已取消' || s === '取消') {
    return 'cancelled'
  }
  return 'unknown'
}

function parseCardIds(cardsText: string): number[] {
  const cleaned = cardsText.replace(/^(?:历史|hist|cards?)\s*[:：]\s*/i, '').trim()
  if (!cleaned || cleaned === '-' || cleaned === '--') {
    return []
  }
  const out = new Set<number>()
  for (const part of cleaned.split(/[,，\s]+/)) {
    const range = part.match(/^(\d+)\s*-\s*(\d+)$/)
    if (range) {
      const lo = Number(range[1])
      const hi = Number(range[2])
      if (Number.isInteger(lo) && Number.isInteger(hi) && hi >= lo && hi - lo <= 64) {
        for (let i = lo; i <= hi; i += 1) {
          out.add(i)
        }
      }
    } else if (/^\d+$/.test(part)) {
      out.add(Number(part))
    }
  }
  return [...out].sort((a, b) => a - b)
}

function parseQrunSummaryLine(line: string): { total: number; active: number; queued: number } | null {
  const m =
    line.match(/共\s*(\d+)\s*项\s+活动\s*(\d+)\s+排队\s*(\d+)/) ??
    line.match(/总计[:：]\s*(\d+)\s*\|\s*活跃[:：]\s*(\d+)\s*\|\s*排队[:：]\s*(\d+)/) ??
    line.match(/Total[:：]\s*(\d+)\s*\|\s*Active[:：]\s*(\d+)\s*\|\s*Queued[:：]\s*(\d+)/i)
  if (!m) {
    return null
  }
  return { total: Number(m[1]) || 0, active: Number(m[2]) || 0, queued: Number(m[3]) || 0 }
}

function parseQrunTableRow(
  line: string,
  ownUser?: string | null
): { kind: 'header' | 'skip' | 'job'; job?: BoardNpuQueueJob } {
  if (!line.includes('│') && !line.includes('|')) {
    return { kind: 'skip' }
  }
  const cells = line
    .split(/[│|]/)
    .map((c) => c.trim())
    .filter((c, idx, arr) => !(idx === 0 && c === '') && !(idx === arr.length - 1 && c === ''))
  if (cells.length < 7) {
    return { kind: 'skip' }
  }
  const [jobId, user, rawStatus, cards, elapsed, submittedAt, ...rest] = cells
  const lowId = jobId.toLowerCase()
  if (jobId === '任务ID' || jobId === '任务 ID' || lowId === 'job_id' || lowId === 'id') {
    return { kind: 'header' }
  }
  if (!jobId || /^[─━═-]+$/.test(jobId)) {
    return { kind: 'skip' }
  }
  return {
    kind: 'job',
    job: {
      jobId,
      user,
      status: normalizeJobStatus(rawStatus),
      rawStatus,
      cards,
      elapsed,
      submittedAt,
      name: rest.join(' | ').trim(),
      isOwnUser: Boolean(ownUser && user === ownUser)
    }
  }
}

export function parseQrunListOutput(
  raw: string,
  ownUser?: string | null
): {
  recognized: boolean
  hasSummary: boolean
  hasExplicitEmpty: boolean
  hasUnknownStatus: boolean
  totalCount: number
  activeCount: number
  queuedCount: number
  blockedCount: number
  activeJobs: BoardNpuQueueJob[]
  recentJobs: BoardNpuQueueJob[]
} {
  let recognized = false
  let hasSummary = false
  let hasExplicitEmpty = false
  let hasUnknownStatus = false
  let totalCount = 0
  let activeCount = 0
  let queuedCount = 0
  let blockedCount = 0
  const activeJobs: BoardNpuQueueJob[] = []
  const recentJobs: BoardNpuQueueJob[] = []

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) {
      continue
    }
    if (/^(?:no jobs|empty queue|暂无作业|当前无作业)/i.test(line)) {
      recognized = true
      hasExplicitEmpty = true
      continue
    }
    const summary = parseQrunSummaryLine(line)
    if (summary) {
      recognized = true
      hasSummary = true
      totalCount = summary.total
      activeCount = summary.active
      queuedCount = summary.queued
      continue
    }
    const row = parseQrunTableRow(line, ownUser)
    if (row.kind === 'header') {
      recognized = true
      continue
    }
    if (row.kind !== 'job' || !row.job) {
      continue
    }
    recognized = true
    const job = row.job
    if (job.status === 'blocked') {
      blockedCount += 1
    }
    if (job.status === 'unknown') {
      hasUnknownStatus = true
    }
    if (
      job.status === 'running' ||
      job.status === 'queued' ||
      job.status === 'stopping' ||
      job.status === 'blocked' ||
      job.status === 'unknown'
    ) {
      if (activeJobs.length < 12) {
        activeJobs.push(job)
      }
    } else if (recentJobs.length < 5) {
      recentJobs.push(job)
    }
  }

  // Keep running/stopping, queued, and blocked counts strictly mutually exclusive
  const runningInList = activeJobs.filter((j) => j.status === 'running' || j.status === 'stopping').length
  const queuedInList = activeJobs.filter((j) => j.status === 'queued').length
  if (activeCount === 0 && runningInList > 0) {
    activeCount = runningInList
  } else if (blockedCount > 0 && runningInList === 0 && activeCount === blockedCount) {
    activeCount = 0
  }
  if (queuedCount === 0 && queuedInList > 0) {
    queuedCount = queuedInList
  }
  return {
    recognized,
    hasSummary,
    hasExplicitEmpty,
    hasUnknownStatus,
    totalCount,
    activeCount,
    queuedCount,
    blockedCount,
    activeJobs,
    recentJobs
  }
}

export function enrichCardsWithJobs(cards: BoardNpuCardSlot[], activeJobs: BoardNpuQueueJob[]): BoardNpuCardSlot[] {
  const copy = cards.map((c) => ({ ...c }))
  const byId = new Map<number, BoardNpuCardSlot>(copy.map((c) => [c.id, c]))
  for (const job of activeJobs) {
    if (job.status !== 'running' && job.status !== 'stopping' && job.status !== 'blocked') {
      continue
    }
    for (const cardId of parseCardIds(job.cards)) {
      let slot = byId.get(cardId)
      if (!slot) {
        slot = {
          id: cardId,
          state: job.status === 'blocked' ? 'blocked' : 'busy',
          rawState: job.rawStatus
        }
        byId.set(cardId, slot)
        copy.push(slot)
      }
      if (job.status === 'blocked') {
        slot.state = 'blocked'
      } else if (slot.state === 'available' || slot.state === 'unknown') {
        slot.state = 'busy'
      }
      if (!slot.jobId) {
        slot.jobId = job.jobId
      }
      if (!slot.user) {
        slot.user = job.user
      }
    }
  }
  return copy.sort((a, b) => a.id - b.id)
}

export function parseEnvYamlServerFields(yamlText: string): {
  sshTarget: string | null
  sshUser: string | null
  queueTool: string | null
} {
  let section = ''
  let sshTarget: string | null = null
  let sshUser: string | null = null
  let queueTool: string | null = null
  for (const rawLine of yamlText.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '')
    if (!line.trim()) {
      continue
    }
    const indent = line.length - line.trimStart().length
    const m = line.trim().match(/^([a-zA-Z0-9_-]+):\s*(.*)$/)
    if (!m) {
      continue
    }
    const key = m[1]
    const val = m[2].trim().replace(/^['"]|['"]$/g, '')
    if (indent === 0) {
      section = key
      continue
    }
    if (section === 'ssh' && key === 'target' && val) {
      sshTarget = val
    }
    if (section === 'ssh' && key === 'user' && val) {
      sshUser = val
    }
    if (section === 'queue' && key === 'tool' && val) {
      queueTool = val
    }
  }
  return { sshTarget, sshUser, queueTool }
}
