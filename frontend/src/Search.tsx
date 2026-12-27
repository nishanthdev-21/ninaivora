import { useState, type FormEvent } from 'react'
import { api } from './supabase'
import { formatDay } from './preferences'

type Entry = { id: string; kind: string; title: string; body: string; day: string; tags: string[]; pinned: boolean; done: boolean }
const labels: Record<string, string> = { journal: 'Journal', memory: 'Memory', habit: 'Habit', goal: 'Goal', goal_milestone: 'Milestone', mood: 'Mood', event: 'Event' }

export default function Search() {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [pinned, setPinned] = useState(false)
  const [tag, setTag] = useState('')
  const [results, setResults] = useState<Entry[]>([])
  const [searched, setSearched] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function search(event: FormEvent) {
    event.preventDefault()
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ q: query.trim(), limit: '100' })
      if (kind) params.set('kind', kind)
      if (start) params.set('start', start)
      if (end) params.set('end', end)
      if (pinned) params.set('pinned', 'true')
      if (tag.trim()) params.set('tag', tag.trim().toLowerCase())
      setResults(await api<Entry[]>(`/api/v1/search?${params}`))
      setSearched(true)
    } catch (reason) { setError((reason as Error).message || 'Search could not finish.') }
    finally { setLoading(false) }
  }

  return <div className="feature-page search-page"><section className="section-heading category-heading feature-heading"><div className="category-title-row"><span className="category-emblem emblem-memory">⌕</span><div><span className="eyebrow">FIND A MOMENT AGAIN</span><h1>Search your LifeLog</h1></div></div><p>Search your journal, memories, habits, goals, moods, and events.</p></section>
    <form className="global-search-form" onSubmit={search}><label className="form-label">What are you looking for?<div className="global-search-input"><span>⌕</span><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try a word, a place, or a feeling…" /></div></label><div className="search-filters"><label className="form-label">Collection<select className="form-control" value={kind} onChange={(event) => setKind(event.target.value)}><option value="">Everything</option>{Object.entries(labels).filter(([value]) => value !== 'goal_milestone').map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="form-label">Tag<input className="form-control" placeholder="Any tag" value={tag} onChange={(event) => setTag(event.target.value)} /></label><label className="form-label">From<input className="form-control" type="date" value={start} onChange={(event) => setStart(event.target.value)} /></label><label className="form-label">To<input className="form-control" type="date" value={end} onChange={(event) => setEnd(event.target.value)} /></label><button type="button" className={`pinned-filter ${pinned ? 'pinned-filter-on' : ''}`} aria-pressed={pinned} onClick={() => setPinned((value) => !value)}>◇ Pinned</button><button className="button button-primary global-search-button" disabled={loading || !query.trim()}>{loading ? 'Searching…' : 'Search'} <span>↗</span></button></div></form>
    {error && <div className="status-note status-error" role="status">{error}</div>}
    {loading ? <div className="loading-card"><span className="loading-spinner" />Looking through your entries…</div> : searched && (results.length ? <section className="search-results"><div className="list-caption"><span>YOUR MATCHES</span><span>{results.length} {results.length === 1 ? 'result' : 'results'}</span></div>{results.map((entry) => <article className="search-result" key={entry.id}><div className="search-result-top"><span className={`entry-tag tag-${entry.kind}`}>{labels[entry.kind] ?? entry.kind}</span><span>{formatDay(entry.day)}</span>{entry.pinned && <span className="entry-tag tag-pinned">PINNED</span>}</div><h3>{entry.title}</h3>{entry.body && <p>{entry.body}</p>}{entry.tags?.length > 0 && <div className="entry-tags">{entry.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div>}</article>)}</section> : searched && <div className="empty-card search-empty"><div className="empty-art">⌕</div><span className="eyebrow">NO MATCHES THIS TIME</span><h3>Nothing turned up for “{query}”.</h3><p>Try another word or widen your date range.</p></div>)}</div>
}
