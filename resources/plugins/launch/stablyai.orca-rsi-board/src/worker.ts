import { existsSync, watch } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { getJobStateLabel } from './labels'
import { fetchNpuQueueSnapshot, resolveNpuServer, type ResolvedNpuServer } from './npu-queue'
import type {
  BoardData,
  BoardGroupRef,
  BoardHostCapabilities,
  BoardMetricSlot,
  BoardNpuQueueQuery,
  BoardNpuQueueSnapshot,
  BoardSnapshotMessage,
  GroupActionResult
} from './protocol'

export const DEFAULT_BOARD_PATH = ''

const NPU_CACHE_TTL_MS = 15_000
const NPU_POLL_INTERVAL_MS = 30_000
const NPU_POLL_IDLE_WINDOW_MS = 10 * 60 * 1000

type WatcherHandle = {
  close(): void
  on(event: 'error', listener: (err: unknown) => void): void
}

let activeWatcher: WatcherHandle | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let npuPollTimer: ReturnType<typeof setInterval> | null = null
let activePath = DEFAULT_BOARD_PATH
let watchHits = 0
let lastBoardData: BoardData | null = null
let lastNpuQuery: BoardNpuQueueQuery | null = null
let lastNpuRequestedAt = 0
let npuCache: { key: string; fetchedAtMs: number; snapshot: BoardNpuQueueSnapshot } | null = null
let npuInFlight: Promise<BoardNpuQueueSnapshot> | null = null

function closeWatcher(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (activeWatcher) {
    activeWatcher.close()
    activeWatcher = null
  }
  if (npuPollTimer) {
    clearInterval(npuPollTimer)
    npuPollTimer = null
  }
  npuCache = null
  npuInFlight = null
}

type ExtendedHostApi = {
  has(method: string): boolean
  call(method: string, params?: Record<string, unknown>): Promise<unknown>
}

function asExtendedHost(host: OrcaWorkerApi['host']): ExtendedHostApi {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Host API 1.11 adds botGroups.* methods probed via host.has before invoking.
  return host as unknown as ExtendedHostApi
}

function detectHostCapabilities(orca: OrcaWorkerApi): BoardHostCapabilities {
  const host = asExtendedHost(orca.host)
  return {
    canOpenGroupMessage: Boolean(host.has('botGroups.openMessage')),
    canReadGroupMessages: Boolean(host.has('botGroups.readMessages'))
  }
}

async function readSnapshot(
  path: string,
  capabilities?: BoardHostCapabilities
): Promise<BoardSnapshotMessage> {
  const loadedAt = new Date().toISOString()
  if (!path) {
    return {
      ok: false,
      path: '',
      loadedAt,
      watchHits,
      board: null,
      error: '尚未配置账本快照路径：点击右上角「切换」输入 *.serving-board.json 或 *.rsi-board.json 路径。',
      capabilities,
      npuQueue: npuCache?.snapshot ?? null
    }
  }
  try {
    const raw = await readFile(path, 'utf8')
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: board snapshot JSON is materialized by LedgerStore and rendered defensively.
    const board = JSON.parse(raw) as BoardData
    lastBoardData = board
    return {
      ok: true,
      path,
      loadedAt,
      watchHits,
      board,
      error: null,
      capabilities,
      npuQueue: npuCache?.snapshot ?? null
    }
  } catch (err) {
    return {
      ok: false,
      path,
      loadedAt,
      watchHits,
      board: null,
      error: err instanceof Error ? err.message : String(err),
      capabilities,
      npuQueue: npuCache?.snapshot ?? null
    }
  }
}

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

function formatStatusBar(snapshot: BoardSnapshotMessage): {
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
        statusSuffix = `NPU 活${q.activeCount}/排${q.queuedCount}`
        if (q.activeJobs.some((j) => j.isOwnUser)) {
          tone = 'accent'
        }
      }
      const freeCards = q.cards.filter((c) => c.state === 'available').length
      queueTip = `\nNPU 服务器(${q.sshTarget}): 空闲卡 ${freeCards}/${q.cards.length || '-'} · 运行 ${q.activeCount} · 排队 ${q.queuedCount}`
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

async function updateStatusBar(orca: OrcaWorkerApi, snapshot: BoardSnapshotMessage): Promise<void> {
  if (!orca.host.has('statusBar.update')) {
    return
  }
  const bar = formatStatusBar(snapshot)
  try {
    await orca.host.call('statusBar.update', {
      id: 'status',
      text: bar.text,
      tone: bar.tone,
      tooltip: bar.tooltip
    })
  } catch (err) {
    orca.log(`statusBar.update skipped: ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function resolveBoardPath(orca: OrcaWorkerApi): Promise<string> {
  try {
    const value = await orca.settings.get('boardPath')
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  } catch {
    // Fallback to empty default path if setting cannot be read.
  }
  return DEFAULT_BOARD_PATH
}

async function resolveConfiguredSshSetting(orca: OrcaWorkerApi): Promise<string | null> {
  try {
    const value = await orca.settings.get('npuSshTarget')
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed && !trimmed.includes('/') && !trimmed.endsWith('.json')) {
        return trimmed
      }
    }
  } catch {
    // Setting absent or unreadable
  }
  return null
}

async function queryNpuQueue(
  orca: OrcaWorkerApi,
  query?: BoardNpuQueueQuery | null,
  options?: { force?: boolean; broadcast?: boolean }
): Promise<BoardNpuQueueSnapshot> {
  const effectiveQuery = query ?? lastNpuQuery
  if (query) {
    lastNpuQuery = query
  }
  lastNpuRequestedAt = Date.now()

  const settingsTarget = await resolveConfiguredSshSetting(orca)
  const server: ResolvedNpuServer = await resolveNpuServer({
    board: lastBoardData,
    boardPath: activePath || null,
    query: effectiveQuery,
    settingsTarget
  })

  const cacheKey = `${server.sshTarget || ''}|${server.sshUser || ''}|${server.queueTool}`
  const now = Date.now()
  if (
    !options?.force &&
    !effectiveQuery?.force &&
    npuCache &&
    npuCache.key === cacheKey &&
    now - npuCache.fetchedAtMs < NPU_CACHE_TTL_MS
  ) {
    return npuCache.snapshot
  }

  if (npuInFlight) {
    return npuInFlight
  }

  const task = fetchNpuQueueSnapshot(server).then(async (snap) => {
    npuCache = { key: cacheKey, fetchedAtMs: Date.now(), snapshot: snap }
    if (options?.broadcast) {
      orca.panels.post('npu.queue.updated', snap)
      if (lastBoardData && activePath) {
        const boardSnap: BoardSnapshotMessage = {
          ok: true,
          path: activePath,
          loadedAt: new Date().toISOString(),
          watchHits,
          board: lastBoardData,
          error: null,
          capabilities: detectHostCapabilities(orca),
          npuQueue: snap
        }
        await updateStatusBar(orca, boardSnap)
      }
    }
    return snap
  })

  npuInFlight = task
  try {
    return await task
  } finally {
    if (npuInFlight === task) {
      npuInFlight = null
    }
  }
}

async function refreshAndBroadcast(orca: OrcaWorkerApi, reason: string): Promise<BoardSnapshotMessage> {
  const path = await resolveBoardPath(orca)
  if (path !== activePath) {
    activePath = path
    startWatching(orca, activePath)
  }
  const snapshot = await readSnapshot(activePath, detectHostCapabilities(orca))
  await updateStatusBar(orca, snapshot)
  orca.panels.post('board.updated', snapshot)
  orca.log(`board snapshot broadcast (${reason}): ok=${snapshot.ok} rev=${snapshot.board?.revision ?? '-'}`)
  return snapshot
}

function startWatching(orca: OrcaWorkerApi, filePath: string): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (activeWatcher) {
    activeWatcher.close()
    activeWatcher = null
  }
  if (!filePath) {
    return
  }
  const dir = dirname(filePath)
  if (!existsSync(dir)) {
    return
  }
  const target = basename(filePath)
  try {
    activeWatcher = watch(dir, (_eventType, filename) => {
      if (filename && filename !== target) {
        return
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer)
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        watchHits += 1
        void refreshAndBroadcast(orca, 'fs.watch')
      }, 80)
    })
    activeWatcher.on('error', (err) => {
      orca.log(`fs.watch error on ${dir}: ${String(err)}`)
    })
  } catch (err) {
    orca.log(`fs.watch unavailable on ${dir}: ${String(err)}`)
  }
}

function ensureNpuPolling(orca: OrcaWorkerApi): void {
  if (npuPollTimer) {
    return
  }
  npuPollTimer = setInterval(() => {
    if (Date.now() - lastNpuRequestedAt > NPU_POLL_IDLE_WINDOW_MS) {
      return
    }
    if (npuCache && !npuCache.snapshot.ok && Date.now() - npuCache.fetchedAtMs < 60_000) {
      return
    }
    void queryNpuQueue(orca, lastNpuQuery, { force: true, broadcast: true })
  }, NPU_POLL_INTERVAL_MS)
  if (typeof npuPollTimer.unref === 'function') {
    npuPollTimer.unref()
  }
}

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  watchHits = 0
  activePath = await resolveBoardPath(orca)
  startWatching(orca, activePath)

  const host = asExtendedHost(orca.host)

  orca.panels.handle('board.get', async () => {
    activePath = await resolveBoardPath(orca)
    return readSnapshot(activePath, detectHostCapabilities(orca))
  })

  orca.panels.handle('board.refresh', async () => refreshAndBroadcast(orca, 'panel.refresh'))

  orca.panels.handle('board.setPath', async (input?: { path?: string }) => {
    const nextPath = typeof input?.path === 'string' ? input.path.trim() : ''
    if (nextPath) {
      await orca.settings.set('boardPath', nextPath)
    }
    npuCache = null
    return refreshAndBroadcast(orca, 'panel.setPath')
  })

  orca.panels.handle('npu.queue.get', async (input?: BoardNpuQueueQuery) => {
    ensureNpuPolling(orca)
    return queryNpuQueue(orca, input ?? null, { force: Boolean(input?.force), broadcast: false })
  })

  orca.panels.handle('npu.queue.refresh', async (input?: BoardNpuQueueQuery) => {
    ensureNpuPolling(orca)
    return queryNpuQueue(orca, input ?? null, { force: true, broadcast: true })
  })

  orca.panels.handle('board.openGroupMessage', async (input?: BoardGroupRef): Promise<GroupActionResult> => {
    const caps = detectHostCapabilities(orca)
    if (!caps.canOpenGroupMessage) {
      return { ok: false, error: '当前 Orca 宿主未开放 botGroups.openMessage（需 Host API 1.11 及以上版本）' }
    }
    if (!input?.groupId) {
      return { ok: false, error: '缺少 groupId' }
    }
    try {
      const data = await host.call('botGroups.openMessage', {
        groupId: input.groupId,
        ...(input.threadId ? { threadId: input.threadId } : {}),
        ...(input.messageId ? { messageId: input.messageId } : {}),
        ...(typeof input.sequence === 'number' ? { sequence: input.sequence } : {})
      })
      return { ok: true, data }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  orca.panels.handle(
    'board.readGroupMessages',
    async (input?: { groupId?: string; threadId?: string; limit?: number }): Promise<GroupActionResult> => {
      const caps = detectHostCapabilities(orca)
      if (!caps.canReadGroupMessages) {
        return { ok: false, error: '当前 Orca 宿主未开放 botGroups.readMessages（需 Host API 1.11 及以上版本）' }
      }
      if (!input?.groupId) {
        return { ok: false, error: '缺少 groupId' }
      }
      try {
        const data = await host.call('botGroups.readMessages', {
          groupId: input.groupId,
          ...(input.threadId ? { threadId: input.threadId } : {}),
          ...(typeof input.limit === 'number' ? { limit: input.limit } : {})
        })
        return { ok: true, data }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
  )

  orca.commands.register('refresh', async () => {
    const snap = await refreshAndBroadcast(orca, 'command.refresh')
    return snap.ok
      ? `RSI board refreshed (rev ${snap.board?.revision ?? 0})`
      : `RSI board refresh error: ${snap.error}`
  })

  orca.settings.onDidChange(({ key }) => {
    if (key === 'boardPath' || key === 'npuSshTarget') {
      npuCache = null
      void refreshAndBroadcast(orca, 'settings.changed')
    }
  })

  const initial = await readSnapshot(activePath, detectHostCapabilities(orca))
  await updateStatusBar(orca, initial)
  orca.log(`rsi-board worker activated${activePath ? ` watching ${activePath}` : ''}`)
}

export function deactivate(): void {
  closeWatcher()
}
