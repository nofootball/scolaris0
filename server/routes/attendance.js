const express = require('express');
const { q, one, all, tx } = require('../db');
const { h, fail, audit, notify, currentYear } = require('../util');
const { allow } = require('../auth');
const { visibleStudentIds, teacherClassIds, canSeeStudent, yearParam } = require('../scope');

const r = express.Router();

r.get('/', h(async (req, res) => {
  const ids = await visibleStudentIds(req);
  res.json(await all(`SELECT a.*, s.first_name, s.last_name, c.name AS class_name
    FROM absences a JOIN students s ON s.id=a.student_id LEFT JOIN classes c ON c.id=a.class_id
    WHERE a.school_id=$1 AND a.deleted_at IS NULL AND a.annee_scolaire=$2 AND ($3::int[] IS NULL OR a.student_id = ANY($3))
      AND ($4::int IS NULL OR a.class_id=$4) AND ($5::int IS NULL OR a.student_id=$5)
    ORDER BY a.date DESC, s.last_name LIMIT 1000`,
  [req.schoolId, yearParam(req), ids, req.query.class_id ? +req.query.class_id : null, req.query.student_id ? +req.query.student_id : null]));
}));

// Appel : enregistrement groupé pour une classe et une date
r.post('/roll-call', allow('admin', 'director', 'teacher'), h(async (req, res) => {
  const { class_id, date, period = 'Journée', entries = [] } = req.body;
  if (!class_id || !date) fail(422, 'Classe et date requises');
  if (req.user.role === 'teacher' && !(await teacherClassIds(req)).includes(+class_id)) fail(403, 'Classe non affectée');
  let created = 0;
  const notified = [];
  await tx(async (c) => {
    for (const e of entries) {
      if (!['absence', 'retard'].includes(e.type)) continue;
      const exists = (await c.query(`SELECT id FROM absences WHERE student_id=$1 AND date=$2 AND period=$3 AND deleted_at IS NULL`, [+e.student_id, date, period])).rows[0];
      if (exists) continue;
      await c.query(`INSERT INTO absences (school_id, student_id, class_id, date, period, type, minutes, annee_scolaire, recorded_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [req.schoolId, +e.student_id, +class_id, date, period, e.type, e.minutes || null, currentYear(), req.user.id]);
      created++; notified.push({ id: +e.student_id, type: e.type });
    }
  });
  for (const n of notified) {
    const s = await one(`SELECT parent_user_id, first_name FROM students WHERE id=$1`, [n.id]);
    await notify(req.schoolId, s.parent_user_id, {
      type: 'absence', title: n.type === 'absence' ? `Absence de ${s.first_name}` : `Retard de ${s.first_name}`,
      body: `${date} — ${period}. Vous pouvez justifier depuis l'espace Absences.`, link: '/absences', channels: ['in_app', 'email'],
    });
  }
  await audit(req, 'create', 'appel', +class_id, null, { date, period, created });
  res.json({ created });
}));

r.post('/', allow('admin', 'director', 'teacher'), h(async (req, res) => {
  const { student_id, date, period = 'Journée', type = 'absence', minutes, justified, justification } = req.body;
  if (!student_id || !date) fail(422, 'Élève et date requis');
  if (!(await canSeeStudent(req, +student_id))) fail(403, 'Accès refusé');
  const s = await one(`SELECT class_id, parent_user_id, first_name FROM students WHERE id=$1`, [+student_id]);
  const row = await one(`INSERT INTO absences (school_id, student_id, class_id, date, period, type, minutes, justified, justification, annee_scolaire, recorded_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
  [req.schoolId, +student_id, s.class_id, date, period, type, minutes || null, !!justified, justification || null, currentYear(), req.user.id]);
  await audit(req, 'create', 'absence', row.id, null, row);
  await notify(req.schoolId, s.parent_user_id, { type: 'absence', title: `${type === 'retard' ? 'Retard' : 'Absence'} de ${s.first_name}`, body: `${date} — ${period}`, link: '/absences' });
  res.status(201).json(row);
}));

r.put('/:id', h(async (req, res) => {
  const old = await one(`SELECT * FROM absences WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  const role = req.user.role;
  if (!(await canSeeStudent(req, old.student_id))) fail(403, 'Accès refusé');
  let row;
  if (role === 'parent') {
    // le parent peut uniquement justifier
    if (!req.body.justification) fail(422, 'Saisissez un motif de justification');
    row = await one(`UPDATE absences SET justified=true, justification=$1, justified_at=now() WHERE id=$2 RETURNING *`, [req.body.justification, old.id]);
    const admins = await all(`SELECT id FROM users WHERE school_id=$1 AND role IN ('admin','director') AND active`, [req.schoolId]);
    await notify(req.schoolId, admins.map((a) => a.id), { type: 'absence', title: 'Justificatif d\'absence reçu', body: req.body.justification, link: '/absences' });
  } else if (['admin', 'director', 'teacher', 'superadmin'].includes(role)) {
    const f = { date: req.body.date ?? old.date, period: req.body.period ?? old.period, type: req.body.type ?? old.type,
      justified: req.body.justified !== undefined ? !!req.body.justified : old.justified, justification: req.body.justification ?? old.justification, minutes: req.body.minutes ?? old.minutes };
    row = await one(`UPDATE absences SET date=$1, period=$2, type=$3, justified=$4, justification=$5, minutes=$6 WHERE id=$7 RETURNING *`,
      [f.date, f.period, f.type, f.justified, f.justification, f.minutes || null, old.id]);
  } else fail(403, 'Accès refusé');
  await audit(req, 'update', 'absence', old.id, { justified: old.justified, justification: old.justification, type: old.type, date: old.date },
    { justified: row.justified, justification: row.justification, type: row.type, date: row.date });
  res.json(row);
}));

r.delete('/:id', allow('admin', 'director', 'teacher'), h(async (req, res) => {
  const old = await one(`SELECT * FROM absences WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  await q(`UPDATE absences SET deleted_at=now() WHERE id=$1`, [old.id]);
  await audit(req, 'delete', 'absence', old.id, old, null);
  res.json({ ok: true });
}));

module.exports = r;
