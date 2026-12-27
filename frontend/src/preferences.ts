export function formatDay(day: string) {
  const [year, month, date] = day.slice(0, 10).split('-').map(Number)
  const value = new Date(Date.UTC(year, month - 1, date))
  const style = window.localStorage.getItem('lifelog.date-format') || 'MMM d, yyyy'
  if (style === 'dd/MM/yyyy') return `${String(date).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
  if (style === 'MM/dd/yyyy') return `${String(month).padStart(2, '0')}/${String(date).padStart(2, '0')}/${year}`
  if (style === 'yyyy-MM-dd') return `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(value)
}

export function applyTheme(theme: 'light' | 'dark' | 'system') {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
  window.localStorage.setItem('lifelog.theme', theme)
}

export function saveDateFormat(format: string) {
  window.localStorage.setItem('lifelog.date-format', format)
}
