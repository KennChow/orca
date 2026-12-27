// Shared DOM helpers, styles, and Chinese badge builders for the wide-screen board editor.
import { getStatusMeta } from '../labels'
import type { BoardData, BoardMetricSlot } from '../protocol'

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
    border-color: rgba(59, 130, 246, 0.55);
    background: rgba(59, 130, 246, 0.16);
    color: var(--orca-foreground, #6aa9ff);
    font-weight: 600;
  }
  .pill-btn.warn { border-color: rgba(217, 119, 6, 0.5); color: #d97706; }
  button:focus-visible, [tabindex]:focus-visible {
    outline: 2px solid #6aa9ff;
    outline-offset: 2px;
  }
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
  .split { display: grid; grid-template-columns: minmax(0, 1fr) 390px; gap: 14px; align-items: start; }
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
  .insight {
    margin-top: 10px;
    padding: 8px 11px;
    border-radius: 6px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--orca-foreground, #e6e8ec);
  }
  .insight.warn { background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(217, 119, 6, 0.45); }
  .insight.danger { background: rgba(239, 68, 68, 0.14); border: 1px solid rgba(220, 38, 38, 0.5); }
  .insight.info { background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(14, 165, 233, 0.35); }
  .topbar-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .diag-details { position: relative; display: inline-block; }
  .diag-details summary {
    list-style: none;
    cursor: pointer;
    font-size: 11px;
    color: var(--orca-muted-foreground, #8b93a1);
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid var(--orca-border, #2f3540);
  }
  .diag-pop {
    position: absolute;
    right: 0;
    top: 28px;
    z-index: 20;
    min-width: 240px;
    padding: 8px 10px;
    border-radius: 7px;
    border: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-card, #1b1e24);
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.28);
    font-size: 11px;
  }
  .k { font-size: 11px; color: var(--orca-muted-foreground, #8b93a1); margin-bottom: 4px; font-weight: 600; }
  .nowrap { white-space: nowrap; }
  .v { font-size: 16px; font-weight: 700; font-family: var(--orca-font-mono, ui-monospace, monospace); }
  .sub { font-size: 11px; color: var(--orca-muted-foreground, #8b93a1); margin-top: 4px; font-family: var(--orca-font-mono, ui-monospace, monospace); }
  .cmp-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    margin: 6px 0 8px;
  }
  .cmp-cell {
    border: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-background, #15171c);
    border-radius: 6px;
    padding: 7px 9px;
  }
  .cmp-cell .sub { margin-top: 0; font-size: 10.5px; }
  .cmp-val { font-size: 13.5px; font-weight: 700; margin-top: 2px; }
  .ref {
    font-family: var(--orca-font-mono, ui-monospace, monospace);
    font-size: 11px;
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 4px;
    border: 1px solid rgba(59, 130, 246, 0.4);
    background: rgba(59, 130, 246, 0.14);
    color: #3b82f6;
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
  th, td { text-align: left; padding: 8px 9px; border-bottom: 1px solid var(--orca-border, #2f3540); vertical-align: top; }
  th { font-size: 11px; color: var(--orca-muted-foreground, #8b93a1); font-weight: 600; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  tbody tr { cursor: pointer; }
  tbody tr:hover { background: rgba(128, 128, 128, 0.08); }
  tbody tr.sel { background: rgba(59, 130, 246, 0.12); }
  .mono { font-family: var(--orca-font-mono, ui-monospace, monospace); }
  .muted { color: var(--orca-muted-foreground, #8b93a1); }
  .nowrap { white-space: nowrap; }
  .clamp4 { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .kanban { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px; }
  .kcol { border: 1px solid var(--orca-border, #2f3540); background: var(--orca-card, #1b1e24); border-radius: 8px; padding: 8px; }
  .kcol-head { display: flex; justify-content: space-between; font-size: 11.5px; font-weight: 700; margin-bottom: 8px; }
  .kcard { border: 1px solid var(--orca-border, #2f3540); background: var(--orca-background, #15171c); border-radius: 6px; padding: 8px; margin-bottom: 7px; cursor: pointer; }
  .kcard.sel { border-color: #3b82f6; background: rgba(59, 130, 246, 0.1); }
  .drawer-sec { border-top: 1px solid var(--orca-border, #2f3540); padding-top: 9px; margin-top: 9px; }
  .drawer-sec:first-child { border-top: 0; padding-top: 0; margin-top: 0; }
  .npu-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
  .npu-cards { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
  .npu-slot {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 6px;
    font-size: 11px;
    font-family: var(--orca-font-mono, ui-monospace, monospace);
    border: 1px solid var(--orca-border, #2f3540);
  }
  .npu-slot.free { background: rgba(16, 185, 129, 0.14); border-color: rgba(5, 150, 105, 0.48); color: #059669; }
  .npu-slot.busy { background: rgba(217, 119, 6, 0.14); border-color: rgba(180, 83, 9, 0.48); color: #b45309; }
  .npu-slot.blocked { background: rgba(239, 68, 68, 0.16); border-color: rgba(220, 38, 38, 0.55); color: #dc2626; }
  .npu-slot.unknown { background: rgba(139, 147, 161, 0.14); color: var(--orca-muted-foreground, #8b93a1); }
  .err { color: #dc2626; padding: 14px; font-family: monospace; white-space: pre-wrap; }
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

export function makeStatusBadge(status: string, board?: BoardData | null): HTMLElement {
  const meta = getStatusMeta(status, board)
  const b = el('span', 'badge', meta.label)
  b.style.color = meta.color
  b.style.background = `${meta.color}24`
  return b
}
