import React, { useState } from 'react';
import { api } from '../api';
import { CrudForm } from '../CrudPage';
import { Badge, Card, PageHeader, Table, useFetch, useSession, useToast, useDelete, Loading, Empty, fmtDate, fmtDateTime, ago } from '../ui';

const AUD = { all: 'Tout le monde', parents: 'Parents', teachers: 'Enseignants', students: 'Élèves', staff: 'Personnel' };

function Announcements() {
  const { me } = useSession(); const toast = useToast();
  const { data, loading, reload } = useFetch('/announcements');
  const [edit, setEdit] = useState(null);
  const staff = ['admin', 'director', 'superadmin'].includes(me.user.role);
  const publish = async (v) => { await api('/announcements', { method: 'POST', body: v }); toast('Annonce publiée — destinataires notifiés'); setEdit(null); reload(); };
  const read = (a) => !a.read && api(`/announcements/${a.id}/read`, { method: 'POST' }).then(reload).catch(() => {});
  return (
    <>
      <PageHeader n="09" kicker="Communication" title="Annonces" desc="Une annonce publiée est immuable : en cas d'erreur, publiez une annonce corrective.">
        {staff && <button className="btn" onClick={() => setEdit({ initial: { audience: 'all' } })}>+ Publier une annonce</button>}
      </PageHeader>
      {loading ? <Loading /> : !(data || []).length ? <Empty title="Aucune annonce" /> : (
        <div className="grid" style={{ gap: 14 }}>{data.map((a) => (
          <article key={a.id} className="card" onMouseEnter={() => read(a)} style={{ borderLeft: a.read ? undefined : '3px solid var(--navy-600)' }}>
            <div className="card-h"><h3>{a.title}</h3><Badge tone="muted">{AUD[a.audience]}</Badge>{a.corrects_id && <Badge tone="warn">Correctif de « {a.corrects_title} »</Badge>}{!a.read && <Badge tone="navy">Nouveau</Badge>}
              <span className="right small muted">{a.author} · {fmtDateTime(a.published_at)}</span></div>
            <div className="card-b"><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{a.body}</p>
              {staff && <div className="row-flex mt16"><span className="small muted">Lue par {a.read_count} personne(s) · 🔒 non modifiable</span><button className="btn ghost xs" style={{ marginLeft: 'auto' }} onClick={() => setEdit({ initial: { audience: a.audience, corrects_id: a.id, title: `Correctif : ${a.title}` } })}>Publier un correctif</button></div>}
            </div>
          </article>))}</div>
      )}
      {edit && <CrudForm title="Publier une annonce" submitLabel="Publier" initial={edit.initial} onClose={() => setEdit(null)} onSubmit={publish} fields={[
        { key: 'title', label: 'Titre', required: true, full: true }, { key: 'audience', label: 'Visible par', type: 'select', options: Object.entries(AUD).map(([value, label]) => ({ value, label })), required: true },
        { key: 'body', label: 'Contenu', type: 'textarea', required: true }]} />}
    </>
  );
}

function Complaints() {
  const { me } = useSession(); const toast = useToast();
  const { data, loading, reload } = useFetch('/complaints');
  const [edit, setEdit] = useState(null);
  const del = useDelete(reload);
  const parent = me.user.role === 'parent';
  const save = async (v) => {
    if (edit.id) await api(`/complaints/${edit.id}`, { method: 'PUT', body: v }); else await api('/complaints', { method: 'POST', body: v });
    toast(edit.id ? 'Réclamation mise à jour' : 'Réclamation transmise à l\'administration'); setEdit(null); reload();
  };
  const tone = { ouverte: 'bad', en_cours: 'warn', resolue: 'ok' };
  const label = { ouverte: 'Ouverte', en_cours: 'En cours', resolue: 'Résolue' };
  return (
    <>
      <PageHeader n="09" kicker="Relation familles" title="Réclamations & demandes" desc={parent ? 'Signalez un problème ou formulez une demande ; vous serez notifié de son traitement.' : 'Suivi et traitement des demandes des parents.'}>
        {parent && <button className="btn" onClick={() => setEdit({ initial: { category: 'Pédagogie' } })}>+ Nouvelle réclamation</button>}
      </PageHeader>
      <Card flush>{loading ? <Loading /> : <Table rows={data || []} columns={[
        { key: 'created_at', label: 'Date', render: (r) => fmtDate(r.created_at), sort: (r) => r.created_at }, { key: 'subject', label: 'Objet', className: 'strong' }, { key: 'category', label: 'Catégorie' },
        ...(parent ? [] : [{ key: 'parent', label: 'Parent' }]), { key: 'student', label: 'Élève' },
        { key: 'status', label: 'Statut', render: (r) => <Badge tone={tone[r.status]}>{label[r.status]}</Badge> }, { key: 'response', label: 'Réponse', className: 'small', render: (r) => r.response || '—' },
        { key: '_a', label: '', nosort: true, className: 'actions', render: (r) => <span className="btn-row" style={{ justifyContent: 'flex-end' }}>
          {(!parent || r.status === 'ouverte') && <button className="btn ghost xs" onClick={() => setEdit({ id: r.id, initial: r })}>{parent ? 'Modifier' : 'Traiter'}</button>}
          {(parent ? r.status === 'ouverte' : true) && <button className="btn danger xs" onClick={() => del.ask(`/complaints/${r.id}`, 'cette réclamation')}>Supprimer</button>}</span> },
      ]} />}</Card>
      {edit && <CrudForm title={edit.id ? (parent ? 'Modifier la réclamation' : 'Traiter la réclamation') : 'Nouvelle réclamation'} initial={edit.initial} onClose={() => setEdit(null)} onSubmit={save} fields={parent ? [
        { key: 'category', label: 'Catégorie', type: 'select', options: ['Pédagogie', 'Transport', 'Cantine', 'Facturation', 'Comportement', 'Infrastructure', 'Autre'].map((x) => ({ value: x, label: x })) },
        { key: 'student_id', label: 'Enfant concerné', type: 'select', options: me.children.map((c) => ({ value: c.id, label: c.first_name })) },
        { key: 'subject', label: 'Objet', required: true, full: true }, { key: 'body', label: 'Description', type: 'textarea', required: true }] : [
        { key: 'status', label: 'Statut', type: 'select', options: Object.entries(label).map(([value, l]) => ({ value, label: l })), required: true },
        { key: 'response', label: 'Réponse au parent', type: 'textarea' }]} />}
      {del.dialog}
    </>
  );
}

function Notifications() {
  const { data, loading, reload } = useFetch('/notifications');
  return (
    <>
      <PageHeader n="09" kicker="Communication" title="Notifications"><button className="btn ghost" onClick={() => api('/notifications/read-all', { method: 'POST' }).then(reload)}>Tout marquer comme lu</button></PageHeader>
      <Card flush>{loading ? <Loading /> : <ul className="list">{data.items.map((n) => <li key={n.id}><div className="l-main"><div className="l-title">{n.title}</div><div className="l-sub">{n.body}</div></div><span className="small muted">{ago(n.created_at)}</span>{!n.read_at && <Badge tone="navy">Nouveau</Badge>}</li>)}</ul>}</Card>
    </>
  );
}

export default function Comms({ page }) {
  if (page === 'announcements') return <Announcements />;
  if (page === 'complaints') return <Complaints />;
  return <Notifications />;
}
