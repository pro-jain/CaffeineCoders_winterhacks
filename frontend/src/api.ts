import { AuthenticationDetails, CognitoUser, CognitoUserPool, CognitoUserSession } from 'amazon-cognito-identity-js';

export const DEMO = import.meta.env.VITE_DEMO_MODE === '1';
const BASE: string = import.meta.env.VITE_API_URL ?? '/api';
const POOL_ID: string = import.meta.env.VITE_COGNITO_USER_POOL_ID ?? '';
const CLIENT_ID: string = import.meta.env.VITE_COGNITO_CLIENT_ID ?? '';
export const COGNITO_CONFIGURED = Boolean(POOL_ID && CLIENT_ID);

const pool = COGNITO_CONFIGURED ? new CognitoUserPool({ UserPoolId: POOL_ID, ClientId: CLIENT_ID }) : null;

export interface User { role: string; entity?: string; sub: string; name: string }
export class NetErr extends Error {}
let cur: User | null = null;
export const setUser = (u: User | null) => { cur = u; };

const ROLE_DISPLAY: Record<string, string> = {
  NGO_ADMIN: 'NGO Administrator',
  COLLECTION_CENTRE: 'Collection Centre Manager',
  SHELTER: 'Shelter Coordinator',
  VOLUNTEER: 'Volunteer',
};

function userFromSession(session: CognitoUserSession): User {
  const payload = session.getIdToken().decodePayload();
  const role = String(payload['custom:role'] ?? '');
  const entity = payload['custom:entityId'] ? String(payload['custom:entityId']) : undefined;
  const sub = String(payload.sub ?? '');
  const email = String(payload.email ?? '');
  if (!role || !sub) throw new Error('Your account is missing a workspace role. Please contact your coordinator.');
  return { role, entity, sub, name: ROLE_DISPLAY[role] ?? email };
}

function getActiveSession(): Promise<CognitoUserSession | null> {
  if (!pool) return Promise.resolve(null);
  const cognitoUser = pool.getCurrentUser();
  if (!cognitoUser) return Promise.resolve(null);
  return new Promise((resolve) => {
    cognitoUser.getSession((err: Error | null, session: CognitoUserSession | null) => {
      if (err || !session || !session.isValid()) resolve(null);
      else resolve(session);
    });
  });
}

export async function restoreCognitoSession(): Promise<User | null> {
  if (DEMO || !pool) return null;
  const session = await getActiveSession();
  if (!session) return null;
  try {
    const u = userFromSession(session);
    cur = u;
    return u;
  } catch {
    return null;
  }
}

export function cognitoSignIn(email: string, password: string): Promise<User> {
  if (!pool) return Promise.reject(new Error('Sign-in service is not configured.'));
  const cognitoUser = new CognitoUser({ Username: email.trim(), Pool: pool });
  const authDetails = new AuthenticationDetails({ Username: email.trim(), Password: password });
  return new Promise((resolve, reject) => {
    cognitoUser.authenticateUser(authDetails, {
      onSuccess: (session) => {
        try {
          const u = userFromSession(session);
          cur = u;
          resolve(u);
        } catch (e) {
          reject(e);
        }
      },
      onFailure: (err) => {
        const msg = err?.code === 'NotAuthorizedException' || err?.code === 'UserNotFoundException'
          ? 'Incorrect email or password.'
          : err?.message || 'Unable to sign in. Please try again.';
        reject(new Error(msg));
      },
      newPasswordRequired: () => {
        reject(new Error('Please reset your temporary password before signing in.'));
      },
    });
  });
}

export function cognitoSignOut(): void {
  cur = null;
  pool?.getCurrentUser()?.signOut();
}

export async function api(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (DEMO && cur) {
    headers['x-demo-user'] = `${cur.role}:${cur.entity ?? ''}:${cur.sub}`;
  } else if (!DEMO && pool) {
    const session = await getActiveSession();
    if (session) headers['Authorization'] = session.getIdToken().getJwtToken();
  }
  let r: Response;
  try {
    r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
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
