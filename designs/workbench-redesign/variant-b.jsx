// Variant B — "Focal Well".
// Preview-first rearrangement: slim mode rail + on-demand editor panel feed one large
// specimen well; readiness, scenario filmstrip, and delivery dock live beneath it.
const {
  WBSpecimen, WBScenarioThumb, WBSectionHeading, WBSlider, WBSegmented,
  WBStatusDot, WBDoctorIssue, WB_GLYPHS, wbScenarioLabelKey,
} = window;

const VB_MODES = [
  { id: 'source', icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <circle cx="12" cy="12" r="3.6" />
    </svg>
  ) },
  { id: 'foreground', icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 3.6 V20.4" />
    </svg>
  ) },
  { id: 'background', icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M4.6 16.8 L16.8 4.6" />
      <path d="M9 19.4 L19.4 9" />
    </svg>
  ) },
  { id: 'presets', icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8 H20 M4 16 H20" />
      <circle cx="9" cy="8" r="2.2" />
      <circle cx="15" cy="16" r="2.2" />
    </svg>
  ) },
  { id: 'targets', icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="6.4" height="6.4" rx="1.4" />
      <rect x="13.6" y="4" width="6.4" height="6.4" rx="1.4" />
      <rect x="4" y="13.6" width="6.4" height="6.4" rx="1.4" />
      <rect x="13.6" y="13.6" width="6.4" height="6.4" rx="1.4" />
    </svg>
  ) },
];

function VBModeIcon({ mode }) {
  const def = VB_MODES.find((m) => m.id === mode);
  return def ? def.icon : null;
}

function VBEditorPanel({ ctx }) {
  const { t, mode, setMode } = ctx;
  const close = (
    <button type="button" className="wb-chip-button" onClick={() => setMode(null)} aria-label={t('design.hide')}>✕</button>
  );
  if (mode === 'source') return <VBSourceEditor ctx={ctx} close={close} />;
  if (mode === 'foreground') return <VBRecipeEditor ctx={ctx} kind="foreground" close={close} />;
  if (mode === 'background') return <VBRecipeEditor ctx={ctx} kind="background" close={close} />;
  if (mode === 'presets') return <VBPresetsEditor ctx={ctx} close={close} />;
  if (mode === 'targets') return <VBTargetsEditor ctx={ctx} close={close} />;
  return null;
}

function VBSourceEditor({ ctx, close }) {
  const { t, source, setSourceGlyph, textDraft, setTextDraft, applyText } = ctx;
  return (
    <section className="vb-editor" aria-label={t('source.heading')}>
      <WBSectionHeading title={t('source.heading')} meta={source.kind === 'text' ? t('source.state.text') : t('source.state.catalog')}>{close}</WBSectionHeading>
      <div className="wb-source-summary">
        <span className="wb-source-badge">{source.kind === 'text' ? t('source.badge.text') : t('source.badge.icon')}</span>
        <span className="wb-source-copy">
          <strong>{source.kind === 'text' ? `“${source.text}”` : (source.glyph || 'compass')}</strong>
          <small>{source.kind === 'text' ? `Inter · ${t('source.state.text')}` : t('source.selected.license')}</small>
        </span>
      </div>
      <div className="wb-catalog-grid" role="listbox" aria-label={t('source.type')}>
        {Object.keys(WB_GLYPHS).map((glyphId) => (
          <button
            key={glyphId}
            type="button"
            role="option"
            aria-selected={source.kind !== 'text' && source.glyph === glyphId}
            className={`wb-catalog-cell ${source.kind !== 'text' && source.glyph === glyphId ? 'is-selected' : ''}`}
            onClick={() => setSourceGlyph(glyphId)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">{WB_GLYPHS[glyphId]}</svg>
            <small>{glyphId}</small>
          </button>
        ))}
      </div>
      <label className="wb-field">
        <span className="wb-field-label">{t('source.text.label')}</span>
        <input type="text" value={textDraft} maxLength={12} onChange={(e) => setTextDraft(e.currentTarget.value)} placeholder="Aa" />
      </label>
      <p className="wb-help">{t('source.text.rule')}</p>
      <button type="button" className="wb-secondary-button" disabled={!textDraft.trim()} onClick={applyText}>{t('source.text.use')}</button>
    </section>
  );
}

function VBRecipeEditor({ ctx, kind, close }) {
  const { VAForegroundPanel, VABackgroundPanel } = window;
  return (
    <div className="vb-editor">
      {kind === 'foreground' ? <VAForegroundPanel ctx={ctx} /> : <VABackgroundPanel ctx={ctx} />}
    </div>
  );
}

function VBPresetsEditor({ ctx, close }) {
  const { VAPresetsPanel } = window;
  return <div className="vb-editor"><VAPresetsPanel ctx={ctx} /></div>;
}

function VBTargetsEditor({ ctx, close }) {
  const { t, targets, enabledTargets, toggleTarget, targetName } = ctx;
  return (
    <section className="vb-editor" aria-label={t('targets.heading')}>
      <WBSectionHeading title={t('targets.heading')}>{close}</WBSectionHeading>
      <div className="vb-target-list">
        {targets.map((target) => {
          const enabled = enabledTargets.includes(target.id);
          return (
            <div className="vb-target-row" key={target.id} data-enabled={enabled}>
              <span className="vb-target-name">{targetName(target.id)}</span>
              {target.optIn ? <span className="wb-chip">{t('targets.optIn')}</span> : null}
              <span className="wb-switch-cell">
                <button
                  type="button"
                  className={`wb-switch ${enabled ? 'is-on' : ''}`}
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`${targetName(target.id)} · ${enabled ? t('targets.included') : t('targets.excluded')}`}
                  onClick={() => toggleTarget(target.id)}
                />
                <span className="wb-switch-label">{enabled ? t('targets.included') : t('targets.excluded')}</span>
              </span>
            </div>
          );
        })}
      </div>
      <p className="wb-help">{t('downloadScope.description')}</p>
    </section>
  );
}

function VBEvidenceDock({ ctx }) {
  const { t, doctor, preflight, doctorOpen, setDoctorOpen } = ctx;
  const tone = doctor.counts.error > 0 ? 'error' : doctor.counts.warning > 0 ? 'warn' : 'ok';
  return (
    <section className="vb-dock" data-workbench-section="doctor" aria-label={t('doctor.heading')}>
      <div className="vb-dock-readiness">
        <div className="vb-dock-doctor">
          <WBStatusDot tone={tone} />
          <h2>{t('doctor.heading')}</h2>
          <span className="wb-caption">{doctor.label}</span>
          <span className="wb-doctor-counts">
            <span data-severity="error"><strong>{doctor.counts.error}</strong> {t('doctor.count.error')}</span>
            <span data-severity="warning"><strong>{doctor.counts.warning}</strong> {t('doctor.count.warning')}</span>
            <span data-severity="info"><strong>{doctor.counts.info}</strong> {t('doctor.count.info')}</span>
          </span>
          <button type="button" className="wb-chip-button wb-ghost" aria-expanded={doctorOpen} onClick={() => setDoctorOpen(!doctorOpen)}>
            {doctorOpen ? t('doctor.details.open') : t('doctor.details.show')}
          </button>
        </div>
        <div className="vb-dock-preflight">
          <span className="wb-caption">{t('preflight.heading')}</span>
          <span className="wb-caption wb-caption-dim">{t('preflight.boundary')}</span>
          {preflight.map((check) => (
            <span key={check.name} className="wb-chip"><WBStatusDot tone={check.tone} />{check.name}</span>
          ))}
        </div>
      </div>
      {doctorOpen ? (
        <div className="vb-doctor-details">
          {doctor.groups.map((group) => (
            <section key={group.target} className="va-doctor-group" aria-label={group.target}>
              <h3>{group.target}</h3>
              <ul>
                {group.issues.map((issue) => (
                  <WBDoctorIssue
                    key={issue.rule}
                    issue={issue}
                    t={t}
                    confirmed={doctor.confirmed.includes(issue.rule)}
                    onConfirm={issue.severity === 'warning' ? () => doctor.confirm(issue.rule) : undefined}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function VBScenarioStrip({ ctx }) {
  const { t, scenarios, enabledTargets, activeScenarioId, selectScenario, targetName, activeScenario } = ctx;
  const [filter, setFilter] = React.useState('all');
  const shown = scenarios.filter((s) => filter === 'all' || s.target === filter);
  return (
    <section className="vb-filmstrip" data-workbench-section="scenarios" aria-label={t('scenario.heading')}>
      <div className="vb-filmstrip-head">
        <div>
          <h3>{t('scenario.heading')}</h3>
          <p className="wb-caption wb-caption-dim">{t('scenario.description')}</p>
        </div>
        <WBSegmented
          compact
          ariaLabel={t('scenario.heading')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t('scenario.all') },
            { value: 'android', label: 'Android' },
            { value: 'ios', label: 'iOS' },
            { value: 'web', label: 'Web' },
            { value: 'macos', label: 'macOS' },
          ]}
        />
      </div>
      <div className="vb-filmstrip-track" role="radiogroup" aria-label={t('scenario.heading')}>
        {shown.map((scenario) => {
          const enabled = enabledTargets.includes(scenario.target);
          const checked = activeScenarioId === scenario.id;
          return (
            <button
              key={scenario.id}
              type="button"
              role="radio"
              aria-checked={checked}
              disabled={!enabled}
              className={`vb-strip-tile ${checked ? 'is-selected' : ''}`}
              onClick={() => selectScenario(scenario.id)}
            >
              <WBScenarioThumb project={ctx.project} scenario={scenario} size={40} />
              <strong>{t(wbScenarioLabelKey(scenario.id))}</strong>
              <small>{targetName(scenario.target)}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function VBDeliveryBar({ ctx }) {
  const { t, enabledTargets, targets, toggleTarget, targetName, files, enabledNames, openReview } = ctx;
  return (
    <div className="vb-delivery-bar" data-workbench-section="download">
      <span className="wb-caption wb-caption-dim">{t('downloadScope.title')}</span>
      <div className="vb-delivery-chips">
        {targets.map((target) => {
          const enabled = enabledTargets.includes(target.id);
          return (
            <button
              key={target.id}
              type="button"
              className={`wb-chip-button ${enabled ? 'is-confirmed' : ''}`}
              aria-pressed={enabled}
              onClick={() => toggleTarget(target.id)}
            >
              {targetName(target.id)} · {enabled ? t('targets.included') : t('targets.excluded')}
            </button>
          );
        })}
      </div>
      <span className="wb-caption">{t('delivery.scopeSummary', { count: enabledNames.length, files: files.length })}</span>
      <button type="button" className="wb-download-button" onClick={openReview}>{t('download.action')}</button>
    </div>
  );
}

function VariantBFocal({ ctx }) {
  const { t, mode, setMode, targetName, scopeName, scene, setScene, calibration, toggleCalibration, compare, startCompare, exitCompare, project, activeScenario, specimenSize } = ctx;
  return (
    <div className="vb-shell" data-variant="b" data-screen-label="Variant B · Focal Well">
      <main className="vb-main">
        <nav className="vb-mode-rail" aria-label={t('workbench.recipeRegion')}>
          {VB_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`vb-mode-button ${mode === m.id ? 'is-active' : ''}`}
              aria-pressed={mode === m.id}
              title={m.id === 'source' ? t('source.heading')
                : m.id === 'foreground' ? t('foreground.heading')
                  : m.id === 'background' ? t('background.heading')
                    : m.id === 'presets' ? t('presets.heading') : t('targets.heading')}
              onClick={() => setMode(mode === m.id ? null : m.id)}
            >
              <VBModeIcon mode={m.id} />
            </button>
          ))}
        </nav>

        {mode ? (
          <div className="vb-editor-slot">
            <VBEditorPanel ctx={ctx} />
          </div>
        ) : null}

        <section className="vb-stage" aria-label={t('workbench.previewRegion')} data-workbench-section="preview">
          <div className="vb-stage-head">
            <div className="va-preview-title">
              <h2>{t('preview.heading')}</h2>
              <code className="wb-context">
                {t('preview.context', { target: targetName(activeScenario ? activeScenario.target : 'android'), scope: scopeName(activeScenario ? activeScenario.id : 'android-adaptive') })}
              </code>
            </div>
            <div className="va-preview-tools">
              <WBSegmented
                compact
                ariaLabel={t('preview.scene.group')}
                value={scene}
                onChange={setScene}
                options={[
                  { value: 'home', label: t('preview.scene.home') },
                  { value: 'canvas', label: t('preview.scene.canvas') },
                ]}
              />
              <button type="button" className="wb-chip-button wb-ghost" aria-pressed={calibration} onClick={toggleCalibration}>
                {t('preview.calibration')} <strong>{calibration ? t('preview.on') : t('preview.off')}</strong>
              </button>
              {compare ? (
                <button type="button" className="wb-chip-button wb-ghost" onClick={exitCompare}>{t('preview.exitCompare')}</button>
              ) : (
                <button type="button" className="wb-chip-button wb-ghost" onClick={startCompare}>{t('preview.compare')}</button>
              )}
            </div>
          </div>

          <div className={`wb-well wb-well-hero ${scene === 'home' ? 'wb-well-home' : ''}`}>
            {compare ? (
              <div className="va-compare-stage">
                <WBSpecimen
                  glyph={project.source.kind === 'text' ? undefined : project.source.glyph}
                  textSource={project.source.kind === 'text' ? project.source.text : undefined}
                  recipe={compare.baseline}
                  scenario={activeScenario}
                  size={specimenSize * 0.8}
                  label={t('preview.baseline')}
                />
                <div className="va-compare-divider" aria-hidden="true" />
                <WBSpecimen
                  glyph={project.source.kind === 'text' ? undefined : project.source.glyph}
                  textSource={project.source.kind === 'text' ? project.source.text : undefined}
                  recipe={project.recipe}
                  scenario={activeScenario}
                  size={specimenSize * 0.8}
                  label={t('preview.current')}
                />
              </div>
            ) : (
              <div className="wb-stage-frame">
                <WBSpecimen
                  glyph={project.source.kind === 'text' ? undefined : project.source.glyph}
                  textSource={project.source.kind === 'text' ? project.source.text : undefined}
                  recipe={project.recipe}
                  scenario={activeScenario}
                  size={specimenSize}
                  guides={calibration}
                  label={`${t('preview.heading')} · ${targetName(activeScenario ? activeScenario.target : 'android')}`}
                />
              </div>
            )}
          </div>

          <VBEvidenceDock ctx={ctx} />
          <VBScenarioStrip ctx={ctx} />
          <VBDeliveryBar ctx={ctx} />
        </section>
      </main>
    </div>
  );
}

Object.assign(window, { VariantBFocal, VBEditorPanel, VBEvidenceDock, VBScenarioStrip, VBDeliveryBar });
