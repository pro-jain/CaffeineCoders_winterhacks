import { UpdateCommand, GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface Db { send(cmd: any): Promise<any> }
export const T = { inv: process.env.INVENTORY_TABLE ?? 'Inventory', del: process.env.DELIVERIES_TABLE ?? 'Deliveries', req: process.env.REQUESTS_TABLE ?? 'Requests' };
export type Result<T = {}> = ({ ok: true } & T) | { ok: false; code: string; message: string };
const fail = (code: string, message: string) => ({ ok: false as const, code, message });
const isCondFail = (e: any) => e?.name === 'ConditionalCheckFailedException' ||
  (e?.name === 'TransactionCanceledException' && (e.CancellationReasons ?? []).some((r: any) => r?.Code === 'ConditionalCheckFailed'));

const sig = (secret: string, id: string, exp: number) => createHmac('sha256', secret).update(`${id}.${exp}`).digest('hex').slice(0, 32);
/** Token format: `<expiryMs>.<hmac(deliveryId.expiryMs)>`. Default validity 24h. */
export const qrToken = (secret: string, deliveryId: string, exp = Date.now() + 86_400_000) => `${exp}.${sig(secret, deliveryId, exp)}`;
const tokenOk = (secret: string, id: string, tok: string, now: number) => {
  const [e, h] = String(tok ?? '').split('.'); const exp = Number(e);
  if (!h || !Number.isFinite(exp) || exp < now) return false;
  const a = Buffer.from(sig(secret, id, exp)), b = Buffer.from(h);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Reserve stock + create OPEN task atomically. Idempotent on deliveryId. */
export async function reserve(db: Db, p: { deliveryId: string; inventoryId: string; qty: number; shelterId: string;
  centreId: string; now: number; ttlMs: number; request?: { id: string; required: number; available: number; allocated: number } }): Promise<Result> {
  if (!Number.isInteger(p.qty) || p.qty <= 0) return fail('INVALID_QTY', 'Quantity must be a positive integer');
  const rq = p.request;
  if (rq && p.qty > rq.required - rq.available - rq.allocated) return fail('OVER_ALLOCATION', 'Quantity exceeds what the shelter still needs');
  const reqItem = rq ? [{ Update: { TableName: T.req, Key: { pk: rq.id }, UpdateExpression: 'SET allocated = allocated + :q',
    ConditionExpression: 'required = :r AND available = :a AND allocated = :al', ExpressionAttributeValues: { ':q': p.qty, ':r': rq.required, ':a': rq.available, ':al': rq.allocated } } }] : [];
  try {
    await db.send(new TransactWriteCommand({ TransactItems: [
      { Update: { TableName: T.inv, Key: { pk: p.inventoryId },
        UpdateExpression: 'SET available = available - :q, reserved = reserved + :q',
        ConditionExpression: 'available >= :q',
        ExpressionAttributeValues: { ':q': p.qty } } },
      { Put: { TableName: T.del, ConditionExpression: 'attribute_not_exists(pk)',
        Item: { pk: p.deliveryId, status: 'OPEN', inventoryId: p.inventoryId, qty: p.qty, shelterId: p.shelterId,
          centreId: p.centreId, expiresAt: p.now + p.ttlMs, createdAt: p.now, ...(rq ? { requestId: rq.id } : {}) } } },
      ...reqItem,
    ] }));
    return { ok: true };
  } catch (e) {
    if (isCondFail(e)) return fail('INSUFFICIENT_STOCK_OR_DUPLICATE', 'Not enough available stock, the request was just allocated by someone else, or this reservation already exists');
    throw e;
  }
}

/** Atomic claim: only one volunteer can move OPEN -> CLAIMED. Same volunteer retrying is idempotent. */
export async function claim(db: Db, deliveryId: string, volunteerId: string, now: number): Promise<Result<{ idempotent?: boolean }>> {
  try {
    await db.send(new UpdateCommand({ TableName: T.del, Key: { pk: deliveryId },
      UpdateExpression: 'SET #s = :claimed, volunteerId = :v, claimedAt = :t',
      ConditionExpression: '#s = :open AND expiresAt >= :t',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: { ':claimed': 'CLAIMED', ':open': 'OPEN', ':v': volunteerId, ':t': now } }));
    return { ok: true };
  } catch (e) {
    if (!isCondFail(e)) throw e;
    const { Item } = await db.send(new GetCommand({ TableName: T.del, Key: { pk: deliveryId } }));
    if (!Item) return fail('NOT_FOUND', 'Task does not exist');
    if (Item.volunteerId === volunteerId && Item.status !== 'OPEN') return { ok: true, idempotent: true };
    return fail('CONFLICT', Item.status === 'OPEN' ? 'This reservation has expired' : 'Another volunteer has already claimed this task');
  }
}

/** Release unclaimed, expired reservation and restore stock atomically (runs once per task). */
export async function expire(db: Db, deliveryId: string, inventoryId: string, qty: number, now: number, requestId?: string): Promise<Result> {
  try {
    await db.send(new TransactWriteCommand({ TransactItems: [
      { Update: { TableName: T.del, Key: { pk: deliveryId }, UpdateExpression: 'SET #s = :x',
        ConditionExpression: '#s = :open AND expiresAt <= :t', ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':x': 'EXPIRED', ':open': 'OPEN', ':t': now } } },
      { Update: { TableName: T.inv, Key: { pk: inventoryId },
        UpdateExpression: 'SET available = available + :q, reserved = reserved - :q',
        ConditionExpression: 'reserved >= :q', ExpressionAttributeValues: { ':q': qty } } },
      ...(requestId ? [{ Update: { TableName: T.req, Key: { pk: requestId }, UpdateExpression: 'SET allocated = allocated - :q',
        ConditionExpression: 'allocated >= :q', ExpressionAttributeValues: { ':q': qty } } }] : []),
    ] }));
    return { ok: true };
  } catch (e) {
    if (isCondFail(e)) return fail('NOT_EXPIRABLE', 'Task is not open and expired (already handled)');
    throw e;
  }
}

/** QR scan: pickup (centre staff, CLAIMED->PICKED_UP) or delivery (shelter, PICKED_UP->DELIVERED). */
export async function scan(db: Db, p: { kind: 'PICKUP' | 'DELIVERY'; deliveryId: string; token: string; secret: string;
  role: string; inventoryId: string; qty: number; now: number; requestId?: string }): Promise<Result> {
  const rule = p.kind === 'PICKUP'
    ? { role: 'COLLECTION_CENTRE', from: 'CLAIMED', to: 'PICKED_UP', invFrom: 'reserved', invTo: 'pickedUp', ts: 'pickedUpAt' }
    : { role: 'SHELTER', from: 'PICKED_UP', to: 'DELIVERED', invFrom: 'pickedUp', invTo: 'delivered', ts: 'deliveredAt' };
  if (p.role !== rule.role) return fail('FORBIDDEN', `Only ${rule.role} may confirm ${p.kind.toLowerCase()}`);
  if (!tokenOk(p.secret, p.deliveryId, p.token, p.now)) return fail('INVALID_QR', 'QR token is invalid or expired');
  let requestGuard: any[] = [];
  if (p.kind === 'PICKUP' && p.requestId) {
    const { Item: rq } = await db.send(new GetCommand({ TableName: T.req, Key: { pk: p.requestId } }));
    if (!rq || (rq.allocated ?? 0) < p.qty || rq.available + (rq.allocated ?? 0) > rq.required)
      return fail('REQUEST_CHANGED', 'Shelter need changed. Ask the coordinator to review this delivery before pickup.');
    requestGuard = [{ ConditionCheck: { TableName: T.req, Key: { pk: p.requestId },
      ConditionExpression: 'required = :r AND available = :a AND allocated = :al AND allocated >= :q',
      ExpressionAttributeValues: { ':r': rq.required, ':a': rq.available, ':al': rq.allocated ?? 0, ':q': p.qty } } }];
  }
  try {
    await db.send(new TransactWriteCommand({ TransactItems: [
      { Update: { TableName: T.del, Key: { pk: p.deliveryId }, UpdateExpression: `SET #s = :to, ${rule.ts} = :t`,
        ConditionExpression: '#s = :from', ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':to': rule.to, ':from': rule.from, ':t': p.now } } },
      { Update: { TableName: T.inv, Key: { pk: p.inventoryId },
        UpdateExpression: `SET ${rule.invFrom} = ${rule.invFrom} - :q, ${rule.invTo} = ${rule.invTo} + :q`,
        ConditionExpression: `${rule.invFrom} >= :q`, ExpressionAttributeValues: { ':q': p.qty } } },
      ...(p.kind === 'DELIVERY' && p.requestId ? [{ Update: { TableName: T.req, Key: { pk: p.requestId }, UpdateExpression: 'SET available = available + :q, allocated = allocated - :q',
        ConditionExpression: 'allocated >= :q', ExpressionAttributeValues: { ':q': p.qty } } }] : []),
      ...requestGuard,
    ] }));
    return { ok: true };
  } catch (e) {
    if (isCondFail(e)) return fail(p.kind === 'PICKUP' && p.requestId ? 'REQUEST_CHANGED_OR_INVALID_STATE' : 'INVALID_STATE', p.kind === 'PICKUP' && p.requestId ? 'The delivery state or shelter need changed during verification. Refresh with the coordinator before continuing.' : `Delivery is not in ${rule.from} state (duplicate scan?)`);
    throw e;
  }
}

/** Cancel an OPEN or CLAIMED delivery atomically and restore reserved stock + shelter allocation. */
export async function cancelDelivery(db: Db, p: { deliveryId: string; status: string; inventoryId: string; qty: number; now: number; requestId?: string; reason?: string }): Promise<Result> {
  if (p.status !== 'OPEN' && p.status !== 'CLAIMED') {
    return fail('INVALID_STATE', p.status === 'PICKED_UP'
      ? 'This bundle is already picked up. Reroute it to another shelter instead of cancelling.'
      : `Cannot cancel a delivery in ${p.status} state.`);
  }
  try {
    await db.send(new TransactWriteCommand({ TransactItems: [
      { Update: { TableName: T.del, Key: { pk: p.deliveryId },
        UpdateExpression: 'SET #s = :cancelled, cancelledAt = :t, cancelReason = :reason',
        ConditionExpression: '#s = :from',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':cancelled': 'CANCELLED', ':from': p.status, ':t': p.now, ':reason': p.reason ?? 'Cancelled by coordinator' } } },
      { Update: { TableName: T.inv, Key: { pk: p.inventoryId },
        UpdateExpression: 'SET available = available + :q, reserved = reserved - :q',
        ConditionExpression: 'reserved >= :q',
        ExpressionAttributeValues: { ':q': p.qty } } },
      ...(p.requestId ? [{ Update: { TableName: T.req, Key: { pk: p.requestId },
        UpdateExpression: 'SET allocated = allocated - :q',
        ConditionExpression: 'allocated >= :q',
        ExpressionAttributeValues: { ':q': p.qty } } }] : []),
    ] }));
    return { ok: true };
  } catch (e) {
    if (isCondFail(e)) return fail('CONFLICT', 'Delivery status or stock changed while cancelling. Refresh and try again.');
    throw e;
  }
}

/** Reroute an OPEN, CLAIMED, or PICKED_UP (mid-route) delivery atomically to a new shelter / request. */
export async function rerouteDelivery(db: Db, p: {
  deliveryId: string; status: string; qty: number; now: number;
  oldShelterId: string; oldRequestId?: string;
  targetShelterId: string; targetRequest?: { id: string; required: number; available: number; allocated: number };
  reason?: string;
}): Promise<Result> {
  if (!['OPEN', 'CLAIMED', 'PICKED_UP'].includes(p.status)) {
    return fail('INVALID_STATE', `Cannot reroute a delivery in ${p.status} state.`);
  }
  if (p.targetShelterId === p.oldShelterId && (p.targetRequest?.id ?? undefined) === p.oldRequestId) {
    return fail('VALIDATION', 'Delivery is already assigned to that shelter and request.');
  }
  const trq = p.targetRequest;
  if (trq && p.qty > trq.required - trq.available - trq.allocated) {
    return fail('OVER_ALLOCATION', 'Delivery quantity exceeds the target shelter request unmet need.');
  }
  const sameRequest = Boolean(p.oldRequestId && trq && p.oldRequestId === trq.id);
  const delUpdateExpr = trq
    ? 'SET shelterId = :ns, previousShelterId = :os, requestId = :nr, reroutedAt = :t, rerouteReason = :reason'
    : 'SET shelterId = :ns, previousShelterId = :os, reroutedAt = :t, rerouteReason = :reason REMOVE requestId';
  const delVals: Record<string, any> = {
    ':st': p.status, ':os': p.oldShelterId, ':ns': p.targetShelterId,
    ':t': p.now, ':reason': p.reason ?? 'Shelter need changed mid-route',
    ...(trq ? { ':nr': trq.id } : {}),
  };
  const reqItems: any[] = [];
  if (p.oldRequestId && !sameRequest) {
    reqItems.push({ Update: { TableName: T.req, Key: { pk: p.oldRequestId },
      UpdateExpression: 'SET allocated = allocated - :q',
      ConditionExpression: 'allocated >= :q',
      ExpressionAttributeValues: { ':q': p.qty } } });
  }
  if (trq && !sameRequest) {
    reqItems.push({ Update: { TableName: T.req, Key: { pk: trq.id },
      UpdateExpression: 'SET allocated = allocated + :q',
      ConditionExpression: 'required = :r AND available = :a AND allocated = :al',
      ExpressionAttributeValues: { ':q': p.qty, ':r': trq.required, ':a': trq.available, ':al': trq.allocated } } });
  }
  try {
    await db.send(new TransactWriteCommand({ TransactItems: [
      { Update: { TableName: T.del, Key: { pk: p.deliveryId },
        UpdateExpression: delUpdateExpr,
        ConditionExpression: '#s = :st AND shelterId = :os',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: delVals } },
      ...reqItems,
    ] }));
    return { ok: true };
  } catch (e) {
    if (isCondFail(e)) return fail('CONFLICT', 'Delivery status or shelter allocation changed concurrently. Refresh and retry.');
    throw e;
  }
}
