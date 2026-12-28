import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const res = await fetch(import.meta.env.VITE_API_BASE_URL + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
  })
  if (!res.ok) {
    const payload = await res.json().catch(() => null) as { detail?: unknown; message?: string } | null
    const detail = payload?.detail
    const message = Array.isArray(detail)
      ? detail.map((item) => {
          const issue = item as { loc?: unknown[]; msg?: string }
          const field = issue.loc?.filter((part) => part !== 'body').join('.')
          return field ? `${field}: ${issue.msg ?? 'Invalid value'}` : issue.msg ?? 'Invalid value'
        }).join('; ')
      : typeof detail === 'string' ? detail : payload?.message
    throw new Error(message || `Request failed (${res.status})`)
  }
  return res.json()
}
