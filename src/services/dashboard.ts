import { emptyDashboard, type DashboardData } from '../data/dashboard'

const apiBase = (import.meta.env.VITE_DASHBOARD_API_URL || '/api').replace(/\/$/, '')

export async function fetchDashboard(signal?: AbortSignal): Promise<DashboardData> {
  const response = await fetch(`${apiBase}/dashboard`, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`Dashboard request failed with ${response.status}`)
  return { ...emptyDashboard, ...await response.json() }
}
