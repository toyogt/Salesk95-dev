import express from 'express'
import { existsSync, realpathSync, mkdirSync, readFileSync } from 'node:fs'
import { previewAuth } from './server/preview-auth.mjs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve, sep } from 'node:path'

const dist = fileURLToPath(new URL('./sales2.0/dist/', import.meta.url))
const base = '/sales2.0/'

export function publicSettings(env) {
  if (env.SALES_CONNECTED !== 'yes') return {}
  const url = new URL(env.SUPABASE_URL)
  const key = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || ''
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw Error('Set SUPABASE_URL to the HTTPS project origin.')
  if (!/^sb_publishable_[\w-]+$/.test(key)) {
    const parts = key.split('.')
    if (parts.length !== 3 || JSON.parse(Buffer.from(parts[1], 'base64url').toString()).role !== 'anon')
      throw Error('Configure a public Supabase publishable or anon key only.')
  }
  return { url: url.origin, key }
}

export async function createSite({authFetch} = {}) {
  if (!existsSync(resolve(dist, 'index.html'))) throw Error('Run npm run build before starting the app.')
  const app = express()
  const config = publicSettings(process.env)
  const mode = config.url ? 'connected' : 'preview'
  app.disable('x-powered-by')
  app.use((req,res,next) => {
    res.set({
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Cache-Control': 'no-store',
    })
    next()
  })
  app.get('/healthz', (req,res) => res.json({status:'ok',mode}))
  app.get('/', (req,res) => res.redirect(302,base))
  app.get(base + 'config.js', (req,res) => {
    res.type('js').send('globalThis.K95_SALES_CONFIG = ' + JSON.stringify(config) + ';')
  })

  let operations
  if (mode === 'connected') {
    const dir = process.env.SALES_DATA_DIR
    if (!dir) throw Error('Set SALES_DATA_DIR to a private persistent directory.')
    mkdirSync(dir,{recursive:true, mode:0o700})
    if ((realpathSync(dir)+sep).startsWith(realpathSync(dist)+sep))
      throw Error('SALES_DATA_DIR must be outside the public site.')
    process.env.SUPABASE_URL = config.url
    process.env.SUPABASE_ANON_KEY = config.key
    const {default:proxy} = await import('./server/index.js')
    const {createOperations} = await import('./sales2.0/ops/service.mjs')
    operations = createOperations({dir,allowLocalDemo:false})
    app.use(proxy)
    app.use(operations.middleware)
  } else {
    const auth = previewAuth({authFetch})
    app.use(base+'auth',auth.router)
    app.all(['/sales/proxy.php',base+'operations'], (req,res) =>
      res.status(403).json({error:'Connected services are disabled on this isolated preview.'}))
    // Only the login entry and its static dependencies can load before sign-in.
    const index = readFileSync(resolve(dist,'index.html'),'utf8')
    const publicFiles = new Set(['/','/index.html'])
    for (const [,path] of index.matchAll(/(?:src|href)="\/sales2\.0(\/assets\/[^"]+)"/g)) publicFiles.add(path)
    app.use(base,(req,res,next) => {
      if (publicFiles.has(req.path)) return next()
      if (!/^\/assets\/[\w.-]+$/.test(req.path)) return res.sendStatus(404)
      if (!auth.hasSession(req)) return res.sendStatus(401)
      res.set('Cache-Control','private, no-store')
      next()
    })
  }
  app.use(base,express.static(dist,{
    dotfiles:'deny', redirect:true,
    setHeaders(res,file) {
      if (mode === 'connected' && file.startsWith(resolve(dist,'assets') + sep))
        res.set('Cache-Control','public, max-age=31536000, immutable')
    }
  }))
  app.use((req,res) => res.status(404).type('text').send('Not found'))
  return {app,mode,close:() => operations?.close()}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT')
  process.env.SALES_LOCAL_PROXY = 'http://127.0.0.1:' + port
  const site = await createSite()
  const server = site.app.listen(port, '0.0.0.0', () =>
    console.log('Sales 2.0 ' + site.mode + ' listening on port ' + port))
  server.once('close',site.close)
  for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => server.close())
}
