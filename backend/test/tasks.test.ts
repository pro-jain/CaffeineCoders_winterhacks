import { describe, it, expect, beforeEach } from 'vitest';
import { FakeDb } from './fakeDb';
import { reserve, claim, expire, scan, qrToken, cancelDelivery, rerouteDelivery, T } from '../src/tasks';
let db: FakeDb; const NOW = 1_000_000, TTL = 60_000, SECRET = 'test-secret';
const inv = () => db.get(T.inv, 'inv1')!;
beforeEach(() => { db = new FakeDb(); db.seed(T.inv, { pk: 'inv1', available: 10, reserved: 0, pickedUp: 0, delivered: 0 }); });
const res = (q = 4, id = 'd1') => reserve(db, { deliveryId: id, inventoryId: 'inv1', qty: q, shelterId: 's1', centreId: 'c1', now: NOW, ttlMs: TTL });

describe('inventory', () => {
  it('reserves and never goes negative', async () => {
    expect((await res(4)).ok).toBe(true); expect(inv()).toMatchObject({ available: 6, reserved: 4 });
    const r = await res(7, 'd2'); expect(r.ok).toBe(false); expect(inv().available).toBe(6);
    expect(db.get(T.del, 'd2')).toBeUndefined();
  });
  it('reserve is idempotent on deliveryId', async () => {
    await res(4); expect((await res(4)).ok).toBe(false); expect(inv()).toMatchObject({ available: 6, reserved: 4 });
  });
});
describe('concurrent claims', () => {
  it('exactly one of 25 simultaneous volunteers wins', async () => {
    await res(4);
    const results = await Promise.all(Array.from({ length: 25 }, (_, i) => claim(db, 'd1', `vol${i}`, NOW + 1)));
    const wins = results.filter(r => r.ok); const losers = results.filter(r => !r.ok);
    expect(wins).toHaveLength(1); expect(losers).toHaveLength(24);
    expect(losers.every(r => !r.ok && r.code === 'CONFLICT')).toBe(true);
    expect(db.get(T.del, 'd1')!.status).toBe('CLAIMED');
  });
  it('same volunteer retry is idempotent', async () => {
    await res(4); await claim(db, 'd1', 'v1', NOW + 1);
    const again = await claim(db, 'd1', 'v1', NOW + 2); expect(again.ok).toBe(true);
  });
  it('cannot claim after expiry window', async () => {
    await res(4); const r = await claim(db, 'd1', 'v1', NOW + TTL + 1); expect(r.ok).toBe(false);
  });
});
describe('expiry', () => {
  it('restores stock exactly once', async () => {
    await res(4); const later = NOW + TTL + 1;
    expect((await expire(db, 'd1', 'inv1', 4, later)).ok).toBe(true);
    expect(inv()).toMatchObject({ available: 10, reserved: 0 });
    expect((await expire(db, 'd1', 'inv1', 4, later)).ok).toBe(false);
    expect(inv()).toMatchObject({ available: 10, reserved: 0 });
  });
  it('does not expire claimed or unexpired tasks', async () => {
    await res(4); expect((await expire(db, 'd1', 'inv1', 4, NOW + 10)).ok).toBe(false);
    await claim(db, 'd1', 'v1', NOW + 1); expect((await expire(db, 'd1', 'inv1', 4, NOW + TTL + 5)).ok).toBe(false);
    expect(inv()).toMatchObject({ available: 6, reserved: 4 });
  });
});
describe('QR lifecycle', () => {
  const base = (kind: 'PICKUP' | 'DELIVERY', role: string, token = qrToken(SECRET, 'd1', NOW + 999_999)) =>
    scan(db, { kind, deliveryId: 'd1', token, secret: SECRET, role, inventoryId: 'inv1', qty: 4, now: NOW + 5 });

  it('revalidates the shelter allocation at pickup so stale needs cannot pass silently', async () => {
    db.seed(T.req, { pk: 'need-1', required: 10, available: 2, allocated: 4 });
    await res(4); await claim(db, 'd1', 'v1', NOW + 1);
    // A request update racing with pickup changes the values after the initial read.
    db.seed(T.req, { pk: 'need-1', required: 8, available: 6, allocated: 4 });
    const r = await scan(db, { kind: 'PICKUP', deliveryId: 'd1', token: qrToken(SECRET, 'd1', NOW + 999_999), secret: SECRET,
      role: 'COLLECTION_CENTRE', inventoryId: 'inv1', qty: 4, now: NOW + 5, requestId: 'need-1' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('REQUEST_CHANGED');
    expect(inv()).toMatchObject({ available: 6, reserved: 4, pickedUp: 0 });
  });
  it('runs pickup -> delivery and blocks duplicates, wrong roles and bad tokens', async () => {
    await res(4); await claim(db, 'd1', 'v1', NOW + 1);
    expect((await base('PICKUP', 'VOLUNTEER')).ok).toBe(false);
    expect((await base('PICKUP', 'COLLECTION_CENTRE', 'bad')).ok).toBe(false);
    expect((await base('DELIVERY', 'SHELTER')).ok).toBe(false);          // not picked up yet
    expect((await base('PICKUP', 'COLLECTION_CENTRE')).ok).toBe(true);
    expect((await base('PICKUP', 'COLLECTION_CENTRE')).ok).toBe(false);  // duplicate
    expect((await base('DELIVERY', 'SHELTER')).ok).toBe(true);
    expect((await base('DELIVERY', 'SHELTER')).ok).toBe(false);          // duplicate
    expect(inv()).toMatchObject({ available: 6, reserved: 0, pickedUp: 0, delivered: 4 });
  });
});
describe('QR expiry', () => {
  it('rejects an expired token', async () => {
    await res(4); await claim(db, 'd1', 'v1', NOW + 1);
    const r = await scan(db, { kind: 'PICKUP', deliveryId: 'd1', token: qrToken(SECRET, 'd1', NOW + 2), secret: SECRET,
      role: 'COLLECTION_CENTRE', inventoryId: 'inv1', qty: 4, now: NOW + 100 });
    expect(r.ok).toBe(false); expect(!r.ok && r.code).toBe('INVALID_QR');
  });
});

describe('mid-route cancel & reroute', () => {
  it('cancels an OPEN or CLAIMED delivery atomically and restores stock & request allocation', async () => {
    db.seed(T.req, { pk: 'req-a', required: 10, available: 0, allocated: 0 });
    expect((await reserve(db, { deliveryId: 'd1', inventoryId: 'inv1', qty: 4, shelterId: 's1', centreId: 'c1', now: NOW, ttlMs: TTL,
      request: { id: 'req-a', required: 10, available: 0, allocated: 0 } })).ok).toBe(true);
    await claim(db, 'd1', 'v1', NOW + 1);
    expect(inv()).toMatchObject({ available: 6, reserved: 4 });
    expect(db.get(T.req, 'req-a')!.allocated).toBe(4);

    const c = await cancelDelivery(db, { deliveryId: 'd1', status: 'CLAIMED', inventoryId: 'inv1', qty: 4, now: NOW + 2, requestId: 'req-a' });
    expect(c.ok).toBe(true);
    expect(inv()).toMatchObject({ available: 10, reserved: 0 });
    expect(db.get(T.req, 'req-a')!.allocated).toBe(0);
    expect(db.get(T.del, 'd1')!.status).toBe('CANCELLED');
  });

  it('refuses cancelling a PICKED_UP bundle and allows atomic mid-route reroute to another shelter', async () => {
    db.seed(T.req, { pk: 'req-a', required: 10, available: 0, allocated: 0 });
    db.seed(T.req, { pk: 'req-b', required: 10, available: 2, allocated: 0 });
    await reserve(db, { deliveryId: 'd1', inventoryId: 'inv1', qty: 4, shelterId: 's1', centreId: 'c1', now: NOW, ttlMs: TTL,
      request: { id: 'req-a', required: 10, available: 0, allocated: 0 } });
    await claim(db, 'd1', 'v1', NOW + 1);
    const tok = qrToken(SECRET, 'd1', NOW + 999_999);
    expect((await scan(db, { kind: 'PICKUP', deliveryId: 'd1', token: tok, secret: SECRET, role: 'COLLECTION_CENTRE', inventoryId: 'inv1', qty: 4, now: NOW + 2, requestId: 'req-a' })).ok).toBe(true);

    // Cannot cancel once physically picked up
    const badCancel = await cancelDelivery(db, { deliveryId: 'd1', status: 'PICKED_UP', inventoryId: 'inv1', qty: 4, now: NOW + 3, requestId: 'req-a' });
    expect(badCancel.ok).toBe(false);

    // Reroute mid-route from s1/req-a -> s2/req-b
    const rr = await rerouteDelivery(db, {
      deliveryId: 'd1', status: 'PICKED_UP', qty: 4, now: NOW + 4,
      oldShelterId: 's1', oldRequestId: 'req-a',
      targetShelterId: 's2', targetRequest: { id: 'req-b', required: 10, available: 2, allocated: 0 },
    });
    expect(rr.ok).toBe(true);
    expect(db.get(T.del, 'd1')).toMatchObject({ status: 'PICKED_UP', shelterId: 's2', previousShelterId: 's1', requestId: 'req-b' });
    expect(db.get(T.req, 'req-a')!.allocated).toBe(0);
    expect(db.get(T.req, 'req-b')!.allocated).toBe(4);
    expect(inv()).toMatchObject({ available: 6, reserved: 0, pickedUp: 4, delivered: 0 });

    // Delivery scan now credits req-b cleanly
    expect((await scan(db, { kind: 'DELIVERY', deliveryId: 'd1', token: tok, secret: SECRET, role: 'SHELTER', inventoryId: 'inv1', qty: 4, now: NOW + 5, requestId: 'req-b' })).ok).toBe(true);
    expect(db.get(T.req, 'req-b')).toMatchObject({ available: 6, allocated: 0 });
    expect(inv()).toMatchObject({ available: 6, reserved: 0, pickedUp: 0, delivered: 4 });
  });
});
