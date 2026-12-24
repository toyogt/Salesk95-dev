const proxyPath = '/sales/proxy.php'
const healthPath = '/auth/v1/health'
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]'])

function proxyUrl(url, origin) {
  const auth = url.pathname.startsWith('/auth/v1/')
  const proxy = new URL(proxyPath, origin)
  proxy.searchParams.set('type', auth ? 'auth' : 'rest')
  proxy.searchParams.set('path', url.pathname.slice((auth ? '/auth/v1/' : '/rest/v1/').length))
  url.searchParams.forEach((value, key) => proxy.searchParams.append(key, value))
  return proxy.toString()
}

// Choose a route with a public health check before handing it a user request.
// Never replay a sign-in, refresh token or database mutation on a second route.
export function createSalesTransport({ project, publicKey, origin, request }) {
  const target = new URL(project)
  const local = localHosts.has(new URL(origin).hostname)
  let route = null
  let checking = null

  async function probe(direct) {
    const health = new URL(healthPath, target)
    try {
      const response = await request(direct ? health.href : proxyUrl(health, origin), {
        method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store',
        headers: direct ? { apikey: publicKey } : {},
        signal: AbortSignal.timeout(direct ? 4000 : 6000)
      })
      const data = await response.json().catch(() => null)
      if (response.ok && typeof data?.version === 'string') return 'ready'
      if (response.status === 502 && data?.code === 'SALES_DNS') return 'dns'
      if (response.status === 502 && (data?.code === 'SALES_TRANSPORT' || data?.error === 'Unable to reach the authentication service')) return 'unreachable'
      if (response.status === 500 && !data) return 'unreachable'
      if (response.status === 403 && data?.error === 'Auth endpoint not allowed') return 'legacy'
      return 'rejected'
    } catch {
      return 'unreachable'
    }
  }

  async function selectRoute() {
    if (!local) return 'proxy'
    const result = await probe(false)
    if (result === 'ready' || result === 'legacy') return 'proxy'
    if (result === 'rejected') throw new Error('The Sales connection check failed. Check the local proxy configuration and Supabase service status.')
    if (target.protocol === 'https:' && await probe(true) === 'ready') return 'direct'
    if (result === 'dns') {
      throw new Error('DNS could not reach K95 Sales. Check the network or try a mobile hotspot, then select Retry connection.')
    }
    throw new Error('Cannot reach K95 Sales. Check your internet connection and the local proxy on port 5002, then select Retry connection.')
  }

  function checkConnection(force = false) {
    if (checking) return checking
    if (force) route = null
    if (route) return Promise.resolve(route)
    checking = selectRoute().then(selected => {
      route = selected
      return selected
    }).finally(() => { checking = null })
    return checking
  }

  async function fetchSales(url, options) {
    const parsed = new URL(url)
    if (parsed.origin !== target.origin) throw new Error('Unexpected Sales service URL.')
    if (parsed.pathname.startsWith('/storage/v1/')) return request(parsed.href, options)
    const selected = await checkConnection()
    try {
      const response = selected === 'direct'
        ? await request(parsed.href, { ...options, redirect: 'error', credentials: 'omit' })
        : await request(proxyUrl(parsed, origin), options)
      if (response.status >= 500) route = null
      return response
    } catch (error) {
      if (error.name !== 'AbortError') route = null
      throw error
    }
  }

  return { fetchSales, checkConnection }
}
