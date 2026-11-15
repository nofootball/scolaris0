const { q, one, all } = require('./db');

function yearOf(d = new Date()) {
  const y = d.getFullYear();
  return d.getMonth() >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
const currentYear = () => process.env.ANNEE_SCOLAIRE || yearOf(new Date());
const prevYear = (ay) => { const [a] = ay.split('-').map(Number); return `${a - 1}-${a}`; };
const nextYear = (ay) => { const [a] = ay.split('-').map(Number); return `${a + 1}-${a + 2}`; };

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

// Async route wrapper
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

async function audit(req, action, entity, entityId, oldValues, newValues) {
  try {
    await q(
      `INSERT INTO audit_log (school_id, user_id, action, entity, entity_id, old_values, new_values)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [req.schoolId || null, req.user ? req.user.id : null, action, entity, entityId || null,
        oldValues ? JSON.stringify(oldValues) : null, newValues ? JSON.stringify(newValues) : null]
    );
  } catch (e) { console.error('audit failed', e.message); }
}

// Notification in-app + journal d'envoi (canal interne + e-mail simulé / push)
async function notify(schoolId, userIds, { type, title, body, link, channels = ['in_app'] }) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean))];
  for (const uid of ids) {
    await q(`INSERT INTO notifications (school_id, user_id, type, title, body, link) VALUES ($1,$2,$3,$4,$5,$6)`,
      [schoolId, uid, type, title, body || null, link || null]);
    for (const ch of channels) {
      await q(`INSERT INTO delivery_log (school_id, recipient_id, channel, subject, status) VALUES ($1,$2,$3,$4,'envoye')`,
        [schoolId, uid, ch, title]);
    }
  }
}

const money = (n) => `${Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} DT`;

module.exports = { yearOf, currentYear, prevYear, nextYear, HttpError, fail, h, audit, notify, money, q, one, all };
