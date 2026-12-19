import { PutCommand, GetCommand, UpdateCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { Db, T, Result } from './tasks.js';
import { CATEGORIES, REQ } from './requests.js';
const INV = T.inv, ENT = process.env.ENTITIES_TABLE ?? 'Entities';
const ccf = (e: any) => e?.name === 'ConditionalCheckFailedException';
const fail = (code: string, message: string) => ({ ok: false as const, code, message });
const geo = { lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() };

export const DonationBody = z.object({ bundleId: z.string().uuid(), centreId: z.string().min(1).max(100), category: z.enum(CATEGORIES),
  quantity: z.number().int().positive().max(100000), condition: z.enum(['NEW', 'GOOD', 'FAIR']), notes: z.string().max(500).optional(), ...geo });
export async function registerDonation(db: Db, d: z.infer<typeof DonationBody>, now: number): Promise<Result<{ replayed?: boolean }>> {
  try {
    await db.send(new PutCommand({ TableName: INV, ConditionExpression: 'attribute_not_exists(pk)',
      Item: { pk: d.bundleId, category: d.category, centreId: d.centreId, available: d.quantity, initialQuantity: d.quantity, reserved: 0, pickedUp: 0,
        delivered: 0, condition: d.condition, notes: d.notes, lat: d.lat, lng: d.lng, createdAt: now } }));
    return { ok: true };
  } catch (e) { if (ccf(e)) return { ok: true, replayed: true }; throw e; }
}

export const AdjustBody = z.object({ delta: z.number().int().refine(n => n !== 0, 'delta must be non-zero').refine(n => Math.abs(n) <= 100000), reason: z.string().min(1).max(200) });
/** Atomic adjust; stock can never go negative. centreScope restricts a centre manager to their own items. */
export async function adjustInventory(db: Db, id: string, delta: number, centreScope?: string): Promise<Result> {
  try {
    await db.send(new UpdateCommand({ TableName: INV, Key: { pk: id }, UpdateExpression: 'SET available = available + :d',
      ConditionExpression: 'attribute_exists(pk) AND available >= :need' + (centreScope ? ' AND centreId = :c' : ''),
      ExpressionAttributeValues: { ':d': delta, ':need': delta < 0 ? -delta : 0, ...(centreScope ? { ':c': centreScope } : {}) } }));
    return { ok: true };
  } catch (e) { if (ccf(e)) return fail('REJECTED', 'Item missing, not at your centre, or adjustment would make stock negative'); throw e; }
}

export const UpdateRequestBody = z.object({ required: z.number().int().positive().max(100000).optional(), available: z.number().int().min(0).max(100000).optional(),
  urgency: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).optional(), requiredBy: z.string().datetime().optional() })
  .refine(o => Object.keys(o).length > 0, 'Provide at least one field to update');
const RANK = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
export async function updateRequest(db: Db, id: string, u: z.infer<typeof UpdateRequestBody>, shelterScope?: string): Promise<Result> {
  const { Item } = await db.send(new GetCommand({ TableName: REQ, Key: { pk: id } }));
  if (!Item || (shelterScope && Item.shelterId !== shelterScope)) return fail('NOT_FOUND', 'Request not found');
  const next = { ...Item, ...u };
  if (next.available + (Item.allocated ?? 0) > next.required) return fail('VALIDATION', 'available cannot exceed required');
  const allocatedNow = Item.allocated ?? 0;
  const set: string[] = [], vals: any = { ':r0': Item.required, ':a0': Item.available, ':al0': allocatedNow }, names: any = {};
  for (const [k, v] of Object.entries(u)) { set.push(`#${k} = :${k}`); names[`#${k}`] = k; vals[`:${k}`] = v; }
  if (u.urgency) { set.push('urgencyRank = :rk'); vals[':rk'] = RANK[u.urgency]; }
  try {   // optimistic concurrency: fail if someone changed required/available since we read
    await db.send(new UpdateCommand({ TableName: REQ, Key: { pk: id }, UpdateExpression: 'SET ' + set.join(', '),
      ConditionExpression: 'required = :r0 AND available = :a0 AND allocated = :al0', ExpressionAttributeNames: names, ExpressionAttributeValues: vals }));
    return { ok: true };
  } catch (e) { if (ccf(e)) return fail('CONFLICT', 'Request or in-transit allocation changed; reload and retry'); throw e; }
}

export async function listOpenTasks(db: Db, now: number) {
  const { Items = [] } = await db.send(new QueryCommand({ TableName: T.del, IndexName: 'byStatus', Limit: 100,
    KeyConditionExpression: '#s = :o AND expiresAt > :t', ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':o': 'OPEN', ':t': now } }));
  return Items.map((i: any) => ({ taskId: i.pk, inventoryId: i.inventoryId, centreId: i.centreId, shelterId: i.shelterId, qty: i.qty, expiresAt: i.expiresAt }));
}

export const EntityBody = z.object({ type: z.enum(['CENTRE', 'SHELTER']), id: z.string().min(1).max(100), name: z.string().min(1).max(120), city: z.string().max(80).optional(), demo: z.boolean().optional(), ...geo });
export async function putEntity(db: Db, e: z.infer<typeof EntityBody>) {
  await db.send(new PutCommand({ TableName: ENT, Item: { pk: `${e.type}#${e.id}`, ...e } })); return { ok: true as const };
}
export async function listEntities(db: Db, type: 'CENTRE' | 'SHELTER') {
  const { Items = [] } = await db.send(new QueryCommand({ TableName: ENT, IndexName: 'byType', KeyConditionExpression: '#t = :t', ExpressionAttributeNames: { '#t': 'type' }, ExpressionAttributeValues: { ':t': type }, Limit: 200 }));
  return Items;
}

/** Live analytics from index queries. "confirmed" = shelter-verified deliveries; "inProgress" = reserved/claimed/picked up. */
export async function analytics(db: Db) {
  const byStatus = async (status: string) => (await db.send(new QueryCommand({ TableName: T.del, IndexName: 'byStatus', Limit: 1000,
    KeyConditionExpression: '#s = :s', ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':s': status } }))).Items ?? [];
  const sum = (xs: any[], f: string) => xs.reduce((a, x) => a + (x[f] ?? 0), 0);
  const [open, claimed, picked, delivered, expired] = await Promise.all(['OPEN', 'CLAIMED', 'PICKED_UP', 'DELIVERED', 'EXPIRED'].map(byStatus));
  let available = 0, collected = 0; const byCategory: Record<string, any> = {};
  for (const c of CATEGORIES) {
    const items = (await db.send(new QueryCommand({ TableName: INV, IndexName: 'byCategory', KeyConditionExpression: 'category = :c AND available >= :z', Limit: 1000,
      ExpressionAttributeValues: { ':c': c, ':z': 0 } }))).Items ?? [];
    byCategory[c] = { available: sum(items, 'available'), delivered: sum(items, 'delivered'), collected: sum(items, 'initialQuantity') };
    available += byCategory[c].available; collected += byCategory[c].collected;
  }
  const reqs = (await db.send(new QueryCommand({ TableName: REQ, IndexName: 'byStatus', Limit: 1000, KeyConditionExpression: '#s = :o',
    ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':o': 'OPEN' } }))).Items ?? [];
  const times = delivered.filter((d: any) => d.deliveredAt && d.createdAt).map((d: any) => d.deliveredAt - d.createdAt);
  return { source: 'live', generatedAt: Date.now(), collectedItems: collected, availableItems: available,
    allocated: { reservedUnclaimed: sum(open, 'qty'), inProgress: sum(claimed, 'qty') + sum(picked, 'qty') },
    confirmed: { deliveries: delivered.length, items: sum(delivered, 'qty') },
    expiredReservations: expired.length, openRequests: reqs.length, criticalOpenRequests: reqs.filter((r: any) => r.urgency === 'CRITICAL').length,
    unmetItems: reqs.reduce((a: number, r: any) => a + Math.max(0, r.required - r.available), 0),
    avgRequestToDeliveryMs: times.length ? Math.round(times.reduce((a: number, b: number) => a + b, 0) / times.length) : null, byCategory,
    note: 'Item counts come from recorded inventory and deliveries. Shelter-reported "available" quantities are self-reported.' };
}

const ACT = process.env.ACTIVITY_TABLE ?? 'ActivityLogs';
const q = async (db: Db, params: any): Promise<any[]> => (await db.send(new QueryCommand(params))).Items ?? [];
export async function listRequests(db: Db, shelterScope?: string) {
  const items = await q(db, { TableName: REQ, IndexName: 'byStatus', Limit: 500, KeyConditionExpression: '#s = :o', ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':o': 'OPEN' } });
  return items.filter((i: any) => !shelterScope || i.shelterId === shelterScope).map((i: any) => ({ ...i, id: i.pk }));
}
export async function listInventory(db: Db, centreScope?: string) {
  const out: any[] = [];
  for (const c of CATEGORIES) out.push(...await q(db, { TableName: INV, IndexName: 'byCategory', Limit: 500, KeyConditionExpression: 'category = :c AND available >= :z', ExpressionAttributeValues: { ':c': c, ':z': 0 } }));
  return out.filter(i => !centreScope || i.centreId === centreScope).map(i => ({ ...i, id: i.pk }));
}
export async function listMyTasks(db: Db, volunteerId: string) {
  const out: any[] = [];
  for (const st of ['CLAIMED', 'PICKED_UP']) out.push(...await q(db, { TableName: T.del, IndexName: 'byStatus', Limit: 500, KeyConditionExpression: '#s = :s', ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':s': st } }));
  return out.filter(i => i.volunteerId === volunteerId).map(i => ({ taskId: i.pk, status: i.status, qty: i.qty, centreId: i.centreId, shelterId: i.shelterId, reroutedAt: i.reroutedAt, previousShelterId: i.previousShelterId }));
}
export async function listActiveTasks(db: Db) {
  const out: any[] = [];
  for (const st of ['PICKED_UP', 'CLAIMED', 'OPEN']) {
    out.push(...await q(db, { TableName: T.del, IndexName: 'byStatus', Limit: 500, KeyConditionExpression: '#s = :s', ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':s': st } }));
  }
  return out.map(i => ({
    taskId: i.pk, status: i.status, inventoryId: i.inventoryId, centreId: i.centreId, shelterId: i.shelterId,
    requestId: i.requestId, volunteerId: i.volunteerId, qty: i.qty, expiresAt: i.expiresAt,
    createdAt: i.createdAt, claimedAt: i.claimedAt, pickedUpAt: i.pickedUpAt,
    reroutedAt: i.reroutedAt, previousShelterId: i.previousShelterId,
  }));
}
export async function auditFor(db: Db, entityId: string) {
  return q(db, { TableName: ACT, Limit: 100, ScanIndexForward: false, KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': entityId } });
}
