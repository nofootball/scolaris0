// Génère docs/Scolaris-Identifiants-Demo.docx à partir des comptes de démonstration
// Usage : node docs/make-credentials-docx.js accounts.json [URL]
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, AlignmentType,
  HeadingLevel, BorderStyle, LevelFormat, PageBreak, Footer, PageNumber, ExternalHyperlink,
} = require('docx');

const accounts = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const URL = process.argv[3] || 'https://[URL de déploiement à compléter]';
const NAVY = '0E1E3D', PAPER = 'F2EDE3', GOLD = 'B07A1E', MUTED = '6E7891';
const FONT = 'Arial';

const ROLE = {
  admin: ['Administrateur de l\'établissement', 'Tous les modules : élèves, classes, matières, salles, enseignants, comptes, emplois du temps, notes, finances, messagerie, journal d\'audit, BI'],
  director: ['Directeur', 'Tous les modules de gestion + 10 tableaux de bord BI, alertes précoces, annonces, validation des pré-inscriptions'],
  teacher: ['Enseignant', 'Ses classes : emploi du temps, élèves, évaluations et saisie des notes, devoirs (publication, correction, notation), appel, messagerie avec les parents'],
  accountant: ['Comptable', 'Module financier : paiements, reçus, relances, grille tarifaire, dépenses, tableaux de bord Finances / Inscriptions / Vue globale'],
  parent: ['Parent', 'Ses enfants : notes et bulletins PDF, devoirs, emploi du temps, calendrier, absences (justification), paiements et reçus, messagerie, réclamations'],
  student: ['Élève', 'Lecture : emploi du temps, devoirs (dépôt des travaux), notes, calendrier ; messagerie avec l\'administration'],
};

const p = (text, opts = {}) => new Paragraph({ spacing: { after: 100 }, ...opts.para, children: [new TextRun({ text, font: FONT, size: 21, ...opts.run })] });
const runs = (parts, para = {}) => new Paragraph({ spacing: { after: 100 }, ...para, children: parts.map((x) => (typeof x === 'string' ? new TextRun({ text: x, font: FONT, size: 21 }) : new TextRun({ font: FONT, size: 21, ...x }))) });
const bullet = (parts) => new Paragraph({ numbering: { reference: 'bullets', level: 0 }, spacing: { after: 60 }, children: (Array.isArray(parts) ? parts : [parts]).map((x) => (typeof x === 'string' ? new TextRun({ text: x, font: FONT, size: 21 }) : new TextRun({ font: FONT, size: 21, ...x }))) });

const border = { style: BorderStyle.SINGLE, size: 4, color: 'C8C2B4' };
const borders = { top: border, bottom: border, left: border, right: border };
function cell(text, width, { head, mono, bold, fill } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA }, borders,
    shading: head ? { type: ShadingType.CLEAR, color: 'auto', fill: NAVY } : fill ? { type: ShadingType.CLEAR, color: 'auto', fill } : undefined,
    margins: { top: 70, bottom: 70, left: 100, right: 100 },
    children: String(text).split('\n').map((line) => new Paragraph({ children: [new TextRun({ text: line, font: mono ? 'Courier New' : FONT, size: head ? 17 : mono ? 18 : 18, bold: head || bold, color: head ? 'FFFFFF' : '1C2B45' })] })),
  });
}
function table(widths, header, rows) {
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    rows: [new TableRow({ tableHeader: true, children: header.map((h, i) => cell(h, widths[i], { head: true })) }),
      ...rows.map((r, ri) => new TableRow({ children: r.map((c, i) => cell(c.text ?? c, widths[i], { ...c, fill: ri % 2 ? 'FAF7F0' : undefined })) }))],
  });
}

const schools = [...new Map(accounts.map((a) => [a.slug, a])).values()];
const content = [
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: 'Scolaris', font: FONT })] }),
  p('Application SaaS multi-établissements de gestion scolaire avec module Business Intelligence & Aide à la Décision', { run: { size: 26, color: NAVY } }),
  p('Projet pratique — Cloud et Big Data · Informations de connexion et comptes de démonstration', { run: { color: MUTED, italics: true } }),
  new Paragraph({ border: { bottom: { style: BorderStyle.DOUBLE, size: 6, color: NAVY, space: 4 } }, spacing: { after: 240 }, children: [] }),

  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: '1. Accès à l\'application', font: FONT })] }),
  new Paragraph({ spacing: { after: 100 }, children: [new TextRun({ text: 'Adresse (URL HTTPS) : ', font: FONT, size: 21, bold: true }),
    URL.includes('[') ? new TextRun({ text: URL, font: FONT, size: 21, bold: true, color: GOLD })
      : new ExternalHyperlink({ link: URL, children: [new TextRun({ text: URL, font: FONT, size: 21, color: '2D5BA8', underline: {} })] })] }),
  runs([{ text: 'Mot de passe temporaire de tous les comptes de démonstration : ', bold: true }, { text: 'Demo@2026', font: 'Courier New', bold: true, color: GOLD }]),
  runs([{ text: 'Page de connexion : ', bold: true }, `${URL.replace(/\/$/, '')}/connexion — la page propose des boutons « Comptes de démonstration » qui remplissent automatiquement les identifiants.`]),
  runs([{ text: 'Formulaire public de pré-inscription : ', bold: true }, `${URL.replace(/\/$/, '')}/preinscription (sans compte).`]),
  runs([{ text: 'Accès mobile : ', bold: true }, 'interface responsive installable comme application (PWA) depuis le navigateur du smartphone.']),

  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: 'Avertissement', font: FONT })] }),
  bullet('Comptes de démonstration uniquement, avec mot de passe temporaire : à changer dans « Mon profil » pour tout usage réel.'),
  bullet('Toutes les données (élèves, parents, notes, paiements) sont fictives et générées automatiquement. Aucune donnée personnelle réelle.'),
  bullet('Les adresses e-mail utilisent le domaine fictif .demo et ne reçoivent aucun courrier.'),

  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: '2. Plateforme SaaS (multi-établissements)', font: FONT })] }),
  p(`L'application héberge ${schools.length} établissements de démonstration indépendants. Les données de chaque école sont isolées : un utilisateur ne voit que son établissement. Le super administrateur gère la plateforme (création, modification, suspension d'établissements) et peut consulter chaque école.`),
  table([2600, 3300, 1700, 1426], ['Profil', 'Identifiant (e-mail)', 'Mot de passe', 'Périmètre'],
    [['Super administrateur (plateforme)', { text: 'superadmin@scolaris.demo', mono: true }, { text: 'Demo@2026', mono: true }, 'Toutes les écoles']]),
  p(''),
  table([3200, 1400, 2600, 1826], ['Établissement', 'Ville', 'Domaine des identifiants', 'Élèves (démo)'],
    schools.map((s) => [{ text: s.school, bold: true }, s.city, { text: `@${s.slug}.demo`, mono: true }, s.slug === 'elamal' || s.slug === 'chebbi' ? '≈ 500' : '≈ 250'])),

  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: '3. Comptes par établissement', font: FONT })] }),
  p('Pour chaque établissement, six comptes correspondent aux six acteurs demandés. Chaque compte dispose uniquement des droits de son rôle (contrôle d\'accès RBAC côté serveur).'),
];

schools.forEach((s, i) => {
  const rows = accounts.filter((a) => a.slug === s.slug);
  if (i > 0) content.push(new Paragraph({ children: [new PageBreak()] }));
  content.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: `3.${i + 1}  ${s.school} — ${s.city}`, font: FONT })] }));
  content.push(table([1600, 2900, 1150, 1800, 1576], ['Acteur', 'Identifiant (e-mail)', 'Mot de passe', 'Nom affiché', 'Rattachement'],
    rows.map((a) => [{ text: ROLE[a.role][0], bold: true }, { text: a.email, mono: true }, { text: 'Demo@2026', mono: true }, a.fullname,
      a.role === 'teacher' ? `Classes : ${a.detail || '—'}` : a.role === 'parent' ? `Enfants : ${a.detail || '—'}` : a.role === 'student' ? `Classe : ${a.detail || '—'}` : 'Établissement entier'])));
  content.push(p(''));
  content.push(table([2200, 6826], ['Acteur', 'Droits d\'accès'], ['admin', 'director', 'teacher', 'accountant', 'parent', 'student'].map((r) => [{ text: ROLE[r][0], bold: true }, ROLE[r][1]])));
  content.push(p('Comptes supplémentaires : chaque famille dispose d\'un compte parent (parent.N@' + s.slug + '.demo), chaque enseignant d\'un compte nominatif, ainsi qu\'un compte secretariat@' + s.slug + '.demo (administrateur). Liste complète dans « Comptes utilisateurs » (profil administrateur).', { run: { size: 18, color: MUTED } }));
});

content.push(new Paragraph({ children: [new PageBreak()] }));
content.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: '4. Parcours de démonstration suggéré', font: FONT })] }));
[
  ['Directeur', ' : Tableaux de bord BI (10 tableaux), puis « Risques (EWS) » → « Générer les alertes d\'intervention » ; « Stratégie » → simulateur de scénarios.'],
  ['Comptable', ' : Paiements → « Enregistrer un paiement » : le solde est mis à jour, un reçu PDF est généré et un message part automatiquement au parent.'],
  ['Parent', ' : Messagerie → le message de reçu avec lien PDF ; Notes & bulletins → bulletin PDF ; Absences → justifier une absence.'],
  ['Enseignant', ' : Devoirs → publier un devoir avec pièce jointe ; Évaluations & notes → planifier un contrôle et saisir les notes.'],
  ['Élève', ' : Devoirs → déposer un travail avant la date limite ; Calendrier → devoirs, contrôles, examens et oraux de synthèse.'],
  ['Administrateur', ' : Emploi du temps → tenter un créneau en conflit (refusé) ; Classes → supprimer une classe non vide (bloqué) ; Journal d\'audit.'],
  ['Super administrateur', ' : vue plateforme, création d\'un établissement, bascule d\'une école à l\'autre.'],
].forEach(([b, t]) => content.push(bullet([{ text: b, bold: true }, t])));

const doc = new Document({
  creator: 'Scolaris', title: 'Scolaris — Identifiants de démonstration',
  styles: {
    default: { document: { run: { font: FONT, size: 21 } } },
    paragraphStyles: [
      { id: 'Title', name: 'Title', basedOn: 'Normal', run: { font: FONT, size: 56, bold: true, color: NAVY }, paragraph: { spacing: { before: 0, after: 80 }, keepNext: true } },
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 30, bold: true, color: NAVY }, paragraph: { spacing: { before: 320, after: 140 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 24, bold: true, color: GOLD }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  numbering: { config: [{ reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] }] },
  sections: [{
    properties: { page: { margin: { top: 1200, bottom: 1200, left: 1100, right: 1100 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Scolaris — comptes de démonstration (données fictives) · page ', font: FONT, size: 16, color: MUTED }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 16, color: MUTED })] })] }) },
    children: content,
  }],
});

Packer.toBuffer(doc).then((buf) => {
  const out = path.join(__dirname, 'Scolaris-Identifiants-Demo.docx');
  fs.writeFileSync(out, buf); console.log('écrit :', out);
});
