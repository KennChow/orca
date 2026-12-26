import type { BoardData, BoardProposal } from '../protocol'
import { buildEvolutionTreeSvg } from './charts'
import { renderDrawer } from './drawer'
import { buildBoardMarkdownReport } from './metrics'
import { BOARD_EDITOR_CSS, el, fmtMetricHeader, KANBAN_COLUMNS, makeStatusBadge } from './styles'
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
  replaceCount: 0
}

let currentParsed: ParsedBoardDoc | null = null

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

function makePill(text: string, active: boolean, onClick: () => void, extraCls = ''): HTMLButtonElement {
  const btn = el('button', `pill-btn${active ? ' active' : ''}${extraCls ? ` ${extraCls}` : ''}`, text)
  btn.type = 'button'
  btn.addEventListener('click', () => {
    onClick()
    if (currentParsed) {
      render(currentParsed)
    }
  })
  return btn
}

function renderFilterBar(board: BoardData): HTMLElement {
  const bar = el('div', 'filterbar')
  bar.append(
    el('span', 'filter-label', '视图'),
    makePill('提案表', ui.layout === 'table', () => {
      ui.layout = 'table'
    }),
    makePill('状态看板', ui.layout === 'kanban', () => {
      ui.layout = 'kanban'
    })
  )

  const topics = Array.isArray(board.topics) ? board.topics : []
  if (topics.length > 0) {
    bar.append(
      el('span', 'filter-label', '议题'),
      makePill('全部', ui.topicFilter === 'all', () => {
        ui.topicFilter = 'all'
      })
    )
    for (const t of topics) {
      bar.append(
        makePill(t.id, ui.topicFilter === t.id, () => {
          ui.topicFilter = t.id
        })
      )
    }
  }

  bar.append(el('span', 'filter-label', '状态'))
  for (const [key, label] of [
    ['all', '全部'],
    ['discussing', '讨论中'],
    ['queued', '已入队'],
    ['implementing', '实施中'],
    ['testing', '上板中'],
    ['reviewing', '复核中'],
    ['adopted', '已采纳'],
    ['dormant', '挂起'],
    ['closed_rejected', '已拒绝']
  ]) {
    bar.append(
      makePill(label, ui.statusFilter === key, () => {
        ui.statusFilter = key
      })
    )
  }

  const rootCauses = [
    ...new Set((board.proposals ?? []).map((p) => p.rootCause).filter((x): x is string => Boolean(x)))
  ]
  if (rootCauses.length > 0) {
    bar.append(
      el('span', 'filter-label', '根因'),
      makePill('全部', ui.rootCauseFilter === 'all', () => {
        ui.rootCauseFilter = 'all'
      })
    )
    for (const rc of rootCauses) {
      bar.append(
        makePill(rc, ui.rootCauseFilter === rc, () => {
          ui.rootCauseFilter = rc
        })
      )
    }
  }

  const unrecorded = (board.unrecordedNotes ?? []).filter((n) => !n.resolved)
  bar.append(
    makePill('只看解锁候选', ui.unlockOnly, () => {
      ui.unlockOnly = !ui.unlockOnly
    }),
    makePill(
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

function renderProposalsTable(filtered: BoardProposal[]): HTMLElement {
  const tableCard = el('div', 'card')
  tableCard.style.padding = '8px 0'
  tableCard.style.overflowX = 'auto'
  const table = el('table')
  const thead = el('thead')
  const hrow = el('tr')
  for (const h of ['提案', '议题', '作者 / 模型', '状态', '根因', '决策依据']) {
    hrow.append(el('th', undefined, h))
  }
  thead.append(hrow)
  const tbody = el('tbody')
  if (filtered.length === 0) {
    const tr = el('tr')
    const td = el('td', 'muted', '当前筛选条件下暂无提案')
    td.colSpan = 6
    tr.append(td)
    tbody.append(tr)
  } else {
    for (const p of filtered) {
      const tr = el('tr', p.id === ui.selectedProposalId ? 'sel' : '')
      const td1 = el('td')
      td1.style.minWidth = '210px'
      td1.append(el('span', 'ref', p.id), document.createTextNode(` ${p.title}`))
      const td4 = el('td', 'nowrap')
      td4.append(makeStatusBadge(p.status))
      if (p.status === 'dormant' && p.unlockCandidate) {
        const star = el('span', 'badge', '★ 可解锁')
        star.style.cssText = 'margin-left:5px;background:rgba(251,191,36,0.2);color:#fbbf24'
        td4.append(star)
      }
      const td6 = el('td')
      td6.append(el('div', 'clamp4', p.rationale || p.hypothesis || ''))
      tr.append(
        td1,
        el('td', 'mono nowrap', p.topicId || '--'),
        el('td', 'mono nowrap', [p.author, p.model].filter(Boolean).join(' · ')),
        td4,
        el('td', 'mono nowrap', p.rootCause || '--'),
        td6
      )
      tr.addEventListener('click', () => {
        ui.selectedProposalId = p.id
        if (currentParsed) {
          render(currentParsed)
        }
      })
      tbody.append(tr)
    }
  }
  table.append(thead, tbody)
  tableCard.append(table)
  return tableCard
}

function renderProposalsKanban(filtered: BoardProposal[]): HTMLElement {
  const boardEl = el('div', 'kanban')
  for (const col of KANBAN_COLUMNS) {
    const items = filtered.filter((p) => col.statuses.includes(p.status))
    const colEl = el('div', 'kcol')
    const head = el('div', 'kcol-head')
    head.append(el('span', undefined, col.title), el('span', 'muted mono', String(items.length)))
    colEl.append(head)
    for (const p of items) {
      const card = el('div', `kcard${p.id === ui.selectedProposalId ? ' sel' : ''}`)
      const top = el('div')
      top.style.cssText =
        'display:flex;justify-content:space-between;gap:6px;margin-bottom:4px;align-items:center'
      const leftIds = el('span')
      leftIds.append(el('span', 'ref', p.id))
      if (p.status === 'dormant' && p.unlockCandidate) {
        const star = el('span', 'badge', '★ 可解锁')
        star.style.cssText = 'margin-left:4px;background:rgba(251,191,36,0.2);color:#fbbf24'
        leftIds.append(star)
      }
      top.append(leftIds, el('span', 'muted mono', p.topicId || ''))
      card.append(
        top,
        el('div', undefined, p.title),
        el('div', 'sub', [p.author, p.rootCause].filter(Boolean).join(' · '))
      )
      card.addEventListener('click', () => {
        ui.selectedProposalId = p.id
        if (currentParsed) {
          render(currentParsed)
        }
      })
      colEl.append(card)
    }
    boardEl.append(colEl)
  }
  return boardEl
}

function renderProposalsTab(board: BoardData): HTMLElement {
  const wrap = el('div')
  wrap.append(renderFilterBar(board))

  const body = el('div', 'content')
  const unrecorded = (board.unrecordedNotes ?? []).filter((n) => !n.resolved)
  if (ui.showUnrecorded) {
    const uCard = el('div', 'card')
    uCard.style.marginBottom = '12px'
    uCard.append(el('div', 'k', `群里提到但账本无 ID 的结论（${unrecorded.length}）`))
    if (unrecorded.length === 0) {
      uCard.append(el('div', 'muted', '当前无漏记结论'))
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
  split.append(
    ui.layout === 'table' ? renderProposalsTable(filtered) : renderProposalsKanban(filtered),
    renderDrawer(board, selected)
  )
  body.append(split)
  wrap.append(body)
  return wrap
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
    el('div', 'k', '主线配置演化树（V0 → V1 → …，点击任意提案查看完整决策链路）'),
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
  split.append(treeCard, renderDrawer(board, selected))
  body.append(split)
  return body
}

function render(parsed: ParsedBoardDoc): void {
  currentParsed = parsed
  root.replaceChildren()
  if (parsed.parseError || !parsed.data) {
    root.append(el('div', 'err', `JSON 解析失败: ${parsed.parseError ?? '空文档'}`))
    return
  }

  const rawBoard = parsed.data
  const b = resolveBoardForTrack(rawBoard)
  const topbar = el('div', 'topbar')
  const brand = el('div', 'brand')
  brand.append(
    el('h1', undefined, b.project || 'RSI 调优看板'),
    el('span', 'sub', fmtMetricHeader(b.mainline?.version || '--', b.mainline?.primaryMetric))
  )

  const trackKeys = rawBoard.tracks ? Object.keys(rawBoard.tracks) : []
  if (trackKeys.length > 1) {
    const trackWrap = el('div')
    trackWrap.style.cssText = 'display:flex;align-items:center;gap:4px'
    trackWrap.append(el('span', 'filter-label', '轨道'))
    for (const tk of trackKeys) {
      trackWrap.append(
        makePill(tk, ui.trackFilter === tk, () => {
          ui.trackFilter = tk
        })
      )
    }
    brand.append(trackWrap)
  }

  const tabs = el('div', 'tabs')
  for (const [id, label] of [
    ['proposals', '议题与提案'],
    ['timeline', '进度与时间线'],
    ['tree', '配置演化树']
  ] as const) {
    const btn = el('button', `tab${ui.tab === id ? ' active' : ''}`, label)
    btn.type = 'button'
    btn.addEventListener('click', () => {
      ui.tab = id
      render(parsed)
    })
    tabs.append(btn)
  }

  const rightBox = el('div', 'topbar-right')
  const safeVer = (b.mainline?.version || 'V0').replace(/[^a-zA-Z0-9_-]/g, '')
  const exportMdBtn = el('button', 'pill-btn', '导出摘要')
  exportMdBtn.type = 'button'
  exportMdBtn.addEventListener('click', () => {
    downloadLocalFile(
      `rsi-board-${safeVer}-r${b.revision ?? 0}.md`,
      buildBoardMarkdownReport(b),
      'text/markdown;charset=utf-8'
    )
  })
  const exportJsonBtn = el('button', 'pill-btn', '导出 JSON')
  exportJsonBtn.type = 'button'
  exportJsonBtn.addEventListener('click', () => {
    downloadLocalFile(
      `rsi-board-${safeVer}-r${b.revision ?? 0}.json`,
      `${JSON.stringify(b, null, 2)}\n`,
      'application/json;charset=utf-8'
    )
  })
  rightBox.append(
    exportMdBtn,
    exportJsonBtn,
    el('span', 'sub', `rev=${b.revision ?? 0} · 外部刷新=${ui.replaceCount}`)
  )
  topbar.append(brand, tabs, rightBox)

  const tabBody =
    ui.tab === 'proposals'
      ? renderProposalsTab(b)
      : ui.tab === 'timeline'
        ? renderTimelineTab(b, {
            selectedProposalId: ui.selectedProposalId,
            replaceCount: ui.replaceCount,
            onSelectProposal: (pid) => {
              ui.selectedProposalId = pid
              ui.tab = 'tree'
              if (currentParsed) {
                render(currentParsed)
              }
            }
          })
        : renderTreeTab(b)

  root.append(topbar, tabBody)
}

window.addEventListener('keydown', (ev) => {
  if (ev.metaKey || ev.ctrlKey || ev.altKey) {
    return
  }
  const target = ev.target
  if (target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
    return
  }
  if (!currentParsed) {
    return
  }
  if (ev.key === '1') {
    ui.tab = 'proposals'
    render(currentParsed)
  } else if (ev.key === '2') {
    ui.tab = 'timeline'
    render(currentParsed)
  } else if (ev.key === '3') {
    ui.tab = 'tree'
    render(currentParsed)
  }
})

const session = await startBoardEditorSession()
render(session.value)
session.onReplace((next) => {
  ui.replaceCount += 1
  render(next)
})
