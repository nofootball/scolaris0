import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, setToken, setSchoolCtx } from '../api';
import { Field } from '../ui';

const DEMO = [['admin', 'Administrateur'], ['directeur', 'Directeur'], ['enseignant', 'Enseignant'], ['comptable', 'Comptable'], ['parent', 'Parent'], ['eleve', 'Élève']];

export function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [schools, setSchools] = useState([]);
  const [slug, setSlug] = useState('chebbi');
  useEffect(() => { api('/public/schools').then(setSchools).catch(() => {}); }, []);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await api('/auth/login', { method: 'POST', body: { email, password } });
      setToken(r.token); setSchoolCtx(null); await onLogin();
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  const fill = (who) => { setEmail(who === 'superadmin' ? 'superadmin@scolaris.demo' : `${who}@${slug}.demo`); setPassword('Demo@2026'); };
  return (
    <div className="auth">
      <div className="auth-art">
        <div className="brand" style={{ padding: 0 }}><div className="brand-mark">S</div><div><div className="brand-name">Scola<em>ris</em></div><div className="brand-sub">Registre scolaire · SaaS</div></div></div>
        <h1>Le registre <em>vivant</em> de vos écoles.</h1>
        <p>Élèves, notes, emplois du temps, paiements, devoirs et messagerie — réunis dans un seul espace, avec un module d'aide à la décision pour anticiper plutôt que constater.</p>
        <div className="auth-figs">
          <div><b>{schools.length || 4}</b><span>Établissements</span></div>
          <div><b>10</b><span>Tableaux de bord</span></div>
          <div><b>6</b><span>Profils d'accès</span></div>
        </div>
      </div>
      <div className="auth-form">
        <div className="kicker"><i>§ 01</i>Connexion sécurisée</div>
        <h2>Bienvenue.</h2>
        <p className="muted" style={{ marginTop: 6 }}>Connectez-vous avec vos identifiants personnels.</p>
        <form onSubmit={submit} className="mt16">
          <Field label="Adresse e-mail" required><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
          <Field label="Mot de passe" required><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          {err && <div className="alert danger"><span className="ai">!</span>{err}</div>}
          <button className="btn" style={{ width: '100%', height: 42, justifyContent: 'center' }} disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
        </form>
        <div className="card mt24" style={{ padding: 16 }}>
          <div className="row-flex" style={{ marginBottom: 10 }}>
            <span className="stat-l">Comptes de démonstration</span>
            <select value={slug} onChange={(e) => setSlug(e.target.value)} style={{ marginLeft: 'auto', fontSize: 12.5, padding: '4px 6px' }} aria-label="École de démonstration">
              {schools.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
            </select>
          </div>
          <div className="demo-grid">
            {DEMO.map(([k, l]) => <button key={k} type="button" onClick={() => fill(k)}><b>{l}</b><span className="muted">{k}@</span></button>)}
          </div>
          <button type="button" className="btn ghost sm mt8" style={{ width: '100%', justifyContent: 'center' }} onClick={() => fill('superadmin')}>Super administrateur de la plateforme</button>
          <p className="small muted" style={{ margin: '10px 0 0' }}>Mot de passe temporaire : <span className="mono">Demo@2026</span> — données fictives.</p>
        </div>
        <p className="small mt16">Nouvelle famille ? <Link to="/preinscription">Remplir le formulaire de pré-inscription →</Link></p>
      </div>
    </div>
  );
}

export function PublicPreinscription() {
  const [schools, setSchools] = useState([]);
  const [v, setV] = useState({ school_id: '', child_first_name: '', child_last_name: '', birth_date: '', gender: '', level: '1ère année', parent_name: '', parent_email: '', parent_phone: '', city: '', medical_notes: '' });
  const [done, setDone] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { api('/public/schools').then((s) => { setSchools(s); if (s[0]) setV((x) => ({ ...x, school_id: s[0].id })); }).catch(() => {}); }, []);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault(); setErr(null);
    try { await api('/public/preinscription', { method: 'POST', body: v }); setDone(true); } catch (ex) { setErr(ex.message); }
  };
  return (
    <div className="public-wrap">
      <div className="public-card">
        <div className="brand" style={{ padding: '0 0 20px' }}><div className="brand-mark" style={{ borderColor: 'var(--navy-800)', color: 'var(--navy-800)' }}>S</div><div><div className="brand-name">Scola<em style={{ color: 'var(--gold)' }}>ris</em></div><div className="brand-sub" style={{ color: 'var(--muted)' }}>Pré-inscription en ligne</div></div></div>
        <div className="card">
          <div className="card-h"><h3>Formulaire de pré-inscription</h3><span className="sub">Votre demande sera étudiée par l'administration de l'établissement.</span></div>
          <div className="card-b">
            {done ? (
              <div className="alert ok"><span className="ai">✓</span><div><b>Demande envoyée.</b> L'établissement vous contactera après validation. Vos identifiants parent vous seront communiqués à l'acceptation du dossier.<div className="mt8"><Link to="/connexion">Retour à la connexion</Link></div></div></div>
            ) : (
              <form onSubmit={submit} className="form-grid">
                <Field label="Établissement" required full><select value={v.school_id} onChange={set('school_id')}>{schools.map((s) => <option key={s.id} value={s.id}>{s.name} — {s.city}</option>)}</select></Field>
                <Field label="Prénom de l'enfant" required><input value={v.child_first_name} onChange={set('child_first_name')} required /></Field>
                <Field label="Nom de l'enfant" required><input value={v.child_last_name} onChange={set('child_last_name')} required /></Field>
                <Field label="Date de naissance"><input type="date" value={v.birth_date} onChange={set('birth_date')} /></Field>
                <Field label="Sexe"><select value={v.gender} onChange={set('gender')}><option value="">—</option><option value="F">Fille</option><option value="M">Garçon</option></select></Field>
                <Field label="Niveau demandé"><select value={v.level} onChange={set('level')}>{['1ère année', '2ème année', '3ème année', '4ème année', '5ème année', '6ème année'].map((l) => <option key={l}>{l}</option>)}</select></Field>
                <Field label="Ville / quartier"><input value={v.city} onChange={set('city')} /></Field>
                <Field label="Nom du parent / tuteur" required><input value={v.parent_name} onChange={set('parent_name')} required /></Field>
                <Field label="Téléphone"><input value={v.parent_phone} onChange={set('parent_phone')} /></Field>
                <Field label="E-mail du parent" hint="Servira à créer votre compte parent" full><input type="email" value={v.parent_email} onChange={set('parent_email')} /></Field>
                <Field label="Antécédents médicaux / allergies" full><textarea value={v.medical_notes} onChange={set('medical_notes')} /></Field>
                {err && <div className="alert danger full"><span className="ai">!</span>{err}</div>}
                <div className="full btn-row"><button className="btn">Envoyer la demande</button><Link className="btn ghost" to="/connexion">Annuler</Link></div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
