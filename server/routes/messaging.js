const express = require('express');
const { q, one, all, tx } = require('../db');
const { h, fail, audit, notify } = require('../util');
const { allow } = require('../auth');
const { teacherClassIds, parentStudentIds } = require('../scope');
const { saveFiles, upload } = require('./homework');

const r = express.Router();
const USER_COLS = `u.id, u.role, u.first_name, u.last_name`;

/* Destinataires autorisés selon le rôle (RBAC messagerie) */
async function contacts(req) {
  const sid = req.schoolId; const me = req.user.id; const role = req.user.role;
  if (['admin', 'director', 'superadmin'].includes(role)) {
    return all(`SELECT ${USER_COLS}, (SELECT string_agg(s.first_name||' '||s.last_name, ', ') FROM students s WHERE s.parent_user_id=u.id AND s.deleted_at IS NULL) AS detail
      FROM users u WHERE u.school_id=$1 AND u.id<>$2 AND u.active AND u.deleted_at IS NULL ORDER BY u.role, u.last_name`, [sid, me]);
  }
  if (role === 'teacher') {
    const cids = await teacherClassIds(req);
    return all(`SELECT DISTINCT ${USER_COLS}, string_agg(s.first_name||' '||s.last_name||' ('||c.name||')', ', ') OVER (PARTITION BY u.id) AS detail
      FROM users u JOIN students s ON s.parent_user_id=u.id JOIN classes c ON c.id=s.class_id
      WHERE s.class_id = ANY($1) AND s.deleted_at IS NULL AND u.active
      UNION SELECT ${USER_COLS}, NULL FROM users u WHERE u.school_id=$2 AND u.role IN ('admin','director') AND u.active AND u.deleted_at IS NULL
      ORDER BY 2, 4`, [cids, sid]);
  }
  if (role === 'parent') {
    const kids = await parentStudentIds(req);
    return all(`SELECT DISTINCT ${USER_COLS}, NULL AS detail FROM users u JOIN teachers t ON t.user_id=u.id
        WHERE t.id IN (SELECT teacher_id FROM timetable_slots WHERE class_id IN (SELECT class_id FROM students WHERE id = ANY($1)) AND deleted_at IS NULL
                       UNION SELECT teacher_id FROM teacher_assignments WHERE class_id IN (SELECT class_id FROM students WHERE id = ANY($1)) AND deleted_at IS NULL)
          AND u.active
      UNION SELECT ${USER_COLS}, NULL FROM users u WHERE u.school_id=$2 AND u.role IN ('admin','director','accountant') AND u.active AND u.deleted_at IS NULL
      ORDER BY 2, 4`, [kids, sid]);
  }
  if (role === 'student') {
    return all(`SELECT ${USER_COLS}, NULL AS detail FROM users u WHERE u.school_id=$1 AND u.role IN ('admin','director') AND u.active AND u.deleted_at IS NULL ORDER BY u.role`, [sid]);
  }
  if (role === 'accountant') {
    return all(`SELECT ${USER_COLS}, (SELECT string_agg(s.first_name||' '||s.last_name, ', ') FROM students s WHERE s.parent_user_id=u.id) AS detail
      FROM users u WHERE u.school_id=$1 AND u.role IN ('parent','admin','director') AND u.active AND u.deleted_at IS NULL ORDER BY u.role, u.last_name`, [sid]);
  }
  return [];
}

async function threadParticipants(threadId) {
  const rows = await all(`SELECT sender_id AS id FROM messages WHERE (id=$1 OR thread_id=$1) AND status='sent'
    UNION SELECT mr.user_id FROM message_recipients mr JOIN messages m ON m.id=mr.message_id WHERE (m.id=$1 OR m.thread_id=$1)`, [threadId]);
  return rows.map((x) => x.id);
}

async function checkRecipients(req, ids, threadId) {
  if (!ids.length) fail(422, 'Choisissez au moins un destinataire');
  const allowed = new Set((await contacts(req)).map((c) => c.id));
  const participants = threadId ? new Set(await threadParticipants(threadId)) : new Set();
  for (const id of ids) if (!allowed.has(id) && !participants.has(id)) fail(403, 'Votre rôle ne vous autorise pas à écrire à ce destinataire');
}

r.get('/contacts', h(async (req, res) => res.json(await contacts(req))));

r.get('/', h(async (req, res) => {
  const box = req.query.box || 'inbox'; const me = req.user.id;
  if (box === 'inbox') {
    return res.json(await all(`SELECT m.id, m.subject, left(m.body, 160) AS preview, m.sent_at, m.important, m.thread_id, mr.read_at,
        u.first_name||' '||u.last_name AS sender, u.role AS sender_role, st.first_name||' '||st.last_name AS student
      FROM message_recipients mr JOIN messages m ON m.id=mr.message_id JOIN users u ON u.id=m.sender_id LEFT JOIN students st ON st.id=m.student_id
      WHERE mr.user_id=$1 AND NOT mr.hidden AND m.status='sent' AND m.school_id=$2 ORDER BY m.sent_at DESC LIMIT 300`, [me, req.schoolId]));
  }
  if (box === 'sent') {
    return res.json(await all(`SELECT m.id, m.subject, left(m.body, 160) AS preview, m.sent_at, m.important, m.thread_id,
        (SELECT string_agg(u.first_name||' '||u.last_name, ', ') FROM message_recipients mr JOIN users u ON u.id=mr.user_id WHERE mr.message_id=m.id) AS recipients,
        (SELECT count(*) FROM message_recipients mr WHERE mr.message_id=m.id AND mr.read_at IS NOT NULL)::int AS read_count,
        (SELECT count(*) FROM message_recipients mr WHERE mr.message_id=m.id)::int AS recipient_count
      FROM messages m WHERE m.sender_id=$1 AND m.status='sent' AND m.school_id=$2 ORDER BY m.sent_at DESC LIMIT 300`, [me, req.schoolId]));
  }
  if (box === 'drafts') {
    return res.json(await all(`SELECT m.id, m.subject, m.body, left(m.body,160) AS preview, m.created_at, m.draft_recipients, m.student_id, m.thread_id, m.important
      FROM messages m WHERE m.sender_id=$1 AND m.status='draft' AND m.school_id=$2 ORDER BY m.created_at DESC`, [me, req.schoolId]));
  }
  fail(422, 'Boîte inconnue');
}));

/* Lecture d'une conversation complète (journalisée) */
r.get('/:id', h(async (req, res) => {
  const me = req.user.id;
  const m = await one(`SELECT * FROM messages WHERE id=$1 AND school_id=$2`, [+req.params.id, req.schoolId]);
  if (!m) fail(404, 'Introuvable');
  const root = m.thread_id || m.id;
  const parts = await threadParticipants(root);
  if (m.status === 'draft' ? m.sender_id !== me : !parts.includes(me)) fail(403, 'Accès refusé : vous ne participez pas à cette conversation');
  const thread = await all(`SELECT m.id, m.subject, m.body, m.sent_at, m.sender_id, m.important, m.student_id, u.first_name||' '||u.last_name AS sender, u.role AS sender_role,
      (SELECT json_agg(json_build_object('id', u2.id, 'name', u2.first_name||' '||u2.last_name, 'read_at', mr.read_at))
         FROM message_recipients mr JOIN users u2 ON u2.id=mr.user_id WHERE mr.message_id=m.id) AS recipients,
      (SELECT json_agg(json_build_object('id', f.id, 'filename', f.filename)) FROM message_files mf JOIN files f ON f.id=mf.file_id WHERE mf.message_id=m.id) AS files
    FROM messages m JOIN users u ON u.id=m.sender_id
    WHERE (m.id=$1 OR m.thread_id=$1) AND (m.status='sent' OR m.id=$2) ORDER BY COALESCE(m.sent_at, m.created_at)`, [root, m.id]);
  await q(`UPDATE message_recipients SET read_at=now() WHERE user_id=$1 AND read_at IS NULL AND message_id IN (SELECT id FROM messages WHERE id=$2 OR thread_id=$2)`, [me, root]);
  await audit(req, 'view_history', 'conversation', root, null, null);
  const student = m.student_id ? await one(`SELECT first_name, last_name FROM students WHERE id=$1`, [m.student_id]) : null;
  res.json({ root, thread, student, draft: m.status === 'draft' ? m : null });
}));

/* Créer (brouillon ou envoi direct) */
r.post('/', upload.array('files', 4), h(async (req, res) => {
  const recipients = [].concat(req.body.recipients || []).flatMap((x) => String(x).split(',')).map(Number).filter(Boolean);
  const { subject, body } = req.body;
  const send = req.body.send === true || req.body.send === 'true';
  const threadId = req.body.thread_id ? +req.body.thread_id : null;
  if (!subject || !body) fail(422, 'Objet et message sont obligatoires');
  if (send) await checkRecipients(req, recipients, threadId);
  if (threadId && !(await threadParticipants(threadId)).includes(req.user.id)) fail(403, 'Conversation inaccessible');
  const fileIds = await saveFiles(req, req.files);
  const m = await tx(async (c) => {
    const row = (await c.query(`INSERT INTO messages (school_id, sender_id, subject, body, student_id, thread_id, status, sent_at, draft_recipients, important)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [req.schoolId, req.user.id, subject, body, req.body.student_id ? +req.body.student_id : null, threadId, send ? 'sent' : 'draft', send ? new Date() : null,
      send ? null : recipients, req.body.important === 'true' || req.body.important === true])).rows[0];
    if (send) for (const u of recipients) await c.query(`INSERT INTO message_recipients (message_id, user_id) VALUES ($1,$2)`, [row.id, u]);
    for (const f of fileIds) await c.query(`INSERT INTO message_files VALUES ($1,$2)`, [row.id, f]);
    return row;
  });
  if (send) {
    const imp = m.important;
    await notify(req.schoolId, recipients, { type: 'message', title: `Nouveau message de ${req.user.first_name} ${req.user.last_name}`, body: subject, link: `/messages?id=${m.id}`, channels: imp ? ['in_app', 'email', 'push'] : ['in_app'] });
  }
  await audit(req, send ? 'send' : 'draft', 'message', m.id, null, { subject, recipients });
  res.status(201).json(m);
}));

/* Modifier un brouillon (un message envoyé est immuable) */
r.put('/:id', h(async (req, res) => {
  const m = await one(`SELECT * FROM messages WHERE id=$1 AND sender_id=$2`, [+req.params.id, req.user.id]);
  if (!m) fail(404, 'Introuvable');
  if (m.status === 'sent') fail(403, 'Un message envoyé ne peut être ni modifié ni supprimé');
  const recipients = req.body.recipients ? [].concat(req.body.recipients).map(Number).filter(Boolean) : m.draft_recipients;
  const row = await one(`UPDATE messages SET subject=$1, body=$2, draft_recipients=$3, student_id=$4, important=$5 WHERE id=$6 RETURNING *`,
    [req.body.subject ?? m.subject, req.body.body ?? m.body, recipients, req.body.student_id !== undefined ? (req.body.student_id || null) : m.student_id, req.body.important ?? m.important, m.id]);
  res.json(row);
}));

r.post('/:id/send', h(async (req, res) => {
  const m = await one(`SELECT * FROM messages WHERE id=$1 AND sender_id=$2`, [+req.params.id, req.user.id]);
  if (!m) fail(404, 'Introuvable');
  if (m.status === 'sent') fail(422, 'Déjà envoyé');
  const rec = m.draft_recipients || [];
  await checkRecipients(req, rec, m.thread_id);
  await tx(async (c) => {
    await c.query(`UPDATE messages SET status='sent', sent_at=now(), draft_recipients=NULL WHERE id=$1`, [m.id]);
    for (const u of rec) await c.query(`INSERT INTO message_recipients (message_id, user_id) VALUES ($1,$2)`, [m.id, u]);
  });
  await notify(req.schoolId, rec, { type: 'message', title: `Nouveau message de ${req.user.first_name} ${req.user.last_name}`, body: m.subject, link: `/messages?id=${m.id}` });
  await audit(req, 'send', 'message', m.id, null, { recipients: rec });
  res.json({ ok: true });
}));

r.delete('/:id', h(async (req, res) => {
  const m = await one(`SELECT * FROM messages WHERE id=$1 AND sender_id=$2`, [+req.params.id, req.user.id]);
  if (!m) fail(404, 'Introuvable');
  if (m.status === 'sent') fail(403, 'Un message envoyé ne peut être ni modifié ni supprimé. Le destinataire peut seulement le masquer de sa boîte.');
  await q(`DELETE FROM message_files WHERE message_id=$1`, [m.id]);
  await q(`DELETE FROM messages WHERE id=$1`, [m.id]);
  res.json({ ok: true });
}));

/* Suppression côté destinataire uniquement (masquage logique) */
r.post('/:id/hide', h(async (req, res) => {
  const x = await one(`UPDATE message_recipients SET hidden=true WHERE message_id=$1 AND user_id=$2 RETURNING id`, [+req.params.id, req.user.id]);
  if (!x) fail(404, 'Introuvable');
  await audit(req, 'hide', 'message', +req.params.id, null, null);
  res.json({ ok: true });
}));

/* ---------------- Annonces (immuables) ---------------- */
const audienceFor = (role) => ({ parent: ['all', 'parents'], teacher: ['all', 'teachers', 'staff'], student: ['all', 'students'], accountant: ['all', 'staff'] }[role] || null);

const ann = express.Router();
ann.get('/', h(async (req, res) => {
  const aud = audienceFor(req.user.role);
  res.json(await all(`SELECT a.*, u.first_name||' '||u.last_name AS author,
      EXISTS (SELECT 1 FROM announcement_reads r WHERE r.announcement_id=a.id AND r.user_id=$3) AS read,
      (SELECT count(*) FROM announcement_reads r WHERE r.announcement_id=a.id)::int AS read_count,
      c.title AS corrects_title
    FROM announcements a JOIN users u ON u.id=a.author_id LEFT JOIN announcements c ON c.id=a.corrects_id
    WHERE a.school_id=$1 AND ($2::text[] IS NULL OR a.audience = ANY($2)) ORDER BY a.published_at DESC LIMIT 100`, [req.schoolId, aud, req.user.id]));
}));
ann.post('/', allow('admin', 'director'), h(async (req, res) => {
  const { title, body, audience = 'all', corrects_id } = req.body;
  if (!title || !body) fail(422, 'Titre et contenu obligatoires');
  const a = await one(`INSERT INTO announcements (school_id, author_id, title, body, audience, corrects_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [req.schoolId, req.user.id, title, body, audience, corrects_id || null]);
  const roles = { all: ['parent', 'teacher', 'student', 'accountant', 'director', 'admin'], parents: ['parent'], teachers: ['teacher'], students: ['student'], staff: ['teacher', 'accountant', 'director', 'admin'] }[audience];
  const users = await all(`SELECT id FROM users WHERE school_id=$1 AND role = ANY($2) AND active AND id<>$3`, [req.schoolId, roles, req.user.id]);
  await notify(req.schoolId, users.map((u) => u.id), { type: 'annonce', title: `Annonce : ${title}`, body: body.slice(0, 120), link: '/annonces', channels: ['in_app', 'push'] });
  await audit(req, 'publish', 'annonce', a.id, null, { title, audience });
  res.status(201).json(a);
}));
ann.post('/:id/read', h(async (req, res) => {
  await q(`INSERT INTO announcement_reads (announcement_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [+req.params.id, req.user.id]);
  res.json({ ok: true });
}));
ann.all('/:id', (req, res) => res.status(405).json({ error: 'Une annonce publiée ne peut être ni modifiée ni supprimée : publiez une annonce corrective.' }));

/* ---------------- Notifications ---------------- */
const notif = express.Router();
notif.get('/', h(async (req, res) => {
  const [items, c] = await Promise.all([
    all(`SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 60`, [req.user.id]),
    one(`SELECT count(*)::int n FROM notifications WHERE user_id=$1 AND read_at IS NULL`, [req.user.id]),
  ]);
  res.json({ items, unread: c.n });
}));
notif.post('/read-all', h(async (req, res) => { await q(`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL`, [req.user.id]); res.json({ ok: true }); }));
notif.post('/:id/read', h(async (req, res) => { await q(`UPDATE notifications SET read_at=now() WHERE id=$1 AND user_id=$2`, [+req.params.id, req.user.id]); res.json({ ok: true }); }));

/* ---------------- Réclamations des parents ---------------- */
const comp = express.Router();
comp.get('/', allow('parent', 'admin', 'director', 'accountant'), h(async (req, res) => {
  const mine = req.user.role === 'parent' ? req.user.id : null;
  res.json(await all(`SELECT c.*, u.first_name||' '||u.last_name AS parent, s.first_name||' '||s.last_name AS student
    FROM complaints c JOIN users u ON u.id=c.parent_id LEFT JOIN students s ON s.id=c.student_id
    WHERE c.school_id=$1 AND c.deleted_at IS NULL AND ($2::int IS NULL OR c.parent_id=$2) ORDER BY c.created_at DESC`, [req.schoolId, mine]));
}));
comp.post('/', allow('parent'), h(async (req, res) => {
  const { subject, body, category, student_id } = req.body;
  if (!subject || !body) fail(422, 'Objet et description obligatoires');
  if (student_id && !(await parentStudentIds(req)).includes(+student_id)) fail(403, 'Élève non rattaché');
  const c = await one(`INSERT INTO complaints (school_id, parent_id, student_id, category, subject, body) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [req.schoolId, req.user.id, student_id || null, category || 'Autre', subject, body]);
  const staff = await all(`SELECT id FROM users WHERE school_id=$1 AND role IN ('admin','director') AND active`, [req.schoolId]);
  await notify(req.schoolId, staff.map((s) => s.id), { type: 'reclamation', title: `Nouvelle réclamation : ${subject}`, body: category, link: '/reclamations' });
  await audit(req, 'create', 'reclamation', c.id, null, { subject });
  res.status(201).json(c);
}));
comp.put('/:id', allow('parent', 'admin', 'director', 'accountant'), h(async (req, res) => {
  const old = await one(`SELECT * FROM complaints WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  let row;
  if (req.user.role === 'parent') {
    if (old.parent_id !== req.user.id) fail(403, 'Accès refusé');
    if (old.status !== 'ouverte') fail(422, 'Réclamation déjà prise en charge');
    row = await one(`UPDATE complaints SET subject=$1, body=$2, category=$3 WHERE id=$4 RETURNING *`, [req.body.subject || old.subject, req.body.body || old.body, req.body.category || old.category, old.id]);
  } else {
    const status = req.body.status || old.status;
    if (!['ouverte', 'en_cours', 'resolue'].includes(status)) fail(422, 'Statut invalide');
    row = await one(`UPDATE complaints SET status=$1, response=$2, resolved_at=CASE WHEN $1='resolue' THEN now() ELSE NULL END WHERE id=$3 RETURNING *`,
      [status, req.body.response ?? old.response, old.id]);
    await notify(req.schoolId, old.parent_id, { type: 'reclamation', title: `Réclamation « ${old.subject} » : ${status.replace('_', ' ')}`, body: req.body.response || '', link: '/reclamations' });
  }
  await audit(req, 'update', 'reclamation', old.id, { status: old.status, response: old.response }, { status: row.status, response: row.response });
  res.json(row);
}));
comp.delete('/:id', allow('parent', 'admin', 'director'), h(async (req, res) => {
  const old = await one(`SELECT * FROM complaints WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  if (req.user.role === 'parent' && old.parent_id !== req.user.id) fail(403, 'Accès refusé');
  await q(`UPDATE complaints SET deleted_at=now() WHERE id=$1`, [old.id]);
  await audit(req, 'delete', 'reclamation', old.id, old, null);
  res.json({ ok: true });
}));

module.exports = { messages: r, announcements: ann, notifications: notif, complaints: comp, contacts };
