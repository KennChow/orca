// Multi-pack experiment card validation and chat intake snippet generator.
import type { ExperimentCardDraft } from './card-yaml'

function nonEmpty(s?: string | null): boolean {
  return typeof s === 'string' && s.trim().length > 0
}

export function isToleranceAccuracy(acc: ExperimentCardDraft['accuracy']): boolean {
  return (
    acc.mode === 'golden_compare' ||
    acc.mode === 'tolerance' ||
    typeof acc.atol === 'number' ||
    typeof acc.rtol === 'number'
  )
}

export function shouldEmitWorkload(card: ExperimentCardDraft): boolean {
  const wl = card.workload
  return Boolean(
    card.hasWorkload ||
      wl.input_tokens !== null ||
      wl.output_tokens !== null ||
      wl.concurrency !== null ||
      wl.requests !== null ||
      wl.warmups !== null
  )
}

function validateWorkloadAndPack(card: ExperimentCardDraft, packId: string, isServing: boolean, errors: string[]): void {
  if (isServing || shouldEmitWorkload(card)) {
    const wl = card.workload
    const fields: ('input_tokens' | 'output_tokens' | 'concurrency' | 'requests' | 'warmups')[] = [
      'input_tokens',
      'output_tokens',
      'concurrency',
      'requests',
      'warmups'
    ]
    for (const field of fields) {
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
  }
  if (packId === 'operator') {
    const shapes = card.extraKeys?.shapes
    if (!Array.isArray(shapes) || shapes.length === 0) {
      errors.push('shapes（算子测试维度集合）必须为非空数组')
    }
  }
}

function validateMetricsAndAccuracy(card: ExperimentCardDraft, isServing: boolean, errors: string[]): void {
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
  if (isToleranceAccuracy(card.accuracy)) {
    const hasTol =
      (typeof card.accuracy.atol === 'number' && card.accuracy.atol >= 0) ||
      (typeof card.accuracy.rtol === 'number' && card.accuracy.rtol >= 0)
    if (!hasTol) {
      errors.push('accuracy 在容差模式下必须至少设置非负数值 atol 或 rtol')
    }
  } else if (isServing) {
    if (!nonEmpty(card.accuracy.suite)) {
      errors.push('accuracy.suite（精度套件）不能为空')
    }
    if (typeof card.accuracy.min !== 'number' && typeof card.accuracy.min_correct !== 'number') {
      errors.push('accuracy 必须至少设置 min（比例门槛）或 min_correct（最低答对题数）')
    }
  }
}

export function validateCardDraft(card: ExperimentCardDraft): string[] {
  const errors: string[] = []
  const packId = card.pack?.trim() || 'serving'
  const isServing = packId === 'serving'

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
  if (isServing && (!nonEmpty(card.model.weights) || !nonEmpty(card.model.dtype))) {
    errors.push('model 必须填写 weights 与 dtype')
  }
  if (!Number.isInteger(card.devices) || (card.devices ?? 0) < 1) {
    errors.push('devices（卡数）必须为正整数')
  }

  validateWorkloadAndPack(card, packId, isServing, errors)
  validateMetricsAndAccuracy(card, isServing, errors)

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
  const packId = card.pack?.trim() || 'serving'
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

  const lines = [
    `@${packId}-coordinator 请按实验卡 ${card.id}（v${card.card_version}）执行 experiment-intake 体检并准备冻结：`,
    `- 标题：${card.title}`,
    `- 场景包与环境：${packId} / ${card.env}（${card.devices ?? 1} 卡），起点 commit：${card.source.commit.slice(0, 12)}`
  ]
  if (shouldEmitWorkload(card)) {
    lines.push(
      `- 负载：in=${card.workload.input_tokens} / out=${card.workload.output_tokens} / c=${card.workload.concurrency} / n=${card.workload.requests} / warmup=${card.workload.warmups}`
    )
  } else if (Array.isArray(card.extraKeys?.shapes)) {
    const tracks = Array.isArray(card.extraKeys.tracks) ? card.extraKeys.tracks.join(', ') : 'main'
    lines.push(`- 轨道与测试规格：tracks=[${tracks}]，共 ${card.extraKeys.shapes.length} 组 Shape`)
  }
  const accSummary = isToleranceAccuracy(card.accuracy)
    ? `${card.accuracy.mode || 'tolerance'} (atol<=${card.accuracy.atol ?? '--'}, rtol<=${card.accuracy.rtol ?? '--'})`
    : `精度套件 ${card.accuracy.suite || '--'}`
  lines.push(
    `- 主指标：${card.metric.name || card.metric.primary}（${card.metric.primary}，${dirLabel}${typeof card.metric.target === 'number' ? `，目标 ${card.metric.target}${card.metric.unit ? ` ${card.metric.unit}` : ''}` : ''}）`,
    `- 护栏与精度：${guardSummary}；${accSummary}`,
    `- 预算：${card.budget.wall_hours} 小时 / ${card.budget.npu_jobs} 次作业`
  )
  return lines.join('\n')
}
