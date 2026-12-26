import { getRootCauseLabel, getStatusLabel, STATUS_FILTER_KEYS } from '../labels'
import type {
  BoardData,
  BoardGroupRef,
  BoardNpuQueueSnapshot,
  BoardProposal
} from '../protocol'
import { buildEvolutionTreeSvg } from './charts'
import { renderDrawer } from './drawer'
import { buildBoardMarkdownReport, computeBoardAnalytics } from './metrics'
import { renderProposalKanban, renderProposalTable } from './proposals-view'
import { BOARD_EDITOR_CSS, el, fmtMetricHeader } from './styles'
import { startBoardEditorSession, type ParsedBoardDoc } from './sync'
import { renderTimelineTab } from './timeline-tab'
import {
  buildQueueQuery,
  downloadLocalFile,
  fmtShortClock,
  resolveBoardForTrack as filterBoardForTrack
} from './track-filter'

const style = document.createElement('style')
style.textContent = BOARD_EDITOR_CSS
document.head.append(style)

const root = document.createElement('div')
document.body.append(root)

type UiState = {
  tab: 'proposals' | 'timeline' | 'tree'
  layout: 'table' | 'kanban'
  trackFilter: string
  topicFilter: string
  statusFilter: string
  rootCauseFilter: string
  unlockOnly: boolean
  showUnrecorded: boolean
  selectedProposalId: string | null
  replaceCount: number
  npuQueue: BoardNpuQueueSnapshot | null
  npuQueueLoading: boolean
  npuQueueQueryKey: string | null
  expectedSshTarget: string | null
  jumpNotice: string | null
}

const ui: UiState = {
  tab: 'proposals',
  layout: 'table',
  trackFilter: 'main',
  topicFilter: 'all',
  statusFilter: 'all',
  rootCauseFilter: 'all',
  unlockOnly: false,
  showUnrecorded: false,
  selectedProposalId: null,
  replaceCount: 0,
  npuQueue: null,
  npuQueueLoading: false,
  npuQueueQueryKey: null,
  expectedSshTarget: null,
  jumpNotice: null
}

let currentParsed: ParsedBoardDoc | null = null

async function requestNpuQueue(board: BoardData, force = false): Promise<void> {
  if (typeof orca === 'undefined' || !orca.plugin?.request) {
    return
  }
  const query = buildQueueQuery(board)
  const key = JSON.stringify(query)
  if (!force && ui.npuQueueQueryKey === key && (ui.npuQueue !== null || ui.npuQueueLoading)) {
    return
  }
  ui.npuQueueQueryKey = key
  ui.npuQueueLoading = true
  if (currentParsed && ui.tab === 'timeline') {
    render(currentParsed)
  }
  try {
    const method = force ? 'npu.queue.refresh' : 'npu.queue.get'
    const snap = await orca.plugin.request(method, {
      ...query,
      force
    })
    // Discard stale responses if user switched to another board while in flight
    if (ui.npuQueueQueryKey === key) {
      ui.npuQueue = snap
      ui.expectedSshTarget = snap.sshTarget || query.sshTarget || null
    }
  } catch (err) {
    if (ui.npuQueueQueryKey === key) {
      ui.npuQueue = {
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
  } finally {
    ui.npuQueueLoading = false
    if (currentParsed && ui.tab === 'timeline') {
      render(currentParsed)
    }
  }
}

async function openGroupMessage(ref: BoardGroupRef): Promise<void> {
  if (typeof orca === 'undefined' || !orca.plugin?.request) {
    return
  }
  try {
    const res = await orca.plugin.request('board.openGroupMessage', ref)
    ui.jumpNotice = res.ok ? null : res.error || '当前 Orca 宿主未开放群消息跳转接口'
  } catch (err) {
    ui.jumpNotice = err instanceof Error ? err.message : String(err)
  }
  if (currentParsed) {
    render(currentParsed)
  }
}

function resolveBoardForTrack(board: BoardData): BoardData {
  const res = filterBoardForTrack(board, ui.trackFilter)
  ui.trackFilter = res.activeTrack
  return res.board
}

function makeFilterPill(label: string, active: boolean, onClick: () => void, extra = ''): HTMLButtonElement {
  const b = el('button', `pill-btn${active ? ' active' : ''}${extra ? ` ${extra}` : ''}`, label)
  b.type = 'button'
  b.addEventListener('click', () => {
    onClick()
    if (currentParsed) {
      render(currentParsed)
    }
  })
  return b
}

function filterProposals(board: BoardData): BoardProposal[] {
  let list = Array.isArray(board.proposals) ? board.proposals : []
  if (ui.topicFilter !== 'all') {
    list = list.filter((p) => p.topicId === ui.topicFilter)
  }
  if (ui.statusFilter !== 'all') {
    list = list.filter((p) => p.status === ui.statusFilter)
  }
  if (ui.rootCauseFilter !== 'all') {
    list = list.filter((p) => p.rootCause === ui.rootCauseFilter)
  }
  if (ui.unlockOnly) {
    list = list.filter((p) => p.status === 'dormant' && Boolean(p.unlockCandidate))
  }
  return list
}

function renderFilterBar(board: BoardData): HTMLElement {
  const bar = el('div', 'filterbar')
  bar.append(el('span', 'filter-label', '视图'))
  bar.append(
    makeFilterPill('提案表', ui.layout === 'table', () => {
      ui.layout = 'table'
    }),
    makeFilterPill('状态看板', ui.layout === 'kanban', () => {
      ui.layout = 'kanban'
    })
  )

  const topics = Array.isArray(board.topics) ? board.topics : []
  if (topics.length > 0) {
    bar.append(el('span', 'filter-label', '议题'))
    bar.append(
      makeFilterPill('全部', ui.topicFilter === 'all', () => {
        ui.topicFilter = 'all'
      })
    )
    for (const t of topics) {
      bar.append(
        makeFilterPill(t.id, ui.topicFilter === t.id, () => {
          ui.topicFilter = t.id
        })
      )
    }
  }

  bar.append(el('span', 'filter-label', '状态'))
  bar.append(
    makeFilterPill('全部', ui.statusFilter === 'all', () => {
      ui.statusFilter = 'all'
    })
  )
  const knownStatuses = new Set<string>(STATUS_FILTER_KEYS)
  const customStatuses = (board.proposals ?? [])
    .map((p) => p.status)
    .filter((s) => s && !knownStatuses.has(s))
  const statusKeys = [...STATUS_FILTER_KEYS, ...new Set(customStatuses)]
  for (const st of statusKeys) {
    bar.append(
      makeFilterPill(getStatusLabel(st, board), ui.statusFilter === st, () => {
        ui.statusFilter = st
      })
    )
  }

  const rootCauses = [
    ...new Set((board.proposals ?? []).map((p) => p.rootCause).filter((rc): rc is string => Boolean(rc)))
  ]
  if (rootCauses.length > 0) {
    bar.append(el('span', 'filter-label', '根因'))
    bar.append(
      makeFilterPill('全部', ui.rootCauseFilter === 'all', () => {
        ui.rootCauseFilter = 'all'
      })
    )
    for (const rc of rootCauses) {
      bar.append(
        makeFilterPill(getRootCauseLabel(rc, board), ui.rootCauseFilter === rc, () => {
          ui.rootCauseFilter = rc
        })
      )
    }
  }

  const unlockCount = (board.proposals ?? []).filter((p) => p.status === 'dormant' && p.unlockCandidate).length
  bar.append(
    makeFilterPill(
      unlockCount > 0 ? `★ 可重测 ${unlockCount}` : '只看可重测',
      ui.unlockOnly,
      () => {
        ui.unlockOnly = !ui.unlockOnly
      },
      unlockCount > 0 ? 'warn' : ''
    )
  )

  const unrecorded = (board.unrecordedNotes ?? []).filter((n) => !n.resolved)
  bar.append(
    makeFilterPill(
      `未入账结论 ${unrecorded.length}`,
      ui.showUnrecorded,
      () => {
        ui.showUnrecorded = !ui.showUnrecorded
      },
      unrecorded.length > 0 ? 'warn' : ''
    )
  )
  return bar
}

function renderProposalsTab(board: BoardData): HTMLElement {
  const wrap = el('div')
  wrap.append(renderFilterBar(board))

  const body = el('div', 'content')
  if (ui.jumpNotice) {
    const note = el('div', 'insight warn')
    note.style.marginBottom = '10px'
    note.textContent = ui.jumpNotice
    body.append(note)
  }

  const unrecorded = (board.unrecordedNotes ?? []).filter((n) => !n.resolved)
  if (ui.showUnrecorded) {
    const uCard = el('div', 'card')
    uCard.style.marginBottom = '12px'
    uCard.append(el('div', 'k', `群内提到但账本尚未记录的结论（${unrecorded.length}）`))
    if (unrecorded.length === 0) {
      uCard.append(el('div', 'muted', '当前无遗漏结论'))
    } else {
      for (const n of unrecorded) {
        uCard.append(el('div', 'sub', `[${n.id}] ${n.summary}（登记：${n.reportedBy || '-'} · ${n.at}）`))
      }
    }
    body.append(uCard)
  }

  const filtered = filterProposals(board)
  if (!ui.selectedProposalId || !filtered.some((p) => p.id === ui.selectedProposalId)) {
    ui.selectedProposalId = filtered[0]?.id ?? null
  }
  const selected = filtered.find((p) => p.id === ui.selectedProposalId) ?? null

  const split = el('div', 'split')
  const viewOpts = {
    selectedProposalId: ui.selectedProposalId,
    onSelectProposal: (pid: string) => {
      ui.selectedProposalId = pid
      if (currentParsed) {
        render(currentParsed)
      }
    }
  }
  split.append(
    ui.layout === 'table'
      ? renderProposalTable(board, filtered, viewOpts)
      : renderProposalKanban(board, filtered, viewOpts),
    renderDrawer(board, selected, { onOpenGroupMessage: (ref) => void openGroupMessage(ref) })
  )
  body.append(split)
  wrap.append(body)
  return wrap
}

function renderTreeTab(board: BoardData): HTMLElement {
  const body = el('div', 'content')
  const proposals = Array.isArray(board.proposals) ? board.proposals : []
  if (!ui.selectedProposalId || !proposals.some((p) => p.id === ui.selectedProposalId)) {
    ui.selectedProposalId = proposals[0]?.id ?? null
  }
  const selected = proposals.find((p) => p.id === ui.selectedProposalId) ?? null

  const split = el('div', 'split')
  const treeCard = el('div', 'card')
  treeCard.append(
    el('div', 'k', '主线配置演化树（V0 → V1 → …，点击任意提案查看完整详情）'),
    buildEvolutionTreeSvg(board, {
      width: 760,
      selectedProposalId: ui.selectedProposalId,
      onSelectProposal: (pid) => {
        ui.selectedProposalId = pid
        if (currentParsed) {
          render(currentParsed)
        }
      }
    })
  )
  split.append(
    treeCard,
    renderDrawer(board, selected, { onOpenGroupMessage: (ref) => void openGroupMessage(ref) })
  )
  body.append(split)
  return body
}

function renderTopbar(rawBoard: BoardData, board: BoardData, parsed: ParsedBoardDoc): HTMLElement {
  const topbar = el('div', 'topbar')
  const brand = el('div', 'brand')
  const cardId = board.scenario?.experimentCard?.id
  const analytics = computeBoardAnalytics(board)
  brand.append(
    el('h1', undefined, board.project || '调优实验看板'),
    ...(cardId ? [el('span', 'ref', cardId)] : []),
    el('span', 'sub', fmtMetricHeader(board.mainline?.version || 'V0', board.mainline?.primaryMetric))
  )

  const trackKeys = rawBoard.tracks ? Object.keys(rawBoard.tracks) : []
  if (trackKeys.length > 1) {
    const trackTabs = el('div', 'tabs')
    for (const tk of trackKeys) {
      const btn = el('button', `tab${ui.trackFilter === tk ? ' active' : ''}`, `轨道: ${tk}`)
      btn.type = 'button'
      btn.addEventListener('click', () => {
        ui.trackFilter = tk
        ui.topicFilter = 'all'
        ui.selectedProposalId = null
        render(parsed)
      })
      trackTabs.append(btn)
    }
    brand.append(trackTabs)
  }

  const tabs = el('div', 'tabs')
  for (const [key, label] of [
    ['proposals', '议题与提案'],
    ['timeline', '进度与时间线'],
    ['tree', '配置演化树']
  ] as const) {
    const btn = el('button', `tab${ui.tab === key ? ' active' : ''}`, label)
    btn.type = 'button'
    btn.addEventListener('click', () => {
      ui.tab = key
      render(parsed)
      if (key === 'timeline') {
        void requestNpuQueue(board, false)
      }
    })
    tabs.append(btn)
  }

  const rightBar = el('div', 'topbar-right')
  rightBar.append(el('span', 'sub', `更新于 ${fmtShortClock(analytics.lastBusinessAt || board.updatedAt)}`))

  const diag = document.createElement('details')
  diag.className = 'diag-details'
  const diagSum = document.createElement('summary')
  diagSum.textContent = '导出 / 诊断'
  const diagPop = el('div', 'diag-pop')
  const btnRow = el('div')
  btnRow.style.cssText = 'display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap'
  const exportMdBtn = el('button', 'pill-btn', '导出摘要 (.md)')
  exportMdBtn.type = 'button'
  exportMdBtn.addEventListener('click', () => {
    downloadLocalFile(`board-summary-${ui.trackFilter}-rev${board.revision ?? 0}.md`, buildBoardMarkdownReport(board), 'text/markdown;charset=utf-8')
  })
  const exportJsonBtn = el('button', 'pill-btn', '导出 JSON')
  exportJsonBtn.type = 'button'
  exportJsonBtn.addEventListener('click', () => {
    downloadLocalFile(`board-snapshot-rev${board.revision ?? 0}.json`, parsed.raw, 'application/json;charset=utf-8')
  })
  btnRow.append(exportMdBtn, exportJsonBtn)
  diagPop.append(
    btnRow,
    el('div', 'sub', `账本修订：rev=${board.revision ?? 0} · 外部刷新=${ui.replaceCount}`),
    el('div', 'sub', `当前轨道：${ui.trackFilter}`),
    ...(analytics.lastAuditAt ? [el('div', 'sub', `最近巡检：${fmtShortClock(analytics.lastAuditAt)}`)] : [])
  )
  diag.append(diagSum, diagPop)
  rightBar.append(diag)

  topbar.append(brand, tabs, rightBar)
  return topbar
}

function render(parsed: ParsedBoardDoc): void {
  const prevScrollX = typeof window !== 'undefined' ? window.scrollX : 0
  const prevScrollY = typeof window !== 'undefined' ? window.scrollY : 0
  currentParsed = parsed
  root.replaceChildren()
  if (parsed.parseError || !parsed.data) {
    root.append(el('div', 'err', `JSON 解析失败: ${parsed.parseError ?? '空文档'}`))
    return
  }

  const rawBoard = parsed.data
  const board = resolveBoardForTrack(rawBoard)
  root.append(renderTopbar(rawBoard, board, parsed))

  if (ui.tab === 'proposals') {
    root.append(renderProposalsTab(board))
  } else if (ui.tab === 'timeline') {
    root.append(
      renderTimelineTab(board, {
        replaceCount: ui.replaceCount,
        selectedProposalId: ui.selectedProposalId,
        npuQueue: ui.npuQueue,
        npuQueueLoading: ui.npuQueueLoading,
        onRefreshNpuQueue: () => void requestNpuQueue(board, true),
        onSelectProposal: (pid) => {
          ui.selectedProposalId = pid
          ui.tab = 'tree'
          render(parsed)
        }
      })
    )
  } else {
    root.append(renderTreeTab(board))
  }

  if (typeof window !== 'undefined') {
    window.scrollTo(prevScrollX, prevScrollY)
  }
}

async function boot(): Promise<void> {
  const session = await startBoardEditorSession()
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && ui.selectedProposalId) {
        const row = root.querySelector<HTMLElement>(`[data-proposal-id="${ui.selectedProposalId}"]`)
        row?.focus()
      }
    })
  }
  if (typeof orca !== 'undefined' && orca.plugin?.on) {
    orca.plugin.on('npu.queue.updated', (snap) => {
      // Ignore broadcasts from other boards' SSH servers
      if (ui.expectedSshTarget && snap.sshTarget && snap.sshTarget !== ui.expectedSshTarget) {
        return
      }
      ui.npuQueue = snap
      if (currentParsed && ui.tab === 'timeline') {
        render(currentParsed)
      }
    })
  }
  render(session.value)
  session.onReplace((nextValue) => {
    ui.replaceCount += 1
    render(nextValue)
    if (ui.tab === 'timeline' && nextValue.data) {
      void requestNpuQueue(resolveBoardForTrack(nextValue.data), false)
    }
  })
}

void boot()
