import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { BoardData } from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/protocol.ts'
import {
  buildBoardMarkdownReport,
  computeBoardAnalytics,
  formatDurationMs,
  formatExperimentBreakdown
} from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/editor/metrics.ts'
import { resolveBoardForTrack } from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/editor/track-filter.ts'

describe('board analytics & markdown exporter', () => {
  it('computes wall elapsed, NPU queue/run share, version duration, and bottleneck callout', () => {
    const board: BoardData = {
      project: '通用单卡吞吐实验',
      revision: 20,
      updatedAt: '2026-12-26T11:30:00.000Z',
      scenario: {
        hardware: '单卡试点',
        objective: '提升吞吐'
      },
      mainline: {
        version: 'V1',
        primaryMetric: {
          name: '吞吐率',
          unit: 'ops/s',
          direction: 'higher_is_better',
          baseline: 1000,
          value: 1500,
          target: 2000
        },
        history: [
          {
            version: 'V0',
            proposalId: null,
            experimentId: 'E-001',
            commitSha: 'aaaa00001111',
            configurationSha256: 'cfg00001111',
            primaryValue: 1000,
            deltaPct: 0,
            adoptedAt: '2026-12-26T10:00:00.000Z'
          },
          {
            version: 'V1',
            proposalId: 'P-001',
            experimentId: 'E-002',
            commitSha: 'bbbb22223333',
            configurationSha256: 'cfg22223333',
            primaryValue: 1500,
            deltaPct: 50,
            adoptedAt: '2026-12-26T11:00:00.000Z'
          }
        ]
      },
      activeJob: {
        state: 'queued',
        jobId: 'job-3',
        experimentId: 'E-003',
        proposalId: 'P-002'
      },
      topics: [{ id: 'T-001', title: '吞吐优化', status: 'active' }],
      proposals: [
        {
          id: 'P-001',
          topicId: 'T-001',
          title: '批次预算调优',
          author: 'designer',
          status: 'adopted',
          rootCause: 'verified_gain',
          rationale: '独立冷启动复测稳定提升 50%',
          experiments: ['E-002']
        },
        {
          id: 'P-002',
          topicId: 'T-001',
          title: '缓存预取',
          author: 'designer',
          status: 'queued',
          hypothesis: '减少等待开销',
          experiments: ['E-003']
        }
      ],
      experiments: [
        {
          id: 'E-001',
          kind: 'baseline',
          status: 'verified',
          verdicts: { search_valid: true, ranking_qualified: true, target_met: false }
        },
        {
          id: 'E-002',
          kind: 'independent_retest',
          status: 'verified',
          verdicts: { search_valid: true, ranking_qualified: true, target_met: false }
        },
        { id: 'E-003', kind: 'candidate', status: 'queued' }
      ],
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
          lane: 'designer',
          category: 'proposal',
          label: '提出 P-001',
          refId: 'P-001',
          at: '2026-12-26T10:10:00.000Z'
        },
        {
          id: 'EV-003',
          lane: 'npu',
          category: 'job',
          label: '提交作业 job-2',
          refId: 'E-002',
          at: '2026-12-26T10:20:00.000Z'
        },
        {
          id: 'EV-004',
          lane: 'npu',
          category: 'job',
          label: 'E-002 running [job-2]',
          refId: 'E-002',
          at: '2026-12-26T10:30:00.000Z'
        },
        {
          id: 'EV-005',
          lane: 'npu',
          category: 'job',
          label: 'E-002 finished [job-2]',
          refId: 'E-002',
          at: '2026-12-26T10:40:00.000Z'
        },
        {
          id: 'EV-006',
          lane: 'reviewer',
          category: 'measurement',
          label: '校验 E-002',
          refId: 'E-002',
          at: '2026-12-26T10:50:00.000Z'
        },
        {
          id: 'EV-007',
          lane: 'coordinator',
          category: 'decision',
          label: '裁决 P-001 → adopted (V1)',
          refId: 'P-001',
          at: '2026-12-26T11:00:00.000Z'
        },
        {
          id: 'EV-008',
          lane: 'npu',
          category: 'job',
          label: 'E-003 queued [job-3]',
          refId: 'E-003',
          at: '2026-12-26T11:10:00.000Z'
        }
      ]
    }

    const a = computeBoardAnalytics(board)
    assert.equal(a.wallElapsedText, '1h30m')
    assert.equal(a.targetProgressPct, 50)
    assert.equal(a.deltaVsBaselinePct, 50)
    // E-002 queued 10m + E-003 queued 20m (11:10 -> 11:30) = 30m; E-002 running 10m => queue share 75%
    assert.equal(a.npuQueueText, '30m')
    assert.equal(a.npuRunText, '10m')
    assert.equal(a.npuQueueSharePct, 75)
    assert.equal(a.avgVersionText, '1h')
    assert.equal(a.phaseBreakdown.hasData, true)
    assert.equal(
      a.phaseBreakdown.discussPct +
        a.phaseBreakdown.implementPct +
        a.phaseBreakdown.npuPct +
        a.phaseBreakdown.reviewPct,
      100
    )
    assert.equal(a.insight.level, 'warn')
    assert.match(a.insight.message, /75%/)

    const md = buildBoardMarkdownReport(board)
    assert.match(md, /# 通用单卡吞吐实验/)
    assert.match(md, /P-001 批次预算调优/)
    assert.match(md, /已采纳/)
    assert.match(md, /实测有效/)
    assert.match(md, /待实施/)
    assert.match(md, /V1/)
    assert.equal(formatDurationMs(45000), '45s')
    assert.equal(formatDurationMs(3900000), '1h05m')
  })

  it('surfaces blocked danger alert and dormant unlock alert with highest priority', () => {
    const blocked = computeBoardAnalytics({
      activeJob: { state: 'blocked', experimentId: 'E-009', jobId: 'J-9' }
    })
    assert.equal(blocked.insight.level, 'danger')
    assert.match(blocked.insight.message, /blocked/)

    const unlock = computeBoardAnalytics({
      activeJob: { state: 'idle' },
      mainline: {
        version: 'V1',
        primaryMetric: { name: '吞吐', value: 1500, baseline: 1000 },
        history: [
          {
            version: 'V0',
            proposalId: null,
            experimentId: 'E-001',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1000,
            deltaPct: 0,
            adoptedAt: '2026-12-26T10:00:00Z'
          }
        ]
      },
      proposals: [
        {
          id: 'P-005',
          title: '挂起项',
          author: 'designer',
          status: 'dormant',
          unlockCandidate: true
        }
      ]
    })
    assert.equal(unlock.insight.level, 'warn')
    assert.equal(unlock.insight.title, '可重新评估')
    assert.match(unlock.insight.message, /P-005/)

    const pendingReview = computeBoardAnalytics({
      activeJob: { state: 'idle' },
      mainline: {
        version: 'V3',
        primaryMetric: { name: '吞吐', value: 1843, baseline: 1785 },
        history: [
          {
            version: 'V0',
            proposalId: null,
            experimentId: 'E-001',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1785,
            deltaPct: 0,
            adoptedAt: '2026-12-26T10:00:00Z'
          }
        ]
      },
      pendingDormantReview: ['P-006'],
      proposals: [
        {
          id: 'P-006',
          title: '待重评项',
          author: 'designer',
          status: 'dormant',
          unlockCandidate: false
        }
      ]
    })
    assert.equal(pendingReview.insight.level, 'warn')
    assert.equal(pendingReview.insight.title, '待重新评估')
    assert.match(pendingReview.insight.message, /P-006/)

    // Empty baseline must report waiting for baseline instead of "运行正常"
    const noBase = computeBoardAnalytics({
      activeJob: { state: 'idle' },
      mainline: { version: 'V0', history: [] },
      proposals: [{ id: 'P-001', title: '首个方案', author: 'designer', status: 'queued' }]
    })
    assert.equal(noBase.insight.level, 'warn')
    assert.equal(noBase.insight.title, '待确认基线测量')

    // Structured jobState is immune to label rewriting, and idle auditor heartbeats do NOT stretch wallElapsed
    const structured = computeBoardAnalytics({
      updatedAt: '2026-12-27T05:00:00.000Z',
      activeJob: { state: 'idle' },
      experiments: [
        {
          id: 'E-001',
          kind: 'candidate',
          status: 'verified',
          verdicts: { search_valid: true, ranking_qualified: true, target_met: false }
        },
        { id: 'E-002', kind: 'candidate', status: 'failed' },
        { id: 'E-003', kind: 'candidate', status: 'cancelled' }
      ],
      timeline: [
        {
          id: 'EV-1',
          lane: 'npu',
          category: 'job',
          jobState: 'queued',
          label: 'job-id-only',
          refId: 'E-001',
          at: '2026-12-26T10:00:00.000Z'
        },
        {
          id: 'EV-2',
          lane: 'npu',
          category: 'job',
          jobState: 'running',
          label: 'job-id-only',
          refId: 'E-001',
          at: '2026-12-26T10:10:00.000Z'
        },
        {
          id: 'EV-3',
          lane: 'npu',
          category: 'job',
          jobState: 'completed',
          label: 'job-id-only',
          refId: 'E-001',
          at: '2026-12-26T10:30:00.000Z'
        }
      ]
    })
    assert.equal(structured.wallElapsedText, '30m')
    assert.equal(structured.npuQueueText, '10m')
    assert.equal(structured.npuRunText, '20m')
    assert.equal(structured.failedExperiments, 1)
    assert.equal(structured.cancelledExperiments, 1)
    assert.equal(structured.validExperiments, 1)

    // Baseline job running/failed/unverified must NOT show "已提交作业 0 次"
    const baseRunning = computeBoardAnalytics({
      activeJob: { state: 'running', experimentId: 'E-001', jobId: 'job-b0' },
      mainline: { version: 'V0', history: [] },
      experiments: [{ id: 'E-001', kind: 'baseline', jobId: 'job-b0', status: 'running' }]
    })
    assert.equal(baseRunning.insight.level, 'info')
    assert.equal(baseRunning.insight.title, '基线测量进行中')
    assert.match(baseRunning.insight.message, /E-001/)

    const baseFailed = computeBoardAnalytics({
      activeJob: { state: 'idle' },
      mainline: { version: 'V0', history: [] },
      experiments: [{ id: 'E-001', kind: 'baseline', jobId: 'job-b0', status: 'failed' }]
    })
    assert.equal(baseFailed.insight.level, 'warn')
    assert.equal(baseFailed.insight.title, '基线测量未完成')

    const baseUnverified = computeBoardAnalytics({
      activeJob: { state: 'idle' },
      mainline: { version: 'V0', history: [] },
      experiments: [{ id: 'E-001', kind: 'baseline', jobId: 'job-b0', status: 'completed' }]
    })
    assert.equal(baseUnverified.insight.level, 'warn')
    assert.equal(baseUnverified.insight.title, '待校验基线证据')

    // Markdown report carries explicit experiment ID & track name
    const mdTrack = buildBoardMarkdownReport(
      { project: '算子实验', scenario: { experimentCard: { id: 'op-card-1' } } },
      'matmul_nz_bf16'
    )
    assert.match(mdTrack, /op-card-1/)
    assert.match(mdTrack, /matmul_nz_bf16/)

    // Round 3: running diagnostic job must NOT pretend to be baseline measurement
    const diagRunning = computeBoardAnalytics({
      activeJob: { state: 'idle' },
      mainline: { version: 'V0', history: [] },
      experiments: [{ id: 'E-001', kind: 'diagnostic', jobId: 'job-d1', status: 'running' }]
    })
    assert.equal(diagRunning.insight.title, '待确认基线测量')
    assert.match(diagRunning.insight.message, /诊断作业 E-001.*并非基线测量/)

    // Round 3: stale historical experiments split cleanly from current contract + guard-failed split
    const splitBoard: BoardData = {
      mainline: { version: 'V0', history: [] },
      experiments: [
        {
          id: 'E-001',
          kind: 'baseline',
          status: 'verified',
          staleContract: true,
          verdicts: { search_valid: true, ranking_qualified: true, target_met: false }
        },
        { id: 'E-002', kind: 'candidate', status: 'failed', staleContract: true },
        {
          id: 'E-003',
          kind: 'baseline',
          status: 'verified',
          staleContract: false,
          verdicts: { search_valid: true, ranking_qualified: false, target_met: false }
        },
        { id: 'E-004', kind: 'candidate', status: 'cancelled', staleContract: false }
      ]
    }
    const splitA = computeBoardAnalytics(splitBoard)
    assert.equal(splitA.validExperiments, 1)
    assert.equal(splitA.qualifiedExperiments, 0)
    assert.equal(splitA.historicalExperiments, 2)
    assert.equal(splitA.historicalValidExperiments, 1)
    assert.equal(splitA.historicalFailedExperiments, 1)
    const breakdown = formatExperimentBreakdown(splitA)
    assert.match(breakdown, /当期测量有效 1/)
    assert.match(breakdown, /当期满足约束 0/)
    assert.match(breakdown, /当期取消 1/)
    assert.match(breakdown, /历史归档 2（通过 1、失败 1）/)

    // Round 3: resolveBoardForTrack must isolate currentTopic to the active track
    const multiTrack = resolveBoardForTrack(
      {
        tracks: {
          trackA: { version: 'V0', history: [] },
          trackB: { version: 'V0', history: [] }
        },
        currentTopic: { id: 'T-002', track: 'trackB', title: 'B 轨道议题', status: 'active' },
        topics: [
          { id: 'T-001', track: 'trackA', title: 'A 轨道议题', status: 'active' },
          { id: 'T-002', track: 'trackB', title: 'B 轨道议题', status: 'active' }
        ],
        proposals: [],
        experiments: []
      },
      'trackA'
    )
    assert.equal(multiTrack.board.currentTopic?.id, 'T-001')

    // Round 4 P1-4: throughput meets target (1785.67 >= 1750) BUT guard P90 TPOT (7.55 > 7) fails -> MUST NOT report targetMet!
    const guardFailBoard: BoardData = {
      scenario: {
        guards: [{ key: 'p90_tpot_ms', name: 'P90 TPOT', unit: 'ms', max: 7 }]
      },
      mainline: {
        version: 'V0',
        primaryMetric: {
          name: '输出吞吐',
          unit: 'tok/s',
          direction: 'higher_is_better',
          baseline: 1785.67,
          value: 1785.67,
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
          recomputedMetrics: { output_throughput: 1785.67, p90_tpot_ms: 7.548 },
          verdicts: { search_valid: true, ranking_qualified: false, target_met: false }
        }
      ]
    }
    const gfa = computeBoardAnalytics(guardFailBoard)
    assert.equal(gfa.qualification.targetMet, false)
    assert.equal(gfa.qualification.rankingQualified, false)
    assert.match(gfa.qualification.targetStatusText, /超过 7 ms 上限/)
    assert.match(gfa.qualification.targetStatusText, /未达标/)
    assert.equal(gfa.insight.level, 'warn')
    assert.equal(gfa.insight.title, '未满足实验约束')
    assert.doesNotMatch(buildBoardMarkdownReport(guardFailBoard), /（已达目标）/)
  })

  it('enforces unrounded targets, live guard/accuracy re-evaluation, and current-period bottleneck split', () => {
    const mkEdgeBoard = (
      direction: 'higher_is_better' | 'lower_is_better',
      value: number,
      target: number,
      unit = ''
    ): BoardData => ({
      mainline: {
        version: 'V0',
        primaryMetric: { name: '指标', unit, direction, baseline: value, value, target },
        history: [
          {
            version: 'V0',
            proposalId: null,
            experimentId: 'E-1',
            commitSha: null,
            configurationSha256: null,
            primaryValue: value,
            deltaPct: 0,
            adoptedAt: '2026-12-26T10:00:00Z'
          }
        ]
      },
      experiments: [
        {
          id: 'E-1',
          kind: 'baseline',
          status: 'verified',
          primaryValue: value,
          verdicts: { search_valid: true, ranking_qualified: true, target_met: false }
        }
      ]
    })
    const edgeA = computeBoardAnalytics(
      mkEdgeBoard('higher_is_better', 1785.667711, 1785.67, 'tok/s')
    )
    assert.equal(edgeA.qualification.targetMet, false)
    assert.match(edgeA.qualification.targetStatusText, /0\.002289/)
    assert.equal(
      computeBoardAnalytics(mkEdgeBoard('higher_is_better', 1.346, 1.35)).qualification.targetMet,
      false
    )
    assert.equal(
      computeBoardAnalytics(mkEdgeBoard('lower_is_better', 10.004, 10, 'ms')).qualification
        .targetMet,
      false
    )
    assert.equal(
      computeBoardAnalytics(mkEdgeBoard('higher_is_better', 1.35, 1.35)).qualification.targetMet,
      true
    )

    const baseExp = {
      id: 'E-001',
      kind: 'baseline',
      status: 'verified',
      primaryValue: 1785.67,
      recomputedMetrics: { output_throughput: 1785.67, p90_tpot_ms: 7.548 },
      guardResults: [
        { metric: 'p90_tpot_ms', name: 'P90 TPOT', value: 7.548, max: 7, passed: false }
      ],
      verdicts: { search_valid: true, ranking_qualified: false, target_met: false }
    }
    const baseMainline = {
      version: 'V0',
      primaryMetric: {
        name: '输出吞吐',
        unit: 'tok/s',
        direction: 'higher_is_better' as const,
        baseline: 1785.67,
        value: 1785.67,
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
    }
    const relaxedBoard: BoardData = {
      scenario: { guards: [{ key: 'p90_tpot_ms', name: 'P90 TPOT', unit: 'ms', max: 10 }] },
      mainline: baseMainline,
      experiments: [baseExp]
    }
    const relA = computeBoardAnalytics(relaxedBoard)
    assert.equal(relA.qualification.rankingQualified, true)
    assert.equal(relA.qualification.guardViolationText, null)
    assert.equal(relA.qualification.targetMet, true)

    const tightAccBoard: BoardData = {
      scenario: {
        guards: [{ key: 'p90_tpot_ms', name: 'P90 TPOT', unit: 'ms', max: 10 }],
        accuracyPolicy: { suite: 'patrick-100-v1', min: 0.07, min_correct: 6, max_errors: 0 }
      },
      mainline: baseMainline,
      experiments: [
        {
          ...baseExp,
          accuracyDetail: {
            suite: 'patrick-100',
            samplesCount: 100,
            correctCount: 6,
            errorCount: 0,
            correctRate: 0.06
          }
        }
      ]
    }
    const accFailA = computeBoardAnalytics(tightAccBoard)
    assert.equal(accFailA.qualification.rankingQualified, false)
    assert.equal(accFailA.qualification.targetMet, false)
    assert.match(accFailA.qualification.guardViolationText || '', /6%.*低于 7%/)

    const splitPeriodBoard: BoardData = {
      project: '当期历史分算测试',
      mainline: {
        version: 'V0',
        primaryMetric: {
          name: '吞吐',
          unit: 'tok/s',
          direction: 'higher_is_better',
          baseline: 1800,
          value: 1800,
          target: 2500
        },
        history: [
          {
            version: 'V0',
            proposalId: null,
            experimentId: 'E-002',
            commitSha: null,
            configurationSha256: null,
            primaryValue: 1800,
            deltaPct: 0,
            adoptedAt: '2026-12-26T12:02:00Z'
          }
        ]
      },
      experiments: [
        {
          id: 'E-001',
          kind: 'baseline',
          status: 'verified',
          staleContract: true,
          primaryValue: 1785,
          verdicts: { search_valid: true, ranking_qualified: true, target_met: false }
        },
        {
          id: 'E-002',
          kind: 'baseline',
          status: 'verified',
          staleContract: false,
          primaryValue: 1800,
          verdicts: { search_valid: true, ranking_qualified: true, target_met: false }
        }
      ],
      timeline: [
        {
          id: 'EV-1',
          lane: 'npu',
          category: 'job',
          jobState: 'queued',
          refId: 'E-001',
          label: 'E-001 queued',
          at: '2026-12-26T10:00:00Z'
        },
        {
          id: 'EV-2',
          lane: 'npu',
          category: 'job',
          jobState: 'running',
          refId: 'E-001',
          label: 'E-001 running',
          at: '2026-12-26T10:46:00Z'
        },
        {
          id: 'EV-3',
          lane: 'npu',
          category: 'job',
          jobState: 'completed',
          refId: 'E-001',
          label: 'E-001 done',
          at: '2026-12-26T11:17:00Z'
        },
        {
          id: 'EV-4',
          lane: 'npu',
          category: 'job',
          jobState: 'running',
          refId: 'E-002',
          label: 'E-002 running',
          at: '2026-12-26T12:00:00Z'
        },
        {
          id: 'EV-5',
          lane: 'npu',
          category: 'job',
          jobState: 'completed',
          refId: 'E-002',
          label: 'E-002 done',
          at: '2026-12-26T12:02:00Z'
        }
      ]
    }
    const periodSplitA = computeBoardAnalytics(splitPeriodBoard)
    assert.equal(periodSplitA.currentNpuQueueSharePct, 0)
    assert.equal(periodSplitA.insight.title, '实验进展正常')
    assert.match(periodSplitA.insight.message, /当期 NPU 运行 2m \/ 排队 0m（排队占比 0%）/)
    const splitMd = buildBoardMarkdownReport(splitPeriodBoard)
    assert.match(
      splitMd,
      /当期 NPU 运行 2m \/ 排队 0m（排队占比 0%） · 历史累计 运行 33m \/ 排队 46m/
    )
  })

  it('aligns board & export with ledger on extra ranking rejection, missing guard metric, and revoked last guard', () => {
    const mkBoard = (
      guards: NonNullable<BoardData['scenario']>['guards'],
      expPatch: Record<string, unknown>
    ): BoardData => ({
      scenario: { guards },
      mainline: {
        version: 'V0',
        primaryMetric: {
          name: '输出吞吐',
          unit: 'tok/s',
          direction: 'higher_is_better',
          baseline: 1785.67,
          value: 1785.67,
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
          recomputedMetrics: { output_throughput: 1785.67, p90_tpot_ms: 7.548 },
          guardResults: [
            { metric: 'p90_tpot_ms', name: 'P90 TPOT', value: 7.548, max: 10, passed: true }
          ],
          accuracyPassed: true,
          verdicts: { search_valid: true, ranking_qualified: true, target_met: true },
          ...expPatch
        }
      ]
    })

    // Row 2: explicit extra ranking constraint failure MUST NOT report targetMet in board or Markdown!
    const extraRejectBoard = mkBoard(
      [{ key: 'p90_tpot_ms', name: 'P90 TPOT', unit: 'ms', max: 10 }],
      {
        extraRankingConstraintsPassed: false,
        verdicts: { search_valid: true, ranking_qualified: false, target_met: false }
      }
    )
    const extraA = computeBoardAnalytics(extraRejectBoard)
    assert.equal(extraA.qualification.rankingQualified, false)
    assert.equal(extraA.qualification.targetMet, false)
    assert.doesNotMatch(buildBoardMarkdownReport(extraRejectBoard), /（已达目标）/)

    // Row 3: required guard metric missing from recomputedMetrics MUST fail qualification (never silently skip!)
    const missingGuardBoard = mkBoard(
      [{ key: 'p90_tpot_ms', name: 'P90 TPOT', unit: 'ms', max: 10 }],
      {
        recomputedMetrics: { output_throughput: 1785.67 },
        verdicts: { search_valid: true, ranking_qualified: false, target_met: false }
      }
    )
    const missA = computeBoardAnalytics(missingGuardBoard)
    assert.equal(missA.qualification.rankingQualified, false)
    assert.equal(missA.qualification.targetMet, false)
    assert.match(missA.qualification.guardViolationText || '', /缺少必检护栏指标/)
    assert.doesNotMatch(buildBoardMarkdownReport(missingGuardBoard), /（已达目标）/)

    // Row 5: deleting last guard (guards: []) clears stale recorded guard failure cleanly!
    const revokedGuardBoard = mkBoard([], {
      guardResults: [
        { metric: 'p90_tpot_ms', name: 'P90 TPOT', value: 7.548, max: 7, passed: false }
      ],
      verdicts: { search_valid: true, ranking_qualified: false, target_met: false }
    })
    const revA = computeBoardAnalytics(revokedGuardBoard)
    assert.equal(revA.qualification.rankingQualified, true)
    assert.equal(revA.qualification.targetMet, true)
    assert.equal(revA.qualification.guardViolationText, null)
  })

  it('exports updated hardware, device count, framework, and card/rule versions consistently in Markdown', () => {
    const board: BoardData = {
      project: 'Env Update Export',
      revision: 9,
      scenario: {
        hardware: 'SIMULATED-B × 2（环境档案：lab-r7）',
        envProfile: {
          env: 'lab-r7',
          hardware: 'SIMULATED-B',
          framework: 'SIMULATED-2',
          devices: 2
        },
        devices: 2,
        ruleVersion: 2,
        experimentCard: { id: 'demo-exp', cardVersion: 2, env: 'lab-r7' }
      },
      mainline: { version: 'V0', primaryMetric: { name: '吞吐', unit: 'tok/s', value: null } }
    }
    const md = buildBoardMarkdownReport(board)
    assert.match(md, /卡 v2 \/ 规则 r2/)
    assert.match(md, /运行环境\*\*：SIMULATED-B × 2（环境档案：lab-r7） · 框架 SIMULATED-2/)
  })
})
