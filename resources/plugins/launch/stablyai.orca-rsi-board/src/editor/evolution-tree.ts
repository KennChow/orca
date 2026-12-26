// Mainline Config Evolution Tree (主线配置演化树) pure local SVG renderer.
import { getRootCauseLabel, getStatusMeta } from '../labels'
import type { BoardData, BoardMainlineHistoryEntry, BoardMetricSlot, BoardProposal } from '../protocol'

const SVG_NS = 'http://www.w3.org/2000/svg'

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
    board: BoardData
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
  const { board, prop, y, midY, nodeY, spineX, rowStartX, rowW, rowH } = params
  const st = getStatusMeta(prop.status, board)
  const isSelected = params.selectedProposalId === prop.id

  svg.append(
    svgEl('path', {
      d: `M ${spineX} ${nodeY + 6} L ${spineX} ${midY - 6} Q ${spineX} ${midY} ${spineX + 8} ${midY} L ${rowStartX} ${midY}`,
      fill: 'none',
      stroke: st.color,
      'stroke-width': prop.status === 'adopted' ? 1.8 : 1.3,
      ...(st.dashed ? { 'stroke-dasharray': '3,3' } : {}),
      'stroke-opacity': 0.85
    })
  )

  const g = svgEl('g', { style: params.onSelectProposal ? 'cursor:pointer' : '' })
  const rcText = prop.rootCause ? getRootCauseLabel(prop.rootCause, board) : ''
  g.append(
    svgEl(
      'title',
      {},
      `${prop.id} [${st.label}] ${prop.title}${rcText ? ` · 根因：${rcText}` : ''}${prop.rationale ? `\n${prop.rationale}` : ''}`
    )
  )
  g.append(
    svgEl('rect', {
      x: rowStartX,
      y,
      width: rowW,
      height: rowH,
      rx: 6,
      fill: isSelected ? 'rgba(106,169,255,0.16)' : `${st.color}14`,
      stroke: isSelected ? '#6aa9ff' : st.color,
      'stroke-width': isSelected ? 1.6 : 1,
      ...(st.dashed && !isSelected ? { 'stroke-dasharray': '4,3' } : {})
    }),
    svgEl(
      'text',
      {
        x: rowStartX + 9,
        y: midY + 4,
        fill: '#6aa9ff',
        'font-size': 10.5,
        'font-weight': 700,
        'font-family': 'var(--orca-font-mono, ui-monospace, monospace)'
      },
      prop.id
    )
  )

  let rightBadge = st.label
  if (prop.status === 'adopted' && prop.adoptedVersion) {
    rightBadge = `→ ${prop.adoptedVersion}`
  } else if (prop.status === 'dormant' && prop.unlockCandidate) {
    rightBadge = '★ 可重测'
  } else if (prop.rootCause) {
    rightBadge = getRootCauseLabel(prop.rootCause, board)
  }

  const badgeReserve = Math.min(130, rightBadge.length * 10 + 18)
  const titleAvailPx = Math.max(60, rowW - 56 - badgeReserve)
  const maxChars = Math.max(8, Math.floor(titleAvailPx / 10.5))
  g.append(
    svgEl(
      'text',
      {
        x: rowStartX + 52,
        y: midY + 4,
        fill: 'var(--orca-foreground, #e6e8ec)',
        'font-size': 11
      },
      truncateText(prop.title || '', maxChars)
    ),
    svgEl(
      'text',
      {
        x: rowStartX + rowW - 9,
        y: midY + 4,
        fill: st.color,
        'font-size': 10,
        'font-weight': 600,
        'text-anchor': 'end',
        'font-family': 'var(--orca-font-mono, ui-monospace, monospace)'
      },
      rightBadge
    )
  )

  if (params.onSelectProposal) {
    const handler = params.onSelectProposal
    g.addEventListener('click', () => handler(prop.id))
  }
  svg.append(g)
}

function renderUnlockArrows(
  svg: SVGSVGElement,
  layouts: BandLayout[],
  latestNodeY: number,
  bandX: number,
  bandW: number,
  rowStartX: number,
  rowW: number
): void {
  const railBaseX = bandX + bandW + 10
  let unlockIdx = 0
  for (const bLayout of layouts) {
    for (const item of bLayout.propPositions) {
      if (item.prop.status !== 'dormant' || !item.prop.unlockCandidate) {
        continue
      }
      const railX = railBaseX + unlockIdx * 10
      const startX = rowStartX + rowW
      const endX = bandX + bandW + 2
      svg.append(
        svgEl('path', {
          d: `M ${startX} ${item.midY} L ${railX} ${item.midY} L ${railX} ${latestNodeY} L ${endX} ${latestNodeY}`,
          fill: 'none',
          stroke: '#fbbf24',
          'stroke-width': 1.5,
          'stroke-dasharray': '4,3',
          'marker-end': 'url(#unlock-arrow-head)'
        }),
        svgEl(
          'text',
          {
            x: railX + 4,
            y: (item.midY + latestNodeY) / 2,
            fill: '#fbbf24',
            'font-size': 9.5,
            'font-weight': 600
          },
          `★ 可重测 ${item.prop.id}`
        )
      )
      unlockIdx += 1
    }
  }
}

/**
 * Render the mainline configuration evolution tree (主线配置演化树) using pure local SVG.
 */
export function buildEvolutionTreeSvg(
  board: BoardData,
  options: {
    width?: number
    selectedProposalId?: string | null
    onSelectProposal?: (proposalId: string) => void
  } = {}
): SVGSVGElement {
  const pm = board.mainline?.primaryMetric ?? null
  const proposals = Array.isArray(board.proposals) ? board.proposals : []
  const rawHistory = Array.isArray(board.mainline?.history) ? board.mainline.history : []
  const versions: BoardMainlineHistoryEntry[] =
    rawHistory.length > 0
      ? rawHistory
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

  const hasUnlockArrows = proposals.some((p) => p.status === 'dormant' && p.unlockCandidate)
  const width = options.width ?? 680
  const rightGutter = hasUnlockArrows ? 82 : 16
  const bandX = 12
  const bandW = width - bandX - rightGutter
  const spineX = bandX + 20
  const rowStartX = spineX + 30
  const rowW = Math.max(180, bandX + bandW - rowStartX - 12)
  const rowH = 28
  const rowGap = 7

  const { layouts, endY } = computeBandLayouts(versions, proposals, 34, rowH, rowGap, 12, 12)
  const totalHeight = Math.max(120, endY + 34)
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${totalHeight}`,
    width: '100%',
    height: String(totalHeight),
    style: 'display:block;font-family:var(--orca-font-sans, -apple-system, "PingFang SC", system-ui, sans-serif)'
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
        fill: 'rgba(255,255,255,0.02)',
        stroke: 'var(--orca-border, #2f3540)',
        'stroke-width': 1
      })
    )
  }

  if (layouts.length > 1) {
    svg.append(
      svgEl('line', {
        x1: spineX,
        y1: layouts[0].nodeY,
        x2: spineX,
        y2: layouts.at(-1).nodeY,
        stroke: '#6aa9ff',
        'stroke-width': 2.2
      })
    )
  }

  layouts.forEach((bLayout, bIdx) => {
    renderBandHeader(svg, bLayout, bIdx, bIdx === layouts.length - 1, spineX, pm)
    if (bLayout.propPositions.length === 0) {
      svg.append(
        svgEl(
          'text',
          { x: rowStartX, y: bLayout.y + 46, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 11 },
          '尚无基于该版本派生的提案'
        )
      )
      return
    }
    for (const item of bLayout.propPositions) {
      renderProposalRow(svg, {
        board,
        prop: item.prop,
        y: item.y,
        midY: item.midY,
        nodeY: bLayout.nodeY,
        spineX,
        rowStartX,
        rowW,
        rowH,
        selectedProposalId: options.selectedProposalId,
        onSelectProposal: options.onSelectProposal
      })
    }
  })

  if (hasUnlockArrows && layouts.length > 0) {
    renderUnlockArrows(svg, layouts, layouts.at(-1).nodeY, bandX, bandW, rowStartX, rowW)
  }

  const legendY = endY + 12
  svg.append(
    svgEl(
      'text',
      { x: bandX + 4, y: legendY, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 10.5 },
      '实线：已采纳或进行中  虚线：已拒绝、已挂起或修改中'
    ),
    svgEl(
      'text',
      { x: bandX + 4, y: legendY + 16, fill: '#fbbf24', 'font-size': 10.5 },
      '黄色虚线箭头：已满足恢复条件、可重测的挂起提案'
    )
  )
  return svg
}
