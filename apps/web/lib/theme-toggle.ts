/**
 * Switches between light and dark: sets `data-theme` on <html> and remembers
 * the choice in localStorage. Shared by the button (`app/theme-toggle.tsx`) and
 * the command in the search dialog. The flash-free value on first paint comes
 * from the inline script in <head> (`app/layout.tsx`). Browser only.
 */
export function toggleTheme(): void {
  const el = document.documentElement
  const current = el.getAttribute('data-theme')
  const next =
    current === 'dark'
      ? 'light'
      : current === 'light'
        ? 'dark'
        : window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'light'
          : 'dark'
  el.setAttribute('data-theme', next)
  try {
    localStorage.setItem('theme', next)
  } catch {
    /* localStorage may be blocked — the switch still works for this page view */
  }
}
