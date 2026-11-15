const PDFDocument = require('pdfkit');

const NAVY = '#0F2347';
const INK = '#1C2B45';
const PAPER = '#F5F1E8';
const MUTED = '#6B7488';

function header(doc, school, title, subtitle) {
  doc.rect(0, 0, doc.page.width, 110).fill(NAVY);
  doc.fillColor(PAPER).font('Times-Bold').fontSize(22).text(school.name, 50, 30, { width: 360 });
  doc.font('Helvetica').fontSize(9).fillColor('#C9D2E3')
    .text([school.address, school.city].filter(Boolean).join(' — ') || '', 50, 60, { width: 360 })
    .text([school.phone, school.email].filter(Boolean).join('  ·  '), 50, 74, { width: 360 });
  doc.font('Times-Italic').fontSize(16).fillColor(PAPER).text(title, 330, 34, { width: 220, align: 'right' });
  if (subtitle) doc.font('Helvetica').fontSize(9).fillColor('#C9D2E3').text(subtitle, 330, 58, { width: 220, align: 'right' });
  doc.fillColor(INK);
  doc.y = 135;
}

function footer(doc, text) {
  const y = doc.page.height - 60;
  doc.moveTo(50, y).lineTo(doc.page.width - 50, y).strokeColor('#C8C2B4').lineWidth(0.5).stroke();
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(text, 50, y + 10, { width: doc.page.width - 100, align: 'center' });
}

function bulletin(res, { school, student, year, trimester, subjects, general, rank, classSize, classAvg, absences, appreciation }) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="bulletin-${student.last_name}-T${trimester}.pdf"`);
  doc.pipe(res);
  header(doc, school, 'Bulletin scolaire', `Trimestre ${trimester} · ${year}`);

  doc.font('Helvetica-Bold').fontSize(13).fillColor(NAVY).text(`${student.last_name.toUpperCase()} ${student.first_name}`, 50, doc.y);
  doc.font('Helvetica').fontSize(9.5).fillColor(INK)
    .text(`Classe : ${student.class_name || '—'}     Matricule : ${student.matricule || '—'}     Né(e) le : ${student.birth_date || '—'}`);
  doc.moveDown(1);

  // tableau
  const x = [50, 230, 290, 350, 420, 545];
  let y = doc.y;
  doc.rect(50, y, 495, 22).fill(NAVY);
  doc.fillColor(PAPER).font('Helvetica-Bold').fontSize(9);
  ['Matière', 'Coef.', 'Moyenne', 'Moy. classe', 'Appréciation'].forEach((t, i) => doc.text(t, x[i] + 6, y + 7, { width: x[i + 1] - x[i] - 12 }));
  y += 22;
  doc.font('Helvetica').fontSize(9.5);
  subjects.forEach((s, i) => {
    if (i % 2 === 0) doc.rect(50, y, 495, 20).fill(PAPER);
    doc.fillColor(INK);
    const avg = s.avg == null ? '—' : s.avg.toFixed(2);
    doc.text(s.name, x[0] + 6, y + 6, { width: 170 });
    doc.text(String(s.coefficient), x[1] + 6, y + 6);
    doc.fillColor(s.avg != null && s.avg < 10 ? '#9B2C2C' : INK).font('Helvetica-Bold').text(avg, x[2] + 6, y + 6);
    doc.font('Helvetica').fillColor(MUTED).text(s.class_avg == null ? '—' : s.class_avg.toFixed(2), x[3] + 6, y + 6);
    doc.fillColor(INK).text(s.avg == null ? '' : s.avg >= 16 ? 'Excellent' : s.avg >= 14 ? 'Très bien' : s.avg >= 12 ? 'Bien' : s.avg >= 10 ? 'Assez bien' : 'Doit redoubler d\'efforts', x[4] + 6, y + 6, { width: 115 });
    y += 20;
  });
  doc.moveTo(50, y).lineTo(545, y).strokeColor(NAVY).lineWidth(1).stroke();
  y += 18;

  // synthèse
  doc.rect(50, y, 495, 70).lineWidth(1).strokeColor(NAVY).stroke();
  doc.font('Times-Bold').fontSize(30).fillColor(NAVY).text(general == null ? '—' : general.toFixed(2), 64, y + 14);
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text('MOYENNE GÉNÉRALE / 20', 64, y + 50);
  doc.font('Helvetica').fontSize(10).fillColor(INK)
    .text(`Rang : ${rank || '—'} / ${classSize || '—'}`, 250, y + 14)
    .text(`Moyenne de la classe : ${classAvg == null ? '—' : classAvg.toFixed(2)}`, 250, y + 30)
    .text(`Absences : ${absences.total} (dont ${absences.unjustified} non justifiée(s)) · Retards : ${absences.late}`, 250, y + 46, { width: 290 });
  y += 90;
  doc.font('Helvetica-Bold').fontSize(10).fillColor(NAVY).text('Appréciation générale', 50, y);
  doc.font('Times-Italic').fontSize(11).fillColor(INK).text(appreciation, 50, y + 16, { width: 495 });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED).text('Le Directeur', 420, y + 70);

  footer(doc, `Document généré le ${new Date().toLocaleDateString('fr-FR')} par Scolaris — Moyennes pondérées par les coefficients des matières.`);
  doc.end();
}

function receipt(res, { school, payment, student, balance, totalDue, totalPaid }) {
  const doc = new PDFDocument({ size: 'A5', layout: 'landscape', margin: 40 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="recu-${payment.receipt_number}.pdf"`);
  doc.pipe(res);
  header(doc, school, 'Reçu de paiement', `N° ${payment.receipt_number}`);
  const fmt = (n) => `${Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 3 })} DT`;
  const methods = { especes: 'Espèces', virement: 'Virement bancaire', mobile_money: 'Mobile money', cheque: 'Chèque' };
  const rows = [
    ['Élève', `${student.last_name.toUpperCase()} ${student.first_name} — ${student.class_name || ''}`],
    ['Objet', payment.label || 'Frais de scolarité'],
    ['Date', payment.date],
    ['Mode de paiement', methods[payment.method] + (payment.reference ? ` (réf. ${payment.reference})` : '')],
    ['Année scolaire', payment.annee_scolaire],
    ['Total annuel dû', fmt(totalDue)],
    ['Total versé à ce jour', fmt(totalPaid)],
  ];
  let y = doc.y;
  rows.forEach(([k, v]) => {
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(k.toUpperCase(), 40, y, { width: 140 });
    doc.font('Helvetica').fontSize(10.5).fillColor(INK).text(v, 180, y - 1, { width: 230 });
    y += 20;
  });
  doc.rect(430, 140, 125, 110).fill(NAVY);
  doc.fillColor('#C9D2E3').font('Helvetica').fontSize(8).text('MONTANT REÇU', 440, 152);
  doc.fillColor(PAPER).font('Times-Bold').fontSize(18).text(fmt(payment.amount), 440, 168, { width: 110 });
  doc.fillColor('#C9D2E3').font('Helvetica').fontSize(8).text('SOLDE RESTANT', 440, 210);
  doc.fillColor(PAPER).font('Helvetica-Bold').fontSize(11).text(fmt(balance), 440, 222, { width: 110 });
  footer(doc, 'Reçu généré automatiquement — à conserver. Scolaris');
  doc.end();
}

module.exports = { bulletin, receipt };
