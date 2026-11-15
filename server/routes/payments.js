const express = require('express');
const { q, one, all } = require('../db');
const { h, fail, audit, notify, currentYear, money } = require('../util');
const { allow } = require('../auth');
const { visibleStudentIds, canSeeStudent, yearParam } = require('../scope');
const { balances } = require('../stats');
const pdf = require('../pdf');

const r = express.Router();
const FIN = ['admin', 'director', 'accountant'];
const METHODS = { especes: 'Espèces', virement: 'Virement', mobile_money: 'Mobile money', cheque: 'Chèque' };

r.get('/', h(async (req, res) => {
  const ids = await visibleStudentIds(req);
  if (req.user.role === 'teacher') fail(403, 'Accès refusé');
  res.json(await all(`SELECT p.*, s.first_name, s.last_name, c.name AS class_name, u.first_name||' '||u.last_name AS recorded_by_name
    FROM payments p JOIN students s ON s.id=p.student_id LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN users u ON u.id=p.recorded_by
    WHERE p.school_id=$1 AND p.deleted_at IS NULL AND p.annee_scolaire=$2 AND ($3::int[] IS NULL OR p.student_id = ANY($3))
      AND ($4::int IS NULL OR p.student_id=$4)
    ORDER BY p.date DESC, p.id DESC LIMIT 1500`, [req.schoolId, yearParam(req), ids, req.query.student_id ? +req.query.student_id : null]));
}));

r.get('/balances', h(async (req, res) => {
  if (req.user.role === 'teacher') fail(403, 'Accès refusé');
  const ids = await visibleStudentIds(req);
  const rows = await balances(req.schoolId, yearParam(req), { studentIds: ids });
  rows.sort((a, b) => b.overdue - a.overdue || a.last_name.localeCompare(b.last_name));
  res.json(rows);
}));

async function studentBalance(schoolId, studentId, year) {
  const [b] = await balances(schoolId, year, { studentIds: [studentId] });
  return b || { total_due: 0, paid: 0, balance: 0 };
}

async function nextReceipt(schoolId) {
  const n = await one(`SELECT count(*)::int n FROM payments WHERE school_id=$1`, [schoolId]);
  return `R${new Date().getFullYear()}-${String(schoolId).padStart(2, '0')}-${String(n.n + 1).padStart(5, '0')}`;
}

// Enregistrement d'un paiement → reçu PDF + message automatique au parent + journalisation de l'envoi
r.post('/', allow(...FIN), h(async (req, res) => {
  const { student_id, amount, method, date, reference, label } = req.body;
  const amt = parseFloat(String(amount).replace(',', '.'));
  if (!student_id || !(amt > 0)) fail(422, 'Élève et montant positif requis');
  if (!METHODS[method]) fail(422, 'Mode de paiement invalide');
  const s = await one(`SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=$1 AND s.school_id=$2 AND s.deleted_at IS NULL`, [+student_id, req.schoolId]);
  if (!s) fail(404, 'Élève introuvable');
  const year = currentYear();
  const p = await one(`INSERT INTO payments (school_id, student_id, amount, method, date, reference, label, annee_scolaire, receipt_number, recorded_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
  [req.schoolId, s.id, amt, method, date || new Date().toISOString().slice(0, 10), reference || null, label || 'Frais de scolarité', year, await nextReceipt(req.schoolId), req.user.id]);
  await audit(req, 'create', 'paiement', p.id, null, { student_id: s.id, amount: amt, method });
  const bal = await studentBalance(req.schoolId, s.id, year);
  let messageId = null;
  if (s.parent_user_id) {
    const body = `Bonjour,\n\nNous accusons réception de votre paiement pour ${s.first_name} ${s.last_name} (${s.class_name || ''}).\n\n`
      + `• Montant payé : ${money(amt)}\n• Date : ${p.date}\n• Mode de paiement : ${METHODS[method]}\n• Nouveau solde restant : ${money(bal.balance)}\n\n`
      + `Votre reçu n° ${p.receipt_number} est téléchargeable ici : /api/payments/${p.id}/receipt\n\nLe service comptabilité`;
    const m = await one(`INSERT INTO messages (school_id, sender_id, subject, body, student_id, status, sent_at) VALUES ($1,$2,$3,$4,$5,'sent',now()) RETURNING id`,
      [req.schoolId, req.user.id, `Reçu de paiement ${p.receipt_number}`, body, s.id]);
    await q(`INSERT INTO message_recipients (message_id, user_id) VALUES ($1,$2)`, [m.id, s.parent_user_id]);
    messageId = m.id;
    await notify(req.schoolId, s.parent_user_id, {
      type: 'paiement', title: `Paiement reçu : ${money(amt)}`, body: `Solde restant : ${money(bal.balance)} — reçu ${p.receipt_number}`,
      link: `/messages?id=${m.id}`, channels: ['in_app', 'email', 'push'],
    });
  }
  res.status(201).json({ payment: p, balance: bal, message_id: messageId });
}));

r.put('/:id', allow(...FIN), h(async (req, res) => {
  const old = await one(`SELECT * FROM payments WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  const amount = req.body.amount !== undefined ? parseFloat(String(req.body.amount).replace(',', '.')) : old.amount;
  if (!(amount > 0)) fail(422, 'Montant invalide');
  const method = req.body.method || old.method;
  if (!METHODS[method]) fail(422, 'Mode invalide');
  const row = await one(`UPDATE payments SET amount=$1, method=$2, date=$3, reference=$4, label=$5 WHERE id=$6 RETURNING *`,
    [amount, method, req.body.date || old.date, req.body.reference ?? old.reference, req.body.label ?? old.label, old.id]);
  await audit(req, 'update', 'paiement', old.id, { amount: old.amount, method: old.method, date: old.date }, { amount: row.amount, method: row.method, date: row.date });
  res.json(row);
}));

r.delete('/:id', allow(...FIN), h(async (req, res) => {
  const old = await one(`SELECT * FROM payments WHERE id=$1 AND school_id=$2 AND deleted_at IS NULL`, [+req.params.id, req.schoolId]);
  if (!old) fail(404, 'Introuvable');
  await q(`UPDATE payments SET deleted_at=now() WHERE id=$1`, [old.id]);
  await audit(req, 'delete', 'paiement', old.id, old, null);
  res.json({ ok: true });
}));

r.get('/:id/receipt', h(async (req, res) => {
  const p = await one(`SELECT * FROM payments WHERE id=$1 AND school_id=$2`, [+req.params.id, req.schoolId]);
  if (!p) fail(404, 'Introuvable');
  if (!(await canSeeStudent(req, p.student_id)) || req.user.role === 'teacher') fail(403, 'Accès refusé');
  const student = await one(`SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=$1`, [p.student_id]);
  const school = await one(`SELECT * FROM schools WHERE id=$1`, [req.schoolId]);
  const bal = await studentBalance(req.schoolId, p.student_id, p.annee_scolaire);
  pdf.receipt(res, { school, payment: p, student, balance: bal.balance, totalDue: bal.total_due, totalPaid: bal.paid });
}));

// Relance automatique des impayés
r.post('/reminders', allow(...FIN), h(async (req, res) => {
  const rows = (await balances(req.schoolId, currentYear())).filter((b) => b.overdue > 0 && b.parent_user_id);
  for (const b of rows) {
    const m = await one(`INSERT INTO messages (school_id, sender_id, subject, body, student_id, status, sent_at, important) VALUES ($1,$2,$3,$4,$5,'sent',now(),true) RETURNING id`,
      [req.schoolId, req.user.id, `Rappel de paiement — ${b.first_name} ${b.last_name}`,
        `Bonjour,\n\nSauf erreur de notre part, un montant de ${money(b.overdue)} reste échu pour la scolarité de ${b.first_name}.\nSolde annuel restant : ${money(b.balance)}.\n\nMerci de régulariser votre situation auprès du secrétariat.\n\nLe service comptabilité`, b.student_id]);
    await q(`INSERT INTO message_recipients (message_id, user_id) VALUES ($1,$2)`, [m.id, b.parent_user_id]);
    await notify(req.schoolId, b.parent_user_id, { type: 'relance', title: 'Rappel de paiement', body: `Montant échu : ${money(b.overdue)}`, link: `/messages?id=${m.id}`, channels: ['in_app', 'email'] });
  }
  await audit(req, 'create', 'relance', null, null, { count: rows.length });
  res.json({ sent: rows.length });
}));

module.exports = r;
