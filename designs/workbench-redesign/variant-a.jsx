// Variant A — "Delivery Ledger". Content mirrors the deployed workbench:
// Background types Solid / Linear Gradient / Image (model BackgroundRecipe),
// Foreground Scale/X/Y/Padding/Trim + 4 effects (model ForegroundRecipe),
// Source catalog tabs with no built-in sample, Download only in the command bar.
const {
  WBSpecimen, WBScenarioThumb, WBSectionHeading, WBSlider, WBSegmented,
  WBStatusDot, WBDoctorIssue, WB_GLYPHS, wbScenarioLabelKey, wbRgba,
  WB_CATALOG_ICONS,
} = window;

function VAColorControl({ label, color, alpha, onColor, onAlpha }) {
  return (
    <div className="wb-color-control">
      <input type="color" value={color} onChange={(e) => onColor(e.currentTarget.value)} aria-label={label} />
      <label className="wb-hex-field">
        <span>{label}</span>
        <input type="text" value={color} maxLength={7} spellCheck={false} onChange={(e) => onColor(e.currentTarget.value)} />
      </label>
      <input
        type="range" min={0} max={100} value={alpha}
        style={{ '--fill': `${alpha}%` }}
        onChange={(e) => onAlpha(Number(e.currentTarget.value))}
        aria-label={`${label} alpha`}
      />
      <span className="wb-field-value">{alpha}%</span>
    </div>
  );
}

function VASourcePanel({ ctx }) {
  const { t, source, sourceTab, setSourceTab, setSourceGlyph, textDraft, setTextDraft, applyText } = ctx;
  return (
    <section className="va-panel" data-workbench-section="source" aria-label={t('source.heading')}>
      <WBSectionHeading title={t('source.heading')} />
      <div className="wb-source-summary">
        <span className="wb-source-badge">{source ? t('source.badge.icon') : t('source.badge.icon')}</span>
        <span className="wb-source-copy">
          <strong>{source ? source.glyph : t('source.none.title')}</strong>
          <small>{source ? 'Tabler · MIT' : t('source.none.help')}</small>
        </span>
      </div>
      <WBSegmented
        compact
        ariaLabel={t('source.type')}
        value={sourceTab}
        onChange={setSourceTab}
        options={[
          { value: 'icons', label: t('source.tab.icons') },
          { value: 'image', label: t('source.tab.image') },
          { value: 'text', label: t('source.tab.text') },
        ]}
      />
      {sourceTab === 'icons' ? (
        <div className="wb-catalog">
          <input type="search" className="wb-search" placeholder={t('source.search.placeholder')} aria-label={t('source.search.label')} readOnly />
          <div className="wb-category-row" role="radiogroup" aria-label={t('source.category.legend')}>
            {['all', 'openSource', 'brands', 'emoji'].map((cat) => (
              <span key={cat} className={`wb-category ${cat === 'openSource' ? 'is-active' : ''}`}>
                {t(`source.category.${cat}`)}
              </span>
            ))}
          </div>
          <div className="wb-catalog-grid" role="listbox" aria-label={t('source.type')}>
            {WB_CATALOG_ICONS.map(({ id }) => (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={source && source.glyph === id}
                className={`wb-catalog-cell ${source && source.glyph === id ? 'is-selected' : ''}`}
                onClick={() => setSourceGlyph(id)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">{WB_GLYPHS[id]}</svg>
                <small>{id}</small>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {sourceTab === 'image' ? (
        <div className="wb-dropzone">
          <p>{t('source.image.help')}</p>
          <button type="button" className="wb-secondary-button" disabled>{t('source.image.choose')}</button>
        </div>
      ) : null}
      {sourceTab === 'text' ? (
        <div className="wb-text-source">
          <label className="wb-field">
            <span className="wb-field-label">{t('source.text.label')}</span>
            <input
              type="text"
              value={textDraft}
              maxLength={12}
              onChange={(e) => setTextDraft(e.currentTarget.value)}
              placeholder="Aa"
            />
          </label>
          <p className="wb-help">{t('source.text.rule')}</p>
          <button
            type="button"
            className="wb-secondary-button"
            disabled={!textDraft.trim()}
            onClick={applyText}
          >
            {t('source.text.use')}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function VAForegroundPanel({ ctx }) {
  const { t, recipe, setField, effectDraft, setEffectDraft } = ctx;
  const effects = ['none', 'drop-shadow', 'cast-shadow', 'score'];
  return (
    <section className="va-panel" data-workbench-section="foreground" aria-label={t('foreground.heading')}>
      <WBSectionHeading title={t('foreground.heading')} />
      <WBSlider label={t('foreground.scale')} value={recipe.scale} min={40} max={100} onChange={(v) => setField('scale', v)} unit="%" />
      <WBSlider label={t('foreground.position.x')} value={recipe.posX} min={-20} max={20} onChange={(v) => setField('posX', v)} />
      <WBSlider label={t('foreground.position.y')} value={recipe.posY} min={-20} max={20} onChange={(v) => setField('posY', v)} />
      <WBSlider label={t('foreground.padding')} value={recipe.padding} min={0} max={30} onChange={(v) => setField('padding', v)} unit="%" />
      <div className="wb-switch-cell">
        <button
          type="button"
          className={`wb-switch ${recipe.trim ? 'is-on' : ''}`}
          role="switch"
          aria-checked={recipe.trim}
          aria-label={t('foreground.trim')}
          onClick={() => setField('trim', !recipe.trim)}
        />
        <span className="wb-switch-label">{t('foreground.trim')}</span>
      </div>
      <fieldset className="wb-effect-fieldset">
        <legend>{t('foreground.effect')}</legend>
        <div className="wb-effect-grid">
          {effects.map((id) => (
            <button
              key={id}
              type="button"
              className={`wb-effect-card ${effectDraft === id ? 'is-selected' : ''}`}
              aria-pressed={effectDraft === id}
              onClick={() => { setEffectDraft(id); setField('effect', id); }}
            >
              <strong>{t(`effect.${id}`)}</strong>
            </button>
          ))}
        </div>
      </fieldset>
    </section>
  );
}

function VABackgroundPanel({ ctx }) {
  const { t, recipe, setField } = ctx;
  return (
    <section className="va-panel" data-workbench-section="background" aria-label={t('background.heading')}>
      <WBSectionHeading title={t('background.heading')} />
      <div className="wb-field">
        <span className="wb-field-label">{t('background.type')}</span>
        <WBSegmented
          compact
          ariaLabel={t('background.type')}
          value={recipe.bgKind}
          onChange={(v) => setField('bgKind', v)}
          options={[
            { value: 'solid', label: t('background.solid') },
            { value: 'gradient', label: t('background.linear') },
            { value: 'image', label: t('background.image') },
          ]}
        />
      </div>
      {recipe.bgKind === 'solid' ? (
        <VAColorControl
          label={t('background.hex')}
          color={recipe.colorA} alpha={recipe.alphaA}
          onColor={(v) => setField('colorA', v)}
          onAlpha={(v) => setField('alphaA', v)}
        />
      ) : null}
      {recipe.bgKind === 'gradient' ? (
        <>
          <VAColorControl
            label={t('background.start')}
            color={recipe.colorA} alpha={recipe.alphaA}
            onColor={(v) => setField('colorA', v)}
            onAlpha={(v) => setField('alphaA', v)}
          />
          <VAColorControl
            label={t('background.end')}
            color={recipe.colorB} alpha={recipe.alphaB}
            onColor={(v) => setField('colorB', v)}
            onAlpha={(v) => setField('alphaB', v)}
          />
          <WBSlider label={t('background.angle')} value={recipe.angle} min={0} max={360} onChange={(v) => setField('angle', v)} unit="°" />
        </>
      ) : null}
      {recipe.bgKind === 'image' ? (
        <>
          <button type="button" className="wb-secondary-button" disabled>{t('background.image.choose')}</button>
          <div className="wb-field">
            <span className="wb-field-label">{t('background.fit')}</span>
            <WBSegmented
              compact
              ariaLabel={t('background.fit')}
              value={recipe.bgFit}
              onChange={(v) => setField('bgFit', v)}
              options={[
                { value: 'cover', label: t('background.cover') },
                { value: 'contain', label: t('background.contain') },
              ]}
            />
          </div>
        </>
      ) : null}
    </section>
  );
}

function VAPresetsPanel({ ctx }) {
  const { t, locale, presets, applyPreset } = ctx;
  return (
    <section className="va-panel" data-workbench-section="presets" aria-label={t('presets.heading')}>
      <WBSectionHeading title={t('presets.heading')} />
      <div className="wb-preset-list">
        {presets.map((preset) => (
          <div className="wb-preset-row" key={preset.id}>
            <span className="wb-preset-name">{preset.name[locale]}</span>
            <button type="button" className="wb-chip-button" onClick={() => applyPreset(preset.id)}>{t('presets.apply')}</button>
          </div>
        ))}
      </div>
    </section>
  );
}

function VAExtrasPanel({ ctx }) {
  const { t, extrasReady } = ctx;
  return (
    <section className="va-panel" data-workbench-section="extras" aria-label={t('extras.heading')}>
      <WBSectionHeading title={t('extras.heading')} />
      <label className="wb-field">
        <span className="wb-field-label">{t('extras.sizeLabel')}</span>
        <input type="text" defaultValue="512" inputMode="numeric" />
      </label>
      <button type="button" className="wb-secondary-button" onClick={() => ctx.generateExtras()}>{t('extras.generate')}</button>
      {extrasReady ? <p className="wb-caption">{t('extras.ready', { count: 6 })}</p> : null}
    </section>
  );
}

function VAReadinessLedger({ ctx }) {
  const { t, doctor, preflight, artifacts, activeScenario, doctorOpen, setDoctorOpen, galleryOpen, setGalleryOpen } = ctx;
  const tone = doctor.counts.error > 0 ? 'error' : doctor.counts.warning > 0 ? 'warn' : 'ok';
  return (
    <section className="va-readiness" data-workbench-section="doctor" aria-label={t('doctor.heading')}>
      <div className="va-readiness-row">
        <div className="va-readiness-preflight">
          <span className="wb-caption">{t('preflight.heading')}</span>
          {preflight.map((check) => (
            <span key={check.name} className="wb-chip">
              <WBStatusDot tone={check.tone} />{check.name}
            </span>
          ))}
        </div>
        <div className="va-readiness-doctor">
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
          <button
            type="button"
            className={`wb-chip-button wb-ghost ${galleryOpen ? 'is-active' : ''}`}
            aria-expanded={galleryOpen}
            onClick={() => setGalleryOpen(!galleryOpen)}
          >
            {t('gallery.heading')}
          </button>
        </div>
      </div>
      {galleryOpen ? (
        <div className="va-artifacts">
          <span className="wb-caption">{t('gallery.revision', { revision: 7, count: artifacts.length })}</span>
          <div className="va-artifact-chips">
            {artifacts.length === 0 ? <span className="wb-caption">{t('downloadReview.empty')}</span> : artifacts.map((a) => (
              <span key={a.path} className="wb-chip" title={`${a.target}/${a.path}`}>
                <WBStatusDot tone="ok" /><code>{a.path}</code><small>{(a.bytes / 1024).toFixed(1)} KB</small>
              </span>
            ))}
          </div>
          <span className="wb-caption wb-caption-dim">{t('gallery.inspectionOnly')}</span>
        </div>
      ) : null}
      {doctorOpen ? (
        <div className="va-doctor-details">
          {doctor.groups.map((group) => (
            <section key={group.target} className="va-doctor-group" aria-label={group.target}>
              <h3>{group.target}</h3>
              <ul>
                {group.issues.map((issue) => (
                  <li key={issue.rule} className="wb-doctor-issue" data-severity={issue.severity}>
                    <div className="wb-doctor-issue-main">
                      <p className="wb-doctor-issue-title">{issue.title}</p>
                    </div>
                    {issue.severity === 'warning' ? (
                      <button
                        type="button"
                        className={`wb-chip-button ${doctor.confirmed.includes(issue.rule) ? 'is-confirmed' : ''}`}
                        onClick={() => doctor.confirm(issue.rule)}
                        disabled={doctor.confirmed.includes(issue.rule)}
                      >
                        {doctor.confirmed.includes(issue.rule) ? t('doctor.confirmed') : t('doctor.confirm')}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function VariantADelivery({ ctx }) {
  const { t, targetName, scopeName, scene, setScene, calibration, toggleCalibration, layersOpen, setLayersOpen, compare, startCompare, exitCompare, project, activeScenario, specimenSize, scenarios, enabledTargets, activeScenarioId, selectScenario, targets, toggleTarget, files } = ctx;
  return (
    <div className="va-shell" data-variant="a" data-screen-label="Variant A · Delivery Ledger">
      <main className="va-main">
        <aside className="va-recipe-rail" aria-label={t('source.heading')}>
          <VASourcePanel ctx={ctx} />
          <VAForegroundPanel ctx={ctx} />
          <VABackgroundPanel ctx={ctx} />
          <VAPresetsPanel ctx={ctx} />
          <VAExtrasPanel ctx={ctx} />
        </aside>

        <section className="va-center-rail" aria-label={t('preview.heading')} data-workbench-section="preview">
          <div className="va-preview-head">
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
              <button type="button" className="wb-chip-button wb-ghost" aria-expanded={layersOpen} onClick={() => setLayersOpen(!layersOpen)}>{t('preview.layers')}</button>
              {compare ? (
                <button type="button" className="wb-chip-button wb-ghost" onClick={exitCompare}>{t('preview.exitCompare')}</button>
              ) : (
                <button type="button" className="wb-chip-button wb-ghost" onClick={startCompare}>{t('preview.compare')}</button>
              )}
            </div>
          </div>

          {layersOpen ? (
            <div className="va-layers-row" aria-label={t('preview.layers')}>
              <span className="wb-chip"><WBStatusDot tone="info" />{t('layers.source')} · Tabler</span>
              <span className="wb-chip"><WBStatusDot tone="info" />{t('layers.foreground')} · {t('targets.shared')}</span>
              <span className="wb-chip"><WBStatusDot tone="info" />{t('layers.background')} · {t('targets.shared')}</span>
            </div>
          ) : null}

          <div className={`wb-well ${scene === 'home' ? 'wb-well-home' : ''}`}>
            {compare ? (
              <div className="va-compare-stage">
                <div className="wb-stage-frame">
                  <WBSpecimen
                    glyph={ctx.source && ctx.source.kind !== 'text' ? ctx.source.glyph : undefined}
                    textSource={ctx.source && ctx.source.kind === 'text' ? ctx.source.text : undefined}
                    recipe={compare.baseline}
                    scenario={activeScenario}
                    size={128}
                    label={t('preview.baseline')}
                  />
                </div>
                <div className="va-compare-divider" aria-hidden="true" />
                <div className="wb-stage-frame">
                  <WBSpecimen
                    glyph={ctx.source && ctx.source.kind !== 'text' ? ctx.source.glyph : undefined}
                    textSource={ctx.source && ctx.source.kind === 'text' ? ctx.source.text : undefined}
                    recipe={project.recipe}
                    scenario={activeScenario}
                    size={128}
                    label={t('preview.current')}
                  />
                </div>
              </div>
            ) : (
              <div className="va-preview-band">
                <div className="va-preview-primary">
                  <div className="wb-stage-frame">
                    <WBSpecimen
                      glyph={ctx.source && ctx.source.kind !== 'text' ? ctx.source.glyph : undefined}
                      textSource={ctx.source && ctx.source.kind === 'text' ? ctx.source.text : undefined}
                      recipe={project.recipe}
                      scenario={activeScenario}
                      size={specimenSize}
                      guides={calibration}
                      label={`${t('preview.heading')} · ${targetName(activeScenario ? activeScenario.target : 'android')}`}
                    />
                  </div>
                  <div className="va-size-ladder" aria-hidden="true">
                    {[48, 32, 16].map((px) => (
                      <div className="va-ladder-item" key={px}>
                        <WBSpecimen
                          glyph={ctx.source && ctx.source.kind !== 'text' ? ctx.source.glyph : undefined}
                          recipe={project.recipe}
                          scenario={activeScenario}
                          size={px}
                        />
                        <small>{px}</small>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="va-filmstrip">
                  <div className="va-filmstrip-head">
                    <div className="va-platform-chips" role="group" aria-label={t('targets.heading')}>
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
                            <WBStatusDot tone={enabled ? 'ok' : 'off'} />{targetName(target.id)}
                          </button>
                        );
                      })}
                    </div>
                    <small className="wb-rule-id">{t('delivery.scopeSummary', { count: enabledTargets.length, files: files.length })}</small>
                  </div>
                  <div className="va-filmstrip-track" role="radiogroup" aria-label={t('scenario.heading')}>
                    {scenarios.map((scenario) => {
                      const enabled = enabledTargets.includes(scenario.target);
                      const checked = activeScenarioId === scenario.id;
                      return (
                        <button
                          key={scenario.id}
                          type="button"
                          role="radio"
                          aria-checked={checked}
                          disabled={!enabled}
                          className={`wb-output ${checked ? 'is-selected' : ''}`}
                          onClick={() => selectScenario(scenario.id)}
                        >
                          <WBScenarioThumb project={ctx.project} scenario={scenario} size={40} />
                          <small>{t(wbScenarioLabelKey(scenario.id))}</small>
                          <span className="wb-output-cap">{targetName(scenario.target)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          <VAReadinessLedger ctx={ctx} />
        </section>
      </main>
    </div>
  );
}

Object.assign(window, {
  VariantADelivery, VASourcePanel, VAForegroundPanel, VABackgroundPanel,
  VAPresetsPanel, VAExtrasPanel, VAReadinessLedger, VAColorControl,
});
