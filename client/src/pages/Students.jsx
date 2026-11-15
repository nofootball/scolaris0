import React, { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import CrudPage, { useOptions, LEVELS } from '../CrudPage';
import { api, downloadFile, openFile } from '../api';
import { Badge, Card, PageHeader, Table, Tabs, useFetch, useSession, useToast, Loading, ErrorBox, fmtDate, fmtMoney, fmtNum, avgClass, initials, Stat } from '../ui';

const STATUS = { actif: ['Actif', 'ok'], parti: ['Parti', 'muted'], abandon: ['Abandon', 'bad'], diplome: ['Diplômé', 'navy'] };

function StudentList() {
  const o = useOptions(); const { me } = useSession(); const toast = useToast(); const nav = useNavigate();
  const [sp] = useSearchParams();
  const [cls, setCls] = useState(sp.get('class_id') || '');
  const [key, setKey] = useState(0);
  const file = useRef();
  const admin = ['admin', 'director', 'superadmin'].includes(me.user.role);
  const doImport = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const r = await api('/students/import', { method: 'POST', raw: await f.text() }); toast(`${r.created} élève(s) importé(s)${r.errors.length ? ` · ${r.errors.length} erreur(s)` : ''}`); setKey((k) => k + 1); } catch (ex) { toast(ex.message, 'err'); }
    e.target.value = '';
  };
  return (
    <CrudPage key={key} n="02" kicker="Scolarité" title={me.user.role === 'teacher' ? 'Mes élèves' : 'Dossiers élèves'} desc="État civil, coordonnées des parents, antécédents médicaux, classe et année d'entrée."
      endpoint="/students" listPath={`/students${cls ? `?class_id=${cls}` : ''}`} canWrite={admin} label={(r) => `${r.first_name} ${r.last_name}`}
      search={(r) => `${r.first_name} ${r.last_name} ${r.matricule} ${r.parent_name} ${r.class_name}`}
      rowLink={(r) => nav(`/eleves/${r.id}`)}
      filters={<select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Classe"><option value="">Toutes les classes</option>{o.classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>}
      headerActions={['admin', 'director', 'superadmin', 'accountant'].includes(me.user.role) && <>
        <button className="btn ghost" onClick={() => downloadFile('/students/export.csv', 'eleves.csv')}>Exporter CSV / Excel</button>
        {admin && <><button className="btn ghost" onClick={() => file.current.click()}>Importer CSV</button><input ref={file} type="file" accept=".csv,text/csv" hidden onChange={doImport} /></>}
      </>}
      columns={[
        { key: 'matricule', label: 'Matricule', className: 'mono small' },
        { key: 'last_name', label: 'Élève', className: 'strong', render: (r) => <Link to={`/eleves/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.last_name} {r.first_name}</Link> },
        { key: 'class_name', label: 'Classe' }, { key: 'birth_date', label: 'Naissance', render: (r) => fmtDate(r.birth_date) }, { key: 'city', label: 'Origine' },
        { key: 'parent_name', label: 'Parent', render: (r) => <span className="small">{r.parent_name}<br /><span className="muted">{r.parent_phone}</span></span> },
        { key: 'status', label: 'Statut', render: (r) => <Badge tone={(STATUS[r.status] || [])[1]}>{(STATUS[r.status] || [r.status])[0]}</Badge> },
      ]}
      toForm={(r) => ({ ...r, birth_date: r.birth_date || '' })}
      fields={[
        { key: 'first_name', label: 'Prénom', required: true }, { key: 'last_name', label: 'Nom', required: true }, { key: 'birth_date', label: 'Date de naissance', type: 'date' },
        { key: 'gender', label: 'Sexe', type: 'select', options: [{ value: 'F', label: 'Fille' }, { value: 'M', label: 'Garçon' }] },
        { key: 'class_id', label: 'Classe', type: 'select', options: o.classes, hint: 'Contrôle automatique de la capacité' },
        { key: 'level', label: 'Niveau (pour affectation automatique)', type: 'select', options: LEVELS, hidden: (v) => !!v.id || !!v.class_id },
        { key: 'auto_assign', label: 'Affecter automatiquement à la classe la moins chargée (selon âge / niveau)', type: 'checkbox', full: true, hidden: (v) => !!v.id || !!v.class_id },
        { key: 'city', label: 'Ville / quartier' }, { key: 'address', label: 'Adresse' },
        { key: 'parent_name', label: 'Parent / tuteur' }, { key: 'parent_phone', label: 'Téléphone parent' }, { key: 'parent_email', label: 'E-mail parent', type: 'email' },
        { key: 'status', label: 'Statut', type: 'select', options: Object.entries(STATUS).map(([value, [label]]) => ({ value, label })), default: 'actif' },
        { key: 'medical_notes', label: 'Antécédents médicaux', type: 'textarea' },
        { key: 'create_parent_account', label: 'Créer le compte parent (mot de passe temporaire Demo@2026)', type: 'checkbox', full: true, hidden: (v) => !!v.id },
      ]} />
  );
}

export function StudentReport({ studentId }) {
  const { me } = useSession(); const toast = useToast();
  const { data, loading, error } = useFetch(`/students/${studentId}/report`);
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const tris = [...new Set(data.subjectAverages.map((s) => s.trimester))].sort();
  const subjects = [...new Map(data.grades.map((g) => [g.subject_id, { id: g.subject_id, name: g.subject, coef: g.coefficient, color: g.color }])).values()];
  const T = { controle: 'Contrôle', devoir_surveille: 'Devoir surveillé', examen: 'Examen', oral: 'Oral', continu: 'Continu' };
  return (
    <>
      <div className="grid g4">
        {[1, 2, 3].map((t) => { const g = data.general.find((x) => x.trimester === t); return (
          <Stat key={t} label={`Trimestre ${t}`} value={g ? fmtNum(g.avg, 2) : '—'} unit={g ? '/20' : ''} tone={avgClass(g && g.avg)} sub={g ? <>Rang {g.rank}/{g.class_size} · <button className="btn link" onClick={() => openFile(`/bulletin/${studentId}/${t}`).catch((e) => toast(e.message, 'err'))}>Bulletin PDF</button></> : 'Non commencé'} />
        ); })}
        <Stat label="Notes saisies" value={data.grades.length} sub={`${subjects.length} matières`} />
      </div>
      <Card title="Moyennes par matière" sub="pondérées par les coefficients" className="mt24" flush>
        <Table rows={subjects} columns={[
          { key: 'name', label: 'Matière', className: 'strong', render: (r) => <span className="row-flex"><span className="dot-c" style={{ background: r.color }} />{r.name}</span> },
          { key: 'coef', label: 'Coef.', num: true },
          ...tris.map((t) => ({ key: `t${t}`, label: `T${t}`, num: true, sort: (r) => (data.subjectAverages.find((s) => s.subject_id === r.id && s.trimester === t) || {}).avg,
            render: (r) => { const a = data.subjectAverages.find((s) => s.subject_id === r.id && s.trimester === t); return <span className={avgClass(a && a.avg)}>{a ? fmtNum(a.avg, 2) : '—'}</span>; } })),
        ]} />
      </Card>
      <Card title="Détail des notes" className="mt24" flush>
        <Table rows={data.grades} max={60} columns={[
          { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) }, { key: 'subject', label: 'Matière' }, { key: 'title', label: 'Évaluation' },
          { key: 'type', label: 'Type', render: (r) => <Badge tone={r.type === 'examen' ? 'navy' : 'muted'}>{T[r.type]}</Badge> }, { key: 'trimester', label: 'Trim.', num: true },
          { key: 'score', label: 'Note', num: true, render: (r) => <b className={avgClass((r.score / r.max_score) * 20)}>{fmtNum(r.score, 2)} / {r.max_score}</b> }, { key: 'comment', label: 'Commentaire', className: 'small' },
        ]} />
      </Card>
      {me.user.role === 'parent' && <p className="small muted mt16">Les bulletins sont générés automatiquement au format PDF à partir des notes saisies par les enseignants.</p>}
    </>
  );
}

function StudentDetail({ id }) {
  const { me } = useSession(); const toast = useToast();
  const [tab, setTab] = useState('dossier');
  const s = useFetch(`/students/${id}`);
  const abs = useFetch(tab === 'absences' ? `/absences?student_id=${id}` : null);
  const pays = useFetch(tab === 'paiements' ? `/payments?student_id=${id}` : null);
  const bal = useFetch(tab === 'paiements' ? '/payments/balances' : null);
  if (s.loading) return <Loading />;
  if (s.error) return <ErrorBox error={s.error} />;
  const st = s.data;
  const canFin = me.user.role !== 'teacher';
  const b = (bal.data || []).find((x) => x.student_id === +id);
  return (
    <>
      <PageHeader n="02" kicker={<><Link to="/eleves">Élèves</Link> / dossier</>} title={<>{st.first_name} <em>{st.last_name}</em></>} desc={`${st.class_name || 'Sans classe'} · matricule ${st.matricule || '—'} · entré(e) en ${st.entry_year || '—'}`}>
        <span className="avatar" style={{ width: 56, height: 56, fontSize: 20 }}>{initials(`${st.first_name} ${st.last_name}`)}</span>
      </PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'dossier', label: 'Dossier' }, { value: 'notes', label: 'Notes & bulletins' }, { value: 'absences', label: 'Absences' }, ...(canFin ? [{ value: 'paiements', label: 'Paiements & reçus' }] : [])]} />
      {tab === 'dossier' && (
        <div className="grid g2">
          <Card title="État civil">
            <dl className="kv"><dt>Nom complet</dt><dd>{st.first_name} {st.last_name}</dd><dt>Naissance</dt><dd>{fmtDate(st.birth_date)}</dd><dt>Sexe</dt><dd>{st.gender === 'F' ? 'Fille' : st.gender === 'M' ? 'Garçon' : '—'}</dd>
              <dt>Adresse</dt><dd>{st.address || '—'}, {st.city || ''}</dd><dt>Statut</dt><dd><Badge tone={(STATUS[st.status] || [])[1]}>{(STATUS[st.status] || [st.status])[0]}</Badge></dd><dt>Compte élève</dt><dd className="mono small">{st.student_email || '—'}</dd></dl>
          </Card>
          <Card title="Parents / tuteurs">
            <dl className="kv"><dt>Responsable</dt><dd>{st.parent_name || '—'}</dd><dt>Téléphone</dt><dd>{st.parent_phone || '—'}</dd><dt>E-mail</dt><dd>{st.parent_email || '—'}</dd><dt>Compte parent</dt><dd className="mono small">{st.parent_account || '—'}</dd></dl>
          </Card>
          {me.user.role !== 'student' && <Card title="Informations médicales"><p style={{ margin: 0 }}>{st.medical_notes || <span className="muted">Aucun antécédent signalé.</span>}</p></Card>}
        </div>
      )}
      {tab === 'notes' && <StudentReport studentId={id} />}
      {tab === 'absences' && <Card flush>{abs.loading ? <Loading /> : <Table rows={abs.data || []} columns={[
        { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) }, { key: 'type', label: 'Type', render: (r) => <Badge tone={r.type === 'retard' ? 'warn' : ''}>{r.type === 'retard' ? `Retard${r.minutes ? ` (${r.minutes} min)` : ''}` : 'Absence'}</Badge> },
        { key: 'period', label: 'Période' }, { key: 'justified', label: 'Justification', render: (r) => (r.justified ? <Badge tone="ok">✓ {r.justification}</Badge> : <Badge tone="bad">Non justifiée</Badge>) }]} />}</Card>}
      {tab === 'paiements' && (
        <>
          {b && <div className="grid g4 mb16"><Stat label="Total annuel" value={fmtMoney(b.total_due)} /><Stat label="Versé" value={fmtMoney(b.paid)} bar={(b.paid / b.total_due) * 100} /><Stat label="Solde restant" value={fmtMoney(b.balance)} /><Stat label="Montant échu" value={fmtMoney(b.overdue)} tone={b.overdue > 0 ? 'down' : 'up'} /></div>}
          <Card flush>{pays.loading ? <Loading /> : <Table rows={pays.data || []} columns={[
            { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) }, { key: 'label', label: 'Objet' }, { key: 'method', label: 'Mode' }, { key: 'amount', label: 'Montant', num: true, render: (r) => fmtMoney(r.amount) },
            { key: 'receipt_number', label: 'Reçu', render: (r) => <button className="btn ghost xs" onClick={() => openFile(`/payments/${r.id}/receipt`).catch((e) => toast(e.message, 'err'))}>{r.receipt_number} · PDF</button> }]} />}</Card>
        </>
      )}
    </>
  );
}

export default function Students() {
  const { id } = useParams();
  return id ? <StudentDetail id={id} key={id} /> : <StudentList />;
}
