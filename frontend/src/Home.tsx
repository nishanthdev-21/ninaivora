import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { api } from './supabase'
import { formatDay } from './preferences'

type Entry = {
  id: string; kind: string; title: string; body: string; day: string; done: boolean
  status?: string; mood_value?: number | null; schedule_days?: number[] | null
  start_day?: string | null; end_day?: string | null; parent_id?: string | null
  tags?: string[]; pinned?: boolean; category?: string; location?: string; collection_id?: string | null
}
type Weekly = { by_kind: { kind: string; total: number }[] }
type WidgetPrefs = { checkin: boolean; rhythm: boolean; reflection: boolean; recent: boolean }
const defaultWidgets: WidgetPrefs = { checkin: true, rhythm: true, reflection: true, recent: true }
const moods = [
  { value: 1, face: '☁', label: 'Low' }, { value: 2, face: '◔', label: 'A little low' },
  { value: 3, face: '◌', label: 'Okay' }, { value: 4, face: '◡', label: 'Good' }, { value: 5, face: '☀', label: 'Great' },
]
const localDay = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const initialPrefs = (): WidgetPrefs => {
  try { return { ...defaultWidgets, ...JSON.parse(localStorage.getItem('ninaivora.home-widgets') || '{}') as Partial<WidgetPrefs> } }
  catch { return defaultWidgets }
}

export default function Home() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [recall, setRecall] = useState<Entry>()
  const [weekly, setWeekly] = useState<Weekly>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [mood, setMood] = useState<number>()
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [prefs, setPrefs] = useState(initialPrefs)
  const today = localDay()

  useEffect(() => {
    let active = true
    Promise.all([
      api<Entry[]>('/api/v1/records?limit=200'),
      api<Entry[]>(`/api/v1/records?kind=habit_log&start=${today}&end=${today}&limit=500`),
      api<Weekly>(`/api/v1/insights/weekly?today=${today}`),
      api<Entry[]>(`/api/v1/memories/on-this-day?day=${today}`),
    ]).then(([items, logs, summary, past]) => {
      if (!active) return
      setEntries([...items, ...logs])
      setWeekly(summary)
      setRecall(past[0])
      const checkin = items.find((item) => item.kind === 'mood' && item.day === today)
      if (checkin) { setMood(checkin.mood_value ?? undefined); setNote(checkin.body || ''); setSaved(true) }
    }).catch((reason: Error) => { if (active) setError(reason.message || 'Could not load your home screen.') })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [today])

  const activeHabits = entries.filter((entry) => entry.kind === 'habit' && entry.status === 'active' && (!entry.start_day || entry.start_day <= today) && (!entry.end_day || entry.end_day >= today))
  const todayLogs = entries.filter((entry) => entry.kind === 'habit_log' && entry.day === today)
  const completedHabitIds = new Set(todayLogs.map((entry) => entry.parent_id))
  const activeGoals = entries.filter((entry) => entry.kind === 'goal' && !entry.done && entry.status !== 'archived').slice(0, 3)
  const recent = entries.filter((entry) => entry.kind !== 'habit_log').slice(0, 4)
  const reflection = recall || entries.find((entry) => entry.kind === 'goal' && !entry.done) || entries.find((entry) => entry.kind === 'journal')
  const weekCount = useMemo(() => weekly?.by_kind.reduce((sum, item) => sum + (item.kind === 'habit' ? 0 : item.total), 0) ?? 0, [weekly])

  function updatePrefs(next: WidgetPrefs) {
    setPrefs(next)
    localStorage.setItem('ninaivora.home-widgets', JSON.stringify(next))
  }

  async function saveCheckin() {
    if (!mood && !note.trim()) return
    setSaving(true); setError('')
    try {
      const existing = entries.find((entry) => entry.kind === 'mood' && entry.day === today)
      if (mood) {
        const payload = { kind: 'mood', title: `Daily check-in · ${moods[mood - 1].label}`, body: note.trim(), day: today, done: false, mood_value: mood,
          tags: existing?.tags ?? [], pinned: existing?.pinned ?? false, status: existing?.status ?? 'saved', category: existing?.category ?? '',
          schedule_days: existing?.schedule_days ?? null, start_day: existing?.start_day ?? null, end_day: existing?.end_day ?? null,
          location: existing?.location ?? '', collection_id: existing?.collection_id ?? null }
        const result = await api<Entry>(existing ? `/api/v1/records/${existing.id}` : '/api/v1/records', { method: existing ? 'PATCH' : 'POST', body: JSON.stringify(payload) })
        setEntries((current) => [result, ...current.filter((entry) => entry.id !== result.id)])
      } else {
        const result = await api<Entry>('/api/v1/records', { method: 'POST', body: JSON.stringify({ kind: 'journal', title: 'Daily check-in', body: note.trim(), day: today, done: false }) })
        setEntries((current) => [result, ...current])
      }
      setSaved(true)
    } catch (reason) { setError((reason as Error).message || 'Could not save your check-in.') }
    finally { setSaving(false) }
  }

  async function completeHabit(habit: Entry) {
    setError('')
    try {
      const created = await api<Entry>('/api/v1/records', { method: 'POST', body: JSON.stringify({ kind: 'habit_log', title: habit.title, body: '', day: today, done: true, parent_id: habit.id }) })
      setEntries((current) => [created, ...current])
    } catch (reason) { setError((reason as Error).message || 'Could not save that habit check-in.') }
  }

  const dateLabel = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())
  const weekCopy = weekCount === 0 ? 'There’s room for a first note whenever you’re ready.' : `You’ve captured ${weekCount} ${weekCount === 1 ? 'moment' : 'moments'} this week. Every bit counts.`
  const prompt = recall ? `What stands out when you revisit “${recall.title}”?` : reflection ? `You’ve been thinking about “${reflection.title}”. Is there anything new to add?` : 'What is one small thing you want to remember about today?'

  return <div className="home-page">
    <header className="home-welcome"><div><span className="eyebrow">A LITTLE SPACE FOR YOU</span><h1>Welcome to today.</h1><p>{dateLabel}. You can check in, pick up a thread, or simply look around.</p></div><Link to="/journal" state={{ quickCreate: true }} className="button button-light"><span className="button-plus">+</span> Write a little</Link><span className="home-welcome-orbit" aria-hidden="true">✳</span></header>
    {error && <div role="status" className="home-error">{error}</div>}
    {busy ? <div className="loading-card"><span className="loading-spinner" />Getting your day ready…</div> : <>
      {prefs.checkin && <section className="home-panel home-checkin"><div className="home-panel-heading"><div><span className="eyebrow">A QUICK DAILY CHECK-IN</span><h2>{saved ? 'You checked in today.' : 'How are you arriving today?'}</h2></div><span className="home-panel-mark">☼</span></div><p className="home-support-copy">A mood, a few words, or both. You can keep it simple.</p><div className="mood-picker" role="group" aria-label="Choose how you feel">{moods.map((item) => <button type="button" key={item.value} className={`mood-choice ${mood === item.value ? 'mood-choice-active' : ''}`} aria-pressed={mood === item.value} onClick={() => { setMood(item.value); setSaved(false) }}><span>{item.face}</span><small>{item.label}</small></button>)}</div><label className="home-note-label">Anything you’d like to remember?<textarea maxLength={5000} rows={2} placeholder="A thought, a moment, or leave this blank…" value={note} onChange={(event) => { setNote(event.target.value); setSaved(false) }} /></label><div className="home-checkin-footer"><span role="status">{saved ? 'Saved for today. You can update it anytime.' : 'No streaks to keep. Just a place to notice.'}</span><button className="button button-primary" disabled={saving || (!mood && !note.trim())} onClick={saveCheckin}>{saving ? 'Saving…' : saved ? 'Update check-in' : 'Save check-in'}</button></div></section>}
      <div className="home-widget-grid">
        {prefs.rhythm && <section className="home-panel home-rhythm"><div className="home-panel-heading"><div><span className="eyebrow">YOUR WEEK, GENTLY</span><h2>A little at a time</h2></div><span className="home-panel-mark">↗</span></div><p className="home-support-copy">{weekCopy}</p><div className="home-week-track" aria-label={`${weekCount} records this week`}><i style={{ width: `${Math.min(100, weekCount * 14)}%` }} /></div><div className="home-week-label"><span>This week so far</span><strong>{weekCount} {weekCount === 1 ? 'moment' : 'moments'}</strong></div><div className="home-goal-list">{activeGoals.length ? activeGoals.map((goal) => <Link key={goal.id} to="/goals"><span className="home-goal-dot">◎</span><span>{goal.title}</span><b>↗</b></Link>) : <Link to="/goals"><span className="home-goal-dot">◎</span><span>Add a goal when something matters to you</span><b>↗</b></Link>}</div></section>}
        {prefs.reflection && <section className="home-panel home-reflection"><div className="home-panel-heading"><div><span className="eyebrow">A THREAD TO PICK UP</span><h2>{recall ? 'From this day before' : 'A thought, if you like'}</h2></div><span className="home-panel-mark">↶</span></div>{recall && <span className="home-recall-date">{formatDay(recall.day)} · {recall.kind === 'memory' ? 'Memory' : 'Journal'}</span>}<p className="home-prompt">{prompt}</p>{reflection && <span className="home-source-title">{reflection.title}</span>}<Link to={recall?.kind === 'memory' ? '/memories' : '/journal'} className="text-action">Explore your entries <span>↗</span></Link></section>}
        {prefs.rhythm && <section className="home-panel home-habits"><div className="home-panel-heading"><div><span className="eyebrow">HABITS, AT YOUR PACE</span><h2>Small things you chose</h2></div><Link to="/habits" className="home-panel-mark" aria-label="View habits">↗</Link></div>{activeHabits.length ? <div className="home-habit-list">{activeHabits.slice(0, 4).map((habit) => <div className="home-habit-row" key={habit.id}><span className="home-habit-name">{habit.title}</span>{completedHabitIds.has(habit.id) ? <span className="home-habit-done">Done today</span> : <button type="button" className="home-habit-check" onClick={() => completeHabit(habit)}>Mark done</button>}</div>)}</div> : <p className="home-support-copy">No active habits right now. You can add one whenever it feels useful.</p>}<p className="home-kind-note">Missed days don’t erase what you’ve done.</p></section>}
        {prefs.recent && <section className="home-panel home-recent"><div className="home-panel-heading"><div><span className="eyebrow">YOUR RECENT MOMENTS</span><h2>Pick up where you left off</h2></div><Link to="/timeline" className="home-panel-mark" aria-label="View timeline">↗</Link></div>{recent.length ? recent.slice(0, 3).map((entry) => <Link to={entry.kind === 'memory' ? '/memories' : entry.kind === 'goal' ? '/goals' : entry.kind === 'habit' ? '/habits' : entry.kind === 'event' ? '/events' : '/journal'} className="home-recent-row" key={entry.id}><span>{entry.kind} · {formatDay(entry.day)}</span><strong>{entry.title}</strong><b>↗</b></Link>) : <p className="home-support-copy">Your saved entries will show up here. Start with one sentence, if you like.</p>}</section>}
      </div>
      <nav className="home-shortcuts" aria-label="Quick ways to add something"><span className="eyebrow">WHEN YOU’RE READY</span><Link to="/journal" state={{ quickCreate: true }}>✎ Journal</Link><Link to="/memories" state={{ quickCreate: true }}>✳ Save a memory</Link><Link to="/mood" state={{ quickCreate: true }}>☼ Mood</Link><Link to="/timeline">Browse timeline ↗</Link></nav>
      <div className="home-personalize"><span>You can choose what appears here in <Link to="/settings">Settings</Link>.</span><button type="button" onClick={() => updatePrefs({ ...prefs, checkin: !prefs.checkin })}>{prefs.checkin ? 'Hide check-in' : 'Show check-in'}</button></div>
    </>}
  </div>
}
