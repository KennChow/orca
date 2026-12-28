// Band & retest layout calculator for the Mainline Config Evolution Tree SVG.
import type { BoardData, BoardMainlineHistoryEntry, BoardProposal } from '../protocol'

export type BandItem = {
  prop: BoardProposal
  isRetestAttempt: boolean
  retestLabel?: string
  attemptTag?: string
  attemptExpIds?: string
}

export type BandLayout = {
  version: BoardMainlineHistoryEntry
  y: number
  h: number
  nodeY: number
  propPositions: { item: BandItem; y: number; midY: number }[]
}

function parseMs(ts?: string | null): number | null {
  if (!ts) {
    return null
  }
  const ms = Date.parse(ts)
  return Number.isFinite(ms) ? ms : null
}

function findActiveVersionAt(versions: BoardMainlineHistoryEntry[], tsMs: number): string | null {
  let active: string | null = null
  for (const v of versions) {
    const vMs = parseMs(v.adoptedAt)
    if (vMs !== null && vMs <= tsMs) {
      active = v.version
    }
  }
  return active
}

export function computeBandLayouts(
  board: BoardData,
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
  const grouped = new Map<string, BandItem[]>()
  for (const v of versions) {
    grouped.set(v.version, [])
  }

  const expsById = new Map((board.experiments ?? []).map((e) => [e.id, e]))
  for (const p of proposals) {
    const parent =
      p.parentMainlineVersion && versionSet.has(p.parentMainlineVersion)
        ? p.parentMainlineVersion
        : fallbackVersion
    grouped.get(parent)?.push({ prop: p, isRetestAttempt: false })

    // Attach attempts run under later mainline versions, accurately distinguishing first attempt/failure from retest
    const byLaterVer = new Map<string, { eids: string[]; hasFailureOnly: boolean; isFirstAttempt: boolean }>()
    let seenAttemptCount = 0
    for (const eid of p.experiments ?? []) {
      const exp = expsById.get(eid)
      if (!exp) {
        continue
      }
      const ms = parseMs(exp.startedAt || exp.finishedAt || exp.updatedAt)
      const ver =
        exp.parentVersion && versionSet.has(exp.parentVersion)
          ? exp.parentVersion
          : ms !== null
            ? findActiveVersionAt(versions, ms)
            : null
      const isFirst = seenAttemptCount === 0
      seenAttemptCount += 1
      if (ver && ver !== parent && ver !== p.adoptedVersion && versionSet.has(ver)) {
        const rec = byLaterVer.get(ver) ?? { eids: [], hasFailureOnly: true, isFirstAttempt: isFirst }
        rec.eids.push(exp.id)
        if (exp.status !== 'failed' && exp.status !== 'cancelled') {
          rec.hasFailureOnly = false
        }
        byLaterVer.set(ver, rec)
      }
    }
    for (const [ver, info] of byLaterVer.entries()) {
      const actionTag = info.hasFailureOnly
        ? '执行失败'
        : info.isFirstAttempt
          ? '首次自测'
          : '再次尝试'
      const expIdStr = info.eids.join('/')
      grouped.get(ver)?.push({
        prop: p,
        isRetestAttempt: true,
        attemptTag: actionTag,
        attemptExpIds: expIdStr,
        retestLabel: `在 ${ver} ${actionTag}（${expIdStr}）`
      })
    }
  }

  const layouts: BandLayout[] = []
  let curY = 10
  for (const v of versions) {
    const list = grouped.get(v.version) ?? []
    const contentH = list.length > 0 ? list.length * rowH + (list.length - 1) * rowGap : 22
    const h = bandHeaderH + contentH + bandPadB
    const nodeY = curY + 17
    const propPositions = list.map((item, idx) => {
      const py = curY + bandHeaderH + idx * (rowH + rowGap)
      return { item, y: py, midY: py + rowH / 2 }
    })
    layouts.push({ version: v, y: curY, h, nodeY, propPositions })
    curY += h + bandGap
  }
  return { layouts, endY: curY }
}
