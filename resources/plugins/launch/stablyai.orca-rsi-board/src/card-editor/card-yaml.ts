// Browser-safe Experiment Card codec, lossless serializer, and multi-pack validator.
// Mirrors core/skills/experiment-intake/scripts/card.mjs with zero Node.js dependencies
// and zero hardcoded single-task fields.
import {
  formatInlineList,
  formatInlineMap,
  formatTopScalar,
  parseSimpleYaml,
  serializeYamlField
} from './simple-yaml'
import { shouldEmitWorkload } from './card-validate'

export { parseSimpleYaml } from './simple-yaml'
export { isToleranceAccuracy, renderCardIntakeSnippet, validateCardDraft } from './card-validate'

export type GuardItem = {
  metric: string
  name?: string
  unit?: string
  direction?: string
  min?: number | null
  max?: number | null
  extra?: Record<string, unknown>
}

export type SecondaryMetricItem = {
  metric: string
  name?: string
  unit?: string
  direction?: string
  extra?: Record<string, unknown>
}

export type ExperimentCardDraft = {
  id: string
  pack?: string
  card_version: number
  title: string
  env: string
  source: {
    repo: string
    commit: string
    extra?: Record<string, unknown>
  }
  model: {
    weights: string
    dtype: string
    served_name?: string
    extra?: Record<string, unknown>
  }
  hasModel?: boolean
  devices: number | null
  workload: {
    input_tokens: number | null
    output_tokens: number | null
    concurrency: number | null
    requests: number | null
    warmups: number | null
    extra?: Record<string, unknown>
  }
  hasWorkload?: boolean
  metric: {
    primary: string
    name?: string
    unit?: string
    direction: string
    target?: number | null
    extra?: Record<string, unknown>
  }
  guards: GuardItem[]
  secondary_metrics: SecondaryMetricItem[]
  accuracy: {
    suite: string
    min?: number | null
    min_correct?: number | null
    max_errors?: number | null
    mode?: string
    atol?: number | null
    rtol?: number | null
    extra?: Record<string, unknown>
  }
  tunable: string[]
  frozen: string[]
  budget: {
    wall_hours: number | null
    npu_jobs: number | null
    extra?: Record<string, unknown>
  }
  notes: string
  extraKeys?: Record<string, unknown>
}

const KNOWN_TOP_KEYS = new Set([
  'id',
  'pack',
  'card_version',
  'title',
  'env',
  'source',
  'model',
  'devices',
  'workload',
  'metric',
  'guards',
  'secondary_metrics',
  'accuracy',
  'tunable',
  'frozen',
  'budget',
  'notes'
])

const KNOWN_ACC_KEYS = new Set(['suite', 'min', 'min_correct', 'max_errors', 'mode', 'atol', 'rtol'])
const KNOWN_SOURCE_KEYS = new Set(['repo', 'commit'])
const KNOWN_MODEL_KEYS = new Set(['weights', 'dtype', 'served_name'])
const KNOWN_WL_KEYS = new Set(['input_tokens', 'output_tokens', 'concurrency', 'requests', 'warmups'])
const KNOWN_METRIC_KEYS = new Set(['primary', 'name', 'unit', 'direction', 'target'])
const KNOWN_GUARD_KEYS = new Set(['metric', 'name', 'unit', 'direction', 'min', 'max'])
const KNOWN_SEC_KEYS = new Set(['metric', 'name', 'unit', 'direction'])
const KNOWN_BUDGET_KEYS = new Set(['wall_hours', 'npu_jobs'])

function pickExtra(rec: Record<string, unknown>, known: Set<string>): Record<string, unknown> | undefined {
  const extra: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(rec)) {
    if (!known.has(k)) {
      extra[k] = v
    }
  }
  return Object.keys(extra).length > 0 ? extra : undefined
}

function asRecord(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    return {}
  }
  return Object.fromEntries(Object.entries(v))
}

function asStr(v: unknown): string {
  if (v === null || v === undefined) {
    return ''
  }
  return String(v)
}

function asNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return v
  }
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    if (Number.isFinite(n)) {
      return n
    }
  }
  return null
}

function asStrList(v: unknown): string[] {
  if (!Array.isArray(v)) {
    return []
  }
  return v.map((x) => String(x ?? '').trim()).filter(Boolean)
}

export function parseCardYaml(text: string): { card: ExperimentCardDraft | null; parseError: string | null } {
  try {
    const raw = parseSimpleYaml(text)
    const src = asRecord(raw.source)
    const hasModel = raw.model !== undefined && raw.model !== null
    const model = asRecord(raw.model)
    const hasWorkload = raw.workload !== undefined && raw.workload !== null
    const wl = asRecord(raw.workload)
    const metric = asRecord(raw.metric)
    const acc = asRecord(raw.accuracy)
    const budget = asRecord(raw.budget)

    const guardsRaw = Array.isArray(raw.guards) ? raw.guards : []
    const guards: GuardItem[] = guardsRaw
      .map((item) => {
        const g = asRecord(item)
        const extra = pickExtra(g, KNOWN_GUARD_KEYS)
        return {
          metric: asStr(g.metric),
          name: asStr(g.name) || undefined,
          unit: asStr(g.unit) || undefined,
          direction: asStr(g.direction) || undefined,
          min: asNum(g.min),
          max: asNum(g.max),
          ...(extra ? { extra } : {})
        }
      })
      .filter((g) => g.metric || g.name || g.min !== null || g.max !== null)

    const secRaw = Array.isArray(raw.secondary_metrics) ? raw.secondary_metrics : []
    const secondary_metrics: SecondaryMetricItem[] = secRaw
      .map((item) => {
        const s = asRecord(item)
        const extra = pickExtra(s, KNOWN_SEC_KEYS)
        return {
          metric: asStr(s.metric),
          name: asStr(s.name) || undefined,
          unit: asStr(s.unit) || undefined,
          direction: asStr(s.direction) || undefined,
          ...(extra ? { extra } : {})
        }
      })
      .filter((s) => s.metric || s.name)

    const srcExtra = pickExtra(src, KNOWN_SOURCE_KEYS)
    const modelExtra = pickExtra(model, KNOWN_MODEL_KEYS)
    const wlExtra = pickExtra(wl, KNOWN_WL_KEYS)
    const metricExtra = pickExtra(metric, KNOWN_METRIC_KEYS)
    const accExtra = pickExtra(acc, KNOWN_ACC_KEYS)
    const budgetExtra = pickExtra(budget, KNOWN_BUDGET_KEYS)
    const extraKeys = pickExtra(raw, KNOWN_TOP_KEYS)

    const rawPack = asStr(raw.pack).trim()
    const card: ExperimentCardDraft = {
      id: asStr(raw.id),
      ...(rawPack ? { pack: rawPack } : {}),
      card_version: asNum(raw.card_version) ?? 1,
      title: asStr(raw.title),
      env: asStr(raw.env),
      source: {
        repo: asStr(src.repo),
        commit: asStr(src.commit),
        ...(srcExtra ? { extra: srcExtra } : {})
      },
      model: {
        weights: asStr(model.weights),
        dtype: asStr(model.dtype),
        served_name: asStr(model.served_name) || undefined,
        ...(modelExtra ? { extra: modelExtra } : {})
      },
      hasModel,
      devices: asNum(raw.devices),
      workload: {
        input_tokens: asNum(wl.input_tokens),
        output_tokens: asNum(wl.output_tokens),
        concurrency: asNum(wl.concurrency),
        requests: asNum(wl.requests),
        warmups: asNum(wl.warmups),
        ...(wlExtra ? { extra: wlExtra } : {})
      },
      hasWorkload,
      metric: {
        primary: asStr(metric.primary),
        name: asStr(metric.name) || undefined,
        unit: asStr(metric.unit) || undefined,
        direction: asStr(metric.direction) || 'maximize',
        target: asNum(metric.target),
        ...(metricExtra ? { extra: metricExtra } : {})
      },
      guards,
      secondary_metrics,
      accuracy: {
        suite: asStr(acc.suite),
        min: asNum(acc.min),
        min_correct: asNum(acc.min_correct),
        max_errors: asNum(acc.max_errors),
        mode: asStr(acc.mode) || undefined,
        atol: asNum(acc.atol),
        rtol: asNum(acc.rtol),
        ...(accExtra ? { extra: accExtra } : {})
      },
      tunable: asStrList(raw.tunable),
      frozen: asStrList(raw.frozen),
      budget: {
        wall_hours: asNum(budget.wall_hours),
        npu_jobs: asNum(budget.npu_jobs),
        ...(budgetExtra ? { extra: budgetExtra } : {})
      },
      notes: asStr(raw.notes),
      extraKeys
    }
    return { card, parseError: null }
  } catch (err) {
    return { card: null, parseError: err instanceof Error ? err.message : String(err) }
  }
}

function shouldEmitModel(card: ExperimentCardDraft): boolean {
  return Boolean(
    card.hasModel ||
      card.model.weights.trim() ||
      card.model.dtype.trim() ||
      card.model.served_name?.trim()
  )
}

function isInlineSafeVal(v: unknown): boolean {
  if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean') {
    return true
  }
  if (typeof v === 'string') {
    return !v.includes('\n')
  }
  if (Array.isArray(v)) {
    return v.every((item) => typeof item !== 'object' || item === null)
  }
  return false
}

function serializeSectionMap(
  key: string,
  entries: [string, unknown][],
  extra?: Record<string, unknown>
): string[] {
  const merged: [string, unknown][] = entries.filter(([, v]) => v !== undefined && v !== null && v !== '')
  if (extra) {
    for (const [ek, ev] of Object.entries(extra)) {
      if (ev !== undefined) {
        merged.push([ek, ev])
      }
    }
  }
  if (merged.every(([, v]) => isInlineSafeVal(v))) {
    return [`${key}: ${formatInlineMap(merged, true)}`]
  }
  return serializeYamlField(key, Object.fromEntries(merged), 0)
}

function appendEntriesWithExtra(
  entries: [string, unknown][],
  extra?: Record<string, unknown>
): [string, unknown][] {
  const base = entries.filter(([, v]) => v !== undefined && v !== null && v !== '')
  if (!extra) {
    return base
  }
  return [...base, ...Object.entries(extra).filter(([, v]) => v !== undefined)]
}

export function serializeCardYaml(card: ExperimentCardDraft): string {
  const lines: string[] = []
  lines.push(`id: ${formatTopScalar(card.id.trim())}`)
  if (card.pack?.trim()) {
    lines.push(`pack: ${formatTopScalar(card.pack.trim())}`)
  }
  lines.push(
    `card_version: ${Number.isInteger(card.card_version) && card.card_version >= 1 ? card.card_version : 1}`
  )
  lines.push(`title: ${formatTopScalar(card.title.trim())}`)
  lines.push(`env: ${formatTopScalar(card.env.trim())}`)
  lines.push(
    ...serializeSectionMap(
      'source',
      [
        ['repo', card.source.repo.trim()],
        ['commit', card.source.commit.trim()]
      ],
      card.source.extra
    )
  )
  if (shouldEmitModel(card)) {
    lines.push(
      ...serializeSectionMap(
        'model',
        [
          ['weights', card.model.weights.trim()],
          ['dtype', card.model.dtype.trim()],
          ['served_name', card.model.served_name?.trim() || undefined]
        ],
        card.model.extra
      )
    )
  }
  lines.push(`devices: ${card.devices ?? 1}`)
  if (shouldEmitWorkload(card)) {
    lines.push(
      ...serializeSectionMap(
        'workload',
        [
          ['input_tokens', card.workload.input_tokens],
          ['output_tokens', card.workload.output_tokens],
          ['concurrency', card.workload.concurrency],
          ['requests', card.workload.requests],
          ['warmups', card.workload.warmups]
        ],
        card.workload.extra
      )
    )
  }
  lines.push(
    ...serializeSectionMap(
      'metric',
      [
        ['primary', card.metric.primary.trim()],
        ['name', card.metric.name?.trim() || undefined],
        ['unit', card.metric.unit?.trim() || undefined],
        ['direction', card.metric.direction.trim()],
        ['target', card.metric.target]
      ],
      card.metric.extra
    )
  )
  const guardsFormatted = card.guards.map((g) =>
    formatInlineMap(
      appendEntriesWithExtra(
        [
          ['metric', g.metric.trim()],
          ['name', g.name?.trim() || undefined],
          ['unit', g.unit?.trim() || undefined],
          ['direction', g.direction?.trim() || undefined],
          ['min', g.min],
          ['max', g.max]
        ],
        g.extra
      ),
      true
    )
  )
  lines.push(`guards: [${guardsFormatted.join(', ')}]`)

  if (card.secondary_metrics.length > 0) {
    const secFormatted = card.secondary_metrics.map((s) =>
      formatInlineMap(
        appendEntriesWithExtra(
          [
            ['metric', s.metric.trim()],
            ['name', s.name?.trim() || undefined],
            ['unit', s.unit?.trim() || undefined],
            ['direction', s.direction?.trim() || undefined]
          ],
          s.extra
        ),
        true
      )
    )
    lines.push(`secondary_metrics: [${secFormatted.join(', ')}]`)
  }

  lines.push(
    ...serializeSectionMap(
      'accuracy',
      [
        ['mode', card.accuracy.mode?.trim() || undefined],
        ['suite', card.accuracy.suite.trim() || undefined],
        ['min', card.accuracy.min],
        ['min_correct', card.accuracy.min_correct],
        ['max_errors', card.accuracy.max_errors],
        ['atol', card.accuracy.atol],
        ['rtol', card.accuracy.rtol]
      ],
      card.accuracy.extra
    )
  )
  lines.push(`tunable: ${formatInlineList(card.tunable)}`)
  lines.push(`frozen: ${formatInlineList(card.frozen)}`)
  lines.push(
    ...serializeSectionMap(
      'budget',
      [
        ['wall_hours', card.budget.wall_hours],
        ['npu_jobs', card.budget.npu_jobs]
      ],
      card.budget.extra
    )
  )
  if (card.extraKeys) {
    for (const [k, v] of Object.entries(card.extraKeys)) {
      lines.push(...serializeYamlField(k, v, 0))
    }
  }
  if (card.notes.trim()) {
    lines.push(`notes: ${formatTopScalar(card.notes.trim())}`)
  }
  return `${lines.join('\n')}\n`
}
