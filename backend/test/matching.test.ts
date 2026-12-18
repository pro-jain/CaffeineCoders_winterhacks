import { describe, it, expect } from 'vitest';
import { recommend, Need, Stock } from '../src/matching';
const now = new Date('2026-12-18T10:00:00Z');
const need = (o: Partial<Need>): Need => ({ id: 'n1', shelterId: 's1', category: 'BLANKET', required: 50, available: 10, urgency: 'HIGH', ...o });
const stock = (o: Partial<Stock>): Stock => ({ id: 'k1', centreId: 'c1', category: 'BLANKET', available: 100, ...o });

describe('matching', () => {
  it('never allocates more than stock or unmet need', () => {
    const r = recommend([need({})], [stock({ available: 25 })], now);
    expect(r).toHaveLength(1); expect(r[0].quantity).toBe(25);
    const r2 = recommend([need({})], [stock({ available: 500 })], now);
    expect(r2[0].quantity).toBe(40);
  });
  it('never double-allocates the same stock', () => {
    const r = recommend([need({ id: 'a', urgency: 'CRITICAL' }), need({ id: 'b', shelterId: 's2' })], [stock({ available: 60 })], now);
    expect(r.reduce((s, x) => s + x.quantity, 0)).toBeLessThanOrEqual(60);
    expect(r[0].needId).toBe('a');
  });
  it('matches categories only and skips fulfilled needs', () => {
    expect(recommend([need({ category: 'JACKET' })], [stock({})], now)).toHaveLength(0);
    expect(recommend([need({ available: 50 })], [stock({})], now)).toHaveLength(0);
  });
  it('prefers closer centre and explains missing coordinates', () => {
    const n = need({ lat: 23.03, lng: 72.58 });
    const r = recommend([n], [stock({ id: 'far', lat: 23.5, lng: 72.9, available: 40 }), stock({ id: 'near', lat: 23.04, lng: 72.57, available: 40 })], now);
    expect(r[0].stockId).toBe('near');
    expect(recommend([need({})], [stock({})], now)[0].explanation).toContain('coordinates missing');
  });
  it('zeroes feasibility if it cannot arrive in time', () => {
    const r = recommend([need({ lat: 23, lng: 72, requiredBy: '2026-12-18T10:30:00Z' })], [stock({ lat: 23.4, lng: 72, available: 10 })], now);
    expect(r[0].factors.feasibility).toBe(0);
  });
  it('is deterministic', () => {
    const a = recommend([need({})], [stock({})], now), b = recommend([need({})], [stock({})], now);
    expect(a).toEqual(b);
  });
});
