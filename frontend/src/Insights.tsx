import { useEffect, useState } from 'react'
import { api } from './supabase'
import { formatDay } from './preferences'

type Overview = { journal_entries: number; memories: number; habits: number; habit_completions: number; goals_completed: number; journaling_days: number; entries_this_week: number; top_tags: { tag: string; uses: number }[]; recent: { id: string; kind: string; title: string; day: string }[]; mood_history: { day: string; mood_value: number; title: string }[] }
type Weekly = { start: string; end: string; by_kind: { kind: string; total: number; completed: number }[] }
type Monthly = { start: string; end: string; entries: number; days_noted: number; journal_entries: number; memories: number; habit_check_ins: number; milestones_completed: number; highlights: { id: string; title: string; kind: string; day: string }[] }
type Yearly = { year: number; start: string; end: string; entries: number; days_noted: number; journal_entries: number; memories: number; habit_check_ins: number; goals_completed: number; milestones_completed: number; highlights: { id: string; title: string; kind: string; day: string }[] }
type Recall = { id: string; kind: string; title: string; day: string; body: string }
const kindName: Record<string, string> = { journal: 'Journal', memory: 'Memory', habit: 'Habit', habit_log: 'Habit completion', goal: 'Goal', goal_milestone: 'Milestone', mood: 'Mood', event: 'Event' }
const today = () => { const value = new Date(); return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}` }

export default function Insights() {
  const [overview, setOverview] = useState<Overview>()
  const [weekly, setWeekly] = useState<Weekly>()
  const [monthly, setMonthly] = useState<Monthly>()
  const [yearly, setYearly] = useState<Yearly>()
  const [recall, setRecall] = useState<Recall[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([api<Overview>('/api/v1/insights/overview'), api<Weekly>(`/api/v1/insights/weekly?today=${today()}`), api<Monthly>(`/api/v1/insights/monthly?today=${today()}`), api<Yearly>('/api/v1/insights/yearly'), api<Recall[]>(`/api/v1/memories/on-this-day?day=${today()}`)])
      .then(([summary, week, month, year, day]) => { if (active) { setOverview(summary); setWeekly(week); setMonthly(month); setYearly(year); setRecall(day) } })
      .catch((reason: Error) => { if (active) setError(reason.message || 'Could not load your insights.') })
    return () => { active = false }
  }, [])

  return <div className="feature-page insights-page">
    <section className="section-heading category-heading feature-heading"><div className="category-title-row"><span className="category-emblem emblem-goal">✳</span><div><span className="eyebrow">A LOOK BACK, WITHOUT THE PRESSURE</span><h1>Insights</h1></div></div><p>A few gentle patterns from what you’ve chosen to record.</p></section>
    {error && <div className="status-note status-error" role="status">{error}</div>}
    {!overview ? <div className="loading-card"><span className="loading-spinner" />Gathering your moments…</div> : <>
      <section className="insight-welcome"><span className="eyebrow">YOUR LIFE, AS YOU’VE LOGGED IT</span><h2>Every entry is a little act of noticing.</h2><p>These numbers describe the records you’ve made. They don’t measure your progress or your worth.</p></section>
      <section className="insight-stats"><InsightStat icon="✎" label="Journal entries" value={overview.journal_entries} note={`${overview.journaling_days} days with a journal entry`} /><InsightStat icon="✳" label="Memories saved" value={overview.memories} note="moments you chose to keep" /><InsightStat icon="↗" label="Habit check-ins" value={overview.habit_completions} note={`${overview.habits} habits you’re tracking`} /><InsightStat icon="◎" label="Goals completed" value={overview.goals_completed} note="milestones of your own making" /></section>
      <div className="insight-columns"><section className="insight-panel"><div className="insight-panel-heading"><div><span className="eyebrow">THE LAST SEVEN DAYS</span><h2>Your week</h2></div><span className="week-total">{overview.entries_this_week} entries</span></div>{weekly?.by_kind.length ? <div className="weekly-bars">{weekly.by_kind.filter((entry) => entry.kind !== 'habit_log').map((entry) => <div className="weekly-bar-row" key={entry.kind}><span>{kindName[entry.kind] ?? entry.kind}</span><div className="weekly-bar-track"><i style={{ width: `${Math.max(8, Math.min(100, (entry.total / Math.max(1, overview.entries_this_week)) * 100))}%` }} /></div><strong>{entry.total}</strong></div>)}</div> : <p className="insight-empty">Your weekly picture will grow as you add moments.</p>}</section>
        <section className="insight-panel"><div className="insight-panel-heading"><div><span className="eyebrow">WORDS YOU RETURN TO</span><h2>Frequent tags</h2></div><span className="tag-ornament">#</span></div>{overview.top_tags.length ? <div className="insight-tags">{overview.top_tags.map((tag) => <span key={tag.tag}>#{tag.tag}<small>{tag.uses}</small></span>)}</div> : <p className="insight-empty">Add tags to your entries to see themes emerge here.</p>}</section>
      </div>
      <div className="insight-columns"><section className="insight-panel"><div className="insight-panel-heading"><div><span className="eyebrow">A GENTLE MONTHLY RECAP</span><h2>This month</h2></div><span className="week-total">{monthly ? formatDay(monthly.start) : ''}</span></div>{monthly && <div className="monthly-summary"><div><strong>{monthly.entries}</strong><span>records</span></div><div><strong>{monthly.days_noted}</strong><span>days with notes</span></div><div><strong>{monthly.habit_check_ins}</strong><span>habit check-ins</span></div><div><strong>{monthly.milestones_completed}</strong><span>milestones completed</span></div></div>}{monthly?.highlights.length ? <div className="monthly-highlights">{monthly.highlights.map((item) => <div key={item.id}><span>{kindName[item.kind] ?? item.kind} · {formatDay(item.day)}</span><strong>{item.title}</strong></div>)}</div> : <p className="insight-empty">Your memories and events from this month will be gathered here.</p>}</section>
        <section className="insight-panel"><div className="insight-panel-heading"><div><span className="eyebrow">HOW YOU CHECKED IN</span><h2>Mood notes</h2></div><span className="tag-ornament">☼</span></div>{overview.mood_history.length ? <div className="mood-history">{overview.mood_history.map((mood) => <div key={`${mood.day}-${mood.title}`} title={`${formatDay(mood.day)} · ${mood.title}`}><span>{['☁', '◔', '◌', '◡', '☀'][mood.mood_value - 1]}</span><small>{formatDay(mood.day)}</small></div>)}</div> : <p className="insight-empty">Optional mood ratings appear here over time. This is a personal record, not a diagnosis.</p>}</section></div>
      <section className="insight-panel year-recap"><div className="insight-panel-heading"><div><span className="eyebrow">A YEAR IN YOUR OWN WORDS</span><h2>{yearly?.year} so far</h2></div><span className="week-total">A descriptive recap</span></div>{yearly && <><div className="year-recap-stats"><div><strong>{yearly.entries}</strong><span>records kept</span></div><div><strong>{yearly.days_noted}</strong><span>days you noted</span></div><div><strong>{yearly.memories}</strong><span>memories saved</span></div><div><strong>{yearly.goals_completed}</strong><span>goals completed</span></div></div>{yearly.highlights.length > 0 && <div className="year-highlights">{yearly.highlights.map((item) => <div key={item.id}><span>{kindName[item.kind] ?? item.kind} · {formatDay(item.day)}</span><strong>{item.title}</strong></div>)}</div>}</>}</section>
      <section className="insight-panel on-this-day"><div className="insight-panel-heading"><div><span className="eyebrow">A PAGE FROM BEFORE</span><h2>On this day</h2></div><span className="tag-ornament">↶</span></div>{recall.length ? <div className="recall-list">{recall.map((item) => <article className="recall-card" key={item.id}><span className="recall-date">{formatDay(item.day)} · {kindName[item.kind] ?? item.kind}</span><h3>{item.title}</h3>{item.body && <p>{item.body}</p>}</article>)}</div> : <p className="insight-empty">No earlier entries for today’s date yet. Your past will show up here when you’ve got a page to revisit.</p>}</section>
      <section className="insight-panel recent-insight"><div className="insight-panel-heading"><div><span className="eyebrow">RECENTLY ADDED</span><h2>Latest moments</h2></div></div>{overview.recent.length ? overview.recent.map((item) => <div className="recent-insight-row" key={item.id}><span>{kindName[item.kind] ?? item.kind}</span><strong>{item.title}</strong><small>{formatDay(item.day)}</small></div>) : <p className="insight-empty">Your latest entries will appear here.</p>}</section>
    </>}
  </div>
}

function InsightStat({ icon, label, value, note }: { icon: string; label: string; value: number; note: string }) {
  return <article className="insight-stat"><span className="insight-stat-icon">{icon}</span><span className="insight-stat-label">{label}</span><strong>{value}</strong><small>{note}</small></article>
}
