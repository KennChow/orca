// Band & retest layout calculator for the Mainline Config Evolution Tree SVG.
import type { BoardData, BoardMainlineHistoryEntry, BoardProposal } from '../protocol'

export type BandItem = {
  prop: BoardProposal
  isRetestAttempt: boolean
  retestLabel?: string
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

    // Attach reactivation retest entries under later mainline versions where this proposal was tested again
    const retestVersions = new Map<string, string[]>()
    for (const eid of p.experiments ?? []) {
      const exp = expsById.get(eid)
      const ms = parseMs(exp?.startedAt || exp?.finishedAt || exp?.updatedAt)
      if (!exp || ms === null) {
        continue
      }
      const ver = findActiveVersionAt(versions, ms)
      if (ver && ver !== parent && ver !== p.adoptedVersion && versionSet.has(ver)) {
        const list = retestVersions.get(ver) ?? []
        list.push(exp.id)
        retestVersions.set(ver, list)
      }
    }
    for (const [ver, eids] of retestVersions.entries()) {
      grouped.get(ver)?.push({
        prop: p,
        isRetestAttempt: true,
        retestLabel: `在 ${ver} 重测（${eids.join('/')}）`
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
