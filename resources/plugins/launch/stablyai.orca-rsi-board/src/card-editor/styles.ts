// Stylesheet for the RSI / Serving Experiment Card editor (theme-aware dark + light).

export const CARD_EDITOR_CSS = `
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
    gap: 10px;
    padding: 12px 18px;
    border-bottom: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-card, #1b1e24);
  }
  .brand { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .brand h1 { margin: 0; font-size: 15.5px; font-weight: 700; }
  .badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .badge.ok { background: rgba(16, 185, 129, 0.16); color: #10b981; }
  .badge.warn { background: rgba(217, 119, 6, 0.16); color: #d97706; }
  .badge.err { background: rgba(220, 38, 38, 0.16); color: #ef4444; }
  .badge.ver { background: rgba(59, 130, 246, 0.14); color: #3b82f6; font-family: var(--orca-font-mono, ui-monospace, monospace); }
  .actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .btn {
    border: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-muted, #22262e);
    color: var(--orca-foreground, #e6e8ec);
    padding: 4px 10px;
    border-radius: 6px;
    font-size: 11.5px;
    cursor: pointer;
  }
  .btn:hover:not(:disabled) { border-color: #3b82f6; color: #3b82f6; }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .btn.active { border-color: rgba(59, 130, 246, 0.6); background: rgba(59, 130, 246, 0.15); color: #3b82f6; font-weight: 600; }
  .btn.danger { color: #ef4444; }
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 360px;
    gap: 14px;
    padding: 14px 18px 28px;
    align-items: start;
  }
  @media (max-width: 1020px) { .layout { grid-template-columns: 1fr; } }
  .card {
    border: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-card, #1b1e24);
    border-radius: 8px;
    padding: 12px 14px;
    margin-bottom: 12px;
  }
  .sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
  }
  .sec-title { font-size: 12px; font-weight: 700; color: var(--orca-foreground, #e6e8ec); }
  .sec-sub { font-size: 11px; color: var(--orca-muted-foreground, #8b93a1); }
  .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .grid5 { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
  @media (max-width: 720px) {
    .grid2, .grid3, .grid5 { grid-template-columns: 1fr; }
  }
  .field { display: flex; flex-direction: column; gap: 4px; }
  .field.full { grid-column: 1 / -1; }
  .field label {
    font-size: 11px;
    color: var(--orca-muted-foreground, #8b93a1);
    font-weight: 600;
  }
  input, select, textarea {
    width: 100%;
    padding: 6px 8px;
    border-radius: 6px;
    border: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-background, #15171c);
    color: var(--orca-foreground, #e6e8ec);
    font: 12px/1.4 var(--orca-font-mono, ui-monospace, monospace);
  }
  textarea { resize: vertical; min-height: 62px; font-family: var(--orca-font-sans, -apple-system, system-ui, sans-serif); }
  input:focus, select:focus, textarea:focus { outline: none; border-color: #3b82f6; }
  .dyn-row {
    display: grid;
    grid-template-columns: 1.3fr 1.1fr 0.6fr 0.7fr 0.7fr auto;
    gap: 6px;
    align-items: center;
    margin-bottom: 6px;
  }
  .dyn-row.sec {
    grid-template-columns: 1.4fr 1.2fr 0.7fr 1fr auto;
  }
  .mono { font-family: var(--orca-font-mono, ui-monospace, monospace); }
  .muted { color: var(--orca-muted-foreground, #8b93a1); font-size: 11.5px; }
  pre.yaml-box {
    margin: 0;
    padding: 10px;
    border-radius: 6px;
    border: 1px solid var(--orca-border, #2f3540);
    background: var(--orca-background, #15171c);
    font: 11.5px/1.55 var(--orca-font-mono, ui-monospace, monospace);
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 360px;
    overflow: auto;
  }
  .checklist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
  .checklist li { font-size: 11.5px; }
  .checklist li.err { color: #ef4444; }
  .checklist li.ok { color: #10b981; }
  .kv { display: flex; justify-content: space-between; gap: 8px; padding: 4px 0; border-bottom: 1px solid var(--orca-border, rgba(255,255,255,0.08)); font-size: 11.5px; }
  .kv:last-child { border-bottom: 0; }
  .kv span:first-child { color: var(--orca-muted-foreground, #8b93a1); }
  .kv span:last-child { text-align: right; font-family: var(--orca-font-mono, ui-monospace, monospace); word-break: break-word; }
  .banner {
    padding: 10px 14px;
    border-radius: 7px;
    background: rgba(220, 38, 38, 0.12);
    border: 1px solid rgba(220, 38, 38, 0.4);
    color: var(--orca-foreground, #e6e8ec);
    margin: 14px 18px;
    white-space: pre-wrap;
  }
  .info-banner {
    padding: 8px 12px;
    border-radius: 7px;
    background: rgba(59, 130, 246, 0.1);
    border: 1px solid rgba(59, 130, 246, 0.3);
    color: var(--orca-foreground, #e6e8ec);
    margin-bottom: 12px;
    font-size: 11.5px;
  }
`
