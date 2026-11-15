const express = require('express');
const { crud } = require('../crud');
const { q, one, all, tx } = require('../db');
const { h, fail, audit, notify, currentYear } = require('../util');
const { allow } = require('../auth');
const { visibleClassIds, visibleStudentIds, canSeeStudent, teacherClassIds, yearParam } = require('../scope');
const { subjectAverages, generalAverages, mention } = require('../stats');
const pdf = require('../pdf');

const r = express.Router();
const TYPES = { controle: 'Contrôle', devoir_surveille: 'Devoir surveillé', examen: 'Examen trimestriel', oral: 'Oral', continu: 'Contrôle continu' };

async function ensureTeacherClass(req, classId) {
  if (req.user.role !== 'teacher') return;
  const cids = await teacherClassIds(req);
  if (!cids.includes(Number(classId))) fail(403, 'Cette classe ne vous est pas affectée');
}

/* Évaluations (contrôles, devoirs surveillés, examens, oraux) */
r.use('/evaluations', crud({
  entity: 'evaluation', table: 'evaluations',
  read: ['admin', 'director', 'teacher', 'parent', 'student'], write: ['admin', 'director', 'teacher'],
  fields: {
    class_id: { type: 'int', required: true, label: 'Classe' }, subject_id: { type: 'int', required: true, label: 'Matière' },
    teacher_id: { type: 'int' }, title: { required: true, label: 'Titre' }, type: { required: true, label: 'Type' },
    date: { required: true, label: 'Date' }, trimester: { type: 'int', required: true, label: 'Trimestre' },
    max_score: { type: 'num', default: 20 }, weight: { type: 'num', default: 1 }, annee_scolaire: {},
  },
  defaults: (req) => ({ annee_scolaire: currentYear(), ...(req.user.role === 'teacher' ? { teacher_id: req.teacherId } : {}) }),
  validate: async (req, d, old) => {
    await ensureTeacherClass(req, d.class_id || (old && old.class_id));
    if (d.type && !TYPES[d.type]) fail(422, 'Type invalide');
    if (d.max_score !== undefined && d.max_score <= 0) fail(422, 'Barème invalide');
  },
  canEdit: async (req, row) => ensureTeacherClass(req, row.class_id),
  list: async (req) => {
    const cids = await visibleClassIds(req);
    return all(`SELECT e.*, c.name AS class_name, s.name AS subject, s.color, t.first_name||' '||t.last_name AS teacher,
        (SELECT count(*) FROM grades g WHERE g.evaluation_id=e.id AND g.score IS NOT NULL)::int AS graded,
        (SELECT round(avg(g.score/e.max_score*20)::numeric,2) FROM grades g WHERE g.evaluation_id=e.id)::float AS average
      FROM evaluations e JOIN classes c ON c.id=e.class_id JOIN subjects s ON s.id=e.subject_id LEFT JOIN teachers t ON t.id=e.teacher_id
      WHERE e.school_id=$1 AND e.deleted_at IS NULL AND e.annee_scolaire=$2 AND ($3::int[] IS NULL OR e.class_id = ANY($3))
        AND ($4::int IS NULL OR e.class_id=$4) AND ($5::int IS NULL OR e.trimester=$5)
      ORDER BY e.date DESC`,
    [req.schoolId, yearParam(req), cids, req.query.class_id ? +req.query.class_id : null, req.query.trimester ? +req.query.trimester : null]);
  },
  beforeDelete: async (req, row) => {
    const n = await one(`SELECT count(*)::int n FROM grades WHERE evaluation_id=$1`, [row.id]);
    return n.n ? `${n.n} note(s) sont saisies pour cette évaluation. Confirmer la suppression ?` : null;
  },
  onForceDelete: async () => {},
}));

/* Feuille de notes d'une évaluation */
r.get('/evaluations/:id/grades', allow('admin', 'director', 'teacher'), h(async (req, res) => {
  const ev = await one(`SELECT e.*, c.name AS class_name, s.name AS subject FROM evaluations e JOIN classes c ON c.id=e.class_id JOIN subjects s ON s.id=e.subject_id
    WHERE e.id=$1 AND e.school_id=$2 AND e.deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!ev) fail(404, 'Introuvable');
  await ensureTeacherClass(req, ev.class_id);
  const rows = await all(`SELECT s.id AS student_id, s.first_name, s.last_name, g.id AS grade_id, g.score, g.comment
    FROM students s LEFT JOIN grades g ON g.student_id=s.id AND g.evaluation_id=$1
    WHERE s.class_id=$2 AND s.deleted_at IS NULL AND s.status='actif' ORDER BY s.last_name, s.first_name`, [ev.id, ev.class_id]);
  res.json({ evaluation: ev, rows });
}));

/* Saisie / modification groupée des notes (journalisée) */
r.put('/evaluations/:id/grades', allow('admin', 'director', 'teacher'), h(async (req, res) => {
  const ev = await one(`SELECT e.*, s.name AS subject FROM evaluations e JOIN subjects s ON s.id=e.subject_id WHERE e.id=$1 AND e.school_id=$2 AND e.deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!ev) fail(404, 'Introuvable');
  await ensureTeacherClass(req, ev.class_id);
  const items = Array.isArray(req.body.grades) ? req.body.grades : [];
  const newlyGraded = [];
  await tx(async (c) => {
    for (const it of items) {
      const score = it.score === '' || it.score == null ? null : parseFloat(String(it.score).replace(',', '.'));
      if (score != null && (Number.isNaN(score) || score < 0 || score > ev.max_score)) fail(422, `Note invalide (0 à ${ev.max_score})`);
      const old = (await c.query(`SELECT id, score, comment FROM grades WHERE evaluation_id=$1 AND student_id=$2`, [ev.id, +it.student_id])).rows[0];
      if (old) {
        if (old.score !== score || (old.comment || '') !== (it.comment || '')) {
          await c.query(`UPDATE grades SET score=$1, comment=$2 WHERE id=$3`, [score, it.comment || null, old.id]);
          await audit(req, 'update', 'note', old.id, { score: old.score, comment: old.comment, student_id: +it.student_id }, { score, comment: it.comment || null });
        }
      } else if (score != null) {
        const g = (await c.query(`INSERT INTO grades (school_id, evaluation_id, student_id, score, comment) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [req.schoolId, ev.id, +it.student_id, score, it.comment || null])).rows[0];
        await audit(req, 'create', 'note', g.id, null, { score, student_id: +it.student_id, evaluation_id: ev.id });
        newlyGraded.push(+it.student_id);
      }
    }
  });
  if (newlyGraded.length) {
    const fams = await all(`SELECT parent_user_id, user_id FROM students WHERE id = ANY($1)`, [newlyGraded]);
    await notify(req.schoolId, fams.flatMap((f) => [f.parent_user_id, f.user_id]), {
      type: 'note', title: `Nouvelle note : ${ev.subject}`, body: `${ev.title} — note publiée`, link: '/notes',
    });
  }
  res.json({ ok: true, created: newlyGraded.length });
}));

r.delete('/grades/:id', allow('admin', 'director', 'teacher'), h(async (req, res) => {
  const g = await one(`SELECT g.*, e.class_id FROM grades g JOIN evaluations e ON e.id=g.evaluation_id WHERE g.id=$1 AND g.school_id=$2`, [+req.params.id, req.schoolId]);
  if (!g) fail(404, 'Introuvable');
  await ensureTeacherClass(req, g.class_id);
  await q(`DELETE FROM grades WHERE id=$1`, [g.id]);
  await audit(req, 'delete', 'note', g.id, g, null);
  res.json({ ok: true });
}));

/* Moyennes de classe (par matière + générale + rang) */
r.get('/averages', allow('admin', 'director', 'teacher'), h(async (req, res) => {
  const classId = +req.query.class_id; const tri = req.query.trimester ? +req.query.trimester : null;
  if (!classId) fail(422, 'class_id requis');
  await ensureTeacherClass(req, classId);
  const year = yearParam(req);
  const [subs, gens, students, subjects] = await Promise.all([
    subjectAverages(req.schoolId, year, { classId, trimester: tri }),
    generalAverages(req.schoolId, year, { classId, trimester: tri }),
    all(`SELECT id, first_name, last_name FROM students WHERE class_id=$1 AND deleted_at IS NULL ORDER BY last_name`, [classId]),
    all(`SELECT DISTINCT sb.id, sb.name, sb.coefficient FROM subjects sb JOIN evaluations e ON e.subject_id=sb.id WHERE e.class_id=$1 AND e.deleted_at IS NULL ORDER BY sb.coefficient DESC, sb.name`, [classId]),
  ]);
  res.json({ students, subjects, subjectAverages: subs, general: gens });
}));

/* Relevé de notes d'un élève (parent / élève / staff) */
r.get('/students/:id/report', h(async (req, res) => {
  const sid = +req.params.id;
  if (!(await canSeeStudent(req, sid))) fail(403, 'Accès refusé');
  const year = yearParam(req);
  const [grades, subs, gens] = await Promise.all([
    all(`SELECT g.id, g.score, g.comment, e.title, e.type, e.date, e.trimester, e.max_score, e.weight, sb.name AS subject, sb.id AS subject_id, sb.coefficient, sb.color
      FROM grades g JOIN evaluations e ON e.id=g.evaluation_id JOIN subjects sb ON sb.id=e.subject_id
      WHERE g.student_id=$1 AND e.annee_scolaire=$2 AND e.deleted_at IS NULL ORDER BY e.date DESC`, [sid, year]),
    subjectAverages(req.schoolId, year, { studentIds: [sid] }),
    generalAverages(req.schoolId, year, {}),
  ]);
  res.json({ grades, subjectAverages: subs, general: gens.filter((g) => g.student_id === sid) });
}));

/* Bulletin PDF */
r.get('/bulletin/:studentId/:trimester', h(async (req, res) => {
  const sid = +req.params.studentId; const tri = +req.params.trimester;
  if (!(await canSeeStudent(req, sid))) fail(403, 'Accès refusé');
  const year = yearParam(req);
  const student = await one(`SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=$1`, [sid]);
  const en = await one(`SELECT class_id FROM enrollments WHERE student_id=$1 AND annee_scolaire=$2`, [sid, year]);
  const classId = en ? en.class_id : student.class_id;
  if (en) { const c = await one(`SELECT name FROM classes WHERE id=$1`, [classId]); if (c) student.class_name = c.name; }
  const school = await one(`SELECT * FROM schools WHERE id=$1`, [req.schoolId]);
  const [mine, cls, gens, subjects, abs] = await Promise.all([
    subjectAverages(req.schoolId, year, { studentIds: [sid], trimester: tri }),
    subjectAverages(req.schoolId, year, { classId, trimester: tri }),
    generalAverages(req.schoolId, year, { classId, trimester: tri }),
    all(`SELECT DISTINCT sb.id, sb.name, sb.coefficient FROM subjects sb JOIN evaluations e ON e.subject_id=sb.id
      WHERE e.class_id=$1 AND e.trimester=$2 AND e.deleted_at IS NULL ORDER BY sb.coefficient DESC, sb.name`, [classId, tri]),
    one(`SELECT count(*) FILTER (WHERE type='absence')::int total, count(*) FILTER (WHERE type='absence' AND NOT justified)::int unjustified,
      count(*) FILTER (WHERE type='retard')::int late FROM absences WHERE student_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL`, [sid, year]),
  ]);
  const me = gens.find((g) => g.student_id === sid);
  const classAvg = gens.length ? gens.reduce((a, g) => a + g.avg, 0) / gens.length : null;
  pdf.bulletin(res, {
    school, student, year, trimester: tri,
    subjects: subjects.map((s) => {
      const m = mine.find((x) => x.subject_id === s.id);
      const all_ = cls.filter((x) => x.subject_id === s.id);
      return { ...s, avg: m ? m.avg : null, class_avg: all_.length ? all_.reduce((a, x) => a + x.avg, 0) / all_.length : null };
    }),
    general: me ? me.avg : null, rank: me ? me.rank : null, classSize: me ? me.class_size : gens.length, classAvg,
    absences: abs, appreciation: mention(me ? me.avg : null),
  });
}));

module.exports = r;
module.exports.TYPES = TYPES;
