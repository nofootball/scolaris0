import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, NavLink, useLocation, useNavigate, Link } from 'react-router-dom';
import './styles.css';
import { api, getToken, setToken, setSchoolCtx, getSchoolCtx } from './api';
import { SessionCtx, ToastProvider, useSession, ROLE_LABEL, Icon, initials, Loading, ago } from './ui';
import { Login, PublicPreinscription } from './pages/Public';

const Home = lazy(() => import('./pages/Home'));
const Admin = lazy(() => import('./pages/Admin'));
const Students = lazy(() => import('./pages/Students'));
const Timetable = lazy(() => import('./pages/Timetable'));
const Grades = lazy(() => import('./pages/Grades'));
const Homework = lazy(() => import('./pages/Homework'));
const Attendance = lazy(() => import('./pages/Attendance'));
const Calendar = lazy(() => import('./pages/Calendar'));
const Finance = lazy(() => import('./pages/Finance'));
const Messages = lazy(() => import('./pages/Messages'));
const Comms = lazy(() => import('./pages/Comms'));
const BI = lazy(() => import('./pages/BI'));
const Platform = lazy(() => import('./pages/Platform'));

const NAV = {
  staff: [
    ['Pilotage', [['/', 'Accueil', 'home'], ['/bi/general', 'Tableaux de bord BI', 'chart']]],
    ['Scolarité', [['/eleves', 'Élèves', 'users'], ['/preinscriptions', 'Pré-inscriptions', 'inbox'], ['/classes', 'Classes', 'grid'], ['/matieres', 'Matières', 'book'], ['/enseignants', 'Enseignants', 'user'], ['/affectations', 'Affectations', 'layers'], ['/salles', 'Salles', 'door'], ['/emploi-du-temps', 'Emploi du temps', 'clock']]],
    ['Pédagogie', [['/notes', 'Évaluations & notes', 'pen'], ['/devoirs', 'Devoirs', 'task'], ['/absences', 'Absences & retards', 'alert'], ['/calendrier', 'Calendrier scolaire', 'cal']]],
    ['Finances', [['/paiements', 'Paiements', 'money'], ['/tarifs', 'Grille tarifaire', 'list'], ['/depenses', 'Dépenses', 'file']]],
    ['Communication', [['/messages', 'Messagerie', 'mail'], ['/annonces', 'Annonces', 'mega'], ['/reclamations', 'Réclamations', 'inbox']]],
    ['Administration', [['/comptes', 'Comptes utilisateurs', 'shield'], ['/absences-enseignants', 'Absences enseignants', 'user'], ['/audit', 'Journal d\'audit', 'list']]],
  ],
  teacher: [
    ['Mon espace', [['/', 'Accueil', 'home'], ['/emploi-du-temps', 'Mon emploi du temps', 'clock'], ['/eleves', 'Mes élèves', 'users'], ['/calendrier', 'Calendrier', 'cal']]],
    ['Pédagogie', [['/notes', 'Évaluations & notes', 'pen'], ['/devoirs', 'Devoirs', 'task'], ['/absences', 'Appel & absences', 'alert']]],
    ['Communication', [['/messages', 'Messagerie', 'mail'], ['/annonces', 'Annonces', 'mega']]],
  ],
  accountant: [
    ['Mon espace', [['/', 'Accueil', 'home'], ['/bi/finance', 'Tableau financier', 'chart']]],
    ['Finances', [['/paiements', 'Paiements', 'money'], ['/tarifs', 'Grille tarifaire', 'list'], ['/depenses', 'Dépenses', 'file']]],
    ['Scolarité', [['/eleves', 'Élèves', 'users'], ['/preinscriptions', 'Pré-inscriptions', 'inbox']]],
    ['Communication', [['/messages', 'Messagerie', 'mail'], ['/annonces', 'Annonces', 'mega'], ['/reclamations', 'Réclamations', 'inbox']]],
  ],
  parent: [
    ['Suivi de mes enfants', [['/', 'Accueil', 'home'], ['/notes', 'Notes & bulletins', 'pen'], ['/devoirs', 'Devoirs', 'task'], ['/emploi-du-temps', 'Emploi du temps', 'clock'], ['/calendrier', 'Calendrier', 'cal'], ['/absences', 'Absences', 'alert'], ['/paiements', 'Paiements & reçus', 'money']]],
    ['Communication', [['/messages', 'Messagerie', 'mail'], ['/annonces', 'Annonces', 'mega'], ['/reclamations', 'Réclamations', 'inbox']]],
  ],
  student: [
    ['Mon espace', [['/', 'Accueil', 'home'], ['/emploi-du-temps', 'Emploi du temps', 'clock'], ['/devoirs', 'Mes devoirs', 'task'], ['/notes', 'Mes notes', 'pen'], ['/calendrier', 'Calendrier', 'cal']]],
    ['Communication', [['/messages', 'Messagerie', 'mail'], ['/annonces', 'Annonces', 'mega']]],
  ],
};
const navFor = (role) => (['admin', 'director', 'superadmin'].includes(role) ? NAV.staff : NAV[role] || []);

function Bell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0 });
  const nav = useNavigate();
  const load = useCallback(() => api('/notifications').then(setData).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  const click = async (n) => { if (!n.read_at) await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {}); setOpen(false); load(); if (n.link) nav(n.link); };
  return (
    <div className="dd">
      <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label={`Notifications (${data.unread} non lues)`}>
        <Icon name="bell" />{data.unread > 0 && <span className="dot">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="dd-menu">
          <div className="dd-h">Notifications<button className="btn link" style={{ marginLeft: 'auto', fontSize: 12.5 }} onClick={async () => { await api('/notifications/read-all', { method: 'POST' }); load(); }}>Tout marquer comme lu</button></div>
          <div className="dd-list">
            {data.items.length === 0 && <div className="empty">Aucune notification</div>}
            {data.items.map((n) => <div key={n.id} className={`dd-item ${n.read_at ? '' : 'unread'}`} onClick={() => click(n)}><b>{n.title}</b>{n.body && <div className="small">{n.body}</div>}<small>{ago(n.created_at)}</small></div>)}
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { me, logout } = useSession();
  const [open, setOpen] = useState(false);
  const name = `${me.user.first_name} ${me.user.last_name}`;
  return (
    <div className="dd">
      <button className="user-btn" onClick={() => setOpen((o) => !o)}><span className="avatar">{initials(name)}</span><span>{name}<small>{ROLE_LABEL[me.user.role]}</small></span></button>
      {open && (
        <div className="dd-menu" style={{ width: 240 }} onMouseLeave={() => setOpen(false)}>
          <div className="dd-h" style={{ fontSize: 14 }}>{me.user.email}</div>
          <Link className="menu-item" to="/profil" onClick={() => setOpen(false)}>Mon profil & mot de passe</Link>
          <button className="menu-item" onClick={logout}>Se déconnecter</button>
        </div>
      )}
    </div>
  );
}

function SchoolSwitch() {
  const { me, refresh } = useSession();
  const [schools, setSchools] = useState([]);
  useEffect(() => { api('/schools').then(setSchools).catch(() => {}); }, []);
  return (
    <div className="school-pill">
      <span className="muted small" style={{ color: 'var(--navy-300)' }}>Établissement consulté</span>
      <select value={getSchoolCtx() || ''} onChange={(e) => { setSchoolCtx(e.target.value || null); refresh(); }} aria-label="Établissement">
        <option value="">— Vue plateforme —</option>
        {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {me.school && <b style={{ marginTop: 6 }}>{me.school.city}</b>}
    </div>
  );
}

function Shell() {
  const { me } = useSession();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [loc.pathname]);
  const role = me.user.role;
  const groups = role === 'superadmin' && !me.school ? [] : navFor(role);
  const flat = groups.flatMap((g) => g[1]);
  const current = flat.find(([p]) => (p === '/' ? loc.pathname === '/' : loc.pathname.startsWith(p.split('/').slice(0, 2).join('/')))) || ['', 'Plateforme'];
  return (
    <div className="app">
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="brand"><div className="brand-mark">S</div><div><div className="brand-name">Scola<em>ris</em></div><div className="brand-sub">Registre scolaire</div></div></div>
        {role === 'superadmin' ? <SchoolSwitch /> : <div className="school-pill"><span style={{ color: 'var(--navy-300)' }}>Établissement</span><b>{me.school && me.school.name}</b><span style={{ color: 'var(--navy-300)' }}>{me.school && me.school.city} · {me.year}</span></div>}
        <nav className="nav" aria-label="Navigation principale">
          {role === 'superadmin' && (
            <div className="nav-group"><div className="nav-title"><i>00</i>Plateforme SaaS</div>
              <NavLink to="/plateforme" end><Icon name="school" />Vue d'ensemble</NavLink>
              <NavLink to="/etablissements"><Icon name="layers" />Établissements</NavLink>
            </div>
          )}
          {groups.map(([title, items], gi) => (
            <div className="nav-group" key={title}>
              <div className="nav-title"><i>{String(gi + 1).padStart(2, '0')}</i>{title}</div>
              {items.map(([to, label, ico]) => <NavLink key={to} to={to} end={to === '/'}><Icon name={ico} />{label}</NavLink>)}
            </div>
          ))}
        </nav>
        <div className="side-foot">Scolaris SaaS · v1.0<br />Données de démonstration fictives</div>
      </aside>
      <div className="main">
        <header className="top">
          <button className="icon-btn burger" onClick={() => setOpen((o) => !o)} aria-label="Menu"><Icon name="menu" /></button>
          <div className="crumbs">{me.school ? me.school.name : 'Plateforme Scolaris'} / <b>{current[1]}</b></div>
          <div className="spacer" />
          <span className="chip">{me.year}</span>
          {me.school && <Bell />}
          <UserMenu />
        </header>
        <main className="content">
          <Suspense fallback={<Loading />}>
            {role === 'superadmin' && !me.school ? (
              <Routes>
                <Route path="/etablissements" element={<Platform tab="schools" />} />
                <Route path="*" element={<Platform tab="overview" />} />
              </Routes>
            ) : (
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/plateforme" element={<Platform tab="overview" />} />
                <Route path="/etablissements" element={<Platform tab="schools" />} />
                <Route path="/bi/:name" element={<BI />} />
                <Route path="/eleves" element={<Students />} />
                <Route path="/eleves/:id" element={<Students />} />
                <Route path="/preinscriptions" element={<Admin page="preinscriptions" />} />
                <Route path="/classes" element={<Admin page="classes" />} />
                <Route path="/matieres" element={<Admin page="subjects" />} />
                <Route path="/enseignants" element={<Admin page="teachers" />} />
                <Route path="/affectations" element={<Admin page="assignments" />} />
                <Route path="/salles" element={<Admin page="rooms" />} />
                <Route path="/comptes" element={<Admin page="users" />} />
                <Route path="/absences-enseignants" element={<Admin page="teacherAbsences" />} />
                <Route path="/audit" element={<Admin page="audit" />} />
                <Route path="/profil" element={<Admin page="profile" />} />
                <Route path="/emploi-du-temps" element={<Timetable />} />
                <Route path="/notes" element={<Grades />} />
                <Route path="/devoirs" element={<Homework />} />
                <Route path="/devoirs/:id" element={<Homework />} />
                <Route path="/absences" element={<Attendance />} />
                <Route path="/calendrier" element={<Calendar />} />
                <Route path="/paiements" element={<Finance page="payments" />} />
                <Route path="/tarifs" element={<Finance page="fees" />} />
                <Route path="/depenses" element={<Finance page="expenses" />} />
                <Route path="/messages" element={<Messages />} />
                <Route path="/annonces" element={<Comms page="announcements" />} />
                <Route path="/reclamations" element={<Comms page="complaints" />} />
                <Route path="/notifications" element={<Comms page="notifications" />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function App() {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(!!getToken());
  const [child, setChild] = useState(null);
  const refresh = useCallback(() => {
    if (!getToken()) { setMe(null); setLoading(false); return Promise.resolve(); }
    return api('/auth/me').then((m) => { setMe(m); if (m.children && m.children.length) setChild((c) => (m.children.some((k) => k.id === c) ? c : m.children[0].id)); })
      .catch(() => { setToken(null); setMe(null); }).finally(() => setLoading(false));
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const logout = () => { setToken(null); setSchoolCtx(null); setMe(null); window.location.href = '/connexion'; };
  if (loading) return <Loading text="Ouverture du registre…" />;
  const session = { me, refresh, logout, child, setChild };
  return (
    <SessionCtx.Provider value={session}>
      <Routes>
        <Route path="/preinscription" element={<PublicPreinscription />} />
        <Route path="/connexion" element={me ? <Navigate to="/" replace /> : <Login onLogin={refresh} />} />
        <Route path="*" element={me ? <Shell key={me.school ? me.school.id : 'platform'} /> : <Navigate to="/connexion" replace />} />
      </Routes>
    </SessionCtx.Provider>
  );
}

if ('serviceWorker' in navigator && location.hostname !== 'localhost') navigator.serviceWorker.register('/sw.js').catch(() => {});
createRoot(document.getElementById('root')).render(<BrowserRouter><ToastProvider><App /></ToastProvider></BrowserRouter>);

