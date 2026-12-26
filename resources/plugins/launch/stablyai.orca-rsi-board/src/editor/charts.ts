// Pure local SVG chart generators for the wide-screen custom editor (zero network resources, zero eval).
import type { BoardData, BoardExperiment, BoardMainlineHistoryEntry, BoardTimelineItem } from '../protocol'

export { buildEvolutionTreeSvg } from './evolution-tree'

const SVG_NS = 'http://www.w3.org/2000/svg'

const CATEGORY_COLORS: Record<string, string> = {
  milestone: '#34d399',
  topic: '#a78bfa',
  proposal: '#60a5fa',
  review: '#2dd4bf',
  decision: '#a78bfa',
  job: '#f59e0b',
  measurement: '#38bdf8',
  audit: '#f472b6',
  knowledge: '#818cf8'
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

function parseMs(ts?: string): number | null {
  if (!ts) {
    return null
  }
  const ms = Date.parse(ts)
  return Number.isFinite(ms) ? ms : null
}

function formatShortTime(ms: number): string {
  const d = new Date(ms)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

/** Render a multi-lane swimlane timeline using pure SVG. */
export function buildTimelineSvg(board: BoardData): SVGSVGElement {
  const items: BoardTimelineItem[] = Array.isArray(board.timeline) ? board.timeline : []
  const lanes: string[] = []
  for (const ev of items) {
    const lane = (ev.lane || 'other').trim()
    if (!lanes.includes(lane)) {
      lanes.push(lane)
    }
  }
  if (lanes.length === 0) {
    lanes.push('coordinator')
  }

  const width = 920
  const leftPad = 128
  const rightPad = 24
  const topPad = 28
  const rowH = 34
  const height = topPad + lanes.length * rowH + 22
  const plotW = width - leftPad - rightPad

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: String(height),
    style: 'display:block;font-family:var(--orca-font-mono, ui-monospace, monospace)'
  })

  const times = items.map((ev) => parseMs(ev.startAt || ev.at)).filter((t): t is number => t !== null)
  const minT = times.length > 0 ? Math.min(...times) : 0
  const maxT = times.length > 0 ? Math.max(...times) : 0
  const useIndexAxis = items.length <= 1 || maxT - minT < 5000

  const xOf = (idx: number, ts?: string): number => {
    if (useIndexAxis) {
      const denom = Math.max(1, items.length - 1)
      return leftPad + (items.length <= 1 ? plotW * 0.1 : (idx / denom) * (plotW - 56))
    }
    const ms = parseMs(ts) ?? minT
    return leftPad + ((ms - minT) / (maxT - minT)) * (plotW - 56)
  }

  const tickCount = 5
  for (let i = 0; i <= tickCount; i += 1) {
    const x = leftPad + (i / tickCount) * (plotW - 56)
    svg.append(
      svgEl('line', {
        x1: x,
        y1: topPad - 6,
        x2: x,
        y2: height - 16,
        stroke: 'var(--orca-border, #2f3540)',
        'stroke-dasharray': '2,3'
      })
    )
    const tickLabel = useIndexAxis
      ? `#${Math.max(1, Math.round(1 + (i / tickCount) * Math.max(0, items.length - 1)))}`
      : formatShortTime(minT + (i / tickCount) * (maxT - minT))
    svg.append(
      svgEl(
        'text',
        { x, y: topPad - 10, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 10, 'text-anchor': 'middle' },
        tickLabel
      )
    )
  }

  lanes.forEach((lane, rowIdx) => {
    const y = topPad + rowIdx * rowH
    svg.append(
      svgEl('rect', {
        x: 0,
        y,
        width,
        height: rowH,
        fill: rowIdx % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'transparent'
      }),
      svgEl('line', {
        x1: 0,
        y1: y + rowH,
        x2: width,
        y2: y + rowH,
        stroke: 'var(--orca-border, #2f3540)',
        'stroke-opacity': 0.5
      }),
      svgEl(
        'text',
        { x: 10, y: y + rowH / 2 + 4, fill: 'var(--orca-foreground, #e6e8ec)', 'font-size': 11, 'font-weight': 600 },
        lane.slice(0, 16)
      )
    )
  })

  for (const h of board.mainline?.history ?? []) {
    let x: number | null = null
    if (useIndexAxis) {
      let idx = h.proposalId
        ? items.findIndex((ev) => ev.refId === h.proposalId && ev.category === 'decision')
        : -1
      if (idx < 0 && h.experimentId) {
        idx = items.findIndex((ev) => ev.refId === h.experimentId && ev.category === 'measurement')
      }
      if (idx < 0) {
        idx = items.findIndex((ev) => ev.refId === h.version)
      }
      if (idx >= 0) {
        x = xOf(idx, items[idx].at)
      }
    } else {
      const ms = parseMs(h.adoptedAt)
      if (ms !== null && ms >= minT && ms <= maxT) {
        x = leftPad + ((ms - minT) / (maxT - minT)) * (plotW - 56)
      }
    }
    if (x === null) {
      continue
    }
    svg.append(
      svgEl('line', {
        x1: x,
        y1: topPad,
        x2: x,
        y2: height - 16,
        stroke: '#34d399',
        'stroke-width': 1.2,
        'stroke-dasharray': '3,3',
        'stroke-opacity': 0.7
      }),
      svgEl(
        'text',
        { x, y: height - 4, fill: '#34d399', 'font-size': 10, 'font-weight': 700, 'text-anchor': 'middle' },
        h.version
      )
    )
  }

  const bars = items.map((ev, idx) => {
    const laneIdx = Math.max(0, lanes.indexOf((ev.lane || 'other').trim()))
    const x1 = xOf(idx, ev.startAt || ev.at)
    const x2 = ev.endAt && ev.endAt !== ev.startAt ? Math.max(x1 + 10, xOf(idx, ev.endAt)) : x1 + 14
    return { ev, laneIdx, x1, x2 }
  })

  const lastLabelRightByLane = new Map<number, number>()
  bars.forEach((bar, barIdx) => {
    const { ev, laneIdx, x1, x2 } = bar
    const yCenter = topPad + laneIdx * rowH + rowH / 2
    const color = CATEGORY_COLORS[ev.category || ''] || '#6aa9ff'

    const g = svgEl('g')
    g.append(
      svgEl('title', {}, `${ev.id} [${ev.lane}] ${ev.label} (${ev.at || ''})`),
      svgEl('rect', {
        x: x1,
        y: yCenter - 7,
        width: Math.max(10, x2 - x1),
        height: 14,
        rx: 4,
        fill: color,
        'fill-opacity': 0.85
      })
    )
    if (ev.refId) {
      const lastRight = lastLabelRightByLane.get(laneIdx) ?? -Infinity
      const labelX = x2 + 4
      const labelW = ev.refId.length * 6.2
      const nextSameLane = bars.find((b, j) => j > barIdx && b.laneIdx === laneIdx && b.x1 > x1)
      const fitsBeforeNextBar = !nextSameLane || labelX + labelW <= nextSameLane.x1 - 4
      if (labelX > lastRight + 4 && fitsBeforeNextBar && labelX + labelW <= width - 4) {
        g.append(
          svgEl(
            'text',
            { x: labelX, y: yCenter + 3.5, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 9.5 },
            ev.refId
          )
        )
        lastLabelRightByLane.set(laneIdx, labelX + labelW)
      }
    }
    svg.append(g)
  })

  return svg
}

type NumericHistoryEntry = BoardMainlineHistoryEntry & { primaryValue: number }
type NumericExperiment = BoardExperiment & { primaryValue: number }

function hasNumericHistoryValue(h: BoardMainlineHistoryEntry): h is NumericHistoryEntry {
  return typeof h.primaryValue === 'number'
}

function hasNumericExpValue(e: BoardExperiment): e is NumericExperiment {
  return typeof e.primaryValue === 'number'
}

/** Render a task-agnostic primary metric step chart from mainline.history + experiments (pure SVG). */
export function buildMetricChartSvg(board: BoardData): SVGSVGElement | null {
  const pm = board.mainline?.primaryMetric
  const history = (board.mainline?.history ?? []).filter(hasNumericHistoryValue)
  if (!pm || !pm.name || history.length === 0) {
    return null
  }

  const width = 920
  const height = 210
  const padL = 78
  const padR = 32
  const padT = 26
  const padB = 34
  const plotH = height - padT - padB

  const extraExps = (board.experiments ?? [])
    .filter(hasNumericExpValue)
    .filter((e) => !history.some((h) => h.experimentId === e.id))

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
  const minY = rawMin - span * 0.15
  const maxY = rawMax + span * 0.15

  const yOf = (val: number): number => padT + ((maxY - val) / (maxY - minY)) * plotH
  const innerL = padL + 24
  const innerR = width - padR - 24
  const innerW = Math.max(40, innerR - innerL)
  const totalSlots = Math.max(1, history.length - 1)
  const xOfIdx = (i: number): number => innerL + (history.length === 1 ? innerW * 0.2 : (i / totalSlots) * innerW)

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: String(height),
    style: 'display:block;font-family:var(--orca-font-mono, ui-monospace, monospace)'
  })

  for (let i = 0; i <= 4; i += 1) {
    const val = minY + (i / 4) * (maxY - minY)
    const y = yOf(val)
    svg.append(
      svgEl('line', { x1: padL, y1: y, x2: width - padR, y2: y, stroke: 'var(--orca-border, #2f3540)', 'stroke-opacity': 0.5 }),
      svgEl(
        'text',
        { x: padL - 8, y: y + 3.5, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 10, 'text-anchor': 'end' },
        val.toFixed(1)
      )
    )
  }

  const unit = pm.unit ? ` ${pm.unit}` : ''
  const dirLabel = pm.direction === 'higher_is_better' ? '越高越好 ↑' : '越低越好 ↓'
  svg.append(
    svgEl('text', { x: padL, y: 15, fill: 'var(--orca-foreground, #e6e8ec)', 'font-size': 11, 'font-weight': 600 }, `${pm.name}${unit} · ${dirLabel}`)
  )

  if (typeof pm.target === 'number') {
    const ty = yOf(pm.target)
    svg.append(
      svgEl('line', { x1: padL, y1: ty, x2: width - padR, y2: ty, stroke: '#34d399', 'stroke-width': 1.5, 'stroke-dasharray': '5,4' }),
      svgEl(
        'text',
        { x: width - padR - 4, y: ty - 5, fill: '#34d399', 'font-size': 10, 'text-anchor': 'end' },
        `目标 ${pm.target}${unit}`
      )
    )
  }

  const points = history.map((h, i) => ({ x: xOfIdx(i), y: yOf(h.primaryValue), h }))
  if (points.length > 1) {
    let d = `M ${points[0].x} ${points[0].y}`
    for (let i = 1; i < points.length; i += 1) {
      d += ` H ${points[i].x} V ${points[i].y}`
    }
    svg.append(svgEl('path', { d, fill: 'none', stroke: '#6aa9ff', 'stroke-width': 2.2 }))
  }

  points.forEach((pt, idx) => {
    const g = svgEl('g')
    g.append(
      svgEl('title', {}, `${pt.h.version}: ${pt.h.primaryValue}${unit} (${pt.h.proposalId || '基线'})`),
      svgEl('circle', {
        cx: pt.x,
        cy: pt.y,
        r: 5,
        fill: '#6aa9ff',
        stroke: 'var(--orca-background, #15171c)',
        'stroke-width': 1.5
      })
    )
    const labelAnchor = idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'
    g.append(
      svgEl(
        'text',
        { x: pt.x, y: pt.y - 10, fill: 'var(--orca-foreground, #e6e8ec)', 'font-size': 10, 'text-anchor': labelAnchor },
        `${pt.h.version} (${Number(pt.h.primaryValue.toFixed(2))})`
      ),
      svgEl(
        'text',
        { x: pt.x, y: height - 10, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 10, 'text-anchor': 'middle' },
        pt.h.version
      )
    )
    svg.append(g)
  })

  extraExps.forEach((exp, idx) => {
    const x = innerL + ((idx + 1) / (extraExps.length + 1)) * innerW
    const y = yOf(exp.primaryValue)
    const isInvalid = Boolean(exp.verdicts && !exp.verdicts.search_valid)
    const color = isInvalid ? '#f87171' : '#fbbf24'
    const g = svgEl('g')
    g.append(
      svgEl('title', {}, `${exp.id} [${exp.kind}]: ${exp.primaryValue}${unit} (${exp.status})`),
      svgEl('circle', { cx: x, cy: y, r: 4, fill: 'var(--orca-background, #15171c)', stroke: color, 'stroke-width': 1.8 }),
      svgEl('text', { x: x + 7, y: y - 5, fill: color, 'font-size': 9.5 }, `${exp.id} (${Number(exp.primaryValue.toFixed(2))})`)
    )
    svg.append(g)
  })

  return svg
}
