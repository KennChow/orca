import { watch } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type {
  BoardData,
  BoardGroupRef,
  BoardHostCapabilities,
  BoardMetricSlot,
  BoardSnapshotMessage,
  GroupActionResult
} from './protocol'

type WatcherHandle = {
  close(): void
  on(event: string, listener: (err: unknown) => void): unknown
}

let activeWatcher: WatcherHandle | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let activePath = ''
let watchHits = 0

function closeWatcher(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (activeWatcher) {
    activeWatcher.close()
    activeWatcher = null
  }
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

async function readSnapshot(path: string, capabilities?: BoardHostCapabilities): Promise<BoardSnapshotMessage> {
  const loadedAt = new Date().toISOString()
  if (!path) {
    return {
      ok: false,
      path: '',
      loadedAt,
      watchHits,
      board: null,
      error: '尚未配置账本快照路径：点击右上角「切换」输入 *.serving-board.json 或 *.rsi-board.json 路径。',
      capabilities
    }
  }
  try {
    const raw = await readFile(path, 'utf8')
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: board snapshot JSON is materialized by LedgerStore and rendered defensively.
    const board = JSON.parse(raw) as BoardData
    return { ok: true, path, loadedAt, watchHits, board, error: null, capabilities }
  } catch (err) {
    return {
      ok: false,
      path,
      loadedAt,
      watchHits,
      board: null,
      error: err instanceof Error ? err.message : String(err),
      capabilities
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
  if (!snapshot.ok || !snapshot.board) {
    return {
      text: 'RSI 看板 · 待配置',
      tone: 'neutral',
      tooltip: snapshot.path
        ? `无法读取 ${snapshot.path}: ${snapshot.error ?? 'unknown error'}`
        : '点击打开侧栏并配置账本快照路径'
    }
  }
  const ml = snapshot.board.mainline
  const version = ml?.version?.trim() || '--'
  const metric = formatMetricBrief(ml?.primaryMetric)
  const rev = snapshot.board.revision ?? 0
  const job = snapshot.board.activeJob?.state?.trim() || 'idle'
  return {
    text: `${version} · ${metric} · r${rev} (${job})`.slice(0, 64),
    tone: job === 'running' ? 'accent' : 'neutral',
    tooltip: `路径: ${snapshot.path}\n更新时间: ${snapshot.loadedAt}\n监听触发次数: ${snapshot.watchHits}`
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
    // Fallback to empty string when setting is not configured yet.
  }
  return ''
}

function startWatching(orca: OrcaWorkerApi, filePath: string): void {
  closeWatcher()
  if (!filePath) {
    return
  }
  const dir = dirname(filePath)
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

async function refreshAndBroadcast(orca: OrcaWorkerApi, reason: string): Promise<BoardSnapshotMessage> {
  const path = await resolveBoardPath(orca)
  if (path !== activePath) {
    activePath = path
    startWatching(orca, activePath)
  }
  const snapshot = await readSnapshot(activePath, detectHostCapabilities(orca))
  await updateStatusBar(orca, snapshot)
  orca.panels.post('board.updated', snapshot)
  orca.log(`rsi-board snapshot broadcast (${reason}): ok=${snapshot.ok} rev=${snapshot.board?.revision ?? '-'}`)
  return snapshot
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
    return refreshAndBroadcast(orca, 'panel.setPath')
  })

  orca.panels.handle('board.openGroupMessage', async (input?: BoardGroupRef): Promise<GroupActionResult> => {
    const caps = detectHostCapabilities(orca)
    if (!caps.canOpenGroupMessage) {
      return { ok: false, error: '当前 Orca 宿主未开放 botGroups.openMessage' }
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
        return { ok: false, error: '当前 Orca 宿主未开放 botGroups.readMessages' }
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
      ? `RSI Board refreshed (rev ${snap.board?.revision ?? 0})`
      : `RSI Board refresh error: ${snap.error}`
  })

  orca.settings.onDidChange(({ key }) => {
    if (key === 'boardPath') {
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
