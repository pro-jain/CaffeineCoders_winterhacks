import { useEffect, useMemo, useState } from 'react';
import { DEMO, User, setUser } from './api';
import { getLang, setLang, t } from './i18n';
import * as P from './pages';
import './styles.css';

const ACCOUNTS: User[] = [
  { role: 'NGO_ADMIN', sub: 'network-admin', name: 'NGO Administrator' },
  { role: 'COLLECTION_CENTRE', entity: 'Centre-North', sub: 'centre-north-manager', name: 'Collection Centre Manager' },
  { role: 'SHELTER', entity: 'Shelter-A', sub: 'shelter-home-coordinator', name: 'Shelter Coordinator' },
  { role: 'VOLUNTEER', sub: 'volunteer-01', name: 'Volunteer' },
];
const NAV: Record<string, [string, string][]> = {
  NGO_ADMIN: [['overview','Overview'],['recs','Smart matching'],['emergency','Emergency response'],['map','Relief map'],['requests','Shelter requests'],['inventory','Inventory'],['audit','Activity & audit']],
  COLLECTION_CENTRE: [['inventory','Inventory'],['scan','QR verification']],
  SHELTER: [['requests','Supply requests'],['scan','Confirm delivery']],
  VOLUNTEER: [['tasks','Available deliveries'],['mine','My deliveries'],['map','Relief map']],
};
const ICONS: Record<string,string> = { overview:'📊',recs:'🧭',emergency:'🚨',map:'📍',requests:'🏠',inventory:'📦',audit:'🧾',scan:'📷',tasks:'🚚',mine:'🧤' };
const ROLE_LABEL: Record<string,string> = { NGO_ADMIN:'NGO administrator',COLLECTION_CENTRE:'Collection centre manager',SHELTER:'Shelter coordinator',VOLUNTEER:'Volunteer' };

function ImpactPage({ onEnter }: { onEnter: () => void }) { return <div className="editorial-page"><section className="editorial-hero impact-hero"><div><span className="section-kicker">COMMUNITY IMPACT</span><h1>Warmth travels further when people work together.</h1><p>WARMTH connects collection points, shelter teams and volunteers so donated essentials can move with clarity and care.</p><button className="primary-cta" onClick={onEnter}>Explore the network →</button></div><img src="https://elcomercio.pe/resizer/v2/6ZK6EF52NFD5HHR73E6Z7VZ7CE.jpg?auth=57233808ed0816681151f735bca3464080a5e25749416501b0eccdacc023bf7e&height=800&quality=75&smart=true&width=1197" alt="Volunteers distributing warm blankets during winter relief" /></section><section className="impact-metrics"><article><b>3</b><span>collection points represented</span></article><article><b>3</b><span>shelter homes represented</span></article><article><b>1</b><span>connected delivery workflow</span></article></section><p className="sample-note">Illustrative prototype scenario: the locations and counts shown here are sample records, not confirmed partner organisations or live impact figures.</p><section className="network-pair"><div><span className="section-kicker">COLLECTION NETWORK</span><h2>Connected collection points</h2><ul><li>North Community Collection Point</li><li>West Community Collection Point</li><li>East Community Collection Point</li></ul></div><div><span className="section-kicker">SHELTER PARTNERS</span><h2>Shelter homes represented</h2><ul><li>Hope Shelter Home</li><li>Community Care Home</li><li>Sunrise Shelter Home</li></ul></div></section><section className="story-grid"><article><img src="https://muslimhands.org.uk/media/30ynirh2/gam00019.jpg?height=800&v=1dc2d5ddb188d20&width=1440" alt="Community volunteers sorting donated goods"/><div><span className="section-kicker">COLLECTION POINTS</span><h2>Many hands, one shared stock view.</h2><p>Collection teams record blankets, jackets and other essentials as they arrive. Coordinators can see available, reserved and delivered quantities without relying on scattered messages or spreadsheets.</p></div></article><article><img src="https://live.staticflickr.com/65535/54996677821_d0f24e9ebc_h.jpg" alt="Warm winter clothing prepared for distribution"/><div><span className="section-kicker">SHELTER HOMES</span><h2>Supplies follow the needs reported by shelters.</h2><p>Shelter coordinators share what is needed and how urgently. Matching helps route suitable stock, while confirmed handoffs create a traceable record of support.</p></div></article></section><section className="journey-card"><div><span className="section-kicker">AN EXAMPLE JOURNEY</span><h2>From a donated jacket to a warmer night.</h2><p>A collection team records a bundle of jackets. A shelter reports a shortage. The network reserves the right quantity, a volunteer claims the pickup, and both handoffs are verified before the delivery is marked complete.</p></div><img src="https://boldhope.org/images/boldhope-local/homelessness.webp" alt="Warm winter clothing ready to be shared"/></section></div> }
function AboutPage({ onEnter }: { onEnter: () => void }) { return <div className="editorial-page"><section className="editorial-hero"><div><span className="section-kicker">ABOUT WARMTH</span><h1>A clearer way to coordinate winter relief.</h1><p>WARMTH is a coordination platform concept designed to connect the people who collect donations with the shelters that need them and the volunteers who deliver them.</p><button className="primary-cta" onClick={onEnter}>Open the platform →</button></div><img src="https://www.e-pao.org/galleries/images/misc/2025/11/TSF_20251117_2.jpg" alt="Volunteers distributing warm winter essentials at a relief camp"/></section><section className="about-pillars"><article><b>01 · Visibility</b><h2>Know what is available.</h2><p>Collection points maintain item-level stock, including quantities available, reserved, picked up and delivered.</p></article><article><b>02 · Coordination</b><h2>Match need with supply.</h2><p>Shelter requests and stock availability inform suggested allocations. Coordinators remain in control of decisions.</p></article><article><b>03 · Accountability</b><h2>Verify each handoff.</h2><p>Volunteers claim tasks and QR verification records pickup and delivery transitions.</p></article></section></div> }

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
  const [user,setU] = useState<User|null>(null);
  useEffect(() => {
    // Re-attach the translator after switching between the public site and workspace.
    const w = window as any;
    if (w.google?.translate?.TranslateElement) {
      const timer = window.setTimeout(() => w.googleTranslateElementInit?.(), 120);
      return () => window.clearTimeout(timer);
    }
  }, [user]);
  const [page,setPage] = useState('');
  const [open,setOpen] = useState(false);
  const [loginOpen,setLoginOpen] = useState(false);
  const [publicPage,setPublicPage] = useState<'home'|'impact'|'about'>('home');
  const [,bump] = useState(0);
  const [toasts,setToasts] = useState<any[]>([]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const select = document.querySelector<HTMLSelectElement>('.goog-te-combo');
      const saved = localStorage.getItem('warmth.lang') || 'en';
      if (select && saved !== 'en') { select.value = saved; select.dispatchEvent(new Event('change')); }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [page, publicPage]);
  useEffect(()=>{const h=(e:any)=>{const id=Math.random();setToasts(x=>[...x,{id,...e.detail}]);setTimeout(()=>setToasts(x=>x.filter(y=>y.id!==id)),4500);};window.addEventListener('toast',h);return()=>window.removeEventListener('toast',h);},[]);
  const signIn=(u:User)=>{setUser(u);setU(u);setPage(NAV[u.role][0][0]);setLoginOpen(false);};
  const signOut=()=>{setUser(null);setU(null);setPage('');setOpen(false);};
  const lang=(l:'en'|'hi'|'te'|'gu')=>{
    localStorage.setItem('warmth.lang', l);
    setLang(l as any);
    const apply = () => {
      const select = document.querySelector<HTMLSelectElement>('.goog-te-combo');
      if (select) { select.value = l; select.dispatchEvent(new Event('change')); }
      else if (l === 'en') { document.cookie = 'googtrans=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/'; window.location.reload(); }
    };
    apply();
    if (l !== 'en' && !document.querySelector('.goog-te-combo')) window.setTimeout(apply, 900);
    bump(n=>n+1);
  };
  const links=useMemo(()=>user?NAV[user.role]||[]:[],[user]);
  const view=()=>{if(!user)return null;const k=`${user.sub}-${page}`;switch(page){
    case'overview':return <P.Overview key={k}/>;case'recs':return <P.Recs key={k}/>;case'emergency':return <P.EmergencyPage key={k}/>;
    case'map':return <P.MapPage key={k} admin={user.role==='NGO_ADMIN'}/>;case'requests':return <P.Requests key={k} user={user}/>;
    case'inventory':return <P.Inventory key={k} user={user}/>;case'audit':return <P.Audit key={k}/>;
    case'scan':return <P.ScanPage key={k} kind={user.role==='SHELTER'?'deliver':'pickup'}/>;
    case'tasks':return <P.Tasks key={k}/>;case'mine':return <P.MyTasks key={k}/>;default:return null;}};
  const toastBox=<div className="toasts" aria-live="polite">{toasts.map(x=><div key={x.id} className={`toast ${x.bad?'bad':''}`}>{x.m}</div>)}</div>;
  const langBtn=<select className="language-btn language-select" aria-label="Select language" value={getLang()} onChange={e=>lang(e.target.value as 'en'|'hi'|'te'|'gu')}><option value="en">English</option><option value="hi">हिन्दी</option><option value="gu">ગુજરાતી</option><option value="te">తెలుగు</option></select>;

  if(!user)return <div className="public-site"><div id="google_translate_element" className="google-translate-hidden" aria-hidden="true"/>
    <header className="public-header"><a className="brand" href="#home" onClick={e=>{e.preventDefault();setLoginOpen(false);}}><span className="brand-mark">W</span><span>WARMTH<small>WINTER RELIEF NETWORK</small></span></a><nav className="public-nav"><button onClick={()=>setPublicPage('home')}>How it works</button><button onClick={()=>setPublicPage('impact')}>Our impact</button><button onClick={()=>setPublicPage('about')}>About</button></nav><div className="header-actions">{langBtn}<button className="sign-in-btn" onClick={()=>setLoginOpen(true)}>Sign in <span>→</span></button></div></header>
    <main>
      {publicPage === 'impact' ? <ImpactPage onEnter={()=>setLoginOpen(true)}/> : publicPage === 'about' ? <AboutPage onEnter={()=>setLoginOpen(true)}/> : <>
      <section className="public-hero" id="home"><div className="hero-copy"><div className="eyebrow"><span/> WINTER RELIEF, BETTER CONNECTED</div><h1>Warmth should reach <em>everyone.</em></h1><p className="hero-lead">A coordinated network connecting donated winter essentials with the shelters and communities that need them most.</p><div className="hero-actions"><button className="primary-cta" onClick={()=>setLoginOpen(true)}>Access the platform <span>→</span></button><a className="text-link" href="#how">See how it works ↓</a></div><div className="trust-line"><span>✓</span> Transparent coordination&nbsp; · &nbsp;Verified deliveries&nbsp; · &nbsp;Community powered</div></div><div className="hero-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="warmth-illustration"><div className="sun"/><div className="hill hill-back"/><div className="hill hill-front"/><div className="house">⌂</div><div className="scarf">〰</div></div><div className="floating-note note-top"><span className="note-icon">✦</span><span><b>Needs matched</b><small>Supplies routed with purpose</small></span></div><div className="floating-note note-bottom"><span className="note-check">✓</span><span><b>Delivery verified</b><small>Every handoff accounted for</small></span></div></div></section>
      <section className="principles" id="about"><div><span className="principle-icon">◎</span><b>Needs-led</b><p>Prioritize real, reported shelter needs.</p></div><div><span className="principle-icon">⇄</span><b>Coordinated</b><p>Connect centres, shelters and volunteers.</p></div><div><span className="principle-icon">✓</span><b>Accountable</b><p>Track every donation through delivery.</p></div></section>
      <section className="how-section" id="how"><div className="section-kicker">A CLEARER PATH TO RELIEF</div><h2>From donation to doorstep.</h2><p className="section-intro">One connected workflow helps winter essentials reach the right place at the right time.</p><div className="steps"><article><span>01</span><div className="step-icon">▣</div><h3>Collect</h3><p>Centres register donations and keep inventory up to date.</p></article><article><span>02</span><div className="step-icon">✧</div><h3>Match</h3><p>Shelter requests are matched to available supplies by urgency and fit.</p></article><article><span>03</span><div className="step-icon">⇢</div><h3>Deliver</h3><p>Volunteers claim deliveries and verify each handoff with QR codes.</p></article></div></section>
      <section className="impact-band" id="impact"><div><div className="section-kicker light">BUILT FOR COLLECTIVE ACTION</div><h2>Make every contribution count.</h2><p>Bring the people, supplies and information together to make winter relief more coordinated and transparent.</p></div><button className="light-cta" onClick={()=>setLoginOpen(true)}>Enter WARMTH <span>→</span></button></section>
    </>}
    </main>
    <footer className="public-footer"><a className="brand footer-brand" href="#home"><span className="brand-mark">W</span><span>WARMTH<small>WINTER RELIEF NETWORK</small></span></a><span>Coordinating care. Delivering warmth.</span><span>© WARMTH · Community relief coordination</span></footer>
    {loginOpen&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setLoginOpen(false);}}><section className="login-modal"><button className="modal-close" onClick={()=>setLoginOpen(false)} aria-label="Close">×</button><div className="login-brand"><span className="brand-mark">W</span><div><b>Welcome to WARMTH</b><small>Sign in to your relief workspace</small></div></div>{DEMO?<><div className="workspace-select-label">CHOOSE YOUR WORKSPACE</div><p className="login-help">Select the role that matches your work with the winter-relief network.</p><div className="role-options">{ACCOUNTS.map(a=><button key={a.sub} className="role-option" onClick={()=>signIn(a)}><span className="role-avatar">{a.name.charAt(0)}</span><span><b>{a.name}</b><small>{t(ROLE_LABEL[a.role])}</small></span><i>→</i></button>)}</div></>:<div className="login-unavailable"><b>Authentication setup required</b><p>Connect the configured sign-in provider to enable account access.</p></div>}<p className="login-foot">Secure access for registered relief partners and volunteers.</p></section></div>}{toastBox}</div>;

  return <div className="workspace"><div id="google_translate_element" className="google-translate-hidden" aria-hidden="true"/><aside className={`sidebar ${open?'sidebar-open':''}`}><a className="brand sidebar-brand" href="#workspace" onClick={e=>e.preventDefault()}><span className="brand-mark">W</span><span>WARMTH<small>RELIEF NETWORK</small></span></a><div className="workspace-label">WORKSPACE</div><div className="nav-list">{links.map(([id,label])=><button key={id} className={`side-link ${page===id?'selected':''}`} onClick={()=>{setPage(id);setOpen(false);}}><span className="nav-icon">{ICONS[id]||'·'}</span>{t(label)}{id==='emergency'?<span className="nav-alert"/>:null}</button>)}</div><div className="sidebar-bottom"><div className="help-card"><span>✦</span><b>Here to help</b><p>Keep your community connected and informed.</p></div><div className="sidebar-user"><span className="user-avatar">{user.name.charAt(0)}</span><span><b>{user.name}</b><small>{t(ROLE_LABEL[user.role])}</small></span><button title="Sign out" onClick={signOut}>↗</button></div></div></aside>
    <div className="workspace-main"><header className="workspace-header"><button className="mobile-menu" onClick={()=>setOpen(!open)} aria-label="Toggle navigation">☰</button><div className="breadcrumb"><span>WARMTH</span><b>/</b>{links.find(x=>x[0]===page)?.[1]||'Workspace'}</div><div className="workspace-header-actions">{langBtn}<button className="notification-btn" title="Notifications" onClick={()=>window.dispatchEvent(new CustomEvent('toast',{detail:{m:'No new notifications.'}}))}>🔔</button><span className="header-divider"/><button className="profile-button" onClick={signOut}><span className="user-avatar small-avatar">{user.name.charAt(0)}</span><span>{user.name}</span><b>⌄</b></button></div></header><main className="workspace-content"><div className="page-context"><div><div className="context-kicker">{t(ROLE_LABEL[user.role]).toUpperCase()} WORKSPACE</div><h1>{links.find(x=>x[0]===page)?.[1]||'Workspace'}</h1></div><div className="context-date">WARMTH <span>•</span> Relief coordination</div></div><div className="workspace-visual"><div className="workspace-visual-copy"><span>COMMUNITY RELIEF NETWORK</span><b>Every warm layer, accounted for.</b><small>Live coordination · Verified handoffs · Needs-led support</small></div><img src="https://dkprodimages.gumlet.io/adhikar10012022_1.jpg?dpr=2.6&format=webp&w=376" alt="A winter blanket being handed to someone in need" /></div>{view()}</main><footer className="workspace-footer"><span>WARMTH · Winter Relief Coordination Network</span><span>Working together to deliver warmth.</span></footer></div>{open&&<button className="mobile-scrim" onClick={()=>setOpen(false)} aria-label="Close navigation"/>}{toastBox}</div>;
}
