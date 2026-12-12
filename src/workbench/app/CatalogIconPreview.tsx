import { useEffect, useRef, useState } from 'react'
import sharedStyles from '../../App.module.css'
import styles from './CatalogIconPreview.module.css'
import type { createSourceIconsService, SourceIconResult } from '../../source-icons/service'
import { examplePreviewUrl } from './format'

type SourceIconsService = ReturnType<typeof createSourceIconsService>

export function CatalogIconPreview({
  result,
  sourceIcons,
}: Readonly<{
  result: SourceIconResult
  sourceIcons: SourceIconsService
}>) {
  const containerRef = useRef<HTMLSpanElement>(null)
  const [previewUrl, setPreviewUrl] = useState<string>()
  const [previewFailed, setPreviewFailed] = useState(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const controller = new AbortController()
    let active = true
    let requested = false
    setPreviewFailed(false)
    const load = () => {
      if (requested) return
      requested = true
      void sourceIcons.preview(result, { signal: controller.signal })
        .then((svg) => {
          if (active) setPreviewUrl(examplePreviewUrl(svg))
        })
        .catch(() => {
          if (active && !controller.signal.aborted) setPreviewFailed(true)
        })
    }
    const cleanup = () => {
      active = false
      controller.abort()
    }
    if (typeof IntersectionObserver === 'undefined') {
      load()
      return cleanup
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      load()
    }, { rootMargin: '64px' })
    observer.observe(container)
    return () => {
      cleanup()
      observer.disconnect()
    }
  }, [result, sourceIcons])

  return (
    <span ref={containerRef} className={styles.iconCatalogGlyph}>
      {previewUrl ? <img src={previewUrl} alt="" loading="lazy" decoding="async" /> : null}
      {previewFailed ? (
        <span className={sharedStyles.visuallyHidden} role="status" aria-label={`${result.name} preview unavailable`}>
          {result.name} preview unavailable.
        </span>
      ) : null}
    </span>
  )
}
