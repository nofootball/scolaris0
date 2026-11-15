const jwt = require('jsonwebtoken');
const { one } = require('./db');
const { fail } = require('./util');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const sign = (user) => jwt.sign({ id: user.id, role: user.role, school_id: user.school_id }, SECRET, { expiresIn: '12h' });

// Authentifie et résout le contexte établissement (tenant)
async function authenticate(req, res, next) {
  try {
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : (req.query.token || null);
    if (!token) return res.status(401).json({ error: 'Authentification requise' });
    let payload;
    try { payload = jwt.verify(token, SECRET); } catch { return res.status(401).json({ error: 'Session expirée' }); }
    const user = await one(
      `SELECT id, school_id, role, email, first_name, last_name, active FROM users WHERE id=$1 AND deleted_at IS NULL`, [payload.id]);
    if (!user || !user.active) return res.status(401).json({ error: 'Compte désactivé' });
    req.user = user;
    if (user.role === 'superadmin') {
      const sid = parseInt(req.headers['x-school-id'] || req.query.school || '', 10);
      req.schoolId = Number.isFinite(sid) ? sid : null;
    } else {
      req.schoolId = user.school_id;
    }
    // résolution des liens métier
    if (user.role === 'teacher') {
      const t = await one(`SELECT id FROM teachers WHERE user_id=$1 AND deleted_at IS NULL`, [user.id]);
      req.teacherId = t ? t.id : -1;
    }
    if (user.role === 'student') {
      const s = await one(`SELECT id, class_id FROM students WHERE user_id=$1 AND deleted_at IS NULL`, [user.id]);
      req.studentId = s ? s.id : -1;
      req.studentClassId = s ? s.class_id : -1;
    }
    next();
  } catch (e) { next(e); }
}

// RBAC : allow('admin','director') ; le superadmin a accès à tout dans un établissement sélectionné
const allow = (...roles) => (req, res, next) => {
  if (req.user.role === 'superadmin' || roles.includes(req.user.role)) return next();
  return res.status(403).json({ error: 'Accès refusé pour votre rôle' });
};
const needSchool = (req, res, next) => {
  if (!req.schoolId) return res.status(400).json({ error: 'Sélectionnez un établissement' });
  next();
};

const STAFF = ['admin', 'director'];
const isStaff = (req) => ['superadmin', 'admin', 'director'].includes(req.user.role);

module.exports = { sign, authenticate, allow, needSchool, STAFF, isStaff, SECRET, fail };
