import { getRootCauseLabel, KANBAN_COLUMNS } from '../labels'
import type { BoardData, BoardProposal } from '../protocol'
import { el, makeStatusBadge } from './styles'

export type ProposalViewOptions = {
  selectedProposalId: string | null
  onSelectProposal: (proposalId: string) => void
}

export function renderProposalTable(
  board: BoardData,
  filtered: BoardProposal[],
  opts: ProposalViewOptions
): HTMLElement {
  const tableCard = el('div', 'card')
  tableCard.style.padding = '8px 0'
  tableCard.style.overflowX = 'auto'
  const table = el('table')
  const thead = el('thead')
  const hrow = el('tr')
  for (const h of ['提案', '议题', '作者 / 模型', '状态', '根因', '结论与依据']) {
    hrow.append(el('th', undefined, h))
  }
  thead.append(hrow)
  table.append(thead)
  const tbody = el('tbody')
  if (filtered.length === 0) {
    const tr = el('tr')
    const td = el('td', 'muted', '当前筛选条件下暂无提案')
    td.colSpan = 6
    tr.append(td)
    tbody.append(tr)
  } else {
    for (const p of filtered) {
      const tr = el('tr', p.id === opts.selectedProposalId ? 'sel' : '')
      const td1 = el('td')
      td1.style.minWidth = '210px'
      td1.append(el('span', 'ref', p.id), document.createTextNode(` ${p.title}`))
      const td2 = el('td', 'mono nowrap', p.topicId || '--')
      const td3 = el('td', 'mono nowrap', [p.author, p.model].filter(Boolean).join(' · '))
      const td4 = el('td', 'nowrap')
      td4.append(makeStatusBadge(p.status, board))
      if (p.status === 'dormant' && p.unlockCandidate) {
        const star = el('span', 'badge', '★ 可重测')
        star.style.cssText = 'margin-left:5px;background:rgba(251,191,36,0.2);color:#fbbf24'
        td4.append(star)
      }
      const td5 = el('td', 'nowrap', getRootCauseLabel(p.rootCause, board))
      const td6 = el('td')
      td6.append(el('div', 'clamp4', p.rationale || p.hypothesis || ''))
      tr.append(td1, td2, td3, td4, td5, td6)
      tr.addEventListener('click', () => {
        opts.onSelectProposal(p.id)
      })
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
  for (const col of KANBAN_COLUMNS) {
    const items = filtered.filter((p) => col.statuses.includes(p.status))
    const colEl = el('div', 'kcol')
    const head = el('div', 'kcol-head')
    head.append(el('span', undefined, col.title), el('span', 'muted mono', String(items.length)))
    colEl.append(head)
    for (const p of items) {
      const card = el('div', `kcard${p.id === opts.selectedProposalId ? ' sel' : ''}`)
      const top = el('div')
      top.style.cssText =
        'display:flex;justify-content:space-between;gap:6px;margin-bottom:4px;align-items:center'
      const leftIds = el('span')
      leftIds.append(el('span', 'ref', p.id))
      if (p.status === 'dormant' && p.unlockCandidate) {
        const star = el('span', 'badge', '★ 可重测')
        star.style.cssText = 'margin-left:4px;background:rgba(251,191,36,0.2);color:#fbbf24'
        leftIds.append(star)
      }
      top.append(leftIds, el('span', 'muted mono', p.topicId || ''))
      const rcLabel = p.rootCause ? getRootCauseLabel(p.rootCause, board) : null
      card.append(
        top,
        el('div', undefined, p.title),
        el('div', 'sub', [p.author, rcLabel].filter(Boolean).join(' · '))
      )
      card.addEventListener('click', () => {
        opts.onSelectProposal(p.id)
      })
      colEl.append(card)
    }
    boardEl.append(colEl)
  }
  return boardEl
}
