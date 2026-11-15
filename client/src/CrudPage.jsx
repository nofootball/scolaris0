import React, { useMemo, useState } from 'react';
import { api } from './api';
import { Card, Field, Modal, PageHeader, Table, useDelete, useFetch, useToast, Loading, ErrorBox, useSession } from './ui';

/**
 * Page CRUD générique (Ajouter / Modifier / Supprimer) pilotée par configuration.
 * fields: [{ key, label, type: text|number|date|datetime|select|textarea|checkbox|email, options|optionsFrom, required, full, hint }]
 */
export function CrudForm({ fields, initial, onSubmit, onClose, title, submitLabel = 'Enregistrer' }) {
  const [v, setV] = useState(() => ({ ...Object.fromEntries(fields.map((f) => [f.key, f.default ?? (f.type === 'checkbox' ? false : '')])), ...(initial || {}) }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k, val) => setV((x) => ({ ...x, [k]: val }));
  const submit = async (e) => {
    e && e.preventDefault();
    for (const f of fields) if (f.required && (v[f.key] === '' || v[f.key] == null)) { setErr(`Le champ « ${f.label} » est obligatoire`); return; }
    setBusy(true); setErr(null);
    try { await onSubmit(v); } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annuler</button><button className="btn" disabled={busy} onClick={submit}>{busy ? 'Enregistrement…' : submitLabel}</button></>}>
      <form onSubmit={submit} className="form-grid">
        {fields.filter((f) => !f.hidden || !f.hidden(v)).map((f) => (
          <Field key={f.key} label={f.type === 'checkbox' ? null : f.label} required={f.required} hint={f.hint} full={f.full || f.type === 'textarea'}>
            {f.type === 'select' ? (
              <select value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} aria-label={f.label}>
                <option value="">{f.placeholder || '— Choisir —'}</option>
                {(f.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} aria-label={f.label} />
            ) : f.type === 'checkbox' ? (
              <label className="check"><input type="checkbox" checked={!!v[f.key]} onChange={(e) => set(f.key, e.target.checked)} />{f.label}</label>
            ) : (
              <input type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'datetime' ? 'datetime-local' : f.type === 'email' ? 'email' : f.type === 'password' ? 'password' : 'text'}
                step={f.step || (f.type === 'number' ? 'any' : undefined)} value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} aria-label={f.label} />
            )}
          </Field>
        ))}
        <button type="submit" hidden />
      </form>
      {err && <div className="alert danger"><span className="ai">!</span>{err}</div>}
    </Modal>
  );
}

export default function CrudPage({ n, kicker, title, desc, endpoint, listPath, columns, fields, canWrite = true, search = (r) => JSON.stringify(r), label = (r) => r.name, toForm, extraActions, filters, headerActions, rowLink }) {
  const { data, loading, error, reload } = useFetch(listPath || endpoint);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const toast = useToast();
  const del = useDelete(reload);
  const rows = useMemo(() => (data || []).filter((r) => !q || search(r).toLowerCase().includes(q.toLowerCase())), [data, q, search]);
  const save = async (v) => {
    const body = { ...v };
    for (const f of fields) if (f.type === 'number' && body[f.key] === '') body[f.key] = null;
    if (edit.id) await api(`${endpoint}/${edit.id}`, { method: 'PUT', body });
    else await api(endpoint, { method: 'POST', body });
    toast(edit.id ? 'Modification enregistrée et journalisée' : 'Ajout effectué');
    setEdit(null); reload();
  };
  const cols = canWrite ? [...columns, {
    key: '_a', label: '', nosort: true, className: 'actions', render: (r) => (
      <span className="btn-row" style={{ justifyContent: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
        {extraActions && extraActions(r, reload)}
        <button className="btn ghost xs" onClick={() => setEdit({ id: r.id, initial: toForm ? toForm(r) : r })}>Modifier</button>
        <button className="btn danger xs" onClick={() => del.ask(`${endpoint}/${r.id}`, `« ${label(r)} »`)}>Supprimer</button>
      </span>
    ),
  }] : columns;
  return (
    <>
      <PageHeader n={n} kicker={kicker} title={title} desc={desc}>
        {headerActions}
        {canWrite && <button className="btn" onClick={() => setEdit({ initial: {} })}>+ Ajouter</button>}
      </PageHeader>
      <div className="toolbar">
        <input type="search" className="search" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" />
        {filters}
        <span className="muted small" style={{ marginLeft: 'auto' }}>{rows.length} enregistrement(s)</span>
      </div>
      <Card flush>
        {loading ? <Loading /> : error ? <div className="card-b"><ErrorBox error={error} /></div> : <Table columns={cols} rows={rows} onRow={rowLink} />}
      </Card>
      {edit && <CrudForm title={edit.id ? `Modifier — ${title}` : `Ajouter — ${title}`} fields={fields} initial={edit.initial} onClose={() => setEdit(null)} onSubmit={save} />}
      {del.dialog}
    </>
  );
}

// Options partagées (chargées depuis l'API)
export function useOptions() {
  const { me } = useSession();
  const staffish = ['admin', 'director', 'superadmin', 'teacher', 'accountant'].includes(me.user.role);
  const classes = useFetch('/classes');
  const subjects = useFetch('/subjects');
  const teachers = useFetch(staffish ? '/teachers' : null);
  const rooms = useFetch(['admin', 'director', 'superadmin', 'teacher'].includes(me.user.role) ? '/rooms' : null);
  return {
    classes: (classes.data || []).map((c) => ({ value: c.id, label: c.name, level: c.level })),
    subjects: (subjects.data || []).map((s) => ({ value: s.id, label: s.name, color: s.color })),
    teachers: (teachers.data || []).map((t) => ({ value: t.id, label: `${t.first_name} ${t.last_name}` })),
    rooms: (rooms.data || []).map((r) => ({ value: r.id, label: r.name })),
    raw: { classes: classes.data || [], subjects: subjects.data || [], teachers: teachers.data || [], rooms: rooms.data || [] },
  };
}
export const LEVELS = ['1ère année', '2ème année', '3ème année', '4ème année', '5ème année', '6ème année'].map((l) => ({ value: l, label: l }));
