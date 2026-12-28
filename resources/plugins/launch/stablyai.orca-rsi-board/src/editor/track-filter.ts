// Multi-track board isolation and NPU queue query builder for the board editor.
import type {
  BoardData,
  BoardKnowledgeStat,
  BoardNpuQueueQuery,
  BoardNpuQueueSnapshot,
  BoardProposal
} from '../protocol'

export function buildQueueQuery(board: BoardData): BoardNpuQueueQuery {
  return {
    sshTarget: board.scenario?.envServer?.sshTarget ?? null,
    sshUser: board.scenario?.envServer?.sshUser ?? null,
    queueTool: board.scenario?.envServer?.queueTool ?? null,
    envName: board.scenario?.experimentCard?.env ?? null,
    cardPath: board.scenario?.experimentCard?.path ?? null,
    fromEditor: true
  }
}

export function makeQueueErrorSnapshot(query: BoardNpuQueueQuery, err: unknown): BoardNpuQueueSnapshot {
  return {
    ok: false,
    configured: true,
    sshTarget: query.sshTarget ?? null,
    sshUser: query.sshUser ?? null,
    queueTool: query.queueTool ?? 'qrun-next',
    fetchedAt: new Date().toISOString(),
    activeCount: 0,
    queuedCount: 0,
    blockedCount: 0,
    totalCount: 0,
    cards: [],
    activeJobs: [],
    recentJobs: [],
    error: err instanceof Error ? err.message : '无法调用插件 Worker 获取服务器队列',
    recoveryCommand: query.sshTarget ? `ssh -MNf ${query.sshTarget}` : null
  }
}

export function recomputeTrackKnowledgeStats(proposals: BoardProposal[]): BoardKnowledgeStat[] {
  const bySource = new Map<string, { citations: number; adoptedCitations: number; proposalIds: Set<string> }>()
  for (const p of proposals) {
    for (const c of p.citedKnowledge ?? []) {
      if (!c?.sourceId) {
        continue
      }
      const rec = bySource.get(c.sourceId) ?? {
        citations: 0,
        adoptedCitations: 0,
        proposalIds: new Set<string>()
      }
      rec.citations += 1
      if (p.status === 'adopted') {
        rec.adoptedCitations += 1
      }
      rec.proposalIds.add(p.id)
      bySource.set(c.sourceId, rec)
    }
  }
  return [...bySource.entries()].map(([sourceId, rec]) => ({
    sourceId,
    citations: rec.citations,
    adoptedCitations: rec.adoptedCitations,
    adoptionRate: rec.citations > 0 ? Math.round((rec.adoptedCitations / rec.citations) * 100) : 0,
    proposalIds: [...rec.proposalIds]
  }))
}

export function resolveBoardForTrack(
  board: BoardData,
  requestedTrack: string
): { board: BoardData; activeTrack: string } {
  const tracks = board.tracks && Object.keys(board.tracks).length > 0 ? board.tracks : null
  if (!tracks) {
    return { board, activeTrack: requestedTrack }
  }
  const activeTrack = tracks[requestedTrack]
    ? requestedTrack
    : tracks.main
      ? 'main'
      : Object.keys(tracks)[0]
  if (Object.keys(tracks).length <= 1) {
    return { board, activeTrack }
  }
  const trackMainline = tracks[activeTrack]
  const topics = (board.topics ?? []).filter((t) => (t.track || 'main') === activeTrack)
  const proposals = (board.proposals ?? []).filter((p) => (p.track || 'main') === activeTrack)
  const experiments = (board.experiments ?? []).filter((e) => (e.track || 'main') === activeTrack)
  const trackRefs = new Set<string>([
    ...topics.map((t) => t.id),
    ...proposals.map((p) => p.id),
    ...experiments.map((e) => e.id)
  ])
  const timeline = (board.timeline ?? []).filter((ev) => {
    if (ev.track) {
      return ev.track === activeTrack
    }
    if (ev.category === 'milestone' && ev.refId === 'V0') {
      return true
    }
    return ev.refId ? trackRefs.has(ev.refId) : false
  })
  const activeJobBelongs =
    !board.activeJob?.experimentId || experiments.some((e) => e.id === board.activeJob?.experimentId)
  const trackCurrentTopic =
    (board.currentTopic && topics.find((t) => t.id === board.currentTopic?.id)) ||
    topics.toReversed().find((t) => t.status === 'active') ||
    topics.at(-1) ||
    null
  return {
    activeTrack,
    board: {
      ...board,
      mainline: trackMainline ?? board.mainline,
      currentTopic: trackCurrentTopic,
      topics,
      proposals,
      experiments,
      timeline,
      activeJob: activeJobBelongs ? board.activeJob : { state: 'idle' },
      knowledgeStats: recomputeTrackKnowledgeStats(proposals)
    }
  }
}

export function downloadLocalFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function fmtShortClock(iso?: string | null): string {
  if (!iso) {
    return '--'
  }
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) {
    return iso
  }
  const d = new Date(ms)
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
