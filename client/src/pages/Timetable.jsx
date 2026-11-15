import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useOptions } from '../CrudPage';
import { Card, Field, Modal, PageHeader, Seg, useFetch, useSession, useToast, Loading, Confirm } from '../ui';

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const HOURS = ['08:00', '09:00', '10:00', '11:00', '14:00', '15:00', '16:00'];
const next = (h) => `${String(Number(h.slice(0, 2)) + 1).padStart(2, '0')}:00`;

function SlotForm({ slot, o, onClose, onSaved }) {
  const toast = useToast();
  const [v, setV] = useState({ class_id: '', subject_id: '', teacher_id: '', room_id: '', day: 1, start_time: '08:00', end_time: '09:00', ...slot });
  const [err, setErr] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async () => {
    setErr(null);
    try {
      if (v.id) await api(`/timetable/${v.id}`, { method: 'PUT', body: v }); else await api('/timetable', { method: 'POST', body: v });
      toast(v.id ? 'Créneau modifié' : 'Créneau ajouté'); onSaved();
    } catch (e) { setErr(e.message); }
  };
  const del = async () => { try { await api(`/timetable/${v.id}`, { method: 'DELETE' }); toast('Créneau supprimé'); onSaved(); } catch (e) { setErr(e.message); } };
  return (
    <Modal title={v.id ? 'Modifier le créneau' : 'Nouveau créneau'} onClose={onClose}
      footer={<>{v.id && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => setConfirm(true)}>Supprimer</button>}<button className="btn ghost" onClick={onClose}>Annuler</button><button className="btn" onClick={save}>Enregistrer</button></>}>
      <div className="form-grid">
        <Field label="Classe" required><select value={v.class_id} onChange={set('class_id')}><option value="">—</option>{o.classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
        <Field label="Matière" required><select value={v.subject_id} onChange={set('subject_id')}><option value="">—</option>{o.subjects.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
        <Field label="Enseignant"><select value={v.teacher_id || ''} onChange={set('teacher_id')}><option value="">—</option>{o.teachers.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
        <Field label="Salle"><select value={v.room_id || ''} onChange={set('room_id')}><option value="">—</option>{o.rooms.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
        <Field label="Jour" required><select value={v.day} onChange={set('day')}>{DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></Field>
        <div className="form-grid" style={{ gap: '0 10px' }}>
          <Field label="Début"><input type="time" value={v.start_time} onChange={set('start_time')} /></Field>
          <Field label="Fin"><input type="time" value={v.end_time} onChange={set('end_time')} /></Field>
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Le système refuse tout créneau où l'enseignant, la salle ou la classe est déjà occupé(e).</p>
      {err && <div className="alert danger mt16"><span className="ai">!</span>{err}</div>}
      {confirm && <Confirm danger text="Supprimer ce créneau ?" onClose={() => setConfirm(false)} onYes={del} />}
    </Modal>
  );
}

export default function Timetable() {
  const { me, child } = useSession();
  const role = me.user.role;
  const admin = ['admin', 'director', 'superadmin'].includes(role);
  const o = useOptions();
  const [mode, setMode] = useState(role === 'teacher' ? 'teacher' : 'class');
  const [sel, setSel] = useState('');
  const [edit, setEdit] = useState(null);
  const childClass = role === 'parent' ? (me.children.find((c) => c.id === child) || {}).class_id : role === 'student' ? me.student && me.student.class_id : null;
  useEffect(() => {
    if (sel) return;
    if (childClass) setSel(String(childClass));
    else if (role === 'teacher' && me.teacher_id) setSel(String(me.teacher_id));
    else if (mode === 'class' && o.classes[0]) setSel(String(o.classes[0].value));
  }, [o.classes, childClass]); // eslint-disable-line
  useEffect(() => { if (childClass) setSel(String(childClass)); }, [childClass]);
  const param = mode === 'class' ? `class_id=${sel}` : mode === 'teacher' ? `teacher_id=${sel}` : `room_id=${sel}`;
  const { data, loading, reload } = useFetch(sel ? `/timetable?${param}` : null);
  const list = mode === 'class' ? o.classes : mode === 'teacher' ? o.teachers : o.rooms;
  const slots = data || [];
  const cell = (d, h) => slots.find((s) => s.day === d && s.start <= h && s.end > h);
  const hours = slots.reduce((a, s) => a + (Number(s.end.slice(0, 2)) - Number(s.start.slice(0, 2))), 0);
  return (
    <>
      <PageHeader n="03" kicker="Organisation" title="Emploi du temps" desc={admin ? 'Cliquez sur une case vide pour ajouter un créneau, ou sur un cours pour le modifier.' : 'Vue hebdomadaire des cours.'}>
        {role === 'parent' && me.children.length > 1 && <ChildPicker />}
      </PageHeader>
      <div className="toolbar">
        {(admin || role === 'teacher') && <Seg value={mode} onChange={(m) => { setMode(m); setSel(m === 'teacher' && role === 'teacher' ? String(me.teacher_id) : ''); }}
          options={[{ value: 'class', label: 'Par classe' }, { value: 'teacher', label: 'Par enseignant' }, ...(admin ? [{ value: 'room', label: 'Par salle' }] : [])]} />}
        {(admin || (role === 'teacher' && mode === 'class')) && <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Sélection"><option value="">— Choisir —</option>{list.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select>}
        <span className="chip">{hours} h / semaine</span>
      </div>
      <Card flush>
        <div className="tbl-wrap" style={{ padding: 14 }}>
          {loading ? <Loading /> : (
            <div className="tt">
              <div className="tt-h" style={{ background: 'var(--navy-900)' }} />
              {DAYS.map((d) => <div className="tt-h" key={d}>{d}</div>)}
              {HOURS.map((h, hi) => (
                <React.Fragment key={h}>
                  {hi === 4 && <div className="tt-break">Pause déjeuner · 12h – 14h</div>}
                  <div className="tt-t">{h}</div>
                  {DAYS.map((_, di) => {
                    const d = di + 1; const s = cell(d, h);
                    const off = d === 6 && h >= '14:00';
                    if (s) return <div className="tt-c" key={d}><div className={`tt-slot ${admin ? 'click' : ''}`} style={{ background: s.color }} onClick={() => admin && setEdit({ ...s, start_time: s.start, end_time: s.end })} title={`${s.subject} — ${s.teacher || ''}`}>
                      <b>{s.subject}</b><small>{mode === 'class' ? s.teacher : s.class_name}</small><small>{mode === 'room' ? s.teacher : s.room || '—'}</small></div></div>;
                    return <div key={d} className={`tt-c ${off ? 'off' : admin && sel ? 'add' : ''}`} onClick={() => admin && sel && !off && setEdit({ day: d, start_time: h, end_time: next(h), ...(mode === 'class' ? { class_id: sel } : mode === 'teacher' ? { teacher_id: sel } : { room_id: sel }) })} />;
                  })}
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      </Card>
      {edit && <SlotForm slot={edit} o={o} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

export function ChildPicker() {
  const { me, child, setChild } = useSession();
  if (!me.children || me.children.length < 2) return null;
  return <Seg value={child} onChange={setChild} options={me.children.map((c) => ({ value: c.id, label: `${c.first_name} · ${c.class_name}` }))} />;
}
