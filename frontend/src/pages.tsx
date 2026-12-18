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
  s.loading ? <p className="muted">{t('Loading…')}</p> : s.err ? <p className="err" role="alert">{s.err}</p> : <>{children()}</>;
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
  return <section><h2>{t('Overview')}</h2><Status s={a}>{() => { const d = a.data;
    const chart = Object.entries(d.byCategory).map(([k, v]: any) => ({ category: k, Collected: v.collected, Available: v.available, Delivered: v.delivered }));
    const cards: [string, ReactNode, string?][] = [['Items collected', d.collectedItems], ['Available in stock', d.availableItems], ['Reserved, not yet claimed', d.allocated.reservedUnclaimed],
      ['In progress (claimed / picked up)', d.allocated.inProgress], ['Confirmed delivered', d.confirmed.items, 'ok'], ['Open requests', d.openRequests], ['Critical open requests', d.criticalOpenRequests, 'bad'],
      ['Unmet items', d.unmetItems], ['Avg request→delivery', d.avgRequestToDeliveryMs == null ? 'no data yet' : `${Math.round(d.avgRequestToDeliveryMs / 60000)} min`]];
    return <>
      <p className="muted">Live data from DynamoDB. "Confirmed" means verified by the shelter's QR scan; other figures are in-progress or self-reported. This workspace is showing the current network records.</p>
      <div className="grid">{cards.map(([k, v, c]) => <div className={`stat ${c ?? ''}`} key={k}><div className="n">{v}</div><div>{k}</div></div>)}</div>
      <Weather />
      <div className="card"><h3>Fulfilment by item type</h3><div style={{ height: 260 }}><ResponsiveContainer><BarChart data={chart}><XAxis dataKey="category" /><YAxis allowDecimals={false} /><Tooltip /><Legend />
        <Bar dataKey="Collected" fill="#9aa89a" /><Bar dataKey="Available" fill="#d98b3a" /><Bar dataKey="Delivered" fill="#2f7d4f" /></BarChart></ResponsiveContainer></div></div></>; }}</Status></section>;
}

export function Recs() {
  const r = useLoad<any>('/recommendations'); const [hidden, setHidden] = useState<string[]>([]); const [qty, setQty] = useState<Record<string, number>>({});
  const key = (x: any) => x.needId + x.stockId;
  return <section><h2>{t('Matches')}</h2><p className="muted">Suggestions help coordinators decide. The score is a logistics aid built from the factors shown, never a judgement of who deserves help. You can change the quantity, accept, or reject.</p>
    <Status s={r}>{() => { const list = (r.data.recommendations as any[]).filter(x => !hidden.includes(key(x)));
      return list.length === 0 ? <Empty>No open matches. Either all needs are covered or no suitable stock exists.</Empty> : <>{list.map(x => <div className="card" key={key(x)}>
        <b>{x.category}</b> · {x.shelterId} ← {x.centreId} <span className="pill">score {x.score}</span>{x.distanceKm != null && <span className="pill">{x.distanceKm} km</span>}
        <p>{x.explanation}</p><small className="muted">urgency {x.factors.urgency} · unmet {Math.round(x.factors.unmet * 100)}% · feasibility {x.factors.feasibility}</small>
        <div className="row"><label>Qty <input type="number" min={1} max={x.quantity} value={qty[key(x)] ?? x.quantity} onChange={e => setQty({ ...qty, [key(x)]: Number(e.target.value) })} /></label>
          <button onClick={() => act('POST', '/reservations', { deliveryId: crypto.randomUUID(), inventoryId: x.stockId, qty: Math.min(x.quantity, Math.max(1, qty[key(x)] ?? x.quantity)), shelterId: x.shelterId, centreId: x.centreId, requestId: x.needId }, 'Delivery task created for volunteers', r.reload)}>{t('Accept')}</button>
          <button className="ghost" onClick={() => setHidden([...hidden, key(x)])}>{t('Reject')}</button></div></div>)}</>; }}</Status></section>;
}

export function EmergencyPage() {
  const q = useLoad<any>('/requests'), r = useLoad<any>('/recommendations');
  return <section><h2>{t('Emergency')}</h2><Status s={q}>{() => <Status s={r}>{() => {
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
  return <section><h2>{t('Requests')}</h2><p className="muted">Updates cannot reduce a shelter need below quantities already reserved or in transit. This protects deliveries that volunteers have claimed.</p>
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
  return <section><h2>{t('Inventory')}</h2>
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
  return <section><h2>{kind === 'pickup' ? t('Confirm pickup') : t('Confirm delivery')}</h2>
    <p className="muted">Ask the volunteer to show their delivery QR code, then scan it. The server checks the signature, expiry, your role and the delivery state; a code works only once.</p>
    <Scanner onCode={raw => { let p: any; try { p = JSON.parse(raw); } catch { return toast('That is not a WARMTH QR code', true); } if (!p?.d || !p?.t) return toast('That is not a WARMTH QR code', true);
      act('POST', `/tasks/${p.d}/${kind}`, { token: p.t }, kind === 'pickup' ? 'Pickup confirmed' : 'Delivery confirmed'); }} /></section>;
}

export function Tasks() {
  const q = useLoad<any>('/tasks'); const [pending, setPending] = useState(queueSize());
  const sync = async () => { const out = await flushQueue(); setPending(queueSize()); out.forEach(o => toast(`${o.id.slice(0, 8)}: ${o.msg}`, !o.ok)); q.reload(); };
  useEffect(() => { window.addEventListener('online', sync); return () => window.removeEventListener('online', sync); });   // eslint-disable-line react-hooks/exhaustive-deps
  const claim = async (id: string) => { try { const r = await claimTask(id);
    if (r.queued) { setPending(queueSize()); toast('Claim queued. It is not confirmed until the server accepts it after sync.'); }
    else if (r.r.ok) { toast('Task claimed. Open "My deliveries" for the QR code.'); q.reload(); } else toast(r.r.data.message ?? 'Could not claim', true); } catch { toast('Unexpected error', true); } };
  return <section><h2>{t('Open tasks')}</h2>
    {pending > 0 && <div className="card warnbox">{pending} claim(s) waiting to sync. <button onClick={sync}>{t('Sync now')}</button></div>}
    <Status s={q}>{() => (q.data.tasks as any[]).length === 0 ? <Empty>No open tasks right now. Check back soon.</Empty> : <>{(q.data.tasks as any[]).map(x => <div className="card" key={x.taskId}>
      <b>{x.qty} items</b><p>Pick up: {x.centreId}<br />Deliver to: {x.shelterId}<br /><small className="muted">Claim before {new Date(x.expiresAt).toLocaleTimeString()}</small></p>
      <button className="big" onClick={() => claim(x.taskId)}>{t('Claim')}</button></div>)}</>}</Status></section>;
}
export function MyTasks() {
  const q = useLoad<any>('/tasks?mine=1');
  return <section><h2>{t('My deliveries')}</h2><Status s={q}>{() => (q.data.tasks as any[]).length === 0 ? <Empty>You have no active deliveries.</Empty> : <>{(q.data.tasks as any[]).map(x => <div className="card" key={x.taskId}>
    <b>{x.qty} items</b> <span className="pill">{x.status === 'CLAIMED' ? 'Go to pickup' : 'Out for delivery'}</span><p>Pick up: {x.centreId} → Deliver to: {x.shelterId}</p><QrCard id={x.taskId} /></div>)}</>}</Status></section>;
}
function QrCard({ id }: { id: string }) {
  const [img, setImg] = useState('');
  const show = async () => { try { const r = await api('GET', `/tasks/${id}/qr`); if (r.ok) setImg(await QRCode.toDataURL(JSON.stringify({ d: id, t: r.data.token }), { width: 280, margin: 2 })); else toast(r.data.message ?? 'Could not create QR', true); } catch { toast('You are offline. Open the QR while connected.', true); } };
  return img ? <img src={img} alt="Delivery QR code" className="qr" /> : <button className="big" onClick={show}>{t('Show QR')}</button>;
}

export function Audit() {
  const [id, setId] = useState(''), [ev, setEv] = useState<any[] | null>(null);
  const go = async () => { try { const r = await api('GET', `/audit?entityId=${encodeURIComponent(id)}`); if (r.ok) setEv(r.data.events); else toast(r.data.message ?? 'Failed', true); } catch { toast('Offline', true); } };
  return <section><h2>{t('Audit')}</h2><div className="row"><input placeholder="Delivery, request or bundle ID" value={id} onChange={e => setId(e.target.value)} /><button onClick={go} disabled={!id}>Search</button></div>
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
  return <section><h2>{t('Map')}</h2><div className="legend"><span><i style={{ background: '#2f7d4f' }} /> Collection centre</span><span><i style={{ background: '#d98b3a' }} /> Shelter</span></div>
    {(c.err || s.err) && <p className="err">{c.err ?? s.err}</p>}
    <div ref={el} className="map" aria-label="Relief map" />
    {ready && all.length === 0 && <Empty>No locations registered yet.</Empty>}
    {noCoord.length > 0 && <p className="muted">No coordinates, not shown on the map: {noCoord.map(e => e.name).join(', ')}</p>}
    <p className="muted"><small>Map data © OpenStreetMap contributors. Some locations may be sample records configured for this prototype. Live volunteer positions are not tracked.</small></p></section>;
}
