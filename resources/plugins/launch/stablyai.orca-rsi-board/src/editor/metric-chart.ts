// Pure local SVG primary-metric step chart with bounding-box label anti-overlap.
import type { BoardData, BoardExperiment, BoardMainlineHistoryEntry } from '../protocol'

const SVG_NS = 'http://www.w3.org/2000/svg'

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

function fmtNum(val: number | null | undefined, unit?: string): string {
  if (typeof val !== 'number') {
    return '--'
  }
  const s = Number.isInteger(val) ? String(val) : Number(val.toFixed(2)).toString()
  return unit ? `${s} ${unit}` : s
}

type LabelBox = {
  x1: number
  y1: number
  x2: number
  y2: number
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1
}

function chooseNonOverlappingY(
  x: number,
  baseY: number,
  textWidth: number,
  anchor: 'start' | 'middle' | 'end',
  placed: LabelBox[],
  minY: number,
  maxY: number,
  preferredOffsets: number[]
): number {
  const x1 = anchor === 'start' ? x : anchor === 'end' ? x - textWidth : x - textWidth / 2
  const x2 = x1 + textWidth
  for (const dy of preferredOffsets) {
    const cy = Math.max(minY, Math.min(maxY, baseY + dy))
    const candidate: LabelBox = { x1: x1 - 3, y1: cy - 11, x2: x2 + 3, y2: cy + 3 }
    if (!placed.some((p) => boxesOverlap(p, candidate))) {
      placed.push(candidate)
      return cy
    }
  }
  const fallbackY = Math.max(minY, Math.min(maxY, baseY + preferredOffsets[0]))
  placed.push({ x1: x1 - 3, y1: fallbackY - 11, x2: x2 + 3, y2: fallbackY + 3 })
  return fallbackY
}

/** Render a task-agnostic primary metric step chart from mainline.history + experiments (pure SVG). */
export function buildMetricChartSvg(board: BoardData): SVGSVGElement | null {
  const pm = board.mainline?.primaryMetric
  const history = (board.mainline?.history ?? []).filter(
    (h): h is BoardMainlineHistoryEntry & { primaryValue: number } =>
      typeof h.primaryValue === 'number'
  )
  if (!pm || !pm.name || history.length === 0) {
    return null
  }

  const width = 940
  const height = 228
  const padL = 78
  const padR = 32
  const padT = 30
  const padB = 38
  const plotH = height - padT - padB

  const extraExps = (board.experiments ?? []).filter(
    (e): e is BoardExperiment & { primaryValue: number } =>
      typeof e.primaryValue === 'number' && !history.some((h) => h.experimentId === e.id)
  )

  const allVals: number[] = [
    ...history.map((h) => h.primaryValue),
    ...extraExps.map((e) => e.primaryValue)
  ]
  if (typeof pm.target === 'number') {
    allVals.push(pm.target)
  }

  const rawMin = Math.min(...allVals)
  const rawMax = Math.max(...allVals)
  const span = rawMax - rawMin || Math.max(1, Math.abs(rawMax) * 0.2)
  const minY = rawMin - span * 0.18
  const maxY = rawMax + span * 0.18

  const yOf = (val: number): number => padT + ((maxY - val) / (maxY - minY)) * plotH
  const innerL = padL + 24
  const innerR = width - padR - 24
  const innerW = Math.max(40, innerR - innerL)
  const totalSlots = Math.max(1, history.length - 1)
  const xOfIdx = (i: number): number =>
    innerL + (history.length === 1 ? innerW * 0.2 : (i / totalSlots) * innerW)

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: String(height),
    style: 'display:block;font-family:var(--orca-font-mono, ui-monospace, monospace)'
  })

  const unit = pm.unit ? ` ${pm.unit}` : ''
  const dirLabel = pm.direction === 'higher_is_better' ? '越高越好 ↑' : '越低越好 ↓'
  svg.append(
    svgEl(
      'text',
      { x: 8, y: 15, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 10.5 },
      `${pm.name}${unit}（${dirLabel}）`
    )
  )

  for (let i = 0; i <= 4; i += 1) {
    const val = minY + (i / 4) * (maxY - minY)
    const y = yOf(val)
    svg.append(
      svgEl('line', {
        x1: padL,
        y1: y,
        x2: width - padR,
        y2: y,
        stroke: 'var(--orca-border, #2f3540)',
        'stroke-opacity': 0.6
      }),
      svgEl(
        'text',
        {
          x: padL - 8,
          y: y + 3.5,
          fill: 'var(--orca-muted-foreground, #8b93a1)',
          'font-size': 10,
          'text-anchor': 'end'
        },
        val.toFixed(1)
      )
    )
  }

  if (typeof pm.target === 'number') {
    const ty = yOf(pm.target)
    svg.append(
      svgEl('line', {
        x1: padL,
        y1: ty,
        x2: width - padR,
        y2: ty,
        stroke: '#34d399',
        'stroke-width': 1.5,
        'stroke-dasharray': '5,4'
      }),
      svgEl(
        'text',
        { x: width - padR - 4, y: ty - 5, fill: '#34d399', 'font-size': 10, 'text-anchor': 'end' },
        `目标 ${pm.target}${unit}`
      )
    )
  }

  const pts = history.map((h, i) => ({ x: xOfIdx(i), y: yOf(h.primaryValue), h }))
  if (pts.length > 1) {
    let d = `M ${pts[0].x} ${pts[0].y}`
    for (let i = 1; i < pts.length; i += 1) {
      d += ` H ${pts[i].x} V ${pts[i].y}`
    }
    svg.append(svgEl('path', { d, fill: 'none', stroke: '#6aa9ff', 'stroke-width': 2.2 }))
  }

  const placedLabels: LabelBox[] = []
  const minLabelY = padT + 6
  const maxLabelY = height - padB + 12

  pts.forEach((pt, idx) => {
    const deltaStr =
      typeof pt.h.deltaPct === 'number' && pt.h.deltaPct !== 0
        ? ` (${pt.h.deltaPct > 0 ? '+' : ''}${pt.h.deltaPct}%)`
        : ''
    const anchor: 'start' | 'middle' | 'end' =
      idx === 0 ? 'start' : idx === pts.length - 1 ? 'end' : 'middle'
    const labelX = idx === 0 ? pt.x - 4 : idx === pts.length - 1 ? pt.x + 4 : pt.x
    const labelText = `${pt.h.version} ${fmtNum(pt.h.primaryValue, pm.unit)}${deltaStr}`
    const labelY = chooseNonOverlappingY(
      labelX,
      pt.y,
      labelText.length * 6.3,
      anchor,
      placedLabels,
      minLabelY,
      maxLabelY,
      [-12, -25, 18, 30]
    )
    svg.append(
      svgEl('circle', {
        cx: pt.x,
        cy: pt.y,
        r: 5,
        fill: '#6aa9ff',
        stroke: 'var(--orca-background, #15171c)',
        'stroke-width': 1.5
      }),
      svgEl(
        'text',
        {
          x: labelX,
          y: labelY,
          fill: 'var(--orca-foreground, #e6e8ec)',
          'font-size': 10.5,
          'font-weight': 600,
          'text-anchor': anchor
        },
        labelText
      ),
      svgEl(
        'text',
        {
          x: pt.x,
          y: height - 10,
          fill: 'var(--orca-muted-foreground, #8b93a1)',
          'font-size': 10,
          'text-anchor': 'middle'
        },
        pt.h.version
      )
    )
  })

  extraExps.forEach((exp, idx) => {
    const x = innerL + ((idx + 1) / (extraExps.length + 1)) * innerW
    const y = yOf(exp.primaryValue)
    const isInvalid = Boolean(exp.verdicts && !exp.verdicts.search_valid)
    const color = isInvalid ? '#f87171' : '#fbbf24'
    const labelText = `${exp.id} ${fmtNum(exp.primaryValue, pm.unit)}`
    const anchor: 'start' | 'middle' | 'end' = x > innerR - 90 ? 'end' : 'middle'
    const labelY = chooseNonOverlappingY(
      x,
      y,
      labelText.length * 5.8,
      anchor,
      placedLabels,
      minLabelY,
      maxLabelY,
      [16, -11, 28, -23]
    )
    const g = svgEl('g')
    g.append(
      svgEl('title', {}, `${exp.id} (${exp.kind}): ${fmtNum(exp.primaryValue, pm.unit)}`),
      svgEl('circle', {
        cx: x,
        cy: y,
        r: 4,
        fill: 'var(--orca-background, #15171c)',
        stroke: color,
        'stroke-width': 1.8
      }),
      svgEl(
        'text',
        { x, y: labelY, fill: color, 'font-size': 9.5, 'text-anchor': anchor },
        labelText
      )
    )
    svg.append(g)
  })

  return svg
}
