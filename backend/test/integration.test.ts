import { createTables } from '../src/schema';
import { describe, it, expect, beforeAll } from 'vitest';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import { route } from '../src/handler';
import { sweep } from '../src/sweeper';
import { qrToken } from '../src/tasks';

const EP = process.env.DYNAMO_ENDPOINT;
describe.skipIf(!EP)('integration (DynamoDB API at DYNAMO_ENDPOINT)', () => {
  const raw = new DynamoDBClient({ endpoint: EP, region: 'us-east-1', credentials: { accessKeyId: 'x', secretAccessKey: 'x' } });
  const db = DynamoDBDocumentClient.from(raw); const SECRET = 's3cret';
  const S = { type: 'S' as const };
  const ev = (method: string, resource: string, role: string, sub: string, id?: string, body?: object) => ({ httpMethod: method, resource,
    body: body ? JSON.stringify(body) : null, pathParameters: id ? { id } : null, requestContext: { authorizer: { claims: { 'custom:role': role, sub } } } });
  const get = async (t: string, pk: string) => (await db.send(new GetCommand({ TableName: t, Key: { pk } }))).Item!;
  const uid = () => crypto.randomUUID();

  beforeAll(async () => { await createTables(raw); });
  const seedInv = (pk: string, available: number) => db.send(new PutCommand({ TableName: 'Inventory', Item: { pk, available, reserved: 0, pickedUp: 0, delivered: 0 } }));
  const reserveBody = (d: string, inv: string, qty: number) => ({ deliveryId: d, inventoryId: inv, qty, shelterId: 's1', centreId: 'c1' });

  it('role checks happen on the backend', async () => {
    expect((await route(ev('POST', '/reservations', 'VOLUNTEER', 'u1', undefined, reserveBody(uid(), 'i', 1)), db, SECRET)).statusCode).toBe(403);
    expect((await route({ ...ev('POST', '/reservations', 'NGO_ADMIN', 'u'), requestContext: {} }, db, SECRET)).statusCode).toBe(401);
  });
  it('reservation is validated, atomic, never negative, and replay-safe', async () => {
    await seedInv('invA', 10); const d = uid();
    expect((await route(ev('POST', '/reservations', 'NGO_ADMIN', 'a', undefined, reserveBody(d, 'invA', 4)), db, SECRET)).statusCode).toBe(201);
    expect((await route(ev('POST', '/reservations', 'NGO_ADMIN', 'a', undefined, reserveBody(d, 'invA', 4)), db, SECRET)).statusCode).toBe(200); // replay
    expect((await route(ev('POST', '/reservations', 'NGO_ADMIN', 'a', undefined, reserveBody(uid(), 'invA', 7)), db, SECRET)).statusCode).toBe(422);
    expect((await route(ev('POST', '/reservations', 'NGO_ADMIN', 'a', undefined, { qty: -1 }), db, SECRET)).statusCode).toBe(400);
    expect(await get('Inventory', 'invA')).toMatchObject({ available: 6, reserved: 4 });
  });
  it('25 simultaneous volunteers: exactly one claim succeeds', async () => {
    await seedInv('invB', 10); const d = uid();
    await route(ev('POST', '/reservations', 'NGO_ADMIN', 'a', undefined, reserveBody(d, 'invB', 4)), db, SECRET);
    const out = await Promise.all(Array.from({ length: 25 }, (_, i) => route(ev('POST', '/tasks/{id}/claim', 'VOLUNTEER', `vol${i}`, d), db, SECRET)));
    const codes = out.map(o => o.statusCode);
    expect(codes.filter(c => c === 200)).toHaveLength(1); expect(codes.filter(c => c === 409)).toHaveLength(24);
  });
  it('full lifecycle with signed QR; duplicate scans and bad tokens rejected', async () => {
    await seedInv('invC', 10); const d = uid(); const tok = qrToken(SECRET, d);
    await route(ev('POST', '/reservations', 'NGO_ADMIN', 'a', undefined, reserveBody(d, 'invC', 3)), db, SECRET);
    await route(ev('POST', '/tasks/{id}/claim', 'VOLUNTEER', 'v1', d), db, SECRET);
    const pick = (t: string, role = 'COLLECTION_CENTRE') => route(ev('POST', '/tasks/{id}/pickup', role, 'c', d, { token: t }), db, SECRET);
    const drop = (t: string) => route(ev('POST', '/tasks/{id}/deliver', 'SHELTER', 's', d, { token: t }), db, SECRET);
    expect((await pick('1.forgedtokenvalue')).statusCode).toBe(422);
    expect((await pick(tok, 'VOLUNTEER')).statusCode).toBe(403);
    expect((await pick(tok)).statusCode).toBe(200); expect((await pick(tok)).statusCode).toBe(422);
    expect((await drop(tok)).statusCode).toBe(200); expect((await drop(tok)).statusCode).toBe(422);
    expect(await get('Inventory', 'invC')).toMatchObject({ available: 7, reserved: 0, pickedUp: 0, delivered: 3 });
  });
  it('sweeper restores stock for expired reservations exactly once (via GSI query)', async () => {
    await seedInv('invD', 10); const d = uid();
    await route(ev('POST', '/reservations', 'NGO_ADMIN', 'a', undefined, reserveBody(d, 'invD', 5)), db, SECRET, Date.now() - 3_600_000);
    expect(await get('Inventory', 'invD')).toMatchObject({ available: 5, reserved: 5 });
    const first = await sweep(db); expect(first.restored).toBeGreaterThanOrEqual(1);
    expect(await get('Inventory', 'invD')).toMatchObject({ available: 10, reserved: 0 });
    await sweep(db); expect(await get('Inventory', 'invD')).toMatchObject({ available: 10, reserved: 0 });
    expect((await get('Deliveries', d)).status).toBe('EXPIRED');
  });

  it('end to end: shelter request -> recommendation -> reserve -> claim -> pickup -> delivery -> stock', async () => {
    const evE = (m: string, r: string, role: string, sub: string, entity?: string, id?: string, body?: object) => ({ httpMethod: m, resource: r, body: body ? JSON.stringify(body) : null,
      pathParameters: id ? { id } : null, requestContext: { authorizer: { claims: { 'custom:role': role, sub, ...(entity ? { 'custom:entityId': entity } : {}) } } } });
    await db.send(new PutCommand({ TableName: 'Inventory', Item: { pk: 'invE', category: 'JACKET', centreId: 'c1', available: 30, reserved: 0, pickedUp: 0, delivered: 0, lat: 23.03, lng: 72.58 } }));
    const rq = { requestId: uid(), shelterId: 'shelterE', category: 'JACKET', required: 20, available: 5, urgency: 'CRITICAL', peopleSupported: 40, lat: 23.04, lng: 72.57 };
    expect((await route(evE('POST', '/requests', 'SHELTER', 'sh', 'otherShelter', undefined, rq), db, SECRET)).statusCode).toBe(403);
    expect((await route(evE('POST', '/requests', 'SHELTER', 'sh', 'shelterE', undefined, { ...rq, available: 99 }), db, SECRET)).statusCode).toBe(400);
    expect((await route(evE('POST', '/requests', 'SHELTER', 'sh', 'shelterE', undefined, rq), db, SECRET)).statusCode).toBe(201);
    expect((await route(evE('POST', '/requests', 'SHELTER', 'sh', 'shelterE', undefined, rq), db, SECRET)).statusCode).toBe(200); // replay
    expect((await route(evE('GET', '/recommendations', 'VOLUNTEER', 'v'), db, SECRET)).statusCode).toBe(403);
    const rec = JSON.parse((await route(evE('GET', '/recommendations', 'NGO_ADMIN', 'a'), db, SECRET)).body).recommendations.find((r: any) => r.shelterId === 'shelterE');
    expect(rec).toMatchObject({ stockId: 'invE', quantity: 15, centreId: 'c1' }); expect(rec.explanation).toContain('CRITICAL');
    const d = uid();
    expect((await route(evE('POST', '/reservations', 'NGO_ADMIN', 'a', undefined, undefined, { deliveryId: d, inventoryId: rec.stockId, qty: rec.quantity, shelterId: rec.shelterId, centreId: rec.centreId }), db, SECRET)).statusCode).toBe(201);
    expect((await route(evE('POST', '/tasks/{id}/claim', 'VOLUNTEER', 'v1', undefined, d), db, SECRET)).statusCode).toBe(200);
    const tok = JSON.parse((await route(evE('GET', '/tasks/{id}/qr', 'VOLUNTEER', 'v1', undefined, d), db, SECRET)).body).token;
    expect((await route(evE('POST', '/tasks/{id}/pickup', 'COLLECTION_CENTRE', 'c', undefined, d, { token: tok }), db, SECRET)).statusCode).toBe(200);
    expect((await route(evE('POST', '/tasks/{id}/deliver', 'SHELTER', 'sh', 'shelterE', d, { token: tok }), db, SECRET)).statusCode).toBe(200);
    expect(await get('Inventory', 'invE')).toMatchObject({ available: 15, reserved: 0, pickedUp: 0, delivered: 15 });
  });

  describe('remaining APIs', () => {
    const e2 = (m: string, r: string, role: string, entity?: string, id?: string, body?: object, q?: Record<string, string>) => ({ httpMethod: m, resource: r, body: body ? JSON.stringify(body) : null,
      pathParameters: id ? { id } : null, queryStringParameters: q ?? null, requestContext: { authorizer: { claims: { 'custom:role': role, sub: 'u-' + role, ...(entity ? { 'custom:entityId': entity } : {}) } } } });
    const call = async (...a: Parameters<typeof e2>) => { const r = await route(e2(...a), db, SECRET); return { status: r.statusCode, body: JSON.parse(r.body) }; };
    it('donation registration is centre-scoped, validated and idempotent; adjustments never go negative', async () => {
      const b = uid(), d = { bundleId: b, centreId: 'cX', category: 'SWEATER', quantity: 20, condition: 'GOOD' };
      expect((await call('POST', '/donations', 'COLLECTION_CENTRE', 'otherCentre', undefined, d)).status).toBe(403);
      expect((await call('POST', '/donations', 'COLLECTION_CENTRE', 'cX', undefined, { ...d, quantity: 0 })).status).toBe(400);
      expect((await call('POST', '/donations', 'COLLECTION_CENTRE', 'cX', undefined, d)).status).toBe(201);
      expect((await call('POST', '/donations', 'COLLECTION_CENTRE', 'cX', undefined, d)).status).toBe(200);
      expect((await call('POST', '/inventory/{id}/adjust', 'COLLECTION_CENTRE', 'cX', b, { delta: -5, reason: 'damaged' })).status).toBe(200);
      expect((await call('POST', '/inventory/{id}/adjust', 'COLLECTION_CENTRE', 'cX', b, { delta: -999, reason: 'x' })).status).toBe(422);
      expect((await call('POST', '/inventory/{id}/adjust', 'COLLECTION_CENTRE', 'otherCentre', b, { delta: 1, reason: 'x' })).status).toBe(422);
      expect(await get('Inventory', b)).toMatchObject({ available: 15, initialQuantity: 20 });
    });
    it('shelter can update only its own request; invalid updates rejected', async () => {
      const rq = { requestId: uid(), shelterId: 'shU', category: 'OTHER', required: 10, available: 2, urgency: 'LOW', peopleSupported: 5 };
      await call('POST', '/requests', 'SHELTER', 'shU', undefined, rq);
      expect((await call('PUT', '/requests/{id}', 'SHELTER', 'someoneElse', rq.requestId, { urgency: 'CRITICAL' })).status).toBe(404);
      expect((await call('PUT', '/requests/{id}', 'SHELTER', 'shU', rq.requestId, { available: 50 })).status).toBe(422);
      expect((await call('PUT', '/requests/{id}', 'SHELTER', 'shU', rq.requestId, {})).status).toBe(400);
      expect((await call('PUT', '/requests/{id}', 'SHELTER', 'shU', rq.requestId, { urgency: 'CRITICAL', available: 4 })).status).toBe(200);
      expect(await get('Requests', rq.requestId)).toMatchObject({ urgency: 'CRITICAL', urgencyRank: 4, available: 4 });
    });
    it('tasks list, entities and analytics work and separate confirmed from in-progress', async () => {
      await db.send(new PutCommand({ TableName: 'Inventory', Item: { pk: 'invT', category: 'BLANKET', centreId: 'c1', available: 9, initialQuantity: 9, reserved: 0, pickedUp: 0, delivered: 0 } }));
      const d = uid(); await call('POST', '/reservations', 'NGO_ADMIN', undefined, undefined, { deliveryId: d, inventoryId: 'invT', qty: 3, shelterId: 's', centreId: 'c1' });
      expect((await call('GET', '/tasks', 'VOLUNTEER')).body.tasks.some((t: any) => t.taskId === d)).toBe(true);
      expect((await call('GET', '/analytics', 'VOLUNTEER')).status).toBe(403);
      expect((await call('POST', '/entities', 'NGO_ADMIN', undefined, undefined, { type: 'SHELTER', id: 'demo-1', name: 'DEMO Shelter', demo: true, lat: 23.05, lng: 72.6 })).status).toBe(201);
      expect((await call('GET', '/entities', 'VOLUNTEER', undefined, undefined, undefined, { type: 'SHELTER' })).body.entities[0]).toMatchObject({ id: 'demo-1' });
      const a = (await call('GET', '/analytics', 'NGO_ADMIN')).body;
      expect(a.source).toBe('live'); expect(a.confirmed.items).toBeGreaterThanOrEqual(15); expect(a.allocated.reservedUnclaimed).toBeGreaterThanOrEqual(3);
      expect(typeof a.avgRequestToDeliveryMs).toBe('number');
    });
  });

  it('allocation is bound to the request: no over-allocation, recommendations shrink, delivery updates the shelter', async () => {
    const e3 = (m: string, r: string, role: string, entity?: string, id?: string, body?: object, qs?: Record<string, string>, sub = 'u-' + role) => ({ httpMethod: m, resource: r, body: body ? JSON.stringify(body) : null,
      pathParameters: id ? { id } : null, queryStringParameters: qs ?? null, requestContext: { authorizer: { claims: { 'custom:role': role, sub, ...(entity ? { 'custom:entityId': entity } : {}) } } } });
    const c3 = async (...a: Parameters<typeof e3>) => { const r = await route(e3(...a), db, SECRET); return { status: r.statusCode, body: JSON.parse(r.body) }; };
    await db.send(new PutCommand({ TableName: 'Inventory', Item: { pk: 'invA3', category: 'OTHER', centreId: 'cA3', available: 50, initialQuantity: 50, reserved: 0, pickedUp: 0, delivered: 0 } }));
    const rid = uid(); await c3('POST', '/requests', 'SHELTER', 'shA3', undefined, { requestId: rid, shelterId: 'shA3', category: 'OTHER', required: 10, available: 0, urgency: 'HIGH', peopleSupported: 3 });
    const base = { inventoryId: 'invA3', shelterId: 'shA3', centreId: 'cA3', requestId: rid };
    const d1 = uid(), d2 = uid(), d3 = uid();
    expect((await c3('POST', '/reservations', 'NGO_ADMIN', undefined, undefined, { ...base, deliveryId: d1, qty: 6 })).status).toBe(201);
    expect((await c3('POST', '/reservations', 'NGO_ADMIN', undefined, undefined, { ...base, deliveryId: d2, qty: 6 })).status).toBe(422);   // only 4 still needed
    const rec = (await c3('GET', '/recommendations', 'NGO_ADMIN')).body.recommendations.find((r: any) => r.needId === rid);
    expect(rec.quantity).toBe(4);
    expect((await c3('POST', '/reservations', 'NGO_ADMIN', undefined, undefined, { ...base, deliveryId: d3, qty: 4 })).status).toBe(201);
    expect(await get('Requests', rid)).toMatchObject({ allocated: 10, available: 0 });
    // new lists
    expect((await c3('GET', '/requests', 'SHELTER', 'shA3')).body.requests.every((r: any) => r.shelterId === 'shA3')).toBe(true);
    expect((await c3('GET', '/requests', 'VOLUNTEER')).status).toBe(403);
    expect((await c3('GET', '/inventory', 'COLLECTION_CENTRE', 'cA3')).body.items.every((i: any) => i.centreId === 'cA3')).toBe(true);
    // claim + deliver d1 -> shelter available rises, allocation falls; "mine" and audit work
    await c3('POST', '/tasks/{id}/claim', 'VOLUNTEER', undefined, d1, undefined, undefined, 'volA3');
    expect((await c3('GET', '/tasks', 'VOLUNTEER', undefined, undefined, undefined, { mine: '1' }, 'volA3')).body.tasks.map((t: any) => t.taskId)).toContain(d1);
    const tok = (await c3('GET', '/tasks/{id}/qr', 'VOLUNTEER', undefined, d1, undefined, undefined, 'volA3')).body.token;
    await c3('POST', '/tasks/{id}/pickup', 'COLLECTION_CENTRE', 'cA3', d1, { token: tok });
    expect((await c3('POST', '/tasks/{id}/deliver', 'SHELTER', 'shA3', d1, { token: tok })).status).toBe(200);
    expect(await get('Requests', rid)).toMatchObject({ available: 6, allocated: 4 });
    expect((await c3('GET', '/audit', 'NGO_ADMIN', undefined, undefined, undefined, { entityId: d1 })).body.events.length).toBeGreaterThanOrEqual(4);
  });
});
