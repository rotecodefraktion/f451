'use client'

import { useT } from '../lib/i18n/provider.js'
import { toggleTheme } from '../lib/theme-toggle'

/** Light/dark button; the switching itself lives in `lib/theme-toggle.ts`. */
export function ThemeToggle() {
  const { t } = useT()

  return (
    <button
      type="button"
      className="btn quiet icon"
      onClick={toggleTheme}
      title={t('shell.themeToggle.title')}
      aria-label={t('shell.themeToggle.ariaLabel')}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" strokeLinejoin="round" />
      </svg>
    </button>
  )
}
