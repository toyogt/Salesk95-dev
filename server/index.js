if (require.main === module) require('dotenv').config();
const express = require('express');
const { lookup } = require('node:dns/promises');

const app = express();
const PORT = process.env.PORT || 5002;
const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || '';

const allowedMethods = new Set(['GET', 'POST', 'PATCH', 'PUT', 'DELETE']);
const allowedAuthPaths = new Set(['token', 'signup', 'recover', 'verify', 'resend', 'otp', 'logout', 'user', 'reauthenticate']);
const allowedTables = new Set([
  'access_manager', 'activity_log', 'attendance_records', 'calendar',
  'distributor_inventory', 'distributor_stock_requests', 'distributors',
  'holidays', 'inventory_transactions', 'non_buyers', 'order_items', 'orders', 'outlets',
  'products', 'sales_targets', 'salesperson_beat_rules', 'users', 'visit_products', 'visits'
]);
const allowedFunctions = new Set(['check_inventory', 'mark_own_draft_order_delivered']);

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// Local equivalent of proxy.php. Production continues to execute proxy.php in PHP.
app.all('/sales/proxy.php', express.raw({ type: '*/*', limit: '5mb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');

  if (!supabaseUrl || !supabaseAnonKey) {
    return res.status(500).json({ error: 'Local Supabase configuration is missing' });
  }

  const type = typeof req.query.type === 'string' ? req.query.type : '';
  const apiPath = typeof req.query.path === 'string' ? req.query.path.replace(/^\/+/, '') : '';
  const basePath = type === 'auth'
    ? '/auth/v1/'
    : type === 'rest'
      ? '/rest/v1/'
      : type === 'storage'
        ? '/storage/v1/'
        : '';

  if (!allowedMethods.has(req.method) || !basePath) {
    return res.status(405).json({ error: 'Unsupported proxy request' });
  }
  if (!apiPath || apiPath.length > 300 || apiPath.includes('..') || !/^[A-Za-z0-9._~!$&'()*+,;=:@%/-]+$/.test(apiPath)) {
    return res.status(400).json({ error: 'Invalid API path' });
  }

  const healthCheck = type === 'auth' && apiPath === 'health' && req.method === 'GET';
  if (type === 'auth') {
    if (!healthCheck && !allowedAuthPaths.has(apiPath.split('/', 1)[0])) {
      return res.status(403).json({ error: 'Auth endpoint not allowed' });
    }
  } else if (type === 'rest') {
    const parts = apiPath.split('/');
    if (parts[0] !== 'rpc' && !allowedTables.has(parts[0])) {
      return res.status(403).json({ error: 'Database resource not allowed' });
    }
    if (parts[0] === 'rpc' && !allowedFunctions.has(parts[1] || '')) {
      return res.status(403).json({ error: 'Database function not allowed' });
    }
  } else if (!/^object\/(?:public\/)?(?:profile-photos|attendance-photos)(?:\/|$)/.test(apiPath)) {
    return res.status(403).json({ error: 'Storage resource not allowed' });
  }

  const target = new URL(`${supabaseUrl}${basePath}${apiPath}`);
  for (const [name, value] of Object.entries(req.query)) {
    if (name === 'type' || name === 'path') continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item === 'string') target.searchParams.append(name, item);
    }
  }

  // Publishable keys go in apikey. Only JWTs are valid bearer credentials.
  const authorization = !healthCheck && typeof req.headers.authorization === 'string'
    ? req.headers.authorization
    : '';
  let contentType = req.headers['content-type'] || 'application/json';
  if (type === 'rest' && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && /^text\/plain/i.test(contentType)) {
    contentType = 'application/json';
  }
  const headers = {
    apikey: supabaseAnonKey,
    accept: 'application/json',
    'content-type': contentType,
    prefer: req.headers.prefer || 'return=representation'
  };
  if (authorization && !authorization.startsWith('Bearer sb_')) headers.authorization = authorization;
  else if (!supabaseAnonKey.startsWith('sb_')) headers.authorization = `Bearer ${supabaseAnonKey}`;
  if (req.headers.range) headers.range = req.headers.range;
  if (req.headers['x-upsert']) headers['x-upsert'] = req.headers['x-upsert'];
  if (req.headers['cache-control']) headers['cache-control'] = req.headers['cache-control'];

  try {
    const upstream = await fetch(target, {
      method: req.method,
      redirect: 'error',
      headers,
      body: ['GET', 'HEAD'].includes(req.method) || !req.body?.length ? undefined : req.body,
      signal: AbortSignal.timeout(healthCheck ? 4000 : 30000)
    });

    for (const name of ['content-type', 'content-range', 'preference-applied']) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    return res.status(upstream.status).send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    const reason = error.cause?.code || error.name;
    console.error('Supabase proxy transport error:', type, reason);
    if (healthCheck) {
      const addresses = await lookup(target.hostname, { all: true }).catch(() => []);
      if (!addresses.length || addresses.every(r => /^192\.0\.2\./.test(r.address))) {
        return res.status(502).json({ code: 'SALES_DNS', error: 'Local DNS could not resolve the Sales service to a reachable address.' });
      }
    }
    const service = type === 'auth' ? 'authentication' : type === 'rest' ? 'sales data' : 'file storage';
    return res.status(502).json({ code: 'SALES_TRANSPORT', error: 'Unable to reach the ' + service + ' service' });
  }
});

module.exports = app;
if (require.main === module) {
  app.get('/', (req, res) => res.redirect('http://localhost:5180/sales2.0/'));
  app.listen(PORT, '127.0.0.1', error => {
    if (error) {
      console.error('Local proxy server failed to start:', error.message);
      process.exitCode = 1;
      return;
    }
    console.log(`Sales proxy listening on port ${PORT}. Open http://localhost:5180/sales2.0/`);
  });
}
