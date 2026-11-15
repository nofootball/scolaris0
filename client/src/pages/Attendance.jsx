import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useOptions, CrudForm } from '../CrudPage';
import { Badge, Card, PageHeader, Table, Tabs, useFetch, useSession, useToast, useDelete, Loading, fmtDate, Seg, Stat } from '../ui';
import { ChildPicker } from './Timetable';

const iso = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function RollCall() {
  const o = useOptions(); const toast = useToast();
  const [cls, setCls] = useState(''); const [date, setDate] = useState(iso()); const [period, setPeriod] = useState('Matin');
  useEffect(() => { if (!cls && o.classes[0]) setCls(String(o.classes[0].value)); }, [o.classes]); // eslint-disable-line
  const { data, loading } = useFetch(cls ? `/students?class_id=${cls}&status=actif` : null);
  const [marks, setMarks] = useState({});
  useEffect(() => setMarks({}), [cls, date, period]);
  const mark = (id, t) => setMarks((m) => ({ ...m, [id]: m[id] && m[id].type === t ? undefined : { type: t, minutes: t === 'retard' ? 10 : null } }));
  const save = async () => {
    const entries = Object.entries(marks).filter(([, v]) => v).map(([student_id, v]) => ({ student_id, ...v }));
    try { const r = await api('/absences/roll-call', { method: 'POST', body: { class_id: cls, date, period, entries } }); toast(`Appel enregistré : ${r.created} absence(s)/retard(s) — parents notifiés`); setMarks({}); } catch (e) { toast(e.message, 'err'); }
  };
  const n = Object.values(marks).filter(Boolean);
  return (
    <>
      <div className="toolbar">
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Classe">{o.classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
        <Seg value={period} onChange={setPeriod} options={['Matin', 'Après-midi', 'Journée'].map((p) => ({ value: p, label: p }))} />
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={save}>Valider l'appel ({n.length})</button>
      </div>
      <Card flush>{loading ? <Loading /> : <Table rows={data || []} columns={[
        { key: 'last_name', label: 'Élève', className: 'strong', render: (r) => `${r.last_name} ${r.first_name}` },
        { key: '_s', label: 'Présence', nosort: true, render: (r) => { const m = marks[r.id]; return (
          <div className="seg"><button className={!m ? 'on' : ''} onClick={() => setMarks((x) => ({ ...x, [r.id]: undefined }))}>Présent</button>
            <button className={m && m.type === 'absence' ? 'on' : ''} onClick={() => mark(r.id, 'absence')}>Absent</button>
            <button className={m && m.type === 'retard' ? 'on' : ''} onClick={() => mark(r.id, 'retard')}>Retard</button></div>); } },
        { key: '_m', label: 'Minutes', nosort: true, render: (r) => marks[r.id] && marks[r.id].type === 'retard' && <input className="cell" type="number" value={marks[r.id].minutes} onChange={(e) => setMarks((x) => ({ ...x, [r.id]: { ...x[r.id], minutes: e.target.value } }))} aria-label="Minutes de retard" /> },
      ]} />}</Card>
    </>
  );
}

function AbsenceList({ studentId, family }) {
  const o = useOptions(); const toast = useToast();
  const [cls, setCls] = useState('');
  const { data, loading, reload } = useFetch(`/absences?${studentId ? `student_id=${studentId}` : cls ? `class_id=${cls}` : ''}`);
  const [edit, setEdit] = useState(null);
  const del = useDelete(reload);
  const rows = data || [];
  const save = async (v) => {
    await api(`/absences/${edit.id}`, { method: 'PUT', body: family ? { justification: v.justification } : { ...v, justified: !!v.justified } });
    toast(family ? 'Justificatif transmis à l\'administration' : 'Absence modifiée'); setEdit(null); reload();
  };
  const unj = rows.filter((r) => r.type === 'absence' && !r.justified).length;
  return (
    <>
      <div className="grid g4 mb16">
        <Stat label="Absences" value={rows.filter((r) => r.type === 'absence').length} /><Stat label="Non justifiées" value={unj} tone={unj ? 'down' : ''} />
        <Stat label="Retards" value={rows.filter((r) => r.type === 'retard').length} /><Stat label="Justifiées" value={rows.filter((r) => r.justified).length} />
      </div>
      {!family && !studentId && <div className="toolbar"><select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Classe"><option value="">Toutes les classes</option>{o.classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></div>}
      <Card flush>{loading ? <Loading /> : <Table rows={rows} max={250} empty="Aucune absence — bravo !" columns={[
        { key: 'date', label: 'Date', render: (r) => fmtDate(r.date), sort: (r) => r.date },
        ...(family ? [] : [{ key: 'last_name', label: 'Élève', className: 'strong', render: (r) => `${r.last_name} ${r.first_name}` }, { key: 'class_name', label: 'Classe' }]),
        { key: 'type', label: 'Type', render: (r) => <Badge tone={r.type === 'retard' ? 'warn' : ''}>{r.type === 'retard' ? `Retard${r.minutes ? ` · ${r.minutes} min` : ''}` : 'Absence'}</Badge> },
        { key: 'period', label: 'Période' },
        { key: 'justified', label: 'Justification', render: (r) => (r.justified ? <Badge tone="ok">✓ {r.justification || 'Justifiée'}</Badge> : <Badge tone="bad">Non justifiée</Badge>) },
        { key: '_a', label: '', nosort: true, className: 'actions', render: (r) => (family
          ? !r.justified && <button className="btn xs" onClick={() => setEdit(r)}>Justifier</button>
          : <span className="btn-row" style={{ justifyContent: 'flex-end' }}><button className="btn ghost xs" onClick={() => setEdit(r)}>Modifier</button><button className="btn danger xs" onClick={() => del.ask(`/absences/${r.id}`, 'cette absence')}>Supprimer</button></span>) },
      ]} />}</Card>
      {edit && <CrudForm title={family ? `Justifier l'absence du ${fmtDate(edit.date)}` : 'Modifier l\'absence'} initial={edit} onClose={() => setEdit(null)} onSubmit={save}
        fields={family ? [{ key: 'justification', label: 'Motif (certificat médical, raison familiale…)', type: 'textarea', required: true }] : [
          { key: 'date', label: 'Date', type: 'date', required: true }, { key: 'type', label: 'Type', type: 'select', options: [{ value: 'absence', label: 'Absence' }, { value: 'retard', label: 'Retard' }] },
          { key: 'period', label: 'Période', type: 'select', options: ['Matin', 'Après-midi', 'Journée'].map((p) => ({ value: p, label: p })) }, { key: 'minutes', label: 'Minutes (retard)', type: 'number' },
          { key: 'justified', label: 'Absence justifiée', type: 'checkbox' }, { key: 'justification', label: 'Motif', type: 'textarea' }]} />}
      {del.dialog}
    </>
  );
}

export default function Attendance() {
  const { me, child } = useSession();
  const role = me.user.role;
  const [tab, setTab] = useState('call');
  if (role === 'parent' || role === 'student') {
    const sid = role === 'parent' ? child : me.student.id;
    return (
      <>
        <PageHeader n="06" kicker="Assiduité" title="Absences & retards" desc={role === 'parent' ? 'Vous pouvez justifier une absence directement en ligne.' : ''}>{role === 'parent' && <ChildPicker />}</PageHeader>
        <AbsenceList studentId={sid} family={role === 'parent'} key={sid} />
      </>
    );
  }
  return (
    <>
      <PageHeader n="06" kicker="Assiduité" title="Absences & retards" desc="Appel par classe, suivi des justifications et notifications automatiques aux parents." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'call', label: "Faire l'appel" }, { value: 'list', label: 'Registre des absences' }]} />
      {tab === 'call' ? <RollCall /> : <AbsenceList />}
    </>
  );
}
