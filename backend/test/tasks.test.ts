import { describe, it, expect, beforeEach } from 'vitest';
import { FakeDb } from './fakeDb';
import { reserve, claim, expire, scan, qrToken, T } from '../src/tasks';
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
