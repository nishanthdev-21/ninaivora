import { useEffect, useMemo, useState } from 'react'
import { api } from './supabase'

type Entry = { id: string; kind: string; title: string; body: string; day: string; done: boolean; location?: string }
const kinds = ['journal', 'memory', 'habit', 'goal', 'goal_milestone', 'mood', 'event']
const names: Record<string, string> = { journal: 'Journal', memory: 'Memory', habit: 'Habit', habit_log: 'Habit check-in', goal: 'Goal', goal_milestone: 'Milestone', mood: 'Mood', event: 'Event' }
const colors: Record<string, string> = { journal: 'cal-journal', memory: 'cal-memory', habit: 'cal-habit', habit_log: 'cal-habit', goal: 'cal-goal', goal_milestone: 'cal-goal', mood: 'cal-mood', event: 'cal-event' }
const localDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const monthLabel = (date: Date) => new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(date)

export default function Calendar() {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [selected, setSelected] = useState(localDay(new Date()))
  const [entries, setEntries] = useState<Entry[]>([])
  const [activeTypes, setActiveTypes] = useState<string[]>(kinds)
  const [view, setView] = useState<'month' | 'week' | 'agenda'>('month')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1)
    const offset = (first.getDay() + 6) % 7
    return Array.from({ length: 42 }, (_, index) => {
      const day = new Date(month.getFullYear(), month.getMonth(), index - offset + 1)
      return { date: day, key: localDay(day), inMonth: day.getMonth() === month.getMonth() }
    })
  }, [month])
  const weekCells = useMemo(() => {
    const date = new Date(`${selected}T12:00:00`)
    const offset = (date.getDay() + 6) % 7
    return Array.from({ length: 7 }, (_, index) => {
      const value = new Date(date)
      value.setDate(date.getDate() - offset + index)
      return { date: value, key: localDay(value) }
    })
  }, [selected])
  const start = cells[0]?.key
  const end = cells[cells.length - 1]?.key

  useEffect(() => {
    if (!start || !end) return
    let active = true
    setLoading(true)
    setError('')
    const types = activeTypes.map((kind) => kind === 'habit' ? 'habit_log' : kind).join(',')
    api<Entry[]>(`/api/v1/calendar?start=${start}&end=${end}&types=${types}`)
      .then((result) => { if (active) setEntries(result) })
      .catch((reason: Error) => { if (active) setError(reason.message || 'Could not load your calendar.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [start, end, activeTypes])

  const visibleEntries = entries.filter((entry) => activeTypes.includes(entry.kind) || (entry.kind === 'habit_log' && activeTypes.includes('habit')))
  const selectedEntries = visibleEntries.filter((entry) => entry.day === selected)
  function toggleType(kind: string) {
    setActiveTypes((current) => current.includes(kind) ? current.filter((value) => value !== kind) : [...current, kind])
  }

  return <div className="feature-page calendar-page">
    <section className="section-heading category-heading feature-heading">
      <div className="category-title-row"><span className="category-emblem emblem-event">▦</span><div><span className="eyebrow">YOUR DAYS, TOGETHER</span><h1>Calendar</h1></div></div>
      <p>See the moments you’ve recorded, all in one place.</p>
    </section>
    <section className="calendar-card">
      <header className="calendar-header"><div><span className="eyebrow">{view.toUpperCase()} VIEW</span><h2>{view === 'week' ? `${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(weekCells[0].date)} – ${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(weekCells[6].date)}` : monthLabel(month)}</h2></div><div className="calendar-controls"><div className="calendar-view-switch">{(['month', 'week', 'agenda'] as const).map((option) => <button key={option} aria-pressed={view === option} className={view === option ? 'calendar-view-active' : ''} onClick={() => setView(option)}>{option}</button>)}</div><button className="calendar-arrow" aria-label="Previous month" onClick={() => { const next = new Date(month.getFullYear(), month.getMonth() - 1, 1); setMonth(next); setSelected(localDay(next)) }}>←</button><button className="calendar-today" onClick={() => { const now = new Date(); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelected(localDay(now)) }}>Today</button><button className="calendar-arrow" aria-label="Next month" onClick={() => { const next = new Date(month.getFullYear(), month.getMonth() + 1, 1); setMonth(next); setSelected(localDay(next)) }}>→</button></div></header>
      <div className="calendar-filters">{kinds.map((kind) => <button key={kind} className={`calendar-filter ${activeTypes.includes(kind) ? 'calendar-filter-on' : ''}`} aria-pressed={activeTypes.includes(kind)} onClick={() => toggleType(kind)}><span className={`calendar-key ${colors[kind]}`} />{names[kind]}</button>)}</div>
      {view === 'month' && <div className="calendar-grid" role="grid" aria-label={monthLabel(month)}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <div className="calendar-weekday" role="columnheader" key={day}>{day}</div>)}
        {cells.map(({ date, key, inMonth }) => {
          const onDay = visibleEntries.filter((entry) => entry.day === key)
          const today = key === localDay(new Date())
          return <button role="gridcell" aria-selected={selected === key} key={key} className={`calendar-cell ${inMonth ? '' : 'calendar-outside'} ${selected === key ? 'calendar-selected' : ''} ${today ? 'calendar-is-today' : ''}`} onClick={() => setSelected(key)}><span className="calendar-day-number">{date.getDate()}</span><span className="calendar-dots">{onDay.slice(0, 4).map((entry, index) => <i key={`${entry.id}-${index}`} className={colors[entry.kind]} />)}{onDay.length > 4 && <small>+{onDay.length - 4}</small>}</span></button>
        })}
      </div>}
      {view === 'week' && <div className="calendar-week-list">{weekCells.map(({ date, key }) => { const dayEntries = visibleEntries.filter((entry) => entry.day === key); return <button key={key} className={`calendar-week-day ${selected === key ? 'calendar-week-day-selected' : ''}`} onClick={() => setSelected(key)}><span className="calendar-week-date"><strong>{date.getDate()}</strong><small>{new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(date)}</small></span><span className="calendar-week-items">{dayEntries.length ? dayEntries.slice(0, 3).map((entry) => <span key={entry.id} className={`calendar-week-item ${colors[entry.kind]}`}>{names[entry.kind] ?? entry.kind}: {entry.title}</span>) : <small>—</small>}</span><span className="calendar-week-count">{dayEntries.length || ''}</span></button> })}</div>}
      {view === 'agenda' && <div className="calendar-agenda-list">{cells.filter((cell) => cell.inMonth).map(({ date, key }) => { const dayEntries = visibleEntries.filter((entry) => entry.day === key); return dayEntries.length ? <section className="calendar-agenda-day" key={key}><button onClick={() => setSelected(key)}>{new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(date)}<span>{dayEntries.length}</span></button>{dayEntries.map((entry) => <article key={entry.id}><span className={`calendar-agenda-dot ${colors[entry.kind]}`} /><span>{names[entry.kind] ?? entry.kind}</span><strong>{entry.title}</strong></article>)}</section> : null })}{!visibleEntries.some((entry) => new Date(`${entry.day}T12:00:00`).getMonth() === month.getMonth()) && <p className="calendar-empty">No recorded moments in {monthLabel(month)} yet.</p>}</div>}
      {error && <div className="status-note status-error" role="status">{error}</div>}
      <div className="calendar-detail"><div className="calendar-detail-head"><div><span className="eyebrow">DAY DETAILS</span><h3>{new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${selected}T12:00:00`))}</h3></div><span>{loading ? 'Loading…' : `${selectedEntries.length} ${selectedEntries.length === 1 ? 'moment' : 'moments'}`}</span></div>{selectedEntries.length ? <div className="calendar-entry-list">{selectedEntries.map((entry) => <article key={entry.id} className="calendar-entry"><span className={`calendar-entry-icon ${colors[entry.kind]}`}>{entry.kind === 'journal' ? '✎' : entry.kind === 'memory' ? '✳' : entry.kind === 'event' ? '▦' : '◎'}</span><div><span>{names[entry.kind] ?? entry.kind}</span><h4>{entry.title}</h4>{entry.location && <small>{entry.location}</small>}{entry.body && <p>{entry.body}</p>}</div></article>)}</div> : <p className="calendar-empty">{loading ? 'Finding your moments…' : 'Nothing recorded for this date. It’s okay to leave a day unwritten.'}</p>}</div>
    </section>
  </div>
}
