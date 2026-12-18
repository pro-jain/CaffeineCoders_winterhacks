import { PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { Db, Result } from './tasks.js';
import { Need, Stock, recommend } from './matching.js';
export const REQ = process.env.REQUESTS_TABLE ?? 'Requests';
const INV = process.env.INVENTORY_TABLE ?? 'Inventory';
export const CATEGORIES = ['BLANKET', 'JACKET', 'SWEATER', 'OTHER'] as const;
const URG = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
const RANK = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
export const RequestBody = z.object({
  requestId: z.string().uuid(), shelterId: z.string().min(1).max(100), category: z.enum(CATEGORIES),
  required: z.number().int().positive().max(100000), available: z.number().int().min(0).max(100000),
  urgency: z.enum(URG), peopleSupported: z.number().int().min(0).max(100000),
  requiredBy: z.string().datetime().optional(), lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(),
}).refine(r => r.available <= r.required, { message: 'available cannot exceed required', path: ['available'] });
export type RequestInput = z.infer<typeof RequestBody>;

/** Idempotent create: a retry with the same requestId returns success without overwriting. */
export async function createRequest(db: Db, r: RequestInput, now: number): Promise<Result<{ replayed?: boolean }>> {
  try {
    await db.send(new PutCommand({ TableName: REQ, ConditionExpression: 'attribute_not_exists(pk)',
      Item: { pk: r.requestId, status: 'OPEN', urgencyRank: RANK[r.urgency], allocated: 0, createdAt: now, ...r } }));
    return { ok: true };
  } catch (e: any) {
    if (e?.name === 'ConditionalCheckFailedException') return { ok: true, replayed: true };
    throw e;
  }
}
/** Reads via GSIs only — no table scans. */
export async function loadInputs(db: Db) {
  const { Items: reqs = [] } = await db.send(new QueryCommand({ TableName: REQ, IndexName: 'byStatus',
    KeyConditionExpression: '#s = :o', ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':o': 'OPEN' }, Limit: 500 }));
  const needs: Need[] = reqs.map((i: any) => ({ id: i.pk, shelterId: i.shelterId, category: i.category, required: i.required, available: i.available + (i.allocated ?? 0),
    urgency: i.urgency, requiredBy: i.requiredBy, lat: i.lat, lng: i.lng }));
  const stocks: Stock[] = [];
  for (const c of CATEGORIES) {
    const { Items = [] } = await db.send(new QueryCommand({ TableName: INV, IndexName: 'byCategory',
      KeyConditionExpression: 'category = :c AND available > :z', ExpressionAttributeValues: { ':c': c, ':z': 0 }, Limit: 500 }));
    for (const i of Items) stocks.push({ id: i.pk, centreId: i.centreId, category: i.category, available: i.available, lat: i.lat, lng: i.lng });
  }
  return { needs, stocks };
}
export async function getRecommendations(db: Db, now: number) {
  const { needs, stocks } = await loadInputs(db);
  return recommend(needs, stocks, new Date(now));
}
