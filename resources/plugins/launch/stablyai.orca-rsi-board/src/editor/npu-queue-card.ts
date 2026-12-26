// Live read-only server NPU queue status card for the wide-screen Timeline & Progress tab.
import { getJobStateLabel, TARGET_SOURCE_LABELS } from '../labels'
import type { BoardNpuQueueJob, BoardNpuQueueSnapshot } from '../protocol'
import { el } from './styles'

function formatClock(iso?: string | null): string {
  if (!iso) {
    return '--'
  }
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) {
    return iso
  }
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}

function renderStatusBadge(job: BoardNpuQueueJob): HTMLElement {
  const colorMap: Record<BoardNpuQueueJob['status'], [string, string]> = {
    running: ['rgba(56,189,248,0.18)', '#38bdf8'],
    queued: ['rgba(251,191,36,0.18)', '#fbbf24'],
    stopping: ['rgba(251,146,60,0.2)', '#ea580c'],
    blocked: ['rgba(248,113,113,0.22)', '#f87171'],
    finished: ['rgba(52,211,153,0.16)', '#34d399'],
    failed: ['rgba(248,113,113,0.18)', '#f87171'],
    cancelled: ['rgba(148,163,184,0.16)', '#94a3b8'],
    unknown: ['rgba(217,119,6,0.16)', '#b45309']
  }
  const [bg, fg] = colorMap[job.status] || colorMap.unknown
  const badge = el('span', 'badge', getJobStateLabel(job.status))
  badge.style.background = bg
  badge.style.color = fg
  return badge
}

function renderJobScopeBadge(job: BoardNpuQueueJob, experimentJobIds: Set<string>): HTMLElement {
  const isThisExp = Boolean(job.jobId && experimentJobIds.has(job.jobId))
  if (isThisExp) {
    const b = el('span', 'badge', '本实验')
    b.style.cssText = 'margin-left:5px;background:rgba(52,211,153,0.18);color:#34d399'
    return b
  }
  if (job.isOwnUser) {
    const b = el('span', 'badge', '本人其他')
    b.style.cssText = 'margin-left:5px;background:rgba(106,169,255,0.18);color:#6aa9ff'
    return b
  }
  const b = el('span', 'badge', '全机队列')
  b.style.cssText = 'margin-left:5px;background:rgba(148,163,184,0.14);color:#94a3b8'
  return b
}

function renderJobTable(
  title: string,
  jobs: BoardNpuQueueJob[],
  experimentJobIds: Set<string>
): HTMLElement {
  const wrap = el('div')
  wrap.style.marginTop = '10px'
  wrap.append(el('div', 'k', title))
  const table = el('table')
  const thead = el('thead')
  const hr = el('tr')
  for (const h of ['作业 ID', '归属 / 用户', '状态', '卡号', '耗时', '提交时间', '作业名称']) {
    hr.append(el('th', undefined, h))
  }
  thead.append(hr)
  table.append(thead)
  const tbody = el('tbody')
  for (const job of jobs) {
    const tr = el('tr')
    tr.style.cursor = 'default'
    const tdUser = el('td', 'mono nowrap')
    tdUser.append(document.createTextNode(job.user || '--'), renderJobScopeBadge(job, experimentJobIds))
    const tdStatus = el('td', 'nowrap')
    tdStatus.append(renderStatusBadge(job))
    tr.append(
      el('td', 'mono nowrap', job.jobId.slice(0, 12)),
      tdUser,
      tdStatus,
      el('td', 'mono nowrap', job.cards || '--'),
      el('td', 'mono nowrap', job.elapsed || '--'),
      el('td', 'mono muted nowrap', job.submittedAt || '--'),
      el('td', undefined, job.name || '--')
    )
    tbody.append(tr)
  }
  table.append(tbody)
  wrap.append(table)
  return wrap
}

function renderCardSlotsStrip(cards: BoardNpuQueueSnapshot['cards']): HTMLElement {
  if (cards.length === 0) {
    return el('div', 'sub', '设备卡槽明细暂不可用（仅获取到作业列表）。')
  }
  const slotMeta: Record<string, [string, string]> = {
    available: ['free', '空闲'],
    blocked: ['blocked', '阻塞'],
    busy: ['busy', '占用']
  }
  const strip = el('div', 'npu-cards')
  for (const c of cards) {
    const [cls, stateLabel] = slotMeta[c.state] ?? ['unknown', '未知']
    const label = `卡 ${c.id} ${stateLabel}${c.user ? ` · ${c.user}` : ''}`
    const pill = el('span', `npu-slot ${cls}`, label)
    pill.title = `NPU 卡 ${c.id} · 状态 ${c.rawState}${c.jobId ? ` · 作业 ${c.jobId}` : ''}`
    strip.append(pill)
  }
  return strip
}

export function renderNpuQueueCard(options: {
  snapshot: BoardNpuQueueSnapshot | null
  loading: boolean
  experimentJobIds?: Set<string>
  onRefresh: () => void
}): HTMLElement | null {
  const { snapshot, loading, onRefresh } = options
  const experimentJobIds = options.experimentJobIds ?? new Set<string>()
  if (snapshot && !snapshot.configured) {
    return null
  }

  const card = el('div', 'card')
  card.style.marginBottom = '14px'

  const head = el('div', 'npu-head')
  const left = el('div')
  left.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap'
  const hostTitle = snapshot?.sshTarget
    ? `服务器 NPU 队列（${snapshot.sshTarget} · ${snapshot.queueTool}）`
    : '服务器 NPU 队列'
  left.append(el('span', 'k', hostTitle))

  if (snapshot?.targetSource && snapshot.targetSource !== 'none') {
    const srcTag = el('span', 'sub', `来源：${TARGET_SOURCE_LABELS[snapshot.targetSource] || snapshot.targetSource}`)
    srcTag.style.marginTop = '0'
    left.append(srcTag)
  }

  if (snapshot?.ok) {
    const freeCards = snapshot.cards.filter((c) => c.state === 'available').length
    const totalCards = snapshot.cards.length
    if (totalCards > 0) {
      const freeBadge = el('span', 'badge', `空闲卡 ${freeCards}/${totalCards}`)
      freeBadge.style.background =
        freeCards > 0 ? 'rgba(16,185,129,0.16)' : 'rgba(217,119,6,0.18)'
      freeBadge.style.color = freeCards > 0 ? '#059669' : '#b45309'
      left.append(freeBadge)
    }
    const activeBadge = el('span', 'badge', `运行中 ${snapshot.activeCount}`)
    activeBadge.style.cssText = 'background:rgba(217,119,6,0.16);color:#b45309'
    const queueBadge = el('span', 'badge', `排队中 ${snapshot.queuedCount}`)
    queueBadge.style.cssText = 'background:rgba(2,132,199,0.16);color:#0284c7'
    left.append(activeBadge, queueBadge)
    if (snapshot.blockedCount > 0) {
      const blk = el('span', 'badge', `阻塞 ${snapshot.blockedCount}`)
      blk.style.cssText = 'background:rgba(248,113,113,0.22);color:#f87171'
      left.append(blk)
    }
  }

  const right = el('div')
  right.style.cssText = 'display:flex;align-items:center;gap:8px'
  right.append(
    el('span', 'muted mono', snapshot ? `更新于 ${formatClock(snapshot.fetchedAt)}` : '正在查询…')
  )
  const refreshBtn = el('button', 'pill-btn', loading ? '刷新中…' : '刷新队列')
  refreshBtn.type = 'button'
  refreshBtn.disabled = loading
  refreshBtn.addEventListener('click', onRefresh)
  right.append(refreshBtn)

  head.append(left, right)
  card.append(head)

  if (!snapshot) {
    card.append(el('div', 'muted', '正在只读查询服务器 NPU 队列状态…'))
    return card
  }

  if (!snapshot.ok) {
    const warn = el('div', 'insight warn')
    warn.style.marginTop = '4px'
    warn.append(
      el('b', undefined, '队列查询不可用：'),
      document.createTextNode(snapshot.error || '无法获取服务器队列状态')
    )
    if (snapshot.recoveryCommand) {
      warn.append(el('div', 'sub', `检查/恢复命令：${snapshot.recoveryCommand}`))
    }
    card.append(warn)
    return card
  }

  card.append(renderCardSlotsStrip(snapshot.cards))

  if (snapshot.activeJobs.length > 0) {
    card.append(renderJobTable('当前活跃 / 排队作业', snapshot.activeJobs, experimentJobIds))
    if (snapshot.listIncomplete || snapshot.hasUnknownStatus) {
      const expected = snapshot.expectedActiveCount ?? snapshot.activeCount + snapshot.queuedCount + snapshot.blockedCount
      const warn = el('div', 'insight warn')
      warn.style.marginTop = '6px'
      const detail =
        expected > snapshot.activeJobs.length
          ? `汇总显示 ${expected} 条活跃/排队任务，当前已显示 ${snapshot.activeJobs.length}/${expected} 条`
          : '队列明细含未识别状态'
      warn.append(
        el('b', undefined, '队列状态待核实：'),
        document.createTextNode(`${detail}，请点击「刷新队列」复核。`)
      )
      card.append(warn)
    }
  } else if (
    snapshot.listIncomplete ||
    snapshot.listRecognized === false ||
    snapshot.activeCount > 0 ||
    snapshot.queuedCount > 0 ||
    snapshot.blockedCount > 0 ||
    snapshot.cards.some((c) => c.state === 'busy' || c.state === 'blocked')
  ) {
    const warn = el('div', 'insight warn')
    warn.style.marginTop = '4px'
    warn.append(
      el('b', undefined, '队列状态待核实：'),
      document.createTextNode('未获取到完整作业明细或明确空闲汇总，请点击「刷新队列」复核。')
    )
    card.append(warn)
  } else {
    card.append(el('div', 'muted', '服务器当前无运行中或排队作业。'))
  }

  if (snapshot.recentJobs.length > 0) {
    card.append(renderJobTable('最近结束作业（前 3 条）', snapshot.recentJobs.slice(0, 3), experimentJobIds))
  }

  return card
}
