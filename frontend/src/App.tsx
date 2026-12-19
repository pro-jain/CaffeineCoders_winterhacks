import { useEffect, useMemo, useState } from 'react';
import { COGNITO_CONFIGURED, DEMO, User, cognitoSignIn, cognitoSignOut, restoreCognitoSession, setUser } from './api';
import { getLang, setLang, t } from './i18n';
import { IconArrowRight, IconBox, IconCheck, IconClose, IconMatch, IconMenu, IconQr, IconSignOut, IconTruck, NavIcon } from './icons';
import * as P from './pages';
import './styles.css';

const ACCOUNTS: User[] = [
  { role: 'NGO_ADMIN', sub: 'network-admin', name: 'NGO Administrator' },
  { role: 'COLLECTION_CENTRE', entity: 'Centre-North', sub: 'centre-north-manager', name: 'Collection Centre Manager' },
  { role: 'SHELTER', entity: 'Shelter-A', sub: 'shelter-home-coordinator', name: 'Shelter Coordinator' },
  { role: 'VOLUNTEER', sub: 'volunteer-01', name: 'Volunteer' },
];
const NAV: Record<string, [string, string][]> = {
  NGO_ADMIN: [['overview','Overview'],['recs','Smart matching'],['deliveries','Active deliveries'],['emergency','Emergency response'],['map','Relief map'],['requests','Shelter requests'],['inventory','Inventory'],['audit','Activity & audit']],
  COLLECTION_CENTRE: [['inventory','Inventory'],['scan','QR verification']],
  SHELTER: [['requests','Supply requests'],['scan','Confirm delivery']],
  VOLUNTEER: [['tasks','Available deliveries'],['mine','My deliveries'],['map','Relief map']],
};
const ROLE_LABEL: Record<string,string> = { NGO_ADMIN:'NGO administrator',COLLECTION_CENTRE:'Collection centre manager',SHELTER:'Shelter coordinator',VOLUNTEER:'Volunteer' };

function ProductPreview({ onEnter }: { onEnter: () => void }) {
  return (
    <div className="product-preview" aria-label="WARMTH relief coordination board preview">
      <div className="preview-topbar">
        <span className="preview-title">Winter Relief Dispatch · Ahmedabad</span>
        <span className="preview-status"><i /> 3 centres · 3 shelters active</span>
      </div>
      <div className="preview-metrics">
        <div>
          <strong className="tnum">325</strong>
          <span>Items ready</span>
        </div>
        <div>
          <strong className="tnum">4</strong>
          <span>Open requests</span>
        </div>
        <div>
          <strong className="tnum urgent-num">1</strong>
          <span>Critical need</span>
        </div>
      </div>
      <div className="preview-list">
        <div className="preview-row urgent">
          <div className="preview-row-main">
            <div className="preview-row-head">
              <b>Hope Shelter Home</b>
              <span className="preview-tag urgent">Critical</span>
            </div>
            <p>Needs <strong className="tnum">90 blankets</strong> · Matched from North Collection Point (<span className="mono tnum">2.4 km</span>)</p>
          </div>
          <button className="preview-action" onClick={onEnter}>Reserve</button>
        </div>
        <div className="preview-row">
          <div className="preview-row-main">
            <div className="preview-row-head">
              <b>Community Care Home</b>
              <span className="preview-tag high">High</span>
            </div>
            <p>Needs <strong className="tnum">45 jackets</strong> · Matched from North &amp; East Points (<span className="mono tnum">3.8 km</span>)</p>
          </div>
          <button className="preview-action ghost-mini" onClick={onEnter}>Review</button>
        </div>
        <div className="preview-row verified">
          <div className="preview-row-main">
            <div className="preview-row-head">
              <b>Sunrise Shelter Home</b>
              <span className="preview-tag ok"><IconQr size={12} /> QR verified</span>
            </div>
            <p><strong className="tnum">40 sweaters</strong> claimed by volunteer · Expiring handoff pass issued</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ImpactPage({ onEnter }: { onEnter: () => void }) {
  return (
    <div className="editorial-page">
      <section className="editorial-hero impact-hero">
        <div>
          <h1>Warmth travels further when shelters and centres share one ledger.</h1>
          <p>WARMTH connects collection points, shelter teams, and local volunteers so donated essentials move quickly without duplicate allocations.</p>
          <button className="primary-cta" onClick={onEnter}>Open workspace <IconArrowRight /></button>
        </div>
        <img src="https://images.unsplash.com/photo-1488521787991-ed7bbaae773c?auto=format&fit=crop&w=1200&q=80" alt="Community winter relief outreach supporting families and children" />
      </section>
      <section className="impact-metrics">
        <article><b className="tnum">3</b><span>Collection points represented</span></article>
        <article><b className="tnum">3</b><span>Shelter homes represented</span></article>
        <article><b className="tnum">1</b><span>Shared delivery workflow</span></article>
      </section>
      <p className="sample-note">Illustrative scenario: the locations and figures shown represent sample coordination records.</p>
      <section className="network-pair">
        <div>
          <h2>Connected collection points</h2>
          <ul>
            <li>North Community Collection Point</li>
            <li>West Community Collection Point</li>
            <li>East Community Collection Point</li>
          </ul>
        </div>
        <div>
          <h2>Shelter homes represented</h2>
          <ul>
            <li>Hope Shelter Home</li>
            <li>Community Care Home</li>
            <li>Sunrise Shelter Home</li>
          </ul>
        </div>
      </section>
      <section className="story-grid">
        <article>
          <img src="https://images.unsplash.com/photo-1593113598332-cd288d649433?auto=format&fit=crop&w=1200&q=80" alt="Community volunteers packing and sorting donated relief supplies" />
          <div>
            <h2>Many hands, one shared stock view.</h2>
            <p>Collection teams record blankets, jackets, and sweaters as they arrive. Coordinators see available, reserved, and delivered quantities without scattered spreadsheets.</p>
          </div>
        </article>
        <article>
          <img src="https://images.unsplash.com/photo-1469571486292-0ba58a3f068b?auto=format&fit=crop&w=1200&q=80" alt="Volunteers extending support to local shelter communities" />
          <div>
            <h2>Supplies follow verified shelter needs.</h2>
            <p>Shelter coordinators report what is needed and how urgently. Matching routes suitable stock while QR handoffs create a clear record of delivery.</p>
          </div>
        </article>
      </section>
      <section className="journey-card">
        <div>
          <h2>From a donated jacket to a warmer night.</h2>
          <p>A collection team logs incoming jackets. A shelter reports a shortage. The coordinator reserves the exact quantity, a volunteer claims the route, and both handoffs are confirmed via QR scan.</p>
        </div>
        <img src="https://images.unsplash.com/photo-1532629345422-7515f3d16bb6?auto=format&fit=crop&w=1200&q=80" alt="Community donation drive preparing essentials for distribution" />
      </section>
    </div>
  );
}

function AboutPage({ onEnter }: { onEnter: () => void }) {
  return (
    <div className="editorial-page">
      <section className="editorial-hero">
        <div>
          <h1>{t('A clearer way to coordinate winter relief.')}</h1>
          <p>{t('WARMTH is a community winter-relief coordination platform connecting donation collection points with shelters in need and the volunteers who deliver essentials safely.')}</p>
          <button className="primary-cta" onClick={onEnter}>{t('Open the platform →')}</button>
        </div>
        <img src="https://images.unsplash.com/photo-1559027615-cd4628902d4a?auto=format&fit=crop&w=1200&q=80" alt="Volunteers collaborating together on a community relief initiative" />
      </section>
      <section className="about-pillars">
        <article>
          <span className="pillar-num mono">01</span>
          <h2>{t('Know what is available.')}</h2>
          <p>{t('Collection points maintain item-level stock, including quantities available, reserved, picked up and delivered.')}</p>
        </article>
        <article>
          <span className="pillar-num mono">02</span>
          <h2>{t('Match need with supply.')}</h2>
          <p>{t('Shelter requests and stock availability inform suggested allocations. Coordinators remain in control of decisions.')}</p>
        </article>
        <article>
          <span className="pillar-num mono">03</span>
          <h2>{t('Verify each handoff.')}</h2>
          <p>{t('Volunteers claim tasks and QR verification records pickup and delivery transitions.')}</p>
        </article>
      </section>
    </div>
  );
}

export default function App() {
  useEffect(() => {
    const w = window as any;
    w.googleTranslateElementInit = () => {
      if (w.google?.translate?.TranslateElement) {
        new w.google.translate.TranslateElement({ pageLanguage: 'en', includedLanguages: 'en,hi,te,gu', autoDisplay: false }, 'google_translate_element');
        const saved = localStorage.getItem('warmth.lang') || 'en';
        if (saved !== 'en') window.setTimeout(() => {
          const select = document.querySelector<HTMLSelectElement>('.goog-te-combo');
          if (select) { select.value = saved; select.dispatchEvent(new Event('change')); }
        }, 700);
      }
    };
    if (!document.querySelector('script[data-warmth-translate]')) {
      const script = document.createElement('script');
      script.src = 'https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
      script.async = true; script.dataset.warmthTranslate = 'true'; document.body.appendChild(script);
    } else if (w.google?.translate?.TranslateElement) w.googleTranslateElementInit();
  }, []);

  const [user, setU] = useState<User | null>(null);
  useEffect(() => {
    const w = window as any;
    if (w.google?.translate?.TranslateElement) {
      const timer = window.setTimeout(() => w.googleTranslateElementInit?.(), 120);
      return () => window.clearTimeout(timer);
    }
  }, [user]);

  const [page, setPage] = useState('');
  const [open, setOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [publicPage, setPublicPage] = useState<'home' | 'impact' | 'about'>('home');
  const [, bump] = useState(0);
  const [toasts, setToasts] = useState<any[]>([]);

  useEffect(() => {
    restoreCognitoSession().then((u) => {
      if (u) { setU(u); setPage(NAV[u.role]?.[0]?.[0] ?? ''); }
    });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const select = document.querySelector<HTMLSelectElement>('.goog-te-combo');
      const saved = localStorage.getItem('warmth.lang') || 'en';
      if (select && saved !== 'en') {
        select.value = 'en';
        select.dispatchEvent(new Event('change'));
        window.setTimeout(() => {
          select.value = saved;
          select.dispatchEvent(new Event('change'));
        }, 120);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [page, publicPage]);

  useEffect(() => {
    const h = (e: any) => {
      const id = Math.random();
      setToasts(x => [...x, { id, ...e.detail }]);
      setTimeout(() => setToasts(x => x.filter(y => y.id !== id)), 4500);
    };
    window.addEventListener('toast', h);
    return () => window.removeEventListener('toast', h);
  }, []);

  const signIn = (u: User) => { setUser(u); setU(u); setPage(NAV[u.role][0][0]); setLoginOpen(false); setAuthError(''); setPassword(''); };
  const signOut = () => { cognitoSignOut(); setUser(null); setU(null); setPage(''); setOpen(false); };
  const submitSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setSigningIn(true);
    try { const u = await cognitoSignIn(email, password); signIn(u); }
    catch (err: any) { setAuthError(err?.message || 'Unable to sign in.'); }
    finally { setSigningIn(false); }
  };

  const lang = (l: 'en' | 'hi' | 'te' | 'gu') => {
    localStorage.setItem('warmth.lang', l);
    setLang(l as any);
    const apply = () => {
      const select = document.querySelector<HTMLSelectElement>('.goog-te-combo');
      if (select) { select.value = l; select.dispatchEvent(new Event('change')); }
      else if (l === 'en') { document.cookie = 'googtrans=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/'; window.location.reload(); }
    };
    apply();
    if (l !== 'en' && !document.querySelector('.goog-te-combo')) window.setTimeout(apply, 900);
    bump(n => n + 1);
  };

  const links = useMemo(() => user ? NAV[user.role] || [] : [], [user]);
  const currentTitle = links.find(x => x[0] === page)?.[1] || 'Workspace';

  const view = () => {
    if (!user) return null;
    const k = `${user.sub}-${page}`;
    switch (page) {
      case 'overview': return <P.Overview key={k} />;
      case 'recs': return <P.Recs key={k} />;
      case 'deliveries': return <P.AdminDeliveries key={k} />;
      case 'emergency': return <P.EmergencyPage key={k} />;
      case 'map': return <P.MapPage key={k} admin={user.role === 'NGO_ADMIN'} />;
      case 'requests': return <P.Requests key={k} user={user} />;
      case 'inventory': return <P.Inventory key={k} user={user} />;
      case 'audit': return <P.Audit key={k} />;
      case 'scan': return <P.ScanPage key={k} kind={user.role === 'SHELTER' ? 'deliver' : 'pickup'} />;
      case 'tasks': return <P.Tasks key={k} />;
      case 'mine': return <P.MyTasks key={k} />;
      default: return null;
    }
  };

  const toastBox = <div className="toasts" aria-live="polite">{toasts.map(x => <div key={x.id} className={`toast ${x.bad ? 'bad' : ''}`}>{x.m}</div>)}</div>;
  const langBtn = (
    <select className="language-select" aria-label="Select language" value={getLang()} onChange={e => lang(e.target.value as 'en' | 'hi' | 'te' | 'gu')}>
      <option value="en">English</option>
      <option value="hi">हिन्दी</option>
      <option value="gu">ગુજરાતી</option>
      <option value="te">తెలుగు</option>
    </select>
  );

  if (!user) return (
    <div className="public-site">
      <div id="google_translate_element" className="google-translate-hidden" aria-hidden="true" />
      <header className="public-header">
        <a className="brand" href="#home" onClick={e => { e.preventDefault(); setPublicPage('home'); setLoginOpen(false); }}>
          <span>WARMTH<small>{t('Care that reaches everyone')}</small></span>
        </a>
        <nav className="public-nav">
          <button className={publicPage === 'home' ? 'nav-active' : ''} onClick={() => setPublicPage('home')}>{t('How it works')}</button>
          <button className={publicPage === 'impact' ? 'nav-active' : ''} onClick={() => setPublicPage('impact')}>{t('Our impact')}</button>
          <button className={publicPage === 'about' ? 'nav-active' : ''} onClick={() => setPublicPage('about')}>{t('About')}</button>
        </nav>
        <div className="header-actions">
          {langBtn}
          <button className="sign-in-btn" onClick={() => setLoginOpen(true)}>{t('Sign in')} <IconArrowRight size={15} /></button>
        </div>
      </header>
      <main>
        {publicPage === 'impact' ? <ImpactPage onEnter={() => setLoginOpen(true)} /> : publicPage === 'about' ? <AboutPage onEnter={() => setLoginOpen(true)} /> : <>
          <section className="public-hero" id="home">
            <div className="hero-copy">
              <h1>Match donated winter supplies to shelters before temperatures drop.</h1>
              <p className="hero-lead">Track collection centre stock, prioritize urgent shelter requests, and verify every volunteer pickup and delivery with expiring QR codes.</p>
              <div className="hero-actions">
                <button className="primary-cta" onClick={() => setLoginOpen(true)}>Open relief workspace <IconArrowRight /></button>
                <a className="text-link" href="#how">See the workflow</a>
              </div>
            </div>
            <ProductPreview onEnter={() => setLoginOpen(true)} />
          </section>

          <section className="how-section" id="how">
            <h2>Three steps from donation to verified delivery.</h2>
            <p className="section-intro">Every allocation is reserved once, claimed by one volunteer, and confirmed on arrival.</p>
            <div className="steps">
              <article>
                <div className="step-icon"><IconBox size={20} /></div>
                <h3>Collect &amp; log stock</h3>
                <p>Collection points record incoming blankets, jackets, and sweaters so coordinators see real available counts.</p>
              </article>
              <article>
                <div className="step-icon"><IconMatch size={20} /></div>
                <h3>Match by urgency</h3>
                <p>Shelter shortages are ranked by urgency and proximity. Coordinators review quantities and approve each reservation.</p>
              </article>
              <article>
                <div className="step-icon"><IconTruck size={20} /></div>
                <h3>Claim &amp; verify handoffs</h3>
                <p>Volunteers claim open deliveries without double-booking, and QR scans confirm both pickup and shelter arrival.</p>
              </article>
            </div>
          </section>

          <section className="impact-band" id="impact">
            <div>
              <h2>Coordinate your winter relief network in one place.</h2>
              <p>Sign in as an NGO coordinator, collection centre manager, shelter coordinator, or volunteer.</p>
            </div>
            <button className="primary-cta" onClick={() => setLoginOpen(true)}>Sign in to WARMTH <IconArrowRight /></button>
          </section>
        </>}
      </main>
      <footer className="public-footer">
        <div className="footer-grid">
          <div className="footer-col">
            <a className="brand footer-brand" href="#home" onClick={e => { e.preventDefault(); setPublicPage('home'); }}>
                  <span>WARMTH<small>{t('Care that reaches everyone')}</small></span>
            </a>
            <p className="footer-desc">{t('Our mission is to coordinate winter essentials so warmth reaches every shelter with dignity and transparency.')}</p>
          </div>
          <div className="footer-col">
            <h4>{t('Quick Links')}</h4>
            <ul className="footer-links">
              <li><button onClick={() => setPublicPage('home')}>{t('How it works')}</button></li>
              <li><button onClick={() => setPublicPage('impact')}>{t('Our impact')}</button></li>
              <li><button onClick={() => setPublicPage('about')}>{t('About')}</button></li>
              <li><button onClick={() => setLoginOpen(true)}>{t('Sign in')}</button></li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© 2026 WARMTH · Winter Relief Coordination Network</span>
          <span>Together for a warmer winter.</span>
        </div>
      </footer>
      {loginOpen && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setLoginOpen(false); }}>
          <section className="login-modal">
            <button className="modal-close" onClick={() => setLoginOpen(false)} aria-label="Close"><IconClose /></button>
            <div className="login-brand">
                  <div><b>Sign in to WARMTH</b><small>Access your winter relief workspace</small></div>
            </div>
            {DEMO ? (
              <div className="role-options">
                {ACCOUNTS.map(a => (
                  <button key={a.sub} className="role-option" onClick={() => signIn(a)}>
                    <span className="role-avatar">{a.name.charAt(0)}</span>
                    <span><b>{a.name}</b><small>{t(ROLE_LABEL[a.role])}</small></span>
                    <IconArrowRight size={15} />
                  </button>
                ))}
              </div>
            ) : COGNITO_CONFIGURED ? (
              <form className="login-form" onSubmit={submitSignIn}>
                <label>
                  <span>Email address</span>
                  <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@organization.org" required autoComplete="username" />
                </label>
                <label>
                  <span>Password</span>
                  <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" required autoComplete="current-password" />
                </label>
                {authError && <p className="login-error" role="alert">{authError}</p>}
                <button type="submit" className="primary-cta login-submit" disabled={signingIn}>
                  {signingIn && <span className="spinner" aria-hidden="true" />}
                  {signingIn ? 'Signing in…' : 'Sign in'}
                  {!signingIn && <IconArrowRight size={15} />}
                </button>
              </form>
            ) : (
              <div className="login-unavailable">
                <b>Sign-in unavailable</b>
                <p>Account sign-in is not configured for this environment yet.</p>
              </div>
            )}
          </section>
        </div>
      )}
      {toastBox}
    </div>
  );

  return (
    <div className="workspace">
      <div id="google_translate_element" className="google-translate-hidden" aria-hidden="true" />
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <a className="brand sidebar-brand" href="#workspace" onClick={e => e.preventDefault()}>
          <span>WARMTH<small>Winter relief</small></span>
        </a>
        <div className="nav-list">
          {links.map(([id, label]) => (
            <button key={id} className={`side-link ${page === id ? 'selected' : ''}`} onClick={() => { setPage(id); setOpen(false); }}>
              <span className="nav-icon"><NavIcon id={id} /></span>
              {t(label)}
              {id === 'emergency' ? <span className="nav-alert" /> : null}
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-user">
            <span className="user-avatar">{user.name.charAt(0)}</span>
            <span><b>{user.name}</b><small>{t(ROLE_LABEL[user.role])}</small></span>
            <button title="Sign out" aria-label="Sign out" onClick={signOut}><IconSignOut /></button>
          </div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="workspace-header">
          <button className="mobile-menu" onClick={() => setOpen(!open)} aria-label="Toggle navigation"><IconMenu /></button>
          <h1 className="workspace-page-title">{t(currentTitle)}</h1>
          <div className="workspace-header-actions">
            {langBtn}
            <button className="profile-button" onClick={signOut} title="Sign out">
              <span className="user-avatar small-avatar">{user.name.charAt(0)}</span>
              <span>{user.name}</span>
              <IconSignOut size={15} />
            </button>
          </div>
        </header>
        <main className="workspace-content">
          {view()}
        </main>
        <footer className="workspace-footer">
          <span>WARMTH · Winter Relief Coordination Network</span>
          <span>Together for a warmer winter.</span>
        </footer>
      </div>
      {open && <button className="mobile-scrim" onClick={() => setOpen(false)} aria-label="Close navigation" />}
      {toastBox}
    </div>
  );
}
