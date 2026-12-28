import { existsSync, watch } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { fetchNpuQueueSnapshot, resolveNpuServer, type ResolvedNpuServer } from './npu-queue'
import type {
  BoardData,
  BoardGroupRef,
  BoardHostCapabilities,
  BoardNpuQueueQuery,
  BoardNpuQueueSnapshot,
  BoardSnapshotMessage,
  GroupActionResult
} from './protocol'
import { formatStatusBar } from './worker-status'

export { formatMetricBrief } from './worker-status'

export const DEFAULT_BOARD_PATH = ''

const NPU_CACHE_TTL_MS = 15_000
const NPU_POLL_INTERVAL_MS = 30_000
const NPU_POLL_IDLE_WINDOW_MS = 10 * 60 * 1000

type WatcherHandle = {
  close(): void
  on(event: 'error', listener: (err: unknown) => void): void
}

type ExtendedHostApi = {
  has(method: string): boolean
  call(method: string, params?: Record<string, unknown>): Promise<unknown>
}

type ActiveNpuSubscription = {
  query: BoardNpuQueueQuery | null
  lastUserActivityAt: number
}

let activeWatcher: WatcherHandle | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let npuPollTimer: ReturnType<typeof setInterval> | null = null
let activePath = DEFAULT_BOARD_PATH
let watchHits = 0
let lastBoardData: BoardData | null = null
let primaryNpuCacheKey: string | null = null
const npuCaches = new Map<string, { fetchedAtMs: number; snapshot: BoardNpuQueueSnapshot }>()
const npuInFlightByKey = new Map<string, Promise<BoardNpuQueueSnapshot>>()
const activeNpuSubscriptions = new Map<string, ActiveNpuSubscription>()

function stopNpuPolling(): void {
  if (npuPollTimer) {
    clearInterval(npuPollTimer)
    npuPollTimer = null
  }
}

function closeWatcher(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (activeWatcher) {
    activeWatcher.close()
    activeWatcher = null
  }
  stopNpuPolling()
  npuCaches.clear()
  npuInFlightByKey.clear()
  activeNpuSubscriptions.clear()
  primaryNpuCacheKey = null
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

function getPrimaryNpuSnapshot(): BoardNpuQueueSnapshot | null {
  if (primaryNpuCacheKey) {
    return npuCaches.get(primaryNpuCacheKey)?.snapshot ?? null
  }
  return null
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
      npuQueue: getPrimaryNpuSnapshot()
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
      npuQueue: getPrimaryNpuSnapshot()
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
      npuQueue: getPrimaryNpuSnapshot()
    }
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
  options?: { force?: boolean; broadcast?: boolean; fromPoller?: boolean }
): Promise<BoardNpuQueueSnapshot> {
  const settingsTarget = await resolveConfiguredSshSetting(orca)
  const server: ResolvedNpuServer = await resolveNpuServer({
    board: lastBoardData,
    boardPath: activePath || null,
    query: query ?? null,
    settingsTarget
  })

  const cacheKey = `${server.sshTarget || ''}|${server.sshUser || ''}|${server.queueTool}`
  const now = Date.now()
  if (!options?.fromPoller && server.configured) {
    activeNpuSubscriptions.set(cacheKey, {
      query: query ?? null,
      lastUserActivityAt: now
    })
    if (!query?.sshTarget || !primaryNpuCacheKey) {
      primaryNpuCacheKey = cacheKey
    }
  }

  const cached = npuCaches.get(cacheKey)
  if (!options?.force && !query?.force && cached && now - cached.fetchedAtMs < NPU_CACHE_TTL_MS) {
    return cached.snapshot
  }

  const existingInFlight = npuInFlightByKey.get(cacheKey)
  if (existingInFlight) {
    return existingInFlight
  }

  const task = fetchNpuQueueSnapshot(server).then(async (snap) => {
    npuCaches.set(cacheKey, { fetchedAtMs: Date.now(), snapshot: snap })
    if (options?.broadcast) {
      orca.panels.post('npu.queue.updated', snap)
      if (lastBoardData && activePath && cacheKey === primaryNpuCacheKey) {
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

  npuInFlightByKey.set(cacheKey, task)
  try {
    return await task
  } finally {
    if (npuInFlightByKey.get(cacheKey) === task) {
      npuInFlightByKey.delete(cacheKey)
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
    const now = Date.now()
    for (const [key, sub] of activeNpuSubscriptions.entries()) {
      if (now - sub.lastUserActivityAt > NPU_POLL_IDLE_WINDOW_MS) {
        activeNpuSubscriptions.delete(key)
        continue
      }
      const cached = npuCaches.get(key)
      if (cached && !cached.snapshot.ok && now - cached.fetchedAtMs < 60_000) {
        continue
      }
      void queryNpuQueue(orca, sub.query, { force: true, broadcast: true, fromPoller: true })
    }
    if (activeNpuSubscriptions.size === 0) {
      stopNpuPolling()
    }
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
    npuCaches.clear()
    primaryNpuCacheKey = null
    return refreshAndBroadcast(orca, 'panel.setPath')
  })

  orca.panels.handle('npu.queue.get', async (input?: BoardNpuQueueQuery) => {
    const snap = await queryNpuQueue(orca, input ?? null, { force: Boolean(input?.force), broadcast: false })
    if (snap.configured) {
      ensureNpuPolling(orca)
    }
    return snap
  })

  orca.panels.handle('npu.queue.refresh', async (input?: BoardNpuQueueQuery) => {
    const snap = await queryNpuQueue(orca, input ?? null, { force: true, broadcast: true })
    if (snap.configured) {
      ensureNpuPolling(orca)
    }
    return snap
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
      npuCaches.clear()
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
