import React, { useState } from 'react';
import { api, setSchoolCtx } from '../api';
import { CrudForm } from '../CrudPage';
import { Badge, Card, PageHeader, Stat, Table, useFetch, useSession, useToast, useDelete, Loading, fmtMoney, fmtNum, fmtDate } from '../ui';
import { Bars } from '../charts';

function useEnter() {
  const { refresh } = useSession();
  return (id) => { setSchoolCtx(id); refresh().then(() => { window.history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); }); };
}

function Overview() {
  const { data, loading } = useFetch('/platform/overview');
  const enter = useEnter();
  if (loading) return <Loading />;
  const t = data.reduce((a, s) => ({ students: a.students + s.students, teachers: a.teachers + s.teachers, classes: a.classes + s.classes, users: a.users + s.users, collected: a.collected + s.collected }), { students: 0, teachers: 0, classes: 0, users: 0, collected: 0 });
  return (
    <>
      <PageHeader n="00" kicker="Plateforme SaaS multi-établissements" title={<>Vue <em>d'ensemble</em></>} desc="Chaque établissement est isolé (données, comptes, paramètres). Sélectionnez une école pour l'administrer." />
      <div className="grid g4">
        <Stat label="Établissements actifs" value={data.filter((s) => s.active).length} sub={`${data.length} au total`} />
        <Stat label="Élèves" value={fmtNum(t.students)} sub={`${t.classes} classes`} />
        <Stat label="Comptes utilisateurs" value={fmtNum(t.users)} sub={`${t.teachers} enseignants`} />
        <Stat label="Encaissements (année)" value={fmtMoney(t.collected)} />
      </div>
      <div className="grid g2 mt24">
        <Card title="Élèves par établissement"><Bars data={data.map((s) => ({ ...s, short: s.name.replace('École ', '') }))} x="short" series={[{ key: 'students', name: 'Élèves' }]} /></Card>
        <Card title="Taux de remplissage" sub="élèves / capacité"><Bars data={data.map((s) => ({ short: s.name.replace('École ', ''), fill: Math.round((s.students / s.capacity) * 100) }))} x="short" series={[{ key: 'fill', name: 'Remplissage' }]} unit=" %" refY={100} /></Card>
      </div>
      <Card title="Établissements" className="mt24" flush>
        <Table rows={data} columns={[{ key: 'name', label: 'Établissement', className: 'strong' }, { key: 'city', label: 'Ville' }, { key: 'students', label: 'Élèves', num: true }, { key: 'classes', label: 'Classes', num: true }, { key: 'teachers', label: 'Enseignants', num: true },
          { key: 'collected', label: 'Encaissé', num: true, render: (r) => fmtMoney(r.collected) }, { key: 'active', label: 'Statut', render: (r) => <Badge tone={r.active ? 'ok' : 'bad'}>{r.active ? 'Actif' : 'Suspendu'}</Badge> },
          { key: '_e', label: '', nosort: true, render: (r) => <button className="btn xs" onClick={() => enter(r.id)}>Administrer →</button> }]} />
      </Card>
    </>
  );
}

function Schools() {
  const { data, loading, reload } = useFetch('/schools');
  const toast = useToast(); const enter = useEnter();
  const [edit, setEdit] = useState(null);
  const del = useDelete(reload);
  const save = async (v) => {
    if (edit.id) await api(`/schools/${edit.id}`, { method: 'PUT', body: v }); else await api('/schools', { method: 'POST', body: v });
    toast(edit.id ? 'Établissement modifié' : 'Établissement créé avec son compte administrateur'); setEdit(null); reload();
  };
  return (
    <>
      <PageHeader n="00" kicker="Plateforme SaaS" title="Établissements" desc="Créer un établissement crée un espace isolé et son premier compte administrateur."><button className="btn" onClick={() => setEdit({ initial: { capacity: 400 } })}>+ Nouvel établissement</button></PageHeader>
      <Card flush>{loading ? <Loading /> : <Table rows={data} columns={[{ key: 'name', label: 'Nom', className: 'strong' }, { key: 'slug', label: 'Identifiant', className: 'mono small' }, { key: 'city', label: 'Ville' }, { key: 'capacity', label: 'Capacité', num: true },
        { key: 'created_at', label: 'Créé le', render: (r) => fmtDate(r.created_at) }, { key: 'active', label: 'Statut', render: (r) => <Badge tone={r.active ? 'ok' : 'bad'}>{r.active ? 'Actif' : 'Suspendu'}</Badge> },
        { key: '_a', label: '', nosort: true, className: 'actions', render: (r) => <span className="btn-row" style={{ justifyContent: 'flex-end' }}><button className="btn xs" onClick={() => enter(r.id)}>Administrer</button><button className="btn ghost xs" onClick={() => setEdit({ id: r.id, initial: r })}>Modifier</button><button className="btn danger xs" onClick={() => del.ask(`/schools/${r.id}`, r.name)}>Supprimer</button></span> }]} />}</Card>
      {edit && <CrudForm title={edit.id ? "Modifier l'établissement" : 'Nouvel établissement'} initial={edit.initial} onClose={() => setEdit(null)} onSubmit={save} fields={[
        { key: 'name', label: 'Nom', required: true, full: true }, { key: 'slug', label: 'Identifiant (slug)', required: true, hint: 'minuscules, chiffres, tirets', hidden: (v) => !!v.id },
        { key: 'city', label: 'Ville' }, { key: 'address', label: 'Adresse' }, { key: 'phone', label: 'Téléphone' }, { key: 'email', label: 'E-mail', type: 'email' }, { key: 'capacity', label: "Capacité d'accueil", type: 'number' }, { key: 'motto', label: 'Devise' },
        { key: 'active', label: 'Établissement actif', type: 'checkbox', hidden: (v) => !v.id },
        { key: 'admin_email', label: 'E-mail du premier administrateur', type: 'email', hidden: (v) => !!v.id }, { key: 'admin_password', label: 'Mot de passe temporaire', type: 'password', hint: 'Défaut : Demo@2026', hidden: (v) => !!v.id }]} />}
      {del.dialog}
    </>
  );
}

export default function Platform({ tab }) { return tab === 'schools' ? <Schools /> : <Overview />; }
