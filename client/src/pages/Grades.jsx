import React, { useEffect, useState } from 'react';
import { api, openFile } from '../api';
import { CrudForm, useOptions } from '../CrudPage';
import { Badge, Card, Modal, PageHeader, Table, Tabs, useFetch, useSession, useToast, useDelete, Loading, fmtDate, fmtNum, avgClass, Seg } from '../ui';
import { StudentReport } from './Students';
import { ChildPicker } from './Timetable';

export const EVAL_TYPES = [
  { value: 'controle', label: 'Contrôle' }, { value: 'devoir_surveille', label: 'Devoir surveillé' }, { value: 'examen', label: 'Examen trimestriel' },
  { value: 'oral', label: 'Oral / oral de synthèse' }, { value: 'continu', label: 'Contrôle continu' },
];
const TL = Object.fromEntries(EVAL_TYPES.map((t) => [t.value, t.label]));

function GradeSheet({ evalId, onClose, onSaved }) {
  const toast = useToast();
  const { data, loading } = useFetch(`/evaluations/${evalId}/grades`);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setRows(data.rows.map((r) => ({ ...r, score: r.score ?? '', comment: r.comment ?? '' }))); }, [data]);
  const set = (i, k, v) => setRows((x) => x.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = async () => {
    setBusy(true);
    try { const r = await api(`/evaluations/${evalId}/grades`, { method: 'PUT', body: { grades: rows } }); toast(`Notes enregistrées${r.created ? ` · ${r.created} famille(s) notifiée(s)` : ''}`); onSaved(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const ev = data && data.evaluation;
  const vals = rows.map((r) => parseFloat(String(r.score).replace(',', '.'))).filter((x) => !Number.isNaN(x));
  return (
    <Modal wide title={ev ? `${ev.title} — ${ev.class_name}` : 'Saisie des notes'} onClose={onClose}
      footer={<><span className="small muted" style={{ marginRight: 'auto' }}>{vals.length}/{rows.length} notes · moyenne {vals.length ? fmtNum(vals.reduce((a, b) => a + b, 0) / vals.length, 2) : '—'}</span><button className="btn ghost" onClick={onClose}>Fermer</button><button className="btn" disabled={busy} onClick={save}>Enregistrer les notes</button></>}>
      {loading || !ev ? <Loading /> : (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>{ev.subject} · {TL[ev.type]} · {fmtDate(ev.date)} · barème /{ev.max_score} · poids {ev.weight}. Toute modification est journalisée.</p>
          <table className="tbl">
            <thead><tr><th>Élève</th><th className="num">Note /{ev.max_score}</th><th>Commentaire</th></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={r.student_id}><td className="strong">{r.last_name} {r.first_name}</td>
                <td className="num"><input className="cell" inputMode="decimal" value={r.score} onChange={(e) => set(i, 'score', e.target.value)} aria-label={`Note de ${r.first_name}`} /></td>
                <td><input style={{ width: '100%' }} value={r.comment} onChange={(e) => set(i, 'comment', e.target.value)} aria-label={`Commentaire ${r.first_name}`} /></td></tr>
            ))}</tbody>
          </table>
        </>
      )}
    </Modal>
  );
}

function Evaluations() {
  const o = useOptions(); const { me } = useSession(); const toast = useToast();
  const [cls, setCls] = useState(''); const [tri, setTri] = useState('');
  const { data, loading, reload } = useFetch(`/evaluations?${cls ? `class_id=${cls}&` : ''}${tri ? `trimester=${tri}` : ''}`);
  const [edit, setEdit] = useState(null); const [sheet, setSheet] = useState(null);
  const del = useDelete(reload);
  const save = async (v) => {
    if (edit.id) await api(`/evaluations/${edit.id}`, { method: 'PUT', body: v }); else await api('/evaluations', { method: 'POST', body: v });
    toast(edit.id ? 'Évaluation modifiée' : 'Évaluation planifiée (visible dans le calendrier)'); setEdit(null); reload();
  };
  return (
    <>
      <div className="toolbar">
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Classe"><option value="">Toutes les classes</option>{o.classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
        <Seg value={tri} onChange={setTri} options={[{ value: '', label: 'Tous' }, { value: '1', label: 'T1' }, { value: '2', label: 'T2' }, { value: '3', label: 'T3' }]} />
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setEdit({ initial: { trimester: 1, max_score: 20, weight: 1, type: 'controle', class_id: cls } })}>+ Planifier une évaluation</button>
      </div>
      <Card flush>{loading ? <Loading /> : <Table rows={data || []} max={200} columns={[
        { key: 'date', label: 'Date', render: (r) => fmtDate(r.date), sort: (r) => r.date }, { key: 'title', label: 'Évaluation', className: 'strong' },
        { key: 'type', label: 'Type', render: (r) => <Badge tone={r.type === 'examen' ? 'navy' : r.type === 'devoir_surveille' ? 'warn' : ''}>{TL[r.type]}</Badge> },
        { key: 'class_name', label: 'Classe' }, { key: 'subject', label: 'Matière', render: (r) => <span className="row-flex"><span className="dot-c" style={{ background: r.color }} />{r.subject}</span> },
        { key: 'trimester', label: 'Trim.', num: true }, { key: 'graded', label: 'Notes', num: true }, { key: 'average', label: 'Moyenne', num: true, render: (r) => <span className={avgClass(r.average)}>{fmtNum(r.average, 2)}</span> },
        { key: '_a', label: '', nosort: true, className: 'actions', render: (r) => <span className="btn-row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn xs" onClick={() => setSheet(r.id)}>Saisir les notes</button>
          <button className="btn ghost xs" onClick={() => setEdit({ id: r.id, initial: r })}>Modifier</button>
          <button className="btn danger xs" onClick={() => del.ask(`/evaluations/${r.id}`, `« ${r.title} »`)}>Supprimer</button></span> },
      ]} />}</Card>
      {edit && <CrudForm title={edit.id ? "Modifier l'évaluation" : 'Planifier une évaluation'} initial={edit.initial} onClose={() => setEdit(null)} onSubmit={save} fields={[
        { key: 'title', label: 'Intitulé', required: true, full: true }, { key: 'type', label: 'Type', type: 'select', options: EVAL_TYPES, required: true },
        { key: 'date', label: 'Date', type: 'date', required: true }, { key: 'class_id', label: 'Classe', type: 'select', options: o.classes, required: true },
        { key: 'subject_id', label: 'Matière', type: 'select', options: o.subjects, required: true }, { key: 'trimester', label: 'Trimestre', type: 'select', options: [1, 2, 3].map((t) => ({ value: t, label: `Trimestre ${t}` })), required: true },
        { key: 'max_score', label: 'Barème (sur)', type: 'number', default: 20 }, { key: 'weight', label: 'Poids dans la moyenne', type: 'number', default: 1 },
        ...(me.user.role !== 'teacher' ? [{ key: 'teacher_id', label: 'Enseignant', type: 'select', options: o.teachers }] : []),
      ]} />}
      {sheet && <GradeSheet evalId={sheet} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); reload(); }} />}
      {del.dialog}
    </>
  );
}

function Averages() {
  const o = useOptions(); const toast = useToast();
  const [cls, setCls] = useState(''); const [tri, setTri] = useState('1');
  useEffect(() => { if (!cls && o.classes[0]) setCls(String(o.classes[0].value)); }, [o.classes]); // eslint-disable-line
  const { data, loading } = useFetch(cls ? `/averages?class_id=${cls}&trimester=${tri}` : null);
  const rows = data ? data.students.map((s) => {
    const g = data.general.find((x) => x.student_id === s.id);
    const r = { ...s, general: g ? g.avg : null, rank: g ? g.rank : null };
    data.subjects.forEach((sb) => { const a = data.subjectAverages.find((x) => x.student_id === s.id && x.subject_id === sb.id); r[`s${sb.id}`] = a ? a.avg : null; });
    return r;
  }) : [];
  return (
    <>
      <div className="toolbar">
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Classe">{o.classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
        <Seg value={tri} onChange={setTri} options={[{ value: '1', label: 'Trimestre 1' }, { value: '2', label: 'Trimestre 2' }, { value: '3', label: 'Trimestre 3' }]} />
        <span className="small muted" style={{ marginLeft: 'auto' }}>Moyenne générale = Σ(moyenne matière × coefficient) / Σ coefficients</span>
      </div>
      <Card flush>{loading ? <Loading /> : !data || !data.subjects.length ? <div className="empty"><b>Aucune note pour ce trimestre</b></div> : <Table rows={rows} columns={[
        { key: 'rank', label: 'Rang', num: true }, { key: 'last_name', label: 'Élève', className: 'strong', render: (r) => `${r.last_name} ${r.first_name}` },
        ...data.subjects.map((sb) => ({ key: `s${sb.id}`, label: `${sb.name.split(' ').slice(-1)[0].slice(0, 9)} ×${sb.coefficient}`, num: true, render: (r) => <span className={avgClass(r[`s${sb.id}`])}>{fmtNum(r[`s${sb.id}`], 2)}</span> })),
        { key: 'general', label: 'Générale', num: true, render: (r) => <b className={avgClass(r.general)}>{fmtNum(r.general, 2)}</b> },
        { key: '_b', label: '', nosort: true, render: (r) => r.general != null && <button className="btn ghost xs" onClick={() => openFile(`/bulletin/${r.id}/${tri}`).catch((e) => toast(e.message, 'err'))}>Bulletin PDF</button> },
      ]} />}</Card>
    </>
  );
}

export default function Grades() {
  const { me, child } = useSession();
  const [tab, setTab] = useState('evals');
  const role = me.user.role;
  if (role === 'parent' || role === 'student') {
    const sid = role === 'parent' ? child : me.student && me.student.id;
    const name = role === 'parent' ? (me.children.find((c) => c.id === child) || {}).first_name : 'mes résultats';
    return (
      <>
        <PageHeader n="04" kicker="Résultats scolaires" title={<>Notes & bulletins — <em>{name}</em></>} desc="Moyennes calculées automatiquement avec les coefficients ; bulletins téléchargeables en PDF.">{role === 'parent' && <ChildPicker />}</PageHeader>
        {sid ? <StudentReport studentId={sid} key={sid} /> : null}
      </>
    );
  }
  return (
    <>
      <PageHeader n="04" kicker="Pédagogie" title="Évaluations, notes & moyennes" desc="Contrôles, devoirs surveillés, examens trimestriels et oraux. Les dates apparaissent automatiquement dans le calendrier scolaire." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'evals', label: 'Évaluations & saisie' }, { value: 'avg', label: 'Moyennes & bulletins' }]} />
      {tab === 'evals' ? <Evaluations /> : <Averages />}
    </>
  );
}
