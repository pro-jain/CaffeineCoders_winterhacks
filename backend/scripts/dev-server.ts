// LOCAL DEMO ONLY. Maps HTTP to the same Lambda router; identity comes from an x-demo-user header (no real auth).
import http from 'node:http';
import { loadLocalEnv } from './env.js';
import { seedDatabase } from './seed.js';
import { route, makeDb } from '../src/handler.js';

loadLocalEnv();
if (process.env.DEMO_MODE !== '1' || process.env.NODE_ENV === 'production') { console.error('Refusing to start: demo server requires DEMO_MODE=1 and must never run in production.'); process.exit(1); }
if (process.env.AUTO_SEED === '1') await seedDatabase({ createTables: true, onlyIfEmpty: true });
const ROUTES = ['POST /reservations', 'POST /tasks/{id}/claim', 'POST /tasks/{id}/pickup', 'POST /tasks/{id}/deliver', 'POST /tasks/{id}/cancel', 'POST /tasks/{id}/reroute', 'GET /tasks/{id}/qr', 'POST /requests', 'GET /recommendations',
  'POST /donations', 'POST /inventory/{id}/adjust', 'PUT /requests/{id}', 'GET /tasks', 'GET /analytics', 'GET /requests', 'GET /inventory', 'GET /audit', 'POST /entities', 'GET /entities']
  .map(r => { const [m, p] = r.split(' '); return { m, p, re: new RegExp('^' + p.replace('{id}', '([^/]+)') + '$'), id: p.includes('{id}') }; });
const db = makeDb(), secret = process.env.QR_SECRET ?? 'dev-only-secret';
http.createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-headers', 'content-type,x-demo-user'); res.setHeader('access-control-allow-methods', 'GET,POST,PUT,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
  const url = new URL(req.url!, 'http://x'), path = url.pathname.replace(/^\/api/, '');
  const hit = ROUTES.map(r => ({ r, mt: path.match(r.re) })).find(x => x.r.m === req.method && x.mt);
  if (!hit) { res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: false, code: 'NOT_FOUND', message: 'Unknown route' })); return; }
  let body = ''; for await (const c of req) body += c;
  const [role, entity, sub] = String(req.headers['x-demo-user'] ?? '').split(':');
  const claims = role && sub ? { 'custom:role': role, sub, ...(entity ? { 'custom:entityId': entity } : {}) } : undefined;
  const out = await route({ httpMethod: req.method!, resource: hit.r.p, body: body || null, pathParameters: hit.r.id ? { id: hit.mt![1] } : null,
    queryStringParameters: Object.fromEntries(url.searchParams), requestContext: { authorizer: { claims } } }, db, secret).catch(e => ({ statusCode: 500, body: JSON.stringify({ ok: false, code: 'INTERNAL', message: String(e?.message) }) }));
  res.writeHead(out.statusCode, { 'content-type': 'application/json' }).end(out.body);
}).listen(Number(process.env.PORT ?? 8787), () => console.log('WARMTH local API on :' + (process.env.PORT ?? 8787)));
