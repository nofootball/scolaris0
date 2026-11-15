const express = require('express');
const { q, one, all } = require('../db');
const { h, fail, audit, currentYear } = require('../util');
const { allow } = require('../auth');
const { visibleClassIds, yearParam } = require('../scope');

const r = express.Router();

const SELECT = `SELECT s.*, to_char(s.start_time,'HH24:MI') AS start, to_char(s.end_time,'HH24:MI') AS "end",
  c.name AS class_name, sb.name AS subject, sb.color, t.first_name||' '||t.last_name AS teacher, ro.name AS room
  FROM timetable_slots s JOIN classes c ON c.id=s.class_id JOIN subjects sb ON sb.id=s.subject_id
  LEFT JOIN teachers t ON t.id=s.teacher_id LEFT JOIN rooms ro ON ro.id=s.room_id`;

r.get('/', h(async (req, res) => {
  const cids = await visibleClassIds(req);
  const { class_id, teacher_id, room_id } = req.query;
  let teacherFilter = teacher_id ? +teacher_id : null;
  // un enseignant voit son propre emploi du temps par défaut
  if (req.user.role === 'teacher' && !class_id) teacherFilter = req.teacherId;
  res.json(await all(`${SELECT}
    WHERE s.school_id=$1 AND s.deleted_at IS NULL AND s.annee_scolaire=$2
      AND ($3::int[] IS NULL OR s.class_id = ANY($3) OR s.teacher_id=$7)
      AND ($4::int IS NULL OR s.class_id=$4) AND ($5::int IS NULL OR s.teacher_id=$5) AND ($6::int IS NULL OR s.room_id=$6)
    ORDER BY s.day, s.start_time`,
  [req.schoolId, yearParam(req), cids, class_id ? +class_id : null, teacherFilter, room_id ? +room_id : null, req.teacherId || null]));
}));

// Détection des conflits : enseignant, salle ou classe déjà occupés sur le créneau
async function conflicts(req, d, excludeId) {
  return all(`${SELECT}
    WHERE s.school_id=$1 AND s.deleted_at IS NULL AND s.annee_scolaire=$2 AND s.day=$3
      AND s.start_time < $5::time AND s.end_time > $4::time AND s.id <> $9
      AND ((s.teacher_id IS NOT NULL AND s.teacher_id=$6) OR (s.room_id IS NOT NULL AND s.room_id=$7) OR s.class_id=$8)`,
  [req.schoolId, d.annee_scolaire, d.day, d.start_time, d.end_time, d.teacher_id || null, d.room_id || null, d.class_id, excludeId || 0]);
}

function parse(body, old = {}) {
  const d = {
    class_id: body.class_id !== undefined ? +body.class_id : old.class_id,
    subject_id: body.subject_id !== undefined ? +body.subject_id : old.subject_id,
    teacher_id: body.teacher_id !== undefined ? (body.teacher_id ? +body.teacher_id : null) : old.teacher_id,
    room_id: body.room_id !== undefined ? (body.room_id ? +body.room_id : null) : old.room_id,
    day: body.day !== undefined ? +body.day : old.day,
    start_time: body.start_time || old.start,
    end_time: body.end_time || old.end,
    annee_scolaire: old.annee_scolaire || currentYear(),
  };
  if (!d.class_id || !d.subject_id || !d.day || !d.start_time || !d.end_time) fail(422, 'Classe, matière, jour et horaires sont obligatoires');
  if (d.start_time >= d.end_time) fail(422, "L'heure de fin doit être après l'heure de début");
  return d;
}

function conflictMessage(list, d) {
  return list.map((c) => {
    const why = [];
    if (d.teacher_id && c.teacher_id === d.teacher_id) why.push(`l'enseignant ${c.teacher}`);
    if (d.room_id && c.room_id === d.room_id) why.push(`la salle ${c.room}`);
    if (c.class_id === d.class_id) why.push(`la classe ${c.class_name}`);
    return `${why.join(', ')} déjà occupé(e) (${c.subject}, ${c.class_name}, ${c.start}–${c.end})`;
  }).join(' ; ');
}

r.post('/', allow('admin', 'director'), h(async (req, res) => {
  const d = parse(req.body);
  const c = await conflicts(req, d);
  if (c.length) return res.status(409).json({ error: 'Conflit d\'horaire : ' + conflictMessage(c, d), conflicts: c });
  const row = await one(`INSERT INTO timetable_slots (school_id, class_id, subject_id, teacher_id, room_id, day, start_time, end_time, annee_scolaire)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
  [req.schoolId, d.class_id, d.subject_id, d.teacher_id, d.room_id, d.day, d.start_time, d.end_time, d.annee_scolaire]);
  await audit(req, 'create', 'creneau', row.id, null, d);
  res.status(201).json(row);
}));

r.put('/:id', allow('admin', 'director'), h(async (req, res) => {
  const old = await one(`SELECT *, to_char(start_time,'HH24:MI') AS start, to_char(end_time,'HH24:MI') AS "end" FROM timetable_slots WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  const d = parse(req.body, old);
  const c = await conflicts(req, d, old.id);
  if (c.length) return res.status(409).json({ error: 'Conflit d\'horaire : ' + conflictMessage(c, d), conflicts: c });
  const row = await one(`UPDATE timetable_slots SET class_id=$1, subject_id=$2, teacher_id=$3, room_id=$4, day=$5, start_time=$6, end_time=$7 WHERE id=$8 RETURNING *`,
    [d.class_id, d.subject_id, d.teacher_id, d.room_id, d.day, d.start_time, d.end_time, old.id]);
  await audit(req, 'update', 'creneau', old.id, { day: old.day, start: old.start, end: old.end, teacher_id: old.teacher_id, room_id: old.room_id }, d);
  res.json(row);
}));

r.delete('/:id', allow('admin', 'director'), h(async (req, res) => {
  const old = await one(`SELECT * FROM timetable_slots WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  await q(`UPDATE timetable_slots SET deleted_at=now() WHERE id=$1`, [old.id]);
  await audit(req, 'delete', 'creneau', old.id, old, null);
  res.json({ ok: true });
}));

module.exports = r;
module.exports.conflictsQuery = conflicts;
