// Experiment Card YAML codec, validator, and chat confirmation snippet renderer.
import { isPlainRecord, parseSimpleYaml } from './simple-yaml'

export { parseSimpleYaml } from './simple-yaml'

export type GuardItem = {
  metric: string
  name?: string
  unit?: string
  direction?: string
  min?: number | null
  max?: number | null
}

export type SecondaryMetricItem = {
  metric: string
  name?: string
  unit?: string
  direction?: string
}

export type ExperimentCardDraft = {
  id: string
  card_version: number
  title: string
  env: string
  source: { repo: string; commit: string }
  model: { weights: string; dtype: string; served_name?: string }
  devices: number | null
  workload: {
    input_tokens: number | null
    output_tokens: number | null
    concurrency: number | null
    requests: number | null
    warmups: number | null
  }
  metric: {
    primary: string
    name?: string
    unit?: string
    direction: string
    target?: number | null
  }
  guards: GuardItem[]
  secondary_metrics: SecondaryMetricItem[]
  accuracy: {
    suite: string
    min?: number | null
    min_correct?: number | null
    max_errors?: number | null
  }
  tunable: string[]
  frozen: string[]
  budget: { wall_hours: number | null; npu_jobs: number | null }
  notes: string
  extraKeys?: Record<string, unknown>
}

const KNOWN_TOP_KEYS = new Set([
  'id',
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

function asRecord(v: unknown): Record<string, unknown> {
  return isPlainRecord(v) ? v : {}
}

function asStr(v: unknown): string {
  return v === null || v === undefined ? '' : String(v)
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
  return Array.isArray(v) ? v.map((x) => String(x ?? '').trim()).filter(Boolean) : []
}

export function parseCardYaml(text: string): { card: ExperimentCardDraft | null; parseError: string | null } {
  try {
    const raw = parseSimpleYaml(text)
    const src = asRecord(raw.source)
    const model = asRecord(raw.model)
    const wl = asRecord(raw.workload)
    const metric = asRecord(raw.metric)
    const acc = asRecord(raw.accuracy)
    const budget = asRecord(raw.budget)

    const guards: GuardItem[] = (Array.isArray(raw.guards) ? raw.guards : [])
      .map((item) => {
        const g = asRecord(item)
        return {
          metric: asStr(g.metric),
          name: asStr(g.name) || undefined,
          unit: asStr(g.unit) || undefined,
          direction: asStr(g.direction) || undefined,
          min: asNum(g.min),
          max: asNum(g.max)
        }
      })
      .filter((g) => g.metric || g.name || g.min !== null || g.max !== null)

    const secondary_metrics: SecondaryMetricItem[] = (Array.isArray(raw.secondary_metrics) ? raw.secondary_metrics : [])
      .map((item) => {
        const s = asRecord(item)
        return {
          metric: asStr(s.metric),
          name: asStr(s.name) || undefined,
          unit: asStr(s.unit) || undefined,
          direction: asStr(s.direction) || undefined
        }
      })
      .filter((s) => s.metric || s.name)

    const extraKeys: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (!KNOWN_TOP_KEYS.has(k)) {
        extraKeys[k] = v
      }
    }

    const card: ExperimentCardDraft = {
      id: asStr(raw.id),
      card_version: asNum(raw.card_version) ?? 1,
      title: asStr(raw.title),
      env: asStr(raw.env),
      source: { repo: asStr(src.repo), commit: asStr(src.commit) },
      model: { weights: asStr(model.weights), dtype: asStr(model.dtype), served_name: asStr(model.served_name) || undefined },
      devices: asNum(raw.devices),
      workload: {
        input_tokens: asNum(wl.input_tokens),
        output_tokens: asNum(wl.output_tokens),
        concurrency: asNum(wl.concurrency),
        requests: asNum(wl.requests),
        warmups: asNum(wl.warmups)
      },
      metric: {
        primary: asStr(metric.primary),
        name: asStr(metric.name) || undefined,
        unit: asStr(metric.unit) || undefined,
        direction: asStr(metric.direction) || 'maximize',
        target: asNum(metric.target)
      },
      guards,
      secondary_metrics,
      accuracy: {
        suite: asStr(acc.suite),
        min: asNum(acc.min),
        min_correct: asNum(acc.min_correct),
        max_errors: asNum(acc.max_errors)
      },
      tunable: asStrList(raw.tunable),
      frozen: asStrList(raw.frozen),
      budget: { wall_hours: asNum(budget.wall_hours), npu_jobs: asNum(budget.npu_jobs) },
      notes: asStr(raw.notes),
      extraKeys: Object.keys(extraKeys).length > 0 ? extraKeys : undefined
    }
    return { card, parseError: null }
  } catch (err) {
    return { card: null, parseError: err instanceof Error ? err.message : String(err) }
  }
}

function formatFlowScalar(val: unknown): string {
  if (val === null || val === undefined) {
    return 'null'
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return String(val)
  }
  const s = String(val)
  if (s === '') {
    return '""'
  }
  if (
    /[,[\]{}#:"'\n\r]/.test(s) ||
    /^\s|\s$/.test(s) ||
    ['true', 'false', 'null', '~'].includes(s) ||
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)
  ) {
    return JSON.stringify(s)
  }
  return s
}

function formatTopScalar(val: string): string {
  if (!val) {
    return '""'
  }
  if (val.includes('\n')) {
    return `|\n${val.split('\n').map((l) => `  ${l}`).join('\n')}`
  }
  if (/^[\s[{'"#]|:\s|\s#|\s$/.test(val) || ['true', 'false', 'null', '~'].includes(val)) {
    return JSON.stringify(val)
  }
  return val
}

function formatInlineMap(entries: [string, unknown][]): string {
  const filtered = entries.filter(([, v]) => v !== undefined && v !== null && v !== '')
  return `{${filtered.map(([k, v]) => `${k}: ${formatFlowScalar(v)}`).join(', ')}}`
}

function formatInlineList(items: string[]): string {
  return `[${items.map((x) => formatFlowScalar(x)).join(', ')}]`
}

export function serializeCardYaml(card: ExperimentCardDraft): string {
  const lines: string[] = [
    `id: ${formatTopScalar(card.id.trim())}`,
    `card_version: ${Number.isInteger(card.card_version) && card.card_version >= 1 ? card.card_version : 1}`,
    `title: ${formatTopScalar(card.title.trim())}`,
    `env: ${formatTopScalar(card.env.trim())}`,
    `source: ${formatInlineMap([['repo', card.source.repo.trim()], ['commit', card.source.commit.trim()]])}`,
    `model: ${formatInlineMap([['weights', card.model.weights.trim()], ['dtype', card.model.dtype.trim()], ['served_name', card.model.served_name?.trim() || undefined]])}`,
    `devices: ${card.devices ?? 1}`,
    `workload: ${formatInlineMap([
      ['input_tokens', card.workload.input_tokens],
      ['output_tokens', card.workload.output_tokens],
      ['concurrency', card.workload.concurrency],
      ['requests', card.workload.requests],
      ['warmups', card.workload.warmups]
    ])}`,
    `metric: ${formatInlineMap([
      ['primary', card.metric.primary.trim()],
      ['name', card.metric.name?.trim() || undefined],
      ['unit', card.metric.unit?.trim() || undefined],
      ['direction', card.metric.direction.trim()],
      ['target', card.metric.target]
    ])}`
  ]
  const guardsFormatted = card.guards.map((g) =>
    formatInlineMap([
      ['metric', g.metric.trim()],
      ['name', g.name?.trim() || undefined],
      ['unit', g.unit?.trim() || undefined],
      ['direction', g.direction?.trim() || undefined],
      ['min', g.min],
      ['max', g.max]
    ])
  )
  lines.push(`guards: [${guardsFormatted.join(', ')}]`)
  if (card.secondary_metrics.length > 0) {
    const secFormatted = card.secondary_metrics.map((s) =>
      formatInlineMap([
        ['metric', s.metric.trim()],
        ['name', s.name?.trim() || undefined],
        ['unit', s.unit?.trim() || undefined],
        ['direction', s.direction?.trim() || undefined]
      ])
    )
    lines.push(`secondary_metrics: [${secFormatted.join(', ')}]`)
  }
  lines.push(
    `accuracy: ${formatInlineMap([
      ['suite', card.accuracy.suite.trim()],
      ['min', card.accuracy.min],
      ['min_correct', card.accuracy.min_correct],
      ['max_errors', card.accuracy.max_errors]
    ])}`,
    `tunable: ${formatInlineList(card.tunable)}`,
    `frozen: ${formatInlineList(card.frozen)}`,
    `budget: ${formatInlineMap([['wall_hours', card.budget.wall_hours], ['npu_jobs', card.budget.npu_jobs]])}`
  )
  if (card.notes.trim()) {
    lines.push(`notes: ${formatTopScalar(card.notes.trim())}`)
  }
  if (card.extraKeys) {
    for (const [k, v] of Object.entries(card.extraKeys)) {
      lines.push(`${k}: ${formatFlowScalar(v)}`)
    }
  }
  return `${lines.join('\n')}\n`
}

function nonEmpty(s?: string | null): boolean {
  return typeof s === 'string' && s.trim().length > 0
}

function validateWorkloadAndMetric(card: ExperimentCardDraft, errors: string[]): void {
  const wl = card.workload
  for (const field of ['input_tokens', 'output_tokens', 'concurrency', 'requests', 'warmups'] as const) {
    const val = wl[field]
    if (!Number.isInteger(val) || (field === 'warmups' ? (val ?? -1) < 0 : (val ?? 0) < 1)) {
      errors.push(`workload.${field} 必须为有效整数`)
    }
  }
  if (
    typeof wl.concurrency === 'number' &&
    typeof wl.requests === 'number' &&
    Number.isInteger(wl.concurrency) &&
    Number.isInteger(wl.requests) &&
    wl.requests < wl.concurrency
  ) {
    errors.push('workload.requests 必须不少于 workload.concurrency')
  }
  if (!nonEmpty(card.metric.primary)) {
    errors.push('metric.primary（主指标字段名）不能为空')
  }
  if (!['minimize', 'maximize', 'lower_is_better', 'higher_is_better'].includes(card.metric.direction)) {
    errors.push('metric.direction 必须为 maximize / minimize')
  }
  for (const g of card.guards) {
    if (!nonEmpty(g.metric)) {
      errors.push('guards 每项必须填写 metric 字段名')
    }
    if (g.min === null && g.max === null) {
      errors.push(`护栏 ${g.metric || '?'} 必须至少设置 min 或 max`)
    }
  }
}

export function validateCardDraft(card: ExperimentCardDraft): string[] {
  const errors: string[] = []
  if (!nonEmpty(card.id) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}$/.test(card.id.trim())) {
    errors.push('id 必须为 2–64 位字母/数字/短横线/下划线/点')
  }
  if (!Number.isInteger(card.card_version) || card.card_version < 1) {
    errors.push('card_version 必须为正整数')
  }
  if (!nonEmpty(card.title)) {
    errors.push('title（实验标题）不能为空')
  }
  if (!nonEmpty(card.env)) {
    errors.push('env（环境档案名）不能为空')
  }
  if (!nonEmpty(card.source.repo) || !nonEmpty(card.source.commit)) {
    errors.push('source 必须填写 repo 与 commit')
  }
  if (!nonEmpty(card.model.weights) || !nonEmpty(card.model.dtype)) {
    errors.push('model 必须填写 weights 与 dtype')
  }
  if (!Number.isInteger(card.devices) || (card.devices ?? 0) < 1) {
    errors.push('devices（卡数）必须为正整数')
  }
  validateWorkloadAndMetric(card, errors)
  if (!nonEmpty(card.accuracy.suite)) {
    errors.push('accuracy.suite（精度套件）不能为空')
  }
  if (typeof card.accuracy.min !== 'number' && typeof card.accuracy.min_correct !== 'number') {
    errors.push('accuracy 必须至少设置 min（比例门槛）或 min_correct（最低答对题数）')
  }
  if (card.tunable.length === 0) {
    errors.push('tunable（可调范围）不能为空')
  }
  if (card.frozen.length === 0) {
    errors.push('frozen（冻结范围）不能为空')
  }
  if (typeof card.budget.wall_hours !== 'number' || card.budget.wall_hours <= 0) {
    errors.push('budget.wall_hours 必须为正数')
  }
  if (!Number.isInteger(card.budget.npu_jobs) || (card.budget.npu_jobs ?? 0) < 1) {
    errors.push('budget.npu_jobs 必须为正整数')
  }
  return errors
}

export function renderCardIntakeSnippet(card: ExperimentCardDraft): string {
  const dirLabel =
    card.metric.direction === 'maximize' || card.metric.direction === 'higher_is_better' ? '越高越好' : '越低越好'
  const guardSummary =
    card.guards.length > 0
      ? card.guards
          .map((g) => {
            const bounds = [
              typeof g.min === 'number' ? `>= ${g.min}` : null,
              typeof g.max === 'number' ? `<= ${g.max}` : null
            ]
              .filter(Boolean)
              .join(' 且 ')
            return `${g.name || g.metric} ${bounds}${g.unit ? ` ${g.unit}` : ''}`
          })
          .join('；')
      : '无'
  return [
    `@serving-coordinator 请按实验卡 ${card.id}（v${card.card_version}）执行 experiment-intake 体检并准备冻结：`,
    `- 标题：${card.title}`,
    `- 环境档案：${card.env}（${card.devices ?? 1} 卡），起点 commit：${card.source.commit.slice(0, 12)}`,
    `- 负载：in=${card.workload.input_tokens} / out=${card.workload.output_tokens} / c=${card.workload.concurrency} / n=${card.workload.requests} / warmup=${card.workload.warmups}`,
    `- 主指标：${card.metric.name || card.metric.primary}（${card.metric.primary}，${dirLabel}${typeof card.metric.target === 'number' ? `，目标 ${card.metric.target}${card.metric.unit ? ` ${card.metric.unit}` : ''}` : ''}）`,
    `- 护栏与精度：${guardSummary}；精度套件 ${card.accuracy.suite}`,
    `- 预算：${card.budget.wall_hours} 小时 / ${card.budget.npu_jobs} 次作业`
  ].join('\n')
}
