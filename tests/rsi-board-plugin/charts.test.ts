import { assert, test } from 'orca/testing'
import type { BoardData } from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/protocol.ts'
import {
  buildEvolutionTreeSvg,
  buildMetricChartSvg,
  buildTimelineSvg
} from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/editor/charts.ts'

type MockNode = {
  tag: string
  attrs: Record<string, string>
  textContent: string
  children: MockNode[]
  setAttribute: (k: string, v: string) => void
  append: (...nodes: MockNode[]) => void
}

function makeMockDocument() {
  return {
    createElementNS(_ns: string, tag: string): MockNode {
      const node: MockNode = {
        tag,
        attrs: {},
        textContent: '',
        children: [],
        setAttribute(k, v) {
          this.attrs[k] = String(v)
        },
        append(...nodes) {
          this.children.push(...nodes)
        }
      }
      return node
    }
  }
}

function toMockNode(el: unknown): MockNode {
  assert.ok(el && typeof el === 'object' && 'tag' in el && 'children' in el)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: element was created by makeMockDocument() and checked for tag/children properties.
  return el as MockNode
}

function withMockDocument(fn: () => void): void {
  const prev = Reflect.get(globalThis, 'document')
  Reflect.set(globalThis, 'document', makeMockDocument())
  try {
    fn()
  } finally {
    Reflect.set(globalThis, 'document', prev)
  }
}

function flatten(node: MockNode): MockNode[] {
  const out: MockNode[] = [node]
  for (const c of node.children) {
    out.push(...flatten(c))
  }
  return out
}

test('buildTimelineSvg renders swimlanes, event bars, and mainline adoption markers', () => {
  withMockDocument(() => {
    const board: BoardData = {
      mainline: {
        version: 'V1',
        history: [
          {
            version: 'V0',
            proposalId: null,
            experimentId: 'E-001',
            commitSha: 'a'.repeat(40),
            configurationSha256: '1'.repeat(64),
            primaryValue: 1200,
            deltaPct: 0,
            adoptedAt: '2026-12-26T10:00:00.000Z'
          },
          {
            version: 'V1',
            proposalId: 'P-001',
            experimentId: 'E-002',
            commitSha: 'b'.repeat(40),
            configurationSha256: '2'.repeat(64),
            primaryValue: 1440,
            deltaPct: 20,
            adoptedAt: '2026-12-26T10:10:00.000Z'
          }
        ]
      },
      timeline: [
        {
          id: 'EV-001',
          lane: 'coordinator',
          category: 'milestone',
          label: '初始化',
          refId: 'V0',
          at: '2026-12-26T10:00:00.000Z'
        },
        {
          id: 'EV-002',
          lane: 'npu',
          category: 'job',
          label: '提交 E-001',
          refId: 'E-001',
          at: '2026-12-26T10:02:00.000Z'
        },
        {
          id: 'EV-003',
          lane: 'reviewer',
          category: 'measurement',
          label: '校验 E-001',
          refId: 'E-001',
          at: '2026-12-26T10:05:00.000Z'
        },
        {
          id: 'EV-004',
          lane: 'coordinator',
          category: 'decision',
          label: '采纳 P-001',
          refId: 'P-001',
          at: '2026-12-26T10:10:00.000Z'
        }
      ]
    }
    const svg = toMockNode(buildTimelineSvg(board))
    assert.equal(svg.tag, 'svg')
    const nodes = flatten(svg)
    const texts = nodes.filter((n) => n.tag === 'text').map((n) => n.textContent)
    assert.ok(texts.includes('coordinator'))
    assert.ok(texts.includes('npu'))
    assert.ok(texts.includes('reviewer'))
    assert.ok(texts.includes('V1'))
    const rects = nodes.filter((n) => n.tag === 'rect')
    assert.ok(rects.length >= 7) // 3 lane backgrounds + 4 event bars
  })
})

test('buildMetricChartSvg adapts dynamically to higher_is_better and lower_is_better metrics', () => {
  withMockDocument(() => {
    // Empty history -> null
    assert.equal(buildMetricChartSvg({ mainline: { version: 'V0', history: [] } }), null)

    const board: BoardData = {
      mainline: {
        version: 'V1',
        primaryMetric: {
          name: '输出吞吐',
          unit: 'tok/s',
          direction: 'higher_is_better',
          value: 1440,
          baseline: 1200,
          target: 1600
        },
        history: [
          {
            version: 'V0',
            proposalId: null,
            experimentId: 'E-001',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1200,
            deltaPct: 0,
            adoptedAt: '2026-12-26T10:00:00.000Z'
          },
          {
            version: 'V1',
            proposalId: 'P-001',
            experimentId: 'E-003',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1440,
            deltaPct: 20,
            adoptedAt: '2026-12-26T10:10:00.000Z'
          }
        ]
      },
      experiments: [
        {
          id: 'E-001',
          kind: 'baseline',
          status: 'verified',
          primaryValue: 1200,
          finishedAt: '2026-12-26T10:00:00.000Z'
        },
        {
          id: 'E-002',
          kind: 'candidate',
          status: 'verified',
          primaryValue: 1212,
          finishedAt: '2026-12-26T10:05:00.000Z'
        },
        {
          id: 'E-003',
          kind: 'independent_retest',
          status: 'verified',
          primaryValue: 1440,
          finishedAt: '2026-12-26T10:10:00.000Z'
        },
        {
          id: 'E-004',
          kind: 'candidate',
          status: 'verified',
          primaryValue: 1460,
          finishedAt: '2026-12-26T10:25:00.000Z'
        },
        {
          id: 'E-005',
          kind: 'independent_retest',
          status: 'verified',
          primaryValue: 1400,
          finishedAt: '2026-12-26T10:40:00.000Z'
        },
        {
          id: 'E-006',
          kind: 'candidate',
          status: 'failed',
          primaryValue: null,
          finishedAt: '2026-12-26T10:15:00.000Z'
        }
      ]
    }
    const svg = toMockNode(buildMetricChartSvg(board))
    assert.ok(svg)
    const nodes = flatten(svg)
    const texts = nodes.filter((n) => n.tag === 'text')
    const textContents = texts.map((n) => n.textContent)
    assert.ok(textContents.some((t) => t.includes('输出吞吐 tok/s（越高越好 ↑')))
    assert.ok(textContents.some((t) => t.includes('目标 1600 tok/s')))
    assert.ok(textContents.some((t) => t.includes('E-002(自测) 1212')))
    assert.ok(textContents.some((t) => t.includes('E-006 失败')))
    // Chronological X-axis check: post-V1 E-004 & E-005 MUST sit strictly to the right of V1!
    const v1Node = texts.find((n) => n.textContent.startsWith('V1 '))
    const e4Node = texts.find((n) => n.textContent.startsWith('E-004('))
    const e5Node = texts.find((n) => n.textContent.startsWith('E-005('))
    if (!v1Node || !e4Node || !e5Node) {
      assert.fail('expected V1, E-004, and E-005 text nodes in metric chart')
    }
    assert.ok(Number(e4Node.attrs.x) > Number(v1Node.attrs.x), 'E-004 must be to the right of V1')
    assert.ok(
      Number(e5Node.attrs.x) > Number(e4Node.attrs.x),
      'E-005 must be to the right of E-004'
    )
    assert.ok(nodes.some((n) => n.tag === 'path'))
  })
})

test('buildEvolutionTreeSvg renders mainline bands, proposal branches, and dormant unlock arrows', () => {
  withMockDocument(() => {
    const board: BoardData = {
      mainline: {
        version: 'V1',
        primaryMetric: {
          name: '输出吞吐',
          unit: 'tok/s',
          direction: 'higher_is_better',
          value: 1804.76,
          baseline: 1785.67,
          target: 2500
        },
        history: [
          {
            version: 'V0',
            proposalId: null,
            experimentId: 'E-001',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1785.67,
            deltaPct: 0,
            adoptedAt: '2026-12-26T09:47:00Z'
          },
          {
            version: 'V1',
            proposalId: 'P-001',
            experimentId: 'E-003',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1804.76,
            deltaPct: 1.07,
            adoptedAt: '2026-12-26T10:30:00Z'
          }
        ]
      },
      proposals: [
        {
          id: 'P-001',
          parentMainlineVersion: 'V0',
          adoptedVersion: 'V1',
          title: '调整预算 16400',
          author: 'designer',
          status: 'adopted',
          rootCause: 'verified_gain'
        },
        {
          id: 'P-002',
          parentMainlineVersion: 'V0',
          title: 'KDA 状态批量更新',
          author: 'designer',
          status: 'dormant',
          rootCause: 'masked_no_diff',
          unlockCandidate: true
        },
        {
          id: 'P-003',
          parentMainlineVersion: 'V0',
          title: 'FULL 图模式边界',
          author: 'designer',
          status: 'closed_rejected',
          rootCause: 'physical_impossible'
        }
      ]
    }
    const svg = toMockNode(buildEvolutionTreeSvg(board))
    assert.equal(svg.tag, 'svg')
    const nodes = flatten(svg)
    const texts = nodes.filter((n) => n.tag === 'text').map((n) => n.textContent)
    assert.ok(texts.includes('V0'))
    assert.ok(texts.includes('V1'))
    assert.ok(texts.includes('→ V1'))
    assert.ok(texts.includes('方案不可行'))
    assert.ok(texts.some((t) => t.includes('★ 可重测 P-002')))
    assert.ok(
      nodes.some((n) => n.tag === 'path' && n.attrs['marker-end'] === 'url(#unlock-arrow-head)')
    )

    // First attempt / failed attempt / later retest must be distinguished accurately (never label first run "重测")
    const retestBoard: BoardData = {
      mainline: {
        version: 'V3',
        primaryMetric: {
          name: '输出吞吐',
          unit: 'tok/s',
          direction: 'higher_is_better',
          value: 1843,
          baseline: 1785,
          target: 2500
        },
        history: [
          {
            version: 'V0',
            proposalId: null,
            experimentId: 'E-001',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1785,
            deltaPct: 0,
            adoptedAt: '2026-12-26T09:00:00Z'
          },
          {
            version: 'V1',
            proposalId: 'P-001',
            experimentId: 'E-003',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1804,
            deltaPct: 1.07,
            adoptedAt: '2026-12-26T10:00:00Z'
          },
          {
            version: 'V2',
            proposalId: 'P-004',
            experimentId: 'E-005',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1832,
            deltaPct: 2.64,
            adoptedAt: '2026-12-26T11:00:00Z'
          },
          {
            version: 'V3',
            proposalId: 'P-007',
            experimentId: 'E-009',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1843,
            deltaPct: 3.23,
            adoptedAt: '2026-12-26T12:00:00Z'
          }
        ]
      },
      proposals: [
        {
          id: 'P-005',
          parentMainlineVersion: 'V1',
          title: 'CHUNKED_PREFILL_TOKENS',
          author: 'designer',
          status: 'dormant',
          rootCause: 'masked_no_diff',
          experiments: ['E-006', 'E-007', 'E-010']
        }
      ],
      experiments: [
        {
          id: 'E-006',
          proposalId: 'P-005',
          kind: 'candidate',
          status: 'verified',
          parentVersion: 'V2',
          finishedAt: '2026-12-26T11:20:00Z',
          primaryValue: 1850
        },
        {
          id: 'E-007',
          proposalId: 'P-005',
          kind: 'candidate',
          status: 'failed',
          parentVersion: 'V2',
          finishedAt: '2026-12-26T11:40:00Z'
        },
        {
          id: 'E-010',
          proposalId: 'P-005',
          kind: 'candidate',
          status: 'verified',
          parentVersion: 'V3',
          finishedAt: '2026-12-26T12:30:00Z',
          primaryValue: 1855
        }
      ]
    }
    const retestSvg = toMockNode(buildEvolutionTreeSvg(retestBoard, { width: 410 }))
    const retestTexts = flatten(retestSvg)
      .filter((n) => n.tag === 'text')
      .map((n) => n.textContent)
    assert.ok(
      retestTexts.includes('E-006/E-007'),
      `expected full E-006/E-007 in ${retestTexts.join(' | ')}`
    )
    assert.ok(retestTexts.includes('E-010'), `expected full E-010 in ${retestTexts.join(' | ')}`)
    assert.ok(
      retestTexts.some((t) => t.includes('首次自测')),
      `expected 首次自测 badge in ${retestTexts.join(' | ')}`
    )
    assert.ok(
      retestTexts.some((t) => t.includes('再次尝试')),
      `expected 再次尝试 badge in ${retestTexts.join(' | ')}`
    )

    // Round 4 P1-4 + P2: metric chart never claims "已达目标" when guard fails, and hides stale-only experiments after reset
    const guardFailChart = toMockNode(
      buildMetricChartSvg({
        scenario: { guards: [{ key: 'p90_tpot_ms', name: 'P90 TPOT', unit: 'ms', max: 7 }] },
        mainline: {
          version: 'V0',
          primaryMetric: {
            name: '输出吞吐',
            unit: 'tok/s',
            direction: 'higher_is_better',
            value: 1785.67,
            baseline: 1785.67,
            target: 1750
          },
          history: [
            {
              version: 'V0',
              proposalId: null,
              experimentId: 'E-001',
              commitSha: null,
              configurationSha256: null,
              primaryValue: 1785.67,
              deltaPct: 0,
              adoptedAt: '2026-12-26T10:00:00Z'
            }
          ]
        },
        experiments: [
          {
            id: 'E-001',
            kind: 'baseline',
            status: 'verified',
            primaryValue: 1785.67,
            recomputedMetrics: { p90_tpot_ms: 7.548 },
            verdicts: { search_valid: true, ranking_qualified: false, target_met: false }
          }
        ]
      })
    )
    const gfTexts = flatten(guardFailChart)
      .filter((n) => n.tag === 'text')
      .map((n) => n.textContent)
    assert.ok(
      gfTexts.some((t) => t.includes('未达标')),
      `expected 未达标 in ${gfTexts.join(' | ')}`
    )
    assert.ok(!gfTexts.some((t) => t.includes('（已达目标）')))

    const staleOnlyChart = buildMetricChartSvg({
      mainline: {
        version: 'V0',
        primaryMetric: {
          name: '输出吞吐',
          unit: 'tok/s',
          direction: 'higher_is_better',
          value: null,
          baseline: null,
          target: 2500
        },
        history: []
      },
      experiments: [
        {
          id: 'E-001',
          kind: 'baseline',
          status: 'verified',
          staleContract: true,
          primaryValue: 1785.67
        }
      ]
    })
    assert.equal(staleOnlyChart, null)

    // Round 5: metric chart header uses unrounded target comparison (1785.667711 < 1785.67 -> NOT 已达目标!)
    const unroundedChart = toMockNode(
      buildMetricChartSvg({
        mainline: {
          version: 'V0',
          primaryMetric: {
            name: '输出吞吐',
            unit: 'tok/s',
            direction: 'higher_is_better',
            value: 1785.667711,
            baseline: 1785.667711,
            target: 1785.67
          },
          history: [
            {
              version: 'V0',
              proposalId: null,
              experimentId: 'E-001',
              commitSha: null,
              configurationSha256: null,
              primaryValue: 1785.667711,
              deltaPct: 0,
              adoptedAt: '2026-12-26T10:00:00Z'
            }
          ]
        },
        experiments: [
          {
            id: 'E-001',
            kind: 'baseline',
            status: 'verified',
            primaryValue: 1785.667711,
            verdicts: { search_valid: true, ranking_qualified: true, target_met: false }
          }
        ]
      })
    )
    const urTexts = flatten(unroundedChart)
      .filter((n) => n.tag === 'text')
      .map((n) => n.textContent)
    assert.ok(
      !urTexts.some((t) => t.includes('（已达目标）')),
      `unrounded miss must not claim 已达目标: ${urTexts.join(' | ')}`
    )
    assert.ok(
      urTexts.some((t) => t.includes('0.002289')),
      `expected exact gap 0.002289 in ${urTexts.join(' | ')}`
    )
  })
})
