import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useOptions, CrudForm } from '../CrudPage';
import { Badge, Card, Modal, PageHeader, Seg, useFetch, useSession, useToast, useDelete, Loading, fmtDateTime } from '../ui';
import { ChildPicker } from './Timetable';

export const KIND = {
  devoir: ['Devoir à rendre', '#2D5BA8'], controle: ['Contrôle', '#00968A'], devoir_surveille: ['Devoir surveillé', '#B07A1E'], examen: ['Examen', '#B24A3E'],
  oral: ['Oral / oral de synthèse', '#1F3A6B'], continu: ['Contrôle continu', '#00968A'], vacances: ['Vacances', '#8FA3C7'], evenement: ['Événement', '#6E7891'],
  reunion: ['Réunion', '#6E5B8C'], sortie: ['Sortie', '#4F7F52'],
};
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const startOfWeek = (d) => { const x = new Date(d); const k = (x.getDay() + 6) % 7; x.setDate(x.getDate() - k); x.setHours(12, 0, 0, 0); return x; };
const DAYN = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export default function Calendar() {
  const { me, child } = useSession();
  const role = me.user.role;
  const o = useOptions(); const toast = useToast();
  const [view, setView] = useState('month');
  const [cursor, setCursor] = useState(() => { const d = new Date(); d.setHours(12, 0, 0, 0); return d; });
  const [cls, setCls] = useState('');
  const [show, setShow] = useState(null); const [edit, setEdit] = useState(null);
  const [hidden, setHidden] = useState({});
  const range = useMemo(() => {
    if (view === 'week') { const s = startOfWeek(cursor); const e = new Date(s); e.setDate(e.getDate() + 6); return [s, e]; }
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1, 12); const s = startOfWeek(first);
    const e = new Date(s); e.setDate(e.getDate() + 41); return [s, e];
  }, [view, cursor]);
  const childClass = role === 'parent' ? (me.children.find((c) => c.id === child) || {}).class_id : null;
  const classParam = cls || childClass || '';
  const { data, loading, reload } = useFetch(`/calendar?from=${iso(range[0])}&to=${iso(range[1])}${classParam ? `&class_id=${classParam}` : ''}`);
  const del = useDelete(() => { setShow(null); reload(); });
  const events = (data || []).filter((e) => !hidden[e.type]);
  const onDay = (d) => { const k = iso(d); return events.filter((e) => { const s = String(e.start).slice(0, 10); const en = e.end ? String(e.end).slice(0, 10) : s; return k >= s && k <= en; }); };
  const days = []; for (let d = new Date(range[0]); d <= range[1]; d.setDate(d.getDate() + 1)) days.push(new Date(d));
  const move = (n) => { const d = new Date(cursor); if (view === 'week') d.setDate(d.getDate() + 7 * n); else d.setMonth(d.getMonth() + n); setCursor(d); };
  const today = iso(new Date());
  const canAdd = ['admin', 'director', 'superadmin', 'teacher'].includes(role);
  const save = async (v) => {
    const body = { ...v, start_date: v.start_date, end_date: v.end_date || null };
    if (edit.id) await api(`/events/${edit.id}`, { method: 'PUT', body }); else await api('/events', { method: 'POST', body });
    toast('Événement enregistré'); setEdit(null); reload();
  };
  const title = view === 'week' ? `Semaine du ${range[0].toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : cursor.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const Ev = ({ e }) => <div className="cal-e" style={{ borderLeftColor: (KIND[e.type] || KIND.evenement)[1] }} onClick={() => setShow(e)} title={`${(KIND[e.type] || [e.type])[0]} — ${e.title}`}>{e.source !== 'event' && e.class_name && !classParam ? `${e.class_name} · ` : ''}{e.title}</div>;
  return (
    <>
      <PageHeader n="07" kicker="Échéances" title="Calendrier scolaire" desc="Devoirs, contrôles, devoirs surveillés, examens, oraux de synthèse, vacances et événements — au même endroit.">
        {role === 'parent' && <ChildPicker />}
        {canAdd && <button className="btn" onClick={() => setEdit({ initial: { type: 'evenement', start_date: `${iso(cursor)}T08:00` } })}>+ Événement</button>}
      </PageHeader>
      <div className="toolbar">
        <button className="btn ghost sm" onClick={() => move(-1)} aria-label="Précédent">←</button>
        <button className="btn ghost sm" onClick={() => setCursor(new Date())}>Aujourd'hui</button>
        <button className="btn ghost sm" onClick={() => move(1)} aria-label="Suivant">→</button>
        <h3 style={{ fontSize: 20, textTransform: 'capitalize', margin: '0 8px' }}>{title}</h3>
        <Seg value={view} onChange={setView} options={[{ value: 'month', label: 'Mois' }, { value: 'week', label: 'Semaine' }]} />
        {['admin', 'director', 'superadmin', 'teacher', 'accountant'].includes(role) && <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Classe"><option value="">Toutes les classes</option>{o.classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>}
      </div>
      <div className="legend mb16">{Object.entries(KIND).filter(([k]) => k !== 'continu').map(([k, [l, c]]) => (
        <span key={k} style={{ cursor: 'pointer', opacity: hidden[k] ? 0.35 : 1 }} onClick={() => setHidden((h) => ({ ...h, [k]: !h[k] }))}><span className="sw" style={{ background: c }} />{l}</span>
      ))}</div>
      <Card flush>
        <div className="tbl-wrap" style={{ padding: 14 }}>
          {loading ? <Loading /> : view === 'month' ? (
            <div className="cal" style={{ minWidth: 700 }}>
              {DAYN.map((d) => <div key={d} className="cal-h">{d}</div>)}
              {days.map((d) => { const ev = onDay(d); return (
                <div key={iso(d)} className={`cal-d ${d.getMonth() !== cursor.getMonth() ? 'out' : ''} ${iso(d) === today ? 'today' : ''}`}>
                  <div className="cal-n">{d.getDate()}</div>
                  {ev.slice(0, 3).map((e) => <Ev key={e.key} e={e} />)}
                  {ev.length > 3 && <div className="cal-more" style={{ cursor: 'pointer' }} onClick={() => { setView('week'); setCursor(d); }}>+ {ev.length - 3} autre(s)</div>}
                </div>); })}
            </div>
          ) : (
            <div className="week">
              {days.map((d, i) => (
                <div key={iso(d)} className={`week-col ${iso(d) === today ? 'today' : ''}`}>
                  <div className="wh">{DAYN[i]}<b>{d.getDate()}</b></div>
                  {onDay(d).map((e) => <div key={e.key} className="we" style={{ borderLeftColor: (KIND[e.type] || KIND.evenement)[1] }} onClick={() => setShow(e)}>
                    <span className="small muted">{(KIND[e.type] || [e.type])[0]}{String(e.start).length > 10 ? ` · ${new Date(e.start).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : ''}</span><b>{e.title}</b>{e.class_name && <span className="small">{e.class_name}{e.subject ? ` · ${e.subject}` : ''}</span>}</div>)}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
      {show && <Modal title={show.title} onClose={() => setShow(null)} footer={<>
        {show.source === 'event' && canAdd && (role !== 'teacher' || show.created_by === me.user.id) && <><button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => del.ask(`/events/${show.id}`, 'cet événement')}>Supprimer</button>
          <button className="btn ghost" onClick={() => { setEdit({ id: show.id, initial: { ...show, start_date: String(show.start).slice(0, 16), end_date: show.end ? String(show.end).slice(0, 16) : '' } }); setShow(null); }}>Modifier</button></>}
        {show.source === 'homework' && <Link className="btn" to={`/devoirs/${show.id}`}>Ouvrir le devoir</Link>}
        <button className="btn ghost" onClick={() => setShow(null)}>Fermer</button></>}>
        <dl className="kv">
          <dt>Type</dt><dd><Badge>{(KIND[show.type] || [show.type])[0]}</Badge></dd>
          <dt>Date</dt><dd>{fmtDateTime(show.start)}{show.end ? ` → ${fmtDateTime(show.end)}` : ''}</dd>
          {show.class_name && <><dt>Classe</dt><dd>{show.class_name}</dd></>}
          {show.subject && <><dt>Matière</dt><dd>{show.subject}</dd></>}
          {show.description && <><dt>Détails</dt><dd>{show.description}</dd></>}
        </dl>
      </Modal>}
      {edit && <CrudForm title={edit.id ? "Modifier l'événement" : 'Nouvel événement'} initial={edit.initial} onClose={() => setEdit(null)} onSubmit={save} fields={[
        { key: 'title', label: 'Titre', required: true, full: true },
        { key: 'type', label: 'Type', type: 'select', required: true, options: ['examen', 'oral', 'vacances', 'evenement', 'reunion', 'sortie'].map((k) => ({ value: k, label: KIND[k][0] })) },
        { key: 'class_id', label: 'Classe (vide = toute l\'école)', type: 'select', options: o.classes },
        { key: 'start_date', label: 'Début', type: 'datetime', required: true }, { key: 'end_date', label: 'Fin', type: 'datetime' },
        { key: 'description', label: 'Description', type: 'textarea' }]} />}
      {del.dialog}
    </>
  );
}
