import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, openFile } from '../api';
import { useOptions } from '../CrudPage';
import { Badge, Card, Field, FileChips, Modal, PageHeader, Table, useFetch, useSession, useToast, useDelete, Loading, ErrorBox, fmtDateTime, Seg, Empty } from '../ui';
import { ChildPicker } from './Timetable';

const STATUS = { rendu: ['Rendu', 'ok'], en_retard: ['En retard', 'warn'], non_rendu: ['Non rendu', 'bad'], en_attente: ['En attente', 'muted'], note: ['Noté', 'navy'] };
const isPast = (d) => new Date(d) < new Date();
const toLocal = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };

function HomeworkForm({ hw, onClose, onSaved }) {
  const o = useOptions(); const toast = useToast();
  const [v, setV] = useState(hw ? { ...hw, due_date: toLocal(hw.due_date) } : { title: '', description: '', class_id: '', subject_id: '', due_date: '', max_score: 20 });
  const [files, setFiles] = useState([]);
  const [remove, setRemove] = useState([]);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async () => {
    setErr(null);
    const f = new FormData();
    ['title', 'description', 'class_id', 'subject_id', 'max_score'].forEach((k) => v[k] != null && f.append(k, v[k]));
    if (v.due_date) f.append('due_date', new Date(v.due_date).toISOString());
    files.forEach((x) => f.append('files', x));
    if (remove.length) f.append('remove_files', remove.join(','));
    try { await api(hw ? `/homeworks/${hw.id}` : '/homeworks', { method: hw ? 'PUT' : 'POST', form: f }); toast(hw ? 'Devoir modifié' : 'Devoir publié — élèves et parents notifiés'); onSaved(); } catch (e) { setErr(e.message); }
  };
  return (
    <Modal title={hw ? 'Modifier le devoir' : 'Publier un devoir'} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annuler</button><button className="btn" onClick={save}>{hw ? 'Enregistrer' : 'Publier'}</button></>}>
      <div className="form-grid">
        <Field label="Titre" required full><input value={v.title} onChange={set('title')} /></Field>
        {!hw && <Field label="Classe" required><select value={v.class_id} onChange={set('class_id')}><option value="">—</option>{o.classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>}
        {!hw && <Field label="Matière" required><select value={v.subject_id} onChange={set('subject_id')}><option value="">—</option>{o.subjects.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>}
        <Field label="Date et heure de remise" required><input type="datetime-local" value={v.due_date} onChange={set('due_date')} /></Field>
        <Field label="Barème (sur)"><input type="number" value={v.max_score} onChange={set('max_score')} /></Field>
        <Field label="Consignes" full><textarea value={v.description || ''} onChange={set('description')} /></Field>
        {hw && hw.files && hw.files.length > 0 && <Field label="Pièces jointes actuelles" full><div className="files">{hw.files.map((f) => <label key={f.id} className="file-chip"><input type="checkbox" checked={remove.includes(f.id)} onChange={(e) => setRemove(e.target.checked ? [...remove, f.id] : remove.filter((x) => x !== f.id))} />Retirer {f.filename}</label>)}</div></Field>}
        <Field label="Ajouter des pièces jointes (PDF, images, documents)" full><input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.odt,.txt" onChange={(e) => setFiles([...e.target.files])} /></Field>
      </div>
      {err && <div className="alert danger"><span className="ai">!</span>{err}</div>}
    </Modal>
  );
}

function HomeworkList() {
  const { me, child } = useSession(); const nav = useNavigate();
  const role = me.user.role;
  const teacherish = ['teacher', 'admin', 'director', 'superadmin'].includes(role);
  const [filter, setFilter] = useState('upcoming');
  const [create, setCreate] = useState(false);
  const { data, loading, error, reload } = useFetch(`/homeworks${role === 'parent' ? `?student_id=${child}` : ''}`);
  const rows = (data || []).filter((h) => (filter === 'upcoming' ? !isPast(h.due_date) : filter === 'past' ? isPast(h.due_date) : true));
  const familyCols = [
    { key: 'due_date', label: 'À rendre', render: (r) => <b className={isPast(r.due_date) ? 'muted' : ''}>{fmtDateTime(r.due_date)}</b>, sort: (r) => r.due_date },
    { key: 'title', label: 'Devoir', className: 'strong', render: (r) => <Link to={`/devoirs/${r.id}`}>{r.title}</Link> },
    { key: 'subject', label: 'Matière', render: (r) => <span className="row-flex"><span className="dot-c" style={{ background: r.color }} />{r.subject}</span> }, { key: 'teacher', label: 'Enseignant' },
    { key: 'status', label: 'Statut', render: (r) => (r.graded_at ? <Badge tone="navy">Noté · {r.score}/{r.max_score}</Badge> : r.submitted_at ? <Badge tone={new Date(r.submitted_at) > new Date(r.due_date) ? 'warn' : 'ok'}>{new Date(r.submitted_at) > new Date(r.due_date) ? 'Rendu en retard' : '✓ Rendu'}</Badge> : isPast(r.due_date) ? <Badge tone="bad">Non rendu</Badge> : <Badge tone="muted">À faire</Badge>) },
    ...(role === 'parent' ? [{ key: 'seen', label: 'Vu', render: (r) => (r.seen ? <Badge tone="ok">✓ Vu</Badge> : '—') }] : []),
  ];
  const teacherCols = [
    { key: 'due_date', label: 'Remise', render: (r) => fmtDateTime(r.due_date), sort: (r) => r.due_date }, { key: 'title', label: 'Devoir', className: 'strong', render: (r) => <Link to={`/devoirs/${r.id}`}>{r.title}</Link> },
    { key: 'class_name', label: 'Classe' }, { key: 'subject', label: 'Matière' },
    { key: 'submission_count', label: 'Dépôts', num: true, render: (r) => `${r.submission_count} / ${r.class_size}` },
    { key: 'file_count', label: 'Fichiers', num: true }, { key: 'correction', label: 'Corrigé', render: (r) => (r.correction_file_id ? <Badge tone="ok">Publié</Badge> : '—') },
  ];
  return (
    <>
      <PageHeader n="05" kicker="Travail à la maison" title="Devoirs" desc={teacherish ? 'Publiez consignes et pièces jointes, suivez les dépôts, notez et partagez le corrigé.' : 'Consignes, dates limites, dépôt des travaux et corrections.'}>
        {role === 'parent' && <ChildPicker />}
        {teacherish && <button className="btn" onClick={() => setCreate(true)}>+ Publier un devoir</button>}
      </PageHeader>
      <div className="toolbar"><Seg value={filter} onChange={setFilter} options={[{ value: 'upcoming', label: 'À venir' }, { value: 'past', label: 'Échus' }, { value: 'all', label: 'Tous' }]} /><span className="small muted" style={{ marginLeft: 'auto' }}>{rows.length} devoir(s)</span></div>
      <Card flush>{loading ? <Loading /> : error ? <div className="card-b"><ErrorBox error={error} /></div> : <Table rows={rows} columns={teacherish ? teacherCols : familyCols} onRow={(r) => nav(`/devoirs/${r.id}`)} />}</Card>
      {create && <HomeworkForm onClose={() => setCreate(false)} onSaved={() => { setCreate(false); reload(); }} />}
    </>
  );
}

function GradeSubmission({ hw, sub, onClose, onSaved }) {
  const toast = useToast();
  const [v, setV] = useState({ score: sub.score ?? '', comment: sub.comment ?? '' });
  const save = async () => { try { await api(`/homeworks/${hw.id}/submissions/${sub.id}`, { method: 'PUT', body: v }); toast('Note publiée — élève et parent notifiés'); onSaved(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <Modal title={`Noter — ${sub.first_name} ${sub.last_name}`} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annuler</button><button className="btn" onClick={save}>Publier la note</button></>}>
      <p className="small muted" style={{ marginTop: 0 }}>Déposé le {fmtDateTime(sub.submitted_at)}{sub.note ? ` — « ${sub.note} »` : ''}</p>
      <FileChips files={sub.files} />
      <div className="form-grid mt16"><Field label={`Note / ${hw.max_score}`}><input value={v.score} onChange={(e) => setV({ ...v, score: e.target.value })} inputMode="decimal" /></Field>
        <Field label="Commentaire" full><textarea value={v.comment} onChange={(e) => setV({ ...v, comment: e.target.value })} /></Field></div>
    </Modal>
  );
}

function HomeworkDetail({ id }) {
  const { me, child } = useSession(); const toast = useToast(); const nav = useNavigate();
  const role = me.user.role;
  const q = role === 'parent' ? `?student_id=${child}` : '';
  const { data: hw, loading, error, reload } = useFetch(`/homeworks/${id}${q}`);
  const teacherish = ['teacher', 'admin', 'director', 'superadmin'].includes(role);
  const subs = useFetch(teacherish ? `/homeworks/${id}/submissions` : null);
  const [edit, setEdit] = useState(false); const [grade, setGrade] = useState(null);
  const [files, setFiles] = useState([]); const [note, setNote] = useState('');
  const del = useDelete(() => nav('/devoirs'));
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const past = isPast(hw.due_date);
  const submit = async () => {
    if (!files.length) return toast('Ajoutez au moins un fichier', 'err');
    const f = new FormData(); files.forEach((x) => f.append('files', x)); f.append('note', note);
    try { await api(`/homeworks/${id}/submit`, { method: 'POST', form: f }); toast('Travail déposé — votre enseignant est notifié'); setFiles([]); reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const uploadCorrection = async (file) => {
    const f = new FormData(); f.append('file', file);
    try { await api(`/homeworks/${id}/correction`, { method: 'POST', form: f }); toast('Corrigé publié (visible après la date de remise)'); reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const seen = async () => { try { await api(`/homeworks/${id}/seen`, { method: 'POST', body: { student_id: child } }); toast('Marqué comme vu'); } catch (e) { toast(e.message, 'err'); } };
  const sub = hw.submission;
  const counts = (subs.data ? subs.data.rows : []).reduce((a, r) => ({ ...a, [r.status]: (a[r.status] || 0) + 1 }), {});
  return (
    <>
      <PageHeader n="05" kicker={<><Link to="/devoirs">Devoirs</Link> / {hw.subject}</>} title={hw.title} desc={`${hw.class_name} · ${hw.teacher || ''} · à rendre le ${fmtDateTime(hw.due_date)}`}>
        {role === 'parent' && <><ChildPicker /><button className="btn ghost" onClick={seen}>✓ Marquer comme vu</button></>}
        {teacherish && <><button className="btn ghost" onClick={() => setEdit(true)}>Modifier</button><button className="btn danger" onClick={() => del.ask(`/homeworks/${id}`, 'ce devoir')}>Supprimer</button></>}
      </PageHeader>
      <div className="grid g3">
        <Card title="Consignes" className="span2">
          <p style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{hw.description || 'Aucune consigne détaillée.'}</p>
          <FileChips files={hw.files} />
        </Card>
        <Card title="Corrigé">
          {hw.correction ? (hw.correction.hidden ? <p className="muted small" style={{ margin: 0 }}>Le corrigé sera disponible après la date de remise.</p> : <FileChips files={[hw.correction]} />) : <p className="muted small" style={{ marginTop: 0 }}>Pas encore de corrigé.</p>}
          {teacherish && <Field label="Publier / remplacer le corrigé"><input type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" onChange={(e) => e.target.files[0] && uploadCorrection(e.target.files[0])} /></Field>}
        </Card>
      </div>

      {(role === 'student' || role === 'parent') && (
        <Card title={role === 'student' ? 'Mon dépôt' : 'Dépôt de votre enfant'} className="mt24">
          {sub ? (
            <>
              <div className="row-flex"><Badge tone={sub.graded_at ? 'navy' : new Date(sub.submitted_at) > new Date(hw.due_date) ? 'warn' : 'ok'}>{sub.graded_at ? 'Noté' : new Date(sub.submitted_at) > new Date(hw.due_date) ? 'Rendu en retard' : 'Rendu'}</Badge><span className="small muted">Déposé le {fmtDateTime(sub.submitted_at)}</span></div>
              <div className="mt8"><FileChips files={sub.files} /></div>
              {sub.graded_at && <div className="alert info mt16"><span className="ai">{sub.score ?? '—'}/{hw.max_score}</span><div><b>Commentaire de l'enseignant :</b> {sub.comment || '—'}</div></div>}
            </>
          ) : <p className="muted" style={{ marginTop: 0 }}>{past ? 'Aucun travail déposé — la date de remise est dépassée.' : 'Aucun travail déposé pour le moment.'}</p>}
          {role === 'student' && !past && !(sub && sub.graded_at) && (
            <div className="mt16">
              <Field label={sub ? 'Remplacer mon dépôt' : 'Déposer mon travail (PDF, images, documents)'}><input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.odt,.txt" onChange={(e) => setFiles([...e.target.files])} /></Field>
              <Field label="Message pour l'enseignant (facultatif)"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              <button className="btn" onClick={submit}>{sub ? 'Remplacer le dépôt' : 'Déposer'}</button>
            </div>
          )}
        </Card>
      )}

      {teacherish && (
        <Card title="Travaux rendus" className="mt24" flush right={<div className="row-flex">{Object.entries(counts).map(([k, n]) => <Badge key={k} tone={STATUS[k][1]}>{STATUS[k][0]} · {n}</Badge>)}</div>}>
          {subs.loading ? <Loading /> : !subs.data ? <Empty /> : <Table rows={subs.data.rows.map((r) => ({ ...r, key: r.student_id }))} columns={[
            { key: 'last_name', label: 'Élève', className: 'strong', render: (r) => `${r.last_name} ${r.first_name}` },
            { key: 'status', label: 'Statut', render: (r) => <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge> },
            { key: 'submitted_at', label: 'Déposé le', render: (r) => (r.submitted_at ? fmtDateTime(r.submitted_at) : '—') },
            { key: 'files', label: 'Fichiers', nosort: true, render: (r) => <FileChips files={r.files} /> },
            { key: 'score', label: 'Note', num: true, render: (r) => (r.score != null ? `${r.score}/${hw.max_score}` : '—') },
            { key: '_g', label: '', nosort: true, render: (r) => r.id && <button className="btn ghost xs" onClick={() => setGrade(r)}>{r.graded_at ? 'Modifier la note' : 'Noter'}</button> },
          ]} />}
        </Card>
      )}
      {edit && <HomeworkForm hw={hw} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />}
      {grade && <GradeSubmission hw={hw} sub={grade} onClose={() => setGrade(null)} onSaved={() => { setGrade(null); subs.reload(); }} />}
      {del.dialog}
    </>
  );
}

export default function Homework() {
  const { id } = useParams();
  return id ? <HomeworkDetail id={id} key={id} /> : <HomeworkList />;
}
export { openFile };
