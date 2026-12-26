import { getRootCauseLabel, getStatusLabel, STATUS_FILTER_KEYS } from '../labels'
import type {
  BoardData,
  BoardGroupRef,
  BoardNpuQueueQuery,
  BoardNpuQueueSnapshot,
  BoardProposal
} from '../protocol'
import { buildEvolutionTreeSvg } from './charts'
import { renderDrawer } from './drawer'
import { buildBoardMarkdownReport } from './metrics'
import { renderProposalKanban, renderProposalTable } from './proposals-view'
import { BOARD_EDITOR_CSS, el, fmtMetricHeader } from './styles'
import { startBoardEditorSession, type ParsedBoardDoc } from './sync'
import { renderTimelineTab } from './timeline-tab'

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
  jumpNotice: null
}

let currentParsed: ParsedBoardDoc | null = null

function buildQueueQuery(board: BoardData): BoardNpuQueueQuery {
  return {
    sshTarget: board.scenario?.envServer?.sshTarget ?? null,
    sshUser: board.scenario?.envServer?.sshUser ?? null,
    queueTool: board.scenario?.envServer?.queueTool ?? null,
    envName: board.scenario?.experimentCard?.env ?? null,
    cardPath: board.scenario?.experimentCard?.path ?? null
  }
}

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
    ui.npuQueue = snap
  } catch {
    // Worker unavailable (e.g. unit test / standalone preview)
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
    if (!res.ok) {
      ui.jumpNotice = res.error || '当前宿主不支持一键跳回群消息'
      if (currentParsed) {render(currentParsed)}
    }
  } catch (err) {
    ui.jumpNotice = err instanceof Error ? err.message : String(err)
    if (currentParsed) {render(currentParsed)}
  }
}

function resolveBoardForTrack(board: BoardData): BoardData {
  const trackKeys = board.tracks ? Object.keys(board.tracks) : []
  if (trackKeys.length <= 1) {
    return board
  }
  const activeTrack = trackKeys.includes(ui.trackFilter) ? ui.trackFilter : trackKeys[0]
  ui.trackFilter = activeTrack
  const trackState = board.tracks?.[activeTrack]
  if (!trackState) {
    return board
  }
  return {
    ...board,
    mainline: trackState,
    proposals: (board.proposals ?? []).filter((p) => (p.track || 'main') === activeTrack),
    experiments: (board.experiments ?? []).filter((e) => (e.track || 'main') === activeTrack),
    topics: (board.topics ?? []).filter((t) => (t.track || 'main') === activeTrack)
  }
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
    list = list.filter((p) => p.status === 'dormant' && p.unlockCandidate === true)
  }
  return list
}

function makeFilterPill(
  text: string,
  active: boolean,
  onClick: () => void,
  extraCls = ''
): HTMLButtonElement {
  const btn = el(
    'button',
    `pill-btn${active ? ' active' : ''}${extraCls ? ` ${extraCls}` : ''}`,
    text
  )
  btn.type = 'button'
  btn.addEventListener('click', () => {
    onClick()
    if (currentParsed) {render(currentParsed)}
  })
  return btn
}

function renderFilterBar(board: BoardData): HTMLElement {
  const bar = el('div', 'filterbar')
  bar.append(
    el('span', 'filter-label', '视图'),
    makeFilterPill('提案表', ui.layout === 'table', () => {
      ui.layout = 'table'
    }),
    makeFilterPill('状态看板', ui.layout === 'kanban', () => {
      ui.layout = 'kanban'
    })
  )

  const topics = Array.isArray(board.topics) ? board.topics : []
  if (topics.length > 0) {
    bar.append(
      el('span', 'filter-label', '议题'),
      makeFilterPill('全部', ui.topicFilter === 'all', () => {
        ui.topicFilter = 'all'
      })
    )
    for (const t of topics) {
      bar.append(
        makeFilterPill(`${t.id}`, ui.topicFilter === t.id, () => {
          ui.topicFilter = t.id
        })
      )
    }
  }

  bar.append(
    el('span', 'filter-label', '状态'),
    makeFilterPill('全部', ui.statusFilter === 'all', () => {
      ui.statusFilter = 'all'
    })
  )
  for (const key of STATUS_FILTER_KEYS) {
    if (key === 'rework' && !(board.proposals ?? []).some((p) => p.status === 'rework')) {
      continue
    }
    bar.append(
      makeFilterPill(getStatusLabel(key, board), ui.statusFilter === key, () => {
        ui.statusFilter = key
      })
    )
  }

  const rootCauses = [
    ...new Set(
      (board.proposals ?? []).map((p) => p.rootCause).filter((x): x is string => Boolean(x))
    )
  ]
  if (rootCauses.length > 0) {
    bar.append(
      el('span', 'filter-label', '根因'),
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

  bar.append(
    makeFilterPill('只看可重测', ui.unlockOnly, () => {
      ui.unlockOnly = !ui.unlockOnly
    })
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
        if (currentParsed) {render(currentParsed)}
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

function downloadLocalFile(filename: string, content: string, mime: string): void {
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

function renderTopbar(rawBoard: BoardData, board: BoardData, parsed: ParsedBoardDoc): HTMLElement {
  const topbar = el('div', 'topbar')
  const brand = el('div', 'brand')
  brand.append(
    el('h1', undefined, board.project || '调优实验看板'),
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
      if (key === 'timeline') {
        void requestNpuQueue(board, false)
      }
      render(parsed)
    })
    tabs.append(btn)
  }

  const rightBar = el('div', 'topbar-right')
  const exportMdBtn = el('button', 'pill-btn', '导出摘要')
  exportMdBtn.type = 'button'
  exportMdBtn.title = '导出中文 Markdown 实验摘要到本地文件'
  exportMdBtn.addEventListener('click', () => {
    downloadLocalFile(`board-summary-rev${board.revision ?? 0}.md`, buildBoardMarkdownReport(board), 'text/markdown;charset=utf-8')
  })
  const exportJsonBtn = el('button', 'pill-btn', '导出 JSON')
  exportJsonBtn.type = 'button'
  exportJsonBtn.title = '导出当前快照 JSON 文件'
  exportJsonBtn.addEventListener('click', () => {
    downloadLocalFile(`board-snapshot-rev${board.revision ?? 0}.json`, parsed.raw, 'application/json;charset=utf-8')
  })
  rightBar.append(
    exportMdBtn,
    exportJsonBtn,
    el('span', 'sub', `rev=${board.revision ?? 0} · 外部刷新=${ui.replaceCount}`)
  )
  topbar.append(brand, tabs, rightBar)
  return topbar
}

function render(parsed: ParsedBoardDoc): void {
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
    void requestNpuQueue(board, false)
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
}

async function boot(): Promise<void> {
  const session = await startBoardEditorSession()
  if (typeof orca !== 'undefined' && orca.plugin?.on) {
    orca.plugin.on('npu.queue.updated', (snap) => {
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
  })
}

void boot()
