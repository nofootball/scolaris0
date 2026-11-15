import React, { useState } from 'react';
import CrudPage, { useOptions, LEVELS, CrudForm } from '../CrudPage';
import { api } from '../api';
import { Badge, Card, PageHeader, Table, useFetch, useSession, useToast, Loading, fmtDate, fmtDateTime, ROLE_LABEL, ago, Field, Modal, Seg } from '../ui';

const isStaff = (role) => ['admin', 'director', 'superadmin'].includes(role);

function Classes() {
  const o = useOptions(); const { me } = useSession();
  return (
    <CrudPage n="02" kicker="Scolarité" title="Classes" desc="Niveaux, sections, capacité d'accueil et enseignant titulaire. La suppression est refusée tant que des élèves sont affectés."
      endpoint="/classes" canWrite={isStaff(me.user.role)} label={(r) => r.name}
      columns={[
        { key: 'name', label: 'Classe', className: 'strong' }, { key: 'level', label: 'Niveau' }, { key: 'section', label: 'Section' },
        { key: 'student_count', label: 'Effectif', num: true, render: (r) => <span className={r.student_count > r.capacity ? 'down' : ''}>{r.student_count} / {r.capacity}</span>, sort: (r) => r.student_count / r.capacity },
        { key: 'fill', label: 'Remplissage', nosort: true, render: (r) => { const p = Math.round((r.student_count / r.capacity) * 100); return <Badge tone={p > 100 ? 'bad' : p < 65 ? 'warn' : 'ok'}>{p > 100 ? '! Surchargée' : p < 65 ? 'Sous-remplie' : 'Normal'} · {p}%</Badge>; } },
        { key: 'homeroom_teacher', label: 'Titulaire' }, { key: 'room_name', label: 'Salle' }, { key: 'annee_scolaire', label: 'Année', className: 'mono small' },
      ]}
      fields={[
        { key: 'name', label: 'Nom de la classe', required: true }, { key: 'level', label: 'Niveau', type: 'select', options: LEVELS, required: true },
        { key: 'section', label: 'Section' }, { key: 'capacity', label: 'Capacité maximale', type: 'number', default: 28, required: true },
        { key: 'homeroom_teacher_id', label: 'Enseignant titulaire', type: 'select', options: o.teachers }, { key: 'room_id', label: 'Salle attitrée', type: 'select', options: o.rooms },
        { key: 'annee_scolaire', label: 'Année scolaire', default: me.year, required: true },
      ]} />
  );
}

function Subjects() {
  const { me } = useSession();
  return (
    <CrudPage n="03" kicker="Scolarité" title="Matières" desc="Coefficients utilisés pour le calcul des moyennes générales. Suppression impossible si des notes ou des affectations y sont rattachées."
      endpoint="/subjects" canWrite={isStaff(me.user.role)}
      columns={[
        { key: 'name', label: 'Matière', className: 'strong', render: (r) => <span className="row-flex"><span className="dot-c" style={{ background: r.color }} />{r.name}</span> },
        { key: 'coefficient', label: 'Coefficient', num: true }, { key: 'level', label: 'Niveau concerné' }, { key: 'assignment_count', label: 'Affectations', num: true },
      ]}
      fields={[{ key: 'name', label: 'Nom', required: true }, { key: 'coefficient', label: 'Coefficient', type: 'number', required: true, default: 1 }, { key: 'level', label: 'Niveau concerné', default: 'Tous niveaux' }, { key: 'color', label: 'Couleur (hex)', default: '#1F3A6B' }]} />
  );
}

function Rooms() {
  const { me } = useSession();
  return (
    <CrudPage n="04" kicker="Scolarité" title="Salles" endpoint="/rooms" canWrite={isStaff(me.user.role)}
      columns={[{ key: 'name', label: 'Salle', className: 'strong' }, { key: 'type', label: 'Type' }, { key: 'capacity', label: 'Capacité', num: true },
        { key: 'slot_count', label: 'Créneaux / sem.', num: true }, { key: 'available', label: 'Disponibilité', render: (r) => <Badge tone={r.available ? 'ok' : 'bad'}>{r.available ? 'Disponible' : 'Indisponible'}</Badge> }]}
      fields={[{ key: 'name', label: 'Nom', required: true }, { key: 'type', label: 'Type', type: 'select', options: ['Salle de classe', 'Laboratoire', 'Atelier', 'Sport', 'Polyvalente'].map((x) => ({ value: x, label: x })), default: 'Salle de classe' },
        { key: 'capacity', label: 'Capacité', type: 'number', default: 30 }, { key: 'available', label: 'Salle disponible', type: 'checkbox', default: true }]} />
  );
}

function Teachers() {
  const { me } = useSession();
  return (
    <CrudPage n="05" kicker="Ressources humaines" title="Enseignants" desc="La charge horaire est calculée à partir de l'emploi du temps." endpoint="/teachers" canWrite={isStaff(me.user.role)}
      label={(r) => `${r.first_name} ${r.last_name}`}
      columns={[{ key: 'last_name', label: 'Nom', className: 'strong', render: (r) => `${r.last_name} ${r.first_name}` }, { key: 'specialty', label: 'Spécialité' }, { key: 'subjects', label: 'Matières enseignées', render: (r) => <span className="small">{r.subjects || '—'}</span> },
        { key: 'weekly_hours', label: 'Charge', num: true, render: (r) => <span className={r.weekly_hours > r.max_hours ? 'down' : ''}>{r.weekly_hours} / {r.max_hours} h</span> },
        { key: 'account_email', label: 'Compte', render: (r) => (r.account_email ? <span className="small mono">{r.account_email}</span> : <Badge tone="muted">Sans compte</Badge>) }, { key: 'phone', label: 'Téléphone', className: 'small' }]}
      fields={[{ key: 'first_name', label: 'Prénom', required: true }, { key: 'last_name', label: 'Nom', required: true }, { key: 'email', label: 'E-mail', type: 'email' }, { key: 'phone', label: 'Téléphone' },
        { key: 'specialty', label: 'Spécialité' }, { key: 'hire_date', label: "Date d'embauche", type: 'date' }, { key: 'max_hours', label: 'Heures max / semaine', type: 'number', default: 24 },
        { key: 'create_account', label: 'Créer un compte de connexion (mot de passe temporaire Demo@2026)', type: 'checkbox', full: true, hidden: (v) => !!v.id }]} />
  );
}

function Assignments() {
  const o = useOptions(); const { me } = useSession();
  return (
    <CrudPage n="06" kicker="Pédagogie" title="Affectations" desc="Association matière ↔ enseignant ↔ classe. Un enseignant peut être associé à plusieurs matières et classes." endpoint="/assignments" canWrite={isStaff(me.user.role)}
      label={(r) => `${r.teacher} — ${r.subject} (${r.class_name})`}
      columns={[{ key: 'class_name', label: 'Classe', className: 'strong' }, { key: 'subject', label: 'Matière' }, { key: 'teacher', label: 'Enseignant' }, { key: 'hours_per_week', label: 'H / semaine', num: true }]}
      fields={[{ key: 'teacher_id', label: 'Enseignant', type: 'select', options: o.teachers, required: true }, { key: 'subject_id', label: 'Matière', type: 'select', options: o.subjects, required: true },
        { key: 'class_id', label: 'Classe', type: 'select', options: o.classes, required: true }, { key: 'hours_per_week', label: 'Heures / semaine', type: 'number', default: 2 }]} />
  );
}

function Users() {
  const [role, setRole] = useState('');
  const students = useFetch('/students');
  const teachers = useFetch('/teachers');
  return (
    <CrudPage n="07" kicker="Administration" title="Comptes utilisateurs" desc="Chaque profil dispose de droits spécifiques (RBAC). Les mots de passe sont chiffrés (bcrypt)."
      endpoint="/users" listPath={`/users${role ? `?role=${role}` : ''}`} label={(r) => r.email}
      search={(r) => `${r.first_name} ${r.last_name} ${r.email} ${r.children || ''}`}
      filters={<select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filtrer par rôle"><option value="">Tous les rôles</option>{Object.entries(ROLE_LABEL).filter(([k]) => k !== 'superadmin').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
      toForm={(r) => ({ ...r, password: '' })}
      columns={[{ key: 'last_name', label: 'Nom', className: 'strong', render: (r) => `${r.first_name} ${r.last_name}` }, { key: 'role', label: 'Rôle', render: (r) => <Badge tone={['admin', 'director'].includes(r.role) ? 'navy' : ''}>{ROLE_LABEL[r.role]}</Badge> },
        { key: 'email', label: 'Identifiant', className: 'mono small' }, { key: 'children', label: 'Enfant(s)', className: 'small' },
        { key: 'last_login', label: 'Dernière connexion', render: (r) => <span className="small">{ago(r.last_login)}</span>, sort: (r) => r.last_login || '' },
        { key: 'active', label: 'Statut', render: (r) => <Badge tone={r.active ? 'ok' : 'bad'}>{r.active ? 'Actif' : 'Désactivé'}</Badge> }]}
      fields={[{ key: 'role', label: 'Rôle', type: 'select', required: true, options: Object.entries(ROLE_LABEL).filter(([k]) => k !== 'superadmin').map(([value, label]) => ({ value, label })), hidden: (v) => !!v.id },
        { key: 'first_name', label: 'Prénom', required: true }, { key: 'last_name', label: 'Nom', required: true }, { key: 'email', label: 'E-mail (identifiant)', type: 'email', required: true }, { key: 'phone', label: 'Téléphone' },
        { key: 'password', label: 'Mot de passe', type: 'password', hint: 'Laisser vide : Demo@2026 (création) / inchangé (modification)' },
        { key: 'student_id', label: 'Élève rattaché', type: 'select', options: (students.data || []).map((s) => ({ value: s.id, label: `${s.last_name} ${s.first_name} (${s.class_name || '—'})` })), hidden: (v) => !!v.id || !['parent', 'student'].includes(v.role) },
        { key: 'teacher_id', label: 'Fiche enseignant', type: 'select', options: (teachers.data || []).filter((t) => !t.account_email).map((t) => ({ value: t.id, label: `${t.last_name} ${t.first_name}` })), hidden: (v) => !!v.id || v.role !== 'teacher' },
        { key: 'active', label: 'Compte actif', type: 'checkbox', hidden: (v) => !v.id }]} />
  );
}

function TeacherAbsences() {
  const o = useOptions();
  return (
    <CrudPage n="08" kicker="Ressources humaines" title="Absences des enseignants" desc="Suivi des absences et des remplacements." endpoint="/teacher-absences" label={(r) => `${r.teacher} (${r.date})`}
      columns={[{ key: 'date', label: 'Date', render: (r) => fmtDate(r.date) }, { key: 'teacher', label: 'Enseignant', className: 'strong' }, { key: 'hours', label: 'Heures', num: true }, { key: 'reason', label: 'Motif' },
        { key: 'replacement', label: 'Remplaçant', render: (r) => (r.replacement ? r.replacement : <Badge tone="warn">Non remplacé</Badge>) }]}
      fields={[{ key: 'teacher_id', label: 'Enseignant', type: 'select', options: o.teachers, required: true }, { key: 'date', label: 'Date', type: 'date', required: true }, { key: 'hours', label: 'Heures', type: 'number', default: 4 },
        { key: 'reason', label: 'Motif' }, { key: 'replaced_by', label: 'Remplacé par', type: 'select', options: o.teachers }]} />
  );
}

function Preinscriptions() {
  const { data, loading, reload } = useFetch('/preinscriptions');
  const o = useOptions(); const toast = useToast(); const { me } = useSession();
  const [accept, setAccept] = useState(null);
  const decide = async (p, decision, classId) => {
    try {
      const r = await api(`/preinscriptions/${p.id}/decision`, { method: 'POST', body: { decision, class_id: classId || undefined } });
      toast(decision === 'refusee' ? 'Demande refusée' : `Élève inscrit${r.tempPassword ? ` — compte parent créé (mot de passe : ${r.tempPassword})` : ''}`);
      setAccept(null); reload();
    } catch (e) { toast(e.message, 'err'); }
  };
  const canDecide = isStaff(me.user.role);
  return (
    <>
      <PageHeader n="09" kicker="Inscriptions" title="Pré-inscriptions en ligne" desc="Demandes déposées par les familles via le formulaire public, à valider par l'administration.">
        <a className="btn ghost" href="/preinscription" target="_blank" rel="noreferrer">Ouvrir le formulaire public ↗</a>
      </PageHeader>
      <Card flush>{loading ? <Loading /> : (
        <Table rows={data || []} columns={[
          { key: 'created_at', label: 'Reçue', render: (r) => fmtDate(r.created_at) }, { key: 'child_last_name', label: 'Enfant', className: 'strong', render: (r) => `${r.child_first_name} ${r.child_last_name}` },
          { key: 'level', label: 'Niveau' }, { key: 'parent_name', label: 'Parent' }, { key: 'parent_email', label: 'Contact', render: (r) => <span className="small">{r.parent_email}<br />{r.parent_phone}</span> }, { key: 'city', label: 'Ville' },
          { key: 'status', label: 'Statut', render: (r) => <Badge tone={r.status === 'acceptee' ? 'ok' : r.status === 'refusee' ? 'bad' : 'warn'}>{{ en_attente: 'En attente', acceptee: 'Acceptée', refusee: 'Refusée' }[r.status]}</Badge> },
          { key: '_a', label: '', nosort: true, className: 'actions', render: (r) => r.status === 'en_attente' && canDecide && <span className="btn-row" style={{ justifyContent: 'flex-end' }}><button className="btn xs" onClick={() => setAccept(r)}>Valider</button><button className="btn danger xs" onClick={() => decide(r, 'refusee')}>Refuser</button></span> },
        ]} />)}
      </Card>
      {accept && <CrudForm title={`Valider — ${accept.child_first_name} ${accept.child_last_name}`} submitLabel="Inscrire l'élève" onClose={() => setAccept(null)}
        fields={[{ key: 'class_id', label: 'Classe (vide = affectation automatique selon le niveau)', type: 'select', options: o.classes.filter((c) => !accept.level || c.level === accept.level), full: true }]}
        onSubmit={(v) => decide(accept, 'acceptee', v.class_id)} />}
    </>
  );
}

function Audit() {
  const { data, loading } = useFetch('/audit');
  const [show, setShow] = useState(null);
  const label = { create: 'Création', update: 'Modification', delete: 'Suppression', delete_forced: 'Suppression confirmée', view_history: 'Consultation historique', send: 'Envoi', draft: 'Brouillon', publish: 'Publication', hide: 'Masquage', import: 'Import' };
  return (
    <>
      <PageHeader n="10" kicker="Traçabilité" title="Journal d'audit" desc="Chaque création, modification (anciennes et nouvelles valeurs), suppression et consultation d'historique est journalisée." />
      <Card flush>{loading ? <Loading /> : <Table rows={data || []} max={300} columns={[
        { key: 'created_at', label: 'Date', render: (r) => <span className="small mono">{fmtDateTime(r.created_at)}</span> }, { key: 'user_name', label: 'Utilisateur', render: (r) => <>{r.user_name || 'Système'} <span className="muted small">{ROLE_LABEL[r.role] || ''}</span></> },
        { key: 'action', label: 'Action', render: (r) => <Badge tone={r.action.startsWith('delete') ? 'bad' : r.action === 'update' ? 'warn' : r.action === 'create' ? 'ok' : ''}>{label[r.action] || r.action}</Badge> },
        { key: 'entity', label: 'Entité' }, { key: 'entity_id', label: 'N°', num: true },
        { key: '_d', label: 'Détail', nosort: true, render: (r) => (r.old_values || r.new_values) && <button className="btn ghost xs" onClick={() => setShow(r)}>Voir</button> },
      ]} />}</Card>
      {show && <Modal title={`${label[show.action] || show.action} — ${show.entity} n°${show.entity_id || ''}`} onClose={() => setShow(null)} wide>
        <div className="grid g2">
          <div><div className="stat-l mb16">Anciennes valeurs</div><pre className="small mono" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{show.old_values ? JSON.stringify(show.old_values, null, 2) : '—'}</pre></div>
          <div><div className="stat-l mb16">Nouvelles valeurs</div><pre className="small mono" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{show.new_values ? JSON.stringify(show.new_values, null, 2) : '—'}</pre></div>
        </div>
      </Modal>}
    </>
  );
}

function Profile() {
  const { me } = useSession(); const toast = useToast();
  const [v, setV] = useState({ current: '', next: '', confirm: '' });
  const [push, setPush] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const submit = async (e) => {
    e.preventDefault();
    if (v.next !== v.confirm) return toast('Les mots de passe ne correspondent pas', 'err');
    try { await api('/auth/password', { method: 'POST', body: { current: v.current, next: v.next } }); toast('Mot de passe modifié'); setV({ current: '', next: '', confirm: '' }); } catch (ex) { toast(ex.message, 'err'); }
  };
  return (
    <>
      <PageHeader n="00" kicker="Mon compte" title="Profil" />
      <div className="grid g2">
        <Card title="Informations">
          <dl className="kv"><dt>Nom</dt><dd>{me.user.first_name} {me.user.last_name}</dd><dt>Identifiant</dt><dd className="mono">{me.user.email}</dd><dt>Rôle</dt><dd>{ROLE_LABEL[me.user.role]}</dd><dt>Établissement</dt><dd>{me.school ? me.school.name : 'Plateforme'}</dd></dl>
          <div className="mt24"><div className="stat-l">Notifications push (PWA)</div>
            <p className="small">État : <b>{{ granted: 'activées', denied: 'refusées', default: 'non configurées', unsupported: 'non supportées par ce navigateur' }[push]}</b></p>
            {push === 'default' && <button className="btn ghost sm" onClick={() => Notification.requestPermission().then(setPush)}>Activer les notifications</button>}
          </div>
        </Card>
        <Card title="Changer mon mot de passe">
          <form onSubmit={submit}>
            <Field label="Mot de passe actuel"><input type="password" value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} /></Field>
            <Field label="Nouveau mot de passe" hint="8 caractères minimum"><input type="password" value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} /></Field>
            <Field label="Confirmation"><input type="password" value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })} /></Field>
            <button className="btn">Mettre à jour</button>
          </form>
        </Card>
      </div>
    </>
  );
}

const PAGES = { classes: Classes, subjects: Subjects, rooms: Rooms, teachers: Teachers, assignments: Assignments, users: Users, teacherAbsences: TeacherAbsences, preinscriptions: Preinscriptions, audit: Audit, profile: Profile };
export default function Admin({ page }) { const P = PAGES[page]; return <P key={page} />; }
export { Seg };
