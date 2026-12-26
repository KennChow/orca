import { buildKanbanColumns, getRootCauseLabel } from '../labels'
import type { BoardData, BoardExperiment, BoardProposal } from '../protocol'
import { el, fmtVal, makeStatusBadge } from './styles'

export type ProposalViewOptions = {
  selectedProposalId: string | null
  onSelectProposal: (proposalId: string) => void
}

function latestExpByKind(
  prop: BoardProposal,
  expsById: Map<string, BoardExperiment>,
  kind: string
): BoardExperiment | null {
  const list = (prop.experiments ?? [])
    .map((id) => expsById.get(id))
    .filter((e): e is BoardExperiment => Boolean(e) && e.kind === kind)
  return list.at(-1) ?? null
}

function attachKeyboardActivate(node: HTMLElement, onActivate: () => void): void {
  node.tabIndex = 0
  node.setAttribute('role', 'button')
  node.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault()
      onActivate()
    }
  })
}

export function renderProposalTable(
  board: BoardData,
  filtered: BoardProposal[],
  opts: ProposalViewOptions
): HTMLElement {
  const tableCard = el('div', 'card')
  tableCard.style.padding = '8px 0'
  tableCard.style.overflowX = 'auto'
  const unit = board.mainline?.primaryMetric?.unit
  const unitSuffix = unit ? ` (${unit})` : ''
  const expsById = new Map<string, BoardExperiment>((board.experiments ?? []).map((e) => [e.id, e]))

  const table = el('table')
  const thead = el('thead')
  const hrow = el('tr')
  const headers: [string, string][] = [
    ['提案', ''],
    ['议题', 'nowrap'],
    [`自测${unitSuffix}`, 'num nowrap'],
    [`复测${unitSuffix}`, 'num nowrap'],
    ['状态', 'nowrap'],
    ['根因', 'nowrap'],
    ['结论摘要', '']
  ]
  for (const [label, cls] of headers) {
    hrow.append(el('th', cls || undefined, label))
  }
  thead.append(hrow)
  table.append(thead)
  const tbody = el('tbody')
  if (filtered.length === 0) {
    const tr = el('tr')
    const td = el('td', 'muted', '当前筛选条件下暂无提案')
    td.colSpan = 7
    tr.append(td)
    tbody.append(tr)
  } else {
    for (const p of filtered) {
      const tr = el('tr', p.id === opts.selectedProposalId ? 'sel' : '')
      tr.dataset.proposalId = p.id
      const td1 = el('td')
      td1.style.minWidth = '195px'
      td1.append(el('span', 'ref', p.id), document.createTextNode(` ${p.title}`))
      const td2 = el('td', 'mono nowrap muted', p.topicId || '--')
      const cand = latestExpByKind(p, expsById, 'candidate')
      const retest = latestExpByKind(p, expsById, 'independent_retest')
      const tdCand = el('td', 'mono num nowrap', fmtVal(cand?.primaryValue))
      const tdRetest = el('td', 'mono num nowrap', fmtVal(retest?.primaryValue))
      const td4 = el('td', 'nowrap')
      td4.append(makeStatusBadge(p.status, board))
      if (p.status === 'dormant' && p.unlockCandidate) {
        const star = el('span', 'badge', '★ 可重测')
        star.style.cssText = 'margin-left:5px;background:rgba(251,191,36,0.2);color:#d97706'
        td4.append(star)
      }
      const td5 = el('td', 'nowrap', getRootCauseLabel(p.rootCause, board))
      const td6 = el('td')
      td6.append(el('div', 'clamp4', p.rationale || p.hypothesis || ''))
      tr.append(td1, td2, tdCand, tdRetest, td4, td5, td6)
      const select = () => opts.onSelectProposal(p.id)
      tr.addEventListener('click', select)
      attachKeyboardActivate(tr, select)
      tbody.append(tr)
    }
  }
  table.append(tbody)
  tableCard.append(table)
  return tableCard
}

export function renderProposalKanban(
  board: BoardData,
  filtered: BoardProposal[],
  opts: ProposalViewOptions
): HTMLElement {
  const boardEl = el('div', 'kanban')
  const columns = buildKanbanColumns(filtered, board)
  for (const col of columns) {
    const items = filtered.filter((p) => col.statuses.includes(p.status))
    const colEl = el('div', 'kcol')
    const head = el('div', 'kcol-head')
    head.append(el('span', undefined, col.title), el('span', 'muted mono', String(items.length)))
    colEl.append(head)
    for (const p of items) {
      const card = el('div', `kcard${p.id === opts.selectedProposalId ? ' sel' : ''}`)
      card.dataset.proposalId = p.id
      const top = el('div')
      top.style.cssText =
        'display:flex;justify-content:space-between;gap:6px;margin-bottom:4px;align-items:center'
      const leftIds = el('span')
      leftIds.append(el('span', 'ref', p.id))
      if (p.status === 'dormant' && p.unlockCandidate) {
        const star = el('span', 'badge', '★ 可重测')
        star.style.cssText = 'margin-left:4px;background:rgba(251,191,36,0.2);color:#d97706'
        leftIds.append(star)
      }
      top.append(leftIds, el('span', 'muted mono', p.topicId || ''))
      const rcLabel = p.rootCause ? getRootCauseLabel(p.rootCause, board) : null
      card.append(
        top,
        el('div', undefined, p.title),
        el('div', 'sub', [p.author, rcLabel].filter(Boolean).join(' · '))
      )
      const select = () => opts.onSelectProposal(p.id)
      card.addEventListener('click', select)
      attachKeyboardActivate(card, select)
      colEl.append(card)
    }
    boardEl.append(colEl)
  }
  return boardEl
}
