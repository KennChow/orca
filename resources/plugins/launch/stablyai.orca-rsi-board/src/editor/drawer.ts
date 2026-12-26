// Proposal detail drawer with decision-first hierarchy:
// 1. Key metric comparison & final verdict at top (Mainline vs Candidate vs Independent Retest + exact Guard/Accuracy values)
// 2. Measured experiments & evidence
// 3. Unlock condition (when dormant)
// 4. Proposal hypothesis & citations
// 5. Reviews & group thread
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

function fmtDeltaPct(val: number | null | undefined, refVal: number | null | undefined): string | null {
  if (typeof val !== 'number' || typeof refVal !== 'number' || refVal === 0) {
    return null
  }
  const pct = ((val - refVal) / Math.abs(refVal)) * 100
  return `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`
}

function formatGuardSummary(board: BoardData, exp: BoardExperiment): string | null {
  const scenarioGuards = board.scenario?.guards ?? []
  if (Array.isArray(exp.guardResults) && exp.guardResults.length > 0) {
    return exp.guardResults
      .map((g) => {
        const meta = scenarioGuards.find((sg) => (sg.key || sg.metric) === g.metric)
        const unit = meta?.unit ? ` ${meta.unit}` : ''
        const limit =
          typeof g.max === 'number'
            ? `上限 ${g.max}${unit}`
            : typeof g.min === 'number'
              ? `下限 ${g.min}${unit}`
              : ''
        const valStr = typeof g.value === 'number' ? `${g.value.toFixed(2)}${unit}` : '--'
        return `${g.name || meta?.name || g.metric} ${valStr}${limit ? `（${limit}，${g.passed ? '通过' : '超限'}）` : ''}`
      })
      .join(' · ')
  }
  if (scenarioGuards.length > 0 && exp.recomputedMetrics) {
    const parts: string[] = []
    for (const g of scenarioGuards) {
      const key = g.key || g.metric
      if (!key) {
        continue
      }
      const val = exp.recomputedMetrics[key]
      if (typeof val !== 'number') {
        continue
      }
      const unit = g.unit ? ` ${g.unit}` : ''
      const maxOk = typeof g.max === 'number' ? val <= g.max : true
      const minOk = typeof g.min === 'number' ? val >= g.min : true
      const passed = maxOk && minOk
      const limit =
        typeof g.max === 'number'
          ? `上限 ${g.max}${unit}`
          : typeof g.min === 'number'
            ? `下限 ${g.min}${unit}`
            : ''
      parts.push(`${g.name || key} ${val.toFixed(2)}${unit}${limit ? `（${limit}，${passed ? '通过' : '超限'}）` : ''}`)
    }
    if (parts.length > 0) {
      return parts.join(' · ')
    }
  }
  return null
}

function formatAccuracySummary(board: BoardData, exp: BoardExperiment): string | null {
  const det = exp.accuracyDetail
  if (det && Array.isArray(det.checks) && det.checks.length > 0) {
    const cc = det.checks.find((c) => c.check === 'correct_count')
    const ec = det.checks.find((c) => c.check === 'error_count')
    const total = typeof det.samplesCount === 'number' && det.samplesCount > 0 ? `/${det.samplesCount}` : '（样本总数缺失）'
    const parts: string[] = []
    if (cc && typeof cc.value === 'number') {
      parts.push(`答对 ${cc.value}${total}`)
    }
    if (ec && typeof ec.value === 'number') {
      parts.push(`请求错误 ${ec.value}`)
    }
    if (parts.length > 0) {
      return `${parts.join('，')}（${det.passed ? '通过' : '未通过'}）`
    }
  }
  if (typeof exp.accuracyPassed === 'boolean') {
    const suite = board.scenario?.accuracyPolicy?.suite
    return `${suite ? `${suite} ` : ''}${exp.accuracyPassed ? '通过' : '未通过'}`
  }
  return null
}

function renderDrawerHeader(
  board: BoardData,
  prop: BoardProposal,
  retestDeltaText: string | null,
  callbacks?: DrawerCallbacks
): HTMLElement {
  const head = el('div', 'drawer-sec')
  const titleRow = el('div')
  titleRow.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px'
  titleRow.append(el('span', 'ref', prop.id), makeStatusBadge(prop.status, board))
  if (prop.adoptedVersion) {
    titleRow.append(el('span', 'ref', prop.adoptedVersion))
  }
  if (retestDeltaText) {
    const deltaChip = el('span', 'badge', retestDeltaText)
    deltaChip.style.cssText = 'background:rgba(106,169,255,0.14);color:var(--orca-foreground, #e6e8ec)'
    titleRow.append(deltaChip)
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

function resolveComparisonReference(
  board: BoardData,
  prop: BoardProposal
): { label: string; ver: string; val: number | null; currentNote: string | null } {
  const pm = board.mainline?.primaryMetric
  const mlVer = board.mainline?.version || 'V0'
  const mlVal = pm?.value ?? null
  const history = board.mainline?.history ?? []
  if (prop.status === 'adopted' && prop.adoptedVersion) {
    const adoptedIdx = history.findIndex((h) => h.version === prop.adoptedVersion || h.proposalId === prop.id)
    if (adoptedIdx > 0) {
      const parentEntry = history[adoptedIdx - 1]
      const currentNote =
        mlVer !== prop.adoptedVersion && typeof mlVal === 'number'
          ? `当前主线 ${mlVer}：${fmtVal(mlVal, pm?.unit)}`
          : null
      return {
        label: `当时父版本（${parentEntry.version}）`,
        ver: parentEntry.version,
        val: parentEntry.primaryValue ?? null,
        currentNote
      }
    }
  }
  return { label: `当前最佳（${mlVer}）`, ver: mlVer, val: mlVal, currentNote: null }
}

function renderDecisionSummaryCard(
  board: BoardData,
  prop: BoardProposal,
  latestCand: BoardExperiment | null,
  latestRetest: BoardExperiment | null
): HTMLElement {
  const sec = el('div', 'drawer-sec')
  sec.append(el('div', 'k', '1. 决策与核心数值对比'))

  const pm = board.mainline?.primaryMetric
  const unit = pm?.unit
  const ref = resolveComparisonReference(board, prop)
  const primaryExp = latestRetest || latestCand

  const grid = el('div', 'cmp-grid')
  const addCell = (label: string, val: string) => {
    const cell = el('div', 'cmp-cell')
    cell.append(el('div', 'sub', label), el('div', 'mono cmp-val', val))
    grid.append(cell)
  }
  addCell(ref.label, fmtVal(ref.val, unit))
  addCell(latestCand ? `候选自测（${latestCand.id}）` : '候选自测', fmtVal(latestCand?.primaryValue, unit))
  addCell(
    latestRetest ? `独立复测（${latestRetest.id}）` : '独立复测',
    fmtVal(latestRetest?.primaryValue, unit)
  )
  const deltaStr = fmtDeltaPct(primaryExp?.primaryValue, ref.val)
  addCell(
    latestRetest ? `复测相对 ${ref.ver}` : latestCand ? `自测相对 ${ref.ver}` : '相对基线',
    deltaStr || '--'
  )
  sec.append(grid)
  if (ref.currentNote) {
    sec.append(el('div', 'sub', ref.currentNote))
  }

  if (primaryExp) {
    const guardText = formatGuardSummary(board, primaryExp)
    if (guardText) {
      sec.append(el('div', 'sub', `约束核验：${guardText}`))
    }
    const accText = formatAccuracySummary(board, primaryExp)
    if (accText) {
      sec.append(el('div', 'sub', `精度核验：${accText}`))
    }
  }

  if (prop.rootCause) {
    const rcEl = el('div', 'mono', `结论根因：${getRootCauseLabel(prop.rootCause, board)}`)
    rcEl.style.marginTop = '6px'
    sec.append(rcEl)
  }
  const ratEl = el('div', undefined, prop.rationale || '（待裁决）')
  ratEl.style.marginTop = '4px'
  sec.append(ratEl)
  return sec
}

function renderDrawerExperiments(board: BoardData, prop: BoardProposal): HTMLElement {
  const expsById = new Map<string, BoardExperiment>((board.experiments ?? []).map((e) => [e.id, e]))
  const sec = el('div', 'drawer-sec')
  sec.append(el('div', 'k', `2. 实测与校验明细（${prop.experiments?.length ?? 0}）`))
  if (!prop.experiments || prop.experiments.length === 0) {
    sec.append(el('div', 'muted', '暂无关联实验'))
    return sec
  }
  const unit = board.mainline?.primaryMetric?.unit
  for (const eid of prop.experiments) {
    const e = expsById.get(eid)
    if (!e) {
      continue
    }
    const row = el('div')
    row.style.marginBottom = '7px'
    const v = e.verdicts
    const guardText = formatGuardSummary(board, e)
    const statusDesc = v
      ? `校验 ${v.search_valid ? '通过' : '失败'} · 约束 ${v.ranking_qualified ? '满足' : '未满足'}`
      : getJobStateLabel(e.status)
    const staleTag = e.staleContract ? ` [旧口径 v${e.cardVersion ?? 1}]` : ''
    const kindLabel = getExperimentKindLabel(e.kind)
    row.append(
      el('div', 'mono', `${e.id} [${kindLabel}]${staleTag} ${fmtVal(e.primaryValue, unit)} · ${statusDesc}`),
      ...(guardText ? [el('div', 'sub', guardText)] : []),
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
    sec.append(row)
  }
  return sec
}

function renderDrawerReviews(prop: BoardProposal): HTMLElement {
  const sec = el('div', 'drawer-sec')
  sec.append(el('div', 'k', `评审意见（${prop.reviews?.length ?? 0}）`))
  if (prop.reviews && prop.reviews.length > 0) {
    for (const r of prop.reviews) {
      const row = el('div')
      row.style.marginBottom = '5px'
      row.append(
        el('span', 'mono', `[${getReviewVerdictLabel(r.verdict)}] ${r.reviewer}: `),
        el('span', undefined, r.comment)
      )
      sec.append(row)
    }
  } else {
    sec.append(el('div', 'muted', '暂无评审意见'))
  }
  if (prop.threadSnippet) {
    sec.append(el('div', 'sub', `群聊摘录：${prop.threadSnippet}`))
  }
  return sec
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
      el('div', 'muted', '点击或按回车选择左侧任意提案，查看核心实测对比、最终结论、证据与评审意见。')
    )
    return box
  }

  const expsById = new Map<string, BoardExperiment>((board.experiments ?? []).map((e) => [e.id, e]))
  const propExps = (prop.experiments ?? [])
    .map((id) => expsById.get(id))
    .filter((e): e is BoardExperiment => Boolean(e))
  const reversedExps = propExps.toReversed()
  const latestCand = reversedExps.find((e) => e.kind === 'candidate') ?? null
  const latestRetest = reversedExps.find((e) => e.kind === 'independent_retest') ?? null
  const ref = resolveComparisonReference(board, prop)
  const deltaRaw = fmtDeltaPct(latestRetest?.primaryValue ?? latestCand?.primaryValue, ref.val)
  const headerDelta = deltaRaw
    ? `${latestRetest ? '复测' : '自测'}较 ${ref.ver} ${deltaRaw}`
    : null

  box.append(
    renderDrawerHeader(board, prop, headerDelta, callbacks),
    renderDecisionSummaryCard(board, prop, latestCand, latestRetest),
    renderDrawerExperiments(board, prop)
  )

  if (prop.status === 'dormant' || prop.unlockCondition || prop.unlockNote) {
    const secUnlock = el('div', 'drawer-sec')
    secUnlock.append(el('div', 'k', `3. 恢复条件（已重新启用 ${prop.reactivations ?? 0}/2）`))
    const uc = prop.unlockCondition
    secUnlock.append(el('div', 'mono', typeof uc === 'string' ? uc : uc ? JSON.stringify(uc) : '--'))
    if (prop.patchPath) {
      secUnlock.append(el('div', 'sub', `补丁路径：${prop.patchPath}`))
    }
    if (prop.unlockNote) {
      secUnlock.append(el('div', 'sub', `巡检提示：${prop.unlockNote}`))
    }
    box.append(secUnlock)
  }

  const secHyp = el('div', 'drawer-sec')
  secHyp.append(el('div', 'k', '方案与假设'), el('div', undefined, prop.hypothesis || '（未填假设）'))
  if (prop.expectedImpact) {
    secHyp.append(el('div', 'sub', `预期收益：${prop.expectedImpact}`))
  }
  if (prop.parent) {
    secHyp.append(el('div', 'sub', `父节点：${prop.parent}`))
  }
  if (Array.isArray(prop.citedKnowledge) && prop.citedKnowledge.length > 0) {
    secHyp.append(
      el(
        'div',
        'sub',
        `引用知识卡：${prop.citedKnowledge.map((c) => `${c.sourceId}:${c.cardId}`).join('、')}`
      )
    )
  }
  box.append(secHyp, renderDrawerReviews(prop))

  return box
}
