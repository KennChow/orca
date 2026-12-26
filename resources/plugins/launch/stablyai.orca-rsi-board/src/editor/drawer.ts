// Proposal decision-chain detail drawer for the wide-screen board editor.
import type { BoardData, BoardExperiment, BoardProposal } from '../protocol'
import { el, fmtVal, makeStatusBadge, ROOT_CAUSE_LABELS } from './styles'

function renderDrawerHeader(prop: BoardProposal): HTMLElement {
  const head = el('div', 'drawer-sec')
  const titleRow = el('div')
  titleRow.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px'
  titleRow.append(el('span', 'ref', prop.id), makeStatusBadge(prop.status))
  if (prop.adoptedVersion) {
    titleRow.append(el('span', 'ref', prop.adoptedVersion))
  }
  if (prop.status === 'dormant' && prop.unlockCandidate) {
    const u = el('span', 'badge', '★ 解锁候选')
    u.style.cssText = 'background:rgba(251,191,36,0.2);color:#fbbf24'
    titleRow.append(u)
  }
  const titleNode = el('div', undefined, prop.title)
  titleNode.style.cssText = 'font-weight:700;font-size:13.5px'
  head.append(
    titleRow,
    titleNode,
    el(
      'div',
      'sub',
      [prop.topicId, prop.lane === 'fast' ? '快车道' : '慢车道', prop.author, prop.model]
        .filter(Boolean)
        .join(' · ')
    )
  )
  return head
}

function renderDrawerReviews(prop: BoardProposal): HTMLElement {
  const sec2 = el('div', 'drawer-sec')
  sec2.append(el('div', 'k', `2. 检视与辩论（${prop.reviews?.length ?? 0}）`))
  if (prop.reviews && prop.reviews.length > 0) {
    for (const r of prop.reviews) {
      const row = el('div')
      row.style.marginBottom = '5px'
      row.append(el('span', 'mono', `[${r.verdict}] ${r.reviewer}: `), el('span', undefined, r.comment))
      sec2.append(row)
    }
  } else {
    sec2.append(el('div', 'muted', '暂无检视记录'))
  }
  if (prop.threadSnippet) {
    sec2.append(el('div', 'sub', `群聊片段：${prop.threadSnippet}`))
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
      ? `valid=${v.search_valid ? '✓' : '✗'} qualified=${v.ranking_qualified ? '✓' : '✗'} target=${v.target_met ? '✓' : '✗'}`
      : e.status
    const staleTag = e.staleContract ? ` [旧口径 v${e.cardVersion ?? 1}]` : ''
    row.append(
      el('div', 'mono', `${e.id} [${e.kind}]${staleTag} ${fmtVal(e.primaryValue, unit)} · ${verdictText}`),
      el(
        'div',
        'sub',
        [
          e.jobId ? `job=${e.jobId}` : null,
          e.commitSha ? `commit=${e.commitSha.slice(0, 8)}` : null,
          e.configurationSha256 ? `cfg=${e.configurationSha256.slice(0, 8)}` : null
        ]
          .filter(Boolean)
          .join(' | ')
      )
    )
    sec3.append(row)
  }
  return sec3
}

export function renderDrawer(board: BoardData, prop: BoardProposal | null): HTMLElement {
  const box = el('div', 'card')
  if (!prop) {
    box.append(
      el('div', 'k', '决策链路详情'),
      el('div', 'muted', '点击左侧任意提案查看提出、检视、实测、裁决与解锁条件。')
    )
    return box
  }

  const sec1 = el('div', 'drawer-sec')
  sec1.append(el('div', 'k', '1. 提出与假设'), el('div', undefined, prop.hypothesis || '（未填假设）'))
  if (prop.expectedImpact) {
    sec1.append(el('div', 'sub', `预期收益：${prop.expectedImpact}`))
  }
  if (prop.parent) {
    sec1.append(el('div', 'sub', `父节点：${prop.parent}`))
  }
  if (Array.isArray(prop.citedKnowledge) && prop.citedKnowledge.length > 0) {
    sec1.append(
      el('div', 'sub', `引用知识卡：${prop.citedKnowledge.map((c) => `${c.sourceId}:${c.cardId}`).join('、')}`)
    )
  }

  const sec4 = el('div', 'drawer-sec')
  sec4.append(el('div', 'k', '4. 裁决与根因'))
  if (prop.rootCause) {
    sec4.append(el('div', 'mono', `根因：${prop.rootCause}（${ROOT_CAUSE_LABELS[prop.rootCause] || prop.rootCause}）`))
  }
  sec4.append(el('div', undefined, prop.rationale || '（待裁决）'))

  box.append(
    renderDrawerHeader(prop),
    sec1,
    renderDrawerReviews(prop),
    renderDrawerExperiments(board, prop),
    sec4
  )

  if (prop.status === 'dormant' || prop.unlockCondition || prop.unlockNote) {
    const sec5 = el('div', 'drawer-sec')
    sec5.append(el('div', 'k', `5. 解锁条件（已重激活 ${prop.reactivations ?? 0}/2）`))
    const uc = prop.unlockCondition
    sec5.append(el('div', 'mono', typeof uc === 'string' ? uc : uc ? JSON.stringify(uc) : '--'))
    if (prop.patchPath) {
      sec5.append(el('div', 'sub', `补丁路径：${prop.patchPath}`))
    }
    if (prop.unlockNote) {
      sec5.append(el('div', 'sub', `Auditor 提示：${prop.unlockNote}`))
    }
    box.append(sec5)
  }

  return box
}
