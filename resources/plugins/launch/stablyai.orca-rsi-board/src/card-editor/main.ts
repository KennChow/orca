// Custom Form & Summary Editor for RSI Experiment Cards (experiment.yaml / *.serving-experiment.yaml).
import {
  parseCardYaml,
  renderCardIntakeSnippet,
  serializeCardYaml,
  validateCardDraft,
  type ExperimentCardDraft
} from './card-yaml'
import { CARD_EDITOR_CSS, el, parseOptionalFloat, parseOptionalInt, splitListText } from './styles'

const style = document.createElement('style')
style.textContent = CARD_EDITOR_CSS
document.head.append(style)

const root = document.createElement('div')
document.body.append(root)

let mode: 'form' | 'yaml' = 'form'
let copyHint = ''
let currentDraft: ExperimentCardDraft | null = null
let currentRawText = ''
let currentParseError: string | null = null
let readOnly = false
let sidebarSummaryHost: HTMLElement | null = null
let statusBadgeEl: HTMLElement | null = null
let versionBadgeEl: HTMLElement | null = null

const session = await orca.document!.session<string>({ debounceMs: 180 })
readOnly = session.readOnly

function loadFromText(text: string): void {
  currentRawText = text
  const parsed = parseCardYaml(text)
  currentDraft = parsed.card
  currentParseError = parsed.parseError
}

function commitDraft(rerenderAll = false): void {
  if (!currentDraft || readOnly) {
    return
  }
  const yaml = serializeCardYaml(currentDraft)
  currentRawText = yaml
  session.change(yaml)
  if (rerenderAll) {
    render()
  } else {
    updateSidebarOnly()
  }
}

function populateSidebar(host: HTMLElement, card: ExperimentCardDraft): void {
  host.replaceChildren()
  const errors = validateCardDraft(card)
  if (statusBadgeEl) {
    statusBadgeEl.className = `badge ${errors.length === 0 ? 'ok' : 'warn'}`
    statusBadgeEl.textContent = errors.length === 0 ? '校验通过 ✓' : `${errors.length} 项待补全`
  }
  if (versionBadgeEl) {
    versionBadgeEl.textContent = `v${card.card_version}`
  }

  const checkCard = el('div', 'card')
  checkCard.append(el('div', 'sec-title', '实验卡校验（与 experiment-intake 同口径）'))
  const ul = el('ul', 'checklist')
  ul.style.marginTop = '8px'
  if (errors.length === 0) {
    ul.append(el('li', 'ok', '✓ 字段结构完整，可直接交由 Coordinator 执行 doctor.sh 体检并冻结。'))
  } else {
    for (const msg of errors) {
      ul.append(el('li', 'err', `✗ ${msg}`))
    }
  }
  checkCard.append(ul)

  const enforceCard = el('div', 'card')
  enforceCard.append(el('div', 'sec-title', 'MCP 自动执行约束预览'))
  const kvWrap = el('div')
  kvWrap.style.marginTop = '6px'
  for (const [k, v] of [
    ['环境档案', card.env || '--'],
    ['卡数与作业预算', `${card.devices ?? '--'} 卡 / ${card.budget.npu_jobs ?? '--'} 次 / ${card.budget.wall_hours ?? '--'}h`],
    ['主指标槽位', `${card.metric.name || card.metric.primary || '--'} (${card.metric.direction})`],
    ['主指标目标', typeof card.metric.target === 'number' ? `${card.metric.target} ${card.metric.unit || ''}`.trim() : '未设'],
    ['护栏数量', `${card.guards.length} 项`],
    ['精度门槛', card.accuracy.suite ? `${card.accuracy.suite} (err <= ${card.accuracy.max_errors ?? 0})` : '--']
  ]) {
    const row = el('div', 'kv')
    row.append(el('span', undefined, k), el('span', undefined, v))
    kvWrap.append(row)
  }
  enforceCard.append(kvWrap)

  const yamlCard = el('div', 'card')
  yamlCard.append(el('div', 'sec-title', '实时 YAML 预览（自动同步至 Orca 文档缓冲区）'))
  const pre = el('pre', 'yaml-box', serializeCardYaml(card))
  pre.style.marginTop = '8px'
  yamlCard.append(pre)
  host.append(checkCard, enforceCard, yamlCard)
}

function updateSidebarOnly(): void {
  if (sidebarSummaryHost && currentDraft) {
    populateSidebar(sidebarSummaryHost, currentDraft)
  }
}

function makeTextField(
  label: string,
  value: string,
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
    ctrl.disabled = readOnly
    ctrl.addEventListener('input', () => {
      onInput(ctrl.value)
      commitDraft(false)
    })
    wrap.append(ctrl)
  } else {
    const ctrl = el('input')
    ctrl.type = 'text'
    ctrl.value = value
    if (opts.placeholder) {
      ctrl.placeholder = opts.placeholder
    }
    ctrl.disabled = readOnly
    ctrl.addEventListener('input', () => {
      onInput(ctrl.value)
      commitDraft(false)
    })
    wrap.append(ctrl)
  }
  return wrap
}

function makeNumberField(
  label: string,
  value: number | null | undefined,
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
  ctrl.disabled = readOnly
  ctrl.addEventListener('input', () => {
    onInput(opts.integer ? parseOptionalInt(ctrl.value) : parseOptionalFloat(ctrl.value))
    commitDraft(false)
  })
  wrap.append(ctrl)
  return wrap
}

function renderTopbar(): HTMLElement {
  const topbar = el('div', 'topbar')
  const brand = el('div', 'brand')
  brand.append(el('h1', undefined, 'RSI 实验卡编辑器'))
  versionBadgeEl = el('span', 'badge ver', currentDraft ? `v${currentDraft.card_version}` : 'v?')
  statusBadgeEl = el('span', 'badge err', 'YAML 语法错误')
  brand.append(versionBadgeEl, statusBadgeEl)
  if (readOnly) {
    brand.append(el('span', 'badge warn', '只读'))
  }

  const actions = el('div', 'actions')
  const btnForm = el('button', `btn${mode === 'form' ? ' active' : ''}`, '表单视图')
  btnForm.type = 'button'
  btnForm.addEventListener('click', () => { mode = 'form'; render() })

  const btnYaml = el('button', `btn${mode === 'yaml' ? ' active' : ''}`, 'YAML 源码')
  btnYaml.type = 'button'
  btnYaml.addEventListener('click', () => { mode = 'yaml'; render() })

  const btnBump = el('button', 'btn', '递增口径 v+1')
  btnBump.type = 'button'
  btnBump.disabled = readOnly || !currentDraft
  btnBump.addEventListener('click', () => {
    if (!currentDraft) {
      return
    }
    currentDraft.card_version = (currentDraft.card_version || 1) + 1
    commitDraft(true)
  })

  const btnCopy = el('button', 'btn', copyHint || '复制群聊确认摘要')
  btnCopy.type = 'button'
  btnCopy.disabled = !currentDraft
  btnCopy.addEventListener('click', async () => {
    if (!currentDraft) {
      return
    }
    try {
      await navigator.clipboard.writeText(renderCardIntakeSnippet(currentDraft))
      copyHint = '已复制 ✓'
    } catch {
      copyHint = '请从预览区复制'
    }
    render()
    setTimeout(() => { copyHint = ''; render() }, 1800)
  })

  actions.append(btnForm, btnYaml, btnBump, btnCopy)
  topbar.append(brand, actions)
  return topbar
}

function renderMetricsSection(card: ExperimentCardDraft): HTMLElement {
  const c4 = el('div', 'card')
  c4.append(el('div', 'sec-title', '4. 主指标槽位、护栏门槛与副指标'))
  const g4 = el('div', 'grid5')
  g4.style.marginTop = '8px'
  g4.append(
    makeTextField('主指标字段 (primary)', card.metric.primary, (v) => { card.metric.primary = v }),
    makeTextField('展示名 (name)', card.metric.name || '', (v) => { card.metric.name = v || undefined }),
    makeTextField('单位 (unit)', card.metric.unit || '', (v) => { card.metric.unit = v || undefined })
  )
  const dirWrap = el('div', 'field')
  dirWrap.append(el('label', undefined, '方向 (direction)'))
  const dirSel = el('select')
  for (const [val, txt] of [['maximize', 'maximize（越高越好）'], ['minimize', 'minimize（越低越好）']]) {
    const opt = el('option', undefined, txt)
    opt.value = val
    dirSel.append(opt)
  }
  dirSel.value = card.metric.direction === 'lower_is_better' ? 'minimize' : card.metric.direction === 'higher_is_better' ? 'maximize' : card.metric.direction
  dirSel.disabled = readOnly
  dirSel.addEventListener('change', () => { card.metric.direction = dirSel.value; commitDraft(false) })
  dirWrap.append(dirSel)
  g4.append(dirWrap, makeNumberField('目标值 (target)', card.metric.target, (v) => { card.metric.target = v }))
  c4.append(g4)

  const gHead = el('div', 'sec-head')
  gHead.style.marginTop = '12px'
  const addGuardBtn = el('button', 'btn', '+ 新增护栏')
  addGuardBtn.type = 'button'
  addGuardBtn.disabled = readOnly
  addGuardBtn.addEventListener('click', () => { card.guards.push({ metric: '', name: '', unit: '', min: null, max: null }); commitDraft(true) })
  gHead.append(el('span', 'sec-sub', '护栏指标 (guards)：不达标时 ledger 自动判 ranking_qualified=false'), addGuardBtn)
  c4.append(gHead)

  card.guards.forEach((g, idx) => {
    const row = el('div', 'dyn-row')
    const mIn = el('input'); mIn.placeholder = 'metric 字段名'; mIn.value = g.metric; mIn.disabled = readOnly
    mIn.addEventListener('input', () => { g.metric = mIn.value; commitDraft(false) })
    const nIn = el('input'); nIn.placeholder = '展示名'; nIn.value = g.name || ''; nIn.disabled = readOnly
    nIn.addEventListener('input', () => { g.name = nIn.value || undefined; commitDraft(false) })
    const uIn = el('input'); uIn.placeholder = '单位'; uIn.value = g.unit || ''; uIn.disabled = readOnly
    uIn.addEventListener('input', () => { g.unit = uIn.value || undefined; commitDraft(false) })
    const minIn = el('input'); minIn.type = 'number'; minIn.step = 'any'; minIn.placeholder = 'min'; minIn.value = typeof g.min === 'number' ? String(g.min) : ''; minIn.disabled = readOnly
    minIn.addEventListener('input', () => { g.min = parseOptionalFloat(minIn.value); commitDraft(false) })
    const maxIn = el('input'); maxIn.type = 'number'; maxIn.step = 'any'; maxIn.placeholder = 'max'; maxIn.value = typeof g.max === 'number' ? String(g.max) : ''; maxIn.disabled = readOnly
    maxIn.addEventListener('input', () => { g.max = parseOptionalFloat(maxIn.value); commitDraft(false) })
    const delBtn = el('button', 'btn danger', '删除'); delBtn.type = 'button'; delBtn.disabled = readOnly
    delBtn.addEventListener('click', () => { card.guards.splice(idx, 1); commitDraft(true) })
    row.append(mIn, nIn, uIn, minIn, maxIn, delBtn)
    c4.append(row)
  })

  const sHead = el('div', 'sec-head')
  sHead.style.marginTop = '10px'
  const addSecBtn = el('button', 'btn', '+ 新增副指标')
  addSecBtn.type = 'button'
  addSecBtn.disabled = readOnly
  addSecBtn.addEventListener('click', () => { card.secondary_metrics.push({ metric: '', name: '', unit: '', direction: 'minimize' }); commitDraft(true) })
  sHead.append(el('span', 'sec-sub', '副指标展示槽位 (secondary_metrics)'), addSecBtn)
  c4.append(sHead)

  card.secondary_metrics.forEach((s, idx) => {
    const row = el('div', 'dyn-row sec')
    const mIn = el('input'); mIn.placeholder = 'metric 字段名'; mIn.value = s.metric; mIn.disabled = readOnly
    mIn.addEventListener('input', () => { s.metric = mIn.value; commitDraft(false) })
    const nIn = el('input'); nIn.placeholder = '展示名'; nIn.value = s.name || ''; nIn.disabled = readOnly
    nIn.addEventListener('input', () => { s.name = nIn.value || undefined; commitDraft(false) })
    const uIn = el('input'); uIn.placeholder = '单位'; uIn.value = s.unit || ''; uIn.disabled = readOnly
    uIn.addEventListener('input', () => { s.unit = uIn.value || undefined; commitDraft(false) })
    const dSel = el('select')
    for (const [val, txt] of [['minimize', 'minimize'], ['maximize', 'maximize']]) {
      const opt = el('option', undefined, txt); opt.value = val; dSel.append(opt)
    }
    dSel.value = s.direction === 'maximize' || s.direction === 'higher_is_better' ? 'maximize' : 'minimize'
    dSel.disabled = readOnly
    dSel.addEventListener('change', () => { s.direction = dSel.value; commitDraft(false) })
    const delBtn = el('button', 'btn danger', '删除'); delBtn.type = 'button'; delBtn.disabled = readOnly
    delBtn.addEventListener('click', () => { card.secondary_metrics.splice(idx, 1); commitDraft(true) })
    row.append(mIn, nIn, uIn, dSel, delBtn)
    c4.append(row)
  })
  return c4
}

function renderFormSections(card: ExperimentCardDraft): HTMLElement[] {
  const c1 = el('div', 'card')
  c1.append(el('div', 'sec-title', '1. 实验标识与环境档案'))
  const g1 = el('div', 'grid3'); g1.style.marginTop = '8px'
  g1.append(
    makeTextField('实验 ID (id)', card.id, (v) => { card.id = v }, { placeholder: '如 kimi-k3-5b-tp1-a5' }),
    makeTextField('环境档案 (env)', card.env, (v) => { card.env = v }, { placeholder: 'envs/<name> 目录名' }),
    makeNumberField('卡数 (devices)', card.devices, (v) => { card.devices = v }, { integer: true }),
    makeTextField('实验标题 (title)', card.title, (v) => { card.title = v }, { full: true })
  )
  c1.append(g1)

  const c2 = el('div', 'card')
  c2.append(el('div', 'sec-title', '2. 起点源码与模型权重'))
  const g2 = el('div', 'grid2'); g2.style.marginTop = '8px'
  g2.append(
    makeTextField('目标仓库路径/地址 (source.repo)', card.source.repo, (v) => { card.source.repo = v }),
    makeTextField('起点 Commit SHA (source.commit)', card.source.commit, (v) => { card.source.commit = v }),
    makeTextField('权重路径 (model.weights)', card.model.weights, (v) => { card.model.weights = v }),
    makeTextField('精度格式 (model.dtype)', card.model.dtype, (v) => { card.model.dtype = v }, { placeholder: 'bf16 / fp16 / w8a8' }),
    makeTextField('服务模型名 (model.served_name，可选)', card.model.served_name || '', (v) => { card.model.served_name = v || undefined }, { full: true })
  )
  c2.append(g2)

  const c3 = el('div', 'card')
  c3.append(el('div', 'sec-title', '3. 冻结压测负载 (workload)'))
  const g3 = el('div', 'grid5'); g3.style.marginTop = '8px'
  g3.append(
    makeNumberField('输入词元', card.workload.input_tokens, (v) => { card.workload.input_tokens = v }, { integer: true }),
    makeNumberField('输出词元', card.workload.output_tokens, (v) => { card.workload.output_tokens = v }, { integer: true }),
    makeNumberField('并发数', card.workload.concurrency, (v) => { card.workload.concurrency = v }, { integer: true }),
    makeNumberField('总请求数', card.workload.requests, (v) => { card.workload.requests = v }, { integer: true }),
    makeNumberField('预热轮次', card.workload.warmups, (v) => { card.workload.warmups = v }, { integer: true })
  )
  c3.append(g3)

  const c5 = el('div', 'card')
  c5.append(el('div', 'sec-title', '5. 精度门槛与资源预算'))
  const g5 = el('div', 'grid3'); g5.style.marginTop = '8px'
  g5.append(
    makeTextField('精度套件 (accuracy.suite)', card.accuracy.suite, (v) => { card.accuracy.suite = v }),
    makeNumberField('最低比例 (accuracy.min)', card.accuracy.min, (v) => { card.accuracy.min = v }, { placeholder: '如 0.80' }),
    makeNumberField('最低答对题数 (min_correct)', card.accuracy.min_correct, (v) => { card.accuracy.min_correct = v }, { integer: true, placeholder: '可选' }),
    makeNumberField('允许最大错误数 (max_errors)', card.accuracy.max_errors, (v) => { card.accuracy.max_errors = v }, { integer: true }),
    makeNumberField('墙钟预算 (wall_hours)', card.budget.wall_hours, (v) => { card.budget.wall_hours = v }),
    makeNumberField('NPU 作业预算 (npu_jobs)', card.budget.npu_jobs, (v) => { card.budget.npu_jobs = v }, { integer: true })
  )
  c5.append(g5)

  const c6 = el('div', 'card')
  c6.append(el('div', 'sec-title', '6. 可调与冻结范围及备注'))
  const g6 = el('div', 'grid2'); g6.style.marginTop = '8px'
  g6.append(
    makeTextField('可调范围 (tunable，逗号或换行分隔)', card.tunable.join(', '), (v) => { card.tunable = splitListText(v) }, { multiline: true }),
    makeTextField('冻结范围 (frozen，逗号或换行分隔)', card.frozen.join(', '), (v) => { card.frozen = splitListText(v) }, { multiline: true }),
    makeTextField('背景与注意事项 (notes)', card.notes, (v) => { card.notes = v }, { full: true, multiline: true })
  )
  c6.append(g6)

  return [c1, c2, c3, renderMetricsSection(card), c5, c6]
}

function render(): void {
  root.replaceChildren()
  sidebarSummaryHost = null
  root.append(renderTopbar())

  if (currentParseError || !currentDraft) {
    if (statusBadgeEl) {
      statusBadgeEl.className = 'badge err'
      statusBadgeEl.textContent = 'YAML 解析失败'
    }
    root.append(el('div', 'banner', `无法解析当前实验卡 YAML：${currentParseError || '内容为空'}\n请切换到「YAML 源码」修正语法后保存。`))
    const rawCard = el('div', 'card')
    rawCard.style.margin = '0 18px'
    const ta = el('textarea')
    ta.style.minHeight = '320px'
    ta.style.fontFamily = 'var(--orca-font-mono, ui-monospace, monospace)'
    ta.value = currentRawText
    ta.disabled = readOnly
    ta.addEventListener('input', () => {
      currentRawText = ta.value
      session.change(ta.value)
      const reparsed = parseCardYaml(ta.value)
      if (reparsed.card && !reparsed.parseError) {
        currentDraft = reparsed.card
        currentParseError = null
        render()
      }
    })
    rawCard.append(ta)
    root.append(rawCard)
    return
  }

  const card = currentDraft
  const layout = el('div', 'layout')
  const left = el('div')
  if (mode === 'yaml') {
    const rawCard = el('div', 'card')
    rawCard.append(el('div', 'sec-title', '直接编辑实验卡 YAML（同步写回缓冲区，Cmd/Ctrl+S 保存）'))
    const ta = el('textarea')
    ta.style.marginTop = '8px'
    ta.style.minHeight = '420px'
    ta.style.fontFamily = 'var(--orca-font-mono, ui-monospace, monospace)'
    ta.value = serializeCardYaml(card)
    ta.disabled = readOnly
    ta.addEventListener('input', () => {
      currentRawText = ta.value
      session.change(ta.value)
      const reparsed = parseCardYaml(ta.value)
      if (reparsed.card && !reparsed.parseError) {
        currentDraft = reparsed.card
        currentParseError = null
        updateSidebarOnly()
      }
    })
    rawCard.append(ta)
    left.append(rawCard)
  } else {
    left.append(...renderFormSections(card))
  }

  const right = el('div')
  sidebarSummaryHost = right
  populateSidebar(right, card)
  layout.append(left, right)
  root.append(layout)
}

loadFromText(session.value)
render()
session.onReplace((nextText) => {
  loadFromText(nextText)
  render()
})
