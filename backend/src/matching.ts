export type Urgency = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export interface Need { id: string; shelterId: string; category: string; required: number; available: number;
  urgency: Urgency; requiredBy?: string; lat?: number; lng?: number; }
export interface Stock { id: string; centreId: string; category: string; available: number; lat?: number; lng?: number; }
export interface Weights { urgency: number; unmet: number; feasibility: number; maxKm: number; speedKmh: number; }
export const DEFAULT_WEIGHTS: Weights = { urgency: 0.5, unmet: 0.3, feasibility: 0.2, maxKm: 50, speedKmh: 25 };
const URGENCY: Record<Urgency, number> = { CRITICAL: 1, HIGH: 0.75, MEDIUM: 0.5, LOW: 0.25 };

export interface Recommendation { needId: string; stockId: string; shelterId: string; centreId: string; category: string;
  quantity: number; score: number; factors: { urgency: number; unmet: number; feasibility: number };
  distanceKm: number | null; explanation: string; }

export function haversineKm(a: [number, number], b: [number, number]): number {
  const r = (d: number) => (d * Math.PI) / 180, R = 6371;
  const dLat = r(b[0] - a[0]), dLng = r(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Deterministic greedy allocation: score every compatible pair, allocate best first, track remaining stock/need. */
export function recommend(needs: Need[], stocks: Stock[], now: Date, w: Weights = DEFAULT_WEIGHTS): Recommendation[] {
  const unmetLeft = new Map<string, number>(), stockLeft = new Map<string, number>();
  for (const n of needs) unmetLeft.set(n.id, Math.max(0, n.required - n.available));
  for (const s of stocks) stockLeft.set(s.id, Math.max(0, Math.floor(s.available)));

  type Cand = Omit<Recommendation, 'quantity'>;
  const cands: Cand[] = [];
  for (const n of needs) {
    const unmet = unmetLeft.get(n.id)!;
    if (unmet <= 0 || n.required <= 0) continue;
    for (const s of stocks) {
      if (s.category !== n.category || stockLeft.get(s.id)! <= 0) continue;
      const hasCoords = [n.lat, n.lng, s.lat, s.lng].every(v => typeof v === 'number');
      const km = hasCoords ? haversineKm([s.lat!, s.lng!], [n.lat!, n.lng!]) : null;
      let feas = km === null ? 0.5 : Math.max(0, 1 - km / w.maxKm);
      let note = km === null ? 'coordinates missing, neutral feasibility 0.5' : `${km.toFixed(1)} km away`;
      if (km !== null && n.requiredBy) {
        const hoursLeft = (Date.parse(n.requiredBy) - now.getTime()) / 36e5;
        if (km / w.speedKmh > hoursLeft) { feas = 0; note += ', cannot arrive before required-by time'; }
      }
      const f = { urgency: URGENCY[n.urgency], unmet: unmet / n.required, feasibility: feas };
      const score = w.urgency * f.urgency + w.unmet * f.unmet + w.feasibility * f.feasibility;
      cands.push({ needId: n.id, stockId: s.id, shelterId: n.shelterId, centreId: s.centreId, category: n.category,
        score: +score.toFixed(4), factors: f, distanceKm: km === null ? null : +km.toFixed(1),
        explanation: `${n.urgency} urgency (${f.urgency}), ${(f.unmet * 100).toFixed(0)}% of need unmet, ${note}. ` +
          `Score is a logistics-prioritisation aid built from these factors, not a measure of deservingness.` });
    }
  }
  cands.sort((a, b) => b.score - a.score || a.needId.localeCompare(b.needId) || a.stockId.localeCompare(b.stockId));
  const out: Recommendation[] = [];
  for (const c of cands) {
    const q = Math.min(unmetLeft.get(c.needId)!, stockLeft.get(c.stockId)!);
    if (q <= 0) continue;
    unmetLeft.set(c.needId, unmetLeft.get(c.needId)! - q);
    stockLeft.set(c.stockId, stockLeft.get(c.stockId)! - q);
    out.push({ ...c, quantity: q });
  }
  return out;
}
