// Proposal detail drawer for the wide-screen board editor (natural Chinese labels + group jump-back).
import {
  getExperimentKindLabel,
  getJobStateLabel,
  getLaneLabel,
  getReviewVerdictLabel,
  getRootCauseLabel
} from '../labels'
import type { BoardData, BoardExperiment, BoardGroupRef, BoardProposal } from '../protocol'
import { el, fmtVal, makeStatusBadge } from './styles'

export type DrawerCallbacks = {
  onOpenGroupMessage?: (ref: BoardGroupRef) => void
}

function renderDrawerHeader(
  board: BoardData,
  prop: BoardProposal,
  callbacks?: DrawerCallbacks
): HTMLElement {
  const head = el('div', 'drawer-sec')
  const titleRow = el('div')
  titleRow.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px'
  titleRow.append(el('span', 'ref', prop.id), makeStatusBadge(prop.status, board))
  if (prop.adoptedVersion) {
    titleRow.append(el('span', 'ref', prop.adoptedVersion))
  }
  if (prop.status === 'dormant' && prop.unlockCandidate) {
    const u = el('span', 'badge', '★ 可重测')
    u.style.cssText = 'background:rgba(251,191,36,0.2);color:#fbbf24'
    titleRow.append(u)
  }
  if (prop.groupRef?.groupId && callbacks?.onOpenGroupMessage) {
    const jumpBtn = el('button', 'pill-btn', '跳转群消息')
    jumpBtn.type = 'button'
    jumpBtn.addEventListener('click', () => callbacks.onOpenGroupMessage?.(prop.groupRef!))
    titleRow.append(jumpBtn)
  }
  const titleNode = el('div', undefined, prop.title)
  titleNode.style.cssText = 'font-weight:700;font-size:13.5px'
  head.append(
    titleRow,
    titleNode,
    el(
      'div',
      'sub',
      [prop.topicId, getLaneLabel(prop.lane), prop.author, prop.model].filter(Boolean).join(' · ')
    )
  )
  return head
}

function renderDrawerReviews(prop: BoardProposal): HTMLElement {
  const sec2 = el('div', 'drawer-sec')
  sec2.append(el('div', 'k', `2. 评审意见（${prop.reviews?.length ?? 0}）`))
  if (prop.reviews && prop.reviews.length > 0) {
    for (const r of prop.reviews) {
      const row = el('div')
      row.style.marginBottom = '5px'
      row.append(
        el('span', 'mono', `[${getReviewVerdictLabel(r.verdict)}] ${r.reviewer}: `),
        el('span', undefined, r.comment)
      )
      sec2.append(row)
    }
  } else {
    sec2.append(el('div', 'muted', '暂无评审意见'))
  }
  if (prop.threadSnippet) {
    sec2.append(el('div', 'sub', `群聊摘录：${prop.threadSnippet}`))
  }
  return sec2
}

function renderDrawerExperiments(board: BoardData, prop: BoardProposal): HTMLElement {
  const expsById = new Map<string, BoardExperiment>((board.experiments ?? []).map((e) => [e.id, e]))
  const sec3 = el('div', 'drawer-sec')
  sec3.append(el('div', 'k', `3. 实测与校验（${prop.experiments?.length ?? 0}）`))
  if (!prop.experiments || prop.experiments.length === 0) {
    sec3.append(el('div', 'muted', '暂无关联实验'))
    return sec3
  }
  const unit = board.mainline?.primaryMetric?.unit
  for (const eid of prop.experiments) {
    const e = expsById.get(eid)
    if (!e) {
      continue
    }
    const row = el('div')
    row.style.marginBottom = '6px'
    const v = e.verdicts
    const verdictText = v
      ? `有效 ${v.search_valid ? '✓' : '✗'} · 达护栏 ${v.ranking_qualified ? '✓' : '✗'} · 达目标 ${v.target_met ? '✓' : '✗'}`
      : getJobStateLabel(e.status)
    const staleTag = e.staleContract ? ` [旧口径 v${e.cardVersion ?? 1}]` : ''
    const kindLabel = getExperimentKindLabel(e.kind)
    row.append(
      el('div', 'mono', `${e.id} [${kindLabel}]${staleTag} ${fmtVal(e.primaryValue, unit)} · ${verdictText}`),
      el(
        'div',
        'sub',
        [
          e.jobId ? `作业=${e.jobId}` : null,
          e.commitSha ? `提交=${e.commitSha.slice(0, 8)}` : null,
          e.configurationSha256 ? `配置摘要=${e.configurationSha256.slice(0, 8)}` : null
        ]
          .filter(Boolean)
          .join(' | ')
      )
    )
    sec3.append(row)
  }
  return sec3
}

export function renderDrawer(
  board: BoardData,
  prop: BoardProposal | null,
  callbacks?: DrawerCallbacks
): HTMLElement {
  const box = el('div', 'card')
  if (!prop) {
    box.append(
      el('div', 'k', '提案详情'),
      el('div', 'muted', '点击左侧任意提案，查看方案、评审意见、实测结果、最终结论和恢复条件。')
    )
    return box
  }

  const sec1 = el('div', 'drawer-sec')
  sec1.append(el('div', 'k', '1. 方案与假设'), el('div', undefined, prop.hypothesis || '（未填假设）'))
  if (prop.expectedImpact) {
    sec1.append(el('div', 'sub', `预期收益：${prop.expectedImpact}`))
  }
  if (prop.parent) {
    sec1.append(el('div', 'sub', `父节点：${prop.parent}`))
  }
  if (Array.isArray(prop.citedKnowledge) && prop.citedKnowledge.length > 0) {
    sec1.append(
      el(
        'div',
        'sub',
        `引用知识卡：${prop.citedKnowledge.map((c) => `${c.sourceId}:${c.cardId}`).join('、')}`
      )
    )
  }

  const sec4 = el('div', 'drawer-sec')
  sec4.append(el('div', 'k', '4. 最终结论'))
  if (prop.rootCause) {
    sec4.append(el('div', 'mono', `根因：${getRootCauseLabel(prop.rootCause, board)}`))
  }
  sec4.append(el('div', undefined, prop.rationale || '（待裁决）'))

  box.append(
    renderDrawerHeader(board, prop, callbacks),
    sec1,
    renderDrawerReviews(prop),
    renderDrawerExperiments(board, prop),
    sec4
  )

  if (prop.status === 'dormant' || prop.unlockCondition || prop.unlockNote) {
    const sec5 = el('div', 'drawer-sec')
    sec5.append(el('div', 'k', `5. 恢复条件（已重新启用 ${prop.reactivations ?? 0}/2）`))
    const uc = prop.unlockCondition
    sec5.append(el('div', 'mono', typeof uc === 'string' ? uc : uc ? JSON.stringify(uc) : '--'))
    if (prop.patchPath) {
      sec5.append(el('div', 'sub', `补丁路径：${prop.patchPath}`))
    }
    if (prop.unlockNote) {
      sec5.append(el('div', 'sub', `审计提示：${prop.unlockNote}`))
    }
    box.append(sec5)
  }

  return box
}
