const express = require('express');
const bcrypt = require('bcryptjs');
const { crud } = require('../crud');
const { q, one, all } = require('../db');
const { h, fail, audit, currentYear } = require('../util');
const { allow } = require('../auth');
const { visibleStudentIds, visibleClassIds, canSeeStudent, yearParam } = require('../scope');

const r = express.Router();
const ADMIN = ['admin', 'director'];
const LEVELS = ['1ère année', '2ème année', '3ème année', '4ème année', '5ème année', '6ème année'];

/* ---------------- Classes ---------------- */
r.use('/classes', crud({
  entity: 'classe', table: 'classes',
  read: ['admin', 'director', 'teacher', 'accountant', 'parent', 'student'],
  fields: {
    name: { required: true, label: 'Nom' }, level: { required: true, label: 'Niveau' }, section: {},
    capacity: { type: 'int', default: 28 }, annee_scolaire: { required: true, label: 'Année scolaire' },
    homeroom_teacher_id: { type: 'int' }, room_id: { type: 'int' },
  },
  defaults: () => ({ annee_scolaire: currentYear() }),
  list: async (req) => {
    const cids = await visibleClassIds(req);
    return all(`
      SELECT c.*, t.first_name||' '||t.last_name AS homeroom_teacher, ro.name AS room_name,
        (SELECT count(*) FROM students s WHERE s.class_id=c.id AND s.deleted_at IS NULL AND s.status='actif')::int AS student_count
      FROM classes c LEFT JOIN teachers t ON t.id=c.homeroom_teacher_id LEFT JOIN rooms ro ON ro.id=c.room_id
      WHERE c.school_id=$1 AND c.deleted_at IS NULL AND c.annee_scolaire=$2 AND ($3::int[] IS NULL OR c.id = ANY($3))
      ORDER BY c.level, c.section, c.name`, [req.schoolId, yearParam(req), cids]);
  },
  beforeDelete: async (req, row) => {
    const n = await one(`SELECT count(*)::int n FROM students WHERE class_id=$1 AND deleted_at IS NULL`, [row.id]);
    return n.n ? `Impossible : ${n.n} élève(s) sont encore affectés à cette classe. Réaffectez-les ou confirmez la suppression (les élèves seront désaffectés).` : null;
  },
  onForceDelete: async (req, row) => { await q(`UPDATE students SET class_id=NULL WHERE class_id=$1`, [row.id]); },
}));

/* ---------------- Matières ---------------- */
r.use('/subjects', crud({
  entity: 'matiere', table: 'subjects',
  read: ['admin', 'director', 'teacher', 'accountant', 'parent', 'student'],
  fields: { name: { required: true, label: 'Nom' }, coefficient: { type: 'num', required: true, label: 'Coefficient', default: 1 }, level: {}, color: {} },
  list: (req) => all(`SELECT s.*,
      (SELECT count(*) FROM teacher_assignments ta WHERE ta.subject_id=s.id AND ta.deleted_at IS NULL)::int AS assignment_count
      FROM subjects s WHERE s.school_id=$1 AND s.deleted_at IS NULL ORDER BY s.coefficient DESC, s.name`, [req.schoolId]),
  validate: async (req, d) => { if (d.coefficient !== undefined && (d.coefficient <= 0 || d.coefficient > 10)) fail(422, 'Coefficient entre 0 et 10'); },
  beforeDelete: async (req, row) => {
    const g = await one(`SELECT
      (SELECT count(*) FROM evaluations WHERE subject_id=$1 AND deleted_at IS NULL)::int ev,
      (SELECT count(*) FROM teacher_assignments WHERE subject_id=$1 AND deleted_at IS NULL)::int ta`, [row.id]);
    return g.ev || g.ta ? `Impossible : cette matière est rattachée à ${g.ev} évaluation(s) et ${g.ta} affectation(s) enseignant.` : null;
  },
}));

/* ---------------- Salles ---------------- */
r.use('/rooms', crud({
  entity: 'salle', table: 'rooms',
  read: ['admin', 'director', 'teacher'],
  fields: { name: { required: true, label: 'Nom' }, capacity: { type: 'int', default: 30 }, type: {}, available: { type: 'bool', default: true } },
  list: (req) => all(`SELECT r.*, (SELECT count(*) FROM timetable_slots t WHERE t.room_id=r.id AND t.deleted_at IS NULL AND t.annee_scolaire=$2)::int AS slot_count
     FROM rooms r WHERE r.school_id=$1 AND r.deleted_at IS NULL ORDER BY r.name`, [req.schoolId, currentYear()]),
  beforeDelete: async (req, row) => {
    const n = await one(`SELECT count(*)::int n FROM timetable_slots WHERE room_id=$1 AND deleted_at IS NULL`, [row.id]);
    return n.n ? `Cette salle est utilisée dans ${n.n} créneau(x) d'emploi du temps. Confirmez pour libérer ces créneaux.` : null;
  },
  onForceDelete: async (req, row) => { await q(`UPDATE timetable_slots SET room_id=NULL WHERE room_id=$1`, [row.id]); },
}));

/* ---------------- Enseignants ---------------- */
r.use('/teachers', crud({
  entity: 'enseignant', table: 'teachers',
  read: ['admin', 'director', 'teacher', 'accountant'],
  fields: {
    first_name: { required: true, label: 'Prénom' }, last_name: { required: true, label: 'Nom' },
    email: {}, phone: {}, specialty: {}, hire_date: {}, max_hours: { type: 'int', default: 24 },
  },
  list: (req) => all(`
    SELECT t.*, u.email AS account_email,
      COALESCE((SELECT sum(EXTRACT(EPOCH FROM (end_time-start_time))/3600) FROM timetable_slots s WHERE s.teacher_id=t.id AND s.deleted_at IS NULL AND s.annee_scolaire=$2),0)::float AS weekly_hours,
      (SELECT string_agg(DISTINCT sb.name, ', ') FROM teacher_assignments ta JOIN subjects sb ON sb.id=ta.subject_id WHERE ta.teacher_id=t.id AND ta.deleted_at IS NULL AND ta.annee_scolaire=$2) AS subjects
    FROM teachers t LEFT JOIN users u ON u.id=t.user_id
    WHERE t.school_id=$1 AND t.deleted_at IS NULL ORDER BY t.last_name`, [req.schoolId, currentYear()]),
  afterCreate: async (req, row) => {
    if (req.body.create_account && row.email) {
      const exists = await one(`SELECT id FROM users WHERE email=$1`, [row.email.toLowerCase()]);
      if (exists) fail(409, 'Un compte existe déjà avec cet e-mail');
      const u = await one(`INSERT INTO users (school_id, role, email, password_hash, first_name, last_name, phone)
        VALUES ($1,'teacher',$2,$3,$4,$5,$6) RETURNING id`,
      [req.schoolId, row.email.toLowerCase(), bcrypt.hashSync(req.body.password || 'Demo@2026', 10), row.first_name, row.last_name, row.phone]);
      await q(`UPDATE teachers SET user_id=$1 WHERE id=$2`, [u.id, row.id]);
    }
  },
  beforeDelete: async (req, row) => {
    const n = await one(`SELECT
      (SELECT count(*) FROM timetable_slots WHERE teacher_id=$1 AND deleted_at IS NULL)::int ts,
      (SELECT count(*) FROM teacher_assignments WHERE teacher_id=$1 AND deleted_at IS NULL)::int ta`, [row.id]);
    return n.ts || n.ta ? `Cet enseignant a ${n.ta} affectation(s) et ${n.ts} créneau(x). Confirmez pour les retirer.` : null;
  },
  onForceDelete: async (req, row) => {
    await q(`UPDATE teacher_assignments SET deleted_at=now() WHERE teacher_id=$1`, [row.id]);
    await q(`UPDATE timetable_slots SET teacher_id=NULL WHERE teacher_id=$1`, [row.id]);
    await q(`UPDATE classes SET homeroom_teacher_id=NULL WHERE homeroom_teacher_id=$1`, [row.id]);
    if (row.user_id) await q(`UPDATE users SET active=false WHERE id=$1`, [row.user_id]);
  },
}));

/* ---------------- Affectations matière ↔ enseignant ↔ classe ---------------- */
r.use('/assignments', crud({
  entity: 'affectation', table: 'teacher_assignments',
  read: ['admin', 'director', 'teacher'],
  fields: {
    teacher_id: { type: 'int', required: true, label: 'Enseignant' }, subject_id: { type: 'int', required: true, label: 'Matière' },
    class_id: { type: 'int', required: true, label: 'Classe' }, hours_per_week: { type: 'num', default: 2 }, annee_scolaire: {},
  },
  defaults: () => ({ annee_scolaire: currentYear() }),
  list: (req) => all(`
    SELECT ta.*, t.first_name||' '||t.last_name AS teacher, s.name AS subject, c.name AS class_name
    FROM teacher_assignments ta JOIN teachers t ON t.id=ta.teacher_id JOIN subjects s ON s.id=ta.subject_id JOIN classes c ON c.id=ta.class_id
    WHERE ta.school_id=$1 AND ta.deleted_at IS NULL AND ta.annee_scolaire=$2
      AND ($3::int IS NULL OR ta.teacher_id=$3) ORDER BY c.name, s.name`,
  [req.schoolId, yearParam(req), req.user.role === 'teacher' ? req.teacherId : null]),
}));

/* ---------------- Élèves ---------------- */
async function checkCapacity(req, classId, studentId) {
  if (!classId) return;
  const c = await one(`SELECT capacity, name, (SELECT count(*) FROM students s WHERE s.class_id=c.id AND s.deleted_at IS NULL AND s.status='actif' AND s.id<>COALESCE($2,0))::int n
    FROM classes c WHERE c.id=$1 AND c.school_id=$3`, [classId, studentId || null, req.schoolId]);
  if (!c) fail(422, 'Classe inconnue');
  if (c.n >= c.capacity && req.query.force !== 'true') fail(409, `La classe ${c.name} est complète (${c.n}/${c.capacity}).`);
}

// Affectation automatique : niveau selon l'âge, puis classe la moins chargée
async function autoClass(req, level, birthDate) {
  let lvl = level;
  if (!lvl && birthDate) {
    const [y] = currentYear().split('-').map(Number);
    const age = y - new Date(birthDate).getFullYear();
    lvl = LEVELS[Math.min(5, Math.max(0, age - 6))];
  }
  if (!lvl) return null;
  const c = await one(`SELECT c.id, c.capacity, (SELECT count(*) FROM students s WHERE s.class_id=c.id AND s.deleted_at IS NULL AND s.status='actif')::int n
    FROM classes c WHERE c.school_id=$1 AND c.level=$2 AND c.annee_scolaire=$3 AND c.deleted_at IS NULL ORDER BY n ASC LIMIT 1`,
  [req.schoolId, lvl, currentYear()]);
  return c && c.n < c.capacity ? c.id : null;
}

r.use('/students', (() => {
  const sr = express.Router();
  sr.get('/export.csv', allow(...ADMIN, 'accountant'), h(async (req, res) => {
    const rows = await all(`SELECT s.matricule, s.last_name, s.first_name, s.birth_date, s.gender, s.city, s.address, c.name AS classe,
      s.parent_name, s.parent_phone, s.parent_email, s.status, s.entry_year
      FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.school_id=$1 AND s.deleted_at IS NULL ORDER BY s.last_name`, [req.schoolId]);
    const cols = ['matricule', 'last_name', 'first_name', 'birth_date', 'gender', 'city', 'address', 'classe', 'parent_name', 'parent_phone', 'parent_email', 'status', 'entry_year'];
    const esc = (v) => (v == null ? '' : /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv = '﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="eleves.csv"');
    res.send(csv);
  }));
  sr.post('/import', allow(...ADMIN), express.text({ type: '*/*', limit: '5mb' }), h(async (req, res) => {
    const text = String(req.body || '').replace(/^﻿/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) fail(422, 'Fichier vide');
    const sep = lines[0].includes(';') ? ';' : ',';
    const head = lines[0].split(sep).map((x) => x.trim().toLowerCase());
    const idx = (n) => head.indexOf(n);
    let created = 0; const errors = [];
    const classes = await all(`SELECT id, name FROM classes WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL`, [req.schoolId, currentYear()]);
    for (let i = 1; i < lines.length; i++) {
      const c = lines[i].split(sep).map((x) => x.trim().replace(/^"|"$/g, ''));
      const get = (n) => (idx(n) >= 0 ? c[idx(n)] || null : null);
      const fn = get('first_name') || get('prenom'), ln = get('last_name') || get('nom');
      if (!fn || !ln) { errors.push(`Ligne ${i + 1} : nom/prénom manquant`); continue; }
      const cls = classes.find((x) => x.name === (get('classe') || get('class')));
      const row = await one(`INSERT INTO students (school_id, first_name, last_name, birth_date, gender, city, address, parent_name, parent_phone, parent_email, class_id, entry_year, matricule)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [req.schoolId, fn, ln, get('birth_date') || null, get('gender'), get('city'), get('address'), get('parent_name'), get('parent_phone'), get('parent_email'), cls ? cls.id : null, currentYear(), get('matricule')]);
      await q(`INSERT INTO enrollments (school_id, student_id, class_id, annee_scolaire, type) VALUES ($1,$2,$3,$4,'nouvelle')`, [req.schoolId, row.id, cls ? cls.id : null, currentYear()]);
      created++;
    }
    await audit(req, 'import', 'eleve', null, null, { created });
    res.json({ created, errors });
  }));

  sr.use('/', crud({
    entity: 'eleve', table: 'students',
    read: ['admin', 'director', 'teacher', 'accountant', 'parent', 'student'],
    fields: {
      first_name: { required: true, label: 'Prénom' }, last_name: { required: true, label: 'Nom' },
      birth_date: {}, gender: {}, city: {}, address: {}, parent_name: {}, parent_phone: {}, parent_email: {},
      medical_notes: {}, class_id: { type: 'int' }, status: { default: 'actif' }, matricule: {}, entry_year: {}, parent_user_id: { type: 'int' },
    },
    defaults: () => ({ entry_year: currentYear() }),
    list: async (req) => {
      const ids = await visibleStudentIds(req);
      const showMedical = req.user.role !== 'student';
      return all(`
        SELECT s.id, s.matricule, s.first_name, s.last_name, s.birth_date, s.gender, s.city, s.address, s.parent_name, s.parent_phone, s.parent_email,
          ${showMedical ? 's.medical_notes,' : ''} s.class_id, s.status, s.entry_year, s.parent_user_id, c.name AS class_name, c.level
        FROM students s LEFT JOIN classes c ON c.id=s.class_id
        WHERE s.school_id=$1 AND s.deleted_at IS NULL AND ($2::int[] IS NULL OR s.id = ANY($2))
          AND ($3::int IS NULL OR s.class_id=$3) AND ($4::text IS NULL OR s.status=$4)
        ORDER BY s.last_name, s.first_name`,
      [req.schoolId, ids, req.query.class_id ? +req.query.class_id : null, req.query.status || null]);
    },
    get: async (req, id) => {
      if (!(await canSeeStudent(req, id))) fail(403, 'Accès refusé');
      return one(`SELECT s.*, c.name AS class_name, c.level, u.email AS student_email, p.email AS parent_account
        FROM students s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN users u ON u.id=s.user_id LEFT JOIN users p ON p.id=s.parent_user_id
        WHERE s.id=$1 AND s.school_id=$2 AND s.deleted_at IS NULL`, [id, req.schoolId]);
    },
    validate: async (req, d, old) => {
      if (!old && !d.class_id && req.body.auto_assign) d.class_id = await autoClass(req, req.body.level, d.birth_date);
      if (d.class_id !== undefined && (!old || d.class_id !== old.class_id)) await checkCapacity(req, d.class_id, old && old.id);
      if (!old && !d.matricule) {
        const n = await one(`SELECT count(*)::int n FROM students WHERE school_id=$1`, [req.schoolId]);
        d.matricule = `${currentYear().slice(2, 4)}${String(req.schoolId).padStart(2, '0')}${String(n.n + 1).padStart(4, '0')}`;
      }
    },
    afterCreate: async (req, row) => {
      await q(`INSERT INTO enrollments (school_id, student_id, class_id, annee_scolaire, type) VALUES ($1,$2,$3,$4,'nouvelle')`, [req.schoolId, row.id, row.class_id, currentYear()]);
      if (req.body.create_parent_account && row.parent_email && !row.parent_user_id) {
        let p = await one(`SELECT id FROM users WHERE email=$1`, [row.parent_email.toLowerCase()]);
        if (!p) {
          const [fn, ...rest] = (row.parent_name || 'Parent').split(' ');
          p = await one(`INSERT INTO users (school_id, role, email, password_hash, first_name, last_name, phone) VALUES ($1,'parent',$2,$3,$4,$5,$6) RETURNING id`,
            [req.schoolId, row.parent_email.toLowerCase(), bcrypt.hashSync('Demo@2026', 10), fn, rest.join(' ') || row.last_name, row.parent_phone]);
        }
        await q(`UPDATE students SET parent_user_id=$1 WHERE id=$2`, [p.id, row.id]);
      }
    },
    beforeDelete: async (req, row) => {
      const n = await one(`SELECT (SELECT count(*) FROM payments WHERE student_id=$1 AND deleted_at IS NULL)::int p,
        (SELECT count(*) FROM grades WHERE student_id=$1)::int g`, [row.id]);
      return n.p || n.g ? `Ce dossier contient ${n.g} note(s) et ${n.p} paiement(s). La suppression est logique : l'historique est conservé. Confirmer ?` : null;
    },
    onForceDelete: async () => {},
  }));
  return sr;
})());

/* ---------------- Grille tarifaire ---------------- */
r.use('/fees', crud({
  entity: 'tarif', table: 'fee_grid',
  read: ['admin', 'director', 'accountant', 'parent'], write: ['admin', 'director', 'accountant'],
  fields: { label: { required: true, label: 'Libellé' }, category: {}, amount: { type: 'num', required: true, label: 'Montant' }, due_date: { required: true, label: 'Échéance' }, annee_scolaire: {} },
  defaults: () => ({ annee_scolaire: currentYear() }),
  list: (req) => all(`SELECT * FROM fee_grid WHERE school_id=$1 AND deleted_at IS NULL AND annee_scolaire=$2 ORDER BY due_date`, [req.schoolId, yearParam(req)]),
}));

/* ---------------- Dépenses ---------------- */
r.use('/expenses', crud({
  entity: 'depense', table: 'expenses',
  read: ['admin', 'director', 'accountant'], write: ['admin', 'director', 'accountant'],
  fields: { category: { required: true, label: 'Catégorie' }, label: {}, amount: { type: 'num', required: true, label: 'Montant' }, date: { required: true, label: 'Date' }, annee_scolaire: {} },
  defaults: () => ({ annee_scolaire: currentYear() }),
  list: (req) => all(`SELECT * FROM expenses WHERE school_id=$1 AND deleted_at IS NULL AND annee_scolaire=$2 ORDER BY date DESC`, [req.schoolId, yearParam(req)]),
}));

/* ---------------- Absences enseignants & remplacements ---------------- */
r.use('/teacher-absences', crud({
  entity: 'absence_enseignant', table: 'teacher_absences',
  read: ['admin', 'director'],
  fields: { teacher_id: { type: 'int', required: true, label: 'Enseignant' }, date: { required: true, label: 'Date' }, hours: { type: 'num', default: 4 }, reason: {}, replaced_by: { type: 'int' }, annee_scolaire: {} },
  defaults: () => ({ annee_scolaire: currentYear() }),
  validate: async (req, d) => { if (d.replaced_by && d.replaced_by === d.teacher_id) fail(422, 'Le remplaçant doit être différent'); },
  list: (req) => all(`SELECT a.*, t.first_name||' '||t.last_name AS teacher, rt.first_name||' '||rt.last_name AS replacement
    FROM teacher_absences a JOIN teachers t ON t.id=a.teacher_id LEFT JOIN teachers rt ON rt.id=a.replaced_by
    WHERE a.school_id=$1 AND a.deleted_at IS NULL AND a.annee_scolaire=$2 ORDER BY a.date DESC`, [req.schoolId, yearParam(req)]),
}));

/* ---------------- Événements du calendrier ---------------- */
r.use('/events', crud({
  entity: 'evenement', table: 'calendar_events',
  read: ['admin', 'director', 'teacher', 'accountant', 'parent', 'student'], write: ['admin', 'director', 'teacher'],
  fields: { title: { required: true, label: 'Titre' }, type: { required: true, label: 'Type' }, start_date: { required: true, label: 'Début' }, end_date: {}, class_id: { type: 'int' }, description: {}, annee_scolaire: {} },
  defaults: (req) => ({ annee_scolaire: currentYear(), created_by: req.user.id }),
  canEdit: async (req, row) => { if (req.user.role === 'teacher' && row.created_by !== req.user.id) fail(403, 'Vous ne pouvez modifier que vos événements'); },
}));

/* ---------------- Comptes utilisateurs ---------------- */
r.get('/users', allow(...ADMIN), h(async (req, res) => {
  res.json(await all(`SELECT u.id, u.role, u.email, u.first_name, u.last_name, u.phone, u.active, u.last_login, u.created_at,
      (SELECT string_agg(s.first_name, ', ') FROM students s WHERE s.parent_user_id=u.id AND s.deleted_at IS NULL) AS children
    FROM users u WHERE u.school_id=$1 AND u.deleted_at IS NULL AND ($2::text IS NULL OR u.role=$2) ORDER BY u.role, u.last_name`,
  [req.schoolId, req.query.role || null]));
}));
r.post('/users', allow(...ADMIN), h(async (req, res) => {
  const { role, email, first_name, last_name, phone, password } = req.body;
  if (!['admin', 'director', 'teacher', 'accountant', 'parent', 'student'].includes(role)) fail(422, 'Rôle invalide');
  if (!email || !first_name || !last_name) fail(422, 'E-mail, prénom et nom sont obligatoires');
  if (role === 'admin' && req.user.role !== 'admin' && req.user.role !== 'superadmin') fail(403, 'Seul un administrateur peut créer un administrateur');
  if (await one(`SELECT id FROM users WHERE email=$1`, [email.toLowerCase()])) fail(409, 'E-mail déjà utilisé');
  const u = await one(`INSERT INTO users (school_id, role, email, password_hash, first_name, last_name, phone) VALUES ($1,$2,$3,$4,$5,$6,$7)
    RETURNING id, role, email, first_name, last_name, phone, active`,
  [req.schoolId, role, email.toLowerCase(), bcrypt.hashSync(password || 'Demo@2026', 10), first_name, last_name, phone || null]);
  if (role === 'student' && req.body.student_id) await q(`UPDATE students SET user_id=$1 WHERE id=$2 AND school_id=$3`, [u.id, +req.body.student_id, req.schoolId]);
  if (role === 'parent' && req.body.student_id) await q(`UPDATE students SET parent_user_id=$1 WHERE id=$2 AND school_id=$3`, [u.id, +req.body.student_id, req.schoolId]);
  if (role === 'teacher' && req.body.teacher_id) await q(`UPDATE teachers SET user_id=$1 WHERE id=$2 AND school_id=$3`, [u.id, +req.body.teacher_id, req.schoolId]);
  await audit(req, 'create', 'compte', u.id, null, { role, email });
  res.status(201).json(u);
}));
r.put('/users/:id', allow(...ADMIN), h(async (req, res) => {
  const old = await one(`SELECT id, role, email, first_name, last_name, phone, active FROM users WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  const f = {};
  for (const k of ['first_name', 'last_name', 'phone', 'email']) if (req.body[k] !== undefined) f[k] = k === 'email' ? String(req.body[k]).toLowerCase() : req.body[k];
  if (req.body.active !== undefined) f.active = !!req.body.active;
  if (req.body.password) f.password_hash = bcrypt.hashSync(req.body.password, 10);
  const cols = Object.keys(f);
  if (cols.length) await q(`UPDATE users SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')} WHERE id=$${cols.length + 1}`, [...cols.map((c) => f[c]), old.id]);
  const { password_hash, ...shown } = f;
  await audit(req, 'update', 'compte', old.id, old, { ...shown, ...(password_hash ? { password: '***' } : {}) });
  res.json({ ok: true });
}));
r.delete('/users/:id', allow(...ADMIN), h(async (req, res) => {
  if (+req.params.id === req.user.id) fail(422, 'Vous ne pouvez pas supprimer votre propre compte');
  const old = await one(`SELECT id, email, role FROM users WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  await q(`UPDATE users SET deleted_at=now(), active=false WHERE id=$1`, [old.id]);
  await audit(req, 'delete', 'compte', old.id, old, null);
  res.json({ ok: true });
}));

/* ---------------- Journal d'audit ---------------- */
r.get('/audit', allow(...ADMIN), h(async (req, res) => {
  res.json(await all(`SELECT a.*, u.first_name||' '||u.last_name AS user_name, u.role FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
    WHERE a.school_id=$1 ORDER BY a.created_at DESC LIMIT 300`, [req.schoolId]));
}));

module.exports = r;
module.exports.LEVELS = LEVELS;
