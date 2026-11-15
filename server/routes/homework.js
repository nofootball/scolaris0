const express = require('express');
const multer = require('multer');
const { q, one, all, tx } = require('../db');
const { h, fail, audit, notify, currentYear } = require('../util');
const { allow } = require('../auth');
const { visibleClassIds, teacherClassIds, parentStudentIds, canSeeStudent, yearParam } = require('../scope');

const r = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 6 } });
const ALLOWED = /^(application\/pdf|image\/(png|jpe?g|gif|webp)|text\/plain|application\/(msword|vnd\.openxmlformats-officedocument\..+|vnd\.oasis\.opendocument\..+|zip))$/;

async function saveFiles(req, files) {
  const ids = [];
  for (const f of files || []) {
    if (!ALLOWED.test(f.mimetype)) fail(422, `Type de fichier non autorisé : ${f.originalname}`);
    const row = await one(`INSERT INTO files (school_id, filename, mime, size, data, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [req.schoolId, Buffer.from(f.originalname, 'latin1').toString('utf8'), f.mimetype, f.size, f.buffer, req.user.id]);
    ids.push(row.id);
  }
  return ids;
}

async function loadHomework(req, id) {
  const hw = await one(`SELECT hw.*, c.name AS class_name, s.name AS subject, s.color, t.first_name||' '||t.last_name AS teacher, t.user_id AS teacher_user_id
    FROM homeworks hw JOIN classes c ON c.id=hw.class_id JOIN subjects s ON s.id=hw.subject_id LEFT JOIN teachers t ON t.id=hw.teacher_id
    WHERE hw.id=$1 AND hw.school_id=$2 AND hw.deleted_at IS NULL`, [id, req.schoolId]);
  if (!hw) fail(404, 'Devoir introuvable');
  const cids = await visibleClassIds(req);
  if (cids && !cids.includes(hw.class_id)) fail(403, 'Accès refusé');
  return hw;
}
const fileList = (table, key, id) => all(`SELECT f.id, f.filename, f.mime, f.size FROM ${table} x JOIN files f ON f.id=x.file_id WHERE x.${key}=$1`, [id]);

/* Liste des devoirs selon le rôle */
r.get('/', h(async (req, res) => {
  const cids = await visibleClassIds(req);
  const role = req.user.role;
  let sid = null;
  if (role === 'student') sid = req.studentId;
  if (role === 'parent' && req.query.student_id) {
    if (!(await parentStudentIds(req)).includes(+req.query.student_id)) fail(403, 'Accès refusé');
    sid = +req.query.student_id;
  }
  const rows = await all(`SELECT hw.id, hw.title, hw.description, hw.due_date, hw.max_score, hw.class_id, hw.subject_id, hw.teacher_id, hw.created_at, hw.correction_file_id,
      c.name AS class_name, s.name AS subject, s.color, t.first_name||' '||t.last_name AS teacher,
      (SELECT count(*) FROM submissions su WHERE su.homework_id=hw.id)::int AS submission_count,
      (SELECT count(*) FROM students st WHERE st.class_id=hw.class_id AND st.deleted_at IS NULL AND st.status='actif')::int AS class_size,
      (SELECT count(*) FROM homework_files hf WHERE hf.homework_id=hw.id)::int AS file_count
      ${sid ? `, su.id AS submission_id, su.submitted_at, su.score, su.comment AS teacher_comment, su.graded_at,
        EXISTS (SELECT 1 FROM homework_views v WHERE v.homework_id=hw.id AND v.student_id=$5) AS seen` : ''}
    FROM homeworks hw JOIN classes c ON c.id=hw.class_id JOIN subjects s ON s.id=hw.subject_id LEFT JOIN teachers t ON t.id=hw.teacher_id
    ${sid ? 'LEFT JOIN submissions su ON su.homework_id=hw.id AND su.student_id=$5' : ''}
    WHERE hw.school_id=$1 AND hw.deleted_at IS NULL AND hw.annee_scolaire=$2 AND ($3::int[] IS NULL OR hw.class_id = ANY($3))
      AND ($4::int IS NULL OR hw.class_id=$4) ${sid ? 'AND hw.class_id=(SELECT class_id FROM students WHERE id=$5)' : ''}
    ORDER BY hw.due_date DESC`,
  [req.schoolId, yearParam(req), cids, req.query.class_id ? +req.query.class_id : null, ...(sid ? [sid] : [])]);
  res.json(rows);
}));

r.get('/:id', h(async (req, res) => {
  const hw = await loadHomework(req, +req.params.id);
  hw.files = await fileList('homework_files', 'homework_id', hw.id);
  const afterDue = new Date(hw.due_date) < new Date();
  if (hw.correction_file_id) {
    const canSeeCorrection = ['teacher', 'admin', 'director', 'superadmin'].includes(req.user.role) || afterDue;
    hw.correction = canSeeCorrection ? await one(`SELECT id, filename, mime FROM files WHERE id=$1`, [hw.correction_file_id]) : { hidden: true };
  }
  if (req.user.role === 'student' || req.user.role === 'parent') {
    const sid = req.user.role === 'student' ? req.studentId : +req.query.student_id;
    if (sid && (await canSeeStudent(req, sid))) {
      const sub = await one(`SELECT * FROM submissions WHERE homework_id=$1 AND student_id=$2`, [hw.id, sid]);
      if (sub) sub.files = await fileList('submission_files', 'submission_id', sub.id);
      // la note n'est visible qu'une fois la correction publiée (ou note attribuée)
      hw.submission = sub;
    }
  }
  res.json(hw);
}));

/* Création par l'enseignant (avec pièces jointes) */
r.post('/', allow('teacher', 'admin', 'director'), upload.array('files', 6), h(async (req, res) => {
  const { class_id, subject_id, title, description, due_date, max_score } = req.body;
  if (!class_id || !subject_id || !title || !due_date) fail(422, 'Classe, matière, titre et date de remise sont obligatoires');
  if (req.user.role === 'teacher' && !(await teacherClassIds(req)).includes(+class_id)) fail(403, 'Classe non affectée');
  const fileIds = await saveFiles(req, req.files);
  const hw = await one(`INSERT INTO homeworks (school_id, class_id, subject_id, teacher_id, title, description, due_date, max_score, annee_scolaire)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
  [req.schoolId, +class_id, +subject_id, req.user.role === 'teacher' ? req.teacherId : (req.body.teacher_id || null), title, description || null, due_date, max_score || 20, currentYear()]);
  for (const f of fileIds) await q(`INSERT INTO homework_files VALUES ($1,$2)`, [hw.id, f]);
  await audit(req, 'create', 'devoir', hw.id, null, { title, class_id, due_date });
  const fam = await all(`SELECT user_id, parent_user_id FROM students WHERE class_id=$1 AND deleted_at IS NULL AND status='actif'`, [+class_id]);
  await notify(req.schoolId, fam.flatMap((f) => [f.user_id, f.parent_user_id]), {
    type: 'devoir', title: `Nouveau devoir : ${title}`, body: `À rendre le ${new Date(due_date).toLocaleDateString('fr-FR')}`, link: `/devoirs/${hw.id}`, channels: ['in_app', 'push'],
  });
  res.status(201).json(hw);
}));

async function ownHomework(req, hw) {
  if (req.user.role === 'teacher' && hw.teacher_id !== req.teacherId) fail(403, 'Ce devoir ne vous appartient pas');
}

r.put('/:id', allow('teacher', 'admin', 'director'), upload.array('files', 6), h(async (req, res) => {
  const old = await loadHomework(req, +req.params.id);
  await ownHomework(req, old);
  const f = {
    title: req.body.title || old.title, description: req.body.description ?? old.description,
    due_date: req.body.due_date || old.due_date, max_score: req.body.max_score || old.max_score,
  };
  const row = await one(`UPDATE homeworks SET title=$1, description=$2, due_date=$3, max_score=$4 WHERE id=$5 RETURNING *`, [f.title, f.description, f.due_date, f.max_score, old.id]);
  const fileIds = await saveFiles(req, req.files);
  for (const id of fileIds) await q(`INSERT INTO homework_files VALUES ($1,$2)`, [old.id, id]);
  if (req.body.remove_files) {
    const rm = String(req.body.remove_files).split(',').map(Number).filter(Boolean);
    await q(`DELETE FROM homework_files WHERE homework_id=$1 AND file_id = ANY($2)`, [old.id, rm]);
  }
  await audit(req, 'update', 'devoir', old.id, { title: old.title, description: old.description, due_date: old.due_date }, f);
  res.json(row);
}));

r.delete('/:id', allow('teacher', 'admin', 'director'), h(async (req, res) => {
  const hw = await loadHomework(req, +req.params.id);
  await ownHomework(req, hw);
  const n = await one(`SELECT count(*)::int n FROM submissions WHERE homework_id=$1`, [hw.id]);
  if (n.n && req.query.force !== 'true') return res.status(409).json({ error: `${n.n} élève(s) ont déjà déposé leur travail. Confirmer la suppression ?`, canForce: true });
  await q(`UPDATE homeworks SET deleted_at=now() WHERE id=$1`, [hw.id]);
  await audit(req, 'delete', 'devoir', hw.id, { title: hw.title, submissions: n.n }, null);
  res.json({ ok: true });
}));

/* Correction (visible après la date de remise) */
r.post('/:id/correction', allow('teacher', 'admin', 'director'), upload.single('file'), h(async (req, res) => {
  const hw = await loadHomework(req, +req.params.id);
  await ownHomework(req, hw);
  if (!req.file) fail(422, 'Fichier requis');
  const [fid] = await saveFiles(req, [req.file]);
  await q(`UPDATE homeworks SET correction_file_id=$1 WHERE id=$2`, [fid, hw.id]);
  await audit(req, 'update', 'devoir', hw.id, { correction_file_id: hw.correction_file_id }, { correction_file_id: fid });
  const fam = await all(`SELECT user_id, parent_user_id FROM students WHERE class_id=$1 AND deleted_at IS NULL`, [hw.class_id]);
  await notify(req.schoolId, fam.flatMap((f) => [f.user_id, f.parent_user_id]), {
    type: 'correction', title: `Correction publiée : ${hw.title}`, body: 'Disponible après la date de remise', link: `/devoirs/${hw.id}`,
  });
  res.json({ ok: true, file_id: fid });
}));

/* Dépôts : vue enseignant */
r.get('/:id/submissions', allow('teacher', 'admin', 'director'), h(async (req, res) => {
  const hw = await loadHomework(req, +req.params.id);
  const rows = await all(`SELECT st.id AS student_id, st.first_name, st.last_name, su.id, su.submitted_at, su.note, su.score, su.comment, su.graded_at,
      CASE WHEN su.id IS NULL THEN (CASE WHEN now() > $2 THEN 'non_rendu' ELSE 'en_attente' END)
           WHEN su.graded_at IS NOT NULL THEN 'note'
           WHEN su.submitted_at > $2 THEN 'en_retard' ELSE 'rendu' END AS status
    FROM students st LEFT JOIN submissions su ON su.student_id=st.id AND su.homework_id=$1
    WHERE st.class_id=$3 AND st.deleted_at IS NULL AND st.status='actif' ORDER BY st.last_name`, [hw.id, hw.due_date, hw.class_id]);
  for (const r_ of rows) if (r_.id) r_.files = await fileList('submission_files', 'submission_id', r_.id);
  res.json({ homework: hw, rows });
}));

/* Dépôt / remplacement par l'élève (avant la date de remise) */
r.post('/:id/submit', allow('student'), upload.array('files', 6), h(async (req, res) => {
  const hw = await loadHomework(req, +req.params.id);
  if (new Date(hw.due_date) < new Date()) fail(422, 'La date de remise est dépassée : le dépôt est clos.');
  if (!req.files || !req.files.length) fail(422, 'Ajoutez au moins un fichier');
  const existing = await one(`SELECT * FROM submissions WHERE homework_id=$1 AND student_id=$2`, [hw.id, req.studentId]);
  if (existing && existing.graded_at) fail(422, 'Ce travail a déjà été noté');
  const fileIds = await saveFiles(req, req.files);
  const sub = await tx(async (c) => {
    let s;
    if (existing) {
      await c.query(`DELETE FROM submission_files WHERE submission_id=$1`, [existing.id]);
      s = (await c.query(`UPDATE submissions SET submitted_at=now(), note=$1 WHERE id=$2 RETURNING *`, [req.body.note || null, existing.id])).rows[0];
    } else {
      s = (await c.query(`INSERT INTO submissions (school_id, homework_id, student_id, note) VALUES ($1,$2,$3,$4) RETURNING *`, [req.schoolId, hw.id, req.studentId, req.body.note || null])).rows[0];
    }
    for (const f of fileIds) await c.query(`INSERT INTO submission_files VALUES ($1,$2)`, [s.id, f]);
    return s;
  });
  await audit(req, existing ? 'update' : 'create', 'depot', sub.id, null, { homework_id: hw.id, files: fileIds.length });
  const st = await one(`SELECT first_name, last_name FROM students WHERE id=$1`, [req.studentId]);
  await notify(req.schoolId, hw.teacher_user_id, { type: 'depot', title: `Travail déposé : ${hw.title}`, body: `${st.first_name} ${st.last_name}`, link: `/devoirs/${hw.id}` });
  res.json(sub);
}));

/* Notation d'un dépôt */
r.put('/:id/submissions/:sid', allow('teacher', 'admin', 'director'), h(async (req, res) => {
  const hw = await loadHomework(req, +req.params.id);
  await ownHomework(req, hw);
  const sub = await one(`SELECT * FROM submissions WHERE id=$1 AND homework_id=$2`, [+req.params.sid, hw.id]);
  if (!sub) fail(404, 'Dépôt introuvable');
  const score = req.body.score === '' || req.body.score == null ? null : parseFloat(String(req.body.score).replace(',', '.'));
  if (score != null && (score < 0 || score > hw.max_score)) fail(422, `Note entre 0 et ${hw.max_score}`);
  const row = await one(`UPDATE submissions SET score=$1, comment=$2, graded_at=now() WHERE id=$3 RETURNING *`, [score, req.body.comment || null, sub.id]);
  await audit(req, 'update', 'depot', sub.id, { score: sub.score, comment: sub.comment }, { score, comment: req.body.comment });
  const st = await one(`SELECT user_id, parent_user_id FROM students WHERE id=$1`, [sub.student_id]);
  await notify(req.schoolId, [st.user_id, st.parent_user_id], { type: 'note_devoir', title: `Devoir noté : ${hw.title}`, body: score != null ? `Note : ${score}/${hw.max_score}` : 'Commentaire ajouté', link: `/devoirs/${hw.id}` });
  res.json(row);
}));

/* Marquage « vu » par le parent */
r.post('/:id/seen', allow('parent'), h(async (req, res) => {
  const hw = await loadHomework(req, +req.params.id);
  const sid = +req.body.student_id;
  if (!(await parentStudentIds(req)).includes(sid)) fail(403, 'Accès refusé');
  await q(`INSERT INTO homework_views (homework_id, user_id, student_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [hw.id, req.user.id, sid]);
  res.json({ ok: true });
}));

module.exports = r;
module.exports.saveFiles = saveFiles;
module.exports.upload = upload;
