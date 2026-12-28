// Pure local SVG swimlane timeline generator (zero network resources, zero eval).
import type { BoardData, BoardTimelineItem } from '../protocol'
export { buildEvolutionTreeSvg } from './evolution-tree'
export { buildMetricChartSvg } from './metric-chart'

const SVG_NS = 'http://www.w3.org/2000/svg'

const CATEGORY_COLORS: Record<string, string> = {
  milestone: '#34d399',
  topic: '#a78bfa',
  proposal: '#60a5fa',
  review: '#2dd4bf',
  decision: '#a78bfa',
  job: '#f59e0b',
  measurement: '#38bdf8',
  audit: '#f472b6'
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

function renderTimelineAxes(
  svg: SVGSVGElement,
  params: {
    leftPad: number
    plotW: number
    topPad: number
    height: number
    useIndexAxis: boolean
    itemCount: number
    minT: number
    maxT: number
  }
): void {
  const { leftPad, plotW, topPad, height, useIndexAxis, itemCount, minT, maxT } = params
  const tickCount = 5
  for (let i = 0; i <= tickCount; i += 1) {
    const x = leftPad + (i / tickCount) * (plotW - 56)
    const tickLabel = useIndexAxis
      ? `#${Math.max(1, Math.round((i / tickCount) * Math.max(1, itemCount)))}`
      : formatShortTime(minT + (i / tickCount) * (maxT - minT))
    svg.append(
      svgEl('line', {
        x1: x,
        y1: topPad - 6,
        x2: x,
        y2: height - 24,
        stroke: 'var(--orca-border, #2f3540)',
        'stroke-dasharray': '2,4',
        'stroke-opacity': 0.5
      }),
      svgEl(
        'text',
        {
          x,
          y: 16,
          fill: 'var(--orca-muted-foreground, #8b93a1)',
          'font-size': 10,
          'text-anchor': 'middle'
        },
        tickLabel
      )
    )
  }
}

/** Render a multi-swimlane activity timeline with mainline adoption markers (pure SVG). */
export function buildTimelineSvg(board: BoardData): SVGSVGElement {
  const items: BoardTimelineItem[] = Array.isArray(board.timeline) ? board.timeline : []
  const lanes: string[] = []
  for (const item of items) {
    const lane = item.lane || 'unknown'
    if (!lanes.includes(lane)) {
      lanes.push(lane)
    }
  }
  if (lanes.length === 0) {
    lanes.push('coordinator')
  }

  const width = 940
  const leftPad = 158
  const rightPad = 24
  const topPad = 28
  const rowH = 32
  const bottomPad = 32
  const height = topPad + lanes.length * rowH + bottomPad
  const plotW = width - leftPad - rightPad

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: String(height),
    style: 'display:block;font-family:var(--orca-font-mono, ui-monospace, monospace)'
  })

  if (items.length === 0) {
    svg.append(
      svgEl(
        'text',
        { x: width / 2, y: height / 2, 'text-anchor': 'middle', fill: '#8b93a1', 'font-size': 12 },
        '暂无时间线事件'
      )
    )
    return svg
  }

  const timestamps = items
    .map((ev) => parseMs(ev.startAt || ev.at))
    .filter((t): t is number => t !== null)
  const history = Array.isArray(board.mainline?.history) ? board.mainline.history : []
  for (const h of history) {
    const ms = parseMs(h.adoptedAt)
    if (ms !== null) {
      timestamps.push(ms)
    }
  }

  const minT = timestamps.length > 0 ? Math.min(...timestamps) : 0
  const maxT = timestamps.length > 0 ? Math.max(...timestamps) : 1
  const useIndexAxis = timestamps.length < 2 || maxT - minT < 1000
  const xForMs = (ms: number | null, idx: number): number => {
    if (useIndexAxis || ms === null) {
      return leftPad + (idx / Math.max(1, items.length)) * (plotW - 56)
    }
    return leftPad + ((ms - minT) / (maxT - minT)) * (plotW - 56)
  }

  lanes.forEach((lane, i) => {
    const y = topPad + i * rowH
    svg.append(
      svgEl('rect', {
        x: 0,
        y,
        width,
        height: rowH,
        fill: 'var(--orca-foreground, #ffffff)',
        'fill-opacity': i % 2 === 1 ? 0.028 : 0.008
      })
    )
    svg.append(
      svgEl('line', {
        x1: leftPad,
        y1: y + rowH,
        x2: width - rightPad,
        y2: y + rowH,
        stroke: 'var(--orca-border, #2f3540)',
        'stroke-opacity': 0.55
      }),
      svgEl(
        'text',
        {
          x: 10,
          y: y + rowH / 2 + 4,
          fill: 'var(--orca-foreground, #d6dae3)',
          'font-size': 11,
          'font-weight': 600
        },
        lane.length > 22 ? `${lane.slice(0, 21)}…` : lane
      )
    )
  })

  renderTimelineAxes(svg, {
    leftPad,
    plotW,
    topPad,
    height,
    useIndexAxis,
    itemCount: items.length,
    minT,
    maxT
  })

  history.forEach((h, idx) => {
    const ms = parseMs(h.adoptedAt)
    const x = xForMs(ms, idx)
    svg.append(
      svgEl('line', {
        x1: x,
        y1: topPad - 4,
        x2: x,
        y2: height - 22,
        stroke: '#34d399',
        'stroke-width': 1.2,
        'stroke-dasharray': '3,3',
        'stroke-opacity': 0.75
      }),
      svgEl(
        'text',
        {
          x,
          y: height - 8,
          fill: '#34d399',
          'font-size': 10,
          'font-weight': 700,
          'text-anchor': 'middle'
        },
        h.version
      )
    )
  })

  // Two-pass rendering: draw ALL event bars first, then foreground labels that do not collide with any bar or prior label
  const barLayer = svgEl('g')
  const labelLayer = svgEl('g')
  const placedBoxes: { laneIdx: number; x1: number; x2: number; y: number; refId?: string }[] = []

  items.forEach((ev, idx) => {
    const laneIdx = Math.max(0, lanes.indexOf(ev.lane || 'unknown'))
    const startMs = parseMs(ev.startAt || ev.at)
    const endMs = parseMs(ev.endAt || ev.at)
    const x1 = xForMs(startMs, idx)
    let w = 14
    if (!useIndexAxis && startMs !== null && endMs !== null && endMs > startMs) {
      w = Math.max(14, xForMs(endMs, idx) - x1)
    } else if (ev.category === 'job') {
      const next = items.slice(idx + 1).find((n) => n.refId && n.refId === ev.refId)
      const nextMs = next ? parseMs(next.at) : null
      if (!useIndexAxis && nextMs !== null && startMs !== null && nextMs > startMs) {
        w = Math.max(16, xForMs(nextMs, idx + 1) - x1)
      }
    }
    const clampedW = Math.max(6, Math.min(w, width - rightPad - x1))
    const y = topPad + laneIdx * rowH + 7
    const color = CATEGORY_COLORS[ev.category || ''] || '#6aa9ff'
    const g = svgEl('g')
    g.append(
      svgEl('title', {}, `${ev.id} [${ev.lane}] ${ev.label}\n${ev.at}`),
      svgEl('rect', {
        x: x1,
        y,
        width: clampedW,
        height: rowH - 14,
        rx: 4,
        fill: color,
        'fill-opacity': 0.86
      })
    )
    barLayer.append(g)
    placedBoxes.push({ laneIdx, x1, x2: x1 + clampedW, y, refId: ev.refId })
  })

  const lastLabelRightByLane = new Map<number, number>()
  for (const box of placedBoxes) {
    if (!box.refId) {
      continue
    }
    const labelX = box.x2 + 4
    const labelW = box.refId.length * 6 + 6
    const prevRight = lastLabelRightByLane.get(box.laneIdx) ?? -Infinity
    const overlapsLaterBar = placedBoxes.some(
      (other) =>
        other !== box &&
        other.laneIdx === box.laneIdx &&
        other.x1 < labelX + labelW &&
        other.x2 > labelX - 2
    )
    if (!overlapsLaterBar && labelX >= prevRight + 4 && labelX + labelW <= width - rightPad + 8) {
      labelLayer.append(
        svgEl(
          'text',
          {
            x: labelX,
            y: box.y + (rowH - 14) / 2 + 3.5,
            fill: 'var(--orca-foreground, #c9d1de)',
            'fill-opacity': 0.82,
            'font-size': 9.5
          },
          box.refId
        )
      )
      lastLabelRightByLane.set(box.laneIdx, labelX + labelW)
    }
  }
  svg.append(barLayer, labelLayer)

  return svg
}
