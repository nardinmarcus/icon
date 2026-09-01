// Shared workbench chrome: command bar, controls, Doctor issues, Download Review overlay.
const {
  WB_GLYPHS,
} = window;

function WBStatusDot({ tone, className }) {
  return <span className={`wb-dot wb-dot-${tone} ${className || ''}`} aria-hidden="true" />;
}

function WBSectionHeading(props) {
  const { title, meta, children } = props;
  return (
    <div className="wb-section-head">
      <div className="wb-section-head-copy">
        <h2>{title}</h2>
        {meta ? <span className="wb-section-meta">{meta}</span> : null}
      </div>
      {children ? <div className="wb-section-head-actions">{children}</div> : null}
    </div>
  );
}

function WBSlider(props) {
  const { label, value, min, max, onChange, unit, disabled } = props;
  return (
    <label className="wb-field">
      <span className="wb-field-label">{label}</span>
      <input
        type="range" min={min} max={max} value={value} disabled={disabled}
        style={{ '--fill': `${max > min ? ((value - min) / (max - min)) * 100 : 0}%` }}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
      <span className="wb-field-value">{value}{unit || ''}</span>
    </label>
  );
}

function WBSegmented(props) {
  const { options, value, onChange, ariaLabel, compact } = props;
  return (
    <div className={`wb-segmented ${compact ? 'wb-segmented-compact' : ''}`} role="radiogroup" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          className={value === opt.value ? 'is-active' : ''}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function WBCommandBar(props) {
  const {
    t, locale, onLocale, appearance, onAppearance, phaseLabel,
    downloadLabel, onDownload, onHelp, projectMenu, onPalette, onUndo, onRedo,
  } = props;
  return (
    <header className="wb-app-bar">
      <span className="wb-brand">{t('app.brand')}</span>
      <h1 className="wb-visually-hidden">{t('workbench.title')}</h1>
      <span className="wb-phase"><WBStatusDot tone="ok" />{phaseLabel}</span>
      <div className="wb-app-actions">
        {projectMenu}
        <button type="button" className="wb-palette-button" onClick={onPalette} aria-label={t('workbench.title')}>
          <kbd aria-hidden="true">{t('commands.palette')}</kbd>
        </button>
        <button type="button" className="wb-toolbar-button" onClick={onUndo}>{t('history.undo')}</button>
        <button type="button" className="wb-toolbar-button" onClick={onRedo}>{t('history.redo')}</button>
        <WBSegmented
          compact
          ariaLabel={t('appearance.control.label')}
          value={appearance}
          onChange={onAppearance}
          options={[
            { value: 'light', label: t('appearance.light') },
            { value: 'dark', label: t('appearance.dark') },
          ]}
        />
        <WBSegmented
          compact
          ariaLabel={t('locale.control.label')}
          value={locale}
          onChange={onLocale}
          options={[{ value: 'en', label: 'EN' }, { value: 'zh', label: '中文' }]}
        />
        <button type="button" className="wb-download-button" onClick={onDownload}>{downloadLabel}</button>
        <button type="button" className="wb-ghost-action" onClick={onHelp} aria-label={t('workbench.title')}>?</button>
      </div>
    </header>
  );
}

function WBDoctorIssue(props) {
  const { issue, t, onConfirm, confirmed } = props;
  return (
    <li className="wb-doctor-issue" data-severity={issue.severity}>
      <div className="wb-doctor-issue-main">
        <p className="wb-doctor-issue-title">{issue.title}</p>
        <p className="wb-doctor-issue-help">{issue.help}</p>
      </div>
      <div className="wb-doctor-issue-side">
        <code className="wb-rule-id">{issue.rule}</code>
        {issue.severity === 'warning' && onConfirm ? (
          <button type="button" className={`wb-chip-button ${confirmed ? 'is-confirmed' : ''}`} onClick={onConfirm} disabled={confirmed}>
            {confirmed ? t('doctor.confirmed') : t('doctor.confirm')}
          </button>
        ) : null}
      </div>
    </li>
  );
}

function WBDownloadReview(props) {
  const { open, t, files, revision, enabledNames, onClose, onConfirm } = props;
  const [selected, setSelected] = React.useState(null);
  React.useEffect(() => { if (open) setSelected(null); }, [open]);
  if (!open) return null;
  const groups = enabledNames
    .map((name) => ({ name, rows: files.filter((f) => f.target === name) }))
    .filter((g) => g.rows.length > 0);
  return (
    <div className="wb-review-scrim" role="dialog" aria-modal="true" aria-label={t('downloadReview.title')} data-screen-label="Download Review">
      <div className="wb-review-panel">
        <div className="wb-review-head">
          <div>
            <p className="wb-review-eyebrow">{t('downloadReview.eyebrow')}</p>
            <h2>{t('downloadReview.title')}</h2>
            <p className="wb-review-summary">{t('downloadReview.summary', { revision, count: files.length })} · {t('downloadReview.reviewing')}</p>
          </div>
          <button type="button" className="wb-chip-button" onClick={onClose} aria-label={t('downloadReview.close')}>✕</button>
        </div>
        <div className="wb-review-body">
          <div className="wb-review-files" aria-label={t('downloadReview.files')}>
            {groups.length === 0 ? <p className="wb-review-empty">{t('downloadReview.empty')}</p> : null}
            {groups.map((group) => (
              <section key={group.name} className="wb-review-group">
                <h3><WBStatusDot tone="ok" />{group.name}<span>{t('downloadReview.files')} · {group.rows.length}</span></h3>
                <ul>
                  {group.rows.map((row) => (
                    <li key={row.path}>
                      <button
                        type="button"
                        className={selected && selected.path === row.path && selected.target === row.target ? 'is-selected' : ''}
                        onClick={() => setSelected(row)}
                      >
                        <code>{row.path}</code>
                        <span>{row.bytes.toLocaleString()} B</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <aside className="wb-review-facts" aria-label={t('downloadReview.details')}>
            <h3>{t('downloadReview.details')}</h3>
            {selected ? (
              <dl>
                <dt>{t('downloadReview.path')}</dt><dd><code>{selected.target}/{selected.path}</code></dd>
                <dt>{t('downloadReview.mediaType')}</dt><dd>{selected.format}</dd>
                <dt>{t('downloadReview.byteCount')}</dt><dd><code>{selected.bytes.toLocaleString()}</code></dd>
                <dt>{t('downloadReview.sha256')}</dt><dd><code className="wb-sha">sha256:{selected.sha}…</code></dd>
              </dl>
            ) : (
              <p className="wb-review-empty">{t('downloadReview.select')}</p>
            )}
          </aside>
        </div>
        <footer className="wb-review-foot">
          <p>{t('downloadReview.immutable')}</p>
          <div>
            <button type="button" className="wb-secondary-button" onClick={onClose}>{t('downloadReview.close')}</button>
            <button type="button" className="wb-download-button" onClick={onConfirm} disabled={files.length === 0}>
              {t('downloadReview.confirm')}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

function WBToast({ toast }) {
  if (!toast) return null;
  return <div className="wb-toast" role="status"><WBStatusDot tone="ok" />{toast}</div>;
}

Object.assign(window, {
  WBStatusDot, WBSectionHeading, WBSlider, WBSegmented,
  WBCommandBar, WBDoctorIssue, WBDownloadReview, WBToast,
});
