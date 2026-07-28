export const performanceMetricNames = Object.freeze({
  shellReady: 'icon.shell-ready',
  catalogBrowseReady: 'icon.catalog-browse-ready',
  catalogWindowReady: 'icon.catalog-window-ready',
  pathOnlyImport: 'icon.path-only-import',
  previewResponse: 'icon.preview-response',
  defaultExport: 'icon.default-export',
})

export function recordPerformanceMeasure(name: string, startedAt: number): void {
  if (typeof performance === 'undefined') return
  performance.clearMeasures(name)
  performance.measure(name, { start: startedAt, end: performance.now() })
}
