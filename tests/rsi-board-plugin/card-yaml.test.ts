import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import {
  parseCardYaml,
  parseSimpleYaml,
  renderCardIntakeSnippet,
  serializeCardYaml,
  validateCardDraft
} from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/card-editor/card-yaml.ts'

function asRecord(v: unknown): Record<string, unknown> {
  assert.ok(v && typeof v === 'object' && !Array.isArray(v))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: verified non-null non-array object immediately above.
  return v as Record<string, unknown>
}

function asRecordList(v: unknown): Record<string, unknown>[] {
  assert.ok(Array.isArray(v))
  return v.map((item) => asRecord(item))
}

describe('experiment card YAML codec and validator', () => {
  it('parses the bundled newFiles template and validates cleanly with round-trip parity', () => {
    const templatePath = resolve(
      import.meta.dirname,
      '../../resources/plugins/launch/stablyai.orca-rsi-board/templates/experiment-card.serving-experiment.yaml'
    )
    const raw = readFileSync(templatePath, 'utf8')
    const { card, parseError } = parseCardYaml(raw)
    assert.equal(parseError, null)
    assert.ok(card)
    assert.deepEqual(validateCardDraft(card), [])

    const serialized = serializeCardYaml(card)
    assert.doesNotMatch(serialized, /\[object Object\]/)
    const reparsed = parseCardYaml(serialized)
    assert.equal(reparsed.parseError, null)
    assert.deepEqual(reparsed.card, card)

    const snippet = renderCardIntakeSnippet(card)
    assert.match(snippet, /@serving-coordinator/)
    assert.match(snippet, new RegExp(card.id))
  })

  it('preserves nested knowledge routing and arrays losslessly when editing title on a Serving card', () => {
    const raw = [
      'id: serving-kb-roundtrip',
      'card_version: 1',
      'title: 初始标题',
      'env: a5-vllm-ascend',
      'source: {repo: /repo/vllm, commit: 6892880d89c54f1234567890abcdef1234567890}',
      'model: {weights: /weights/model, dtype: bf16}',
      'devices: 1',
      'workload: {input_tokens: 1024, output_tokens: 512, concurrency: 8, requests: 16, warmups: 1}',
      'metric: {primary: output_throughput_tok_s, name: 输出吞吐, unit: tok/s, direction: maximize, target: 2500}',
      'guards: [{metric: tpot_p90_ms, name: P90 词元间隔, unit: ms, max: 10}]',
      'accuracy: {suite: patrick-100-v1, min_correct: 6, max_errors: 0}',
      'tunable: [调度参数, 编译图模式]',
      'frozen: [权重, 负载]',
      'budget: {wall_hours: 12, npu_jobs: 24}',
      'knowledge:',
      '  add:',
      '    - {id: custom-notes, type: markdown, path: ~/kb/notes, roles: [designer, implementer], priority: 75, weight: 1.2}',
      '  remove: [old-kb]',
      '  routing:',
      '    mode: waterfall',
      '    min_hits: 2',
      '    max_sources_per_query: 2',
      '    fallback: [cannbot-official]',
      '    add_rules:',
      '      - {id: kda-first, match: [kda, gdn], targets: [custom-notes, cannbot-official], boost: 1.5}'
    ].join('\n')

    const parsed = parseCardYaml(raw)
    assert.equal(parsed.parseError, null)
    assert.ok(parsed.card)
    assert.deepEqual(validateCardDraft(parsed.card), [])

    // Simulate user editing only the title in the form editor
    parsed.card.title = '修改后的标题'
    const saved = serializeCardYaml(parsed.card)
    assert.doesNotMatch(saved, /\[object Object\]/)

    const reparsed = parseCardYaml(saved)
    assert.equal(reparsed.parseError, null)
    assert.deepEqual(reparsed.card, parsed.card)

    const rawAgain = parseSimpleYaml(saved)
    const kb = asRecord(rawAgain.knowledge)
    assert.deepEqual(kb.remove, ['old-kb'])
    assert.equal(asRecordList(kb.add)[0].id, 'custom-notes')
    const routing = asRecord(kb.routing)
    assert.equal(routing.mode, 'waterfall')
    assert.equal(routing.max_sources_per_query, 2)
    assert.equal(asRecordList(routing.add_rules)[0].id, 'kda-first')
  })

  it('validates and round-trips the operator pack card from docs/operator-card-dryrun.md losslessly', () => {
    const operatorYaml = [
      'id: ascendc-op-pilot',
      'pack: operator',
      'card_version: 1',
      'title: Ascend C 算子双轨道单卡试点优化（MatMul NZ + Fused RMSNorm）',
      'env: a5-cann-opdev',
      'source: {repo: /work/op-pilot/ascendc-ops, commit: 9f8e7d6c5b4a32109f8e7d6c5b4a32109f8e7d6c}',
      'devices: 1',
      'tracks: [matmul_nz_bf16, fused_rmsnorm_swiglu]',
      'shapes:',
      '  - {name: decode_m16, m: 16, n: 4096, k: 4096, dtype: bf16}',
      '  - {name: decode_m64, m: 64, n: 4096, k: 4096, dtype: bf16}',
      '  - {name: prefill_m1024, m: 1024, n: 4096, k: 4096, dtype: bf16}',
      '  - {name: prefill_m4096, m: 4096, n: 4096, k: 4096, dtype: bf16}',
      'metric: {primary: geomean_speedup, name: 几何平均加速比, unit: x, direction: maximize, target: 1.35}',
      'guards:',
      '  - {metric: worst_shape_speedup, name: 最差 Shape 加速比, unit: x, direction: maximize, min: 0.98}',
      '  - {metric: ub_peak_kb, name: UB 峰值占用, unit: KB, direction: minimize, max: 192}',
      'secondary_metrics:',
      '  - {metric: aicore_cube_util_pct, name: Cube 利用率, unit: "%", direction: maximize}',
      'accuracy: {mode: golden_compare, atol: 1e-3, rtol: 1e-3}',
      'tunable: [tiling 切分参数, 双缓冲深度, 向量化指令排布, 核函数 Ascend C 源码]',
      'frozen: [输入输出张量布局, BF16 数值规格, 冻结 4 组 Shape, Golden 参考实现]',
      'budget: {wall_hours: 16, npu_jobs: 80}',
      'knowledge:',
      '  add:',
      '    - {id: op-drafts, type: draft-cards, path: kb-drafts/, roles: [designer, implementer, auditor], writable: true, priority: 60, weight: 0.95, domains: [operator, tiling, lessons]}',
      '    - {id: ascendc-notes, type: markdown, path: ~/kb/ascendc-notes, roles: [designer, implementer], priority: 80, weight: 1.1, domains: [ascendc, tiling, ub], triggers: [double_buffer, l0a, l0b, pipe_m]}',
      '  remove: [legacy-tbe-notes]',
      '  routing:',
      '    mode: waterfall',
      '    min_hits: 2',
      '    max_sources_per_query: 3',
      '    fallback: [cannbot-official]',
      '    add_rules:',
      '      - {id: op-tiling-first, match: [tiling, ub, double_buffer, l0a, l0b], targets: [ascendc-notes, op-drafts, cannbot-official], boost: 1.4}',
      '      - {id: op-reviewer-official, roles: [reviewer], targets: [cannbot-official], stop_on_match: true}',
      'notes: 纸面推演样例'
    ].join('\n')

    const parsed = parseCardYaml(operatorYaml)
    assert.equal(parsed.parseError, null)
    assert.ok(parsed.card)
    assert.equal(parsed.card.pack, 'operator')
    assert.equal(parsed.card.hasModel, false)
    assert.equal(parsed.card.hasWorkload, false)
    assert.equal(parsed.card.accuracy.mode, 'golden_compare')
    assert.equal(parsed.card.accuracy.atol, 0.001)
    assert.equal(parsed.card.accuracy.rtol, 0.001)
    assert.deepEqual(validateCardDraft(parsed.card), [])

    // Edit title and save -> verify zero corruption & no bogus model/workload blocks injected
    parsed.card.title = 'Ascend C 算子双轨道优化（修订版）'
    const saved = serializeCardYaml(parsed.card)
    assert.doesNotMatch(saved, /\[object Object\]/)
    assert.doesNotMatch(saved, /^model:/m)
    assert.doesNotMatch(saved, /^workload:/m)

    const reparsed = parseCardYaml(saved)
    assert.equal(reparsed.parseError, null)
    assert.deepEqual(reparsed.card, parsed.card)
    assert.deepEqual(validateCardDraft(reparsed.card!), [])

    const snippet = renderCardIntakeSnippet(reparsed.card!)
    assert.match(snippet, /@operator-coordinator/)
    assert.match(snippet, /共 4 组 Shape/)
    assert.match(snippet, /golden_compare/)
  })

  it('preserves unknown nested sub-fields inside source, model, workload, guards, and budget on title edit', () => {
    const raw = [
      'id: subfields-roundtrip',
      'card_version: 1',
      'title: 原标题',
      'env: a5-vllm-ascend',
      'source:',
      '  repo: /repo/vllm-ascend',
      '  commit: 6892880d89c577b8baff234078fe79e520a6928e',
      '  submodules:',
      '    - {name: triton-ascend, rev: deadbeef1234}',
      'model: {weights: /weights/k3, dtype: bf16, revision: r20261226, optional_ref: null, empty_tag: ""}',
      'devices: 1',
      'workload: {input_tokens: 1024, output_tokens: 256, concurrency: 8, requests: 16, warmups: 1, seed: 42}',
      'metric: {primary: output_throughput, name: 吞吐, unit: tok/s, direction: maximize, target: 2500}',
      'guards: [{metric: p90_tpot_ms, name: P90 TPOT, unit: ms, max: 10, note: 严控尾延迟}]',
      'accuracy: {suite: patrick-100-v1, min_correct: 6, max_errors: 0}',
      'tunable: [调度参数]',
      'frozen: [权重]',
      'budget: {wall_hours: 12, npu_jobs: 20, retries: 2}'
    ].join('\n')

    const parsed = parseCardYaml(raw)
    assert.equal(parsed.parseError, null)
    assert.ok(parsed.card)
    parsed.card.title = '新标题'
    const saved = serializeCardYaml(parsed.card)
    assert.doesNotMatch(saved, /\[object Object\]/)
    const reparsedRaw = parseSimpleYaml(saved)
    assert.deepEqual(asRecord(reparsedRaw.source).submodules, [
      { name: 'triton-ascend', rev: 'deadbeef1234' }
    ])
    const repModel = asRecord(reparsedRaw.model)
    assert.equal(repModel.revision, 'r20261226')
    assert.equal(repModel.optional_ref, null)
    assert.equal(repModel.empty_tag, '')
    assert.equal(asRecord(reparsedRaw.workload).seed, 42)
    assert.equal(asRecord(reparsedRaw.budget).retries, 2)
    assert.equal(asRecordList(reparsedRaw.guards)[0].note, '严控尾延迟')
  })

  it('preserves all-digit 40-char commit SHA as string and reports missing required fields', () => {
    const raw = [
      'id: demo-exp-1',
      'card_version: 2',
      'title: 单卡试点测试',
      'env: a5-vllm-ascend',
      `source: {repo: /repo, commit: ${'1'.repeat(40)}}`,
      'model: {weights: /weights, dtype: bf16}',
      'devices: 1',
      'workload: {input_tokens: 1024, output_tokens: 256, concurrency: 8, requests: 16, warmups: 1}',
      'metric: {primary: throughput, name: 吞吐率, unit: tok/s, direction: maximize, target: 1500}',
      'guards: [{metric: latency_p90, name: P90 延迟, unit: ms, max: 15}]',
      'accuracy: {suite: smoke-v1, min_correct: 5, max_errors: 0}',
      'tunable: [调度参数]',
      'frozen: [权重]',
      'budget: {wall_hours: 12, npu_jobs: 20}'
    ].join('\n')

    const { card, parseError } = parseCardYaml(raw)
    assert.equal(parseError, null)
    assert.ok(card)
    assert.equal(card.source.commit, '1'.repeat(40))
    assert.deepEqual(validateCardDraft(card), [])

    card.devices = 0
    card.workload.requests = 4
    card.tunable = []
    card.accuracy.min = null
    card.accuracy.min_correct = null
    const errs = validateCardDraft(card)
    assert.ok(errs.length >= 4)
    assert.ok(errs.some((e) => e.includes('devices')))
    assert.ok(errs.some((e) => e.includes('workload.requests')))
    assert.ok(errs.some((e) => e.includes('tunable')))
    assert.ok(errs.some((e) => e.includes('accuracy')))
  })
})
