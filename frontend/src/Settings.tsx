import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { api, supabase } from './supabase'
import { applyTheme, saveDateFormat } from './preferences'

type Profile = { display_name: string; timezone: string; preferred_date_format: string; theme: 'light' | 'dark' | 'system' }
type ExportData = { version: number; exported_at: string; profile: Profile[]; records: Array<Record<string, unknown>>; attachments: Array<Record<string, unknown>>; collections: Array<Record<string, unknown>> }

const localDate = () => new Date().toISOString().slice(0, 10)
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)

export default function Settings() {
  const [profile, setProfile] = useState<Profile>()
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState(false)
  const [dataStatus, setDataStatus] = useState('')
  const [dataError, setDataError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [importing, setImporting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deletePhrase, setDeletePhrase] = useState('')
  const [deletePassword, setDeletePassword] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  useEffect(() => {
    let mounted = true
    Promise.all([api<Profile>('/api/v1/me'), supabase.auth.getUser()])
      .then(([next, result]) => { if (mounted) { setProfile(next); setEmail(result.data.user?.email ?? '') } })
      .catch((reason: Error) => { if (mounted) { setStatus(reason.message || 'Could not load settings.'); setError(true) } })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (!profile) return
    applyTheme(profile.theme)
    saveDateFormat(profile.preferred_date_format)
  }, [profile?.theme, profile?.preferred_date_format])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!profile) return
    setSaving(true)
    setStatus('')
    setError(false)
    try {
      const submitted = { ...profile, display_name: profile.display_name.trim(), timezone: profile.timezone.trim() }
      const saved = await api<Profile>('/api/v1/me', { method: 'PATCH', body: JSON.stringify(submitted) })
      setProfile(saved)
      setStatus('Your settings are saved.')
    } catch (reason) {
      setStatus((reason as Error).message || 'Could not save your settings.')
      setError(true)
    } finally { setSaving(false) }
  }

  async function readExport() { return api<ExportData>('/api/v1/export') }
  function download(filename: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function exportJson() {
    setExporting(true); setDataStatus(''); setDataError(false)
    try { download(`ninaivora-export-${localDate()}.json`, JSON.stringify(await readExport(), null, 2), 'application/json'); setDataStatus('Your JSON export is ready.') }
    catch (reason) { setDataStatus((reason as Error).message || 'Could not export your data.'); setDataError(true) }
    finally { setExporting(false) }
  }

  async function exportMarkdown() {
    setExporting(true); setDataStatus(''); setDataError(false)
    try {
      const data = await readExport()
      const records = [...data.records].sort((a, b) => String(a.day).localeCompare(String(b.day)))
      const body = records.map((item) => `## ${String(item.title ?? 'Untitled')}\n\n**${String(item.kind ?? 'Entry')} · ${String(item.day ?? '')}**${item.pinned ? ' · Pinned' : ''}\n\n${String(item.body ?? '')}${Array.isArray(item.tags) && item.tags.length ? `\n\nTags: ${(item.tags as string[]).map((tag) => `#${tag}`).join(' ')}` : ''}`).join('\n\n---\n\n')
      download(`ninaivora-export-${localDate()}.md`, `# Ninaivora export\n\nExported ${String(data.exported_at)}\n\n${body || '_No entries yet._'}\n`, 'text/markdown;charset=utf-8')
      setDataStatus('Your Markdown export is ready.')
    } catch (reason) { setDataStatus((reason as Error).message || 'Could not export your data.'); setDataError(true) }
    finally { setExporting(false) }
  }

  async function exportPdf() {
    setExporting(true); setDataStatus(''); setDataError(false)
    try {
      const data = await readExport()
      const popup = window.open('', '_blank', 'width=850,height=900')
      if (!popup) throw new Error('Allow pop-ups to create a printable PDF export.')
      popup.opener = null
      const records = [...data.records].sort((a, b) => String(a.day).localeCompare(String(b.day)))
      const content = records.map((item) => `<article><small>${escapeHtml(item.kind)} · ${escapeHtml(item.day)}</small><h2>${escapeHtml(item.title)}</h2><p>${escapeHtml(item.body).replace(/\n/g, '<br>')}</p></article>`).join('')
      popup.document.write(`<!doctype html><html><head><title>Ninaivora export</title><style>body{font:14px/1.65 system-ui;color:#273b30;max-width:760px;margin:40px auto;padding:0 24px}h1{font:36px Georgia}article{padding:18px 0;border-bottom:1px solid #ddd}small{color:#728274;text-transform:uppercase;font-size:10px}h2{font:22px Georgia;margin:7px 0}p{white-space:pre-wrap}@media print{body{margin:0 auto}}</style></head><body><h1>Ninaivora</h1><p>Personal life log export · ${escapeHtml(data.exported_at)}</p>${content || '<p>No entries yet.</p>'}<script>window.onload=()=>window.print()<\/script></body></html>`)
      popup.document.close()
      setDataStatus('Print dialog opened. Choose “Save as PDF” to create your file.')
    } catch (reason) { setDataStatus((reason as Error).message || 'Could not prepare a PDF export.'); setDataError(true) }
    finally { setExporting(false) }
  }

  async function importJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 10 * 1024 * 1024) { setDataError(true); setDataStatus('Choose an export file smaller than 10 MB.'); return }
    setImporting(true); setDataStatus(''); setDataError(false)
    try {
      const parsed = JSON.parse(await file.text()) as ExportData
      if (parsed.version !== 1 || !Array.isArray(parsed.records)) throw new Error('This file is not a supported Ninaivora JSON export.')
      const result = await api<{ imported: number }>('/api/v1/import', { method: 'POST', body: JSON.stringify({ version: parsed.version, records: parsed.records, collections: parsed.collections ?? [] }) })
      setDataStatus(`${result.imported} ${result.imported === 1 ? 'entry' : 'entries'} imported. Attachments must be uploaded separately.`)
    } catch (reason) { setDataStatus((reason as Error).message || 'Could not import this file.'); setDataError(true) }
    finally { setImporting(false) }
  }

  async function confirmDelete(event: FormEvent) {
    event.preventDefault()
    setDeleteError('')
    if (deletePhrase !== 'DELETE') { setDeleteError('Type DELETE to confirm account removal.'); return }
    setDeleting(true)
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({ email, password: deletePassword })
      if (authError) throw new Error('Password check failed. Please try again.')
      await api('/api/v1/account', { method: 'DELETE' })
      await supabase.auth.signOut({ scope: 'local' })
    } catch (reason) { setDeleteError((reason as Error).message || 'Account deletion failed.') }
    finally { setDeleting(false) }
  }

  return <div className="settings-page">
    <section className="section-heading category-heading settings-heading"><div className="category-title-row"><span className="category-emblem emblem-settings">⚙</span><div><span className="eyebrow">MAKE IT YOURS</span><h1>Settings</h1></div></div><p>Keep your details up to date and your data close at hand.</p></section>
    <div className="settings-layout">
      <section className="settings-card"><div className="settings-card-heading"><div className="settings-card-icon">◉</div><div><h2>Your profile</h2><p>The details connected to your Ninaivora account.</p></div></div>
        {!profile && !status && <div className="loading-card settings-loading"><span className="loading-spinner" />Loading your profile…</div>}
        {!profile && status && <p className={`settings-load-error ${error ? 'settings-status-error' : ''}`} role="status">{status}</p>}
        {profile && <form onSubmit={save} className="settings-form">
          <label className="form-label">Display name<input className="form-control" maxLength={80} placeholder="What should we call you?" value={profile.display_name} onChange={(event) => setProfile({ ...profile, display_name: event.target.value })} /></label>
          <label className="form-label">Email address<input className="form-control input-readonly" type="email" value={email} readOnly /><span className="field-hint">Your sign-in email is managed by your account provider.</span></label>
          <label className="form-label">Timezone<input className="form-control" value={profile.timezone} placeholder="Asia/Kolkata" onChange={(event) => setProfile({ ...profile, timezone: event.target.value })} /><span className="field-hint">Use an IANA timezone, such as Asia/Kolkata or America/New_York.</span></label>
          <label className="form-label">Date format<select className="form-control" value={profile.preferred_date_format} onChange={(event) => setProfile({ ...profile, preferred_date_format: event.target.value })}><option value="MMM d, yyyy">Dec 27, 2026</option><option value="dd/MM/yyyy">27/12/2026</option><option value="MM/dd/yyyy">12/27/2026</option><option value="yyyy-MM-dd">2026-12-27</option></select></label>
          <label className="form-label">Appearance<select className="form-control" value={profile.theme} onChange={(event) => setProfile({ ...profile, theme: event.target.value as Profile['theme'] })}><option value="system">Use device setting</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
          <div className="settings-save-row"><span className={`settings-status ${error ? 'settings-status-error' : ''}`} role="status">{status}</span><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button></div>
        </form>}
      </section>

      <section className="settings-card data-card"><div className="settings-card-heading"><div className="settings-card-icon data-icon">↓</div><div><h2>Your data</h2><p>Keep a copy or bring a backup in.</p></div></div>
        <div className="data-copy"><p>Download a structured backup, a readable journal, or a print-ready copy. JSON imports keep your records and links; attachment files need to be added again.</p><div className="export-actions"><button className="button button-outline" onClick={exportJson} disabled={exporting}>JSON <span>↓</span></button><button className="button button-outline" onClick={exportMarkdown} disabled={exporting}>Markdown <span>↓</span></button><button className="button button-outline" onClick={exportPdf} disabled={exporting}>PDF <span>↓</span></button></div><label className="button button-quiet import-button">{importing ? 'Importing…' : 'Import a JSON backup'}<input type="file" accept="application/json,.json" disabled={importing} onChange={(event) => importJson(event)} /></label>{dataStatus && <span className={`settings-status ${dataError ? 'settings-status-error' : ''}`} role="status">{dataStatus}</span>}</div>
      </section>
    </div>
    <section className="signout-card"><div><h2>That’s all for now?</h2><p>You can safely sign out and come back whenever you like.</p></div><button className="button button-quiet signout-text" onClick={() => supabase.auth.signOut()}>Sign out <span>↗</span></button></section>
    <section className="danger-card"><div><span className="eyebrow">ACCOUNT CONTROL</span><h2>Delete your account</h2><p>Permanently remove your Ninaivora account, entries, and private attachments.</p></div><button className="button danger-button" onClick={() => { setDeleteOpen(true); setDeletePhrase(''); setDeletePassword(''); setDeleteError('') }}>Delete account</button></section>
    <p className="settings-footer-note">Your life is yours. Thanks for letting Ninaivora hold a little of it.</p>

    {deleteOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) setDeleteOpen(false) }}><section className="delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-title"><span className="eyebrow">THIS CANNOT BE UNDONE</span><h2 id="delete-title">Delete your Ninaivora account?</h2><p>Your account and all its records will be permanently removed. Download a backup first if you want to keep a copy.</p><form onSubmit={confirmDelete} className="delete-form"><label className="form-label">Confirm your password<input className="form-control" type="password" autoComplete="current-password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} required /></label><label className="form-label">Type DELETE to continue<input className="form-control" value={deletePhrase} onChange={(event) => setDeletePhrase(event.target.value)} required /></label>{deleteError && <p className="delete-error" role="alert">{deleteError}</p>}<div className="delete-actions"><button type="button" className="button button-quiet" disabled={deleting} onClick={() => setDeleteOpen(false)}>Keep my account</button><button className="button danger-button" disabled={deleting || deletePhrase !== 'DELETE'}>{deleting ? 'Deleting…' : 'Permanently delete'}</button></div></form></section></div>}
  </div>
}
