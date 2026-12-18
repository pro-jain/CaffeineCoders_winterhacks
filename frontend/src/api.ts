export const DEMO = import.meta.env.VITE_DEMO_MODE === '1';
const BASE: string = import.meta.env.VITE_API_URL ?? '/api';
export interface User { role: string; entity?: string; sub: string; name: string }
export class NetErr extends Error {}
let cur: User | null = null;
export const setUser = (u: User | null) => { cur = u; };
export async function api(method: string, path: string, body?: unknown) {
  let r: Response;
  try {
    r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(DEMO && cur ? { 'x-demo-user': `${cur.role}:${cur.entity ?? ''}:${cur.sub}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new NetErr('offline'); }
  const data = (await r.json().catch(() => ({}))) as any;
  return { ok: r.ok, status: r.status, data };
}
// Offline-friendly claims: queued locally, replayed when online. Claims are idempotent server-side, so replay is safe;
// if another volunteer won meanwhile, the server answers 409 and the UI reports the conflict.
const QK = 'warmth.queue';
const getQ = (): string[] => JSON.parse(localStorage.getItem(QK) ?? '[]');
const setQ = (q: string[]) => localStorage.setItem(QK, JSON.stringify(q));
export const queueSize = () => getQ().length;
export async function claimTask(id: string) {
  try { return { queued: false, r: await api('POST', `/tasks/${id}/claim`) }; }
  catch (e) { if (!(e instanceof NetErr)) throw e; const q = getQ(); if (!q.includes(id)) setQ([...q, id]); return { queued: true as const }; }
}
export async function flushQueue() {
  const out: { id: string; ok: boolean; msg: string }[] = [];
  for (const id of getQ()) {
    try { const r = await api('POST', `/tasks/${id}/claim`); out.push({ id, ok: r.ok, msg: r.ok ? 'Claimed' : r.data.message ?? r.data.code }); setQ(getQ().filter(x => x !== id)); }
    catch { break; }
  }
  return out;
}
