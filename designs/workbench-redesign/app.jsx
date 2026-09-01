// App owner: one state container feeding both layout variants.
const {
  wbMakeTranslator, WB_TARGETS, WB_SCOPES, WB_SCENARIOS, wbManifestFiles,
  WB_PRESETS, WB_RECIPE_DEFAULT, WBSegmented, WBCommandBar, WBDownloadReview, WBToast,
  VariantADelivery, VariantBFocal,
} = window;

const { useState, useMemo, useCallback, useEffect } = React;

function wbComputeDoctor(recipe, enabledTargets, confirmed, t) {
  const groups = [];
  const outOfSafeZone = recipe.scale > 82 || Math.abs(recipe.posX) > 8 || Math.abs(recipe.posY) > 8;
  if (enabledTargets.includes('android')) {
    const issues = [];
    if (outOfSafeZone) {
      issues.push({
        severity: 'warning', rule: 'android.safezone.66dp',
        title: t('doctor.issue.android.safezone.title'), help: t('doctor.issue.android.safezone.help'),
      });
    }
    if (issues.length) groups.push({ target: 'android', issues });
  }
  if (enabledTargets.includes('ios')) {
    groups.push({
      target: 'ios',
      issues: [{
        severity: 'warning', rule: 'ios.tinted.monochrome',
        title: t('doctor.issue.ios.tinted.title'), help: t('doctor.issue.ios.tinted.help'),
      }],
    });
  }
  if (enabledTargets.includes('web')) {
    groups.push({
      target: 'web',
      issues: [{
        severity: 'info', rule: 'web.maskable.guide',
        title: t('doctor.issue.web.maskable.title'), help: t('doctor.issue.web.maskable.help'),
      }],
    });
  }
  const counts = { error: 0, warning: 0, info: 0 };
  groups.forEach((g) => g.issues.forEach((i) => { counts[i.severity] += 1; }));
  const label = counts.error > 0 ? t('doctor.blocked') : counts.warning > 0 ? t('doctor.review') : t('doctor.ready');
  return {
    groups, counts, label,
    confirmed,
    confirm: (key) => confirmed,
  };
}

function App() {
  const [variant, setVariant] = useState('a');
  const [appearance, setAppearance] = useState('light');
  const [locale, setLocale] = useState('en');
  const [controlsOpen, setControlsOpen] = useState(false);

  const [source, setSource] = useState({ kind: 'catalog', glyph: 'compass' });
  const [textDraft, setTextDraft] = useState('');
  const [recipe, setRecipe] = useState({ ...WB_RECIPE_DEFAULT });
  const [sourceTab, setSourceTab] = useState('icons');
  const [effectDraft, setEffectDraft] = useState('none');
  const [extrasReady, setExtrasReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const [scene, setScene] = useState('home');
  const [calibration, setCalibration] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [mode, setMode] = useState('source');

  const [activeScenarioId, setActiveScenarioId] = useState('android-adaptive');
  const [enabledTargets, setEnabledTargets] = useState(WB_TARGETS.filter((x) => x.defaultOn).map((x) => x.id));
  const [confirmed, setConfirmed] = useState([]);

  const [compare, setCompare] = useState(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const t = useMemo(() => wbMakeTranslator(locale), [locale]);
  const targetName = useCallback((id) => {
    const target = WB_TARGETS.find((x) => x.id === id);
    return target ? target.name[locale] : id;
  }, [locale]);
  const scopeName = useCallback((scenarioId) => {
    const scope = WB_SCOPES[scenarioId];
    return scope ? scope[locale] : scenarioId;
  }, [locale]);

  useEffect(() => {
    document.documentElement.dataset.workbenchAppearance = appearance;
  }, [appearance]);
  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [locale]);

  const activeScenario = useMemo(
    () => WB_SCENARIOS.find((s) => s.id === activeScenarioId) || WB_SCENARIOS[0],
    [activeScenarioId],
  );

  const files = useMemo(() => wbManifestFiles(enabledTargets), [enabledTargets]);
  const artifacts = useMemo(
    () => (enabledTargets.includes(activeScenario.target) ? wbManifestFiles([activeScenario.target]) : []),
    [enabledTargets, activeScenario],
  );

  const doctor = useMemo(
    () => wbComputeDoctor(recipe, enabledTargets, confirmed, t),
    [recipe, enabledTargets, confirmed, t],
  );
  // Doctor confirm is owned here (the compute helper only reports the current list).
  doctor.confirm = useCallback((key) => {
    setConfirmed((prev) => (prev.includes(key) ? prev : [...prev, key]));
  }, []);
  // Confirmed warnings stop counting as review-blocking noise but stay visible.
  const doctorPresented = useMemo(() => ({
    ...doctor,
    counts: {
      error: doctor.counts.error,
      warning: doctor.counts.warning,
      info: doctor.counts.info,
    },
  }), [doctor]);

  const preflight = useMemo(() => {
    const out = [];
    const outOfSafeZone = recipe.scale > 82 || Math.abs(recipe.posX) > 8 || Math.abs(recipe.posY) > 8;
    const transparentBg = (recipe.bgKind === 'solid' && recipe.alphaA < 100)
      || (recipe.bgKind === 'gradient' && (recipe.alphaA < 100 || recipe.alphaB < 100));
    out.push({ name: t('preflight.check.safezone'), tone: outOfSafeZone ? 'warn' : 'ok' });
    out.push({ name: t('preflight.check.alpha'), tone: transparentBg ? 'warn' : 'ok' });
    out.push({ name: t('preflight.check.coverage'), tone: source.kind === 'text' && !textDraft.trim() ? 'warn' : 'ok' });
    return out;
  }, [recipe, source, textDraft, t]);

  const setField = useCallback((field, value) => {
    setRecipe((prev) => ({ ...prev, [field]: value }));
  }, []);

  const setSourceGlyph = useCallback((glyph) => {
    setSource({ kind: 'catalog', glyph });
  }, []);

  const applyText = useCallback(() => {
    if (!textDraft.trim()) return;
    setSource({ kind: 'text', glyph: source.glyph, text: textDraft.trim() });
  }, [textDraft, source]);

  const generateExtras = useCallback(() => {
    setExtrasReady(true);
    setToast('Extras Bundle ready · 6 entries · separate from delivery');
  }, []);

  const applyPreset = useCallback((presetId) => {
    if (presetId === 'mineral-slide') {
      setRecipe((prev) => ({ ...prev, scale: 64, posX: 0, posY: 4, padding: 18, effect: 'none', bgKind: 'gradient', angle: 205, colorA: '#5a6472', alphaA: 100, colorB: '#22262c', alphaB: 100 }));
    } else if (presetId === 'ink-field') {
      setRecipe((prev) => ({ ...prev, scale: 58, posX: 0, posY: 0, padding: 21, effect: 'drop-shadow', bgKind: 'solid', colorA: '#191b1f', alphaA: 100 }));
    }
    setToast('Recipe Preset applied · value only');
  }, []);

  const selectScenario = useCallback((id) => setActiveScenarioId(id), []);

  const toggleTarget = useCallback((id) => {
    setEnabledTargets((prev) => (prev.includes(id)
      ? prev.filter((x) => x !== id)
      : WB_TARGETS.filter((x) => prev.includes(x.id) || x.id === id).map((x) => x.id)));
    setActiveScenarioId((current) => {
      const scenario = WB_SCENARIOS.find((s) => s.id === current);
      if (!scenario) return current;
      const stillEnabled = id === scenario.target
        ? enabledTargets.filter((x) => x !== id).includes(scenario.target)
        : enabledTargets.includes(scenario.target);
      return stillEnabled ? current : 'android-adaptive';
    });
  }, [enabledTargets]);

  const startCompare = useCallback(() => {
    setCompare({ baseline: { ...WB_RECIPE_DEFAULT } });
  }, []);
  const exitCompare = useCallback(() => setCompare(null), []);

  const openReview = useCallback(() => setReviewOpen(true), []);
  const closeReview = useCallback(() => setReviewOpen(false), []);
  const confirmDownload = useCallback(() => {
    setReviewOpen(false);
    setToast('Downloaded · icon-delivery-r7.zip');
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const ctx = {
    t, locale, variant,
    project: { source, recipe },
    source, sourceTab, setSourceTab, setSourceGlyph, textDraft, setTextDraft, applyText,
    recipe, setField, presets: WB_PRESETS, applyPreset,
    effectDraft, setEffectDraft,
    extrasReady, generateExtras,
    scene, setScene, calibration, toggleCalibration: () => setCalibration((v) => !v),
    layersOpen, setLayersOpen, doctorOpen, setDoctorOpen, galleryOpen, setGalleryOpen,
    compare, startCompare, exitCompare,
    activeScenarioId, selectScenario, activeScenario,
    scenarios: WB_SCENARIOS,
    targets: WB_TARGETS, enabledTargets, toggleTarget, targetName, scopeName,
    doctor: doctorPresented, preflight,
    artifacts, files, enabledNames: enabledTargets,
    openReview, closeReview, confirmDownload,
    mode, setMode,
    specimenSize: variant === 'a' ? 240 : 296,
  };

  const downloadLabel = t('download.action');

  return (
    <div className="wb-app-frame">
      <WBCommandBar
        t={t}
        locale={locale}
        onLocale={setLocale}
        appearance={appearance}
        onAppearance={setAppearance}
        phaseLabel={t('workbench.online')}
        downloadLabel={downloadLabel}
        onDownload={openReview}
        onHelp={() => setToast('Help · local workbench')}
        onPalette={() => setToast('Command palette · ⌘K')}
        onUndo={() => setToast('Undo')}
        onRedo={() => setToast('Redo')}
        projectMenu={
          <span className="wb-project-menu">
            <button
              type="button"
              className={`wb-toolbar-button ${menuOpen ? 'is-open' : ''}`}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {t('project.actions')} ▾
            </button>
            {menuOpen ? (
              <span className="wb-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setToast('Open…'); }}>{t('project.open')}</button>
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setToast('Saved · .icon-project'); }}>{t('project.save')}</button>
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setToast('Shared via system share'); }}>{t('project.share')}</button>
              </span>
            ) : null}
          </span>
        }
      />
      {variant === 'a' ? <VariantADelivery ctx={ctx} /> : <VariantBFocal ctx={ctx} />}

      <div className={`dcp-panel ${controlsOpen ? 'is-open' : ''}`}>
        <button type="button" className="dcp-toggle" onClick={() => setControlsOpen(!controlsOpen)} aria-expanded={controlsOpen}>
          {controlsOpen ? '▾' : '▴'} {t('design.controls')}
        </button>
        {controlsOpen ? (
          <div className="dcp-body">
            <div className="dcp-row">
              <span>{t('design.variant')}</span>
              <WBSegmented
                compact
                ariaLabel={t('design.variant')}
                value={variant}
                onChange={setVariant}
                options={[
                  { value: 'a', label: t('design.variantA') },
                  { value: 'b', label: t('design.variantB') },
                ]}
              />
            </div>
            <p className="dcp-notes">{t('design.notes')}</p>
          </div>
        ) : null}
      </div>

      <WBDownloadReview
        open={reviewOpen}
        t={t}
        files={files}
        revision={7}
        enabledNames={enabledTargets}
        onClose={closeReview}
        onConfirm={confirmDownload}
      />
      <WBToast toast={toast} />
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
