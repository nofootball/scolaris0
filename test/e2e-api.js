// Test d'intégration de l'API : parcours complet des fonctionnalités par rôle.
// Usage : BASE=http://localhost:3000 node test/e2e-api.js
const BASE = process.env.BASE || 'http://localhost:3000';
let pass = 0, failN = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { failN++; console.log('  ✗', m); } };

async function call(token, method, path, body, extra = {}) {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(extra.headers || {}) };
  let payload;
  if (body instanceof FormData) payload = body;
  else if (typeof body === 'string') { payload = body; headers['Content-Type'] = 'text/csv'; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  const r = await fetch(BASE + '/api' + path, { method, headers, body: payload });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, data: ct.includes('json') ? await r.json() : await r.arrayBuffer(), ct };
}
const login = async (email) => (await call(null, 'POST', '/auth/login', { email, password: 'Demo@2026' })).data.token;

(async () => {
  const S = 'chebbi';
  console.log('Authentification & RBAC');
  const T = {};
  for (const r of ['admin', 'directeur', 'enseignant', 'comptable', 'parent', 'eleve']) { T[r] = await login(`${r}@${S}.demo`); ok(!!T[r], `connexion ${r}`); }
  T.super = await login('superadmin@scolaris.demo'); ok(!!T.super, 'connexion super admin');
  ok((await call(null, 'POST', '/auth/login', { email: `admin@${S}.demo`, password: 'faux' })).status === 401, 'mauvais mot de passe refusé');
  ok((await call(T.parent, 'GET', '/bi/general')).status === 403, 'parent sans accès BI');
  ok((await call(T.eleve, 'POST', '/classes', { name: 'X', level: '1ère année' })).status === 403, 'élève ne peut pas créer de classe');
  ok((await call(T.comptable, 'GET', '/bi/pedagogy')).status === 403, 'comptable limité aux tableaux financiers');

  console.log('Multi-établissements (isolation)');
  const other = await login('admin@elamal.demo');
  const myStudents = (await call(T.admin, 'GET', '/students')).data;
  const otherStudents = (await call(other, 'GET', '/students')).data;
  ok(myStudents.length > 100 && otherStudents.length > 100, `élèves : ${myStudents.length} / ${otherStudents.length}`);
  ok(!myStudents.some((s) => otherStudents.find((o) => o.id === s.id)), 'aucune donnée partagée entre écoles');
  ok([403, 404].includes((await call(other, 'GET', `/students/${myStudents[0].id}`)).status), "accès à un élève d'une autre école refusé");
  const ov = await call(T.super, 'GET', '/platform/overview');
  ok(ov.data.length >= 4, `plateforme : ${ov.data.length} établissements`);
  const sch = await call(T.super, 'POST', '/schools', { name: 'École Test', slug: 'test-' + Date.now(), city: 'Nabeul', admin_email: `admin.${Date.now()}@test.demo` });
  ok(sch.status === 201, 'super admin crée un établissement + admin');
  ok((await call(T.super, 'GET', '/classes', undefined, { headers: { 'X-School-Id': String(sch.data.id) } })).data.length === 0, 'nouvel établissement vide (isolé)');

  console.log('CRUD classes / matières / salles / enseignants');
  const c = await call(T.admin, 'POST', '/classes', { name: 'Test Z', level: '3ème année', capacity: 2, annee_scolaire: '' });
  ok(c.status === 201, 'ajout classe');
  ok((await call(T.admin, 'PUT', `/classes/${c.data.id}`, { capacity: 3 })).data.capacity === 3, 'modification classe');
  const sub = await call(T.admin, 'POST', '/subjects', { name: 'Robotique', coefficient: 1.5 });
  ok(sub.status === 201, 'ajout matière');
  const room = await call(T.admin, 'POST', '/rooms', { name: 'Salle Test', capacity: 20 });
  ok(room.status === 201, 'ajout salle');
  const t = await call(T.admin, 'POST', '/teachers', { first_name: 'Test', last_name: 'Prof', email: `prof.${Date.now()}@t.demo`, create_account: true });
  ok(t.status === 201, 'ajout enseignant + compte');
  const st = await call(T.admin, 'POST', '/students', { first_name: 'Nouvel', last_name: 'Élève', class_id: c.data.id, parent_email: `p${Date.now()}@t.demo`, parent_name: 'Papa Test', create_parent_account: true });
  ok(st.status === 201 && st.data.matricule, 'ajout élève avec matricule + compte parent');
  const auto = await call(T.admin, 'POST', '/students', { first_name: 'Auto', last_name: 'Affecté', birth_date: '2015-03-01', auto_assign: true });
  ok(auto.status === 201 && auto.data.class_id, 'affectation automatique selon l\'âge');
  await call(T.admin, 'POST', '/students', { first_name: 'B', last_name: 'B', class_id: c.data.id });
  await call(T.admin, 'POST', '/students', { first_name: 'C', last_name: 'C', class_id: c.data.id });
  ok((await call(T.admin, 'POST', '/students', { first_name: 'D', last_name: 'D', class_id: c.data.id })).status === 409, 'contrôle de capacité de la classe');
  const delC = await call(T.admin, 'DELETE', `/classes/${c.data.id}`);
  ok(delC.status === 409 && delC.data.canForce, 'suppression classe non vide bloquée');
  ok((await call(T.admin, 'DELETE', `/classes/${c.data.id}?force=true`)).status === 200, 'suppression confirmée (élèves désaffectés)');
  const mathId = (await call(T.admin, 'GET', '/subjects')).data.find((s) => s.name === 'Mathématiques').id;
  ok((await call(T.admin, 'DELETE', `/subjects/${mathId}`)).status === 409, 'suppression matière avec notes refusée');
  ok((await call(T.admin, 'DELETE', `/subjects/${sub.data.id}`)).status === 200, 'suppression matière libre');
  const audit = (await call(T.admin, 'GET', '/audit')).data;
  ok(audit.some((a) => a.action === 'update' && a.entity === 'classe' && a.old_values && a.old_values.capacity === 2), 'journal : anciennes/nouvelles valeurs');
  const csv = await call(T.admin, 'GET', '/students/export.csv');
  ok(csv.ct.includes('text/csv'), 'export CSV');
  const imp = await call(T.admin, 'POST', '/students/import', 'last_name;first_name;birth_date\nImport;Un;2018-01-01\nImport;Deux;2018-02-02');
  ok(imp.data.created === 2, 'import CSV');

  console.log('Emploi du temps & conflits');
  const slots = (await call(T.admin, 'GET', `/timetable?class_id=${myStudents.find((x) => x.class_id).class_id}`)).data;
  const s0 = slots[0];
  const cls2 = (await call(T.admin, 'GET', '/classes')).data.find((x) => x.id !== s0.class_id);
  const conf = await call(T.admin, 'POST', '/timetable', { class_id: cls2.id, subject_id: s0.subject_id, teacher_id: s0.teacher_id, day: s0.day, start_time: s0.start, end_time: s0.end });
  ok(conf.status === 409 && /enseignant/.test(conf.data.error), 'conflit enseignant détecté');
  const confR = await call(T.admin, 'POST', '/timetable', { class_id: cls2.id, subject_id: s0.subject_id, room_id: s0.room_id, day: s0.day, start_time: s0.start, end_time: s0.end });
  ok(confR.status === 409, 'conflit de salle détecté');
  const free = await call(T.admin, 'POST', '/timetable', { class_id: cls2.id, subject_id: s0.subject_id, room_id: room.data.id, day: 6, start_time: '14:00', end_time: '15:00' });
  ok(free.status === 201, 'créneau libre ajouté');
  ok((await call(T.admin, 'PUT', `/timetable/${free.data.id}`, { start_time: '15:00', end_time: '16:00' })).status === 200, 'créneau modifié');
  ok((await call(T.admin, 'DELETE', `/timetable/${free.data.id}`)).status === 200, 'créneau supprimé');
  ok((await call(T.eleve, 'GET', '/timetable')).data.length > 10, 'élève voit son emploi du temps');

  console.log('Notes, moyennes, bulletins');
  const me = (await call(T.enseignant, 'GET', '/auth/me')).data;
  const tslots = (await call(T.enseignant, 'GET', '/timetable')).data;
  const stCls = (await call(T.eleve, 'GET', '/auth/me')).data.student.class_id;
  const tslot = tslots.find((s) => s.class_id === stCls) || tslots[0];
  const tc = tslot.class_id, tsub = tslot.subject_id;
  const ev = await call(T.enseignant, 'POST', '/evaluations', { class_id: tc, subject_id: tsub, title: 'Contrôle surprise', type: 'controle', date: new Date().toISOString().slice(0, 10), trimester: 1 });
  ok(ev.status === 201, 'enseignant planifie un contrôle');
  const sheet = (await call(T.enseignant, 'GET', `/evaluations/${ev.data.id}/grades`)).data;
  const gr = await call(T.enseignant, 'PUT', `/evaluations/${ev.data.id}/grades`, { grades: sheet.rows.map((r, i) => ({ student_id: r.student_id, score: 10 + (i % 10) })) });
  ok(gr.status === 200 && gr.data.created === sheet.rows.length, `saisie de ${gr.data.created} notes`);
  ok((await call(T.enseignant, 'PUT', `/evaluations/${ev.data.id}/grades`, { grades: [{ student_id: sheet.rows[0].student_id, score: 25 }] })).status === 422, 'note > barème refusée');
  const otherClass = (await call(T.admin, 'GET', '/classes')).data.find((x) => !tslots.some((s) => s.class_id === x.id));
  ok((await call(T.enseignant, 'POST', '/evaluations', { class_id: otherClass.id, subject_id: tsub, title: 'x', type: 'controle', date: '2026-11-20', trimester: 1 })).status === 403, 'enseignant limité à ses classes');
  const avg = (await call(T.enseignant, 'GET', `/averages?class_id=${tc}&trimester=1`)).data;
  ok(avg.general.length > 0 && avg.general[0].rank, 'moyennes générales + rang');
  // vérification du calcul pondéré pour un élève
  const sid = avg.general[0].student_id;
  const subs = avg.subjectAverages.filter((x) => x.student_id === sid);
  const coef = Object.fromEntries(avg.subjects.map((s) => [s.id, s.coefficient]));
  const manual = subs.reduce((a, s) => a + s.avg * coef[s.subject_id], 0) / subs.reduce((a, s) => a + coef[s.subject_id], 0);
  ok(Math.abs(manual - avg.general[0].avg) < 0.02, `moyenne pondérée correcte (${avg.general[0].avg} ≈ ${manual.toFixed(2)})`);
  const pdf = await call(T.parent, 'GET', `/bulletin/${(await call(T.parent, 'GET', '/auth/me')).data.children[0].id}/1`);
  ok(pdf.ct.includes('pdf') && Buffer.from(pdf.data).slice(0, 4).toString() === '%PDF', 'bulletin PDF téléchargé par le parent');
  ok((await call(T.parent, 'GET', `/bulletin/${otherStudents[0].id}/1`)).status === 403, "parent ne voit pas le bulletin d'un autre élève");

  console.log('Absences');
  const roll = await call(T.enseignant, 'POST', '/absences/roll-call', { class_id: tc, date: new Date().toISOString().slice(0, 10), period: 'Après-midi', entries: [{ student_id: sheet.rows[1].student_id, type: 'absence' }, { student_id: sheet.rows[2].student_id, type: 'retard', minutes: 10 }] });
  ok(roll.data.created === 2, 'appel enregistré');
  const pme = (await call(T.parent, 'GET', '/auth/me')).data;
  const kid = pme.children[0].id;
  const a = await call(T.admin, 'POST', '/absences', { student_id: kid, date: new Date().toISOString().slice(0, 10), period: 'Matin' });
  ok(a.status === 201, 'absence ajoutée');
  const j = await call(T.parent, 'PUT', `/absences/${a.data.id}`, { justification: 'Rendez-vous médical' });
  ok(j.data.justified === true, 'parent justifie une absence');
  ok((await call(T.admin, 'DELETE', `/absences/${a.data.id}`)).status === 200, 'absence supprimée');

  console.log('Paiements, reçu et message automatique');
  const before = (await call(T.comptable, 'GET', '/payments/balances')).data.find((b) => b.student_id === kid);
  const p = await call(T.comptable, 'POST', '/payments', { student_id: kid, amount: 150, method: 'mobile_money', date: new Date().toISOString().slice(0, 10), label: 'Frais de scolarité' });
  ok(p.status === 201 && p.data.message_id, 'paiement enregistré + message envoyé');
  ok(Math.abs(p.data.balance.balance - (before.balance - 150)) < 0.01, `solde mis à jour (${before.balance} → ${p.data.balance.balance})`);
  const inbox = (await call(T.parent, 'GET', '/messages?box=inbox')).data;
  const recMsg = inbox.find((m) => m.id === p.data.message_id);
  ok(recMsg && /Reçu de paiement/.test(recMsg.subject), 'le parent reçoit le message de paiement');
  const full = (await call(T.parent, 'GET', `/messages/${p.data.message_id}`)).data.thread[0].body;
  ok(/Montant payé/.test(full) && /Nouveau solde restant/.test(full) && /Mobile money/.test(full) && /receipt/.test(full), 'message : montant, date, mode, solde, lien du reçu');
  const rec = await call(T.parent, 'GET', `/payments/${p.data.payment.id}/receipt`);
  ok(Buffer.from(rec.data).slice(0, 4).toString() === '%PDF', 'reçu PDF accessible au parent');
  ok((await call(T.parent, 'GET', '/notifications')).data.items.some((n) => n.type === 'paiement'), 'notification de paiement au parent');
  ok((await call(T.comptable, 'PUT', `/payments/${p.data.payment.id}`, { amount: 160 })).data.amount === 160, 'paiement modifié');
  ok((await call(T.comptable, 'DELETE', `/payments/${p.data.payment.id}`)).status === 200, 'paiement supprimé');
  ok((await call(T.parent, 'POST', '/payments', { student_id: kid, amount: 10, method: 'especes' })).status === 403, 'parent ne peut pas saisir de paiement');
  ok((await call(T.comptable, 'POST', '/payments/reminders')).data.sent > 0, 'relances automatiques des impayés');

  console.log('Devoirs');
  const fd = new FormData();
  fd.append('class_id', tc); fd.append('subject_id', tsub); fd.append('title', 'Devoir test'); fd.append('description', 'Faire les exercices 1 à 3');
  fd.append('due_date', new Date(Date.now() + 3 * 864e5).toISOString());
  fd.append('files', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'consignes.pdf');
  const hw = await call(T.enseignant, 'POST', '/homeworks', fd);
  ok(hw.status === 201, 'enseignant publie un devoir avec pièce jointe');
  const stMe = (await call(T.eleve, 'GET', '/auth/me')).data;
  const inClass = stMe.student.class_id === tc;
  if (inClass) {
    ok((await call(T.eleve, 'GET', '/homeworks')).data.some((x) => x.id === hw.data.id), "l'élève voit le devoir");
    const up = new FormData(); up.append('files', new Blob(['mon travail'], { type: 'text/plain' }), 'travail.txt');
    const s1 = await call(T.eleve, 'POST', `/homeworks/${hw.data.id}/submit`, up);
    ok(s1.status === 200, "l'élève dépose son travail");
    const up2 = new FormData(); up2.append('files', new Blob(['v2'], { type: 'text/plain' }), 'travail-v2.txt');
    ok((await call(T.eleve, 'POST', `/homeworks/${hw.data.id}/submit`, up2)).status === 200, "l'élève remplace son dépôt avant la date limite");
    const subsL = (await call(T.enseignant, 'GET', `/homeworks/${hw.data.id}/submissions`)).data.rows;
    const mine = subsL.find((r) => r.id);
    ok(mine && mine.status === 'rendu' && mine.files.length === 1, 'enseignant voit le dépôt (statut rendu)');
    ok((await call(T.enseignant, 'PUT', `/homeworks/${hw.data.id}/submissions/${mine.id}`, { score: 16, comment: 'Bien' })).status === 200, 'enseignant note le dépôt');
    const det = (await call(T.parent, 'GET', `/homeworks/${hw.data.id}?student_id=${stMe.student.id}`)).data;
    ok(det.submission && det.submission.score === 16, 'parent voit la note du devoir');
    ok((await call(T.parent, 'POST', `/homeworks/${hw.data.id}/seen`, { student_id: stMe.student.id })).status === 200, 'parent marque « vu »');
    const cf = new FormData(); cf.append('file', new Blob(['%PDF-1.4 corr'], { type: 'application/pdf' }), 'corrige.pdf');
    const cr = await call(T.enseignant, 'POST', `/homeworks/${hw.data.id}/correction`, cf);
    ok(cr.status === 200, 'corrigé publié');
    ok((await call(T.eleve, 'GET', `/files/${cr.data.file_id}`)).status === 403, 'corrigé masqué avant la date de remise');
    const dh = await call(T.enseignant, 'DELETE', `/homeworks/${hw.data.id}`);
    ok(dh.status === 409, 'suppression devoir avec dépôts : confirmation requise');
  } else ok(true, '(élève démo hors classe testée — étapes dépôt ignorées)');

  console.log('Messagerie');
  const contactsT = (await call(T.enseignant, 'GET', '/messages/contacts')).data;
  ok(contactsT.every((x) => ['parent', 'admin', 'director'].includes(x.role)), 'enseignant : contacts = parents de ses élèves + direction');
  const contactsE = (await call(T.eleve, 'GET', '/messages/contacts')).data;
  ok(contactsE.every((x) => ['admin', 'director'].includes(x.role)), 'élève : contacts = administration');
  const outsider = (await call(T.admin, 'GET', '/users?role=parent')).data.find((u) => !contactsT.some((c2) => c2.id === u.id));
  ok((await call(T.enseignant, 'POST', '/messages', { subject: 'x', body: 'y', recipients: [outsider.id], send: true })).status === 403, 'envoi hors périmètre refusé');
  const parentUser = contactsT.find((x) => x.role === 'parent');
  const draft = await call(T.enseignant, 'POST', '/messages', { subject: 'Brouillon', body: 'texte', recipients: [parentUser.id], send: false });
  ok(draft.data.status === 'draft', 'brouillon enregistré');
  ok((await call(T.enseignant, 'PUT', `/messages/${draft.data.id}`, { body: 'texte modifié' })).status === 200, 'brouillon modifiable');
  ok((await call(T.enseignant, 'POST', `/messages/${draft.data.id}/send`)).status === 200, 'brouillon envoyé');
  ok((await call(T.enseignant, 'PUT', `/messages/${draft.data.id}`, { body: 'hack' })).status === 403, 'message envoyé non modifiable');
  ok((await call(T.enseignant, 'DELETE', `/messages/${draft.data.id}`)).status === 403, 'message envoyé non supprimable');
  const pTok = await login((await call(T.admin, 'GET', `/users?role=parent`)).data.find((u) => u.id === parentUser.id).email);
  ok((await call(pTok, 'GET', '/notifications')).data.items.some((n) => n.type === 'message'), 'notification visible par le parent');
  ok((await call(pTok, 'POST', `/messages/${draft.data.id}/hide`)).status === 200, 'destinataire masque le message');
  ok((await call(T.enseignant, 'GET', `/messages/${draft.data.id}`)).status === 200, "copie de l'expéditeur conservée");
  ok((await call(T.comptable, 'GET', `/messages/${draft.data.id}`)).status === 403, 'historique réservé aux participants');
  ok((await call(T.admin, 'GET', '/audit')).data.some((x) => x.action === 'view_history'), "consultation d'historique journalisée");

  console.log('Annonces, réclamations, pré-inscriptions, calendrier');
  const an = await call(T.directeur, 'POST', '/announcements', { title: 'Test', body: 'Annonce', audience: 'parents' });
  ok(an.status === 201, 'annonce publiée');
  ok((await call(T.directeur, 'PUT', `/announcements/${an.data.id}`, { title: 'x' })).status === 405, 'annonce immuable');
  ok((await call(T.directeur, 'POST', '/announcements', { title: 'Correctif', body: '...', corrects_id: an.data.id })).status === 201, 'annonce corrective');
  const cp = await call(T.parent, 'POST', '/complaints', { subject: 'Bus en retard', body: 'Le bus...', category: 'Transport', student_id: kid });
  ok(cp.status === 201, 'réclamation parent');
  ok((await call(T.admin, 'PUT', `/complaints/${cp.data.id}`, { status: 'resolue', response: 'Réglé' })).data.status === 'resolue', 'réclamation traitée');
  const schools = (await call(null, 'GET', '/public/schools')).data;
  const pi = await call(null, 'POST', '/public/preinscription', { school_id: schools.find((x) => x.slug === S).id, child_first_name: 'Lina', child_last_name: 'Test', level: '1ère année', parent_name: 'Mme Test', parent_email: `pi${Date.now()}@t.demo` });
  ok(pi.status === 201, 'pré-inscription publique');
  const dec = await call(T.admin, 'POST', `/preinscriptions/${pi.data.id}/decision`, { decision: 'acceptee' });
  ok(dec.data.student_id && dec.data.parent_id, 'pré-inscription validée → élève + compte parent');
  const cal = (await call(T.parent, 'GET', '/calendar?from=2026-09-01&to=2027-06-30')).data;
  ok(['devoir', 'controle', 'examen', 'vacances', 'oral'].every((ty) => cal.some((e) => e.type === ty)), 'calendrier : devoirs, contrôles, examens, vacances, oraux');
  const evn = await call(T.admin, 'POST', '/events', { title: 'Réunion', type: 'reunion', start_date: '2026-12-10T17:00' });
  ok(evn.status === 201, 'événement ajouté au calendrier');
  ok((await call(T.admin, 'DELETE', `/events/${evn.data.id}`)).status === 200, 'événement supprimé');

  console.log('Business Intelligence (10 tableaux de bord)');
  for (const d of ['general', 'finance', 'pedagogy', 'attendance', 'teachers', 'enrollment', 'communication', 'resources', 'early-warning', 'strategy']) {
    const r = await call(T.directeur, 'GET', `/bi/${d}`);
    ok(r.status === 200 && Object.keys(r.data).length > 2, `tableau ${d}`);
  }
  ok((await call(T.directeur, 'POST', '/bi/early-warning/alerts')).data.alerts >= 0, 'génération des alertes précoces');
  const past = await call(T.directeur, 'GET', '/bi/pedagogy?annee=2025-2026&trimester=2');
  ok(past.status === 200 && past.data.trimester === 2, 'historique : année précédente');

  console.log(`\n${pass} réussis, ${failN} échoués`);
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
