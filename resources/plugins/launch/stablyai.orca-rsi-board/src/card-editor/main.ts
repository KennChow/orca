// Custom Form & Summary Editor for RSI / Serving Experiment Cards (experiment.yaml / *.serving-experiment.yaml).
// Zero external network calls, zero eval, lossless round-trip for nested YAML sections.
import {
  isToleranceAccuracy,
  parseCardYaml,
  renderCardIntakeSnippet,
  serializeCardYaml,
  validateCardDraft,
  type ExperimentCardDraft
} from './card-yaml'
import { renderCardFormSections } from './form-sections'
import { CARD_EDITOR_CSS } from './styles'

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

if (!orca.document) {
  throw new Error('缺少 orca.document 会话接口')
}
const session = await orca.document.session<string>({
  debounceMs: 180
})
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

let sidebarSummaryHost: HTMLElement | null = null
let statusBadgeEl: HTMLElement | null = null
let versionBadgeEl: HTMLElement | null = null

function populateSidebar(host: HTMLElement, card: ExperimentCardDraft): void {
  host.replaceChildren()
  const errors = validateCardDraft(card)
  if (statusBadgeEl) {
    statusBadgeEl.className = `badge ${errors.length === 0 ? 'ok' : 'warn'}`
    statusBadgeEl.textContent = errors.length === 0 ? '校验通过' : `${errors.length} 项待补全`
  }
  if (versionBadgeEl) {
    versionBadgeEl.textContent = `v${card.card_version}`
  }

  const checkCard = el('div', 'card')
  checkCard.append(el('div', 'sec-title', '实验卡校验（与 experiment-intake 同口径）'))
  const ul = el('ul', 'checklist')
  ul.style.marginTop = '8px'
  if (errors.length === 0) {
    ul.append(el('li', 'ok', '字段结构完整，可直接交由 Coordinator 执行体检并冻结。'))
  } else {
    for (const msg of errors) {
      ul.append(el('li', 'err', `× ${msg}`))
    }
  }
  checkCard.append(ul)
  host.append(checkCard)

  const accText = isToleranceAccuracy(card.accuracy)
    ? `${card.accuracy.mode || 'tolerance'} (atol<=${card.accuracy.atol ?? '--'}, rtol<=${card.accuracy.rtol ?? '--'})`
    : card.accuracy.suite
      ? `${card.accuracy.suite} (err <= ${card.accuracy.max_errors ?? 0})`
      : '--'
  const enforceCard = el('div', 'card')
  enforceCard.append(el('div', 'sec-title', 'MCP 自动执行约束预览'))
  const rows: [string, string][] = [
    ['场景包 / 环境', `${card.pack || 'serving'} / ${card.env || '--'}`],
    ['卡数与预算', `${card.devices ?? '--'} 卡 / ${card.budget.npu_jobs ?? '--'} 次 / ${card.budget.wall_hours ?? '--'}h`],
    ['主指标槽位', `${card.metric.name || card.metric.primary || '--'} (${card.metric.direction})`],
    [
      '主指标目标',
      typeof card.metric.target === 'number' ? `${card.metric.target} ${card.metric.unit || ''}`.trim() : '未设'
    ],
    ['护栏数量', `${card.guards.length} 项`],
    ['精度门槛', accText]
  ]
  const kvWrap = el('div')
  kvWrap.style.marginTop = '6px'
  for (const [k, v] of rows) {
    const row = el('div', 'kv')
    row.append(el('span', undefined, k), el('span', undefined, v))
    kvWrap.append(row)
  }
  enforceCard.append(kvWrap)
  host.append(enforceCard)

  const yamlCard = el('div', 'card')
  yamlCard.append(el('div', 'sec-title', '实时 YAML 预览（无损保留嵌套配置）'))
  const pre = el('pre', 'yaml-box', serializeCardYaml(card))
  pre.style.marginTop = '8px'
  yamlCard.append(pre)
  host.append(yamlCard)
}

function updateSidebarOnly(): void {
  if (sidebarSummaryHost && currentDraft) {
    populateSidebar(sidebarSummaryHost, currentDraft)
  }
}

function render(): void {
  root.replaceChildren()
  sidebarSummaryHost = null

  const topbar = el('div', 'topbar')
  const brand = el('div', 'brand')
  brand.append(el('h1', undefined, 'RSI 实验卡编辑器'))
  if (currentDraft?.pack) {
    brand.append(el('span', 'badge ver', currentDraft.pack))
  }
  versionBadgeEl = el('span', 'badge ver', currentDraft ? `v${currentDraft.card_version}` : 'v?')
  statusBadgeEl = el('span', 'badge err', 'YAML 语法错误')
  brand.append(versionBadgeEl, statusBadgeEl)
  if (readOnly) {
    brand.append(el('span', 'badge warn', '只读'))
  }

  const actions = el('div', 'actions')
  const btnForm = el('button', `btn${mode === 'form' ? ' active' : ''}`, '表单视图')
  btnForm.type = 'button'
  btnForm.addEventListener('click', () => {
    mode = 'form'
    render()
  })
  const btnYaml = el('button', `btn${mode === 'yaml' ? ' active' : ''}`, 'YAML 源码')
  btnYaml.type = 'button'
  btnYaml.addEventListener('click', () => {
    mode = 'yaml'
    render()
  })
  const btnBump = el('button', 'btn', '递增口径 v+1')
  btnBump.type = 'button'
  btnBump.disabled = readOnly || !currentDraft
  btnBump.title = '中途修改目标/负载/门槛时递增 card_version，旧口径测点将在看板标为旧口径'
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
      copyHint = '已复制'
    } catch {
      copyHint = '请从预览区复制'
    }
    render()
    setTimeout(() => {
      copyHint = ''
      render()
    }, 1800)
  })
  actions.append(btnForm, btnYaml, btnBump, btnCopy)
  topbar.append(brand, actions)
  root.append(topbar)

  if (currentParseError || !currentDraft) {
    statusBadgeEl.className = 'badge err'
    statusBadgeEl.textContent = 'YAML 解析失败'
    root.append(
      el(
        'div',
        'banner',
        `无法解析当前实验卡 YAML：${currentParseError || '内容为空'}\n请直接修改源码并保存。`
      )
    )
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
    ta.value = currentRawText || serializeCardYaml(card)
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
    renderCardFormSections(left, card, { readOnly, onCommit: commitDraft })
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
