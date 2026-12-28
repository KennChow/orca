// SSH runner & target resolver for read-only qrun-next server queue polling.
// Strictly read-only: only executes `qrun-next devices` and `qrun-next list` via non-interactive
// `ssh -o BatchMode=yes`, never prompts for passwords and never submits/cancels/modifies jobs.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import {
  enrichCardsWithJobs,
  parseEnvYamlServerFields,
  parseQrunDevicesJson,
  parseQrunListOutput,
  type ResolvedNpuServer
} from './npu-queue'
import type {
  BoardData,
  BoardNpuQueueQuery,
  BoardNpuQueueSnapshot,
  BoardNpuTargetSource
} from './protocol'

const execFileAsync = promisify(execFile)
const QRUN_SPLIT_MARKER = '__QRUN_SPLIT__'

async function readEnvYamlFallback(
  envName: string | null | undefined,
  anchorPaths: (string | null | undefined)[]
): Promise<{ sshTarget: string | null; sshUser: string | null; queueTool: string | null } | null> {
  if (!envName || !envName.trim()) {
    return null
  }
  const safeEnv = envName.trim()
  if (safeEnv.includes('/') || safeEnv.includes('..')) {
    return null
  }
  for (const anchor of anchorPaths) {
    if (!anchor) {
      continue
    }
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
      if (parent === cur) {
        break
      }
      cur = parent
    }
  }
  return null
}

function trimStr(value: string | null | undefined): string {
  return (value || '').trim()
}

function pickPrimaryTarget(
  settingsOverride: string,
  queryTarget: string,
  boardTarget: string
): { sshTarget: string | null; targetSource: BoardNpuTargetSource } {
  if (settingsOverride) {
    return { sshTarget: settingsOverride, targetSource: 'settings' }
  }
  if (queryTarget) {
    return { sshTarget: queryTarget, targetSource: 'query' }
  }
  if (boardTarget) {
    return { sshTarget: boardTarget, targetSource: 'board' }
  }
  return { sshTarget: null, targetSource: 'none' }
}

export async function resolveNpuServer(options: {
  board?: BoardData | null
  boardPath?: string | null
  query?: BoardNpuQueueQuery | null
  settingsTarget?: string | null
}): Promise<ResolvedNpuServer> {
  const query = options.query ?? null
  const settingsOverride = trimStr(options.settingsTarget)
  const queryTarget = trimStr(query?.sshTarget)
  const hasDocumentContext = Boolean(query?.fromEditor || query?.envName || query?.cardPath || queryTarget)
  // Do NOT fall back to sidebar's lastBoardData when the request comes from a specific editor document!
  const fallbackBoard = hasDocumentContext ? null : options.board ?? null
  const boardServer = fallbackBoard?.scenario?.envServer ?? null

  let { sshTarget, targetSource } = pickPrimaryTarget(
    settingsOverride,
    queryTarget,
    trimStr(boardServer?.sshTarget)
  )
  let sshUser = trimStr(query?.sshUser) || trimStr(boardServer?.sshUser) || null
  let queueTool = trimStr(query?.queueTool) || trimStr(boardServer?.queueTool) || 'qrun-next'

  if (!sshTarget) {
    const envName = query?.envName || fallbackBoard?.scenario?.experimentCard?.env || null
    const anchors = hasDocumentContext
      ? [query?.cardPath]
      : [query?.cardPath, fallbackBoard?.scenario?.experimentCard?.path, options.boardPath]
    const fromEnv = await readEnvYamlFallback(envName, anchors)
    if (fromEnv?.sshTarget) {
      sshTarget = fromEnv.sshTarget
      targetSource = 'env_yaml'
      sshUser = sshUser || fromEnv.sshUser
      queueTool = fromEnv.queueTool || queueTool
    }
  }

  return {
    configured: Boolean(sshTarget),
    sshTarget,
    sshUser,
    queueTool,
    targetSource
  }
}

export type SshCommandRunner = (args: string[]) => Promise<{ stdout: string; stderr: string }>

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

function makeEmptySnapshot(
  server: ResolvedNpuServer,
  fetchedAt: string,
  overrides: Partial<BoardNpuQueueSnapshot>
): BoardNpuQueueSnapshot {
  return {
    ok: false,
    configured: server.configured,
    sshTarget: server.sshTarget,
    sshUser: server.sshUser,
    queueTool: server.queueTool,
    targetSource: server.targetSource,
    fetchedAt,
    activeCount: 0,
    queuedCount: 0,
    blockedCount: 0,
    totalCount: 0,
    cards: [],
    activeJobs: [],
    recentJobs: [],
    error: null,
    recoveryCommand: null,
    ...overrides
  }
}

export async function fetchNpuQueueSnapshot(
  server: ResolvedNpuServer,
  runner: SshCommandRunner = defaultSshRunner
): Promise<BoardNpuQueueSnapshot> {
  const fetchedAt = new Date().toISOString()
  if (!server.configured || !server.sshTarget) {
    return makeEmptySnapshot(server, fetchedAt, { configured: false, sshTarget: null })
  }

  const target = server.sshTarget.trim()
  const tool = isSafeCommandToken(server.queueTool) ? server.queueTool : 'qrun-next'
  if (!isSafeCommandToken(target)) {
    return makeEmptySnapshot(server, fetchedAt, {
      configured: true,
      sshTarget: target,
      queueTool: tool,
      error: `无效的 SSH 目标名称：${target}`
    })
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
    const busyOrBlockedCards = parsedCards.filter((c) => c.state === 'busy' || c.state === 'blocked').length
    if (!parsedList.recognized) {
      return makeEmptySnapshot(server, fetchedAt, {
        configured: true,
        sshTarget: target,
        queueTool: tool,
        cards: parsedCards,
        listRecognized: false,
        listIncomplete: true,
        error:
          parsedCards.length > 0
            ? `已读取 ${target} 卡槽状态（占用/阻塞 ${busyOrBlockedCards} 张），但无法识别 ${tool} 作业列表输出，队列状态未知，请刷新核查`
            : `无法识别 ${target} 返回的 ${tool} 队列格式，已暂停按空闲展示（输出片段：${listRaw.trim().slice(0, 80) || '空输出'}）`,
        recoveryCommand: `ssh ${target} "${tool} list"`
      })
    }
    const expectedActiveCount = parsedList.activeCount + parsedList.queuedCount + parsedList.blockedCount
    const headerOnlyWithoutSummary =
      !parsedList.hasSummary &&
      !parsedList.hasExplicitEmpty &&
      parsedList.activeJobs.length === 0 &&
      parsedList.recentJobs.length === 0
    const listIncomplete =
      headerOnlyWithoutSummary ||
      parsedList.hasUnknownStatus ||
      expectedActiveCount > parsedList.activeJobs.length ||
      (busyOrBlockedCards > 0 && parsedList.activeJobs.length === 0)
    return {
      ok: true,
      configured: true,
      sshTarget: target,
      sshUser: server.sshUser,
      queueTool: tool,
      targetSource: server.targetSource,
      fetchedAt,
      activeCount: parsedList.activeCount,
      queuedCount: parsedList.queuedCount,
      blockedCount: parsedList.blockedCount,
      totalCount: parsedList.totalCount,
      cards: parsedCards,
      activeJobs: parsedList.activeJobs,
      recentJobs: parsedList.recentJobs,
      listRecognized: true,
      listIncomplete,
      expectedActiveCount,
      hasUnknownStatus: parsedList.hasUnknownStatus,
      error: null,
      recoveryCommand: null
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err)
    const isConnIssue =
      /Permission denied|Operation timed out|Connection refused|Control socket|Connection closed|Could not resolve|Host key|No route/i.test(
        rawMsg
      )
    return makeEmptySnapshot(server, fetchedAt, {
      configured: true,
      sshTarget: target,
      queueTool: tool,
      error: isConnIssue
        ? `SSH 未连接（${target}），请先在终端恢复免密复连通道`
        : `查询 ${target} 队列失败：${rawMsg.slice(0, 140)}`,
      recoveryCommand: `ssh -MNf ${target}`
    })
  }
}
