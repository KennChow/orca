// Shared styles, status metadata, and DOM formatting helpers for the wide-screen board editor.
import type { BoardMetricSlot } from '../protocol'

export const STATUS_META: Record<string, { label: string; color: string }> = {
  discussing: { label: '讨论中', color: '#a78bfa' },
  queued: { label: '已入队', color: '#38bdf8' },
  implementing: { label: '实施中', color: '#60a5fa' },
  testing: { label: '上板中', color: '#f59e0b' },
  reviewing: { label: '复核中', color: '#2dd4bf' },
  rework: { label: '返修中', color: '#fb923c' },
  adopted: { label: '已采纳', color: '#34d399' },
  dormant: { label: '挂起 dormant', color: '#fbbf24' },
  closed_rejected: { label: '已拒绝', color: '#f87171' }
}

export const KANBAN_COLUMNS = [
  { key: 'discussing', title: '讨论中', statuses: ['discussing', 'rework'] },
  { key: 'queued', title: '已入队', statuses: ['queued'] },
  { key: 'implementing', title: '实施中', statuses: ['implementing'] },
  { key: 'testing', title: '上板 / 复核', statuses: ['testing', 'reviewing'] },
  { key: 'adopted', title: '已采纳', statuses: ['adopted'] },
  { key: 'dormant', title: '挂起 dormant', statuses: ['dormant'] },
  { key: 'closed_rejected', title: '已拒绝', statuses: ['closed_rejected'] }
]

export const ROOT_CAUSE_LABELS: Record<string, string> = {
  verified_gain: '实测净收益',
  physical_impossible: '物理上不成立',
  constraint_violation: '违反任务约束',
  already_covered: '已经等价覆盖',
  impl_failed: '当前实现失败',
  masked_no_diff: '被遮蔽/无差异'
}

export const BOARD_EDITOR_CSS = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    font: 12.5px/1.5 var(--orca-font-sans, -apple-system, "PingFang SC", system-ui, sans-serif);
    color: var(--orca-foreground, #e6e8ec);
    background: var(--orca-background, #15171c);
  }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    padding: 12px 18px;
    border-bottom: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-card, #1b1e24);
  }
  .brand { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  .brand h1 { margin: 0; font-size: 16px; font-weight: 700; }
  .tabs { display: flex; gap: 4px; background: var(--orca-muted, #22262e); padding: 3px; border-radius: 7px; }
  .tab {
    border: 0;
    background: transparent;
    color: var(--orca-muted-foreground, #8b93a1);
    padding: 4px 12px;
    border-radius: 5px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .tab.active { background: var(--orca-card, #2b313c); color: var(--orca-foreground, #e6e8ec); }
  .pill-btn {
    border: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-card, #22262e);
    color: var(--orca-muted-foreground, #8b93a1);
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 11.5px;
    cursor: pointer;
  }
  .pill-btn.active {
    border-color: rgba(106, 169, 255, 0.55);
    background: rgba(106, 169, 255, 0.16);
    color: #6aa9ff;
    font-weight: 600;
  }
  .pill-btn.warn { border-color: rgba(251, 191, 36, 0.5); color: #fbbf24; }
  .filterbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 18px;
    border-bottom: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-background, #15171c);
  }
  .filter-label { font-size: 11px; color: var(--orca-muted-foreground, #8b93a1); font-weight: 600; }
  .content { padding: 14px 18px 24px; }
  .split { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 14px; align-items: start; }
  .progress-grid { display: grid; grid-template-columns: minmax(0, 1fr) 430px; gap: 14px; align-items: start; }
  @media (max-width: 1120px) { .progress-grid { grid-template-columns: 1fr; } }
  @media (max-width: 980px) { .split { grid-template-columns: 1fr; } }
  .card {
    border: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-card, #1b1e24);
    border-radius: 8px;
    padding: 12px 14px;
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
    gap: 10px;
    margin-bottom: 14px;
  }
  .insight { margin-top: 10px; padding: 8px 11px; border-radius: 6px; font-size: 12px; line-height: 1.5; }
  .insight.warn { background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.4); color: #f3d9a4; }
  .insight.danger { background: rgba(248, 113, 113, 0.12); border: 1px solid rgba(248, 113, 113, 0.45); color: #fecaca; }
  .insight.info { background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.3); color: #bae6fd; }
  .topbar-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .k { font-size: 11px; color: var(--orca-muted-foreground, #8b93a1); margin-bottom: 4px; font-weight: 600; }
  .v { font-size: 16px; font-weight: 700; font-family: var(--orca-font-mono, ui-monospace, monospace); }
  .sub { font-size: 11px; color: var(--orca-muted-foreground, #8b93a1); margin-top: 4px; font-family: var(--orca-font-mono, ui-monospace, monospace); }
  .ref {
    font-family: var(--orca-font-mono, ui-monospace, monospace);
    font-size: 11px;
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 4px;
    border: 1px solid rgba(106, 169, 255, 0.35);
    background: rgba(106, 169, 255, 0.12);
    color: #6aa9ff;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td {
    text-align: left;
    padding: 8px 10px;
    border-bottom: 1px solid var(--orca-border, #2f3540);
    vertical-align: top;
    word-break: break-word;
  }
  .clamp4 { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  th { color: var(--orca-muted-foreground, #8b93a1); font-weight: 600; font-size: 11px; }
  tbody tr { cursor: pointer; }
  tbody tr:hover { background: rgba(255, 255, 255, 0.03); }
  tbody tr.sel { background: rgba(106, 169, 255, 0.1); }
  .kanban { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px; }
  .kcol {
    border: 1px solid var(--orca-border, #2f3540);
    background: rgba(255, 255, 255, 0.02);
    border-radius: 8px;
    padding: 8px;
    min-height: 160px;
  }
  .kcol-head {
    display: flex;
    justify-content: space-between;
    font-size: 11.5px;
    font-weight: 700;
    margin-bottom: 8px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--orca-border, #2f3540);
  }
  .kcard {
    border: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-card, #1b1e24);
    border-radius: 6px;
    padding: 8px;
    margin-bottom: 8px;
    cursor: pointer;
  }
  .kcard.sel { border-color: #6aa9ff; box-shadow: 0 0 0 1px rgba(106, 169, 255, 0.4); }
  .drawer-sec { padding: 8px 0; border-top: 1px solid var(--orca-border, #2f3540); }
  .drawer-sec:first-child { border-top: 0; padding-top: 0; }
  .mono { font-family: var(--orca-font-mono, ui-monospace, monospace); }
  .nowrap { white-space: nowrap; }
  .muted { color: var(--orca-muted-foreground, #8b93a1); }
  .err { color: var(--orca-destructive, #f87171); white-space: pre-wrap; padding: 16px; }
`

export function el<K extends keyof HTMLElementTagNameMap>(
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

export function fmtVal(val: number | null | undefined, unit?: string): string {
  if (typeof val !== 'number') {
    return '--'
  }
  const numStr = Number.isInteger(val) ? String(val) : Number(val.toFixed(2)).toString()
  return unit ? `${numStr} ${unit}` : numStr
}

export function fmtMetricHeader(ver: string, pm?: BoardMetricSlot | null): string {
  if (!pm || !pm.name) {
    return `${ver} · 主指标待填`
  }
  let base = `${ver} · ${pm.name} ${fmtVal(pm.value, pm.unit)}`
  if (typeof pm.value === 'number' && typeof pm.baseline === 'number' && pm.baseline !== 0) {
    const pct = ((pm.value - pm.baseline) / Math.abs(pm.baseline)) * 100
    base += ` (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)`
  }
  if (typeof pm.target === 'number') {
    base += ` · 目标 ${fmtVal(pm.target, pm.unit)}`
  }
  return base
}

export function makeStatusBadge(status: string): HTMLElement {
  const meta = STATUS_META[status] || { label: status, color: '#8b93a1' }
  const b = el('span', 'badge', meta.label)
  b.style.color = meta.color
  b.style.background = `${meta.color}24`
  return b
}
