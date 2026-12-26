// Read-only NPU queue status inspector for trusted-worker plugins.
// Runs only `qrun-next devices` and `qrun-next list` over SSH BatchMode=yes; never submits or modifies jobs.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type {
  BoardData,
  BoardNpuCardSlot,
  BoardNpuQueueJob,
  BoardNpuQueueQuery,
  BoardNpuQueueSnapshot
} from './protocol'

const execFileAsync = promisify(execFile)
const QRUN_SPLIT_MARKER = '__QRUN_SPLIT__'

export type ResolvedNpuServer = {
  configured: boolean
  sshTarget: string | null
  sshUser: string | null
  queueTool: string
}

function normalizeCardState(raw: string): BoardNpuCardSlot['state'] {
  const s = raw.trim().toLowerCase()
  if (s === 'available' || s === 'free' || s === 'idle') {return 'available'}
  if (s === 'blocked' || s === 'error' || s === 'offline' || s === 'fault') {return 'blocked'}
  if (s === 'busy' || s === 'allocated' || s === 'running' || s === 'occupied' || s === 'in_use') {
    return 'busy'
  }
  return 'unknown'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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

function classifyJobStatus(raw: string): BoardNpuQueueJob['status'] {
  const s = raw.trim().toLowerCase()
  if (s.includes('阻塞') || s.includes('blocked')) {return 'blocked'}
  if (s.includes('运行中') || s === 'running') {return 'running'}
  if (s.includes('排队') || s.includes('queued') || s.includes('pending')) {return 'queued'}
  if (s.includes('已完成') || s.includes('completed') || s.includes('finished')) {return 'finished'}
  if (s.includes('失败') || s.includes('failed')) {return 'failed'}
  if (s.includes('已取消') || s.includes('cancel')) {return 'cancelled'}
  return 'unknown'
}

function parseCardIds(cardsExpr: string): number[] {
  const cleaned = cardsExpr.replace(/^历史:/, '').trim()
  if (!cleaned || /^申请|^请求/.test(cleaned)) {return []}
  const ids = new Set<number>()
  for (const part of cleaned.split(',')) {
    const range = part.trim().match(/^(\d+)\s*-\s*(\d+)$/)
    if (range) {
      const lo = Number.parseInt(range[1], 10)
      const hi = Number.parseInt(range[2], 10)
      for (let i = lo; i <= hi && i - lo <= 16; i += 1) {ids.add(i)}
      continue
    }
    const single = part.trim().match(/^(\d+)$/)
    if (single) {ids.add(Number.parseInt(single[1], 10))}
  }
  return [...ids]
}

export function parseQrunListOutput(
  raw: string,
  ownUser?: string | null
): {
  totalCount: number
  activeCount: number
  queuedCount: number
  blockedCount: number
  activeJobs: BoardNpuQueueJob[]
  recentJobs: BoardNpuQueueJob[]
} {
  const lines = raw.split(/\r?\n/)
  let totalCount = 0
  let activeCount = 0
  let queuedCount = 0
  for (const line of lines) {
    const m = line.match(/共\s*(\d+)\s*项.*?活动\s*(\d+).*?排队\s*(\d+)/)
    if (m) {
      totalCount = Number.parseInt(m[1], 10)
      activeCount = Number.parseInt(m[2], 10)
      queuedCount = Number.parseInt(m[3], 10)
      break
    }
  }

  const activeJobs: BoardNpuQueueJob[] = []
  const recentJobs: BoardNpuQueueJob[] = []
  let blockedCount = 0

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('│') && !trimmed.startsWith('|')) {continue}
    const sep = trimmed.startsWith('│') ? '│' : '|'
    const cells = trimmed
      .split(sep)
      .slice(1, -1)
      .map((c) => c.trim())
    if (cells.length < 7) {continue}
    if (cells[0] === '任务 ID' || cells[0].toLowerCase() === 'job id' || /^[-─]+$/.test(cells[0])) {
      continue
    }
    const [jobId, user, rawStatus, cards, elapsed, submittedAt, name] = cells
    const status = classifyJobStatus(rawStatus)
    if (status === 'blocked') {blockedCount += 1}
    const job: BoardNpuQueueJob = {
      jobId,
      user,
      status,
      rawStatus,
      cards,
      elapsed,
      submittedAt,
      name,
      isOwnUser: Boolean(ownUser && user === ownUser)
    }
    if (status === 'running' || status === 'queued' || status === 'blocked') {
      if (activeJobs.length < 12) {activeJobs.push(job)}
    } else if (recentJobs.length < 5) {
      recentJobs.push(job)
    }
  }

  if (activeCount === 0 && activeJobs.some((j) => j.status === 'running' || j.status === 'blocked')) {
    activeCount = activeJobs.filter((j) => j.status === 'running' || j.status === 'blocked').length
  }
  if (queuedCount === 0 && activeJobs.some((j) => j.status === 'queued')) {
    queuedCount = activeJobs.filter((j) => j.status === 'queued').length
  }
  return { totalCount, activeCount, queuedCount, blockedCount, activeJobs, recentJobs }
}

function enrichCardsWithJobs(cards: BoardNpuCardSlot[], activeJobs: BoardNpuQueueJob[]): BoardNpuCardSlot[] {
  const copy = cards.map((c) => ({ ...c }))
  const byId = new Map<number, BoardNpuCardSlot>(copy.map((c) => [c.id, c]))
  for (const job of activeJobs) {
    if (job.status !== 'running' && job.status !== 'blocked') {continue}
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
      if (job.status === 'blocked') {slot.state = 'blocked'}
      else if (slot.state === 'available' || slot.state === 'unknown') {slot.state = 'busy'}
      if (!slot.jobId) {slot.jobId = job.jobId}
      if (!slot.user) {slot.user = job.user}
    }
  }
  return copy.sort((a, b) => a.id - b.id)
}

function parseEnvYamlServerFields(yamlText: string): {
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
    if (!line.trim()) {continue}
    const indent = line.length - line.trimStart().length
    const m = line.trim().match(/^([a-zA-Z0-9_-]+):\s*(.*)$/)
    if (!m) {continue}
    const key = m[1]
    const val = m[2].trim().replace(/^['"]|['"]$/g, '')
    if (indent === 0) {
      section = key
      continue
    }
    if (section === 'ssh' && key === 'target' && val) {sshTarget = val}
    if (section === 'ssh' && key === 'user' && val) {sshUser = val}
    if (section === 'queue' && key === 'tool' && val) {queueTool = val}
  }
  return { sshTarget, sshUser, queueTool }
}

async function readEnvYamlFallback(
  envName: string | null | undefined,
  anchorPaths: (string | null | undefined)[]
): Promise<{ sshTarget: string | null; sshUser: string | null; queueTool: string | null } | null> {
  if (!envName || !envName.trim()) {return null}
  const safeEnv = envName.trim()
  if (safeEnv.includes('/') || safeEnv.includes('..')) {return null}
  for (const anchor of anchorPaths) {
    if (!anchor) {continue}
    let cur = resolve(dirname(anchor))
    for (let depth = 0; depth < 7; depth += 1) {
      const candidate = join(cur, 'envs', safeEnv, 'env.yaml')
      if (existsSync(candidate)) {
        try {
          const text = await readFile(candidate, 'utf8')
          return parseEnvYamlServerFields(text)
        } catch {
          return null
        }
      }
      const parent = dirname(cur)
      if (parent === cur) {break}
      cur = parent
    }
  }
  return null
}

export async function resolveNpuServer(options: {
  board?: BoardData | null
  boardPath?: string | null
  query?: BoardNpuQueueQuery | null
  settingsTarget?: string | null
}): Promise<ResolvedNpuServer> {
  const explicitTarget =
    (options.query?.sshTarget || '').trim() || (options.settingsTarget || '').trim()
  const boardServer = options.board?.scenario?.envServer
  let sshTarget = explicitTarget || (boardServer?.sshTarget || '').trim() || null
  let sshUser = (options.query?.sshUser || '').trim() || (boardServer?.sshUser || '').trim() || null
  let queueTool =
    (options.query?.queueTool || '').trim() || (boardServer?.queueTool || '').trim() || 'qrun-next'

  if (!sshTarget) {
    const envName = options.query?.envName || options.board?.scenario?.experimentCard?.env || null
    const fromEnv = await readEnvYamlFallback(envName, [
      options.query?.cardPath,
      options.board?.scenario?.experimentCard?.path,
      options.boardPath
    ])
    if (fromEnv?.sshTarget) {
      sshTarget = fromEnv.sshTarget
      sshUser = sshUser || fromEnv.sshUser
      queueTool = fromEnv.queueTool || queueTool
    }
  }

  return {
    configured: Boolean(sshTarget),
    sshTarget,
    sshUser,
    queueTool
  }
}

export type SshCommandRunner = (
  args: string[]
) => Promise<{ stdout: string; stderr: string }>

async function defaultSshRunner(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await execFileAsync('ssh', args, {
    timeout: 10_000,
    maxBuffer: 2 * 1024 * 1024
  })
  return { stdout: String(stdout || ''), stderr: String(stderr || '') }
}

function isSafeCommandToken(value: string): boolean {
  return /^[a-zA-Z0-9._:@/-]+$/.test(value)
}

export async function fetchNpuQueueSnapshot(
  server: ResolvedNpuServer,
  runner: SshCommandRunner = defaultSshRunner
): Promise<BoardNpuQueueSnapshot> {
  const fetchedAt = new Date().toISOString()
  if (!server.configured || !server.sshTarget) {
    return {
      ok: false,
      configured: false,
      sshTarget: null,
      sshUser: server.sshUser,
      queueTool: server.queueTool,
      fetchedAt,
      activeCount: 0,
      queuedCount: 0,
      blockedCount: 0,
      totalCount: 0,
      cards: [],
      activeJobs: [],
      recentJobs: [],
      error: null,
      recoveryCommand: null
    }
  }

  const target = server.sshTarget.trim()
  const tool = isSafeCommandToken(server.queueTool) ? server.queueTool : 'qrun-next'
  if (!isSafeCommandToken(target)) {
    return {
      ok: false,
      configured: true,
      sshTarget: target,
      sshUser: server.sshUser,
      queueTool: tool,
      fetchedAt,
      activeCount: 0,
      queuedCount: 0,
      blockedCount: 0,
      totalCount: 0,
      cards: [],
      activeJobs: [],
      recentJobs: [],
      error: `无效的 SSH 目标名称：${target}`,
      recoveryCommand: null
    }
  }

  const remoteCmd = `${tool} devices 2>/dev/null || true; printf '\\n${QRUN_SPLIT_MARKER}\\n'; ${tool} list`
  const sshArgs = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', target, remoteCmd]

  try {
    const { stdout } = await runner(sshArgs)
    const splitIdx = stdout.indexOf(QRUN_SPLIT_MARKER)
    const devicesRaw = splitIdx !== -1 ? stdout.slice(0, splitIdx) : ''
    const listRaw = splitIdx !== -1 ? stdout.slice(splitIdx + QRUN_SPLIT_MARKER.length) : stdout

    const parsedList = parseQrunListOutput(listRaw, server.sshUser)
    const parsedCards = enrichCardsWithJobs(parseQrunDevicesJson(devicesRaw), parsedList.activeJobs)
    return {
      ok: true,
      configured: true,
      sshTarget: target,
      sshUser: server.sshUser,
      queueTool: tool,
      fetchedAt,
      activeCount: parsedList.activeCount,
      queuedCount: parsedList.queuedCount,
      blockedCount: parsedList.blockedCount,
      totalCount: parsedList.totalCount,
      cards: parsedCards,
      activeJobs: parsedList.activeJobs,
      recentJobs: parsedList.recentJobs,
      error: null,
      recoveryCommand: null
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err)
    const isConnIssue =
      /Control socket|Permission denied|Connection refused|Connection closed|timed out|Could not resolve|No such file/i.test(
        rawMsg
      )
    return {
      ok: false,
      configured: true,
      sshTarget: target,
      sshUser: server.sshUser,
      queueTool: tool,
      fetchedAt,
      activeCount: 0,
      queuedCount: 0,
      blockedCount: 0,
      totalCount: 0,
      cards: [],
      activeJobs: [],
      recentJobs: [],
      error: isConnIssue ? `SSH 未连接或超时（${target}）` : rawMsg.split('\n')[0].slice(0, 140),
      recoveryCommand: `ssh -MNf ${target}`
    }
  }
}
