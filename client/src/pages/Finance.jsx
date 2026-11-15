import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, openFile } from '../api';
import CrudPage, { CrudForm } from '../CrudPage';
import { Badge, Card, PageHeader, Stat, Table, Tabs, useFetch, useSession, useToast, useDelete, Loading, fmtDate, fmtMoney, Modal, Confirm } from '../ui';

const METHODS = [{ value: 'especes', label: 'Espèces' }, { value: 'virement', label: 'Virement' }, { value: 'mobile_money', label: 'Mobile money' }, { value: 'cheque', label: 'Chèque' }];
const ML = Object.fromEntries(METHODS.map((m) => [m.value, m.label]));
const iso = () => new Date().toISOString().slice(0, 10);

function Receipt({ r }) {
  const toast = useToast();
  return <button className="btn ghost xs" onClick={(e) => { e.stopPropagation(); openFile(`/payments/${r.id}/receipt`).catch((x) => toast(x.message, 'err')); }}>Reçu PDF</button>;
}

function Payments() {
  const toast = useToast();
  const { data, loading, reload } = useFetch('/payments');
  const bal = useFetch('/payments/balances');
  const fees = useFetch('/fees');
  const [tab, setTab] = useState('list');
  const [edit, setEdit] = useState(null); const [done, setDone] = useState(null); const [remind, setRemind] = useState(false);
  const [q, setQ] = useState('');
  const del = useDelete(() => { reload(); bal.reload(); });
  const students = (bal.data || []).map((b) => ({ value: b.student_id, label: `${b.last_name} ${b.first_name} — ${b.class_name || ''} (solde ${fmtMoney(b.balance)})` })).sort((a, b) => a.label.localeCompare(b.label));
  const save = async (v) => {
    if (edit.id) { await api(`/payments/${edit.id}`, { method: 'PUT', body: v }); toast('Paiement modifié (journalisé)'); setEdit(null); }
    else { const r = await api('/payments', { method: 'POST', body: v }); setEdit(null); setDone(r); }
    reload(); bal.reload();
  };
  const sendReminders = async () => { try { const r = await api('/payments/reminders', { method: 'POST' }); toast(`${r.sent} relance(s) envoyée(s) aux parents`); } catch (e) { toast(e.message, 'err'); } setRemind(false); };
  const k = useMemo(() => { const b = bal.data || []; const due = b.reduce((s, x) => s + x.total_due, 0); const paid = b.reduce((s, x) => s + x.paid, 0); const toDate = b.reduce((s, x) => s + x.due_to_date, 0);
    return { due, paid, toDate, late: b.filter((x) => x.overdue > 0), overdue: b.reduce((s, x) => s + x.overdue, 0) }; }, [bal.data]);
  const rows = (data || []).filter((r) => !q || `${r.first_name} ${r.last_name} ${r.receipt_number} ${r.reference || ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageHeader n="08" kicker="Gestion financière" title="Paiements" desc="Chaque paiement enregistré met à jour le solde, génère un reçu PDF et envoie automatiquement un message au parent.">
        <button className="btn ghost" onClick={() => setRemind(true)}>Relancer les impayés ({k.late.length})</button>
        <button className="btn" onClick={() => setEdit({ initial: { date: iso(), method: 'especes' } })}>+ Enregistrer un paiement</button>
      </PageHeader>
      <div className="grid g4 mb16">
        <Stat label="Total attendu (année)" value={fmtMoney(k.due)} />
        <Stat label="Encaissé" value={fmtMoney(k.paid)} bar={(k.paid / (k.due || 1)) * 100} sub={`${Math.round((k.paid / (k.due || 1)) * 100)}% du total annuel`} />
        <Stat label="Recouvrement à date" value={`${Math.round((k.paid / (k.toDate || 1)) * 100)}%`} sub={`échéances dues : ${fmtMoney(k.toDate)}`} />
        <Stat label="Retards de paiement" value={k.late.length} tone={k.late.length ? 'down' : ''} sub={`${fmtMoney(k.overdue)} échus`} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'list', label: 'Journal des paiements' }, { value: 'bal', label: 'Soldes par élève' }, { value: 'late', label: 'Retards', count: k.late.length }]} />
      {tab === 'list' && <>
        <div className="toolbar"><input type="search" className="search" placeholder="Élève, n° de reçu, référence…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" /></div>
        <Card flush>{loading ? <Loading /> : <Table rows={rows} max={200} columns={[
          { key: 'date', label: 'Date', render: (r) => fmtDate(r.date), sort: (r) => r.date }, { key: 'receipt_number', label: 'Reçu', className: 'mono small' },
          { key: 'last_name', label: 'Élève', className: 'strong', render: (r) => <Link to={`/eleves/${r.student_id}`}>{r.last_name} {r.first_name}</Link> }, { key: 'class_name', label: 'Classe' },
          { key: 'label', label: 'Objet', className: 'small' }, { key: 'method', label: 'Mode', render: (r) => ML[r.method] }, { key: 'amount', label: 'Montant', num: true, render: (r) => fmtMoney(r.amount, 3) },
          { key: '_a', label: '', nosort: true, className: 'actions', render: (r) => <span className="btn-row" style={{ justifyContent: 'flex-end' }}><Receipt r={r} />
            <button className="btn ghost xs" onClick={() => setEdit({ id: r.id, initial: r })}>Modifier</button><button className="btn danger xs" onClick={() => del.ask(`/payments/${r.id}`, `le paiement ${r.receipt_number}`)}>Supprimer</button></span> },
        ]} />}</Card>
      </>}
      {tab !== 'list' && <Card flush>{bal.loading ? <Loading /> : <Table rows={(tab === 'late' ? k.late : bal.data || []).map((b) => ({ ...b, id: b.student_id }))} max={300} columns={[
        { key: 'last_name', label: 'Élève', className: 'strong', render: (r) => <Link to={`/eleves/${r.student_id}`}>{r.last_name} {r.first_name}</Link> }, { key: 'class_name', label: 'Classe' },
        { key: 'parent_name', label: 'Parent', render: (r) => <span className="small">{r.parent_name}<br /><span className="muted">{r.parent_phone}</span></span> },
        { key: 'total_due', label: 'Dû annuel', num: true, render: (r) => fmtMoney(r.total_due) }, { key: 'paid', label: 'Versé', num: true, render: (r) => fmtMoney(r.paid) },
        { key: 'balance', label: 'Solde', num: true, render: (r) => fmtMoney(r.balance) },
        { key: 'overdue', label: 'Échu', num: true, render: (r) => (r.overdue > 0 ? <Badge tone="bad">! {fmtMoney(r.overdue)}</Badge> : <Badge tone="ok">✓ À jour</Badge>) },
        { key: 'last_payment', label: 'Dernier paiement', render: (r) => fmtDate(r.last_payment) },
      ]} />}</Card>}
      {edit && <CrudForm title={edit.id ? 'Modifier le paiement' : 'Enregistrer un paiement'} initial={edit.initial} onClose={() => setEdit(null)} onSubmit={save} submitLabel={edit.id ? 'Enregistrer' : 'Valider le paiement'} fields={[
        ...(edit.id ? [] : [{ key: 'student_id', label: 'Élève', type: 'select', options: students, required: true, full: true }]),
        { key: 'amount', label: 'Montant (DT)', type: 'number', required: true }, { key: 'method', label: 'Mode de paiement', type: 'select', options: METHODS, required: true },
        { key: 'date', label: 'Date', type: 'date', required: true }, { key: 'reference', label: 'Référence (virement, chèque…)' },
        { key: 'label', label: 'Objet', type: 'select', options: (fees.data || []).map((f) => ({ value: f.label, label: `${f.label} — ${fmtMoney(f.amount)}` })), full: true },
      ]} />}
      {done && <Modal title="Paiement enregistré" onClose={() => setDone(null)} footer={<><button className="btn ghost" onClick={() => openFile(`/payments/${done.payment.id}/receipt`)}>Ouvrir le reçu PDF</button><button className="btn" onClick={() => setDone(null)}>Terminer</button></>}>
        <div className="alert ok"><span className="ai">✓</span><div>Reçu <b className="mono">{done.payment.receipt_number}</b> généré · montant <b>{fmtMoney(done.payment.amount, 3)}</b></div></div>
        <dl className="kv mt16"><dt>Nouveau solde</dt><dd><b>{fmtMoney(done.balance.balance, 3)}</b></dd><dt>Total versé</dt><dd>{fmtMoney(done.balance.paid, 3)} / {fmtMoney(done.balance.total_due, 3)}</dd>
          <dt>Message au parent</dt><dd>{done.message_id ? <Badge tone="ok">✓ Envoyé (messagerie + e-mail + push) et journalisé</Badge> : <Badge tone="warn">Aucun compte parent rattaché</Badge>}</dd></dl>
      </Modal>}
      {remind && <Confirm text={`Envoyer une relance automatique aux ${k.late.length} familles ayant un montant échu ?`} yes="Envoyer les relances" onClose={() => setRemind(false)} onYes={sendReminders} />}
      {del.dialog}
    </>
  );
}

function ParentPayments() {
  const { data, loading } = useFetch('/payments');
  const bal = useFetch('/payments/balances');
  const fees = useFetch('/fees');
  return (
    <>
      <PageHeader n="08" kicker="Scolarité" title="Paiements & reçus" desc="Situation financière en temps réel et reçus téléchargeables." />
      <div className="grid g2 mb16">{(bal.data || []).map((b) => (
        <Card key={b.student_id} title={`${b.first_name} ${b.last_name}`} sub={b.class_name}>
          <div className="grid g3" style={{ gap: 10 }}>
            <div><div className="stat-l">Total annuel</div><div className="stat-v" style={{ fontSize: 22 }}>{fmtMoney(b.total_due)}</div></div>
            <div><div className="stat-l">Versé</div><div className="stat-v" style={{ fontSize: 22 }}>{fmtMoney(b.paid)}</div></div>
            <div><div className="stat-l">Solde</div><div className="stat-v" style={{ fontSize: 22 }}>{fmtMoney(b.balance)}</div>{b.overdue > 0 ? <Badge tone="bad">! Échu {fmtMoney(b.overdue)}</Badge> : <Badge tone="ok">✓ À jour</Badge>}</div>
          </div>
          <div className="stat-bar"><div style={{ width: `${(b.paid / (b.total_due || 1)) * 100}%` }} /></div>
        </Card>))}</div>
      <div className="grid g3">
        <Card title="Historique des paiements" flush className="span2">{loading ? <Loading /> : <Table rows={data || []} columns={[
          { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) }, { key: 'first_name', label: 'Enfant' }, { key: 'label', label: 'Objet' }, { key: 'method', label: 'Mode', render: (r) => ML[r.method] },
          { key: 'amount', label: 'Montant', num: true, render: (r) => fmtMoney(r.amount, 3) }, { key: '_r', label: '', nosort: true, render: (r) => <Receipt r={r} /> }]} />}</Card>
        <Card title="Échéancier" flush><ul className="list">{(fees.data || []).map((f) => <li key={f.id}><div className="l-main"><div className="l-title">{f.label}</div><div className="l-sub">avant le {fmtDate(f.due_date)}</div></div><b className="mono">{fmtMoney(f.amount)}</b></li>)}</ul></Card>
      </div>
    </>
  );
}

export default function Finance({ page }) {
  const { me } = useSession();
  if (page === 'payments') return me.user.role === 'parent' ? <ParentPayments /> : <Payments />;
  if (page === 'fees') return (
    <CrudPage key="fees" n="08" kicker="Gestion financière" title="Grille tarifaire" desc={`Frais d'inscription et tranches de scolarité — année ${me.year}.`} endpoint="/fees" label={(r) => r.label}
      columns={[{ key: 'label', label: 'Libellé', className: 'strong' }, { key: 'category', label: 'Catégorie' }, { key: 'due_date', label: 'Échéance', render: (r) => fmtDate(r.due_date) }, { key: 'amount', label: 'Montant', num: true, render: (r) => fmtMoney(r.amount, 3) }]}
      fields={[{ key: 'label', label: 'Libellé', required: true, full: true }, { key: 'category', label: 'Catégorie', type: 'select', options: [{ value: 'inscription', label: 'Inscription' }, { value: 'scolarite', label: 'Scolarité' }, { value: 'autre', label: 'Autre' }], default: 'scolarite' },
        { key: 'amount', label: 'Montant (DT)', type: 'number', required: true }, { key: 'due_date', label: 'Échéance', type: 'date', required: true }]} />
  );
  return (
    <CrudPage key="exp" n="08" kicker="Gestion financière" title="Dépenses" desc="Charges de l'établissement, utilisées pour les prévisions budgétaires." endpoint="/expenses" label={(r) => r.label || r.category}
      columns={[{ key: 'date', label: 'Date', render: (r) => fmtDate(r.date), sort: (r) => r.date }, { key: 'category', label: 'Catégorie', className: 'strong' }, { key: 'label', label: 'Libellé' }, { key: 'amount', label: 'Montant', num: true, render: (r) => fmtMoney(r.amount) }]}
      fields={[{ key: 'category', label: 'Catégorie', type: 'select', required: true, options: ['Salaires', 'Charges', 'Loyer & entretien', 'Fournitures', 'Activités & transport', 'Investissement', 'Autre'].map((x) => ({ value: x, label: x })) },
        { key: 'label', label: 'Libellé' }, { key: 'amount', label: 'Montant (DT)', type: 'number', required: true }, { key: 'date', label: 'Date', type: 'date', required: true }]} />
  );
}
