import type { ReactNode } from 'react'
import styles from './PageHeader.module.css'

/** Large page title block used at the top of each analysis view. */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className={`${styles.header} anim-fade-up`}>
      <div className={styles.text}>
        {eyebrow && <div className="t-eyebrow">{eyebrow}</div>}
        <h1 className={`t-title1 ${styles.title}`}>{title}</h1>
        {subtitle && <p className={`t-body c-secondary ${styles.subtitle}`}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  )
}
