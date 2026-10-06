import { emptyDashboard, type DashboardData } from '../data/dashboard'

const apiBase = (import.meta.env.VITE_DASHBOARD_API_URL || '/api').replace(/\/$/, '')

export async function fetchDashboard(signal?: AbortSignal): Promise<DashboardData> {
  const response = await fetch(`${apiBase}/dashboard`, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`Dashboard request failed with ${response.status}`)
  return { ...emptyDashboard, ...await response.json() }
}

export async function approveReview(id: string, draft: string): Promise<void> {
  const response = await fetch(`${apiBase}/reviews/${encodeURIComponent(id)}/approve`, { method: 'POST', headers: { 'content-type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ draft }) })
  if (!response.ok) throw new Error(`Review approval failed with ${response.status}`)
}
