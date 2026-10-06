import { createServer } from 'node:http'

const port = Number(process.env.API_PORT || 8787)
const sourceUrl = process.env.DASHBOARD_SOURCE_URL

function sendJson(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' })
  response.end(JSON.stringify(payload))
}

const server = createServer(async (request, response) => {
  if (request.method === 'OPTIONS') {
    response.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'content-type' })
    return response.end()
  }

  if (request.method === 'GET' && request.url === '/api/health') return sendJson(response, 200, { status: 'ok', sourceConfigured: Boolean(sourceUrl) })
  const approvalMatch = request.url?.match(/^\/api\/reviews\/([^/]+)\/approve$/)
  if (request.method === 'POST' && approvalMatch) {
    if (!sourceUrl) return sendJson(response, 503, { error: 'DASHBOARD_SOURCE_URL is not configured' })
    let body = ''
    for await (const chunk of request) body += chunk
    try {
      const upstream = await fetch(`${sourceUrl.replace(/\/$/, '')}/reviews/${approvalMatch[1]}/approve`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body })
      const result = await upstream.text()
      response.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' })
      return response.end(result)
    } catch (error) {
      return sendJson(response, 502, { error: 'Dashboard source unavailable', detail: error instanceof Error ? error.message : 'Unknown error' })
    }
  }
  if (request.method !== 'GET' || request.url !== '/api/dashboard') return sendJson(response, 404, { error: 'Not found' })
  if (!sourceUrl) return sendJson(response, 503, { error: 'DASHBOARD_SOURCE_URL is not configured' })

  try {
    const upstream = await fetch(sourceUrl, { headers: { accept: 'application/json' } })
    const body = await upstream.text()
    response.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' })
    response.end(body)
  } catch (error) {
    sendJson(response, 502, { error: 'Dashboard source unavailable', detail: error instanceof Error ? error.message : 'Unknown error' })
  }
})

server.listen(port, () => console.log(`Dashboard API bridge listening on http://localhost:${port}`))
