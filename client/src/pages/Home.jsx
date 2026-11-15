import React from 'react';
import { Link } from 'react-router-dom';
import { Card, PageHeader, Stat, useFetch, useSession, Loading, ErrorBox, fmtMoney, fmtDate, Badge, Empty, initials, fmtNum, avgClass } from '../ui';

const TYPE_LABEL = { controle: 'Contrôle', devoir_surveille: 'Devoir surveillé', examen: 'Examen', oral: 'Oral', continu: 'Contrôle continu' };
const greet = () => (new Date().getHours() < 12 ? 'Bonjour' : new Date().getHours() < 18 ? 'Bon après-midi' : 'Bonsoir');
const today = () => new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

function DateTile({ d }) {
  const x = new Date(String(d).length === 10 ? d + 'T12:00:00' : d);
  return <div className="date-tile"><b>{x.getDate()}</b><small>{x.toLocaleDateString('fr-FR', { month: 'short' })}</small></div>;
}

function Upcoming({ homeworks = [], exams = [] }) {
  return (
    <div className="grid g2">
      <Card title="Devoirs à rendre" right={<Link to="/devoirs" className="small">Tout voir →</Link>} flush>
        {homeworks.length ? <ul className="list">{homeworks.map((h) => (
          <li key={h.id}><DateTile d={h.due_date} /><div className="l-main"><div className="l-title"><Link to={`/devoirs/${h.id}`}>{h.title}</Link></div><div className="l-sub">{h.subject} · {h.class_name}</div></div><span className="dot-c" style={{ background: h.color }} /></li>
        ))}</ul> : <Empty title="Aucun devoir à venir" />}
      </Card>
      <Card title="Contrôles & examens" right={<Link to="/calendrier" className="small">Calendrier →</Link>} flush>
        {exams.length ? <ul className="list">{exams.map((e) => (
          <li key={e.id}><DateTile d={e.date} /><div className="l-main"><div className="l-title">{e.title}</div><div className="l-sub">{e.subject} · {e.class_name}</div></div><Badge tone={e.type === 'examen' ? 'navy' : ''}>{TYPE_LABEL[e.type]}</Badge></li>
        ))}</ul> : <Empty title="Aucune évaluation planifiée" />}
      </Card>
    </div>
  );
}

function DaySlots({ slots, withClass }) {
  if (!slots || !slots.length) return <Empty title="Pas de cours aujourd'hui" />;
  return <ul className="list">{slots.map((s, i) => (
    <li key={i}><span className="mono small" style={{ width: 96 }}>{s.start}–{s.end}</span><span className="dot-c" style={{ background: s.color }} /><div className="l-main"><div className="l-title">{s.subject}</div><div className="l-sub">{withClass ? s.class_name : s.teacher} · {s.room || 'Salle à définir'}</div></div></li>
  ))}</ul>;
}

export default function Home() {
  const { me } = useSession();
  const { data, loading, error } = useFetch('/home');
  const name = me.user.first_name;
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const head = <PageHeader n="01" kicker={today()} title={<>{greet()}, <em>{name}</em>.</>} />;

  if (data.role === 'parent') return (
    <>
      {head}
      <div className="grid g2">
        {data.children.map((c) => {
          const last = c.averages[c.averages.length - 1];
          return (
            <div className="card" key={c.id}>
              <div className="child-card">
                <div className="child-head"><span className="avatar">{initials(`${c.first_name} ${c.last_name}`)}</span><div><h3>{c.first_name} {c.last_name}</h3><span className="muted small">{c.class_name}</span></div>
                  <Link className="btn ghost sm" style={{ marginLeft: 'auto' }} to="/notes">Bulletins</Link></div>
                <div className="grid g3 keep3" style={{ gap: 10 }}>
                  <div><div className="stat-l">Moyenne T{last ? last.trimester : '—'}</div><div className={`stat-v ${avgClass(last && last.avg)}`} style={{ fontSize: 26 }}>{last ? fmtNum(last.avg, 2) : '—'}</div><div className="small muted">{last ? `Rang ${last.rank}/${last.class_size}` : 'Pas encore de notes'}</div></div>
                  <div><div className="stat-l">Absences</div><div className="stat-v" style={{ fontSize: 26 }}>{c.absences.absences}</div><div className="small muted">{c.absences.unjustified} non justifiée(s)</div></div>
                  <div><div className="stat-l">Solde</div><div className="stat-v" style={{ fontSize: 22 }}>{c.balance ? fmtMoney(c.balance.balance) : '—'}</div>{c.balance && c.balance.overdue > 0 ? <Badge tone="bad">! Échu : {fmtMoney(c.balance.overdue)}</Badge> : <Badge tone="ok">✓ À jour</Badge>}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt24"><Upcoming homeworks={data.homeworks} exams={data.exams} /></div>
    </>
  );

  if (data.role === 'student') {
    const last = data.averages.sort((a, b) => a.trimester - b.trimester).slice(-1)[0];
    return (
      <>
        {head}
        <div className="grid g3">
          <Card title="Mes cours aujourd'hui" flush className="span2"><DaySlots slots={data.today} /></Card>
          <div className="card navy stat"><div className="stat-l">Ma moyenne générale</div><div className="stat-v" style={{ fontSize: 44 }}>{last ? fmtNum(last.avg, 2) : '—'}</div><div className="stat-s" style={{ color: 'var(--navy-200)' }}>{last ? `Trimestre ${last.trimester} · rang ${last.rank}/${last.class_size}` : 'Pas encore de notes'}</div><Link to="/notes" className="btn gold sm mt16">Voir mes notes</Link></div>
        </div>
        <div className="mt24"><Upcoming homeworks={data.homeworks} exams={data.exams} /></div>
      </>
    );
  }

  if (data.role === 'teacher') return (
    <>
      {head}
      <div className="grid g3">
        <Card title="Mes cours aujourd'hui" flush className="span2"><DaySlots slots={data.today} withClass /></Card>
        <Card title="Travaux à corriger" flush>
          {data.toGrade.length ? <ul className="list">{data.toGrade.map((t) => <li key={t.id}><div className="l-main"><div className="l-title"><Link to={`/devoirs/${t.id}`}>{t.title}</Link></div><div className="l-sub">{t.class_name}</div></div><Badge tone="warn">{t.pending} à noter</Badge></li>)}</ul> : <Empty title="Tout est corrigé" />}
        </Card>
      </div>
      <div className="grid g6 mt24">{data.classes.map((c) => <Link key={c.id} to={`/eleves?class_id=${c.id}`} className="card stat" style={{ color: 'inherit', textDecoration: 'none' }}><div className="stat-l">Classe</div><div className="stat-v" style={{ fontSize: 24 }}>{c.name}</div><div className="stat-s">{c.n} élèves</div></Link>)}</div>
      <div className="mt24"><Upcoming homeworks={data.homeworks} exams={data.exams} /></div>
    </>
  );

  const k = data.kpis;
  return (
    <>
      {head}
      <div className="grid g4">
        <Stat label="Élèves inscrits" value={fmtNum(k.students)} sub={`${k.classes} classes · ${k.teachers} enseignants`} />
        <Stat label="Encaissé cette année" value={fmtMoney(k.collected)} sub={<Link to="/bi/finance">Tableau financier →</Link>} />
        <Stat label="Absences aujourd'hui" value={k.absences_today} sub={<Link to="/absences">Voir les absences →</Link>} />
        <Stat label="À traiter" value={k.pending_preinscriptions + k.open_complaints} sub={<><Link to="/preinscriptions">{k.pending_preinscriptions} pré-inscriptions</Link> · <Link to="/reclamations">{k.open_complaints} réclamations</Link></>} />
      </div>
      <div className="grid g3 mt24">
        <Card title="Derniers paiements" flush className="span2" right={<Link to="/paiements" className="small">Tous →</Link>}>
          <ul className="list">{data.recentPayments.map((p) => <li key={p.id}><DateTile d={p.date} /><div className="l-main"><div className="l-title">{p.student}</div><div className="l-sub">{{ especes: 'Espèces', virement: 'Virement', mobile_money: 'Mobile money', cheque: 'Chèque' }[p.method]}</div></div><b className="mono">{fmtMoney(p.amount)}</b></li>)}</ul>
        </Card>
        <div className="card navy">
          <div className="card-h"><h3>Aide à la décision</h3></div>
          <div className="card-b">
            <p style={{ marginTop: 0, color: 'var(--navy-200)' }}>Dix tableaux de bord pour anticiper : effectifs, finances, risques d'échec et d'abandon, prévisions.</p>
            <div className="btn-row"><Link className="btn gold sm" to="/bi/early-warning">Alertes précoces</Link><Link className="btn sm" style={{ background: 'transparent', borderColor: 'rgba(255,255,255,0.3)' }} to="/bi/strategy">Stratégie</Link></div>
            <h4 className="mt24" style={{ color: '#F2EDE3', fontSize: 15 }}>Annonces récentes</h4>
            <ul style={{ paddingLeft: 18, color: 'var(--navy-200)', fontSize: 13 }}>{data.announcements.map((a) => <li key={a.id}>{a.title} <span style={{ opacity: 0.7 }}>— {fmtDate(a.published_at)}</span></li>)}</ul>
          </div>
        </div>
      </div>
      <div className="mt24"><Upcoming homeworks={data.homeworks} exams={data.exams} /></div>
    </>
  );
}
