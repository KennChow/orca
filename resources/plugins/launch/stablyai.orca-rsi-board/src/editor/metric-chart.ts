// Pure local SVG primary-metric step chart on a unified chronological X-axis.
// Mainline versions, candidate/retest points, and failed runs share the same timestamp axis so
// later experiments (e.g. post-V3 retests) always appear strictly to the right of earlier versions.
import type { BoardData, BoardExperiment, BoardMainlineHistoryEntry } from '../protocol'
import { evaluateMainlineQualification } from './qualification'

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

function parseMs(ts?: string | null): number | null {
  if (!ts) {
    return null
  }
  const ms = Date.parse(ts)
  return Number.isFinite(ms) ? ms : null
}

function formatClock(ms: number): string {
  const d = new Date(ms)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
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

function estimateLabelWidth(text: string, fontSize: number): number {
  let w = 8
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    w += code > 0x7f ? fontSize * 1.05 : fontSize * 0.65
  }
  return w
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

type UnifiedEvent =
  | { kind: 'mainline'; tsMs: number | null; order: number; h: BoardMainlineHistoryEntry & { primaryValue: number } }
  | { kind: 'exp'; tsMs: number | null; order: number; exp: BoardExperiment & { primaryValue: number } }
  | { kind: 'failed'; tsMs: number | null; order: number; exp: BoardExperiment }

function resolveExperimentTimestamp(exp: BoardExperiment, board: BoardData): number | null {
  const direct = parseMs(exp.finishedAt) ?? parseMs(exp.updatedAt) ?? parseMs(exp.startedAt)
  if (direct !== null) {
    return direct
  }
  const tl = (board.timeline ?? []).filter((t) => t.refId === exp.id)
  const last = tl.at(-1)
  return parseMs(last?.at)
}

type ChartGeom = {
  width: number
  height: number
  padL: number
  padR: number
  padT: number
  padB: number
  innerL: number
  innerR: number
  innerW: number
  minY: number
  maxY: number
  minT: number
  maxT: number
  useTimeAxis: boolean
  yOf: (val: number) => number
  xOf: (ev: UnifiedEvent, sortedIdx: number) => number
}

function renderChartChrome(
  svg: SVGSVGElement,
  board: BoardData,
  pm: NonNullable<NonNullable<BoardData['mainline']>['primaryMetric']>,
  g: ChartGeom
): void {
  const unit = pm.unit ? ` ${pm.unit}` : ''
  const dirLabel = pm.direction === 'higher_is_better' ? '越高越好 ↑' : '越低越好 ↓'
  let headerText = `${pm.name}${unit}（${dirLabel}，统一时间轴）`
  if (typeof pm.target === 'number' && typeof pm.value === 'number') {
    const rawGap = pm.direction === 'higher_is_better' ? pm.target - pm.value : pm.value - pm.target
    const qual = evaluateMainlineQualification(board, Number(rawGap.toFixed(2)), null)
    const statusDesc = qual.targetStatusText || (rawGap > 0 ? `距目标还差 ${fmtNum(rawGap, pm.unit)}` : '未达标')
    headerText += ` · 目标 ${fmtNum(pm.target, pm.unit)}（${statusDesc}）`
  } else if (typeof pm.target === 'number') {
    headerText += ` · 目标 ${fmtNum(pm.target, pm.unit)}`
  }
  svg.append(
    svgEl('text', { x: 8, y: 15, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 10.5 }, headerText)
  )

  for (let i = 0; i <= 4; i += 1) {
    const val = g.minY + (i / 4) * (g.maxY - g.minY)
    const y = g.yOf(val)
    svg.append(
      svgEl('line', {
        x1: g.padL,
        y1: y,
        x2: g.width - g.padR,
        y2: y,
        stroke: 'var(--orca-border, #2f3540)',
        'stroke-opacity': 0.55
      }),
      svgEl(
        'text',
        { x: g.padL - 8, y: y + 3.5, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 10, 'text-anchor': 'end' },
        val.toFixed(1)
      )
    )
  }

  if (typeof pm.target === 'number' && pm.target >= g.minY && pm.target <= g.maxY) {
    const ty = g.yOf(pm.target)
    svg.append(
      svgEl('line', {
        x1: g.padL,
        y1: ty,
        x2: g.width - g.padR,
        y2: ty,
        stroke: '#34d399',
        'stroke-width': 1.5,
        'stroke-dasharray': '5,4'
      }),
      svgEl(
        'text',
        { x: g.width - g.padR - 4, y: ty - 5, fill: '#34d399', 'font-size': 10, 'text-anchor': 'end' },
        `目标 ${fmtNum(pm.target, pm.unit)}`
      )
    )
  }

  if (g.useTimeAxis) {
    for (let i = 0; i <= 4; i += 1) {
      const tx = g.innerL + (i / 4) * g.innerW
      const tMs = g.minT + (i / 4) * (g.maxT - g.minT)
      svg.append(
        svgEl(
          'text',
          {
            x: tx,
            y: g.height - 8,
            fill: 'var(--orca-muted-foreground, #8b93a1)',
            'font-size': 9.5,
            'text-anchor': i === 0 ? 'start' : i === 4 ? 'end' : 'middle'
          },
          formatClock(tMs)
        )
      )
    }
  }
}

function renderMainlineSeries(
  svg: SVGSVGElement,
  unified: UnifiedEvent[],
  pm: NonNullable<NonNullable<BoardData['mainline']>['primaryMetric']>,
  g: ChartGeom,
  placedLabels: LabelBox[]
): void {
  const mainlinePts = unified
    .map((ev, idx) => ({ ev, idx, x: g.xOf(ev, idx) }))
    .filter((p): p is { ev: Extract<UnifiedEvent, { kind: 'mainline' }>; idx: number; x: number } => p.ev.kind === 'mainline')

  if (mainlinePts.length > 0) {
    let d = `M ${mainlinePts[0].x} ${g.yOf(mainlinePts[0].ev.h.primaryValue)}`
    for (let i = 1; i < mainlinePts.length; i += 1) {
      d += ` H ${mainlinePts[i].x} V ${g.yOf(mainlinePts[i].ev.h.primaryValue)}`
    }
    svg.append(svgEl('path', { d, fill: 'none', stroke: '#6aa9ff', 'stroke-width': 2.2 }))

    const lastMl = mainlinePts.at(-1)
    if (lastMl && g.innerR - lastMl.x > 14) {
      const ly = g.yOf(lastMl.ev.h.primaryValue)
      svg.append(
        svgEl('line', {
          x1: lastMl.x,
          y1: ly,
          x2: g.innerR,
          y2: ly,
          stroke: '#6aa9ff',
          'stroke-width': 1.4,
          'stroke-dasharray': '4,4',
          'stroke-opacity': 0.7
        })
      )
    }
  }

  const minLabelY = g.padT + 8
  const maxLabelY = g.height - g.padB + 4
  mainlinePts.forEach((pt, idx) => {
    const h = pt.ev.h
    const py = g.yOf(h.primaryValue)
    const deltaStr =
      typeof h.deltaPct === 'number' && h.deltaPct !== 0
        ? ` (${h.deltaPct > 0 ? '+' : ''}${h.deltaPct}%)`
        : ''
    const anchor: 'start' | 'middle' | 'end' =
      pt.x < g.innerL + 70 ? 'start' : pt.x > g.innerR - 95 ? 'end' : 'middle'
    const labelText = `${h.version} ${fmtNum(h.primaryValue, pm.unit)}${deltaStr}`
    const labelY = chooseNonOverlappingY(
      pt.x,
      py,
      estimateLabelWidth(labelText, 11),
      anchor,
      placedLabels,
      minLabelY,
      maxLabelY,
      [-12, -26, 18, 32]
    )
    const grp = svgEl('g')
    grp.append(
      svgEl('title', {}, `${h.version}（合入于 ${h.adoptedAt || '--'}）：${fmtNum(h.primaryValue, pm.unit)}${deltaStr}`),
      svgEl('circle', { cx: pt.x, cy: py, r: 5, fill: '#6aa9ff', stroke: 'var(--orca-background, #15171c)', 'stroke-width': 1.5 }),
      svgEl('text', { x: pt.x, y: labelY, fill: 'var(--orca-foreground, #e6e8ec)', 'font-size': 10.5, 'font-weight': 600, 'text-anchor': anchor }, labelText)
    )
    if (!g.useTimeAxis) {
      grp.append(
        svgEl('text', { x: pt.x, y: g.height - 10, fill: 'var(--orca-muted-foreground, #8b93a1)', 'font-size': 10, 'text-anchor': idx === 0 ? 'start' : 'middle' }, h.version)
      )
    }
    svg.append(grp)
  })

  // Register horizontal mainline step segments as soft clearance zones so candidate/retest labels stay cleanly away from the blue line
  for (let i = 0; i < mainlinePts.length; i += 1) {
    const py = g.yOf(mainlinePts[i].ev.h.primaryValue)
    const segX1 = mainlinePts[i].x
    const segX2 = i + 1 < mainlinePts.length ? mainlinePts[i + 1].x : g.innerR
    if (segX2 > segX1) {
      placedLabels.push({ x1: segX1, y1: py - 5, x2: segX2, y2: py + 5 })
    }
  }
}

function renderExtraAndFailedSeries(
  svg: SVGSVGElement,
  unified: UnifiedEvent[],
  pm: NonNullable<NonNullable<BoardData['mainline']>['primaryMetric']>,
  g: ChartGeom,
  placedLabels: LabelBox[]
): void {
  const minLabelY = g.padT + 8
  const maxLabelY = g.height - g.padB + 4
  unified.forEach((ev, idx) => {
    if (ev.kind === 'exp') {
      const x = g.xOf(ev, idx)
      const y = g.yOf(ev.exp.primaryValue)
      const isInvalid = Boolean(ev.exp.verdicts && !ev.exp.verdicts.search_valid)
      const isRetest = ev.exp.kind === 'independent_retest'
      const color = isInvalid ? '#f87171' : isRetest ? '#2dd4bf' : '#fbbf24'
      const kindShort = isRetest ? '复测' : '自测'
      const labelText = `${ev.exp.id}(${kindShort}) ${fmtNum(ev.exp.primaryValue)}`
      const anchor: 'start' | 'middle' | 'end' =
        x < g.innerL + 70 ? 'start' : x > g.innerR - 95 ? 'end' : 'middle'
      const labelY = chooseNonOverlappingY(
        x,
        y,
        estimateLabelWidth(labelText, 10),
        anchor,
        placedLabels,
        minLabelY,
        maxLabelY,
        [16, -13, 30, -26, 42, -38]
      )
      const grp = svgEl('g')
      grp.append(
        svgEl('title', {}, `${ev.exp.id}（${kindShort} · ${ev.exp.finishedAt || ev.exp.updatedAt || '--'}）：${fmtNum(ev.exp.primaryValue, pm.unit)}`),
        svgEl('circle', { cx: x, cy: y, r: 4, fill: 'var(--orca-background, #15171c)', stroke: color, 'stroke-width': 1.8 }),
        svgEl('text', { x, y: labelY, fill: color, 'font-size': 9.5, 'text-anchor': anchor }, labelText)
      )
      svg.append(grp)
    } else if (ev.kind === 'failed') {
      const x = g.xOf(ev, idx)
      const fy = g.height - g.padB - 6
      const grp = svgEl('g')
      grp.append(
        svgEl('title', {}, `${ev.exp.id} 启动/校验失败（${ev.exp.summary || ev.exp.status}）`),
        svgEl('text', { x, y: fy, fill: '#f87171', 'font-size': 11, 'font-weight': 700, 'text-anchor': 'middle' }, '×'),
        svgEl('text', { x, y: fy + 11, fill: '#f87171', 'font-size': 8.5, 'text-anchor': 'middle' }, `${ev.exp.id} 失败`)
      )
      svg.append(grp)
    }
  })
}

/** Render a task-agnostic primary metric step chart on a unified chronological X-axis (pure SVG). */
export function buildMetricChartSvg(board: BoardData): SVGSVGElement | null {
  const pm = board.mainline?.primaryMetric
  const history = (board.mainline?.history ?? []).filter(
    (h): h is BoardMainlineHistoryEntry & { primaryValue: number } =>
      typeof h.primaryValue === 'number'
  )
  const extraExps = (board.experiments ?? []).filter(
    (e): e is BoardExperiment & { primaryValue: number } =>
      !e.staleContract &&
      typeof e.primaryValue === 'number' &&
      !history.some((h) => h.experimentId === e.id)
  )
  const failedExps = (board.experiments ?? []).filter(
    (e) =>
      !e.staleContract &&
      typeof e.primaryValue !== 'number' &&
      (e.status === 'failed' || e.status === 'invalid' || Boolean(e.verdicts && !e.verdicts.search_valid))
  )

  if (!pm || !pm.name || (history.length === 0 && extraExps.length === 0)) {
    return null
  }

  const unified: UnifiedEvent[] = []
  let seqOrder = 0
  for (const h of history) {
    unified.push({ kind: 'mainline', tsMs: parseMs(h.adoptedAt), order: seqOrder++, h })
  }
  for (const exp of extraExps) {
    unified.push({ kind: 'exp', tsMs: resolveExperimentTimestamp(exp, board), order: seqOrder++, exp })
  }
  for (const exp of failedExps) {
    unified.push({ kind: 'failed', tsMs: resolveExperimentTimestamp(exp, board), order: seqOrder++, exp })
  }
  unified.sort((a, b) => {
    if (a.tsMs !== null && b.tsMs !== null && a.tsMs !== b.tsMs) {
      return a.tsMs - b.tsMs
    }
    return a.order - b.order
  })

  const datedMs = unified.map((u) => u.tsMs).filter((t): t is number => t !== null)
  const useTimeAxis =
    datedMs.length === unified.length && datedMs.length >= 2 && Math.max(...datedMs) > Math.min(...datedMs)
  const minT = useTimeAxis ? Math.min(...datedMs) : 0
  const maxT = useTimeAxis ? Math.max(...datedMs) : Math.max(1, unified.length - 1)

  const width = 940
  const height = 244
  const padL = 78
  const padR = 32
  const padT = 32
  const padB = 44
  const plotH = height - padT - padB
  const innerL = padL + 22
  const innerR = width - padR - 22
  const innerW = Math.max(40, innerR - innerL)

  const allVals: number[] = [...history.map((h) => h.primaryValue), ...extraExps.map((e) => e.primaryValue)]
  const rawMin = Math.min(...allVals)
  const rawMax = Math.max(...allVals)
  const span = rawMax - rawMin || Math.max(1, Math.abs(rawMax) * 0.1)
  const minY = rawMin - span * 0.35
  const maxY = rawMax + span * 0.38

  const geom: ChartGeom = {
    width,
    height,
    padL,
    padR,
    padT,
    padB,
    innerL,
    innerR,
    innerW,
    minY,
    maxY,
    minT,
    maxT,
    useTimeAxis,
    yOf: (val) => padT + ((maxY - val) / (maxY - minY)) * plotH,
    xOf: (ev, sortedIdx) => {
      if (unified.length === 1) {
        return innerL + innerW * 0.2
      }
      if (useTimeAxis && ev.tsMs !== null) {
        return innerL + ((ev.tsMs - minT) / (maxT - minT)) * innerW
      }
      return innerL + (sortedIdx / Math.max(1, unified.length - 1)) * innerW
    }
  }

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: String(height),
    style: 'display:block;font-family:var(--orca-font-mono, ui-monospace, monospace)'
  })
  const placedLabels: LabelBox[] = []
  renderChartChrome(svg, board, pm, geom)
  renderMainlineSeries(svg, unified, pm, geom, placedLabels)
  renderExtraAndFailedSeries(svg, unified, pm, geom, placedLabels)
  return svg
}
