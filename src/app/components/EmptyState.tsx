import type { ReactNode } from 'react'
import styles from './EmptyState.module.css'

/** Centered placeholder for empty lists / missing data. */
export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={styles.empty}>
      {icon && <div className={styles.icon}>{icon}</div>}
      <div className="t-title3">{title}</div>
      {children && <div className={`t-callout c-secondary ${styles.body}`}>{children}</div>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  )
}
