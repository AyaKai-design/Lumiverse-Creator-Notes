export const CREATOR_NOTES_CSS = `
/* ── Card Action Buttons (Character Grid / Single / List) ── */
.lcn-card-btn {
  appearance: none;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  cursor: pointer;
  color: var(--lumiverse-text, #f3f4f6);
  opacity: 0;
  transition:
    opacity var(--lumiverse-transition-fast, 0.2s ease),
    background var(--lumiverse-transition-fast, 0.2s ease),
    border-color var(--lumiverse-transition-fast, 0.2s ease),
    color var(--lumiverse-transition-fast, 0.2s ease),
    transform var(--lumiverse-transition-fast, 0.2s ease);
}

.lcn-card-btn--grid,
.lcn-card-btn--grid-edge {
  position: absolute;
  top: 8px;
  right: calc(8px + var(--lumiverse-btn-icon, 28px) + 6px);
  width: var(--lumiverse-btn-icon, 28px);
  height: var(--lumiverse-btn-icon, 28px);
  border-radius: 50%;
  background: var(--lumiverse-fill-heavy, rgba(16, 18, 26, 0.78));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.16));
  z-index: 2;
}

.lcn-card-btn--grid-edge {
  right: 8px;
}

.lcn-card-btn--list {
  width: var(--lumiverse-btn-icon, 28px);
  height: var(--lumiverse-btn-icon, 28px);
  border-radius: 6px;
  background: transparent;
  border: none;
  color: var(--lumiverse-text-dim, #9ca3af);
  flex-shrink: 0;
}

.lcn-card-btn--slot {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 2;
  width: var(--lumiverse-btn-icon, 28px);
  height: var(--lumiverse-btn-icon, 28px);
  border-radius: 50%;
  background: var(--lumiverse-fill-heavy, rgba(16, 18, 26, 0.78));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.16));
}

@media (hover: hover) {
  [data-lcn-card]:hover .lcn-card-btn,
  [data-lcn-card]:focus-within .lcn-card-btn {
    opacity: 1;
  }

  [data-lcn-card]:hover .lcn-card-btn.is-empty-notes,
  [data-lcn-card]:focus-within .lcn-card-btn.is-empty-notes {
    opacity: 0.72;
  }
}

[data-lcn-card][data-lcn-touch-revealed="true"] .lcn-card-btn,
.lcn-card-btn:focus-visible {
  opacity: 1;
  pointer-events: auto;
}

[data-lcn-card][data-lcn-touch-revealed="true"] .lcn-card-btn.is-empty-notes {
  opacity: 0.72;
}

.lcn-card-btn--grid:hover,
.lcn-card-btn--grid-edge:hover,
.lcn-card-btn--slot:hover {
  background: var(--lumiverse-fill-deepest, rgba(10, 12, 18, 0.94));
  border-color: var(--lumiverse-primary, #6366f1);
  color: #ffffff;
  transform: scale(1.1);
  opacity: 1 !important;
}

.lcn-card-btn--list:hover {
  color: var(--lumiverse-primary, #6366f1);
  opacity: 1 !important;
}

.lcn-card-btn.is-has-notes {
  border-color: var(--lumiverse-primary-050, rgba(99, 102, 241, 0.45));
}

.lcn-card-btn:focus-visible {
  outline: 2px solid var(--lumiverse-primary, #6366f1);
  outline-offset: 2px;
}

@media (hover: none) {
  .lcn-card-btn {
    pointer-events: none;
  }
}

/* ── Creator Notes Drawer Tab ── */
.lcn-root {
  --lcn-bg: var(--lumiverse-bg, #13141a);
  --lcn-surface: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  --lcn-surface-hover: var(--lumiverse-fill-hover, rgba(255, 255, 255, 0.08));
  --lcn-border: var(--lumiverse-border, rgba(255, 255, 255, 0.12));
  --lcn-border-hover: var(--lumiverse-border-hover, rgba(255, 255, 255, 0.22));
  --lcn-text: var(--lumiverse-text, #f3f4f6);
  --lcn-muted: var(--lumiverse-text-muted, #9ca3af);
  --lcn-dim: var(--lumiverse-text-dim, #6b7280);
  --lcn-primary: var(--lumiverse-primary, #6366f1);
  --lcn-accent: var(--lumiverse-accent, #6366f1);
  --lcn-radius: var(--lumiverse-radius, 10px);
  --lcn-keyboard-inset: 0px;

  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--lcn-text);
  font-size: 13px;
  line-height: 1.5;
  padding: calc(env(safe-area-inset-top, 0px) + 12px) 12px calc(var(--lcn-keyboard-inset) + 14px);
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
}

.lcn-root * {
  box-sizing: border-box;
}

.lcn-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.lcn-toolbar-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.lcn-segmented {
  display: inline-flex;
  background: var(--lcn-surface);
  border: 1px solid var(--lcn-border);
  border-radius: 8px;
  padding: 2px;
  gap: 2px;
}

.lcn-seg-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--lcn-muted);
  padding: 4px 9px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}

.lcn-seg-btn:hover {
  color: var(--lcn-text);
}

.lcn-seg-btn.is-active {
  background: var(--lcn-primary);
  color: #ffffff;
}

.lcn-btn {
  appearance: none;
  border: 1px solid var(--lcn-border);
  background: var(--lcn-surface);
  color: var(--lcn-text);
  padding: 5px 10px;
  min-height: 30px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: background 140ms ease, border-color 140ms ease, opacity 140ms ease;
}

.lcn-btn:hover:not(:disabled) {
  background: var(--lcn-surface-hover);
  border-color: var(--lcn-border-hover);
}

.lcn-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.lcn-btn-primary {
  background: var(--lcn-primary);
  border-color: var(--lcn-primary);
  color: #ffffff;
}

.lcn-btn-primary:hover:not(:disabled) {
  opacity: 0.92;
  background: var(--lcn-primary);
}

.lcn-btn:focus-visible,
.lcn-seg-btn:focus-visible,
.lcn-input:focus-visible,
.lcn-list-item:focus-visible,
.lcn-recent-chip:focus-visible {
  outline: 2px solid var(--lcn-primary);
  outline-offset: 2px;
}

.lcn-char-header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  background: var(--lcn-surface);
  border: 1px solid var(--lcn-border);
  border-radius: var(--lcn-radius);
}

.lcn-avatar {
  width: 48px;
  height: 48px;
  border-radius: 10px;
  overflow: hidden;
  flex-shrink: 0;
  background: rgba(99, 102, 241, 0.14);
  border: 1px solid var(--lcn-border);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  font-weight: 600;
  color: var(--lcn-text);
}

.lcn-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.lcn-char-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.lcn-char-name {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--lcn-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lcn-char-creator {
  font-size: 12px;
  color: var(--lcn-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lcn-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}

.lcn-tag {
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--lcn-border);
  color: var(--lcn-muted);
}

.lcn-recent-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.lcn-recent-label {
  font-size: 11px;
  color: var(--lcn-dim);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.lcn-recent-chip {
  appearance: none;
  border: 1px solid var(--lcn-border);
  background: var(--lcn-surface);
  color: var(--lcn-muted);
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  cursor: pointer;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lcn-recent-chip:hover {
  color: var(--lcn-text);
  background: var(--lcn-surface-hover);
}

.lcn-recent-chip.is-active {
  border-color: var(--lcn-primary);
  color: var(--lcn-text);
  background: rgba(99, 102, 241, 0.16);
}

.lcn-notes-card {
  flex: 1;
  min-height: 140px;
  padding: 14px;
  background: var(--lcn-surface);
  border: 1px solid var(--lcn-border);
  border-radius: var(--lcn-radius);
  overflow-y: auto;
  word-break: break-word;
}

.lcn-raw-pre {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  color: var(--lcn-text);
}

.lcn-empty,
.lcn-status {
  padding: 20px 14px;
  text-align: center;
  color: var(--lcn-muted);
  font-size: 13px;
}

.lcn-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: var(--lcn-radius);
  border: 1px solid rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.1);
  color: var(--lcn-text);
  font-size: 12.5px;
}

.lcn-banner--error {
  border-color: rgba(239, 68, 68, 0.4);
  background: rgba(239, 68, 68, 0.1);
}

.lcn-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.lcn-input {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--lcn-border);
  background: var(--lcn-surface);
  color: var(--lcn-text);
  font-size: 12.5px;
}

.lcn-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lcn-list-item {
  appearance: none;
  width: 100%;
  text-align: left;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--lcn-border);
  background: var(--lcn-surface);
  color: var(--lcn-text);
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease;
}

.lcn-list-item:hover {
  background: var(--lcn-surface-hover);
  border-color: var(--lcn-border-hover);
}

.lcn-list-item-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.lcn-list-item-name {
  font-weight: 600;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lcn-list-item-sub {
  font-size: 11.5px;
  color: var(--lcn-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lcn-pill {
  flex-shrink: 0;
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--lcn-border);
  color: var(--lcn-muted);
}

.lcn-pill.is-notes {
  border-color: rgba(99, 102, 241, 0.45);
  background: rgba(99, 102, 241, 0.14);
  color: var(--lcn-text);
}

/* ── Rich HTML + Markdown inside Notes Card ── */
.lcn-notes-body {
  font-size: 13px;
  line-height: 1.55;
  color: var(--lcn-text);
}
.lcn-notes-body > *:first-child {
  margin-top: 0;
}
.lcn-notes-body > *:last-child {
  margin-bottom: 0;
}
.lcn-notes-body p {
  margin: 0 0 10px;
}
.lcn-notes-body center {
  display: block;
  text-align: center;
}
.lcn-notes-body h1,
.lcn-notes-body h2,
.lcn-notes-body h3,
.lcn-notes-body h4,
.lcn-notes-body h5,
.lcn-notes-body h6 {
  margin: 14px 0 6px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--lcn-text);
}
.lcn-notes-body h1 { font-size: 17px; }
.lcn-notes-body h2 { font-size: 15.5px; }
.lcn-notes-body h3 { font-size: 14px; }
.lcn-notes-body h4,
.lcn-notes-body h5,
.lcn-notes-body h6 { font-size: 13px; }
.lcn-notes-body ul,
.lcn-notes-body ol {
  margin: 0 0 10px;
  padding-left: 20px;
}
.lcn-notes-body li + li {
  margin-top: 3px;
}
.lcn-notes-body blockquote {
  margin: 0 0 10px;
  padding: 6px 10px;
  border-left: 3px solid var(--lcn-primary);
  background: rgba(255, 255, 255, 0.03);
  color: var(--lcn-muted);
  border-radius: 0 6px 6px 0;
}
.lcn-notes-body pre {
  margin: 0 0 10px;
  padding: 10px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.28);
  border: 1px solid var(--lcn-border);
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}
.lcn-notes-body code {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.08);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}
.lcn-notes-body pre code {
  padding: 0;
  background: transparent;
}
.lcn-notes-body hr {
  border: none;
  border-top: 1px solid var(--lcn-border);
  margin: 12px 0;
}
.lcn-notes-body a {
  color: var(--lcn-primary);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.lcn-notes-body img {
  max-width: 100%;
  height: auto;
  border-radius: 6px;
}
.lcn-notes-body table {
  width: 100%;
  border-collapse: collapse;
  margin: 0 0 10px;
  font-size: 12px;
}
.lcn-notes-body th,
.lcn-notes-body td {
  padding: 6px 8px;
  border: 1px solid var(--lcn-border);
  text-align: left;
}
.lcn-notes-body th {
  background: rgba(255, 255, 255, 0.05);
  font-weight: 600;
}
.lcn-notes-body details {
  margin: 0 0 10px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--lcn-border);
  background: rgba(255, 255, 255, 0.02);
}
.lcn-notes-body summary {
  cursor: pointer;
  font-weight: 600;
}
`;
