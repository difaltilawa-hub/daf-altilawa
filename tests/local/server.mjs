// Local test harness: static files + mock Supabase auth + proxy to PostgREST
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import jwt from 'jsonwebtoken'; import pg from 'pg';
const ROOT = process.argv[2]; const SECRET = 'test-secret-test-secret-test-secret-123456';
const db = new pg.Pool({ host: '127.0.0.1', port: 54329, user: 'postgres', database: 'dt' });
const pw = new Map(); // email -> password (test only)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml' };
const body = req => new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => r(b ? JSON.parse(b) : {})); });
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(obj)); };
const session = u => { const now = Math.floor(Date.now() / 1000); const tok = jwt.sign({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp: now + 3600 }, SECRET);
  const user = { id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  return { access_token: tok, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r-' + u.id, user }; };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/auth/v1')) {
    const p = url.pathname.slice(8);
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }); return res.end(); }
    if (p === '/signup') { const b = await body(req); const r = await db.query('insert into auth.users(email) values ($1) returning id, email', [b.email]); pw.set(b.email, b.password); return send(res, 200, session(r.rows[0])); }
    if (p === '/token') {
      const b = await body(req);
      if (url.searchParams.get('grant_type') === 'refresh_token') { const id = b.refresh_token.slice(2); const r = await db.query('select id,email from auth.users where id=$1', [id]); return send(res, 200, session(r.rows[0])); }
      const r = await db.query('select id, email from auth.users where email=$1', [b.email]);
      if (!r.rows[0] || pw.get(b.email) !== b.password) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', msg: 'Invalid login credentials' });
      return send(res, 200, session(r.rows[0]));
    }
    if (p === '/user') { const t = (req.headers.authorization || '').slice(7); try { const c = jwt.verify(t, SECRET); return send(res, 200, session({ id: c.sub, email: c.email }).user); } catch { return send(res, 401, { msg: 'bad jwt' }); } }
    if (p === '/logout') { res.writeHead(204); return res.end(); }
    return send(res, 404, { msg: 'not mocked ' + p });
  }
  if (url.pathname.startsWith('/rest/v1')) {
    const target = 'http://127.0.0.1:3001' + req.url.slice(8);
    const chunks = []; for await (const c of req) chunks.push(c);
    const headers = { ...req.headers }; delete headers.host;
    const r = await fetch(target, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
    const h = {}; r.headers.forEach((v, k) => { if (!['content-encoding', 'transfer-encoding', 'content-length'].includes(k)) h[k] = v; });
    res.writeHead(r.status, h); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let f = path.join(ROOT, decodeURIComponent(url.pathname)); if (f.endsWith('/')) f += 'index.html';
  if (url.pathname === '/js/config.js') { res.writeHead(200, { 'content-type': MIME['.js'] }); return res.end(`export const SUPABASE_URL='http://localhost:8080'; export const SUPABASE_ANON_KEY='${jwt.sign({ role: 'anon' }, SECRET)}';`); }
  fs.readFile(f, (err, data) => { if (err) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(data); });
}).listen(8080, () => console.log('harness on 8080'));
