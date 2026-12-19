import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend } from 'recharts';
import { api, claimTask, flushQueue, queueSize, User } from './api';
import { t } from './i18n';

export const toast = (m: string, bad = false) => window.dispatchEvent(new CustomEvent('toast', { detail: { m, bad } }));
async function act(method: string, path: string, body: unknown, ok: string, after?: () => void) {
  try { const r = await api(method, path, body); if (r.ok) { toast(ok); after?.(); } else toast(r.data.message ?? r.data.issues?.[0]?.message ?? r.data.code ?? `Error ${r.status}`, true); return r; }
  catch { toast('You appear to be offline. Try again when connected.', true); }
}
function useLoad<T = any>(path: string | null) {
  const [st, setSt] = useState<{ data?: T; err?: string; loading: boolean }>({ loading: !!path });
  const load = useCallback(async () => {
    if (!path) { setSt({ loading: false }); return; }
    setSt(s => ({ ...s, loading: true }));
    try { const r = await api('GET', path); setSt(r.ok ? { data: r.data, loading: false } : { err: r.data.message ?? r.data.code ?? `Error ${r.status}`, loading: false }); }
    catch { setSt({ err: 'Cannot reach the server. Check your connection.', loading: false }); }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { ...st, reload: load };
}
const Status = ({ s, children }: { s: { loading: boolean; err?: string }; children: () => ReactNode }) =>
  s.loading ? (
    <div className="skeleton-stack" aria-busy="true" aria-label={t('Loading…')}>
      <div className="skeleton-grid">
        <div className="skeleton-card" />
        <div className="skeleton-card" />
        <div className="skeleton-card" />
        <div className="skeleton-card" />
      </div>
      <div className="skeleton-card wide" />
    </div>
  ) : s.err ? <p className="err" role="alert">{s.err}</p> : <>{children()}</>;
const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
const URG = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'], CATS = ['BLANKET', 'JACKET', 'SWEATER', 'OTHER'];

function Weather() {
  const [w, setW] = useState<any>(null), [err, setErr] = useState(false);
  useEffect(() => {
    const c = new AbortController(); const id = setTimeout(() => c.abort(), 6000);
    fetch('https://api.open-meteo.com/v1/forecast?latitude=23.02&longitude=72.57&current=temperature_2m&timezone=auto', { signal: c.signal })
      .then(r => r.json()).then(j => setW(j.current)).catch(() => setErr(true)).finally(() => clearTimeout(id));
    return () => c.abort();
  }, []);
  if (err) return <div className="card muted">Weather unavailable right now (Open-Meteo could not be reached). Priorities use verified shelter needs only.</div>;
  if (!w) return <div className="card muted">Loading weather…</div>;
  return <div className="card"><b>Weather, Ahmedabad area: {w.temperature_2m} °C</b>{w.temperature_2m <= 10 && <span className="pill warn">Severe cold</span>}
    <br /><small className="muted">Source: Open-Meteo · observed {w.time}. An extra signal only; it never replaces verified shelter needs.</small></div>;
}

export function Overview() {
  const a = useLoad<any>('/analytics');
  return <section><Status s={a}>{() => { const d = a.data;
    const chart = Object.entries(d.byCategory).map(([k, v]: any) => ({ category: k, Collected: v.collected, Available: v.available, Delivered: v.delivered }));
    const cards: [string, ReactNode, string?][] = [['Items collected', d.collectedItems], ['Available in stock', d.availableItems], ['Reserved, not yet claimed', d.allocated.reservedUnclaimed],
      ['In progress (claimed / picked up)', d.allocated.inProgress], ['Confirmed delivered', d.confirmed.items, 'ok'], ['Open requests', d.openRequests], ['Critical open requests', d.criticalOpenRequests, 'bad'],
      ['Unmet items', d.unmetItems], ['Avg request→delivery', d.avgRequestToDeliveryMs == null ? 'no data yet' : `${Math.round(d.avgRequestToDeliveryMs / 60000)} min`]];
    return <>
      <p className="muted">Live network counts. Confirmed figures reflect shelter QR verification; other figures are in progress or self-reported.</p>
      <div className="grid">{cards.map(([k, v, c]) => <div className={`stat ${c ?? ''}`} key={k}><div className="n tnum">{v}</div><div>{k}</div></div>)}</div>
      <Weather />
      <div className="card"><h3>Fulfilment by item type</h3><div style={{ height: 260 }}><ResponsiveContainer><BarChart data={chart}><XAxis dataKey="category" /><YAxis allowDecimals={false} /><Tooltip /><Legend />
        <Bar dataKey="Collected" fill="#8db9f0" /><Bar dataKey="Available" fill="#f5b69e" /><Bar dataKey="Delivered" fill="#2c6e58" /></BarChart></ResponsiveContainer></div></div></>; }}</Status></section>;
}

export function Recs() {
  const r = useLoad<any>('/recommendations'); const [hidden, setHidden] = useState<string[]>([]); const [qty, setQty] = useState<Record<string, number>>({}); const [busyId, setBusyId] = useState<string | null>(null);
  const key = (x: any) => x.needId + x.stockId;
  const accept = async (x: any) => {
    const k = key(x); setBusyId(k);
    try { await act('POST', '/reservations', { deliveryId: crypto.randomUUID(), inventoryId: x.stockId, qty: Math.min(x.quantity, Math.max(1, qty[k] ?? x.quantity)), shelterId: x.shelterId, centreId: x.centreId, requestId: x.needId }, 'Delivery task created for volunteers', r.reload); }
    finally { setBusyId(null); }
  };
  return <section><p className="muted">Suggestions help coordinators decide. Adjust the quantity, accept to reserve stock, or dismiss.</p>
    <Status s={r}>{() => { const list = (r.data.recommendations as any[]).filter(x => !hidden.includes(key(x)));
      return list.length === 0 ? <Empty>No open matches. Either all needs are covered or no suitable stock exists.</Empty> : <>{list.map(x => { const k = key(x); const isBusy = busyId === k; return <div className="card" key={k}>
        <b>{x.category}</b> · {x.shelterId} ← {x.centreId} <span className="pill mono tnum">score {x.score}</span>{x.distanceKm != null && <span className="pill mono tnum">{x.distanceKm} km</span>}
        <p>{x.explanation}</p><small className="muted tnum">urgency {x.factors.urgency} · unmet {Math.round(x.factors.unmet * 100)}% · feasibility {x.factors.feasibility}</small>
        <div className="row"><label>Qty <input type="number" min={1} max={x.quantity} value={qty[k] ?? x.quantity} onChange={e => setQty({ ...qty, [k]: Number(e.target.value) })} /></label>
          <button disabled={isBusy} onClick={() => accept(x)}>{isBusy && <span className="spinner" aria-hidden="true" />}{isBusy ? 'Reserving…' : t('Accept')}</button>
          <button className="ghost" disabled={isBusy} onClick={() => setHidden([...hidden, k])}>{t('Reject')}</button></div></div>; })}</>; }}</Status></section>;
}

export function EmergencyPage() {
  const q = useLoad<any>('/requests'), r = useLoad<any>('/recommendations');
  return <section><Status s={q}>{() => <Status s={r}>{() => {
    const covered = new Map<string, number>(); for (const x of r.data.recommendations) covered.set(x.needId, (covered.get(x.needId) ?? 0) + x.quantity);
    const crit = (q.data.requests as any[]).filter(x => ['CRITICAL', 'HIGH'].includes(x.urgency)).sort((a, b) => b.urgencyRank - a.urgencyRank);
    return crit.length === 0 ? <Empty>No critical or high-urgency requests right now.</Empty> : <>{crit.map(x => { const unmet = x.required - x.available - (x.allocated ?? 0), cov = covered.get(x.id) ?? 0;
      return <div className={`card ${x.urgency === 'CRITICAL' ? 'crit' : ''}`} key={x.id}><b>{x.urgency}</b> · {x.shelterId} needs {x.category}: {unmet} still unallocated of {x.required} ({x.peopleSupported} people)
        <p>{unmet <= 0 ? 'Fully allocated; awaiting delivery.' : cov >= unmet ? `Available stock can cover this (${cov} suggested). See Matches.` : cov > 0 ? `Only ${cov} of ${unmet} can be covered from current stock.` : 'No matching stock right now. This request cannot be fulfilled until more is donated.'}</p></div>; })}</>; }}</Status>}</Status></section>;
}

export function Requests({ user }: { user: User }) {
  const q = useLoad<any>('/requests'); const [f, setF] = useState<any>({ category: 'BLANKET', required: 20, available: 0, urgency: 'MEDIUM', peopleSupported: 10, shelterId: user.entity ?? '' });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const submit = (e: React.FormEvent) => { e.preventDefault(); act('POST', '/requests', { requestId: crypto.randomUUID(), ...f, required: +f.required, available: +f.available, peopleSupported: +f.peopleSupported,
    lat: f.lat ? +f.lat : undefined, lng: f.lng ? +f.lng : undefined, requiredBy: f.requiredBy ? new Date(f.requiredBy).toISOString() : undefined }, 'Request submitted', q.reload); };
  return <section><p className="muted">Updates cannot reduce a shelter need below quantities already reserved or in transit. This protects deliveries that volunteers have claimed.</p>
    <form className="card" onSubmit={submit}><h3>New request</h3><div className="formgrid">
      {user.role === 'NGO_ADMIN' && <label>Shelter ID<input required value={f.shelterId} onChange={e => set('shelterId', e.target.value)} /></label>}
      <label>Item<select value={f.category} onChange={e => set('category', e.target.value)}>{CATS.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>Required<input type="number" min={1} value={f.required} onChange={e => set('required', e.target.value)} /></label>
      <label>Already have (excluding WARMTH deliveries)<input type="number" min={0} value={f.available} onChange={e => set('available', e.target.value)} /></label>
      <label>Urgency<select value={f.urgency} onChange={e => set('urgency', e.target.value)}>{URG.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>People supported<input type="number" min={0} value={f.peopleSupported} onChange={e => set('peopleSupported', e.target.value)} /></label>
      <label>Needed by<input type="datetime-local" onChange={e => set('requiredBy', e.target.value)} /></label>
      <label>Latitude (optional)<input type="number" step="any" onChange={e => set('lat', e.target.value)} /></label>
      <label>Longitude (optional)<input type="number" step="any" onChange={e => set('lng', e.target.value)} /></label></div>
      <button type="submit">{t('Submit request')}</button></form>
    <Status s={q}>{() => (q.data.requests as any[]).length === 0 ? <Empty>No open requests yet.</Empty> : <>{(q.data.requests as any[]).map(x => <ReqRow key={x.id} x={x} reload={q.reload} />)}</>}</Status></section>;
}
function ReqRow({ x, reload }: { x: any; reload: () => void }) {
  const [a, setA] = useState(x.available), [u, setU] = useState(x.urgency);
  return <div className="card"><b>{x.category}</b> · {x.shelterId} · <span className={`pill ${x.urgency === 'CRITICAL' ? 'bad' : ''}`}>{x.urgency}</span>
    <p>Required {x.required} · have {x.available} · allocated by WARMTH, in transit {x.allocated ?? 0} · unmet {Math.max(0, x.required - x.available - (x.allocated ?? 0))}</p>
    <div className="row"><label>Have<input type="number" min={0} value={a} onChange={e => setA(+e.target.value)} /></label>
      <label>Urgency<select value={u} onChange={e => setU(e.target.value)}>{URG.map(c => <option key={c}>{c}</option>)}</select></label>
      <button onClick={() => act('PUT', `/requests/${x.id}`, { available: a, urgency: u }, 'Request updated', reload)}>{t('Save')}</button></div></div>;
}

export function Inventory({ user }: { user: User }) {
  const q = useLoad<any>('/inventory'); const [f, setF] = useState<any>({ category: 'BLANKET', quantity: 10, condition: 'GOOD', centreId: user.entity ?? '', notes: '' }); const set = (k: string, v: any) => setF({ ...f, [k]: v });
  return <section>
    <form className="card" onSubmit={e => { e.preventDefault(); act('POST', '/donations', { bundleId: crypto.randomUUID(), ...f, quantity: +f.quantity, notes: f.notes || undefined, lat: f.lat ? +f.lat : undefined, lng: f.lng ? +f.lng : undefined }, 'Donation registered', q.reload); }}>
      <h3>{t('Register donation')}</h3><div className="formgrid">
        {user.role === 'NGO_ADMIN' && <label>Centre ID<input required value={f.centreId} onChange={e => set('centreId', e.target.value)} /></label>}
        <label>Item<select value={f.category} onChange={e => set('category', e.target.value)}>{CATS.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Quantity<input type="number" min={1} value={f.quantity} onChange={e => set('quantity', e.target.value)} /></label>
        <label>Condition<select value={f.condition} onChange={e => set('condition', e.target.value)}>{['NEW', 'GOOD', 'FAIR'].map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Notes<input value={f.notes} onChange={e => set('notes', e.target.value)} /></label>
        <label>Latitude (optional)<input type="number" step="any" onChange={e => set('lat', e.target.value)} /></label>
        <label>Longitude (optional)<input type="number" step="any" onChange={e => set('lng', e.target.value)} /></label></div><button type="submit">{t('Register donation')}</button></form>
    <Status s={q}>{() => (q.data.items as any[]).length === 0 ? <Empty>No inventory yet. Register a donation above.</Empty> : <>{(q.data.items as any[]).map(i => <InvRow key={i.id} i={i} reload={q.reload} />)}</>}</Status></section>;
}
function InvRow({ i, reload }: { i: any; reload: () => void }) {
  const [d, setD] = useState(-1);
  return <div className="card"><b>{i.category}</b> · {i.centreId} · {i.condition ?? '—'} <small className="muted">bundle {i.id.slice(0, 8)}</small>
    <p>Available <b>{i.available}</b> · reserved {i.reserved} · picked up {i.pickedUp} · delivered {i.delivered}</p>
    <div className="row"><label>Adjust by<input type="number" value={d} onChange={e => setD(+e.target.value)} /></label>
      <button className="ghost" onClick={() => d !== 0 && act('POST', `/inventory/${i.id}/adjust`, { delta: d, reason: 'manual adjustment' }, 'Stock updated', reload)}>{t('Save')}</button></div></div>;
}

function Scanner({ onCode }: { onCode: (raw: string) => void }) {
  const [cam, setCam] = useState(false), [fileBusy, setFileBusy] = useState(false), vid = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!cam) return; let stop = false; let stream: MediaStream | undefined;
    (async () => { try {
      if (!('BarcodeDetector' in window)) throw new Error('Built-in QR scanning is unavailable in this browser. Use the image upload option.');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!vid.current) return; vid.current.srcObject = stream; await vid.current.play();
      const det = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
      while (!stop) { const c = await det.detect(vid.current); if (c[0]) { stop = true; setCam(false); onCode(c[0].rawValue); } await new Promise(r => setTimeout(r, 300)); }
    } catch (e: any) { toast(e?.message ?? 'Camera scanning is unavailable. Upload a QR image instead.', true); setCam(false); } })();
    return () => { stop = true; stream?.getTracks().forEach(tr => tr.stop()); };
  }, [cam]);
  const upload = async (file?: File) => {
    if (!file) return; setFileBusy(true);
    try {
      const { default: jsQR } = await import('jsqr');
      const bitmap = await createImageBitmap(file); const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Could not read this image'); ctx.drawImage(bitmap, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height); const result = jsQR(pixels.data, pixels.width, pixels.height);
      if (!result?.data) throw new Error('No readable QR code found. Try a sharper, well-lit image.'); onCode(result.data);
    } catch (e: any) { toast(e?.message ?? 'Could not read this QR image.', true); }
    finally { setFileBusy(false); }
  };
  return <div className="card scanner-card"><div className="scanner-actions"><button className="ghost" onClick={() => setCam(!cam)}>{cam ? 'Stop camera' : 'Scan with camera'}</button><label className="upload-qr">{fileBusy ? 'Reading image…' : 'Upload QR image'}<input type="file" accept="image/*" capture="environment" disabled={fileBusy} onChange={e => upload(e.target.files?.[0])}/></label></div>
    {cam && <video ref={vid} playsInline muted className="video" />}
    <p className="muted">Scan the delivery QR code with your camera, or upload a clear image of the code. The code is verified securely by the server; no manual code entry is needed.</p></div>;
}
export function ScanPage({ kind }: { kind: 'pickup' | 'deliver' }) {
  return <section>
    <p className="muted">Ask the volunteer to show their delivery QR code, then scan it. Each code is verified once for signature, expiry, and handoff stage.</p>
    <Scanner onCode={raw => { let p: any; try { p = JSON.parse(raw); } catch { return toast('That is not a WARMTH QR code', true); } if (!p?.d || !p?.t) return toast('That is not a WARMTH QR code', true);
      act('POST', `/tasks/${p.d}/${kind}`, { token: p.t }, kind === 'pickup' ? 'Pickup confirmed' : 'Delivery confirmed'); }} /></section>;
}

export function Tasks() {
  const q = useLoad<any>('/tasks'); const [pending, setPending] = useState(queueSize()); const [claimingId, setClaimingId] = useState<string | null>(null);
  const sync = async () => { const out = await flushQueue(); setPending(queueSize()); out.forEach(o => toast(`${o.id.slice(0, 8)}: ${o.msg}`, !o.ok)); q.reload(); };
  useEffect(() => { window.addEventListener('online', sync); return () => window.removeEventListener('online', sync); });   // eslint-disable-line react-hooks/exhaustive-deps
  const claim = async (id: string) => { setClaimingId(id); try { const r = await claimTask(id);
    if (r.queued) { setPending(queueSize()); toast('Claim queued. It is not confirmed until the server accepts it after sync.'); }
    else if (r.r.ok) { toast('Task claimed. Open "My deliveries" for the QR code.'); q.reload(); } else toast(r.r.data.message ?? 'Could not claim', true); } catch { toast('Unexpected error', true); } finally { setClaimingId(null); } };
  return <section>
    {pending > 0 && <div className="card warnbox">{pending} claim(s) waiting to sync. <button onClick={sync}>{t('Sync now')}</button></div>}
    <Status s={q}>{() => (q.data.tasks as any[]).length === 0 ? <Empty>No open tasks right now. Check back soon.</Empty> : <>{(q.data.tasks as any[]).map(x => <div className="card" key={x.taskId}>
      <b className="tnum">{x.qty} items</b><p>Pick up: {x.centreId}<br />Deliver to: {x.shelterId}<br /><small className="muted tnum">Claim before {new Date(x.expiresAt).toLocaleTimeString()}</small></p>
      <button className="big" disabled={claimingId === x.taskId} onClick={() => claim(x.taskId)}>{claimingId === x.taskId && <span className="spinner" aria-hidden="true" />}{claimingId === x.taskId ? 'Claiming…' : t('Claim')}</button></div>)}</>}</Status></section>;
}
export function MyTasks() {
  const q = useLoad<any>('/tasks?mine=1');
  return <section><Status s={q}>{() => (q.data.tasks as any[]).length === 0 ? <Empty>You have no active deliveries.</Empty> : <>{(q.data.tasks as any[]).map(x => <div className="card" key={x.taskId}>
    <b className="tnum">{x.qty} items</b> <span className="pill">{x.status === 'CLAIMED' ? 'Go to pickup' : 'Out for delivery'}</span>{x.reroutedAt && <span className="pill warn">Destination updated</span>}
    <p>Pick up: {x.centreId} → Deliver to: <b>{x.shelterId}</b>{x.previousShelterId ? ` (was ${x.previousShelterId})` : ''}</p><QrCard id={x.taskId} /></div>)}</>}</Status></section>;
}

export function AdminDeliveries() {
  const q = useLoad<any>('/tasks?all=1'), sh = useLoad<any>('/entities?type=SHELTER'), rq = useLoad<any>('/requests');
  const [target, setTarget] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const reloadAll = () => { q.reload(); rq.reload(); };
  const statusLabel: Record<string, [string, string]> = {
    PICKED_UP: ['In transit (picked up)', 'warn'],
    CLAIMED: ['Claimed by volunteer', ''],
    OPEN: ['Awaiting volunteer', ''],
  };
  const cancel = async (tItem: any) => {
    setBusy(`cancel-${tItem.taskId}`);
    try { await act('POST', `/tasks/${tItem.taskId}/cancel`, { reason: 'Cancelled by coordinator' }, 'Delivery cancelled and stock restored', reloadAll); }
    finally { setBusy(null); }
  };
  const reroute = async (tItem: any) => {
    const val = target[tItem.taskId];
    if (!val) return;
    const [kind, id, shelterId] = val.split('|');
    setBusy(`reroute-${tItem.taskId}`);
    try {
      const body = kind === 'REQ'
        ? { targetShelterId: shelterId, targetRequestId: id, reason: 'Rerouted to urgent shelter need' }
        : { targetShelterId: id, reason: 'Rerouted by coordinator' };
      await act('POST', `/tasks/${tItem.taskId}/reroute`, body, `Delivery rerouted to ${body.targetShelterId}`, reloadAll);
    } finally { setBusy(null); }
  };
  return <section>
    <p className="muted">Track open, claimed, and in-transit deliveries. If a shelter&apos;s need changes mid-route, reroute the bundle to another shelter or cancel unpicked tasks to restore stock.</p>
    <Status s={q}>{() => {
      const list = (q.data.tasks as any[]) ?? [];
      const shelters = (sh.data?.entities as any[]) ?? [];
      const openReqs = (rq.data?.requests as any[]) ?? [];
      return list.length === 0 ? <Empty>No active deliveries right now. Accept a match in Smart matching to create a pickup task.</Empty> : <>{list.map(x => {
        const [label, cls] = statusLabel[x.status] ?? [x.status, ''];
        const otherShelters = shelters.filter((s: any) => s.id !== x.shelterId);
        const matchingReqs = openReqs.filter((r: any) => r.id !== x.requestId && (r.required - r.available - (r.allocated ?? 0)) >= x.qty);
        const isCancelBusy = busy === `cancel-${x.taskId}`;
        const isRerouteBusy = busy === `reroute-${x.taskId}`;
        return <div className="card" key={x.taskId}>
          <b className="tnum">{x.qty} items</b>
          <span className={`pill ${cls}`}>{label}</span>
          {x.reroutedAt && <span className="pill warn">Rerouted from {x.previousShelterId}</span>}
          <p>From: <b>{x.centreId}</b> → To: <b>{x.shelterId}</b>{x.volunteerId ? ' · Volunteer assigned' : ' · Unclaimed'}</p>
          <div className="row">
            <label>Reroute destination
              <select value={target[x.taskId] ?? ''} onChange={e => setTarget({ ...target, [x.taskId]: e.target.value })}>
                <option value="">Select shelter or open request…</option>
                {matchingReqs.map((r: any) => (
                  <option key={r.id} value={`REQ|${r.id}|${r.shelterId}`}>
                    {r.shelterId} — {r.category} ({r.urgency}, unmet {Math.max(0, r.required - r.available - (r.allocated ?? 0))})
                  </option>
                ))}
                {otherShelters.map((s: any) => (
                  <option key={s.id} value={`SHELTER|${s.id}|${s.id}`}>{s.name} ({s.id})</option>
                ))}
              </select>
            </label>
            <button disabled={!target[x.taskId] || isRerouteBusy} onClick={() => reroute(x)}>
              {isRerouteBusy && <span className="spinner" aria-hidden="true" />}
              {isRerouteBusy ? 'Rerouting…' : 'Reroute'}
            </button>
            {x.status !== 'PICKED_UP' && (
              <button className="ghost" disabled={isCancelBusy} onClick={() => cancel(x)}>
                {isCancelBusy && <span className="spinner" aria-hidden="true" />}
                {isCancelBusy ? 'Cancelling…' : 'Cancel & restore stock'}
              </button>
            )}
          </div>
        </div>;
      })}</>;
    }}</Status>
  </section>;
}
function QrCard({ id }: { id: string }) {
  const [img, setImg] = useState(''), [busy, setBusy] = useState(false);
  const show = async () => { setBusy(true); try { const r = await api('GET', `/tasks/${id}/qr`); if (r.ok) setImg(await QRCode.toDataURL(JSON.stringify({ d: id, t: r.data.token }), { width: 280, margin: 2 })); else toast(r.data.message ?? 'Could not create QR', true); } catch { toast('You are offline. Open the QR while connected.', true); } finally { setBusy(false); } };
  return img ? <img src={img} alt="Delivery QR code" className="qr" /> : <button className="big" disabled={busy} onClick={show}>{busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Generating QR…' : t('Show QR')}</button>;
}

export function Audit() {
  const [id, setId] = useState(''), [ev, setEv] = useState<any[] | null>(null), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { const r = await api('GET', `/audit?entityId=${encodeURIComponent(id)}`); if (r.ok) setEv(r.data.events); else toast(r.data.message ?? 'Failed', true); } catch { toast('Offline', true); } finally { setBusy(false); } };
  return <section><div className="row"><input placeholder="Delivery, request or bundle ID" value={id} onChange={e => setId(e.target.value)} /><button onClick={go} disabled={!id || busy}>{busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Searching…' : 'Search'}</button></div>
    {ev && (ev.length === 0 ? <Empty>No events for that ID.</Empty> : ev.map(e => <div className="card" key={e.sk}><b>{e.action}</b> · {e.sk.split('#')[0]}<br /><small className="muted">by {e.actor}</small></div>))}</section>;
}

export function MapPage({ admin }: { admin: boolean }) {
  const c = useLoad<any>('/entities?type=CENTRE'), s = useLoad<any>('/entities?type=SHELTER'), rq = useLoad<any>(admin ? '/requests' : null), inv = useLoad<any>(admin ? '/inventory' : null);
  const el = useRef<HTMLDivElement>(null);
  const ready = ![c, s, rq, inv].some(x => x.loading);
  const all = [...(c.data?.entities ?? []).map((e: any) => ({ ...e, kind: 'CENTRE' })), ...(s.data?.entities ?? []).map((e: any) => ({ ...e, kind: 'SHELTER' }))];
  useEffect(() => {
    if (!ready || !el.current) return;
    const map = L.map(el.current).setView([23.02, 72.57], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 18 }).addTo(map);
    for (const e of all) { if (typeof e.lat !== 'number' || typeof e.lng !== 'number') continue;
      const box = document.createElement('div'); const b = document.createElement('b'); b.textContent = e.name; box.append(b);
      const line = document.createElement('div');
      if (e.kind === 'CENTRE') { const items = (inv.data?.items ?? []).filter((i: any) => i.centreId === e.id); line.textContent = admin ? (items.length ? items.map((i: any) => `${i.category}: ${i.available}`).join(', ') : 'No stock recorded') : 'Collection centre'; }
      else { const rs = (rq.data?.requests ?? []).filter((r: any) => r.shelterId === e.id); line.textContent = admin ? (rs.length ? rs.map((r: any) => `${r.category}: unmet ${Math.max(0, r.required - r.available - (r.allocated ?? 0))} (${r.urgency})`).join(', ') : 'No open requests') : 'Shelter'; }
      box.append(line);
      L.circleMarker([e.lat, e.lng], { radius: 10, color: '#fff', weight: 2, fillColor: e.kind === 'CENTRE' ? '#2f7d4f' : '#d98b3a', fillOpacity: 1 }).bindPopup(box).addTo(map); }
    return () => { map.remove(); };
  }, [ready]);   // eslint-disable-line react-hooks/exhaustive-deps
  const noCoord = all.filter(e => typeof e.lat !== 'number' || typeof e.lng !== 'number');
  return <section><div className="legend"><span><i style={{ background: '#2c6e58' }} /> Collection centre</span><span><i style={{ background: '#c4512c' }} /> Shelter</span></div>
    {(c.err || s.err) && <p className="err">{c.err ?? s.err}</p>}
    <div ref={el} className="map" aria-label="Relief map" />
    {ready && all.length === 0 && <Empty>No locations registered yet.</Empty>}
    {noCoord.length > 0 && <p className="muted">No coordinates, not shown on the map: {noCoord.map(e => e.name).join(', ')}</p>}
    <p className="muted"><small>Map data © OpenStreetMap contributors. Some locations may be sample records configured for this prototype. Live volunteer positions are not tracked.</small></p></section>;
}
