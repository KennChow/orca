// Form sections renderer for the RSI / Serving Experiment Card editor.
import { isToleranceAccuracy, type ExperimentCardDraft } from './card-yaml'

export type CardFormCallbacks = {
  readOnly: boolean
  onCommit: (rerenderAll: boolean) => void
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) {
    node.className = className
  }
  if (text !== undefined) {
    node.textContent = text
  }
  return node
}

function parseOptionalInt(raw: string): number | null {
  const s = raw.trim()
  if (!s) {
    return null
  }
  const n = Number.parseInt(s, 10)
  return Number.isFinite(n) ? n : null
}

function parseOptionalFloat(raw: string): number | null {
  const s = raw.trim()
  if (!s) {
    return null
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function splitListText(raw: string): string[] {
  return raw
    .split(/[\n,，]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function makeTextField(
  label: string,
  value: string,
  cb: CardFormCallbacks,
  onInput: (val: string) => void,
  opts: { full?: boolean; placeholder?: string; multiline?: boolean } = {}
): HTMLElement {
  const wrap = el('div', `field${opts.full ? ' full' : ''}`)
  wrap.append(el('label', undefined, label))
  if (opts.multiline) {
    const ctrl = el('textarea')
    ctrl.value = value
    if (opts.placeholder) {
      ctrl.placeholder = opts.placeholder
    }
    ctrl.disabled = cb.readOnly
    ctrl.addEventListener('input', () => {
      onInput(ctrl.value)
      cb.onCommit(false)
    })
    wrap.append(ctrl)
  } else {
    const ctrl = el('input')
    ctrl.type = 'text'
    ctrl.value = value
    if (opts.placeholder) {
      ctrl.placeholder = opts.placeholder
    }
    ctrl.disabled = cb.readOnly
    ctrl.addEventListener('input', () => {
      onInput(ctrl.value)
      cb.onCommit(false)
    })
    wrap.append(ctrl)
  }
  return wrap
}

function makeNumberField(
  label: string,
  value: number | null | undefined,
  cb: CardFormCallbacks,
  onInput: (val: number | null) => void,
  opts: { integer?: boolean; step?: string; placeholder?: string } = {}
): HTMLElement {
  const wrap = el('div', 'field')
  wrap.append(el('label', undefined, label))
  const ctrl = el('input')
  ctrl.type = 'number'
  ctrl.step = opts.step ?? (opts.integer ? '1' : 'any')
  ctrl.value = typeof value === 'number' ? String(value) : ''
  if (opts.placeholder) {
    ctrl.placeholder = opts.placeholder
  }
  ctrl.disabled = cb.readOnly
  ctrl.addEventListener('input', () => {
    onInput(opts.integer ? parseOptionalInt(ctrl.value) : parseOptionalFloat(ctrl.value))
    cb.onCommit(false)
  })
  wrap.append(ctrl)
  return wrap
}

function mkInlineInput(
  ph: string,
  val: string,
  cb: CardFormCallbacks,
  onInput: (v: string) => void,
  numeric = false
): HTMLInputElement {
  const inp = el('input')
  if (numeric) {
    inp.type = 'number'
    inp.step = 'any'
  }
  inp.placeholder = ph
  inp.value = val
  inp.disabled = cb.readOnly
  inp.addEventListener('input', () => {
    onInput(inp.value)
    cb.onCommit(false)
  })
  return inp
}

function renderMetricsCard(card: ExperimentCardDraft, cb: CardFormCallbacks): HTMLElement {
  const c4 = el('div', 'card')
  c4.append(el('div', 'sec-title', '主指标槽位、护栏门槛与副指标'))
  const g4 = el('div', 'grid5')
  g4.style.marginTop = '8px'
  g4.append(
    makeTextField('主指标字段 (primary)', card.metric.primary, cb, (v) => {
      card.metric.primary = v
    }),
    makeTextField('展示名 (name)', card.metric.name || '', cb, (v) => {
      card.metric.name = v || undefined
    }),
    makeTextField('单位 (unit)', card.metric.unit || '', cb, (v) => {
      card.metric.unit = v || undefined
    })
  )
  const dirWrap = el('div', 'field')
  dirWrap.append(el('label', undefined, '方向 (direction)'))
  const dirSel = el('select')
  for (const [val, txt] of [
    ['maximize', 'maximize（越高越好）'],
    ['minimize', 'minimize（越低越好）']
  ]) {
    const opt = el('option', undefined, txt)
    opt.value = val
    dirSel.append(opt)
  }
  dirSel.value =
    card.metric.direction === 'lower_is_better'
      ? 'minimize'
      : card.metric.direction === 'higher_is_better'
        ? 'maximize'
        : card.metric.direction
  dirSel.disabled = cb.readOnly
  dirSel.addEventListener('change', () => {
    card.metric.direction = dirSel.value
    cb.onCommit(false)
  })
  dirWrap.append(dirSel)
  g4.append(
    dirWrap,
    makeNumberField('目标值 (target)', card.metric.target, cb, (v) => {
      card.metric.target = v
    })
  )
  c4.append(g4)

  const gHead = el('div', 'sec-head')
  gHead.style.marginTop = '12px'
  gHead.append(el('span', 'sec-sub', '护栏指标 (guards)：不达标时自动取消排名资格'))
  const addGuardBtn = el('button', 'btn', '+ 新增护栏')
  addGuardBtn.type = 'button'
  addGuardBtn.disabled = cb.readOnly
  addGuardBtn.addEventListener('click', () => {
    card.guards.push({ metric: '', name: '', unit: '', min: null, max: null })
    cb.onCommit(true)
  })
  gHead.append(addGuardBtn)
  c4.append(gHead)

  for (const [idx, g] of card.guards.entries()) {
    const row = el('div', 'dyn-row')
    const delBtn = el('button', 'btn danger', '删除')
    delBtn.type = 'button'
    delBtn.disabled = cb.readOnly
    delBtn.addEventListener('click', () => {
      card.guards.splice(idx, 1)
      cb.onCommit(true)
    })
    row.append(
      mkInlineInput('metric 字段名', g.metric, cb, (v) => {
        g.metric = v
      }),
      mkInlineInput('展示名', g.name || '', cb, (v) => {
        g.name = v || undefined
      }),
      mkInlineInput('单位', g.unit || '', cb, (v) => {
        g.unit = v || undefined
      }),
      mkInlineInput(
        'min',
        typeof g.min === 'number' ? String(g.min) : '',
        cb,
        (v) => {
          g.min = parseOptionalFloat(v)
        },
        true
      ),
      mkInlineInput(
        'max',
        typeof g.max === 'number' ? String(g.max) : '',
        cb,
        (v) => {
          g.max = parseOptionalFloat(v)
        },
        true
      ),
      delBtn
    )
    c4.append(row)
  }

  const sHead = el('div', 'sec-head')
  sHead.style.marginTop = '10px'
  sHead.append(el('span', 'sec-sub', '副指标展示槽位 (secondary_metrics)'))
  const addSecBtn = el('button', 'btn', '+ 新增副指标')
  addSecBtn.type = 'button'
  addSecBtn.disabled = cb.readOnly
  addSecBtn.addEventListener('click', () => {
    card.secondary_metrics.push({ metric: '', name: '', unit: '', direction: 'minimize' })
    cb.onCommit(true)
  })
  sHead.append(addSecBtn)
  c4.append(sHead)

  for (const [idx, s] of card.secondary_metrics.entries()) {
    const row = el('div', 'dyn-row sec')
    const dSel = el('select')
    for (const val of ['minimize', 'maximize']) {
      const opt = el('option', undefined, val)
      opt.value = val
      dSel.append(opt)
    }
    dSel.value = s.direction === 'maximize' || s.direction === 'higher_is_better' ? 'maximize' : 'minimize'
    dSel.disabled = cb.readOnly
    dSel.addEventListener('change', () => {
      s.direction = dSel.value
      cb.onCommit(false)
    })
    const delBtn = el('button', 'btn danger', '删除')
    delBtn.type = 'button'
    delBtn.disabled = cb.readOnly
    delBtn.addEventListener('click', () => {
      card.secondary_metrics.splice(idx, 1)
      cb.onCommit(true)
    })
    row.append(
      mkInlineInput('metric 字段名', s.metric, cb, (v) => {
        s.metric = v
      }),
      mkInlineInput('展示名', s.name || '', cb, (v) => {
        s.name = v || undefined
      }),
      mkInlineInput('单位', s.unit || '', cb, (v) => {
        s.unit = v || undefined
      }),
      dSel,
      delBtn
    )
    c4.append(row)
  }
  return c4
}

export function renderCardFormSections(left: HTMLElement, card: ExperimentCardDraft, cb: CardFormCallbacks): void {
  const packId = card.pack?.trim() || 'serving'
  const isServing = packId === 'serving'
  const extraNames = card.extraKeys ? Object.keys(card.extraKeys) : []
  if (extraNames.length > 0 || !isServing) {
    left.append(
      el(
        'div',
        'info-banner',
        `当前场景包：${packId}。表单保存时会无损保留嵌套扩展字段${extraNames.length > 0 ? `（${extraNames.join('、')}）` : ''}；如需直接修改嵌套配置，可切换到「YAML 源码」视图。`
      )
    )
  }

  const c1 = el('div', 'card')
  c1.append(el('div', 'sec-title', '1. 实验标识与环境档案'))
  const g1 = el('div', 'grid3')
  g1.style.marginTop = '8px'
  g1.append(
    makeTextField('实验 ID (id)', card.id, cb, (v) => {
      card.id = v
    }),
    makeTextField('环境档案 (env)', card.env, cb, (v) => {
      card.env = v
    }),
    makeNumberField(
      '卡数 (devices)',
      card.devices,
      cb,
      (v) => {
        card.devices = v
      },
      { integer: true }
    ),
    makeTextField(
      '实验标题 (title)',
      card.title,
      cb,
      (v) => {
        card.title = v
      },
      { full: true }
    )
  )
  c1.append(g1)
  left.append(c1)

  const c2 = el('div', 'card')
  c2.append(el('div', 'sec-title', isServing ? '2. 起点源码与模型权重' : '2. 起点源码'))
  const g2 = el('div', 'grid2')
  g2.style.marginTop = '8px'
  g2.append(
    makeTextField('目标仓库 (source.repo)', card.source.repo, cb, (v) => {
      card.source.repo = v
    }),
    makeTextField('起点 Commit SHA (source.commit)', card.source.commit, cb, (v) => {
      card.source.commit = v
    })
  )
  if (isServing || card.hasModel) {
    g2.append(
      makeTextField('权重路径 (model.weights)', card.model.weights, cb, (v) => {
        card.hasModel = true
        card.model.weights = v
      }),
      makeTextField('精度格式 (model.dtype)', card.model.dtype, cb, (v) => {
        card.hasModel = true
        card.model.dtype = v
      }),
      makeTextField(
        '服务模型名 (model.served_name，可选)',
        card.model.served_name || '',
        cb,
        (v) => {
          card.hasModel = true
          card.model.served_name = v || undefined
        },
        { full: true }
      )
    )
  }
  c2.append(g2)
  left.append(c2)

  if (isServing || card.hasWorkload) {
    const c3 = el('div', 'card')
    c3.append(el('div', 'sec-title', '3. 冻结压测负载 (workload)'))
    const g3 = el('div', 'grid5')
    g3.style.marginTop = '8px'
    g3.append(
      makeNumberField('输入词元', card.workload.input_tokens, cb, (v) => {
        card.hasWorkload = true
        card.workload.input_tokens = v
      }, { integer: true }),
      makeNumberField('输出词元', card.workload.output_tokens, cb, (v) => {
        card.hasWorkload = true
        card.workload.output_tokens = v
      }, { integer: true }),
      makeNumberField('并发数', card.workload.concurrency, cb, (v) => {
        card.hasWorkload = true
        card.workload.concurrency = v
      }, { integer: true }),
      makeNumberField('总请求数', card.workload.requests, cb, (v) => {
        card.hasWorkload = true
        card.workload.requests = v
      }, { integer: true }),
      makeNumberField('预热轮次', card.workload.warmups, cb, (v) => {
        card.hasWorkload = true
        card.workload.warmups = v
      }, { integer: true })
    )
    c3.append(g3)
    left.append(c3)
  }

  left.append(renderMetricsCard(card, cb))

  const c5 = el('div', 'card')
  c5.append(el('div', 'sec-title', '精度门槛与资源预算'))
  const g5 = el('div', 'grid3')
  g5.style.marginTop = '8px'
  if (isToleranceAccuracy(card.accuracy)) {
    g5.append(
      makeTextField('比对模式 (accuracy.mode)', card.accuracy.mode || '', cb, (v) => {
        card.accuracy.mode = v || undefined
      }),
      makeNumberField('绝对容差 (accuracy.atol)', card.accuracy.atol, cb, (v) => {
        card.accuracy.atol = v
      }),
      makeNumberField('相对容差 (accuracy.rtol)', card.accuracy.rtol, cb, (v) => {
        card.accuracy.rtol = v
      })
    )
  } else {
    g5.append(
      makeTextField('精度套件 (accuracy.suite)', card.accuracy.suite, cb, (v) => {
        card.accuracy.suite = v
      }),
      makeNumberField('最低比例 (accuracy.min)', card.accuracy.min, cb, (v) => {
        card.accuracy.min = v
      }),
      makeNumberField('最低答对题数 (min_correct)', card.accuracy.min_correct, cb, (v) => {
        card.accuracy.min_correct = v
      }, { integer: true }),
      makeNumberField('允许最大错误数 (max_errors)', card.accuracy.max_errors, cb, (v) => {
        card.accuracy.max_errors = v
      }, { integer: true })
    )
  }
  g5.append(
    makeNumberField('墙钟预算 (wall_hours)', card.budget.wall_hours, cb, (v) => {
      card.budget.wall_hours = v
    }),
    makeNumberField('NPU 作业预算 (npu_jobs)', card.budget.npu_jobs, cb, (v) => {
      card.budget.npu_jobs = v
    }, { integer: true })
  )
  c5.append(g5)
  left.append(c5)

  const c6 = el('div', 'card')
  c6.append(el('div', 'sec-title', '可调与冻结范围及备注'))
  const g6 = el('div', 'grid2')
  g6.style.marginTop = '8px'
  g6.append(
    makeTextField('可调范围 (tunable)', card.tunable.join(', '), cb, (v) => {
      card.tunable = splitListText(v)
    }, { multiline: true }),
    makeTextField('冻结范围 (frozen)', card.frozen.join(', '), cb, (v) => {
      card.frozen = splitListText(v)
    }, { multiline: true }),
    makeTextField('背景与注意事项 (notes)', card.notes, cb, (v) => {
      card.notes = v
    }, { full: true, multiline: true })
  )
  c6.append(g6)
  left.append(c6)
}
