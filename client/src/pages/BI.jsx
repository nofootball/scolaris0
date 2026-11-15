import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import { api } from '../api';
import { Badge, Card, PageHeader, Stat, Table, useFetch, useSession, useToast, Loading, ErrorBox, fmtMoney, fmtNum, fmtDate, ago, Seg, Empty, avgClass } from '../ui';
import { Bars, Lines, BarsAndLine, Donut, Dots, MiniBars, C } from '../charts';

const DASH = [
  ['general', 'Vue globale'], ['finance', 'Finances'], ['pedagogy', 'Pédagogie'], ['attendance', 'Absences'], ['teachers', 'Enseignants'],
  ['enrollment', 'Inscriptions'], ['communication', 'Communication'], ['resources', 'Ressources'], ['early-warning', 'Risques (EWS)'], ['strategy', 'Stratégie'],
];
const k = (n) => fmtNum(n);
const pct = (n, d = 1) => (n == null ? '—' : `${fmtNum(n, d)} %`);
const Alerts = ({ items }) => (items.length ? items.map((a, i) => <div key={i} className={`alert ${a.level}`}><span className="ai">{a.level === 'danger' ? '!!' : a.level === 'warning' ? '!' : 'i'}</span>{a.text}</div>) : <div className="alert ok"><span className="ai">✓</span>Aucune alerte.</div>);
const RiskLevel = ({ l }) => { const m = { critique: ['!! Critique', 'bad'], eleve: ['! Élevé', 'warn'], modere: ['Modéré', ''], faible: ['Faible', 'ok'] }[l]; return <Badge tone={m[1]}>{m[0]}</Badge>; };
const RiskBar = ({ v }) => <span className="risk"><span className="risk-bar"><div style={{ width: `${v}%`, background: v >= 60 ? 'var(--bad)' : v >= 40 ? C.ochre : C.blue }} /></span><span className="mono small">{v}</span></span>;

/* 01 */
function General({ d }) {
  return (
    <>
      <div className="grid g4">
        <Stat label="Élèves" value={k(d.counts.students)} sub={`${d.counts.girls} filles · ${d.counts.students - d.counts.girls} garçons`} />
        <Stat label="Enseignants" value={d.counts.teachers} sub={`${d.counts.ratio} élèves / enseignant`} />
        <Stat label="Classes" value={d.counts.classes} sub={`${d.counts.rooms} salles`} />
        <Stat label="Capacité d'accueil" value={pct(d.counts.fill_rate)} bar={d.counts.fill_rate} sub={`${d.counts.students} / ${d.counts.school_capacity} places · classes à ${pct(d.counts.class_fill_rate)}`} />
      </div>
      <div className="grid g3 mt24">
        <Card title="Répartition par niveau" className="span2"><Bars data={d.byLevel.map((l) => ({ ...l, level: l.level.replace(' année', '') }))} x="level" series={[{ key: 'students', name: 'Élèves' }, { key: 'cap', name: 'Capacité' }]} /></Card>
        <Card title="Alertes d'effectifs" sub="surcharge / sous-remplissage"><div style={{ maxHeight: 260, overflowY: 'auto' }}><Alerts items={d.alerts} /></div></Card>
      </div>
      <div className="grid g2 mt24">
        <Card title="Évolution des inscriptions" sub="par année scolaire"><Bars data={d.evolution} x="year" series={[{ key: 'total', name: 'Total inscrits' }, { key: 'new_students', name: 'Nouvelles inscriptions' }]} /></Card>
        <Card title="Effectif vs capacité par classe" sub="ligne rouge = 100 %"><Bars data={d.classes} x="name" series={[{ key: 'fill', name: 'Remplissage' }]} unit=" %" refY={100} colorBy={(c) => (c.fill > 100 ? C.brick : c.fill < 65 ? C.ochre : null)} /></Card>
      </div>
      <Card title="Détail des classes" flush className="mt24"><Table rows={d.classes} columns={[{ key: 'name', label: 'Classe', className: 'strong' }, { key: 'level', label: 'Niveau' }, { key: 'students', label: 'Élèves', num: true }, { key: 'capacity', label: 'Capacité', num: true },
        { key: 'fill', label: 'Remplissage', num: true, render: (r) => <Badge tone={r.fill > 100 ? 'bad' : r.fill < 65 ? 'warn' : 'ok'}>{r.fill > 100 ? '! ' : ''}{r.fill} %</Badge> }]} /></Card>
    </>
  );
}

/* 02 */
function Finance({ d }) {
  const toast = useToast();
  const remind = async () => { try { const r = await api('/payments/reminders', { method: 'POST' }); toast(`${r.sent} relance(s) envoyée(s)`); } catch (e) { toast(e.message, 'err'); } };
  return (
    <>
      <div className="grid g4">
        <Stat label="Frais attendus" value={fmtMoney(d.kpis.expected)} sub={`dont échus à date : ${fmtMoney(d.kpis.due_to_date)}`} />
        <Stat label="Encaissé" value={fmtMoney(d.kpis.collected)} bar={d.kpis.recovery_rate} sub={`${pct(d.kpis.recovery_rate)} du total annuel`} />
        <Stat label="Reste à payer" value={fmtMoney(d.kpis.remaining)} sub={`${d.kpis.late_count} familles en retard · ${fmtMoney(d.kpis.overdue_total)} échus`} />
        <Stat label="Taux de recouvrement" value={pct(d.kpis.recovery_to_date)} tone={d.kpis.recovery_to_date < 90 ? 'down' : 'up'} sub="des échéances arrivées à terme" />
      </div>
      <div className="grid g3 mt24">
        <Card title="Recettes mensuelles & prévisions" sub={`croissance vs N-1 : ${d.kpis.growth > 0 ? '+' : ''}${d.kpis.growth} %`} className="span2">
          <BarsAndLine data={d.series} x="month" bars={[{ key: 'actual', name: 'Encaissé', color: C.blue }]} lines={[{ key: 'previous', name: 'Année précédente', color: C.teal }, { key: 'forecast', name: 'Prévision', color: C.ochre, dash: true }]} fmt={(v) => fmtMoney(v)} />
        </Card>
        <div className="grid">
          <div className="card navy stat"><div className="stat-l">Projection fin d'année</div><div className="stat-v">{fmtMoney(d.kpis.projected_total)}</div><div className="stat-s" style={{ color: 'var(--navy-200)' }}>dont {fmtMoney(d.kpis.forecast_rest)} attendus sur les prochains mois</div></div>
          <Card title="Modes de paiement"><Donut data={d.methods.map((m) => ({ name: { especes: 'Espèces', virement: 'Virement', mobile_money: 'Mobile money', cheque: 'Chèque' }[m.method], value: m.total }))} fmt={(v) => fmtMoney(v)} height={170} /></Card>
        </div>
      </div>
      <Card title="Parents en retard de paiement" className="mt24" flush right={<button className="btn sm" onClick={remind}>Envoyer les relances</button>}>
        <Table rows={d.late.map((l) => ({ ...l, id: l.student_id }))} max={25} columns={[
          { key: 'parent_name', label: 'Parent', className: 'strong' }, { key: 'parent_phone', label: 'Téléphone', className: 'small' },
          { key: 'last_name', label: 'Élève', render: (r) => <Link to={`/eleves/${r.student_id}`}>{r.first_name} {r.last_name}</Link> }, { key: 'class_name', label: 'Classe' },
          { key: 'overdue', label: 'Échu', num: true, render: (r) => <b className="down">{fmtMoney(r.overdue)}</b> }, { key: 'balance', label: 'Solde annuel', num: true, render: (r) => fmtMoney(r.balance) },
          { key: 'last_payment', label: 'Dernier paiement', render: (r) => fmtDate(r.last_payment) }]} />
      </Card>
      <div className="grid g2 mt24">
        <Card title="Échéancier de l'année"><MiniBars rows={d.fees.map((f) => ({ label: `${f.label} (${fmtDate(f.due_date, { day: 'numeric', month: 'short' })})`, value: f.amount }))} fmt={(v) => fmtMoney(v)} color={C.navy} /></Card>
        <Card title="Dépenses par catégorie" sub={`total ${fmtMoney(d.kpis.expenses)}`}><MiniBars rows={d.expenses.map((e) => ({ label: e.category, value: e.total }))} fmt={(v) => fmtMoney(v)} color={C.brick} /></Card>
      </div>
    </>
  );
}

/* 03 */
function Pedagogy({ d }) {
  return (
    <>
      <div className="grid g4">
        <Stat label={`Moyenne générale T${d.trimester}`} value={fmtNum(d.kpis.avg, 2)} unit="/20" sub={`${d.kpis.evaluated} élèves évalués`} />
        <Stat label="Taux de réussite" value={pct(d.kpis.success)} bar={d.kpis.success} sub="moyenne ≥ 10/20" />
        <Stat label="Taux d'échec" value={pct(d.kpis.fail)} tone={d.kpis.fail > 15 ? 'down' : ''} sub={`${d.kpis.difficulty} élèves en difficulté`} />
        <Stat label="Matières" value={d.kpis.best_subject ? d.kpis.best_subject.split(' ').slice(-1)[0] : '—'} sub={<>meilleure · plus faible : <b>{d.kpis.worst_subject}</b></>} />
      </div>
      <div className="grid g2 mt24">
        <Card title="Moyenne par classe" sub="ligne = seuil de réussite"><Bars data={d.byClass} x="name" series={[{ key: 'avg', name: 'Moyenne' }]} yDomain={[0, 20]} refY={10} colorBy={(c) => (c.avg < 10 ? C.brick : null)} fmt={(v) => fmtNum(v, 2)} /></Card>
        <Card title="Évolution entre les trimestres" sub="année précédente et en cours"><Lines data={d.evolution} x="trimester" series={[{ key: 'avg', name: 'Moyenne générale' }]} yDomain={[8, 16]} fmt={(v) => fmtNum(v, 2)} /></Card>
      </div>
      <div className="grid g3 mt24">
        <Card title="Classement des matières" sub="moyenne et taux d'échec" className="span2" flush>
          <Table rows={d.bySubject} columns={[{ key: 'rank', label: '#', num: true, render: (r) => d.bySubject.indexOf(r) + 1, nosort: true }, { key: 'name', label: 'Matière', className: 'strong' }, { key: 'coefficient', label: 'Coef.', num: true },
            { key: 'avg', label: 'Moyenne', num: true, render: (r) => <span className={avgClass(r.avg)}>{fmtNum(r.avg, 2)}</span> }, { key: 'fail_rate', label: 'Échec', num: true, render: (r) => pct(r.fail_rate) },
            { key: '_b', label: '', nosort: true, render: (r) => <span className="risk-bar" style={{ width: 120, display: 'inline-block' }}><div style={{ width: `${(r.avg / 20) * 100}%`, background: C.blue }} /></span> }]} />
        </Card>
        <Card title="Distribution des moyennes"><Bars data={d.distribution} x="range" series={[{ key: 'n', name: 'Élèves' }]} height={250} colorBy={(b) => (Number(b.range.split('–')[0]) < 10 ? C.brick : null)} /></Card>
      </div>
      <div className="grid g2 mt24">
        <Card title="Par niveau" flush><Table rows={d.levels} columns={[{ key: 'level', label: 'Niveau', className: 'strong' }, { key: 'avg', label: 'Moyenne', num: true, render: (r) => fmtNum(r.avg, 2) }, { key: 'success', label: 'Réussite', num: true, render: (r) => pct(r.success) }]} /></Card>
        <Card title="Par classe" flush><Table rows={d.byClass} columns={[{ key: 'name', label: 'Classe', className: 'strong' }, { key: 'avg', label: 'Moyenne', num: true, render: (r) => <span className={avgClass(r.avg)}>{fmtNum(r.avg, 2)}</span> }, { key: 'success', label: 'Réussite', num: true, render: (r) => pct(r.success) }, { key: 'n', label: 'Élèves', num: true }]} /></Card>
      </div>
      <Card title="Élèves nécessitant un accompagnement pédagogique" sub="moyenne < 10 ou baisse ≥ 2 points" className="mt24" flush>
        <Table rows={d.difficulty.map((x) => ({ ...x, id: x.student_id }))} max={30} columns={[
          { key: 'name', label: 'Élève', className: 'strong', render: (r) => <Link to={`/eleves/${r.student_id}`}>{r.name}</Link> }, { key: 'class_name', label: 'Classe' },
          { key: 'avg', label: 'Moyenne', num: true, render: (r) => <b className="down">{fmtNum(r.avg, 2)}</b> }, { key: 'delta', label: 'Évolution', num: true, render: (r) => (r.delta == null ? '—' : <span className={r.delta < 0 ? 'down' : 'up'}>{r.delta > 0 ? '+' : ''}{fmtNum(r.delta, 2)}</span>) },
          { key: 'weak_subjects', label: 'Matières < 10', nosort: true, render: (r) => <span className="small">{r.weak_subjects.slice(0, 4).join(', ')}{r.weak_subjects.length > 4 ? '…' : ''}</span> },
          { key: 'support', label: 'Action recommandée', render: (r) => <Badge tone={r.avg < 8 ? 'bad' : 'warn'}>{r.support}</Badge> }]} />
      </Card>
    </>
  );
}

/* 04 */
function Attendance({ d }) {
  return (
    <>
      <div className="grid g4">
        <Stat label="Taux d'absentéisme" value={pct(d.kpis.rate, 2)} sub={`${d.days} jours de classe écoulés`} />
        <Stat label="Absences" value={k(d.kpis.absences)} sub={<><span className="up">{d.kpis.justified} justifiées</span> · <span className="down">{d.kpis.unjustified} non justifiées</span></>} />
        <Stat label="Retards" value={k(d.kpis.late)} />
        <Stat label="Absences répétitives" value={d.kpis.repeat} tone={d.kpis.repeat ? 'down' : ''} sub="≥ 5 % des jours ou ≥ 3 non justifiées" />
      </div>
      <div className="grid g2 mt24">
        <Card title="Évolution mensuelle"><Bars data={d.monthly} x="month" stacked series={[{ key: 'justified', name: 'Justifiées' }, { key: 'unjustified', name: 'Non justifiées' }, { key: 'late', name: 'Retards' }]} /></Card>
        <Card title="Taux d'absentéisme par classe"><Bars data={d.classes} x="name" series={[{ key: 'rate', name: 'Taux' }]} unit=" %" fmt={(v) => fmtNum(v, 2)} /></Card>
      </div>
      <div className="grid g3 mt24">
        <Card title="Absentéisme et résultats" sub={`corrélation de Pearson r = ${d.kpis.correlation ?? '—'}`} className="span2"><Dots data={d.scatter} x="absences" y="avg" xName="Absences" yName="Moyenne" refY={10} /></Card>
        <Card title="Moyenne selon le nombre d'absences" flush>
          <Table rows={d.buckets.map((b) => ({ ...b, id: b.bucket }))} columns={[{ key: 'bucket', label: 'Absences', className: 'strong' }, { key: 'n', label: 'Élèves', num: true }, { key: 'avg', label: 'Moyenne', num: true, render: (r) => <span className={avgClass(r.avg)}>{fmtNum(r.avg, 2)}</span> }]} />
          <div className="card-b small muted">{d.kpis.correlation != null && d.kpis.correlation < -0.15 ? 'Les élèves les plus absents obtiennent des résultats nettement inférieurs.' : 'Lien faible à ce stade de l\'année ; à surveiller.'}</div>
        </Card>
      </div>
      <Card title="Élèves aux absences répétitives" className="mt24" flush>
        <Table rows={d.repeat} max={30} columns={[{ key: 'name', label: 'Élève', className: 'strong', render: (r) => <Link to={`/eleves/${r.id}`}>{r.name}</Link> }, { key: 'class_name', label: 'Classe' },
          { key: 'absences', label: 'Absences', num: true }, { key: 'unjustified', label: 'Non justifiées', num: true, render: (r) => <b className={r.unjustified >= 3 ? 'down' : ''}>{r.unjustified}</b> }, { key: 'late', label: 'Retards', num: true },
          { key: 'rate', label: 'Taux', num: true, render: (r) => pct(r.rate) }, { key: 'last_absence', label: 'Dernière', render: (r) => fmtDate(r.last_absence) }]} />
      </Card>
    </>
  );
}

/* 05 */
function Teachers({ d }) {
  const S = { surcharge: ['! Surcharge', 'bad'], 'sous-charge': ['Sous-charge', 'warn'], equilibre: ['✓ Équilibré', 'ok'] };
  return (
    <>
      <div className="grid g4">
        <Stat label="Enseignants" value={d.kpis.teachers} sub={`${d.kpis.total_hours} h de cours / semaine`} />
        <Stat label="Charge moyenne" value={fmtNum(d.kpis.avg_hours, 1)} unit="h" />
        <Stat label="Surcharge / sous-charge" value={`${d.kpis.overloaded} / ${d.kpis.underloaded}`} tone={d.kpis.overloaded ? 'down' : ''} />
        <Stat label="Absences enseignants" value={d.kpis.absences} sub={`${d.kpis.absence_hours} h · ${d.kpis.replaced_rate} % remplacées`} />
      </div>
      <Card title="Charge horaire par enseignant" sub="heures / semaine — ligne = maximum" className="mt24"><Bars data={d.teachers} x="name" series={[{ key: 'hours', name: 'Heures' }]} height={300} refY={24} colorBy={(t) => (t.status === 'surcharge' ? C.brick : t.status === 'sous-charge' ? C.ochre : null)} /></Card>
      <div className="grid g2 mt24">
        <Card title="Répartition des heures par matière"><MiniBars rows={d.bySubject.map((s) => ({ label: `${s.subject} (${s.teachers} ens.)`, value: s.hours }))} fmt={(v) => `${v} h`} color={C.blue} /></Card>
        <Card title="Enseignants et heures par niveau" flush><Table rows={d.byLevel.map((x) => ({ ...x, id: x.level }))} columns={[{ key: 'level', label: 'Niveau', className: 'strong' }, { key: 'teachers', label: 'Enseignants', num: true }, { key: 'hours', label: 'Heures / sem.', num: true }]} /></Card>
      </div>
      <div className="grid g2 mt24">
        <Card title="Détail des charges" flush><Table rows={d.teachers} columns={[{ key: 'name', label: 'Enseignant', className: 'strong' }, { key: 'specialty', label: 'Spécialité', className: 'small' }, { key: 'hours', label: 'H', num: true }, { key: 'load', label: 'Charge', num: true, render: (r) => `${r.load} %` }, { key: 'classes', label: 'Classes', num: true }, { key: 'status', label: '', render: (r) => <Badge tone={S[r.status][1]}>{S[r.status][0]}</Badge> }]} /></Card>
        <Card title="Absences & remplacements" flush><Table rows={d.absences.map((a, i) => ({ ...a, id: i }))} columns={[{ key: 'date', label: 'Date', render: (r) => fmtDate(r.date) }, { key: 'teacher', label: 'Enseignant', className: 'strong' }, { key: 'hours', label: 'H', num: true }, { key: 'reason', label: 'Motif', className: 'small' }, { key: 'replacement', label: 'Remplaçant', render: (r) => r.replacement || <Badge tone="warn">Non remplacé</Badge> }]} /></Card>
      </div>
    </>
  );
}

/* 06 */
function Enrollment({ d }) {
  const f = d.forecast;
  return (
    <>
      <div className="grid g4">
        <Stat label="Nouvelles inscriptions" value={d.kpis.new_students} sub={`${d.kpis.pending_preinscriptions} pré-inscriptions en attente`} />
        <Stat label="Réinscriptions" value={d.kpis.reenrolled} />
        <Stat label="Taux de renouvellement" value={pct(d.kpis.renewal)} bar={d.kpis.renewal} sub="réinscrits / élèves éligibles N-1" />
        <Stat label="Départs & abandons" value={`${d.kpis.departures} / ${d.kpis.dropouts}`} tone={d.kpis.dropouts ? 'down' : ''} />
      </div>
      <div className="grid g3 mt24">
        <Card title="Nouvelles inscriptions vs réinscriptions" className="span2"><Bars data={d.series} x="year" stacked series={[{ key: 'reenrolled', name: 'Réinscriptions' }, { key: 'new_students', name: 'Nouvelles' }]} /></Card>
        <div className="card navy stat">
          <div className="stat-l">Prévision {f.year}</div><div className="stat-v" style={{ fontSize: 46 }}>{f.final}</div><div className="stat-s" style={{ color: 'var(--navy-200)' }}>élèves attendus</div>
          <dl className="kv mt16" style={{ gridTemplateColumns: '1fr auto', color: 'var(--navy-100)' }}>
            <dt style={{ color: 'var(--navy-300)' }}>Méthode cohortes</dt><dd className="mono">{f.cohort}</dd><dt style={{ color: 'var(--navy-300)' }}>Tendance linéaire</dt><dd className="mono">{f.trend}</dd>
            <dt style={{ color: 'var(--navy-300)' }}>Élèves restants</dt><dd className="mono">{f.staying}</dd><dt style={{ color: 'var(--navy-300)' }}>Renouvellement moyen</dt><dd className="mono">{f.avg_renewal} %</dd>
            <dt style={{ color: 'var(--navy-300)' }}>Nouvelles prévues</dt><dd className="mono">{f.new_forecast}</dd><dt style={{ color: 'var(--navy-300)' }}>R² tendance</dt><dd className="mono">{f.r2}</dd></dl>
        </div>
      </div>
      <div className="grid g2 mt24">
        <Card title="Taux de renouvellement & départs"><Lines data={d.series.filter((s) => s.renewal != null)} x="year" series={[{ key: 'renewal', name: 'Renouvellement (%)' }]} yDomain={[70, 100]} unit=" %" /></Card>
        <Card title="Origine géographique des élèves"><MiniBars rows={d.origins.map((o) => ({ label: o.city, value: o.n }))} color={C.teal} /></Card>
      </div>
      <Card title="Historique" flush className="mt24"><Table rows={d.series.map((s) => ({ ...s, id: s.year }))} columns={[{ key: 'year', label: 'Année', className: 'strong' }, { key: 'total', label: 'Inscrits', num: true }, { key: 'new_students', label: 'Nouvelles', num: true }, { key: 'reenrolled', label: 'Réinscriptions', num: true },
        { key: 'renewal', label: 'Renouvellement', num: true, render: (r) => pct(r.renewal) }, { key: 'departures', label: 'Départs', num: true }, { key: 'dropouts', label: 'Abandons', num: true }, { key: 'graduates', label: 'Sortants 6ème', num: true }]} /></Card>
    </>
  );
}

/* 07 */
function Communication({ d }) {
  return (
    <>
      <div className="grid g4">
        <Stat label="Messages envoyés" value={k(d.kpis.messages)} sub={`${d.kpis.announcements} annonces · ${k(d.kpis.deliveries)} envois journalisés`} />
        <Stat label="Taux de lecture des notifications" value={pct(d.kpis.read_rate)} bar={d.kpis.read_rate} sub={`messages aux parents : ${pct(d.kpis.parent_read_rate)} lus`} />
        <Stat label="Parents peu joignables" value={d.kpis.inactive_parents} tone="down" sub={`sur ${d.kpis.parents} comptes parents`} />
        <Stat label="Réclamations ouvertes" value={d.kpis.open_complaints} sub={`résolution moyenne : ${fmtNum(d.kpis.avg_resolution_days, 1)} j`} />
      </div>
      <div className="grid g3 mt24">
        <Card title="Messages par mois" className="span2"><Bars data={d.monthly} x="month" series={[{ key: 'n', name: 'Messages' }]} /></Card>
        <Card title="Émetteurs"><Donut data={d.byRole.map((r) => ({ name: { teacher: 'Enseignants', admin: 'Administration', director: 'Direction', parent: 'Parents', accountant: 'Comptabilité', student: 'Élèves' }[r.role] || r.role, value: r.n }))} height={180} /></Card>
      </div>
      <Card title="Suivi parental à renforcer" sub="élèves à risque dont les parents ne consultent pas les messages" className="mt24" flush>
        {d.followUp.length ? <Table rows={d.followUp.map((s) => ({ ...s, id: s.student_id }))} columns={[{ key: 'name', label: 'Élève', className: 'strong', render: (r) => <Link to={`/eleves/${r.student_id}`}>{r.name}</Link> }, { key: 'class_name', label: 'Classe' }, { key: 'parent', label: 'Parent' },
          { key: 'score', label: 'Risque', render: (r) => <RiskBar v={r.score} /> }, { key: 'factors', label: 'Facteurs', nosort: true, render: (r) => <span className="small">{r.factors.slice(0, 2).join(' · ')}</span> }, { key: '_a', label: 'Action', nosort: true, render: () => <Badge tone="warn">Appel téléphonique</Badge> }]} />
          : <Empty title="Aucune situation critique" />}
      </Card>
      <div className="grid g2 mt24">
        <Card title="Parents qui ne consultent pas les messages" flush><Table rows={d.inactive} max={15} columns={[{ key: 'name', label: 'Parent', className: 'strong' }, { key: 'children', label: 'Enfant(s)', className: 'small' },
          { key: 'last_login', label: 'Dernière connexion', render: (r) => <span className={!r.last_login || r.days_since_login > 30 ? 'down' : ''}>{ago(r.last_login)}</span>, sort: (r) => r.days_since_login ?? 9999 }, { key: 'read_rate', label: 'Lecture', num: true, render: (r) => pct(r.read_rate, 0) }, { key: 'phone', label: 'Téléphone', className: 'small' }]} /></Card>
        <Card title="Réclamations par catégorie" flush>
          <Table rows={d.byCategory.map((c) => ({ ...c, id: c.category }))} columns={[{ key: 'category', label: 'Catégorie', className: 'strong' }, { key: 'n', label: 'Total', num: true }, { key: 'open', label: 'Non résolues', num: true, render: (r) => (r.open ? <Badge tone="warn">{r.open}</Badge> : '0') }]} />
          <div className="card-b"><Link to="/reclamations" className="small">Traiter les réclamations →</Link></div>
        </Card>
      </div>
    </>
  );
}

/* 08 */
function Resources({ d }) {
  const max = Math.max(...d.heat.map((h) => h.rate), 1);
  const days = [...new Set(d.heat.map((h) => h.day))]; const hours = [...new Set(d.heat.map((h) => h.hour))];
  return (
    <>
      <div className="grid g4">
        <Stat label="Taux d'occupation moyen" value={pct(d.kpis.avg_occupancy)} bar={d.kpis.avg_occupancy} sub={`base ${d.kpis.week_hours} h / semaine`} />
        <Stat label="Salles sous-utilisées" value={d.kpis.underused} sub="occupation < 35 %" />
        <Stat label="Conflits d'horaires" value={d.kpis.conflicts} tone={d.kpis.conflicts ? 'down' : 'up'} sub={d.kpis.conflicts ? 'à corriger' : 'aucun conflit'} />
        <Stat label="Emplois du temps déséquilibrés" value={d.kpis.unbalanced} sub="écart-type > 1,2 h/jour ou > 6 h/jour" />
      </div>
      {d.conflicts.length > 0 && <Card title="Conflits détectés" className="mt24" flush><Table rows={d.conflicts.map((c, i) => ({ ...c, id: i }))} columns={[{ key: 'kind', label: 'Ressource', render: (r) => <Badge tone="bad">! {r.kind}</Badge> }, { key: 'resource', label: 'Nom', className: 'strong' },
        { key: 'day', label: 'Jour', render: (r) => ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'][r.day] }, { key: 'a_start', label: 'Horaire', render: (r) => `${r.a_start}–${r.a_end}` }, { key: 'a_class', label: 'Classes en conflit', render: (r) => `${r.a_class} ↔ ${r.b_class}` },
        { key: '_l', label: '', nosort: true, render: () => <Link to="/emploi-du-temps" className="small">Corriger →</Link> }]} /></Card>}
      <div className="grid g2 mt24">
        <Card title="Taux d'occupation des salles"><Bars data={d.rooms} x="name" series={[{ key: 'occupancy', name: 'Occupation' }]} unit=" %" horizontal height={Math.max(260, d.rooms.length * 22)} colorBy={(r) => (r.occupancy < 35 ? C.ochre : null)} /></Card>
        <Card title="Occupation simultanée des salles" sub="% de salles occupées par créneau">
          <div className="heat" style={{ gridTemplateColumns: `50px repeat(${hours.length}, 1fr)` }}>
            <div />{hours.map((h) => <div key={h} className="muted">{h}</div>)}
            {days.map((dd) => <React.Fragment key={dd}><div className="muted" style={{ textAlign: 'left' }}>{dd}</div>{hours.map((h) => { const c = d.heat.find((x) => x.day === dd && x.hour === h);
              return <div key={h} title={c ? `${dd} ${h} : ${c.n} salles (${c.rate} %)` : ''} style={{ background: c ? `rgba(31,58,107,${0.08 + (c.rate / max) * 0.85})` : 'var(--paper-2)', color: c && c.rate / max > 0.5 ? '#F2EDE3' : 'var(--ink)' }}>{c ? `${c.rate}%` : ''}</div>; })}</React.Fragment>)}
          </div>
          <div className="mt24"><Bars data={d.byDay} x="day" series={[{ key: 'hours', name: 'Heures de cours' }]} height={160} /></div>
        </Card>
      </div>
      <div className="grid g2 mt24">
        <Card title="Équilibre des emplois du temps" sub="heures par jour et par classe" flush><Table rows={d.balance.map((b) => ({ ...b, id: b.class_name }))} columns={[{ key: 'class_name', label: 'Classe', className: 'strong' },
          ...['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'].map((x) => ({ key: x, label: x, num: true })), { key: 'stddev', label: 'σ', num: true }, { key: 'verdict', label: '', render: (r) => <Badge tone={r.verdict === 'équilibré' ? 'ok' : 'warn'}>{r.verdict}</Badge> }]} /></Card>
        <Card title="Heures par enseignant"><MiniBars rows={d.teacherHours.map((t) => ({ label: t.name, value: t.hours, color: t.hours > t.max ? C.brick : undefined }))} fmt={(v) => `${v} h`} color={C.blue} /></Card>
      </div>
    </>
  );
}

/* 09 */
function EarlyWarning({ d, reload }) {
  const toast = useToast(); const { me } = useSession();
  const [view, setView] = useState('global');
  const gen = async () => { try { const r = await api('/bi/early-warning/alerts', { method: 'POST' }); toast(`${r.alerts} alerte(s) envoyée(s) à la direction et aux titulaires`); } catch (e) { toast(e.message, 'err'); } };
  const lists = { global: d.students, dropout: d.dropout, combined: d.combined, payment: d.payment };
  const cols = [
    { key: 'name', label: 'Élève', className: 'strong', render: (r) => <Link to={`/eleves/${r.student_id}`}>{r.name}</Link> }, { key: 'class_name', label: 'Classe' },
    { key: 'score', label: 'Risque échec', render: (r) => <RiskBar v={r.score} />, sort: (r) => r.score }, { key: 'dropout', label: 'Risque abandon', render: (r) => <RiskBar v={r.dropout} />, sort: (r) => r.dropout },
    { key: 'level', label: 'Niveau', render: (r) => <RiskLevel l={r.level} /> }, { key: 'average', label: 'Moy.', num: true, render: (r) => <span className={avgClass(r.average)}>{fmtNum(r.average, 2)}</span> },
    { key: 'delta', label: 'Δ', num: true, render: (r) => (r.delta == null ? '—' : <span className={r.delta < 0 ? 'down' : 'up'}>{r.delta > 0 ? '+' : ''}{fmtNum(r.delta, 1)}</span>) },
    { key: 'absences', label: 'Abs.', num: true }, { key: 'overdue', label: 'Impayé', num: true, render: (r) => (r.overdue ? fmtMoney(r.overdue) : '—') },
    { key: 'factors', label: 'Facteurs détectés', nosort: true, render: (r) => <span className="small">{r.factors.join(' · ')}</span> },
  ];
  return (
    <>
      <div className="grid g4">
        <Stat label="Risque critique" value={d.kpis.critical} tone={d.kpis.critical ? 'down' : ''} sub={`+ ${d.kpis.high} élevé · ${d.kpis.moderate} modéré`} />
        <Stat label="Risque d'abandon" value={d.kpis.dropout} sub="score abandon ≥ 50" />
        <Stat label="Absences + baisse des notes" value={d.kpis.combined} sub="signaux simultanés" />
        <Stat label="Risque d'impayés" value={d.kpis.payment} sub="familles avec montant échu" />
      </div>
      <div className="grid g3 mt24">
        <Card title="Répartition des niveaux de risque"><Bars data={d.distribution.map((x) => ({ ...x, label: { faible: 'Faible', modere: 'Modéré', eleve: 'Élevé', critique: 'Critique' }[x.level] }))} x="label" series={[{ key: 'n', name: 'Élèves' }]} height={220} colorBy={(x) => ({ critique: C.brick, eleve: C.ochre, modere: C.blue, faible: C.teal }[x.level])} /></Card>
        <div className="card span2"><div className="card-h"><h3>Modèle de scoring</h3><span className="sub">règles explicables, recalculées en temps réel</span>{['admin', 'director', 'superadmin'].includes(me.user.role) && <div className="right"><button className="btn sm" onClick={gen}>Générer les alertes d'intervention</button></div>}</div>
          <div className="card-b small">
            <div className="grid g3" style={{ gap: 14 }}>
              <div><b>Académique (55 %)</b><br />moyenne &lt; 10 (+30) ou &lt; 8 (+45) · baisse ≥ 1,5 pt (+20) · ≥ 2 matières &lt; 8 (+10)</div>
              <div><b>Assiduité (35 %)</b><br />absences ≥ 5 % (+18) ou ≥ 8 % des jours (+30) · ≥ 3 non justifiées (+12) · ≥ 3 ce mois (+8)</div>
              <div><b>Financier (10 %)</b><br />montant échu (+12 / +25 si ≥ 1000 DT) · bonus +15 si signaux académiques et d'assiduité cumulés</div>
            </div>
            <p className="muted" style={{ marginBottom: 0 }}>Risque d'abandon : assiduité, baisse des résultats, impayés et faible engagement parental (aucune connexion depuis 30 jours).</p>
          </div></div>
      </div>
      <div className="toolbar mt24"><Seg value={view} onChange={setView} options={[{ value: 'global', label: `Échec scolaire (${d.students.length})` }, { value: 'dropout', label: `Abandon (${d.dropout.length})` }, { value: 'combined', label: `Absences + baisse (${d.combined.length})` }, { value: 'payment', label: `Impayés (${d.payment.length})` }]} /></div>
      <Card flush><Table rows={lists[view].map((s) => ({ ...s, id: s.student_id }))} max={40} columns={cols} empty="Aucun élève dans cette catégorie" /></Card>
    </>
  );
}

/* 10 */
function Strategy({ d }) {
  const b = d.baseline;
  const [s, setS] = useState({ growth: d.forecast.growth || 0, cap: b.class_capacity, fee: b.fee, recovery: b.recovery, hours: b.teacher_max_hours });
  const sim = useMemo(() => {
    const students = Math.round(b.students * (1 + s.growth / 100));
    const classes = Math.ceil(students / s.cap);
    const teachers = Math.ceil((classes * b.hours_per_class) / s.hours);
    const revenue = students * s.fee * (s.recovery / 100);
    const extraT = Math.max(0, teachers - b.teachers);
    const costs = b.expenses + extraT * b.cost_per_teacher * 12 * 0.1 + Math.max(0, classes - b.classes) * 9000;
    return { students, classes, teachers, rooms: classes + 2, revenue, costs, margin: revenue - costs, extraT, extraRooms: Math.max(0, classes + 2 - b.rooms) };
  }, [s, b]);
  const slider = (key, label, min, max, step, fmt) => (
    <div className="field"><label>{label}</label><div className="slider-row"><input type="range" min={min} max={max} step={step} value={s[key]} onChange={(e) => setS({ ...s, [key]: Number(e.target.value) })} aria-label={label} /><span className="mono small">{fmt(s[key])}</span></div></div>
  );
  const full = d.comparison.filter((c) => !c.partial);
  return (
    <>
      <div className="grid g4">
        <Stat label={`Élèves prévus ${d.forecast.year}`} value={d.forecast.final} sub={<span className={d.forecast.growth < 0 ? 'down' : 'up'}>{d.forecast.growth > 0 ? '+' : ''}{d.forecast.growth} % vs année en cours</span>} />
        <Stat label="Recettes prévues" value={fmtMoney(d.forecast.revenue)} sub={`recouvrement moyen ${b.recovery} %`} />
        <Stat label="Dépenses prévues" value={fmtMoney(d.forecast.expenses)} sub={<span className={d.forecast.margin < 0 ? 'down' : 'up'}>marge {fmtMoney(d.forecast.margin)}</span>} />
        <Stat label="Besoins" value={`${d.forecast.classes_needed} cl. · ${d.forecast.teachers_needed} ens.`} sub={`${d.forecast.rooms_needed} salles nécessaires (actuel : ${b.classes} cl., ${b.teachers} ens.)`} />
      </div>
      <div className="grid g3 mt24">
        <div className="card span2"><div className="card-h"><h3>Recommandations automatiques</h3><span className="sub">générées à partir des 9 autres tableaux de bord</span></div>
          <div>{d.recommendations.map((r, i) => <div className="reco" key={i}><span className="reco-n">{i + 1}</span><div style={{ flex: 1 }}><div className="row-flex"><b>{r.area}</b><Badge tone={r.priority === 'haute' ? 'bad' : r.priority === 'moyenne' ? 'warn' : 'muted'}>Priorité {r.priority}</Badge></div><div className="small mt8">{r.text}</div></div></div>)}</div></div>
        <Card title="Simulateur de scénarios">
          {slider('growth', "Variation des effectifs", -25, 30, 1, (v) => `${v > 0 ? '+' : ''}${v} %`)}
          {slider('cap', 'Élèves par classe', 18, 34, 1, (v) => v)}
          {slider('fee', 'Frais annuels (DT)', Math.round(b.fee * 0.7), Math.round(b.fee * 1.4), 10, (v) => fmtNum(v))}
          {slider('recovery', 'Taux de recouvrement', 70, 100, 1, (v) => `${v} %`)}
          {slider('hours', 'Heures max / enseignant', 18, 28, 1, (v) => `${v} h`)}
          <dl className="kv" style={{ gridTemplateColumns: '1fr auto' }}>
            <dt>Élèves</dt><dd className="mono">{sim.students}</dd><dt>Classes</dt><dd className="mono">{sim.classes}</dd>
            <dt>Enseignants</dt><dd className="mono">{sim.teachers} {sim.extraT > 0 && <span className="down">(+{sim.extraT})</span>}</dd><dt>Salles</dt><dd className="mono">{sim.rooms} {sim.extraRooms > 0 && <span className="down">(+{sim.extraRooms})</span>}</dd>
            <dt>Recettes</dt><dd className="mono">{fmtMoney(sim.revenue)}</dd><dt>Charges estimées</dt><dd className="mono">{fmtMoney(sim.costs)}</dd>
            <dt>Résultat</dt><dd className={`mono ${sim.margin < 0 ? 'down' : 'up'}`}><b>{fmtMoney(sim.margin)}</b></dd></dl>
        </Card>
      </div>
      <div className="grid g2 mt24">
        <Card title="Évolution des effectifs" sub="années complètes"><Bars data={d.comparison} x="year" series={[{ key: 'students', name: 'Élèves' }]} /></Card>
        <Card title="Recettes et dépenses" sub="années complètes"><Bars data={full} x="year" series={[{ key: 'revenue', name: 'Recettes' }, { key: 'expenses', name: 'Dépenses' }]} fmt={(v) => fmtMoney(v)} /></Card>
      </div>
      <Card title="Comparaison pluriannuelle" className="mt24" flush>
        <Table rows={d.comparison.map((c) => ({ ...c, id: c.year }))} columns={[{ key: 'year', label: 'Année', className: 'strong', render: (r) => <>{r.year} {r.partial && <Badge tone="muted">en cours</Badge>}</> }, { key: 'students', label: 'Élèves', num: true },
          { key: 'avg', label: 'Moyenne', num: true, render: (r) => fmtNum(r.avg, 2) }, { key: 'success', label: 'Réussite', num: true, render: (r) => pct(r.success) }, { key: 'absences_per_student', label: 'Abs./élève', num: true },
          { key: 'fee', label: 'Frais annuels', num: true, render: (r) => fmtMoney(r.fee) }, { key: 'revenue', label: 'Recettes', num: true, render: (r) => fmtMoney(r.revenue) }, { key: 'expenses', label: 'Dépenses', num: true, render: (r) => fmtMoney(r.expenses) },
          { key: 'recovery', label: 'Recouvrement', num: true, render: (r) => pct(r.recovery) }]} />
      </Card>
    </>
  );
}

const VIEWS = { general: General, finance: Finance, pedagogy: Pedagogy, attendance: Attendance, teachers: Teachers, enrollment: Enrollment, communication: Communication, resources: Resources, 'early-warning': EarlyWarning, strategy: Strategy };
const DESC = {
  general: "Effectifs, répartition par niveau, capacité d'accueil et alertes de remplissage.", finance: 'Frais attendus, encaissements, recouvrement, retards et prévisions de recettes.',
  pedagogy: 'Moyennes, réussite, élèves en difficulté et évolution entre les trimestres.', attendance: "Absentéisme, justifications, absences répétitives et lien avec les résultats.",
  teachers: 'Charge horaire, répartition des heures, absences et remplacements.', enrollment: 'Nouvelles inscriptions, réinscriptions, départs, origine et prévision N+1.',
  communication: 'Volume de messages, lecture des notifications, parents inactifs et réclamations.', resources: "Occupation des salles, conflits d'horaires et équilibre des emplois du temps.",
  'early-warning': "Détection automatique des élèves à risque d'échec, d'abandon ou d'impayés.", strategy: 'Prévisions, simulation de scénarios, besoins futurs et recommandations.',
};

export default function BI() {
  const { name } = useParams(); const { me } = useSession();
  const allowed = me.user.role === 'accountant' ? ['general', 'finance', 'enrollment'] : DASH.map((x) => x[0]);
  const yrs = useFetch('/bi/years');
  const [year, setYear] = useState('');
  const [tri, setTri] = useState('');
  useEffect(() => { if (yrs.data && !year) setYear(yrs.data.current); }, [yrs.data]); // eslint-disable-line
  const dash = allowed.includes(name) ? name : allowed[0];
  const { data, loading, error, reload } = useFetch(year ? `/bi/${dash}?annee=${year}${dash === 'pedagogy' && tri ? `&trimester=${tri}` : ''}` : null);
  const idx = DASH.findIndex((x) => x[0] === dash);
  const V = VIEWS[dash];
  return (
    <>
      <PageHeader n={String(idx + 1).padStart(2, '0')} kicker="Business Intelligence & aide à la décision" title={DASH[idx][1]} desc={DESC[dash]}>
        {dash === 'pedagogy' && <Seg value={tri} onChange={setTri} options={[{ value: '', label: 'Dernier trim.' }, { value: '1', label: 'T1' }, { value: '2', label: 'T2' }, { value: '3', label: 'T3' }]} />}
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Année scolaire">{(yrs.data ? yrs.data.years : []).map((y) => <option key={y} value={y}>{y}</option>)}</select>
        <button className="btn ghost" onClick={() => window.print()}>Imprimer</button>
      </PageHeader>
      <nav className="bi-nav" aria-label="Tableaux de bord">{DASH.filter(([kk]) => allowed.includes(kk)).map(([kk, l]) => <NavLink key={kk} to={`/bi/${kk}`} className={kk === dash ? 'on' : ''}><i>{String(DASH.findIndex((x) => x[0] === kk) + 1).padStart(2, '0')}</i>{l}</NavLink>)}</nav>
      {loading || !year ? <Loading text="Calcul des indicateurs…" /> : error ? <ErrorBox error={error} /> : <V d={data} reload={reload} />}
    </>
  );
}
