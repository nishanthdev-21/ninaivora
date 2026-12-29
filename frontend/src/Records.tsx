import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, supabase } from './supabase'
import { useLocation, useNavigate } from 'react-router'
import { formatDay } from './preferences'

export const pages = [
  { path: '/timeline', label: 'Timeline', kind: '' },
  { path: '/journal', label: 'Journal', kind: 'journal' },
  { path: '/memories', label: 'Memories', kind: 'memory' },
  { path: '/habits', label: 'Habits', kind: 'habit' },
  { path: '/goals', label: 'Goals', kind: 'goal' },
  { path: '/mood', label: 'Mood', kind: 'mood' },
  { path: '/events', label: 'Events', kind: 'event' },
]

type Item = {
  id?: string; kind: string; title: string; body: string; day: string; done: boolean; parent_id?: string | null
  tags?: string[]; pinned?: boolean; status?: string; category?: string; schedule_days?: number[] | null
  start_day?: string | null; end_day?: string | null; mood_value?: number | null; location?: string; collection_id?: string | null
}
type Attachment = { id: string; storage_path: string; original_filename: string; mime_type: string; size_bytes: number; caption: string }
type Collection = { id: string; name: string; description: string }
const today = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const blank = (kind: string): Item => ({ kind, title: '', body: '', day: today(), done: false })
const PAGE = 50
const descriptions: Record<string, string> = {
  journal: 'A little space to clear your head and notice what matters.',
  memory: 'Keep the little moments you want to remember close.',
  habit: 'Small things, done often, add up to a life that feels good.',
  goal: 'Give the things you care about a place to grow.',
  mood: 'Check in with yourself, without needing to explain it all.',
  event: 'Mark the moments, plans, and milestones that shape your days.',
}
const kindLabels: Record<string, string> = { journal: 'Journal', memory: 'Memory', habit: 'Habit', habit_log: 'Habit', goal: 'Goal', mood: 'Mood', event: 'Event' }
const kindSymbols: Record<string, string> = { journal: '✎', memory: '✳', habit: '↗', goal: '◎', mood: '☼', event: '▦', habit_log: '↗' }

function prettyDate(day: string) {
  return formatDay(day)
}

function streakFor(habit: Item, logs: Item[]) {
  const completed = new Set(logs.filter((log) => log.parent_id === habit.id).map((log) => log.day))
  const eligible = (day: Date) => (!habit.schedule_days?.length || habit.schedule_days.includes((day.getDay() + 6) % 7))
    && (!habit.start_day || day >= new Date(`${habit.start_day}T12:00:00`))
    && (!habit.end_day || day <= new Date(`${habit.end_day}T12:00:00`))
  const cursor = new Date(`${today()}T12:00:00`)
  if (eligible(cursor) && !completed.has(today())) cursor.setDate(cursor.getDate() - 1)
  let count = 0
  for (let i = 0; i < 370 && cursor >= new Date(`${habit.start_day || '1970-01-01'}T12:00:00`); i += 1) {
    if (eligible(cursor)) {
      const day = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`
      if (!completed.has(day)) break
      count += 1
    }
    cursor.setDate(cursor.getDate() - 1)
  }
  return count
}

function RichBody({ body }: { body: string }) {
  const inline = (value: string) => {
    const parts: React.ReactNode[] = []
    const pattern = /\*\*(.+?)\*\*|\*(.+?)\*|_(.+?)_|\+\+(.+?)\+\+|`(.+?)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g
    let cursor = 0
    for (const match of value.matchAll(pattern)) {
      const index = match.index ?? 0
      if (index > cursor) parts.push(value.slice(cursor, index))
      if (match[1]) parts.push(<strong key={`b${index}`}>{match[1]}</strong>)
      else if (match[2]) parts.push(<em key={`i${index}`}>{match[2]}</em>)
      else if (match[3]) parts.push(<em key={`u${index}`}>{match[3]}</em>)
      else if (match[4]) parts.push(<u key={`u${index}`}>{match[4]}</u>)
      else if (match[5]) parts.push(<code key={`c${index}`}>{match[5]}</code>)
      else if (match[6] && match[7]) parts.push(<a key={`a${index}`} href={match[7]} target="_blank" rel="noreferrer">{match[6]}</a>)
      cursor = index + match[0].length
    }
    if (cursor < value.length) parts.push(value.slice(cursor))
    return parts
  }
  return <div className="entry-body rich-body">{body.split('\n').map((line, index) => {
    if (!line.trim()) return <div className="rich-spacer" key={index} />
    const heading = line.match(/^(#{1,3})\s+(.+)$/)
    if (heading) return <h4 key={index}>{inline(heading[2])}</h4>
    if (line.startsWith('> ')) return <blockquote key={index}>{inline(line.slice(2))}</blockquote>
    if (/^[-*]\s/.test(line)) return <div className="rich-list-item" key={index}><span>•</span>{inline(line.slice(2))}</div>
    if (/^\d+\.\s/.test(line)) return <div className="rich-list-item" key={index}>{inline(line)}</div>
    return <p key={index}>{inline(line)}</p>
  })}</div>
}

export default function Records({ kind, label }: { kind: string; label: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  const [items, setItems] = useState<Item[]>([])
  const [habitLogs, setHabitLogs] = useState<Item[]>([])
  const [collections, setCollections] = useState<Collection[]>([])
  const [draft, setDraft] = useState(blank(kind || 'journal'))
  const [filter, setFilter] = useState({ q: '', start: '', end: '', tag: '', pinned: false })
  const [query, setQuery] = useState('')
  const [tagQuery, setTagQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [loggingHabit, setLoggingHabit] = useState('')
  const [habitNote, setHabitNote] = useState('')
  const [draftKey, setDraftKey] = useState('')
  const [recovered, setRecovered] = useState(false)
  const draftRef = useRef(draft)
  draftRef.current = draft

  useEffect(() => {
    let active = true
    supabase.auth.getUser().then(({ data }) => { if (active && data.user) setDraftKey(`ninaivora:${data.user.id}:draft:${kind || 'timeline'}`) })
    return () => { active = false }
  }, [kind])

  useEffect(() => {
    if (!draftKey || recovered) return
    setRecovered(true)
    const previousKey = draftKey.replace(/^ninaivora:/, 'lifelog:')
    const stored = window.localStorage.getItem(draftKey) || window.localStorage.getItem(previousKey)
    if (!stored) return
    try {
      if (!window.localStorage.getItem(draftKey)) window.localStorage.setItem(draftKey, stored)
      window.localStorage.removeItem(previousKey)
      const recoveredDraft = JSON.parse(stored) as Item
      setDraft(recoveredDraft)
      setComposerOpen(true)
      setDirty(true)
      setStatus('Recovered an unsaved draft from this device.')
    } catch { window.localStorage.removeItem(draftKey) }
  }, [draftKey, recovered])

  useEffect(() => {
    if (dirty && draftKey) window.localStorage.setItem(draftKey, JSON.stringify(draft))
  }, [dirty, draft, draftKey])

  const load = useCallback(async () => {
    setLoading(true)
    const values: Record<string, string> = { offset: String(offset) }
    if (kind) values.kind = kind
    if (filter.q) values.q = filter.q
    if (filter.start) values.start = filter.start
    if (filter.end) values.end = filter.end
    if (filter.tag) values.tag = filter.tag
    if (filter.pinned) values.pinned = 'true'
    const params = new URLSearchParams(values)
    try {
      const results = await api<Item[]>(`/api/v1/records?${params}`)
      setItems(results)
      if (kind === 'habit') {
        const since = new Date()
        since.setDate(since.getDate() - 370)
        const from = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}-${String(since.getDate()).padStart(2, '0')}`
        setHabitLogs(await api<Item[]>(`/api/v1/records?kind=habit_log&start=${from}&end=${today()}&limit=500`))
      }
    } catch (error) {
      setStatus((error as Error).message || 'Could not load your entries.')
    } finally {
      setLoading(false)
    }
  }, [kind, filter, offset])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (kind !== 'memory') return
    api<Collection[]>('/api/v1/memory-collections').then(setCollections).catch((error: Error) => setStatus(error.message))
  }, [kind])

  useEffect(() => {
    if ((location.state as { quickCreate?: boolean } | null)?.quickCreate) {
      setDraft(blank(kind || 'journal'))
      setComposerOpen(true)
      setDirty(false)
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location.key, location.pathname, location.state, kind, navigate])

  const send = useCallback(async (method: string, item: Item): Promise<Item | undefined> => {
    setSaving(true)
    setStatus('')
    try {
      const path = method === 'POST' ? '/api/v1/records' : `/api/v1/records/${item.id}`
      const saved = method === 'DELETE' ? undefined : await api<Item>(path, { method, body: JSON.stringify(item) })
      if (method === 'DELETE') await api(path, { method })
      await load()
      setStatus(method === 'DELETE' ? 'Entry deleted.' : method === 'PATCH' ? 'Changes saved.' : 'Added to Ninaivora.')
      return saved
    } catch (error) {
      setStatus((error as Error).message || 'Something went wrong. Please try again.')
      return undefined
    } finally {
      setSaving(false)
    }
  }, [load])

  useEffect(() => {
    if (!dirty || !composerOpen || draft.kind !== 'journal' || !draft.title.trim()) return
    const snapshot = { ...draft, status: draft.id ? 'saved' : 'draft' }
    const timer = window.setTimeout(async () => {
      setStatus('Saving…')
      const saved = await send(snapshot.id ? 'PATCH' : 'POST', snapshot)
      if (!saved) return
      const current = draftRef.current
      const stillCurrent = current.title === snapshot.title && current.body === snapshot.body && current.day === snapshot.day
      if (!snapshot.id && !current.id) setDraft({ ...current, id: saved.id, status: saved.status })
      else if (stillCurrent) setDraft({ ...current, ...saved })
      if (stillCurrent) setDirty(false)
      if (stillCurrent && draftKey) window.localStorage.removeItem(draftKey)
      setStatus('Saved just now.')
    }, 1100)
    return () => window.clearTimeout(timer)
  }, [draft, dirty, composerOpen, draftKey, send])

  async function save(event: FormEvent) {
    event.preventDefault()
    const title = draft.title.trim()
    if (!title) return
    const next = { ...draft, title, kind: kind || draft.kind, status: draft.kind === 'journal' ? 'saved' : draft.status }
    const saved = await send(draft.id ? 'PATCH' : 'POST', next)
    if (saved) {
      setDraft({ ...next, ...saved })
      setDirty(false)
      setComposerOpen(false)
      if (draftKey) window.localStorage.removeItem(draftKey)
    }
  }

  function applySearch(event: FormEvent) {
    event.preventDefault()
    setOffset(0)
    setFilter((current) => ({ ...current, q: query.trim(), tag: tagQuery.trim().toLowerCase() }))
  }

  function startCreate() {
    setDraft(blank(kind || 'journal'))
    setDirty(false)
    setComposerOpen(true)
  }

  const pageCount = items.length
  const titleDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())
  const thisMonth = items.filter((item) => item.day.slice(0, 7) === today().slice(0, 7)).length
  const goals = items.filter((item) => item.kind === 'goal' && !item.done).length
  const memories = items.filter((item) => item.kind === 'memory').length

  return (
    <div className="records-page">
      {!kind ? (
        <>
          <section className="welcome-card">
            <div className="welcome-copy">
              <span className="eyebrow">A MOMENT FOR YOU</span>
              <h1>Your life, <em>in the making.</em></h1>
              <p>{titleDate}. Take a breath, look back, or add something worth keeping.</p>
              <button className="button button-light" onClick={startCreate}><span className="button-plus">+</span> Add to your timeline</button>
            </div>
            <div className="welcome-art" aria-hidden="true"><div className="sun-shape" /><div className="hill hill-back" /><div className="hill hill-front" /><span className="art-sprig sprig-one">✳</span><span className="art-sprig sprig-two">✳</span></div>
            <span className="welcome-index">01 / TODAY</span>
          </section>

          {composerOpen && <Composer draft={draft} setDraft={(next) => { setDraft(next); setDirty(true) }} kind="" save={save} saving={saving} cancel={() => { setComposerOpen(false); setDirty(false) }} />}

          <section className="overview-grid" aria-label="Ninaivora overview">
            <div className="overview-card"><div className="overview-icon icon-sage">✎</div><div><span>THIS MONTH</span><strong>{thisMonth}</strong><small>{thisMonth === 1 ? 'entry so far' : 'entries so far'}</small></div></div>
            <div className="overview-card"><div className="overview-icon icon-cream">◎</div><div><span>GOALS IN MOTION</span><strong>{goals}</strong><small>{goals === 1 ? 'one to keep growing' : 'keep showing up'}</small></div></div>
            <div className="overview-card"><div className="overview-icon icon-peach">✳</div><div><span>MEMORIES KEPT</span><strong>{memories}</strong><small>in this part of your story</small></div></div>
          </section>

          <section className="section-heading timeline-heading">
            <div><span className="eyebrow">THE LATEST</span><h2>Your timeline</h2><p>A gentle record of what’s been happening.</p></div>
            <button className="text-action" onClick={startCreate}>Write something <span>↗</span></button>
          </section>
        </>
      ) : (
        <section className="section-heading category-heading">
          <div className="category-title-row"><span className={`category-emblem emblem-${kind}`}>{kindSymbols[kind] ?? '✳'}</span><div><span className="eyebrow">YOUR COLLECTION</span><h1>{label}</h1></div></div>
          <p>{descriptions[kind] ?? 'Make a little space for what matters to you.'}</p>
          <button className="button button-primary" onClick={startCreate}><span className="button-plus">+</span> Add {kind === 'habit' ? 'a habit' : kind === 'goal' ? 'a goal' : `to ${label.toLowerCase()}`}</button>
        </section>
      )}

      {composerOpen && !!kind && <Composer draft={draft} setDraft={(next) => { setDraft(next); setDirty(true) }} kind={kind} save={save} saving={saving} cancel={() => { setComposerOpen(false); setDraft(blank(kind)); setDirty(false) }} />}

      <section className="entries-section">
        <div className="entries-toolbar">
          <form className="search-form" onSubmit={applySearch} role="search">
            <span className="search-glyph" aria-hidden="true">⌕</span>
            <input aria-label="Search entries" placeholder={`Search ${kind ? label.toLowerCase() : 'your timeline'}…`} value={query} onChange={(event) => setQuery(event.target.value)} />
            {query && <button className="clear-search" type="button" aria-label="Clear search" onClick={() => { setQuery(''); setFilter((current) => ({ ...current, q: '' })); setOffset(0) }}>×</button>}
            <button className="search-submit" type="submit">Search</button>
          </form>
          <label className="tag-filter"><span>Tag</span><input aria-label="Filter by tag" placeholder="any tag" value={tagQuery} onChange={(event) => { setTagQuery(event.target.value); setOffset(0); setFilter((current) => ({ ...current, tag: event.target.value.trim().toLowerCase() })) }} /></label>
          <button className={`pinned-filter ${filter.pinned ? 'pinned-filter-on' : ''}`} type="button" aria-pressed={filter.pinned} onClick={() => { setOffset(0); setFilter((current) => ({ ...current, pinned: !current.pinned })) }}>◇ Pinned only</button>
          <div className="date-filters">
            <label><span>From</span><input aria-label="From date" type="date" value={filter.start} onChange={(event) => { setOffset(0); setFilter((current) => ({ ...current, start: event.target.value })) }} /></label>
            <label><span>To</span><input aria-label="To date" type="date" value={filter.end} onChange={(event) => { setOffset(0); setFilter((current) => ({ ...current, end: event.target.value })) }} /></label>
          </div>
        </div>

        <div className="list-caption"><span>{kind ? `${label.toUpperCase()} ENTRIES` : 'RECENT MOMENTS'}</span><span>{loading ? 'Loading…' : `${pageCount}${pageCount === PAGE ? '+' : ''} ${pageCount === 1 ? 'entry' : 'entries'}`}</span></div>
        {status && <div className={`status-note ${status.includes('Could not') || status.includes('failed') ? 'status-error' : ''}`} role="status">{status}</div>}

        {loading && !items.length ? (
          <div className="loading-card"><span className="loading-spinner" />Finding your entries…</div>
        ) : items.length === 0 ? (
          <div className="empty-card">
            <div className="empty-art" aria-hidden="true">{kindSymbols[kind] ?? '✳'}</div>
            <span className="eyebrow">A FRESH PAGE</span>
            <h3>{filter.q || filter.tag || filter.start || filter.end || filter.pinned ? 'No entries match just yet.' : kind ? 'There’s room for your first one.' : 'Your timeline starts here.'}</h3>
            <p>{filter.q || filter.tag || filter.start || filter.end || filter.pinned ? 'Try a different search or clear your filters.' : 'Every story begins with a small moment. Add one whenever you’re ready.'}</p>
            {filter.q || filter.tag || filter.start || filter.end || filter.pinned ? <button className="text-action" onClick={() => { setQuery(''); setTagQuery(''); setFilter({ q: '', start: '', end: '', tag: '', pinned: false }); setOffset(0) }}>Clear filters <span>↗</span></button> : <button className="button button-primary" onClick={startCreate}><span className="button-plus">+</span> Add your first entry</button>}
          </div>
        ) : (
          <div className="entry-list">
            {items.map((item) => (
              <article key={item.id} className="entry-card">
                <div className={`entry-symbol symbol-${item.kind}`}>{kindSymbols[item.kind] ?? '✳'}</div>
                <div className="entry-content">
                  <div className="entry-meta"><span>{prettyDate(item.day)}</span>{!kind && <span className={`entry-tag tag-${item.kind}`}>{kindLabels[item.kind] ?? item.kind}</span>}{item.collection_id && collections.find((collection) => collection.id === item.collection_id) && <span className="entry-tag">{collections.find((collection) => collection.id === item.collection_id)?.name}</span>}{item.category && <span className="entry-tag">{item.category}</span>}{item.end_day && item.kind === 'goal' && <span className="entry-tag">TARGET · {prettyDate(item.end_day)}</span>}{item.mood_value && item.kind === 'mood' && <span className="entry-tag">MOOD · {['Very low', 'Low', 'Okay', 'Good', 'Great'][item.mood_value - 1]}</span>}{item.status === 'draft' && <span className="entry-tag tag-draft">DRAFT</span>}{item.status === 'archived' && <span className="entry-tag">ARCHIVED</span>}{item.done && <span className="entry-tag tag-done">COMPLETED</span>}{item.pinned && <span className="entry-tag tag-pinned">PINNED</span>}</div>
                  <h3>{item.title}</h3>
                  {item.location && <span className="entry-location">⌖ {item.location}</span>}
                  {!!item.body && <RichBody body={item.body} />}
                  {!!item.tags?.length && <div className="entry-tags">{item.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div>}
                  {kind === 'habit' && item.kind === 'habit' && item.status === 'active' && (habitLogs.some((log) => log.parent_id === item.id && log.day === today()) ? <span className="habit-done"><span>✓</span> Done today</span> : loggingHabit === item.id ? <form className="habit-log-form" onSubmit={async (event) => { event.preventDefault(); const saved = await send('POST', { ...blank('habit_log'), title: item.title, body: habitNote.trim(), parent_id: item.id }); if (saved) { setLoggingHabit(''); setHabitNote('') } }}><input className="form-control" aria-label="Optional habit note" placeholder="Add a note (optional)" maxLength={5000} value={habitNote} onChange={(event) => setHabitNote(event.target.value)} /><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Log today'}</button><button type="button" className="quiet-action" onClick={() => { setLoggingHabit(''); setHabitNote('') }}>Cancel</button></form> : <button className="inline-action" disabled={saving} onClick={() => { setLoggingHabit(item.id ?? ''); setHabitNote('') }}>Mark done today <span>↗</span></button>)}
                  {kind === 'habit' && item.kind === 'habit' && <span className="habit-streak">{item.status === 'paused' ? 'Paused' : `${streakFor(item, habitLogs)} day streak`}</span>}
                </div>
                <div className="entry-actions">
                  <button title={item.pinned ? 'Unpin entry' : 'Pin entry'} aria-label={item.pinned ? `Unpin ${item.title}` : `Pin ${item.title}`} className={`quiet-action pin-action ${item.pinned ? 'is-pinned' : ''}`} disabled={saving} onClick={() => send('PATCH', { ...item, pinned: !item.pinned })}>{item.pinned ? '◆' : '◇'}</button>
                  {item.kind === 'goal' && <button title={item.done ? 'Reopen goal' : 'Complete goal'} aria-label={item.done ? `Reopen ${item.title}` : `Complete ${item.title}`} className={`round-action ${item.done ? 'round-action-done' : ''}`} disabled={saving} onClick={() => send('PATCH', { ...item, done: !item.done, status: item.done ? 'active' : 'completed' })}>{item.done ? '✓' : '○'}</button>}
                  {item.kind === 'habit' && <button className="quiet-action" disabled={saving} onClick={() => send('PATCH', { ...item, status: item.status === 'active' ? 'paused' : 'active' })}>{item.status === 'paused' ? 'Resume' : item.status === 'archived' ? 'Restore' : 'Pause'}</button>}
                  <button className="quiet-action" onClick={() => { setDraft(item); setComposerOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Edit</button>
                  <button className="quiet-action quiet-delete" disabled={saving} onClick={() => window.confirm('Delete this entry? This cannot be undone.') && send('DELETE', item)}>Delete</button>
                </div>
              </article>
            ))}
          </div>
        )}

        <div className="pagination-row">
          <span>{offset ? `Showing entries ${offset + 1}–${offset + pageCount}` : 'A little at a time.'}</span>
          <div><button className="page-button" disabled={!offset || loading} onClick={() => setOffset(Math.max(0, offset - PAGE))}>← Newer</button><button className="page-button" disabled={items.length < PAGE || loading} onClick={() => setOffset(offset + PAGE)}>Older →</button></div>
        </div>
      </section>
    </div>
  )
}

function Composer({ draft, setDraft, kind, save, saving, cancel }: { draft: Item; setDraft: (item: Item) => void; kind: string; save: (event: FormEvent) => void; saving: boolean; cancel: () => void }) {
  const editing = !!draft.id
  const [attachments, setAttachments] = useState<(Attachment & { url?: string })[]>([])
  const [uploading, setUploading] = useState(false)
  const [attachmentMessage, setAttachmentMessage] = useState('')
  const [attachmentBusy, setAttachmentBusy] = useState(false)
  const [collections, setCollections] = useState<Collection[]>([])
  const [newCollection, setNewCollection] = useState('')
  const [collectionMessage, setCollectionMessage] = useState('')
  const [creatingCollection, setCreatingCollection] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)

  const loadAttachments = useCallback(async () => {
    if (!draft.id) { setAttachments([]); return }
    try {
      const rows = await api<Attachment[]>(`/api/v1/records/${draft.id}/attachments`)
      const withUrls = await Promise.all(rows.map(async (attachment) => {
        const { data } = await supabase.storage.from('lifelog-attachments').createSignedUrl(attachment.storage_path, 60)
        return { ...attachment, url: data?.signedUrl }
      }))
      setAttachments(withUrls)
    } catch (error) { setAttachmentMessage((error as Error).message) }
  }, [draft.id])

  useEffect(() => { void loadAttachments() }, [loadAttachments])
  useEffect(() => {
    if (draft.kind === 'memory') api<Collection[]>('/api/v1/memory-collections').then(setCollections).catch((error: Error) => setCollectionMessage(error.message))
  }, [draft.kind])

  function applyMarkup(before: string, after = before) {
    const input = editor.current
    if (!input) return
    const start = input.selectionStart
    const end = input.selectionEnd
    const selected = draft.body.slice(start, end) || 'text'
    const body = `${draft.body.slice(0, start)}${before}${selected}${after}${draft.body.slice(end)}`
    setDraft({ ...draft, body })
    requestAnimationFrame(() => { input.focus(); input.setSelectionRange(start + before.length, start + before.length + selected.length) })
  }

  async function uploadFiles(files: FileList | null) {
    if (!files?.length || !draft.id) return
    const selectedFiles = Array.from(files)
    setUploading(true)
    setAttachmentMessage('')
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Please sign in again before uploading.')
      for (const file of selectedFiles) {
        const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain']
        if (!allowed.includes(file.type) || file.size > 20 * 1024 * 1024) throw new Error('Use an image, PDF, or text file up to 20 MB.')
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-160)
        const path = `${user.id}/${crypto.randomUUID()}-${safeName}`
        const { error } = await supabase.storage.from('lifelog-attachments').upload(path, file, { contentType: file.type, upsert: false })
        if (error) throw error
        try {
          await api('/api/v1/attachments', { method: 'POST', body: JSON.stringify({ record_id: draft.id, storage_path: path, original_filename: file.name, mime_type: file.type, size_bytes: file.size }) })
        } catch (error) {
          await supabase.storage.from('lifelog-attachments').remove([path])
          throw error
        }
      }
      await loadAttachments()
      setAttachmentMessage('Files added to this entry.')
    } catch (error) { setAttachmentMessage((error as Error).message || 'Upload failed. Please try again.') }
    finally { setUploading(false) }
  }

  async function removeAttachment(file: Attachment) {
    setAttachmentBusy(true)
    setAttachmentMessage('')
    try {
      await api(`/api/v1/attachments/${file.id}`, { method: 'DELETE' })
      await loadAttachments()
    } catch (error) { setAttachmentMessage((error as Error).message || 'Could not remove this file.') }
    finally { setAttachmentBusy(false) }
  }

  async function downloadAttachment(file: Attachment) {
    setAttachmentBusy(true)
    setAttachmentMessage('')
    try {
      const { data, error } = await supabase.storage.from('lifelog-attachments').download(file.storage_path)
      if (error) throw error
      const url = URL.createObjectURL(data)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = file.original_filename
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) { setAttachmentMessage((error as Error).message || 'Could not download this file.') }
    finally { setAttachmentBusy(false) }
  }

  function addPrompt(prompt: string) {
    setDraft({ ...draft, body: draft.body ? `${draft.body}\n\n${prompt} ` : `${prompt} ` })
  }

  async function createCollection() {
    if (!newCollection.trim()) return
    setCreatingCollection(true)
    try {
      const result = await api<Collection>('/api/v1/memory-collections', { method: 'POST', body: JSON.stringify({ name: newCollection.trim() }) })
      setCollections((current) => [...current, result].sort((a, b) => a.name.localeCompare(b.name)))
      setDraft({ ...draft, collection_id: result.id })
      setNewCollection('')
      setCollectionMessage('Collection created.')
    } catch (error) { setCollectionMessage((error as Error).message) }
    finally { setCreatingCollection(false) }
  }

  return (
    <form className="composer-card" onSubmit={save}>
      <div className="composer-top"><div><span className="eyebrow">{editing ? 'A SMALL UPDATE' : 'CAPTURE THIS MOMENT'}</span><h2>{editing ? 'Edit your entry' : 'What would you like to remember?'}</h2></div><button type="button" className="icon-button close-composer" aria-label="Close" onClick={cancel}>×</button></div>
      <div className="composer-fields">
        {kind === '' && <label className="form-label">Collection<select className="form-control" value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value })}>{pages.filter((page) => page.kind).map((page) => <option key={page.kind} value={page.kind}>{page.label}</option>)}</select></label>}
        <label className="form-label">Title<input autoFocus className="form-control" placeholder={draft.kind === 'mood' ? 'How do you feel?' : 'Give this moment a name'} required maxLength={200} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
        <label className="form-label form-body-label">A few more details <span className="optional-label">OPTIONAL · MARKDOWN FORMATTING</span>
          {draft.kind === 'journal' && <div className="prompt-row"><span>Need a nudge?</span>{['A bright spot today', 'Something I learned', 'One thing I’m grateful for'].map((prompt) => <button key={prompt} type="button" onClick={() => addPrompt(prompt)}>{prompt}</button>)}</div>}
          {draft.kind === 'journal' && <div className="format-toolbar" aria-label="Text formatting"><button type="button" title="Bold" onClick={() => applyMarkup('**')}>B</button><button type="button" title="Italic" onClick={() => applyMarkup('*')}>I</button><button type="button" title="Underline" onClick={() => applyMarkup('++')}>U</button><button type="button" title="Heading" onClick={() => applyMarkup('## ', '')}>H</button><button type="button" title="Quote" onClick={() => applyMarkup('> ', '')}>❞</button><button type="button" title="Bullet list" onClick={() => applyMarkup('- ', '')}>• List</button><button type="button" title="Numbered list" onClick={() => applyMarkup('1. ', '')}>1.</button><button type="button" title="Link" onClick={() => applyMarkup('[', '](https://example.com)')}>↗</button><span>Format with simple Markdown</span></div>}
          <textarea ref={editor} className="form-control form-textarea" placeholder="What’s on your mind?" rows={5} maxLength={50_000} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
        </label>
        <label className="form-label">Tags <span className="optional-label">SEPARATE WITH COMMAS</span><input className="form-control" placeholder="work, gratitude, weekend" value={draft.tags?.join(', ') ?? ''} onChange={(event) => setDraft({ ...draft, tags: event.target.value.split(',').map((tag) => tag.trim()).filter(Boolean) })} /></label>
        {['memory', 'event', 'goal'].includes(draft.kind) && <label className="form-label">Category <span className="optional-label">OPTIONAL</span><input className="form-control" placeholder={draft.kind === 'memory' ? 'People, travel, everyday…' : draft.kind === 'goal' ? 'Learning, wellbeing, personal…' : 'Celebration, travel, milestone…'} maxLength={80} value={draft.category ?? ''} onChange={(event) => setDraft({ ...draft, category: event.target.value })} /></label>}
        {draft.kind === 'memory' && <div className="form-label">Collection <select className="form-control" value={draft.collection_id ?? ''} onChange={(event) => setDraft({ ...draft, collection_id: event.target.value || null })}><option value="">No collection</option>{collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}</select><div className="collection-create-row"><input className="form-control" aria-label="New collection name" placeholder="Create a collection…" value={newCollection} maxLength={80} onChange={(event) => setNewCollection(event.target.value)} /><button type="button" className="button button-outline" onClick={() => void createCollection()} disabled={!newCollection.trim() || creatingCollection}>{creatingCollection ? 'Creating…' : 'Create'}</button></div>{collectionMessage && <span className="field-hint">{collectionMessage}</span>}</div>}
        <label className="form-label form-date-label">When<input className="form-control" type="date" required value={draft.day} onChange={(event) => setDraft({ ...draft, day: event.target.value })} /></label>
        {draft.kind === 'habit' && <>
          <label className="form-label">Habit status<select className="form-control" value={draft.status ?? 'active'} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="active">Active</option><option value="paused">Paused</option><option value="archived">Archived</option></select></label>
          <label className="form-label">Schedule <span className="optional-label">LEAVE EMPTY FOR EVERY DAY</span><div className="weekday-picker">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => <button type="button" key={`${day}${index}`} aria-pressed={draft.schedule_days?.includes(index) ?? false} className={draft.schedule_days?.includes(index) ? 'weekday-selected' : ''} onClick={() => { const days = draft.schedule_days ?? []; const next = days.includes(index) ? days.filter((value) => value !== index) : [...days, index]; setDraft({ ...draft, schedule_days: next.length ? next.sort() : null }) }}>{day}</button>)}</div></label>
          <label className="form-label">Start date<input className="form-control" type="date" value={draft.start_day ?? ''} onChange={(event) => setDraft({ ...draft, start_day: event.target.value || null })} /></label>
          <label className="form-label">End date <span className="optional-label">OPTIONAL</span><input className="form-control" type="date" value={draft.end_day ?? ''} onChange={(event) => setDraft({ ...draft, end_day: event.target.value || null })} /></label>
        </>}
        {draft.kind === 'goal' && <>
          <label className="form-label">Target date <span className="optional-label">OPTIONAL</span><input className="form-control" type="date" value={draft.end_day ?? ''} onChange={(event) => setDraft({ ...draft, end_day: event.target.value || null })} /></label>
          <label className="form-label">Status<select className="form-control" value={draft.status ?? 'active'} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="active">In progress</option><option value="paused">Paused</option><option value="completed">Completed</option><option value="archived">Archived</option></select></label>
        </>}
        {draft.kind === 'mood' && <label className="form-label">Mood <span className="optional-label">OPTIONAL</span><div className="mood-picker">{['Very low', 'Low', 'Okay', 'Good', 'Great'].map((value, index) => <button key={value} type="button" aria-pressed={draft.mood_value === index + 1} className={draft.mood_value === index + 1 ? 'mood-selected' : ''} onClick={() => setDraft({ ...draft, mood_value: draft.mood_value === index + 1 ? null : index + 1 })}><span>{['☁', '◔', '◌', '◡', '☀'][index]}</span>{value}</button>)}</div></label>}
        {draft.kind === 'event' && <label className="form-label">Location <span className="optional-label">OPTIONAL</span><input className="form-control" placeholder="Where did it happen?" maxLength={200} value={draft.location ?? ''} onChange={(event) => setDraft({ ...draft, location: event.target.value })} /></label>}
        {draft.kind === 'goal' && draft.id && <Milestones goal={draft} />}
      </div>
      {draft.id && <section className="attachment-panel"><div className="attachment-heading"><div><span className="eyebrow">PRIVATE FILES</span><h3>Attachments</h3></div><label className="button button-outline upload-button">{uploading ? 'Uploading…' : '+ Add files'}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain" multiple disabled={uploading} onChange={(event) => { void uploadFiles(event.target.files); event.target.value = '' }} /></label></div><p>Images, PDFs, and text files up to 20 MB. Files stay private to your account.</p>{attachments.length > 0 && <div className="attachment-list">{attachments.map((file) => <div className="attachment-row" key={file.id}>{file.mime_type.startsWith('image/') && file.url ? <a className="attachment-preview" href={file.url} target="_blank" rel="noreferrer"><img src={file.url} alt={file.caption || file.original_filename} /></a> : <span className="attachment-file-icon">▤</span>}<div className="attachment-file-copy"><a href={file.url ?? '#'} target="_blank" rel="noreferrer" onClick={(event) => { if (!file.url) event.preventDefault() }}>{file.original_filename}</a><input aria-label={`Caption for ${file.original_filename}`} className="attachment-caption" placeholder="Add a caption…" value={file.caption} maxLength={500} onChange={(event) => setAttachments((current) => current.map((item) => item.id === file.id ? { ...item, caption: event.target.value } : item))} onBlur={() => api(`/api/v1/attachments/${file.id}`, { method: 'PATCH', body: JSON.stringify({ caption: file.caption }) }).catch((error: Error) => setAttachmentMessage(error.message))} /></div><small>{Math.max(1, Math.round(file.size_bytes / 1024))} KB</small><button type="button" className="quiet-action" disabled={attachmentBusy} onClick={() => downloadAttachment(file)}>Download</button><button type="button" className="quiet-action quiet-delete" disabled={attachmentBusy} onClick={() => removeAttachment(file)}>Remove</button></div>)}</div>}{attachmentMessage && <p className="attachment-message" role="status">{attachmentMessage}</p>}</section>}
      <div className="composer-footer"><span>{draft.kind === 'journal' ? 'Journal entries save as you write.' : 'Your story belongs to you.'}</span><div><button type="button" className="button button-quiet" onClick={cancel}>Close</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save entry'}</button></div></div>
    </form>
  )
}

function Milestones({ goal }: { goal: Item }) {
  const [items, setItems] = useState<Item[]>([])
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState(goal.end_day || today())
  const [editingId, setEditingId] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!goal.id) return
    try { setItems(await api<Item[]>(`/api/v1/records?kind=goal_milestone&parent_id=${goal.id}&limit=200`)) }
    catch (error) { setMessage((error as Error).message) }
  }, [goal.id])
  useEffect(() => { void load() }, [load])

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!goal.id || !title.trim()) return
    setBusy(true)
    try {
      await api('/api/v1/records', { method: 'POST', body: JSON.stringify({ ...blank('goal_milestone'), title: title.trim(), parent_id: goal.id, day: dueDate }) })
      setTitle('')
      setDueDate(goal.end_day || today())
      setMessage('Milestone added.')
      await load()
    } catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }

  async function toggle(item: Item) {
    setBusy(true)
    try {
      await api(`/api/v1/records/${item.id}`, { method: 'PATCH', body: JSON.stringify({ ...item, done: !item.done, status: item.done ? 'active' : 'completed' }) })
      await load()
    } catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }

  async function saveEdit(item: Item) {
    setBusy(true)
    try {
      await api(`/api/v1/records/${item.id}`, { method: 'PATCH', body: JSON.stringify({ ...item, title: title.trim(), day: dueDate }) })
      setEditingId('')
      setTitle('')
      setDueDate(goal.end_day || today())
      await load()
    } catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }

  async function remove(item: Item) {
    setBusy(true)
    try {
      await api(`/api/v1/records/${item.id}`, { method: 'DELETE' })
      await load()
    } catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }

  const completed = items.filter((item) => item.done).length
  return <section className="milestones-panel"><div className="milestones-heading"><div><span className="eyebrow">SMALL STEPS ADD UP</span><h3>Milestones</h3></div>{items.length > 0 && <span>{completed} / {items.length}</span>}</div>{items.length > 0 && <div className="milestone-progress"><span style={{ width: `${(completed / items.length) * 100}%` }} /></div>}<div className="milestone-list">{items.map((item) => <div className="milestone-row" key={item.id}><button type="button" aria-label={item.done ? `Reopen ${item.title}` : `Complete ${item.title}`} className={`milestone-check ${item.done ? 'milestone-check-done' : ''}`} disabled={busy || editingId === item.id} onClick={() => toggle(item)}>{item.done ? '✓' : ''}</button>{editingId === item.id ? <><input className="form-control milestone-edit-title" aria-label="Milestone title" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} /><input className="form-control milestone-due" aria-label="Milestone due date" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /><button type="button" className="quiet-action" disabled={busy || !title.trim()} onClick={() => saveEdit(item)}>Save</button><button type="button" className="quiet-action" disabled={busy} onClick={() => setEditingId('')}>Cancel</button></> : <><span className={item.done ? 'milestone-complete' : ''}>{item.title}</span><small>{prettyDate(item.day)}</small><button type="button" className="quiet-action" disabled={busy} onClick={() => { setEditingId(item.id ?? ''); setTitle(item.title); setDueDate(item.day) }}>Edit</button><button type="button" className="quiet-action quiet-delete" disabled={busy} onClick={() => remove(item)}>×</button></>}</div>)}{!items.length && <p className="milestone-empty">Break this goal into a few steps you can celebrate.</p>}</div>{!editingId && <form className="milestone-add" onSubmit={add}><input className="form-control" aria-label="New milestone" placeholder="Add a milestone…" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} /><input className="form-control milestone-due" aria-label="Milestone due date" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /><button className="button button-outline" disabled={busy || !title.trim()}>Add step</button></form>}{message && <p className="milestone-message" role="status">{message}</p>}</section>
}
