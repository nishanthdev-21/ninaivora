import type { Session } from '@supabase/supabase-js'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router'
import Auth from './Auth'
import Calendar from './Calendar'
import Insights from './Insights'
import Home from './Home'
import './index.css'
import Records, { pages } from './Records'
import Search from './Search'
import Settings from './Settings'
import { api, supabase } from './supabase'
import { applyTheme, saveDateFormat, savedTheme } from './preferences'
import { readReminderSettings } from './engagement'

const paths: Record<string, string> = {
  timeline: 'M4 5h16M4 12h10M4 19h16M18 10l2 2-2 2',
  journal: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z',
  memories: 'M12 3v18m9-9H3M5.6 5.6l12.8 12.8m0-12.8L5.6 18.4',
  habits: 'M5 12l4 4L19 6',
  goals: 'M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8m-7.2 7.2-2.8 2.8',
  mood: 'M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  events: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2M4.9 4.9l1.4 1.4m9.4 9.4 1.4 1.4M3 12h2m14 0h2M4.9 19.1l1.4-1.4m9.4-9.4 1.4-1.4',
  calendar: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z',
  insights: 'M4 19V5m0 14h17M8 15l3-4 3 2 5-7',
  search: 'm20 20-4.5-4.5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  home: 'm3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-6h-4v6H4a1 1 0 0 1-1-1Z',
}
const secondaryPages = [
  { path: '/calendar', label: 'Calendar', kind: 'calendar' },
  { path: '/insights', label: 'Insights', kind: 'insights' },
  { path: '/search', label: 'Search', kind: 'search' },
]
const homePage = { path: '/', label: 'Home', kind: 'home' }
const allPages = [homePage, ...pages, ...secondaryPages]

function Icon({ name, size = 19 }: { name: string; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name] ?? paths.timeline} /></svg>
}

function App() {
  const { pathname } = useLocation()
  const [session, setSession] = useState<Session | null>()
  const [moreOpen, setMoreOpen] = useState(false)

  useEffect(() => {
    document.body.dataset.page = pathname.slice(1) || 'timeline'
  }, [pathname])

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) { applyTheme('light'); return }
    let active = true
    api<{ theme: 'light' | 'dark' | 'system'; preferred_date_format: string }>('/api/v1/me')
      .then((profile) => { if (active) { applyTheme(profile.theme); saveDateFormat(profile.preferred_date_format) } })
      .catch(() => { if (active) applyTheme(savedTheme() || 'system') })
    return () => { active = false }
  }, [session?.user.id])

  if (session === undefined) return <div className="loading-screen"><span className="brand-mark">n</span><p>Getting your day ready…</p></div>
  if (!session) return <Auth />

  const email = session.user.email ?? 'Your account'
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a href="/" className="brand-lockup" aria-label="Ninaivora home">
          <span className="brand-mark">n</span>
          <span><strong>ninaivora</strong><small>make room for your life</small></span>
        </a>
        <p className="nav-caption">YOUR SPACE</p>
        <nav className="side-nav" aria-label="Main navigation">
          {allPages.map((page) => (
            <NavLink key={page.path} to={page.path} end={page.path === '/'} className={({ isActive }) => `nav-link ${isActive ? 'nav-link-active' : ''}`}>
              <Icon name={page.kind || 'timeline'} /><span>{page.label}</span>
              {page.path === '/' && <span className="nav-dot" />}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? 'nav-link-active' : ''}`}><Icon name="settings" /><span>Settings</span></NavLink>
        <div className="account-chip">
          <span className="avatar">{email.slice(0, 1).toUpperCase()}</span>
          <span className="account-copy"><strong>Your account</strong><small title={email}>{email}</small></span>
          <button className="icon-button signout-button" type="button" aria-label="Sign out" title="Sign out" onClick={() => supabase.auth.signOut()}><span>↗</span></button>
        </div>
      </aside>

      <div className="mobile-topbar">
        <a href="/" className="brand-lockup"><span className="brand-mark">n</span><strong>ninaivora</strong></a>
        <NavLink to="/settings" className="mobile-settings" aria-label="Settings"><Icon name="settings" /></NavLink>
      </div>

      <main className="main-area">
        <div key={pathname} className="page-enter">
          <PageFrame />
        </div>
      </main>

      <nav className="mobile-nav" aria-label="Main navigation">
        {[homePage, ...pages].slice(0, 4).map((page) => <NavLink key={page.path} to={page.path} end={page.path === '/'} onClick={() => setMoreOpen(false)} className={({ isActive }) => `mobile-nav-link ${isActive ? 'mobile-nav-active' : ''}`}><Icon name={page.kind || 'timeline'} size={18} /><span>{page.label}</span></NavLink>)}
        <button type="button" className={`mobile-nav-link ${moreOpen ? 'mobile-nav-active' : ''}`} aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}><Icon name="more" size={18} /><span>More</span></button>
      </nav>
      {moreOpen && <div className="mobile-more-backdrop" onClick={() => setMoreOpen(false)}><nav className="mobile-more-menu" aria-label="More destinations" onClick={(event) => event.stopPropagation()}>{[...pages.slice(4), ...secondaryPages, { path: '/settings', label: 'Settings', kind: 'settings' }].map((page) => <NavLink key={page.path} to={page.path} onClick={() => setMoreOpen(false)}><Icon name={page.kind} size={18} /><span>{page.label}</span><span className="more-arrow">↗</span></NavLink>)}</nav></div>}
      <QuickCapture />
      <ReminderWatcher userId={session.user.id} />
    </div>
  )
}

function ReminderWatcher({ userId }: { userId: string }) {
  useEffect(() => {
    const checkReminder = () => {
      if (!('Notification' in window) || Notification.permission !== 'granted') return
      const reminder = readReminderSettings()
      if (!reminder.enabled || !reminder.days.includes(new Date().getDay())) return
      const now = new Date()
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      const currentMinute = now.getHours() * 60 + now.getMinutes()
      const [scheduledHour, scheduledMinute] = reminder.time.split(':').map(Number)
      const scheduled = scheduledHour * 60 + scheduledMinute
      if (time !== reminder.time && (currentMinute < scheduled || currentMinute - scheduled > 59)) return
      const sentKey = `ninaivora.reminder-sent:${userId}`
      const day = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`
      if (localStorage.getItem(sentKey) === day) return
      localStorage.setItem(sentKey, day)
      const notification = new Notification('A moment for yourself?', { body: 'Your Ninaivora check-in is here whenever it suits you.', tag: 'ninaivora-daily-checkin' })
      notification.onclick = () => { window.focus(); notification.close() }
    }
    checkReminder()
    const timer = window.setInterval(checkReminder, 20_000)
    return () => window.clearInterval(timer)
  }, [userId])
  return null
}

function PageFrame() {
  const location = useLocation()
  const current = allPages.find((page) => page.path === location.pathname)
  return (
    <div className="content-wrap">
      <header className="page-topline">
        <div className="breadcrumb"><span>YOUR SPACE</span><span className="crumb-separator">/</span><strong>{current?.label ?? 'Settings'}</strong></div>
        <span className="today-pill"><span className="today-pip" />{new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date())}</span>
      </header>
      <Routes>
        <Route path="/" element={<Home />} />
        {pages.map((page) => <Route key={page.path} path={page.path} element={<Records key={page.path} kind={page.kind} label={page.label} />} />)}
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/insights" element={<Insights />} />
        <Route path="/search" element={<Search />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/reset" element={<Auth initial="reset" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  )
}

function QuickCapture() {
  const [open, setOpen] = useState(false)
  const choices = [
    { path: '/journal', label: 'Journal entry', symbol: '✎' },
    { path: '/memories', label: 'Memory', symbol: '✳' },
    { path: '/habits', label: 'Habit', symbol: '↗' },
    { path: '/events', label: 'Life event', symbol: '▦' },
    { path: '/goals', label: 'Goal', symbol: '◎' },
  ]
  return <div className="quick-capture-wrap"><button type="button" className={`quick-capture-button ${open ? 'quick-capture-open' : ''}`} aria-label={open ? 'Close quick capture' : 'Quick capture'} aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? '×' : '+'}<span>{open ? 'Close' : 'Quick capture'}</span></button>{open && <div className="quick-capture-menu"><span className="eyebrow">CAPTURE A MOMENT</span>{choices.map((choice) => <NavLink key={choice.path} to={choice.path} state={{ quickCreate: true }} onClick={() => setOpen(false)}><span>{choice.symbol}</span>{choice.label}<b>↗</b></NavLink>)}</div>}</div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>)
