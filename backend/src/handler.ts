import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DonationBody, registerDonation, AdjustBody, adjustInventory, UpdateRequestBody, updateRequest, listOpenTasks, listActiveTasks, listRequests, listInventory, listMyTasks, auditFor, EntityBody, putEntity, listEntities, analytics } from './ops.js';
import { notify } from './notify.js';
import { getQrSecret } from './secret.js';
import { RequestBody, createRequest, getRecommendations } from './requests.js';
import { Db, T, reserve, claim, scan, qrToken, cancelDelivery, rerouteDelivery, Result } from './tasks.js';

export const makeDb = () => DynamoDBDocumentClient.from(new DynamoDBClient({
  ...(process.env.DYNAMO_ENDPOINT ? { endpoint: process.env.DYNAMO_ENDPOINT } : {}) }));
const ACTIVITY = process.env.ACTIVITY_TABLE ?? 'ActivityLogs';
const log = (level: string, msg: string, extra: object = {}) => console.log(JSON.stringify({ level, msg, ...extra }));

type Role = 'NGO_ADMIN' | 'COLLECTION_CENTRE' | 'SHELTER' | 'VOLUNTEER';
interface Ev { httpMethod: string; resource: string; queryStringParameters?: Record<string, string> | null; body: string | null; pathParameters?: Record<string, string> | null;
  requestContext?: { authorizer?: { claims?: Record<string, string> } } }

const ReserveBody = z.object({ deliveryId: z.string().uuid(), inventoryId: z.string().min(1), qty: z.number().int().positive().max(100000),
  shelterId: z.string().min(1), centreId: z.string().min(1), requestId: z.string().uuid().optional() });
const ScanBody = z.object({ token: z.string().min(10).max(200) });
const CancelBody = z.object({ reason: z.string().max(200).optional() });
const RerouteBody = z.object({ targetShelterId: z.string().min(1).max(100), targetRequestId: z.string().uuid().optional(), reason: z.string().max(200).optional() });

const res = (status: number, body: object) => ({
  statusCode: status,
  headers: {
    'content-type': 'application/json',
    ...(process.env.ALLOWED_ORIGIN ? {
      'access-control-allow-origin': process.env.ALLOWED_ORIGIN,
      'access-control-allow-headers': 'Content-Type,Authorization',
      'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
    } : {}),
  },
  body: JSON.stringify(body),
});
const fromResult = (r: Result<any>, okStatus = 200) => r.ok ? res(okStatus, r) :
  res(r.code === 'FORBIDDEN' ? 403 : r.code === 'CONFLICT' ? 409 : r.code === 'NOT_FOUND' ? 404 : 422, r);

async function audit(db: Db, entityId: string, actor: string, action: string, detail: object = {}) {
  await db.send(new PutCommand({ TableName: ACTIVITY, Item: { pk: entityId, sk: `${new Date().toISOString()}#${randomUUID()}`, actor, action, detail } }));
}

export async function route(ev: Ev, db: Db, secret: string, now = Date.now()) {
  const claims = ev.requestContext?.authorizer?.claims;           // set by the API Gateway Cognito authorizer, never by the client
  const role = claims?.['custom:role'] as Role | undefined, sub = claims?.sub;
  if (!role || !sub) return res(401, { ok: false, code: 'UNAUTHENTICATED', message: 'Sign in required' });
  const allowed: Record<string, Role[]> = {
    'POST /reservations': ['NGO_ADMIN'], 'POST /tasks/{id}/claim': ['VOLUNTEER'],
    'POST /tasks/{id}/pickup': ['COLLECTION_CENTRE'], 'POST /tasks/{id}/deliver': ['SHELTER'], 'GET /tasks/{id}/qr': ['NGO_ADMIN', 'VOLUNTEER'],
    'POST /tasks/{id}/cancel': ['NGO_ADMIN'], 'POST /tasks/{id}/reroute': ['NGO_ADMIN'],
    'POST /requests': ['SHELTER', 'NGO_ADMIN'], 'GET /recommendations': ['NGO_ADMIN'],
    'POST /donations': ['COLLECTION_CENTRE', 'NGO_ADMIN'], 'POST /inventory/{id}/adjust': ['COLLECTION_CENTRE', 'NGO_ADMIN'],
    'PUT /requests/{id}': ['SHELTER', 'NGO_ADMIN'], 'GET /tasks': ['VOLUNTEER', 'NGO_ADMIN'], 'GET /analytics': ['NGO_ADMIN'], 'GET /requests': ['NGO_ADMIN', 'SHELTER'], 'GET /inventory': ['NGO_ADMIN', 'COLLECTION_CENTRE'], 'GET /audit': ['NGO_ADMIN'],
    'POST /entities': ['NGO_ADMIN'], 'GET /entities': ['NGO_ADMIN', 'COLLECTION_CENTRE', 'SHELTER', 'VOLUNTEER'] };
  const key = `${ev.httpMethod} ${ev.resource}`, roles = allowed[key];
  if (!roles) return res(404, { ok: false, code: 'NOT_FOUND', message: 'Unknown route' });
  if (!roles.includes(role)) return res(403, { ok: false, code: 'FORBIDDEN', message: `Role ${role} cannot call ${key}` });

  let body: unknown = {}; try { body = ev.body ? JSON.parse(ev.body) : {}; } catch { return res(400, { ok: false, code: 'BAD_JSON', message: 'Body is not valid JSON' }); }
  const id = ev.pathParameters?.id ?? '';

  const bad = (p: { success: false; error: any }) => res(400, { ok: false, code: 'VALIDATION', issues: p.error.issues });
  const entity = claims?.['custom:entityId'];
  if (key === 'POST /donations') {
    const p = DonationBody.safeParse(body); if (!p.success) return bad(p);
    if (role === 'COLLECTION_CENTRE' && p.data.centreId !== entity) return res(403, { ok: false, code: 'FORBIDDEN', message: 'You can only register donations at your own centre' });
    const r = await registerDonation(db, p.data, now); if (r.ok && !r.replayed) await audit(db, p.data.bundleId, sub, 'DONATION_REGISTERED', { qty: p.data.quantity });
    return fromResult(r, r.ok && r.replayed ? 200 : 201);
  }
  if (key === 'POST /inventory/{id}/adjust') {
    const p = AdjustBody.safeParse(body); if (!p.success) return bad(p);
    const r = await adjustInventory(db, id, p.data.delta, role === 'COLLECTION_CENTRE' ? entity : undefined);
    if (r.ok) await audit(db, id, sub, 'INVENTORY_ADJUSTED', p.data); return fromResult(r);
  }
  if (key === 'PUT /requests/{id}') {
    const p = UpdateRequestBody.safeParse(body); if (!p.success) return bad(p);
    const r = await updateRequest(db, id, p.data, role === 'SHELTER' ? entity : undefined);
    if (r.ok) await audit(db, id, sub, 'REQUEST_UPDATED', p.data); return fromResult(r);
  }
  if (key === 'GET /tasks') {
    const tasks = ev.queryStringParameters?.all === '1' && role === 'NGO_ADMIN'
      ? await listActiveTasks(db)
      : ev.queryStringParameters?.mine ? await listMyTasks(db, sub) : await listOpenTasks(db, now);
    return res(200, { ok: true, tasks });
  }
  if (key === 'GET /requests') return res(200, { ok: true, requests: await listRequests(db, role === 'SHELTER' ? entity : undefined) });
  if (key === 'GET /inventory') return res(200, { ok: true, items: await listInventory(db, role === 'COLLECTION_CENTRE' ? entity : undefined) });
  if (key === 'GET /audit') { const e = ev.queryStringParameters?.entityId; if (!e) return res(400, { ok: false, code: 'VALIDATION', message: 'entityId required' }); return res(200, { ok: true, events: await auditFor(db, e) }); }
  if (key === 'GET /analytics') return res(200, { ok: true, ...(await analytics(db)) });
  if (key === 'POST /entities') { const p = EntityBody.safeParse(body); if (!p.success) return bad(p); return res(201, await putEntity(db, p.data)); }
  if (key === 'GET /entities') {
    const t = ev.queryStringParameters?.type; if (t !== 'CENTRE' && t !== 'SHELTER') return res(400, { ok: false, code: 'VALIDATION', message: 'type must be CENTRE or SHELTER' });
    return res(200, { ok: true, entities: await listEntities(db, t) });
  }
  if (key === 'POST /requests') {
    const p = RequestBody.safeParse(body); if (!p.success) return res(400, { ok: false, code: 'VALIDATION', issues: p.error.issues });
    // A shelter coordinator may only write requests for the shelter bound to their account.
    if (role === 'SHELTER' && p.data.shelterId !== claims?.['custom:entityId']) return res(403, { ok: false, code: 'FORBIDDEN', message: 'You can only submit requests for your own shelter' });
    const r = await createRequest(db, p.data, now); if (r.ok && !r.replayed) await audit(db, p.data.requestId, sub, 'REQUEST_CREATED', { shelterId: p.data.shelterId });
    return fromResult(r, r.ok && r.replayed ? 200 : 201);
  }
  if (key === 'GET /recommendations') return res(200, { ok: true, recommendations: await getRecommendations(db, now) });
  if (key === 'POST /reservations') {
    const p = ReserveBody.safeParse(body); if (!p.success) return res(400, { ok: false, code: 'VALIDATION', issues: p.error.issues });
    let request;
    if (p.data.requestId) {   // bind the reservation to the shelter request so the same need cannot be over-allocated
      const { Item: rq } = await db.send(new GetCommand({ TableName: T.req, Key: { pk: p.data.requestId } }));
      const { Item: iv } = await db.send(new GetCommand({ TableName: T.inv, Key: { pk: p.data.inventoryId } }));
      if (!rq || !iv || rq.shelterId !== p.data.shelterId || iv.category !== rq.category) return res(422, { ok: false, code: 'MISMATCH', message: 'Request, shelter and item category do not match' });
      request = { id: p.data.requestId, required: rq.required, available: rq.available, allocated: rq.allocated ?? 0 };
    }
    const { requestId: _omit, ...rest } = p.data;
    const r = await reserve(db, { ...rest, request, now, ttlMs: Number(process.env.RESERVATION_TTL_MS ?? 900_000) });
    if (!r.ok) { // idempotent replay: same deliveryId with identical parameters returns success
      const { Item } = await db.send(new GetCommand({ TableName: T.del, Key: { pk: p.data.deliveryId } }));
      if (Item && Item.inventoryId === p.data.inventoryId && Item.qty === p.data.qty) return res(200, { ok: true, replayed: true });
      return fromResult(r);
    }
    await audit(db, p.data.deliveryId, sub, 'RESERVED', p.data);
    await notify('New delivery task', `Task ${p.data.deliveryId}: ${p.data.qty} items available for pickup`); return res(201, r);
  }
  if (key === 'POST /tasks/{id}/claim') {
    const r = await claim(db, id, sub, now); if (r.ok) await audit(db, id, sub, 'CLAIMED'); return fromResult(r);
  }
  // Quantity and inventory come from the stored delivery, never from the client.
  const { Item } = await db.send(new GetCommand({ TableName: T.del, Key: { pk: id } }));
  if (!Item) return res(404, { ok: false, code: 'NOT_FOUND', message: 'Task does not exist' });
  if (key === 'GET /tasks/{id}/qr') {
    if (role === 'VOLUNTEER' && Item.volunteerId !== sub) return res(403, { ok: false, code: 'FORBIDDEN', message: 'Not your task' });
    return res(200, { ok: true, token: qrToken(secret, id, now + 86_400_000), expiresInMs: 86_400_000 });
  }
  if (key === 'POST /tasks/{id}/cancel') {
    const p = CancelBody.safeParse(body); if (!p.success) return bad(p);
    const r = await cancelDelivery(db, { deliveryId: id, status: Item.status, inventoryId: Item.inventoryId, qty: Item.qty, now, requestId: Item.requestId, reason: p.data.reason });
    if (r.ok) await audit(db, id, sub, 'CANCELLED', { reason: p.data.reason, shelterId: Item.shelterId, qty: Item.qty });
    return fromResult(r);
  }
  if (key === 'POST /tasks/{id}/reroute') {
    const p = RerouteBody.safeParse(body); if (!p.success) return bad(p);
    let targetRequest;
    if (p.data.targetRequestId) {
      const { Item: trq } = await db.send(new GetCommand({ TableName: T.req, Key: { pk: p.data.targetRequestId } }));
      const { Item: iv } = await db.send(new GetCommand({ TableName: T.inv, Key: { pk: Item.inventoryId } }));
      if (!trq || !iv || trq.status !== 'OPEN' || trq.shelterId !== p.data.targetShelterId || iv.category !== trq.category) {
        return res(422, { ok: false, code: 'MISMATCH', message: 'Target request, shelter, and item category do not match' });
      }
      targetRequest = { id: p.data.targetRequestId, required: trq.required, available: trq.available, allocated: trq.allocated ?? 0 };
    }
    const r = await rerouteDelivery(db, {
      deliveryId: id, status: Item.status, qty: Item.qty, now,
      oldShelterId: Item.shelterId, oldRequestId: Item.requestId,
      targetShelterId: p.data.targetShelterId, targetRequest, reason: p.data.reason,
    });
    if (r.ok) {
      await audit(db, id, sub, 'REROUTED', { fromShelter: Item.shelterId, toShelter: p.data.targetShelterId, targetRequestId: p.data.targetRequestId, reason: p.data.reason });
      await notify('Delivery rerouted mid-route', `Task ${id} (${Item.qty} items) rerouted from ${Item.shelterId} to ${p.data.targetShelterId}`);
    }
    return fromResult(r);
  }
  const p = ScanBody.safeParse(body); if (!p.success) return res(400, { ok: false, code: 'VALIDATION', issues: p.error.issues });
  const kind = key.endsWith('pickup') ? 'PICKUP' : 'DELIVERY';
  if (kind === 'PICKUP' && entity && Item.centreId !== entity) return res(403, { ok: false, code: 'FORBIDDEN', message: 'This pickup belongs to a different collection centre' });
  if (kind === 'DELIVERY' && entity && Item.shelterId !== entity) return res(403, { ok: false, code: 'FORBIDDEN', message: 'This delivery is assigned to a different shelter (it may have been rerouted)' });
  const r = await scan(db, { kind, deliveryId: id, token: p.data.token, secret, role, inventoryId: Item.inventoryId, qty: Item.qty, now, requestId: Item.requestId });
  if (r.ok) await audit(db, id, sub, `${kind}_CONFIRMED`); return fromResult(r);
}

export const handler = async (ev: Ev) => {
  try { return await route(ev, makeDb(), await getQrSecret()); }
  catch (e: any) { log('error', 'unhandled', { err: e?.message }); return res(500, { ok: false, code: 'INTERNAL', message: 'Something went wrong' }); }
};
