// Live server NPU queue status card for the wide-screen board editor.
import { getJobStateLabel } from '../labels'
import type { BoardNpuQueueJob, BoardNpuQueueSnapshot } from '../protocol'
import { el } from './styles'

function formatClock(iso?: string | null): string {
  if (!iso) {return '--'}
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) {return iso}
  const d = new Date(ms)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function makeJobStatusBadge(job: BoardNpuQueueJob): HTMLElement {
  const colorMap: Record<BoardNpuQueueJob['status'], string> = {
    running: '#f59e0b',
    queued: '#38bdf8',
    blocked: '#f87171',
    finished: '#34d399',
    failed: '#f87171',
    cancelled: '#8b93a1',
    unknown: '#8b93a1'
  }
  const color = colorMap[job.status] || '#8b93a1'
  const badge = el('span', 'badge', getJobStateLabel(job.status))
  badge.style.color = color
  badge.style.background = `${color}24`
  return badge
}

function renderJobTable(jobs: BoardNpuQueueJob[], title: string): HTMLElement {
  const wrap = el('div')
  wrap.style.marginTop = '6px'
  wrap.append(el('div', 'k', title))
  const table = el('table')
  const thead = el('thead')
  const hr = el('tr')
  for (const h of ['作业 ID', '用户', '状态', '卡号', '耗时', '提交时间', '作业名称']) {
    hr.append(el('th', undefined, h))
  }
  thead.append(hr)
  table.append(thead)
  const tbody = el('tbody')
  for (const job of jobs) {
    const tr = el('tr')
    tr.style.cursor = 'default'
    const tdUser = el('td', 'mono nowrap')
    tdUser.append(document.createTextNode(job.user))
    if (job.isOwnUser) {
      const own = el('span', 'badge', '本人')
      own.style.cssText = 'margin-left:5px;background:rgba(106,169,255,0.18);color:#6aa9ff'
      tdUser.append(own)
    }
    const tdStatus = el('td', 'nowrap')
    tdStatus.append(makeJobStatusBadge(job))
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

export function renderNpuQueueCard(options: {
  snapshot: BoardNpuQueueSnapshot | null
  loading: boolean
  onRefresh: () => void
}): HTMLElement | null {
  const { snapshot, loading, onRefresh } = options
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
  if (snapshot?.ok) {
    const freeCards = snapshot.cards.filter((c) => c.state === 'available').length
    const totalCards = snapshot.cards.length
    if (totalCards > 0) {
      const freeBadge = el('span', 'badge', `空闲卡 ${freeCards}/${totalCards}`)
      freeBadge.style.cssText =
        freeCards > 0
          ? 'background:rgba(52,211,153,0.16);color:#34d399'
          : 'background:rgba(245,158,11,0.18);color:#fbbf24'
      left.append(freeBadge)
    }
    const activeBadge = el('span', 'badge', `运行中 ${snapshot.activeCount}`)
    activeBadge.style.cssText = 'background:rgba(245,158,11,0.16);color:#f59e0b'
    const queueBadge = el('span', 'badge', `排队中 ${snapshot.queuedCount}`)
    queueBadge.style.cssText = 'background:rgba(56,189,248,0.16);color:#38bdf8'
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
    warn.style.marginTop = '2px'
    warn.append(
      el('b', undefined, '队列查询不可用：'),
      document.createTextNode(snapshot.error || '未知错误')
    )
    if (snapshot.recoveryCommand) {
      warn.append(el('div', 'sub', `恢复 SSH 连接命令：${snapshot.recoveryCommand}`))
    }
    card.append(warn)
    return card
  }

  if (snapshot.cards.length > 0) {
    const strip = el('div', 'npu-cards')
    for (const c of snapshot.cards) {
      const cls =
        c.state === 'available'
          ? 'free'
          : c.state === 'busy'
            ? 'busy'
            : c.state === 'blocked'
              ? 'blocked'
              : 'unknown'
      const label =
        c.state === 'available'
          ? `卡 ${c.id} 空闲`
          : c.state === 'busy'
            ? `卡 ${c.id} ${c.user ? c.user : '占用'}`
            : c.state === 'blocked'
              ? `卡 ${c.id} 阻塞`
              : `卡 ${c.id} ${c.rawState}`
      const pill = el('span', `npu-slot ${cls}`, label)
      if (c.jobId || c.user) {
        pill.title = `卡 ${c.id} · 状态=${c.rawState}${c.user ? ` · 用户=${c.user}` : ''}${c.jobId ? ` · 作业=${c.jobId}` : ''}`
      }
      strip.append(pill)
    }
    card.append(strip)
  }

  if (snapshot.activeJobs.length > 0) {
    card.append(renderJobTable(snapshot.activeJobs, '当前运行与排队作业'))
  } else {
    card.append(el('div', 'muted', '当前无运行中或排队中的作业，可直接按单卡规则提交任务。'))
    if (snapshot.recentJobs.length > 0) {
      card.append(renderJobTable(snapshot.recentJobs.slice(0, 3), '最近结束作业（前 3 条）'))
    }
  }

  return card
}
