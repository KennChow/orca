// Mainline Config Evolution Tree (主线配置演化树) pure local SVG renderer.
import type { BoardData, BoardMainlineHistoryEntry, BoardMetricSlot, BoardProposal } from '../protocol'

const SVG_NS = 'http://www.w3.org/2000/svg'

const TREE_STATUS_STYLE: Record<string, { color: string; dashed: boolean; label: string }> = {
  adopted: { color: '#34d399', dashed: false, label: '已采纳' },
  discussing: { color: '#a78bfa', dashed: false, label: '讨论中' },
  queued: { color: '#38bdf8', dashed: false, label: '已入队' },
  implementing: { color: '#60a5fa', dashed: false, label: '实施中' },
  testing: { color: '#f59e0b', dashed: false, label: '上板中' },
  reviewing: { color: '#2dd4bf', dashed: false, label: '复核中' },
  rework: { color: '#fb923c', dashed: true, label: '返修中' },
  dormant: { color: '#fbbf24', dashed: true, label: '挂起' },
  closed_rejected: { color: '#f87171', dashed: true, label: '已拒绝' }
}

const TREE_ROOT_CAUSE_SHORT: Record<string, string> = {
  verified_gain: '实测净收益',
  physical_impossible: '物理不可行',
  constraint_violation: '违反约束',
  already_covered: '等价覆盖',
  impl_failed: '实现失败',
  masked_no_diff: '被遮蔽 · 挂起'
}

type BandLayout = {
  version: BoardMainlineHistoryEntry
  y: number
  h: number
  nodeY: number
  propPositions: { prop: BoardProposal; y: number; midY: number }[]
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  text?: string
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v))
  }
  if (text !== undefined) {
    el.textContent = text
  }
  return el
}

function fmtTreeNum(val: number | null | undefined, unit?: string): string {
  if (typeof val !== 'number') {
    return '--'
  }
  const s = Number.isInteger(val) ? String(val) : Number(val.toFixed(2)).toString()
  return unit ? `${s} ${unit}` : s
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text
  }
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`
}

function computeBandLayouts(
  versions: BoardMainlineHistoryEntry[],
  proposals: BoardProposal[],
  bandHeaderH: number,
  rowH: number,
  rowGap: number,
  bandPadB: number,
  bandGap: number
): { layouts: BandLayout[]; endY: number } {
  const versionSet = new Set(versions.map((v) => v.version))
  const fallbackVersion = versions[0].version
  const grouped = new Map<string, BoardProposal[]>()
  for (const v of versions) {
    grouped.set(v.version, [])
  }
  for (const p of proposals) {
    const parent =
      p.parentMainlineVersion && versionSet.has(p.parentMainlineVersion)
        ? p.parentMainlineVersion
        : fallbackVersion
    grouped.get(parent)?.push(p)
  }

  const layouts: BandLayout[] = []
  let curY = 10
  for (const v of versions) {
    const list = grouped.get(v.version) ?? []
    const contentH = list.length > 0 ? list.length * rowH + (list.length - 1) * rowGap : 22
    const h = bandHeaderH + contentH + bandPadB
    const nodeY = curY + 17
    const propPositions = list.map((prop, idx) => {
      const py = curY + bandHeaderH + idx * (rowH + rowGap)
      return { prop, y: py, midY: py + rowH / 2 }
    })
    layouts.push({ version: v, y: curY, h, nodeY, propPositions })
    curY += h + bandGap
  }
  return { layouts, endY: curY }
}

function renderBandHeader(
  svg: SVGSVGElement,
  bLayout: BandLayout,
  bIdx: number,
  isLatest: boolean,
  spineX: number,
  pm: BoardMetricSlot | null
): void {
  const { version: v, nodeY } = bLayout
  const unit = pm?.unit || ''
  svg.append(
    svgEl('circle', {
      cx: spineX,
      cy: nodeY,
      r: isLatest ? 6.5 : 5.5,
      fill: '#6aa9ff',
      stroke: isLatest ? 'rgba(106,169,255,0.35)' : 'var(--orca-background, #15171c)',
      'stroke-width': isLatest ? 3 : 1.5
    })
  )
  const valText = fmtTreeNum(v.primaryValue, unit)
  const isBase = bIdx === 0
  const deltaText = isBase
    ? '基线'
    : typeof v.deltaPct === 'number'
      ? `${v.deltaPct > 0 ? '+' : ''}${v.deltaPct}%`
      : ''
  const improved =
    !isBase &&
    typeof v.deltaPct === 'number' &&
    (pm?.direction === 'higher_is_better' ? v.deltaPct > 0 : v.deltaPct < 0)

  svg.append(
    svgEl(
      'text',
      {
        x: spineX + 14,
        y: nodeY + 4,
        fill: 'var(--orca-foreground, #e6e8ec)',
        'font-size': 12,
        'font-weight': 700,
        'font-family': 'var(--orca-font-mono, ui-monospace, monospace)'
      },
      v.version
    ),
    svgEl(
      'text',
      {
        x: spineX + 44,
        y: nodeY + 4,
        fill: 'var(--orca-foreground, #e6e8ec)',
        'font-size': 11.5,
        'font-family': 'var(--orca-font-mono, ui-monospace, monospace)'
      },
      valText
    )
  )
  if (deltaText) {
    svg.append(
      svgEl(
        'text',
        {
          x: spineX + 44 + valText.length * 7.2 + 8,
          y: nodeY + 4,
          fill: isBase ? 'var(--orca-muted-foreground, #8b93a1)' : improved ? '#34d399' : '#f87171',
          'font-size': 11,
          'font-weight': 600,
          'font-family': 'var(--orca-font-mono, ui-monospace, monospace)'
        },
        deltaText
      )
    )
  }
}

function renderProposalRow(
  svg: SVGSVGElement,
  params: {
    prop: BoardProposal
    y: number
    midY: number
    nodeY: number
    spineX: number
    rowStartX: number
    rowW: number
    rowH: number
    selectedProposalId?: string | null
    onSelectProposal?: (id: string) => void
  }
): void {
  const { prop, y, midY, nodeY, spineX, rowStartX, rowW, rowH } = params
  const st = TREE_STATUS_STYLE[prop.status] || { color: '#8b93a1', dashed: false, label: prop.status }
  const isSelected = params.selectedProposalId === prop.id

  svg.append(
    svgEl('path', {
      d: `M ${spineX} ${nodeY + 5} C ${spineX} ${midY}, ${spineX + 12} ${midY}, ${rowStartX} ${midY}`,
      fill: 'none',
      stroke: st.color,
      'stroke-width': isSelected ? 2 : 1.4,
      ...(st.dashed ? { 'stroke-dasharray': '4,3' } : {})
    })
  )

  const g = svgEl('g', { style: params.onSelectProposal ? 'cursor:pointer' : '' })
  g.append(
    svgEl(
      'title',
      {},
      `${prop.id} [${prop.status}] ${prop.title}${prop.rationale ? `\n依据：${prop.rationale}` : ''}`
    ),
    svgEl('rect', {
      x: rowStartX,
      y,
      width: rowW,
      height: rowH,
      rx: 5,
      fill: isSelected ? 'rgba(106,169,255,0.14)' : 'var(--orca-card, #1b1e24)',
      stroke: isSelected ? '#6aa9ff' : `${st.color}66`,
      'stroke-width': isSelected ? 1.5 : 1
    }),
    svgEl(
      'text',
      {
        x: rowStartX + 8,
        y: midY + 3.5,
        fill: st.color,
        'font-size': 10.5,
        'font-weight': 700,
        'font-family': 'var(--orca-font-mono, ui-monospace, monospace)'
      },
      prop.id
    )
  )

  let outcomeText = st.label
  if (prop.status === 'adopted' && prop.adoptedVersion) {
    outcomeText = `→ ${prop.adoptedVersion}`
  } else if (prop.rootCause && TREE_ROOT_CAUSE_SHORT[prop.rootCause]) {
    outcomeText = TREE_ROOT_CAUSE_SHORT[prop.rootCause]
  }
  const outcomeW = Math.min(115, outcomeText.length * 10 + 8)
  const availTitlePx = Math.max(60, rowW - 56 - outcomeW - 12)
  const maxChars = Math.max(6, Math.floor(availTitlePx / 10.5))

  g.append(
    svgEl(
      'text',
      { x: rowStartX + 52, y: midY + 3.5, fill: 'var(--orca-foreground, #e6e8ec)', 'font-size': 11 },
      truncateText(prop.title, maxChars)
    ),
    svgEl(
      'text',
      {
        x: rowStartX + rowW - 8,
        y: midY + 3.5,
        fill: st.color,
        'font-size': 10.5,
        'font-weight': 600,
        'text-anchor': 'end'
      },
      outcomeText
    )
  )
  const selectFn = params.onSelectProposal
  if (selectFn) {
    g.addEventListener('click', () => selectFn(prop.id))
  }
  svg.append(g)
}

export function buildEvolutionTreeSvg(
  board: BoardData,
  options: { width?: number; selectedProposalId?: string | null; onSelectProposal?: (id: string) => void } = {}
): SVGSVGElement {
  const width = options.width ?? 460
  const pm = board.mainline?.primaryMetric ?? null
  const proposals = Array.isArray(board.proposals) ? board.proposals : []
  const history = Array.isArray(board.mainline?.history) ? [...board.mainline.history] : []
  const versions: BoardMainlineHistoryEntry[] =
    history.length > 0
      ? history
      : [
          {
            version: board.mainline?.version || 'V0',
            proposalId: null,
            experimentId: null,
            commitSha: board.mainline?.commitSha ?? null,
            configurationSha256: board.mainline?.configurationSha256 ?? null,
            primaryValue: pm?.value ?? null,
            deltaPct: 0,
            adoptedAt: board.updatedAt || ''
          }
        ]

  const hasUnlock = proposals.some((p) => p.status === 'dormant' && p.unlockCandidate)
  const padX = 12
  const bandX = padX
  const bandW = width - padX * 2 - (hasUnlock ? 26 : 6)
  const spineX = bandX + 20
  const rowStartX = spineX + 32
  const rowW = Math.max(180, bandX + bandW - rowStartX - 10)
  const rowH = 26
  const bandHeaderH = 30

  const { layouts, endY } = computeBandLayouts(versions, proposals, bandHeaderH, rowH, 7, 12, 12)
  const legendY = endY + 10
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${legendY + 26}`,
    width: '100%',
    height: String(legendY + 26),
    style: 'display:block;font-family:var(--orca-font-sans, -apple-system, "PingFang SC", sans-serif)'
  })

  const defs = svgEl('defs')
  const marker = svgEl('marker', {
    id: 'unlock-arrow-head',
    viewBox: '0 0 10 10',
    refX: 8,
    refY: 5,
    markerWidth: 6,
    markerHeight: 6,
    orient: 'auto-start-reverse'
  })
  marker.append(svgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: '#fbbf24' }))
  defs.append(marker)
  svg.append(defs)

  for (const bLayout of layouts) {
    svg.append(
      svgEl('rect', {
        x: bandX,
        y: bLayout.y,
        width: bandW,
        height: bLayout.h,
        rx: 8,
        fill: 'rgba(255,255,255,0.025)',
        stroke: 'var(--orca-border, #2f3540)',
        'stroke-width': 1
      })
    )
  }

  const lastLayout = layouts.at(-1)
  if (layouts.length > 1 && lastLayout) {
    svg.append(
      svgEl('line', {
        x1: spineX,
        y1: layouts[0].nodeY,
        x2: spineX,
        y2: lastLayout.nodeY,
        stroke: '#6aa9ff',
        'stroke-width': 2.2
      })
    )
  }

  const unlockSources: { prop: BoardProposal; x: number; y: number }[] = []
  layouts.forEach((bLayout, bIdx) => {
    renderBandHeader(svg, bLayout, bIdx, bIdx === layouts.length - 1, spineX, pm)
    if (bLayout.propPositions.length === 0) {
      svg.append(
        svgEl(
          'text',
          { x: rowStartX, y: bLayout.y + bandHeaderH + 13, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 11 },
          '尚无基于该版本派生的提案'
        )
      )
    }
    for (const { prop, y, midY } of bLayout.propPositions) {
      renderProposalRow(svg, {
        prop,
        y,
        midY,
        nodeY: bLayout.nodeY,
        spineX,
        rowStartX,
        rowW,
        rowH,
        selectedProposalId: options.selectedProposalId,
        onSelectProposal: options.onSelectProposal
      })
      if (prop.status === 'dormant' && prop.unlockCandidate) {
        unlockSources.push({ prop, x: rowStartX + rowW, y: midY })
      }
    }
  })

  if (unlockSources.length > 0 && lastLayout) {
    const targetY = lastLayout.nodeY + 6
    const targetX = bandX + bandW
    unlockSources.forEach((src, idx) => {
      const ctrlX = targetX + 18 + idx * 6
      svg.append(
        svgEl('path', {
          d: `M ${src.x} ${src.y} C ${ctrlX} ${src.y}, ${ctrlX} ${targetY}, ${targetX - 2} ${targetY}`,
          fill: 'none',
          stroke: '#fbbf24',
          'stroke-width': 1.5,
          'stroke-dasharray': '4,3',
          'marker-end': 'url(#unlock-arrow-head)'
        }),
        svgEl(
          'text',
          {
            x: targetX - 6,
            y: lastLayout.nodeY + 4,
            fill: '#fbbf24',
            'font-size': 10,
            'font-weight': 700,
            'text-anchor': 'end'
          },
          `★ 可解锁 ${src.prop.id}`
        )
      )
    })
  }

  svg.append(
    svgEl(
      'text',
      { x: bandX, y: legendY + 4, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 10 },
      '实线：采纳或在途   虚线：拒绝、挂起、返修'
    ),
    svgEl(
      'text',
      { x: bandX, y: legendY + 19, fill: '#fbbf24', 'font-size': 10 },
      '黄色虚线箭头：dormant 提案的重激活候选'
    )
  )

  return svg
}
