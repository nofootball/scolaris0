// Périmètre de données selon le rôle (RBAC au niveau des lignes)
const { all, one } = require('./db');
const { currentYear } = require('./util');

async function teacherClassIds(req) {
  if (req._tcids) return req._tcids;
  const rows = await all(
    `SELECT DISTINCT class_id FROM (
       SELECT class_id FROM teacher_assignments WHERE teacher_id=$1 AND deleted_at IS NULL
       UNION SELECT class_id FROM timetable_slots WHERE teacher_id=$1 AND deleted_at IS NULL
       UNION SELECT id FROM classes WHERE homeroom_teacher_id=$1 AND deleted_at IS NULL) x`, [req.teacherId]);
  req._tcids = rows.map((r) => r.class_id);
  return req._tcids;
}

async function parentStudentIds(req) {
  const rows = await all(`SELECT id FROM students WHERE parent_user_id=$1 AND deleted_at IS NULL`, [req.user.id]);
  return rows.map((r) => r.id);
}

// Renvoie la liste des student_id visibles, ou null = tous (staff)
async function visibleStudentIds(req) {
  const role = req.user.role;
  if (['superadmin', 'admin', 'director', 'accountant'].includes(role)) return null;
  if (role === 'parent') return parentStudentIds(req);
  if (role === 'student') return [req.studentId];
  if (role === 'teacher') {
    const cids = await teacherClassIds(req);
    const rows = await all(`SELECT id FROM students WHERE class_id = ANY($1) AND deleted_at IS NULL`, [cids]);
    return rows.map((r) => r.id);
  }
  return [];
}

async function canSeeStudent(req, studentId) {
  const ids = await visibleStudentIds(req);
  if (ids === null) {
    const s = await one(`SELECT id FROM students WHERE id=$1 AND school_id=$2`, [studentId, req.schoolId]);
    return !!s;
  }
  return ids.includes(Number(studentId));
}

// Classes visibles (pour emploi du temps / devoirs / calendrier)
async function visibleClassIds(req) {
  const role = req.user.role;
  if (['superadmin', 'admin', 'director', 'accountant'].includes(role)) return null;
  if (role === 'teacher') return teacherClassIds(req);
  if (role === 'student') return [req.studentClassId];
  if (role === 'parent') {
    const rows = await all(`SELECT DISTINCT class_id FROM students WHERE parent_user_id=$1 AND class_id IS NOT NULL AND deleted_at IS NULL`, [req.user.id]);
    return rows.map((r) => r.class_id);
  }
  return [];
}

const yearParam = (req) => req.query.annee || currentYear();

module.exports = { teacherClassIds, parentStudentIds, visibleStudentIds, canSeeStudent, visibleClassIds, yearParam };
