// Specimen renderer: Source glyph + Shared Recipe -> live preview visual.
// Also renders scenario thumbnails and calibration guides.
const { useCallback } = React;

const WB_GLYPHS = {
  compass: (
    <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9.2" />
      <polygon points="15.9,8.1 13.9,13.9 8.1,15.9 10.1,10.1" fill="currentColor" stroke="none" />
    </g>
  ),
  bolt: (
    <polygon points="13.2,2.2 4.2,13.6 10.6,13.6 9.8,21.8 19.8,9.6 13.2,9.6" fill="currentColor" stroke="none" />
  ),
  leaf: (
    <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5.6,20.4 C5.6,11.6 11.6,5 20.6,5 C20.6,14 14.9,20.4 5.6,20.4 Z" />
      <path d="M5.6,20.4 C9.4,14.8 13.2,11 18.4,7.6" />
    </g>
  ),
  camera: (
    <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.8" y="6.8" width="18.4" height="13.4" rx="2.4" />
      <path d="M8.4,6.8 L10.1,4.2 L13.9,4.2 L15.6,6.8" />
      <circle cx="12" cy="13.2" r="3.6" />
    </g>
  ),
  globe: (
    <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9.2" />
      <ellipse cx="12" cy="12" rx="4.1" ry="9.2" />
      <path d="M2.8,12 L21.2,12" />
    </g>
  ),
  layers: (
    <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12,2.6 21.6,8.8 12,15 2.4,8.8" />
      <polyline points="2.4,13.6 12,19.8 21.6,13.6" />
    </g>
  ),
};

// Mask radii as CSS border-radius percentages.
const WB_MASK_RADIUS = {
  circle: '50%',
  ios: '22.37%',
  macos: '22.37%',
  squircle: '24%',
  favicon: '26%',
  square: '0%',
  mono: '50%',
};

function wbRgba(hex, alphaPct) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const int = m ? parseInt(m[1], 16) : 0x000000;
  const a = Math.max(0, Math.min(100, alphaPct == null ? 100 : alphaPct)) / 100;
  return `rgba(${(int >> 16) & 255}, ${(int >> 8) & 255}, ${int & 255}, ${a})`;
}

function wbBackgroundCss(recipe, override) {
  const r = override || recipe;
  if (r.bgKind === 'image') {
    // Stand-in for a user-uploaded raster: neutral checkerboard.
    return 'repeating-conic-gradient(rgb(120 130 145 / 55%) 0% 25%, rgb(84 94 110 / 55%) 0% 50%) 0 0 / 28px 28px';
  }
  if (r.bgKind === 'solid') return wbRgba(r.colorA, r.alphaA);
  return `linear-gradient(${180 + Number(r.angle)}deg, ${wbRgba(r.colorA, r.alphaA)}, ${wbRgba(r.colorB, r.alphaB)})`;
}

// Appearance re-rendering per scenario (dark / tinted / themed monochrome).
function wbScenarioSurface(scenario, recipe) {
  if (!scenario) return { background: wbBackgroundCss(recipe) };
  if (scenario.appearance === 'dark') {
    return { background: '#141519', foreground: '#e8eaee' };
  }
  if (scenario.appearance === 'tinted') {
    return { background: '#3c4046', foreground: '#d8dbe0', grayscale: true };
  }
  if (scenario.mask === 'mono') {
    return { background: 'transparent', foreground: '#e8eaee', monoLauncher: true };
  }
  return { background: wbBackgroundCss(recipe) };
}

function wbGuidesFor(scenario, show) {
  if (!show || !scenario) return null;
  if (scenario.id === 'android-adaptive') {
    // 108dp layer canvas: 72dp masked viewport (66.7%), 66dp safe zone (61.1%).
    return (
      <div className="wb-guides" aria-hidden="true">
        <span className="wb-guide-ring wb-guide-viewport" />
        <span className="wb-guide-ring wb-guide-safe" />
      </div>
    );
  }
  if (scenario.id === 'web-maskable-pwa') {
    return (
      <div className="wb-guides" aria-hidden="true">
        <span className="wb-guide-ring wb-guide-safe" />
      </div>
    );
  }
  return null;
}

function wbSpecimenBoxShadow(recipe) {
  if (recipe && recipe.effect === 'drop-shadow') {
    return 'rgb(0 0 0 / 42%) 0 18px 40px -12px, rgb(0 0 0 / 35%) 0 6px 14px -6px';
  }
  if (recipe && recipe.effect === 'cast-shadow') {
    return 'rgb(0 0 0 / 42%) 0 18px 40px -12px, rgb(0 0 0 / 42%) 22px 34px 34px -18px';
  }
  return 'rgb(0 0 0 / 42%) 0 18px 40px -12px';
}

function WBSpecimen(props) {
  const {
    glyph, textSource, recipe, scenario, size, guides,
    label, className,
  } = props;
  const surface = wbScenarioSurface(scenario, recipe);
  const radius = WB_MASK_RADIUS[scenario ? scenario.mask : 'squircle'] ?? '24%';
  const scale = recipe.scale / 100;
  const pad = recipe.padding / 100;
  const glyphBox = (1 - pad * 2) * 100 * (scenario && scenario.mask === 'mono' ? scale * 0.82 : scale);
  const tx = recipe.posX * 0.55;
  const ty = recipe.posY * 0.55;
  const monoFilter = surface.grayscale ? 'grayscale(1) contrast(1.05)' : undefined;
  const content = textSource
    ? <span className="wb-specimen-text" style={{ color: surface.foreground || recipe.fgColor || '#121316', transform: `translate(${tx}%, ${ty}%)`, fontSize: Math.round(size * 0.34) }}>{textSource}</span>
    : (
      <svg
        viewBox="0 0 24 24"
        className="wb-specimen-glyph"
        style={{
          width: `${glyphBox}%`, height: `${glyphBox}%`,
          color: surface.foreground || recipe.fgColor || '#121316',
          transform: `translate(${tx}%, ${ty}%)`,
          filter: monoFilter,
        }}
        aria-hidden="true"
      >
        {WB_GLYPHS[glyph] || WB_GLYPHS.compass}
      </svg>
    );
  return (
    <figure className={`wb-specimen ${className || ''}`} data-screen-label={label}>
      <div
        className="wb-specimen-tile"
        style={{
          width: size, height: size,
          borderRadius: radius,
          background: surface.background,
          filter: monoFilter,
          boxShadow: wbSpecimenBoxShadow(recipe),
          overflow: 'hidden',
        }}
      >
        {content}
        {recipe && recipe.effect === 'score' ? <span className="wb-effect-score" aria-hidden="true" /> : null}
        {guides ? wbGuidesFor(scenario, true) : null}
      </div>
    </figure>
  );
}

function WBScenarioThumb(props) {
  const { project, scenario, size } = props;
  const surface = wbScenarioSurface(scenario, project.recipe);
  const radius = WB_MASK_RADIUS[scenario.mask] ?? '24%';
  return (
    <span
      className="wb-scenario-thumb"
      style={{
        width: size, height: size,
        borderRadius: radius,
        background: scenario.mask === 'mono' ? '#262a31' : wbBackgroundCss(project.recipe),
      }}
      aria-hidden="true"
    >
      {project.source.kind === 'text' ? (
        <span className="wb-scenario-thumb-text" style={{ color: surface.foreground || project.recipe.fgColor, fontSize: Math.round(size * 0.52) }}>{project.source.text}</span>
      ) : (
        <svg
          viewBox="0 0 24 24"
          className="wb-specimen-glyph"
          style={{
            width: `${project.recipe.scale * 0.7}%`, height: `${project.recipe.scale * 0.7}%`,
            color: surface.foreground || project.recipe.fgColor,
            filter: surface.grayscale ? 'grayscale(1)' : undefined,
          }}
        >
          {WB_GLYPHS[project.source.glyph] || WB_GLYPHS.compass}
        </svg>
      )}
    </span>
  );
}

Object.assign(window, {
  WB_GLYPHS, WB_MASK_RADIUS, wbBackgroundCss, wbScenarioSurface, wbRgba,
  WBSpecimen, WBScenarioThumb,
});
