import styles from './PublicFooter.module.css'
import type { WorkbenchTranslator } from './translators'

type PublicFooterProps = Readonly<{
  wt: WorkbenchTranslator
}>

export function PublicFooter({ wt }: PublicFooterProps) {
  return (
    <footer className={styles.publicFooter} aria-label={wt('footer.label')} role="contentinfo">
      <nav aria-label={wt('footer.links')}>
        <a href="/privacy.html">{wt('footer.privacy')}</a>
        <a href="/notices.html">{wt('footer.notices')}</a>
        <a href="/sources.html">{wt('footer.sources')}</a>
        <a href="/integration.html">{wt('footer.integration')}</a>
      </nav>
    </footer>
  )
}
