const express = require('express');
const bcrypt = require('bcryptjs');
const { q, one, all, tx } = require('../db');
const { h, fail, audit, notify, currentYear } = require('../util');
const { sign, authenticate, allow } = require('../auth');
const { visibleClassIds, parentStudentIds, teacherClassIds, canSeeStudent, yearParam } = require('../scope');
const { generalAverages, balances } = require('../stats');

/* ---------------- Public ---------------- */
const pub = express.Router();
const attempts = new Map();
pub.post('/auth/login', h(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const key = `${req.ip}:${email}`;
  const a = attempts.get(key) || { n: 0, t: Date.now() };
  if (a.n >= 8 && Date.now() - a.t < 10 * 60 * 1000) fail(429, 'Trop de tentatives. Réessayez dans 10 minutes.');
  const u = await one(`SELECT u.*, s.name AS school_name, s.active AS school_active FROM users u LEFT JOIN schools s ON s.id=u.school_id WHERE u.email=$1 AND u.deleted_at IS NULL`, [email]);
  if (!u || !bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) {
    attempts.set(key, { n: a.n + 1, t: a.n ? a.t : Date.now() });
    fail(401, 'Identifiants incorrects');
  }
  attempts.delete(key);
  if (!u.active) fail(403, 'Compte désactivé');
  if (u.school_id && u.school_active === false) fail(403, 'Établissement suspendu');
  await q(`UPDATE users SET last_login=now() WHERE id=$1`, [u.id]);
  res.json({ token: sign(u), user: { id: u.id, role: u.role, email: u.email, first_name: u.first_name, last_name: u.last_name, school_id: u.school_id, school_name: u.school_name } });
}));
pub.get('/public/schools', h(async (req, res) => {
  res.json(await all(`SELECT id, name, city, slug, motto FROM schools WHERE active AND deleted_at IS NULL ORDER BY name`));
}));
pub.post('/public/preinscription', h(async (req, res) => {
  const b = req.body;
  if (!b.school_id || !b.child_first_name || !b.child_last_name || !b.parent_name || (!b.parent_email && !b.parent_phone)) fail(422, 'Merci de remplir les champs obligatoires');
  const s = await one(`SELECT id FROM schools WHERE id=$1 AND active AND deleted_at IS NULL`, [+b.school_id]);
  if (!s) fail(404, 'Établissement inconnu');
  const p = await one(`INSERT INTO preinscriptions (school_id, child_first_name, child_last_name, birth_date, gender, level, parent_name, parent_email, parent_phone, city, medical_notes)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
  [s.id, b.child_first_name, b.child_last_name, b.birth_date || null, b.gender || null, b.level || null, b.parent_name, b.parent_email || null, b.parent_phone || null, b.city || null, b.medical_notes || null]);
  const admins = await all(`SELECT id FROM users WHERE school_id=$1 AND role IN ('admin','director') AND active`, [s.id]);
  await notify(s.id, admins.map((x) => x.id), { type: 'preinscription', title: 'Nouvelle pré-inscription', body: `${b.child_first_name} ${b.child_last_name} — ${b.level || ''}`, link: '/preinscriptions' });
  res.status(201).json({ ok: true, id: p.id });
}));

/* ---------------- Authentifié ---------------- */
const r = express.Router();
r.use(authenticate);

r.get('/auth/me', h(async (req, res) => {
  const school = req.schoolId ? await one(`SELECT id, name, city, slug, motto, capacity FROM schools WHERE id=$1`, [req.schoolId]) : null;
  let children = [];
  if (req.user.role === 'parent') children = await all(`SELECT s.id, s.first_name, s.last_name, s.class_id, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.parent_user_id=$1 AND s.deleted_at IS NULL ORDER BY s.first_name`, [req.user.id]);
  const student = req.user.role === 'student' ? await one(`SELECT s.id, s.first_name, s.last_name, s.class_id, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=$1`, [req.studentId]) : null;
  res.json({ user: req.user, school, children, student, teacher_id: req.teacherId || null, year: currentYear() });
}));
r.post('/auth/password', h(async (req, res) => {
  const { current, next } = req.body;
  const u = await one(`SELECT password_hash FROM users WHERE id=$1`, [req.user.id]);
  if (!bcrypt.compareSync(String(current || ''), u.password_hash)) fail(422, 'Mot de passe actuel incorrect');
  if (!next || next.length < 8) fail(422, 'Le nouveau mot de passe doit contenir au moins 8 caractères');
  await q(`UPDATE users SET password_hash=$1 WHERE id=$2`, [bcrypt.hashSync(next, 10), req.user.id]);
  await audit(req, 'update', 'mot_de_passe', req.user.id, null, null);
  res.json({ ok: true });
}));

/* Fichiers (stockés en base : portable sur tout hébergeur cloud) */
r.get('/files/:id', h(async (req, res) => {
  const f = await one(`SELECT * FROM files WHERE id=$1`, [+req.params.id]);
  if (!f || (f.school_id !== req.schoolId)) fail(404, 'Fichier introuvable');
  const role = req.user.role;
  if (['student', 'parent'].includes(role)) {
    const corr = await one(`SELECT due_date, class_id FROM homeworks WHERE correction_file_id=$1`, [f.id]);
    if (corr && new Date(corr.due_date) > new Date()) fail(403, 'La correction sera visible après la date de remise');
    const sub = await one(`SELECT su.student_id FROM submission_files sf JOIN submissions su ON su.id=sf.submission_id WHERE sf.file_id=$1`, [f.id]);
    if (sub && !(await canSeeStudent(req, sub.student_id))) fail(403, 'Accès refusé');
  }
  res.setHeader('Content-Type', f.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
  res.send(f.data);
}));

/* ---------------- Plateforme SaaS (super administrateur) ---------------- */
r.get('/platform/overview', allow('superadmin'), h(async (req, res) => {
  const y = currentYear();
  res.json(await all(`SELECT s.id, s.name, s.city, s.slug, s.capacity, s.active, s.created_at,
      (SELECT count(*) FROM enrollments e WHERE e.school_id=s.id AND e.annee_scolaire=$1 AND e.status='actif')::int AS students,
      (SELECT count(*) FROM teachers t WHERE t.school_id=s.id AND t.deleted_at IS NULL)::int AS teachers,
      (SELECT count(*) FROM classes c WHERE c.school_id=s.id AND c.annee_scolaire=$1 AND c.deleted_at IS NULL)::int AS classes,
      (SELECT count(*) FROM users u WHERE u.school_id=s.id AND u.deleted_at IS NULL)::int AS users,
      (SELECT COALESCE(sum(amount),0) FROM payments p WHERE p.school_id=s.id AND p.annee_scolaire=$1 AND p.deleted_at IS NULL)::float AS collected
    FROM schools s WHERE s.deleted_at IS NULL ORDER BY s.name`, [y]));
}));
r.get('/schools', allow('superadmin'), h(async (req, res) => res.json(await all(`SELECT * FROM schools WHERE deleted_at IS NULL ORDER BY name`))));
r.post('/schools', allow('superadmin'), h(async (req, res) => {
  const b = req.body;
  if (!b.name || !b.slug) fail(422, 'Nom et identifiant (slug) obligatoires');
  if (!/^[a-z0-9-]+$/.test(b.slug)) fail(422, 'Slug : minuscules, chiffres et tirets uniquement');
  if (await one(`SELECT id FROM schools WHERE slug=$1`, [b.slug])) fail(409, 'Slug déjà utilisé');
  const s = await tx(async (c) => {
    const school = (await c.query(`INSERT INTO schools (name, slug, city, address, phone, email, capacity, motto) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [b.name, b.slug, b.city || null, b.address || null, b.phone || null, b.email || null, b.capacity || 400, b.motto || null])).rows[0];
    if (b.admin_email) {
      if ((await c.query(`SELECT id FROM users WHERE email=$1`, [b.admin_email.toLowerCase()])).rows[0]) fail(409, 'E-mail administrateur déjà utilisé');
      await c.query(`INSERT INTO users (school_id, role, email, password_hash, first_name, last_name) VALUES ($1,'admin',$2,$3,$4,$5)`,
        [school.id, b.admin_email.toLowerCase(), bcrypt.hashSync(b.admin_password || 'Demo@2026', 10), b.admin_first_name || 'Admin', b.admin_last_name || school.name]);
    }
    return school;
  });
  await audit({ ...req, schoolId: s.id }, 'create', 'etablissement', s.id, null, { name: s.name });
  res.status(201).json(s);
}));
r.put('/schools/:id', allow('superadmin'), h(async (req, res) => {
  const old = await one(`SELECT * FROM schools WHERE id=$1 AND deleted_at IS NULL`, [+req.params.id]);
  if (!old) fail(404, 'Introuvable');
  const f = {};
  for (const k of ['name', 'city', 'address', 'phone', 'email', 'motto']) if (req.body[k] !== undefined) f[k] = req.body[k];
  if (req.body.capacity !== undefined) f.capacity = +req.body.capacity;
  if (req.body.active !== undefined) f.active = !!req.body.active;
  const cols = Object.keys(f);
  if (cols.length) await q(`UPDATE schools SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')} WHERE id=$${cols.length + 1}`, [...cols.map((c) => f[c]), old.id]);
  await audit({ ...req, schoolId: old.id }, 'update', 'etablissement', old.id, old, f);
  res.json({ ok: true });
}));
r.delete('/schools/:id', allow('superadmin'), h(async (req, res) => {
  const old = await one(`SELECT * FROM schools WHERE id=$1 AND deleted_at IS NULL`, [+req.params.id]);
  if (!old) fail(404, 'Introuvable');
  const n = await one(`SELECT count(*)::int n FROM students WHERE school_id=$1 AND deleted_at IS NULL`, [old.id]);
  if (n.n && req.query.force !== 'true') return res.status(409).json({ error: `Cet établissement contient ${n.n} élèves. La suppression (logique) désactivera tous ses comptes. Confirmer ?`, canForce: true });
  await q(`UPDATE schools SET deleted_at=now(), active=false WHERE id=$1`, [old.id]);
  await q(`UPDATE users SET active=false WHERE school_id=$1`, [old.id]);
  await audit({ ...req, schoolId: old.id }, 'delete', 'etablissement', old.id, { name: old.name }, null);
  res.json({ ok: true });
}));

/* ---------------- Pré-inscriptions (validation par l'administration) ---------------- */
r.get('/preinscriptions', allow('admin', 'director', 'accountant'), h(async (req, res) => {
  res.json(await all(`SELECT * FROM preinscriptions WHERE school_id=$1 ORDER BY (status='en_attente') DESC, created_at DESC`, [req.schoolId]));
}));
r.post('/preinscriptions/:id/decision', allow('admin', 'director'), h(async (req, res) => {
  const p = await one(`SELECT * FROM preinscriptions WHERE id=$1 AND school_id=$2`, [+req.params.id, req.schoolId]);
  if (!p) fail(404, 'Introuvable');
  if (p.status !== 'en_attente') fail(422, 'Déjà traitée');
  if (req.body.decision === 'refusee') {
    await q(`UPDATE preinscriptions SET status='refusee' WHERE id=$1`, [p.id]);
    await audit(req, 'update', 'preinscription', p.id, { status: p.status }, { status: 'refusee' });
    return res.json({ ok: true });
  }
  const year = currentYear();
  const classId = req.body.class_id ? +req.body.class_id : (await one(`SELECT c.id FROM classes c WHERE c.school_id=$1 AND c.level=$2 AND c.annee_scolaire=$3 AND c.deleted_at IS NULL
      AND (SELECT count(*) FROM students s WHERE s.class_id=c.id AND s.deleted_at IS NULL AND s.status='actif') < c.capacity
      ORDER BY (SELECT count(*) FROM students s WHERE s.class_id=c.id AND s.deleted_at IS NULL) LIMIT 1`, [req.schoolId, p.level, year]) || {}).id || null;
  const result = await tx(async (c) => {
    let parentId = null; let tempPassword = null;
    if (p.parent_email) {
      const ex = (await c.query(`SELECT id FROM users WHERE email=$1`, [p.parent_email.toLowerCase()])).rows[0];
      if (ex) parentId = ex.id;
      else {
        tempPassword = 'Demo@2026';
        const [fn, ...rest] = p.parent_name.split(' ');
        parentId = (await c.query(`INSERT INTO users (school_id, role, email, password_hash, first_name, last_name, phone) VALUES ($1,'parent',$2,$3,$4,$5,$6) RETURNING id`,
          [req.schoolId, p.parent_email.toLowerCase(), bcrypt.hashSync(tempPassword, 10), fn, rest.join(' ') || p.child_last_name, p.parent_phone])).rows[0].id;
      }
    }
    const n = (await c.query(`SELECT count(*)::int n FROM students WHERE school_id=$1`, [req.schoolId])).rows[0].n;
    const st = (await c.query(`INSERT INTO students (school_id, first_name, last_name, birth_date, gender, city, parent_name, parent_email, parent_phone, medical_notes, class_id, entry_year, parent_user_id, matricule)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [req.schoolId, p.child_first_name, p.child_last_name, p.birth_date, p.gender, p.city, p.parent_name, p.parent_email, p.parent_phone, p.medical_notes, classId, year, parentId,
      `${year.slice(2, 4)}${String(req.schoolId).padStart(2, '0')}${String(n + 1).padStart(4, '0')}`])).rows[0];
    await c.query(`INSERT INTO enrollments (school_id, student_id, class_id, annee_scolaire, type) VALUES ($1,$2,$3,$4,'nouvelle')`, [req.schoolId, st.id, classId, year]);
    await c.query(`UPDATE preinscriptions SET status='acceptee', student_id=$1 WHERE id=$2`, [st.id, p.id]);
    return { student_id: st.id, parent_id: parentId, tempPassword, class_id: classId };
  });
  await audit(req, 'update', 'preinscription', p.id, { status: p.status }, { status: 'acceptee', ...result, tempPassword: undefined });
  if (result.parent_id) await notify(req.schoolId, result.parent_id, { type: 'inscription', title: 'Inscription validée', body: `${p.child_first_name} est inscrit(e).`, link: '/' });
  res.json(result);
}));

/* ---------------- Calendrier scolaire (agrégé) ---------------- */
r.get('/calendar', h(async (req, res) => {
  const cids = await visibleClassIds(req);
  const from = req.query.from || new Date(Date.now() - 31 * 864e5).toISOString().slice(0, 10);
  const to = req.query.to || new Date(Date.now() + 62 * 864e5).toISOString().slice(0, 10);
  const classId = req.query.class_id ? +req.query.class_id : null;
  const [events, hws, evals] = await Promise.all([
    all(`SELECT e.id, e.title, e.type, e.start_date AS start, e.end_date AS "end", e.description, e.class_id, c.name AS class_name, e.created_by
      FROM calendar_events e LEFT JOIN classes c ON c.id=e.class_id
      WHERE e.school_id=$1 AND e.deleted_at IS NULL AND e.start_date < ($3::date + 1) AND COALESCE(e.end_date, e.start_date) >= $2::date
        AND (e.class_id IS NULL OR $4::int[] IS NULL OR e.class_id = ANY($4)) AND ($5::int IS NULL OR e.class_id IS NULL OR e.class_id=$5)`, [req.schoolId, from, to, cids, classId]),
    all(`SELECT hw.id, hw.title, 'devoir' AS type, hw.due_date AS start, hw.class_id, c.name AS class_name, s.name AS subject, s.color
      FROM homeworks hw JOIN classes c ON c.id=hw.class_id JOIN subjects s ON s.id=hw.subject_id
      WHERE hw.school_id=$1 AND hw.deleted_at IS NULL AND hw.due_date::date BETWEEN $2 AND $3 AND ($4::int[] IS NULL OR hw.class_id = ANY($4)) AND ($5::int IS NULL OR hw.class_id=$5)`, [req.schoolId, from, to, cids, classId]),
    all(`SELECT e.id, e.title, e.type, e.date AS start, e.class_id, c.name AS class_name, s.name AS subject, s.color
      FROM evaluations e JOIN classes c ON c.id=e.class_id JOIN subjects s ON s.id=e.subject_id
      WHERE e.school_id=$1 AND e.deleted_at IS NULL AND e.date BETWEEN $2 AND $3 AND ($4::int[] IS NULL OR e.class_id = ANY($4)) AND ($5::int IS NULL OR e.class_id=$5)`, [req.schoolId, from, to, cids, classId]),
  ]);
  res.json([
    ...events.map((e) => ({ ...e, source: 'event', key: `ev${e.id}` })),
    ...hws.map((e) => ({ ...e, source: 'homework', key: `hw${e.id}` })),
    ...evals.map((e) => ({ ...e, source: 'evaluation', key: `ex${e.id}` })),
  ]);
}));

/* ---------------- Accueil selon le rôle ---------------- */
r.get('/home', h(async (req, res) => {
  const role = req.user.role; const sid = req.schoolId; const y = currentYear();
  const upcoming = async (classIds) => all(`SELECT hw.id, hw.title, hw.due_date, s.name AS subject, s.color, c.name AS class_name FROM homeworks hw JOIN subjects s ON s.id=hw.subject_id JOIN classes c ON c.id=hw.class_id
    WHERE hw.school_id=$1 AND hw.deleted_at IS NULL AND hw.due_date >= now() AND ($2::int[] IS NULL OR hw.class_id = ANY($2)) ORDER BY hw.due_date LIMIT 6`, [sid, classIds]);
  const exams = async (classIds) => all(`SELECT e.id, e.title, e.type, e.date, s.name AS subject, c.name AS class_name FROM evaluations e JOIN subjects s ON s.id=e.subject_id JOIN classes c ON c.id=e.class_id
    WHERE e.school_id=$1 AND e.deleted_at IS NULL AND e.date >= CURRENT_DATE AND ($2::int[] IS NULL OR e.class_id = ANY($2)) ORDER BY e.date LIMIT 6`, [sid, classIds]);
  const announcements = await all(`SELECT id, title, published_at FROM announcements WHERE school_id=$1 ORDER BY published_at DESC LIMIT 4`, [sid]);
  const today = ((new Date().getDay() + 6) % 7) + 1;

  if (role === 'parent') {
    const kids = await all(`SELECT s.id, s.first_name, s.last_name, s.class_id, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.parent_user_id=$1 AND s.deleted_at IS NULL`, [req.user.id]);
    const ids = kids.map((k) => k.id);
    const [avgs, bals, abs] = await Promise.all([
      generalAverages(sid, y, { studentIds: ids }), balances(sid, y, { studentIds: ids }),
      all(`SELECT student_id, count(*) FILTER (WHERE type='absence')::int absences, count(*) FILTER (WHERE NOT justified AND type='absence')::int unjustified FROM absences WHERE student_id = ANY($1) AND annee_scolaire=$2 AND deleted_at IS NULL GROUP BY 1`, [ids, y]),
    ]);
    const children = kids.map((k) => ({
      ...k, averages: avgs.filter((a) => a.student_id === k.id).sort((a, b) => a.trimester - b.trimester),
      balance: bals.find((b) => b.student_id === k.id) || null, absences: abs.find((a) => a.student_id === k.id) || { absences: 0, unjustified: 0 },
    }));
    return res.json({ role, children, homeworks: await upcoming(kids.map((k) => k.class_id)), exams: await exams(kids.map((k) => k.class_id)), announcements });
  }
  if (role === 'student') {
    const cls = [req.studentClassId];
    const slots = await all(`SELECT to_char(s.start_time,'HH24:MI') AS start, to_char(s.end_time,'HH24:MI') AS "end", sb.name AS subject, sb.color, r.name AS room, t.first_name||' '||t.last_name AS teacher
      FROM timetable_slots s JOIN subjects sb ON sb.id=s.subject_id LEFT JOIN rooms r ON r.id=s.room_id LEFT JOIN teachers t ON t.id=s.teacher_id
      WHERE s.class_id=$1 AND s.day=$2 AND s.deleted_at IS NULL AND s.annee_scolaire=$3 ORDER BY s.start_time`, [req.studentClassId, today, y]);
    const avgs = await generalAverages(sid, y, { studentIds: [req.studentId] });
    return res.json({ role, today: slots, homeworks: await upcoming(cls), exams: await exams(cls), averages: avgs, announcements });
  }
  if (role === 'teacher') {
    const cls = await teacherClassIds(req);
    const slots = await all(`SELECT to_char(s.start_time,'HH24:MI') AS start, to_char(s.end_time,'HH24:MI') AS "end", sb.name AS subject, sb.color, r.name AS room, c.name AS class_name
      FROM timetable_slots s JOIN subjects sb ON sb.id=s.subject_id LEFT JOIN rooms r ON r.id=s.room_id JOIN classes c ON c.id=s.class_id
      WHERE s.teacher_id=$1 AND s.day=$2 AND s.deleted_at IS NULL AND s.annee_scolaire=$3 ORDER BY s.start_time`, [req.teacherId, today, y]);
    const toGrade = await all(`SELECT hw.id, hw.title, c.name AS class_name, count(su.id)::int AS pending FROM homeworks hw JOIN classes c ON c.id=hw.class_id JOIN submissions su ON su.homework_id=hw.id AND su.graded_at IS NULL
      WHERE hw.teacher_id=$1 AND hw.deleted_at IS NULL GROUP BY hw.id, c.name ORDER BY hw.due_date DESC LIMIT 6`, [req.teacherId]);
    const classes = await all(`SELECT c.id, c.name, (SELECT count(*) FROM students s WHERE s.class_id=c.id AND s.deleted_at IS NULL)::int AS n FROM classes c WHERE c.id = ANY($1) ORDER BY c.name`, [cls]);
    return res.json({ role, today: slots, toGrade, classes, homeworks: await upcoming(cls), exams: await exams(cls), announcements });
  }
  // staff : synthèse
  const k = await one(`SELECT
    (SELECT count(*) FROM enrollments WHERE school_id=$1 AND annee_scolaire=$2 AND status='actif')::int students,
    (SELECT count(*) FROM teachers WHERE school_id=$1 AND deleted_at IS NULL)::int teachers,
    (SELECT count(*) FROM classes WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL)::int classes,
    (SELECT COALESCE(sum(amount),0) FROM payments WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL)::float collected,
    (SELECT count(*) FROM preinscriptions WHERE school_id=$1 AND status='en_attente')::int pending_preinscriptions,
    (SELECT count(*) FROM complaints WHERE school_id=$1 AND status<>'resolue' AND deleted_at IS NULL)::int open_complaints,
    (SELECT count(*) FROM absences WHERE school_id=$1 AND date=CURRENT_DATE AND deleted_at IS NULL)::int absences_today`, [sid, y]);
  const recentPayments = await all(`SELECT p.id, p.amount, p.date, p.method, s.first_name||' '||s.last_name AS student FROM payments p JOIN students s ON s.id=p.student_id WHERE p.school_id=$1 AND p.deleted_at IS NULL AND p.date <= CURRENT_DATE ORDER BY p.date DESC, p.id DESC LIMIT 6`, [sid]);
  res.json({ role, kpis: k, recentPayments, homeworks: await upcoming(null), exams: await exams(null), announcements });
}));

module.exports = { pub, r };
