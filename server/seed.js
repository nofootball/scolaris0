/* eslint-disable no-await-in-loop */
// Génération des données de démonstration (fictives) — 4 établissements, 4 années scolaires d'historique
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const PDFDocument = require('pdfkit');
const { pool } = require('./db');
const { currentYear, prevYear } = require('./util');

const PASSWORD = 'Demo@2026';

/* ---------- aléatoire déterministe ---------- */
let seedState = 20261115;
const rand = () => { seedState |= 0; seedState = (seedState + 0x6d2b79f5) | 0; let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rand() * a.length)];
const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));
const chance = (p) => rand() < p;
const gauss = (m = 0, s = 1) => { const u = 1 - rand(); const v = rand(); return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const TODAY = iso(new Date());

/* ---------- référentiels ---------- */
const BOYS = ['Mohamed', 'Ahmed', 'Youssef', 'Adam', 'Amine', 'Omar', 'Yassine', 'Aziz', 'Rayen', 'Iyed', 'Skander', 'Elyes', 'Hamza', 'Ali', 'Karim', 'Walid', 'Mehdi', 'Anas', 'Nour', 'Fares', 'Ayoub', 'Malek', 'Ghassen', 'Taha', 'Zied', 'Bilel', 'Firas', 'Seif', 'Wassim', 'Houssem', 'Moez', 'Slim'];
const GIRLS = ['Yasmine', 'Mariem', 'Eya', 'Nour', 'Sarra', 'Lina', 'Rania', 'Ines', 'Amira', 'Farah', 'Malek', 'Chaima', 'Asma', 'Hiba', 'Salma', 'Jihen', 'Rim', 'Oumaima', 'Aya', 'Lilia', 'Khadija', 'Emna', 'Sirine', 'Nesrine', 'Maya', 'Selma', 'Wiem', 'Dorra', 'Ons', 'Hela', 'Molka', 'Yosra'];
const LAST = ['Ben Ali', 'Trabelsi', 'Gharbi', 'Hammami', 'Jebali', 'Mejri', 'Ayari', 'Bouazizi', 'Chaabane', 'Dridi', 'Feki', 'Ghanmi', 'Haddad', 'Jaziri', 'Karoui', 'Laabidi', 'Mansouri', 'Nasri', 'Ouertani', 'Rekik', 'Saidi', 'Tlili', 'Zouari', 'Baccouche', 'Cherif', 'Khelifi', 'Masmoudi', 'Ellouze', 'Sfar', 'Bouslama', 'Guesmi', 'Hamdi', 'Jlassi', 'Kammoun', 'Mabrouk', 'Najjar', 'Riahi', 'Selmi', 'Toumi', 'Yahyaoui', 'Zghal', 'Abid', 'Belhadj', 'Chebbi', 'Daoud', 'Frikha', 'Gargouri', 'Hachicha', 'Kallel', 'Lahmar', 'Marzouki', 'Nouira', 'Sassi', 'Turki', 'Bouzid', 'Smaoui'];
const LEVELS = ['1ère année', '2ème année', '3ème année', '4ème année', '5ème année', '6ème année'];
const SHORT = ['1ère', '2ème', '3ème', '4ème', '5ème', '6ème'];
// matière : [coef, heures/semaine par niveau (1→6), groupe d'enseignants, couleur]
const SUBJECTS = [
  ['Langue arabe', 3, [7, 7, 7, 6, 6, 6], 'ar', '#0F2347'],
  ['Mathématiques', 3, [5, 5, 5, 5, 5, 5], 'ma', '#1F4E8C'],
  ['Langue française', 2, [4, 4, 4, 4, 4, 4], 'fr', '#3A6EA5'],
  ['Éveil scientifique', 2, [2, 2, 2, 2, 2, 2], 'ma', '#2D7A6E'],
  ['Langue anglaise', 1, [0, 0, 0, 2, 2, 2], 'en', '#7A5C2E'],
  ['Éducation islamique', 1, [1, 1, 1, 1, 1, 1], 'ar', '#5B6B8C'],
  ['Éducation civique', 1, [1, 1, 1, 1, 1, 1], 'ar', '#8C6B5B'],
  ['Histoire-Géographie', 1, [0, 0, 0, 0, 1, 1], 'ar', '#6E5B8C'],
  ['Arts & musique', 1, [1, 1, 1, 1, 1, 1], 'art', '#A2574F'],
  ['Éducation physique', 1, [2, 2, 2, 2, 2, 2], 'eps', '#4F7F52'],
  ['Informatique', 1, [0, 0, 1, 1, 1, 1], 'info', '#3F5873'],
];
const GROUPS = { ar: 'Langue arabe', ma: 'Mathématiques & sciences', fr: 'Langue française', en: 'Langue anglaise', art: 'Arts & musique', eps: 'Éducation physique', info: 'Informatique' };

const SCHOOLS = [
  { name: 'École Abou Al Kacem Chabbi', slug: 'chebbi', city: 'Sousse', address: '12 avenue Léopold Senghor, Sahloul', phone: '+216 73 000 101', motto: 'Savoir, rigueur, bienveillance',
    sections: 3, skill: 0.6, absence: 0.9, payment: 0.82, renewal: 0.93, newGrowth: 1.06, districts: ['Sahloul', 'Sousse Centre', 'Hammam Sousse', 'Khezama', 'Kalâa Kebira', 'Akouda', 'Msaken'] },
  { name: 'École Ibn Khaldoun', slug: 'ibnkhaldoun', city: 'Monastir', address: '5 rue de la Corniche, Skanes', phone: '+216 73 000 202', motto: 'Apprendre pour comprendre',
    sections: 2, skill: 0.0, absence: 1.3, payment: 0.7, renewal: 0.88, newGrowth: 0.95, districts: ['Monastir Ville', 'Skanes', 'Ksar Hellal', 'Moknine', 'Jemmal', 'Sahline'] },
  { name: 'École El Amal', slug: 'elamal', city: 'Tunis', address: '40 avenue Hédi Nouira, El Menzah', phone: '+216 71 000 303', motto: "L'espoir par l'éducation",
    sections: 3, skill: 0.9, absence: 0.7, payment: 0.9, renewal: 0.95, newGrowth: 1.1, districts: ['El Menzah', 'Ariana', 'La Marsa', 'Le Bardo', 'Lac 2', 'Carthage', 'Ennasr'] },
  { name: 'École Les Oliviers', slug: 'oliviers', city: 'Sfax', address: '8 route de Tunis km 3', phone: '+216 74 000 404', motto: 'Grandir ensemble',
    sections: 2, skill: -0.5, absence: 1.6, payment: 0.62, renewal: 0.85, newGrowth: 1.0, districts: ['Sfax Ville', 'Sakiet Ezzit', 'Sakiet Eddaier', 'Thyna', 'El Ain', 'Gremda'] },
];

/* ---------- insertion groupée ---------- */
async function bulk(c, table, cols, rows, returning = false) {
  const out = [];
  const size = Math.max(1, Math.floor(30000 / cols.length));
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    const params = []; const values = chunk.map((r, ri) => `(${cols.map((_, ci) => { params.push(r[ci]); return `$${ri * cols.length + ci + 1}`; }).join(',')})`);
    const res = await c.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${values.join(',')}${returning ? ' RETURNING id' : ''}`, params);
    if (returning) out.push(...res.rows.map((x) => x.id));
  }
  return out;
}

function schoolDays(y) {
  const start = `${y.slice(0, 4)}-09-15`; const end = `${y.slice(5, 9)}-06-30`;
  const res = []; let d = start;
  const holidays = (s) => (s >= `${y.slice(5, 9)}-03-15` && s <= `${y.slice(5, 9)}-03-27`) || (s >= `${y.slice(0, 4)}-12-21` && s <= `${y.slice(5, 9)}-01-02`) || (s >= `${y.slice(0, 4)}-10-28` && s <= `${y.slice(0, 4)}-11-02`);
  while (d <= end && d <= TODAY) { const wd = new Date(d + 'T12:00:00').getDay(); if (wd !== 0 && !holidays(d)) res.push(d); d = addDays(d, 1); }
  return res;
}
const TRI = (y) => [
  { t: 1, from: `${y.slice(0, 4)}-09-20`, ctrl: `${y.slice(0, 4)}-10-18`, ds: `${y.slice(0, 4)}-11-12`, exam: `${y.slice(0, 4)}-12-03` },
  { t: 2, from: `${y.slice(5, 9)}-01-05`, ctrl: `${y.slice(5, 9)}-02-02`, ds: `${y.slice(5, 9)}-02-24`, exam: `${y.slice(5, 9)}-03-10` },
  { t: 3, from: `${y.slice(5, 9)}-03-30`, ctrl: `${y.slice(5, 9)}-04-24`, ds: `${y.slice(5, 9)}-05-15`, exam: `${y.slice(5, 9)}-06-05` },
];

function pdfBuffer(title, lines) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 60 }); const bufs = [];
    doc.on('data', (b) => bufs.push(b)); doc.on('end', () => resolve(Buffer.concat(bufs)));
    doc.font('Times-Bold').fontSize(20).fillColor('#0F2347').text(title);
    doc.moveDown().font('Helvetica').fontSize(11).fillColor('#1C2B45');
    lines.forEach((l) => doc.text(l).moveDown(0.5));
    doc.end();
  });
}

async function seedSchool(c, S, hash, years, idx) {
  const CUR = years[years.length - 1];
  const sRow = (await c.query(`INSERT INTO schools (name, slug, city, address, phone, email, capacity, motto, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now() - interval '3 years') RETURNING id`,
    [S.name, S.slug, S.city, S.address, S.phone, `contact@${S.slug}.demo`, S.sections * 6 * 28 + 20, S.motto])).rows[0];
  const sid = sRow.id;
  const dom = `${S.slug}.demo`;

  /* comptes du personnel */
  const staff = {};
  const mkUser = async (role, email, fn, ln, extra = {}) => (await c.query(`INSERT INTO users (school_id, role, email, password_hash, first_name, last_name, phone, last_login) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [sid, role, email, hash, fn, ln, extra.phone || null, extra.last_login === undefined ? new Date(Date.now() - randInt(0, 3) * 864e5) : extra.last_login])).rows[0].id;
  staff.admin = await mkUser('admin', `admin@${dom}`, 'Sami', `Admin ${S.city}`);
  staff.director = await mkUser('director', `directeur@${dom}`, pick(['Hédi', 'Mounir', 'Leila', 'Samia']), pick(LAST));
  staff.accountant = await mkUser('accountant', `comptable@${dom}`, pick(['Nadia', 'Kamel', 'Olfa', 'Riadh']), pick(LAST));
  await mkUser('admin', `secretariat@${dom}`, 'Secrétariat', S.city);

  /* salles */
  const nClasses = S.sections * 6;
  const roomRows = [];
  for (let i = 1; i <= nClasses + (idx % 2 ? 3 : 1); i++) roomRows.push([sid, `Salle ${String(i).padStart(2, '0')}`, 30, 'Salle de classe', true]);
  roomRows.push([sid, 'Salle informatique', 24, 'Laboratoire', true], [sid, "Salle d'arts", 26, 'Atelier', true], [sid, 'Terrain de sport', 60, 'Sport', true], [sid, 'Bibliothèque', 30, 'Polyvalente', true]);
  const roomIds = await bulk(c, 'rooms', ['school_id', 'name', 'capacity', 'type', 'available'], roomRows, true);
  const classRooms = roomIds.slice(0, nClasses);
  const special = { info: roomIds[roomRows.length - 4], art: roomIds[roomRows.length - 3], eps: roomIds[roomRows.length - 2] };

  /* matières */
  const subjIds = await bulk(c, 'subjects', ['school_id', 'name', 'coefficient', 'level', 'color'], SUBJECTS.map((s) => [sid, s[0], s[1], 'Tous niveaux', s[4]]), true);
  const subj = SUBJECTS.map((s, i) => ({ id: subjIds[i], name: s[0], coef: s[1], hours: s[2], group: s[3] }));

  /* enseignants : dimensionnés selon les heures par groupe */
  const groupHours = {};
  for (let l = 0; l < 6; l++) for (const s of subj) groupHours[s.group] = (groupHours[s.group] || 0) + s.hours[l] * S.sections;
  const teacherRows = []; const teacherGroup = [];
  for (const [g, hrs] of Object.entries(groupHours)) {
    let n = Math.max(1, Math.ceil(hrs / 22));
    if (idx === 1 && g === 'ma') n = Math.max(1, n - 1); // sous-effectif volontaire → surcharge visible
    if (idx === 2 && g === 'fr') n += 1; // sureffectif → sous-charge visible
    for (let k = 0; k < n; k++) {
      const fem = chance(0.6);
      teacherRows.push([sid, pick(fem ? GIRLS : BOYS), pick(LAST), null, `+216 ${randInt(20, 99)} ${randInt(100, 999)} ${randInt(100, 999)}`, GROUPS[g], addDays('2012-09-01', randInt(0, 4000)), g === 'ma' || g === 'ar' ? 24 : 22]);
      teacherGroup.push(g);
    }
  }
  const teacherIds = await bulk(c, 'teachers', ['school_id', 'first_name', 'last_name', 'email', 'phone', 'specialty', 'hire_date', 'max_hours'], teacherRows, true);
  const teachers = teacherIds.map((id, i) => ({ id, group: teacherGroup[i], max: teacherRows[i][7], name: `${teacherRows[i][1]} ${teacherRows[i][2]}`, fn: teacherRows[i][1], ln: teacherRows[i][2] }));

  /* années : classes, élèves, inscriptions */
  const famPool = [];
  const newFamily = () => {
    const ln = pick(LAST); const fn = pick(chance(0.5) ? BOYS : GIRLS);
    const fam = { ln, parent_name: `${chance(0.5) ? pick(BOYS) : pick(GIRLS)} ${ln}`, phone: `+216 ${randInt(20, 99)} ${randInt(100, 999)} ${randInt(100, 999)}`,
      city: pick(S.districts), engagement: rand(), children: [] };
    fam.parent_first = fam.parent_name.split(' ')[0];
    famPool.push(fam); return fam;
  };
  const students = []; // {id, fam, ability, prone, discipline, trend, level, gender}
  const enrollRows = []; const classByYear = {};
  let mat = 0;
  for (let yi = 0; yi < years.length; yi++) {
    const y = years[yi];
    const cRows = [];
    for (let l = 0; l < 6; l++) for (let s = 0; s < S.sections; s++) {
      const sec = 'ABC'[s];
      cRows.push([sid, `${SHORT[l]} ${sec}`, LEVELS[l], sec, l < 2 ? 26 : 28, y, classRooms[l * S.sections + s]]);
    }
    const cIds = await bulk(c, 'classes', ['school_id', 'name', 'level', 'section', 'capacity', 'annee_scolaire', 'room_id'], cRows, true);
    classByYear[y] = cIds.map((id, i) => ({ id, level: Math.floor(i / S.sections), cap: cRows[i][4], name: cRows[i][1], members: [] }));
    const classes = classByYear[y];

    // passage de niveau des élèves de l'année précédente
    if (yi > 0) {
      for (const st of students.filter((x) => x.activeYear === years[yi - 1])) {
        if (st.level === 5) { st.status = 'diplome'; st.activeYear = null; continue; }
        if (!chance(S.renewal - (st.discipline === 'bad' ? 0.12 : 0) - (st.prone > 1.6 ? 0.08 : 0))) { st.status = 'parti'; st.activeYear = null; continue; }
        const repeat = st.lastAvg != null && st.lastAvg < 8.5 && chance(0.5);
        st.level = repeat ? st.level : st.level + 1;
        const cands = classes.filter((k) => k.level === st.level).sort((a, b) => a.members.length - b.members.length);
        cands[0].members.push(st); st.activeYear = y; st.enrollType = 'reinscription';
      }
    }
    // nouvelles inscriptions pour compléter les classes
    for (const k of classes) {
      const fillTarget = k.level === 0 ? 0.92 : 0.86;
      let target = Math.round(k.cap * clamp(fillTarget * (yi === 0 ? 0.92 : S.newGrowth ** yi * 0.92) + gauss(0, 0.06), 0.55, 1.04));
      if (idx === 3 && k.name === '6ème B') target = Math.round(k.cap * 0.58); // classe sous-remplie
      if (idx === 0 && k.name === '1ère A' && y === CUR) target = k.cap + 2; // classe surchargée
      while (k.members.length < target) {
        const fam = chance(0.25) && famPool.length ? pick(famPool) : newFamily();
        if (fam.children.length >= 3) continue;
        const gender = chance(0.5) ? 'F' : 'M';
        const prone = clamp(Math.exp(gauss(0, 0.55)) * S.absence * (fam.engagement < 0.2 ? 1.5 : 1), 0.2, 4);
        const st = {
          fam, gender, fn: pick(gender === 'F' ? GIRLS : BOYS), level: k.level, prone,
          ability: clamp(gauss(12 + S.skill - (prone - 1) * 1.9, 2.5), 4, 18.5),
          trend: chance(0.07) ? -1.4 : gauss(0.05, 0.35), discipline: rand() < S.payment ? 'good' : chance(0.6) ? 'late' : 'bad',
          subjOff: SUBJECTS.map(() => gauss(0, 1.4)), activeYear: y, enrollType: yi === 0 && k.level > 0 ? 'reinscription' : 'nouvelle',
          status: 'actif', birthYear: Number(y.slice(0, 4)) - 6 - k.level - (chance(0.08) ? 1 : 0), entryYear: y,
        };
        fam.children.push(st); k.members.push(st); students.push(st);
      }
    }
    for (const k of classes) for (const st of k.members) { st.classId = k.id; st.classLevel = k.level; (st.history = st.history || []).push({ y, classId: k.id, level: k.level, type: st.enrollType }); }
  }

  /* comptes parents (un par famille) */
  const famWithKids = famPool.filter((f) => f.children.length);
  const parentRows = famWithKids.map((f, i) => {
    const lastLogin = f.engagement < 0.12 ? null : new Date(Date.now() - (f.engagement > 0.5 ? randInt(0, 7) : f.engagement > 0.3 ? randInt(5, 25) : randInt(31, 120)) * 864e5);
    return [sid, 'parent', `parent.${i + 1}@${dom}`, hash, f.parent_first, f.ln, f.phone, lastLogin];
  });
  const parentIds = await bulk(c, 'users', ['school_id', 'role', 'email', 'password_hash', 'first_name', 'last_name', 'phone', 'last_login'], parentRows, true);
  famWithKids.forEach((f, i) => { f.userId = parentIds[i]; f.email = parentRows[i][2]; });

  /* élèves */
  const stRows = students.map((st) => {
    mat++;
    return [sid, st.fam.userId, `${st.entryYear.slice(2, 4)}${String(sid).padStart(2, '0')}${String(mat).padStart(4, '0')}`, st.fn, st.fam.ln,
      `${st.birthYear}-${String(randInt(1, 12)).padStart(2, '0')}-${String(randInt(1, 28)).padStart(2, '0')}`, st.gender, st.fam.city, `${randInt(1, 120)} rue ${pick(['des Jasmins', 'Ibn Sina', 'de la République', 'Habib Bourguiba', 'des Orangers', 'El Farabi', 'de Palestine'])}`,
      st.fam.parent_name, st.fam.phone, `parent@${dom}`, chance(0.08) ? pick(['Asthme léger', 'Allergie aux arachides', 'Port de lunettes', 'Diabète type 1 — suivi', 'Allergie au pollen']) : null,
      st.entryYear, st.activeYear === CUR ? 'actif' : st.status, st.activeYear === CUR ? st.classId : null];
  });
  const stIds = await bulk(c, 'students', ['school_id', 'parent_user_id', 'matricule', 'first_name', 'last_name', 'birth_date', 'gender', 'city', 'address', 'parent_name', 'parent_phone', 'parent_email', 'medical_notes', 'entry_year', 'status', 'class_id'], stRows, true);
  students.forEach((st, i) => { st.id = stIds[i]; });
  await c.query(`UPDATE students s SET parent_email = u.email FROM users u WHERE u.id = s.parent_user_id AND s.school_id=$1`, [sid]);

  /* inscriptions, avec quelques départs/abandons en cours d'année */
  for (const st of students) for (const hh of st.history) {
    let status = 'actif'; let left = null;
    if (hh.y !== CUR && chance(0.012 * st.prone)) { status = chance(0.5) ? 'abandon' : 'parti'; left = `${hh.y.slice(5, 9)}-0${randInt(1, 5)}-${randInt(10, 28)}`; }
    if (hh.y === CUR && chance(0.004 * st.prone)) { status = 'abandon'; left = addDays(TODAY, -randInt(3, 30)); }
    hh.status = status;
    enrollRows.push([sid, st.id, hh.classId, hh.y, hh.type, status, left]);
  }
  await bulk(c, 'enrollments', ['school_id', 'student_id', 'class_id', 'annee_scolaire', 'type', 'status', 'left_at'], enrollRows);
  for (const st of students) { const last = st.history[st.history.length - 1]; if (last.y === CUR && last.status === 'abandon') await c.query(`UPDATE students SET status='abandon' WHERE id=$1`, [st.id]); }

  /* emploi du temps de l'année courante (sans conflit), puis affectations */
  const HOURS = [8, 9, 10, 11, 14, 15, 16];
  const slotsAll = [];
  for (let d = 1; d <= 6; d++) for (const hh of HOURS) if (!(d === 6 && hh >= 14)) slotsAll.push({ d, hh });
  const tBusy = new Map(); const rBusy = new Map(); const tLoad = new Map(teachers.map((t) => [t.id, 0]));
  const tts = [];
  const curClasses = classByYear[CUR];
  // affectation stable classe×groupe → enseignant (comme dans une vraie école)
  const groupTeacher = {};
  for (const k of curClasses) {
    for (const g of Object.keys(GROUPS)) {
      const need = subj.filter((s) => s.group === g).reduce((a, s) => a + s.hours[k.level], 0);
      if (!need) continue;
      const cands = teachers.filter((t) => t.group === g).sort((a, b) => tLoad.get(a.id) - tLoad.get(b.id));
      const t = cands[0]; tLoad.set(t.id, tLoad.get(t.id) + need); groupTeacher[`${k.id}:${g}`] = t;
    }
  }
  for (const k of shuffle([...curClasses])) {
    const units = [];
    for (const s of subj) for (let i = 0; i < s.hours[k.level]; i++) units.push(s);
    units.sort((a, b) => b.hours[k.level] - a.hours[k.level]);
    const cBusy = new Set(); const perDay = {}; const half = {}; const hk = (sl) => `${sl.d}:${sl.hh > 12 ? 'pm' : 'am'}`;
    for (const s of units) {
      const t = groupTeacher[`${k.id}:${s.group}`];
      const room = s.group === 'eps' ? special.eps : s.group === 'info' ? special.info : s.group === 'art' ? special.art : classRooms[k.level * S.sections + 'ABC'.indexOf(k.name.slice(-1))];
      // répartition équilibrée : peu de répétition d'une matière par jour, journées de charge homogène
      const order = shuffle([...slotsAll]).sort((a, b) => (perDay[`${s.id}:${a.d}`] || 0) - (perDay[`${s.id}:${b.d}`] || 0)
        || ((half[hk(a)] || 0) + (a.hh > 12 ? 0.6 : 0) + (a.d === 6 ? 1 : 0)) - ((half[hk(b)] || 0) + (b.hh > 12 ? 0.6 : 0) + (b.d === 6 ? 1 : 0)) || a.hh - b.hh);
      let placed = false;
      for (const pass of [0, 1]) {
        for (const sl of order) {
          const key = `${sl.d}:${sl.hh}`;
          if (cBusy.has(key) || (tBusy.get(t.id) || new Set()).has(key)) continue;
          if (pass === 0 && (rBusy.get(room) || new Set()).has(key)) continue;
          const useRoom = (rBusy.get(room) || new Set()).has(key) ? null : room;
          cBusy.add(key); if (!tBusy.has(t.id)) tBusy.set(t.id, new Set()); tBusy.get(t.id).add(key);
          if (useRoom) { if (!rBusy.has(useRoom)) rBusy.set(useRoom, new Set()); rBusy.get(useRoom).add(key); }
          perDay[`${s.id}:${sl.d}`] = (perDay[`${s.id}:${sl.d}`] || 0) + 1; half[hk(sl)] = (half[hk(sl)] || 0) + 1;
          tts.push([sid, k.id, s.id, t.id, useRoom, sl.d, `${sl.hh}:00`, `${sl.hh + 1}:00`, CUR]);
          placed = true; break;
        }
        if (placed) break;
      }
    }
  }
  // deux conflits volontaires (saisie importée) pour illustrer la détection
  if (idx % 2 === 1 && tts.length > 10) {
    const a = tts[3];
    const other = curClasses.find((k) => k.id !== a[1]);
    tts.push([sid, other.id, a[2], a[3], special.art, a[5], a[6], a[7], CUR]);
  }
  await bulk(c, 'timetable_slots', ['school_id', 'class_id', 'subject_id', 'teacher_id', 'room_id', 'day', 'start_time', 'end_time', 'annee_scolaire'], tts);
  const assign = new Map();
  for (const t of tts) { const k = `${t[3]}:${t[2]}:${t[1]}`; assign.set(k, (assign.get(k) || 0) + 1); }
  await bulk(c, 'teacher_assignments', ['school_id', 'teacher_id', 'subject_id', 'class_id', 'annee_scolaire', 'hours_per_week'],
    [...assign.entries()].map(([k, n]) => { const [t, s, cl] = k.split(':').map(Number); return [sid, t, s, cl, CUR, n]; }));
  // affectations des années passées (même logique simplifiée)
  for (const y of years.slice(0, -1)) {
    const rows = [];
    for (const k of classByYear[y]) for (const s of subj) if (s.hours[k.level]) {
      const t = teachers.filter((x) => x.group === s.group)[k.id % teachers.filter((x) => x.group === s.group).length];
      rows.push([sid, t.id, s.id, k.id, y, s.hours[k.level]]);
    }
    await bulk(c, 'teacher_assignments', ['school_id', 'teacher_id', 'subject_id', 'class_id', 'annee_scolaire', 'hours_per_week'], rows);
  }
  // titulaires
  for (const k of curClasses) { const t = groupTeacher[`${k.id}:ar`]; await c.query(`UPDATE classes SET homeroom_teacher_id=$1 WHERE id=$2`, [t.id, k.id]); }

  /* évaluations et notes */
  for (const y of years) {
    const isCur = y === CUR;
    const evRows = []; const evMeta = [];
    for (const k of classByYear[y]) {
      for (const tr of TRI(y)) {
        if (tr.from > TODAY) continue;
        for (const s of subj) {
          if (!s.hours[k.level]) continue;
          const t = groupTeacher[`${k.id}:${s.group}`] || teachers.find((x) => x.group === s.group);
          const plan = isCur
            ? [['controle', `Contrôle n°1 — ${s.name}`, addDays(tr.ctrl, randInt(-6, 6)), 1], ['devoir_surveille', `Devoir surveillé — ${s.name}`, addDays(tr.ds, randInt(-2, 8)), 1.5], ['examen', `Examen du trimestre ${tr.t}`, addDays(tr.exam, randInt(0, 4)), 2]]
            : [['controle', `Contrôle — ${s.name}`, addDays(tr.ctrl, randInt(-5, 5)), 1], ['examen', `Examen du trimestre ${tr.t}`, addDays(tr.exam, randInt(0, 4)), 2]];
          for (const [type, title, date, w] of plan) {
            if (s.coef === 1 && type === 'devoir_surveille') continue;
            evRows.push([sid, k.id, s.id, t.id, title, type, date, tr.t, 20, w, y]);
            evMeta.push({ k, s, date, t: tr.t });
          }
        }
      }
      // oraux de synthèse en 6ème année (T3)
      if (k.level === 5) {
        const tr = TRI(y)[2]; const s = subj[0];
        evRows.push([sid, k.id, s.id, (groupTeacher[`${k.id}:ar`] || teachers[0]).id, 'Oral de synthèse', 'oral', addDays(tr.exam, -12), 3, 20, 1, y]);
        evMeta.push({ k, s, date: addDays(tr.exam, -12), t: 3 });
      }
    }
    const evIds = await bulk(c, 'evaluations', ['school_id', 'class_id', 'subject_id', 'teacher_id', 'title', 'type', 'date', 'trimester', 'max_score', 'weight', 'annee_scolaire'], evRows, true);
    const gRows = [];
    evIds.forEach((eid, i) => {
      const m = evMeta[i];
      if (m.date > TODAY) return; // évaluations à venir : pas encore notées
      for (const st of m.k.members) {
        const h_ = st.history.find((x) => x.y === y);
        if (h_ && h_.status !== 'actif' && chance(0.6)) continue;
        const yIdx = years.indexOf(y) * 3 + m.t;
        const subjIndex = subj.indexOf(m.s);
        const score = clamp(st.ability + st.subjOff[subjIndex] + st.trend * (yIdx - 1) * 0.5 + gauss(0, 1.9), 0, 20);
        gRows.push([sid, eid, st.id, Math.round(score * 4) / 4, score < 7 && chance(0.4) ? 'Revoir les bases' : score >= 17 && chance(0.3) ? 'Excellent' : null]);
      }
    });
    await bulk(c, 'grades', ['school_id', 'evaluation_id', 'student_id', 'score', 'comment'], gRows);
    // moyenne approx. pour les redoublements
    for (const k of classByYear[y]) for (const st of k.members) st.lastAvg = st.ability + st.trend * (years.indexOf(y) * 3 + 2) * 0.5;
  }

  /* absences et retards */
  for (const y of years) {
    const days = schoolDays(y); const aRows = [];
    for (const k of classByYear[y]) for (const st of k.members) {
      const nAbs = Math.round(Math.max(0, gauss(6.5 * st.prone, 2)) * (days.length / 200));
      const nLate = Math.round(Math.max(0, gauss(2.2 * st.prone, 1.2)) * (days.length / 200));
      const used = new Set();
      for (let i = 0; i < nAbs + nLate; i++) {
        let d = pick(days); if (used.has(d) || !d) continue; used.add(d);
        const late = i >= nAbs;
        const justified = late ? chance(0.3) : chance(st.fam.engagement > 0.35 ? 0.7 : 0.25);
        aRows.push([sid, st.id, k.id, d, late ? 'Matin' : pick(['Journée', 'Journée', 'Matin', 'Après-midi']), late ? 'retard' : 'absence', late ? randInt(5, 40) : null,
          justified, justified ? pick(['Certificat médical', 'Rendez-vous médical', 'Raison familiale', 'Maladie', 'Transport']) : null, y, staff.admin]);
      }
    }
    await bulk(c, 'absences', ['school_id', 'student_id', 'class_id', 'date', 'period', 'type', 'minutes', 'justified', 'justification', 'annee_scolaire', 'recorded_by'], aRows);
  }

  /* grille tarifaire, paiements, dépenses */
  let receipt = 0;
  for (let yi = 0; yi < years.length; yi++) {
    const y = years[yi]; const f = 1 + 0.05 * yi; const y0 = y.slice(0, 4); const y1 = y.slice(5, 9);
    const fees = [['Frais d\'inscription', 'inscription', 250 * f, `${y0}-09-10`], ['Scolarité — 1re tranche', 'scolarite', 1050 * f, `${y0}-09-30`],
      ['Scolarité — 2e tranche', 'scolarite', 1050 * f, `${y1}-01-15`], ['Scolarité — 3e tranche', 'scolarite', 1050 * f, `${y1}-04-15`]].map((x) => [x[0], x[1], Math.round(x[2] / 5) * 5, x[3]]);
    await bulk(c, 'fee_grid', ['school_id', 'annee_scolaire', 'label', 'category', 'amount', 'due_date'], fees.map((x) => [sid, y, x[0], x[1], x[2], x[3]]));
    const pRows = [];
    for (const k of classByYear[y]) for (const st of k.members) {
      const h_ = st.history.find((x) => x.y === y);
      for (const [label, , amount, due] of fees) {
        let date; let amt = amount;
        if (st.discipline === 'good') date = addDays(due, randInt(-12, 6));
        else if (st.discipline === 'late') date = addDays(due, randInt(10, 70));
        else { if (chance(0.45)) continue; date = addDays(due, randInt(25, 120)); if (chance(0.5)) amt = Math.round(amount * 0.5); }
        if (h_ && h_.status !== 'actif' && date > (h_.status && `${y1}-01-01`)) continue;
        if (date < `${y0}-09-01`) date = addDays(`${y0}-09-01`, randInt(0, 9));
        if (date > TODAY || date > `${y1}-07-31`) continue;
        const method = rand() < 0.45 ? 'especes' : rand() < 0.6 ? 'virement' : rand() < 0.6 ? 'mobile_money' : 'cheque';
        receipt++;
        pRows.push([sid, st.id, amt, method, date, method === 'virement' ? `VIR${randInt(100000, 999999)}` : method === 'cheque' ? `CHQ${randInt(1000000, 9999999)}` : null, label, y,
          `R${date.slice(0, 4)}-${String(sid).padStart(2, '0')}-${String(receipt).padStart(5, '0')}`, staff.accountant]);
      }
    }
    await bulk(c, 'payments', ['school_id', 'student_id', 'amount', 'method', 'date', 'reference', 'label', 'annee_scolaire', 'receipt_number', 'recorded_by'], pRows);
    // dépenses mensuelles
    const eRows = [];
    for (let m = 0; m < 12; m++) {
      const d = iso(new Date(Number(y0), 8 + m, 28));
      if (d > TODAY) break;
      eRows.push([sid, y, 'Salaires', 'Salaires enseignants', Math.round(teachers.length * 2150 * f), d]);
      eRows.push([sid, y, 'Salaires', 'Personnel administratif et de service', Math.round((5 + S.sections) * 1500 * f), d]);
      eRows.push([sid, y, 'Charges', 'Électricité, eau, internet', Math.round(gauss(3800, 500) * f * (m >= 10 ? 0.5 : 1)), d]);
      eRows.push([sid, y, 'Loyer & entretien', 'Loyer et maintenance', Math.round((9000 + S.sections * 3000) * f), d]);
      if (m < 10) eRows.push([sid, y, 'Activités & transport', 'Transport scolaire et activités', Math.round((6000 + S.sections * 2500) * f), d]);
      if (m % 3 === 0) eRows.push([sid, y, 'Fournitures', 'Fournitures pédagogiques', Math.round(gauss(3800, 700) * f), d]);
      if (m === 0) eRows.push([sid, y, 'Investissement', 'Équipement informatique / mobilier', Math.round(gauss(14000, 3000) * f), addDays(d, -20)]);
    }
    await bulk(c, 'expenses', ['school_id', 'annee_scolaire', 'category', 'label', 'amount', 'date'], eRows);
  }

  /* absences enseignants + remplacements */
  const taRows = [];
  for (const y of years) {
    const days = schoolDays(y);
    for (let i = 0; i < Math.round(days.length / 14); i++) {
      const t = pick(teachers); const rep = chance(0.7) ? pick(teachers.filter((x) => x.id !== t.id)) : null;
      taRows.push([sid, t.id, pick(days), pick([2, 4, 4, 7]), pick(['Maladie', 'Formation pédagogique', 'Raison familiale', 'Congé', 'Réunion inspection']), rep ? rep.id : null, y]);
    }
  }
  await bulk(c, 'teacher_absences', ['school_id', 'teacher_id', 'date', 'hours', 'reason', 'replaced_by', 'annee_scolaire'], taRows);

  /* comptes de démonstration : enseignant, parent, élève */
  const mathTeachers = teachers.filter((t) => t.group === 'ma');
  const demoT = mathTeachers.sort((a, b) => (tBusy.get(b.id) || new Set()).size - (tBusy.get(a.id) || new Set()).size)[0];
  const tUser = await mkUser('teacher', `enseignant@${dom}`, demoT.fn, demoT.ln);
  await c.query(`UPDATE teachers SET user_id=$1, email=$2 WHERE id=$3`, [tUser, `enseignant@${dom}`, demoT.id]);
  // autres enseignants : comptes nominatifs
  for (const t of teachers.filter((x) => x.id !== demoT.id)) {
    const em = `${t.fn.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}.${t.id}@${dom}`;
    const u = await mkUser('teacher', em, t.fn, t.ln);
    await c.query(`UPDATE teachers SET user_id=$1, email=$2 WHERE id=$3`, [u, em, t.id]);
  }
  const demoClasses = curClasses.filter((k) => tts.some((x) => x[1] === k.id && x[3] === demoT.id)).sort((a, b) => b.level - a.level);
  const demoClass = demoClasses[0];
  const kid1 = demoClass.members.find((m) => m.history[m.history.length - 1].status === 'actif');
  const otherClass = curClasses.find((k) => k.level === Math.max(0, demoClass.level - 3)) || curClasses[0];
  const kid2 = otherClass.members.find((m) => m.history[m.history.length - 1].status === 'actif' && m.fam !== kid1.fam);
  const pUser = await mkUser('parent', `parent@${dom}`, kid1.fam.parent_first, kid1.fam.ln, { phone: kid1.fam.phone, last_login: new Date() });
  await c.query(`UPDATE students SET parent_user_id=$1, parent_email=$2, last_name=$3, parent_name=$4 WHERE id = ANY($5)`, [pUser, `parent@${dom}`, kid1.fam.ln, kid1.fam.parent_name, [kid1.id, kid2.id]]);
  const sUser = await mkUser('student', `eleve@${dom}`, kid1.fn, kid1.fam.ln);
  await c.query(`UPDATE students SET user_id=$1 WHERE id=$2`, [sUser, kid1.id]);
  // quelques comptes élèves supplémentaires
  for (const st of shuffle(curClasses.flatMap((k) => k.members).filter((m) => m !== kid1 && m.level >= 3)).slice(0, 15)) {
    const u = await mkUser('student', `eleve.${st.id}@${dom}`, st.fn, st.fam.ln);
    await c.query(`UPDATE students SET user_id=$1 WHERE id=$2`, [u, st.id]);
  }
  kid1.fam.userId = pUser;

  /* devoirs (année courante) */
  const consigne = await pdfBuffer('Consignes du devoir', ['Lisez attentivement l\'énoncé.', 'Rédigez vos réponses proprement.', 'Rendez votre travail en PDF ou en photo lisible avant la date limite.']);
  const corrige = await pdfBuffer('Corrigé', ['Exercice 1 : voir la méthode vue en classe.', 'Exercice 2 : résultat attendu = 42.', 'Barème : 10 points par exercice.']);
  const devoirPdf = await pdfBuffer('Mon devoir', ['Travail rendu par l\'élève (démonstration).']);
  const f1 = (await c.query(`INSERT INTO files (school_id, filename, mime, size, data, uploaded_by) VALUES ($1,'consignes.pdf','application/pdf',$2,$3,$4) RETURNING id`, [sid, consigne.length, consigne, tUser])).rows[0].id;
  const f2 = (await c.query(`INSERT INTO files (school_id, filename, mime, size, data, uploaded_by) VALUES ($1,'corrige.pdf','application/pdf',$2,$3,$4) RETURNING id`, [sid, corrige.length, corrige, tUser])).rows[0].id;
  const f3 = (await c.query(`INSERT INTO files (school_id, filename, mime, size, data, uploaded_by) VALUES ($1,'mon-devoir.pdf','application/pdf',$2,$3,$4) RETURNING id`, [sid, devoirPdf.length, devoirPdf, tUser])).rows[0].id;
  const HW = { 'Mathématiques': ['Exercices sur les fractions', 'Problèmes de proportionnalité', 'Géométrie : les angles', 'Tables de multiplication', 'Mesures de longueurs'],
    'Langue française': ['Rédaction : mes vacances', 'Conjugaison au passé composé', 'Lecture : chapitre 3', 'Dictée préparée'],
    'Langue arabe': ['Expression écrite', 'Récitation du poème', 'Grammaire : la phrase nominale', 'Lecture et compréhension'],
    'Éveil scientifique': ['Le cycle de l\'eau', 'Les états de la matière', 'Exposé : les plantes'], 'Langue anglaise': ['Vocabulary: my family', 'Reading: at school'] };
  const ycur = CUR.slice(0, 4);
  for (const k of curClasses) {
    for (const [sname, titles] of Object.entries(HW)) {
      const s = subj.find((x) => x.name === sname); if (!s.hours[k.level]) continue;
      const t = groupTeacher[`${k.id}:${s.group}`];
      const n = sname === 'Mathématiques' || sname === 'Langue française' ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const due = new Date(`${ycur}-09-25T17:00:00`); due.setDate(due.getDate() + randInt(0, 78)); if (due.getDay() === 0) due.setDate(due.getDate() + 1);
        const hw = (await c.query(`INSERT INTO homeworks (school_id, class_id, subject_id, teacher_id, title, description, due_date, max_score, annee_scolaire, created_at, correction_file_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7,20,$8,$9,$10) RETURNING id, due_date`,
        [sid, k.id, s.id, t.id, pick(titles), 'Travail à réaliser à la maison. Consignes détaillées dans le fichier joint.', due, CUR, new Date(due.getTime() - randInt(5, 12) * 864e5),
          due < new Date() && chance(0.6) ? f2 : null])).rows[0];
        await c.query(`INSERT INTO homework_files VALUES ($1,$2)`, [hw.id, f1]);
        if (due < new Date(Date.now() + 2 * 864e5)) {
          for (const st of k.members) {
            if (!chance(clamp(0.55 + st.fam.engagement * 0.4, 0, 0.97))) continue;
            const late = chance(0.1);
            const subAt = new Date(due.getTime() + (late ? randInt(1, 48) : -randInt(1, 96)) * 3600e3);
            if (subAt > new Date()) continue;
            const graded = due < new Date() && chance(0.75);
            const sc = graded ? Math.round(clamp(st.ability + gauss(0.5, 2.5), 2, 20) * 2) / 2 : null;
            const sub = (await c.query(`INSERT INTO submissions (school_id, homework_id, student_id, submitted_at, score, comment, graded_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
              [sid, hw.id, st.id, subAt, sc, graded ? pick(['Bon travail', 'Attention aux erreurs de calcul', 'Très bien', 'Soigner la présentation', 'Peut mieux faire']) : null, graded ? new Date(due.getTime() + 2 * 864e5) : null])).rows[0];
            await c.query(`INSERT INTO submission_files VALUES ($1,$2)`, [sub.id, f3]);
          }
        }
      }
    }
  }

  /* calendrier scolaire */
  const y0 = CUR.slice(0, 4); const y1 = CUR.slice(5, 9);
  const ev = [
    ['Rentrée scolaire', 'evenement', `${y0}-09-15 08:00`, null, null],
    ["Vacances de mi-trimestre", 'vacances', `${y0}-10-28 00:00`, `${y0}-11-02 23:00`, null],
    ['Réunion parents-enseignants', 'reunion', addDays(TODAY, 9) + ' 17:00', addDays(TODAY, 9) + ' 19:00', null],
    ['Semaine des examens du 1er trimestre', 'examen', `${y0}-12-01 08:00`, `${y0}-12-06 12:00`, null],
    ["Vacances d'hiver", 'vacances', `${y0}-12-21 00:00`, `${y1}-01-02 23:00`, null],
    ['Sortie pédagogique — musée', 'sortie', addDays(TODAY, 4) + ' 09:00', addDays(TODAY, 4) + ' 13:00', curClasses[curClasses.length - 1].id],
    ['Journée sportive', 'evenement', addDays(TODAY, 16) + ' 08:30', addDays(TODAY, 16) + ' 12:30', null],
    ['Oraux de synthèse — 6ème année', 'oral', `${y1}-05-25 08:00`, `${y1}-05-29 12:00`, null],
    ['Examens du 2e trimestre', 'examen', `${y1}-03-09 08:00`, `${y1}-03-13 12:00`, null],
    ['Fête de fin d\'année', 'evenement', `${y1}-06-20 16:00`, `${y1}-06-20 20:00`, null],
  ];
  for (const k of curClasses.filter((x) => x.level === 5)) ev.push([`Oral de synthèse blanc — ${k.name}`, 'oral', addDays(TODAY, 11) + ' 09:00', addDays(TODAY, 11) + ' 11:00', k.id]);
  await bulk(c, 'calendar_events', ['school_id', 'title', 'type', 'start_date', 'end_date', 'class_id', 'annee_scolaire', 'created_by'], ev.map((e) => [sid, e[0], e[1], e[2], e[3], e[4], CUR, staff.admin]));

  /* annonces */
  const anns = [
    ['Bienvenue pour cette nouvelle année scolaire', 'Toute l\'équipe pédagogique souhaite une excellente rentrée à nos élèves et à leurs familles.', 'all', `${y0}-09-14 18:00`],
    ['Calendrier des examens du 1er trimestre', 'Les examens du premier trimestre se dérouleront du 1er au 6 décembre. Le calendrier détaillé est disponible dans l\'onglet Calendrier.', 'parents', addDays(TODAY, -6) + ' 10:00'],
    ['Réunion pédagogique', 'Réunion de l\'équipe enseignante mercredi à 14h en salle polyvalente.', 'teachers', addDays(TODAY, -3) + ' 09:00'],
    ['Rappel : 2e tranche de scolarité', 'La deuxième tranche des frais de scolarité est exigible au 15 janvier.', 'parents', addDays(TODAY, -1) + ' 11:00'],
  ];
  const annIds = [];
  for (const a of anns) annIds.push((await c.query(`INSERT INTO announcements (school_id, author_id, title, body, audience, published_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [sid, staff.director, a[0], a[1], a[2], a[3]])).rows[0].id);

  /* messages et notifications (année courante) */
  const curStudents = curClasses.flatMap((k) => k.members.map((m) => ({ ...m, classId: k.id, className: k.name })));
  const families = [...new Map(curStudents.map((s) => [s.fam.userId, s])).values()].filter((s) => s.fam.userId);
  const readProb = (f) => (f.engagement < 0.12 ? 0 : f.engagement < 0.3 ? 0.25 : f.engagement < 0.5 ? 0.6 : 0.93);
  const nRows = []; const mrRows = [];
  const startCur = new Date(`${y0}-09-15T08:00:00`).getTime();
  const span = Date.now() - startCur;
  const SUBJ_MSG = ['Suivi du travail en classe', 'Comportement en classe', 'Oubli de matériel', 'Félicitations pour les progrès', 'Absence de devoir', 'Rendez-vous souhaité', 'Information sortie pédagogique'];
  for (let i = 0; i < 110 + S.sections * 20; i++) {
    const fam = pick(families); const kidT = groupTeacher[`${fam.classId}:${pick(['ar', 'ma', 'fr'])}`];
    const tu = (await c.query(`SELECT user_id FROM teachers WHERE id=$1`, [kidT.id])).rows[0].user_id;
    const sender = chance(0.55) ? tu : chance(0.5) ? staff.admin : staff.director;
    const at = new Date(startCur + rand() * span);
    const m = (await c.query(`INSERT INTO messages (school_id, sender_id, subject, body, student_id, status, sent_at, created_at) VALUES ($1,$2,$3,$4,$5,'sent',$6,$6) RETURNING id`,
      [sid, sender, `${pick(SUBJ_MSG)} — ${fam.fn}`, `Bonjour,\n\nJe souhaitais vous informer au sujet de ${fam.fn}. N'hésitez pas à me répondre via la messagerie.\n\nCordialement.`, fam.id, at])).rows[0];
    const read = chance(readProb(fam.fam));
    mrRows.push([m.id, fam.fam.userId, read ? new Date(at.getTime() + randInt(1, 72) * 3600e3) : null]);
    if (read && chance(0.35)) {
      const at2 = new Date(at.getTime() + randInt(2, 48) * 3600e3);
      if (at2 < new Date()) {
        const rep = (await c.query(`INSERT INTO messages (school_id, sender_id, subject, body, student_id, thread_id, status, sent_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,'sent',$7,$7) RETURNING id`,
          [sid, fam.fam.userId, 'Re: suivi', 'Merci pour votre message, nous en prenons bonne note.', fam.id, m.id, at2])).rows[0];
        mrRows.push([rep.id, sender, chance(0.9) ? new Date(at2.getTime() + 3600e3) : null]);
      }
    }
  }
  await bulk(c, 'message_recipients', ['message_id', 'user_id', 'read_at'], mrRows);
  for (const f of families) {
    const n = randInt(5, 11);
    for (let i = 0; i < n; i++) {
      const at = new Date(startCur + rand() * span);
      const [type, title] = pick([['note', 'Nouvelle note publiée'], ['devoir', 'Nouveau devoir publié'], ['annonce', 'Nouvelle annonce'], ['absence', `Absence de ${f.fn}`], ['message', 'Nouveau message']]);
      nRows.push([sid, f.fam.userId, type, title, null, '/', chance(readProb(f.fam)) ? new Date(at.getTime() + randInt(1, 48) * 3600e3) : null, at]);
    }
  }
  await bulk(c, 'notifications', ['school_id', 'user_id', 'type', 'title', 'body', 'link', 'read_at', 'created_at'], nRows);
  await bulk(c, 'delivery_log', ['school_id', 'recipient_id', 'channel', 'subject', 'status', 'created_at'], nRows.map((n) => [sid, n[1], pick(['in_app', 'email', 'push']), n[3], chance(0.97) ? 'envoye' : 'echec', n[7]]));
  const arRows = [];
  for (const f of families) for (const a of annIds.slice(0, 2).concat(annIds[3])) if (chance(readProb(f.fam))) arRows.push([a, f.fam.userId]);
  await bulk(c, 'announcement_reads', ['announcement_id', 'user_id'], arRows);

  // conversation de démonstration enseignant ↔ parent
  const t0 = new Date(Date.now() - 5 * 864e5);
  const m1 = (await c.query(`INSERT INTO messages (school_id, sender_id, subject, body, student_id, status, sent_at, created_at) VALUES ($1,$2,$3,$4,$5,'sent',$6,$6) RETURNING id`,
    [sid, tUser, `Progrès de ${kid1.fn} en mathématiques`, `Bonjour,\n\n${kid1.fn} a fait de beaux progrès sur les fractions ces dernières semaines. Je vous encourage à poursuivre les exercices à la maison.\n\nBien cordialement.`, kid1.id, t0])).rows[0].id;
  await c.query(`INSERT INTO message_recipients (message_id, user_id, read_at) VALUES ($1,$2,$3)`, [m1, pUser, new Date(t0.getTime() + 3 * 3600e3)]);
  const m2 = (await c.query(`INSERT INTO messages (school_id, sender_id, subject, body, student_id, thread_id, status, sent_at, created_at) VALUES ($1,$2,'Re: Progrès en mathématiques',$3,$4,$5,'sent',$6,$6) RETURNING id`,
    [sid, pUser, 'Merci beaucoup pour ce retour. Nous continuerons à travailler ensemble à la maison.', kid1.id, m1, new Date(t0.getTime() + 5 * 3600e3)])).rows[0].id;
  await c.query(`INSERT INTO message_recipients (message_id, user_id, read_at) VALUES ($1,$2,now())`, [m2, tUser]);
  const m3 = (await c.query(`INSERT INTO messages (school_id, sender_id, subject, body, status, sent_at, created_at) VALUES ($1,$2,'Inscription aux activités du club',$3,'sent',now() - interval '1 day', now() - interval '1 day') RETURNING id`,
    [sid, staff.admin, 'Bonjour,\n\nLes inscriptions au club de lecture et au club de robotique sont ouvertes jusqu\'à vendredi.\n\nL\'administration'])).rows[0].id;
  await c.query(`INSERT INTO message_recipients (message_id, user_id) VALUES ($1,$2),($1,$3)`, [m3, pUser, sUser]);
  await c.query(`INSERT INTO messages (school_id, sender_id, subject, body, status, draft_recipients) VALUES ($1,$2,'Brouillon — sortie au musée','Chers parents, la sortie pédagogique aura lieu…','draft',$3)`, [sid, tUser, [pUser]]);
  await c.query(`INSERT INTO notifications (school_id, user_id, type, title, body, link) VALUES ($1,$2,'message','Nouveau message de l''administration','Inscription aux activités du club','/messages'),
    ($1,$2,'devoir','Nouveau devoir publié','Mathématiques','/devoirs'), ($1,$3,'depot','Travail déposé','Un élève a rendu son devoir','/devoirs')`, [sid, pUser, tUser]);

  /* réclamations */
  const CAT = ['Pédagogie', 'Transport', 'Cantine', 'Facturation', 'Comportement', 'Infrastructure'];
  const cRows = [];
  for (let i = 0; i < 8 + S.sections * 3; i++) {
    const f = pick(families); const st = pick(['ouverte', 'en_cours', 'resolue', 'resolue']);
    const at = new Date(startCur + rand() * span);
    cRows.push([sid, f.fam.userId, f.id, pick(CAT), pick(['Demande de rendez-vous', 'Erreur sur le reçu', 'Retard du bus scolaire', 'Charge de travail trop importante', 'Problème de climatisation en classe', 'Contestation d\'une note']),
      'Bonjour, je souhaiterais attirer votre attention sur ce point. Merci de votre retour.', st, st === 'resolue' ? 'Le nécessaire a été fait. Merci pour votre signalement.' : st === 'en_cours' ? 'Votre demande est en cours de traitement.' : null,
      st === 'resolue' ? new Date(at.getTime() + randInt(1, 9) * 864e5) : null, at]);
  }
  await bulk(c, 'complaints', ['school_id', 'parent_id', 'student_id', 'category', 'subject', 'body', 'status', 'response', 'resolved_at', 'created_at'], cRows);

  /* pré-inscriptions en attente */
  const piRows = [];
  for (let i = 0; i < randInt(4, 7); i++) {
    const g = chance(0.5) ? 'F' : 'M'; const ln = pick(LAST);
    piRows.push([sid, pick(g === 'F' ? GIRLS : BOYS), ln, `${Number(y0) - 6}-${String(randInt(1, 12)).padStart(2, '0')}-10`, g, chance(0.7) ? LEVELS[0] : pick(LEVELS), `${pick(BOYS)} ${ln}`, `famille.${ln.toLowerCase().replace(/[^a-z]/g, '')}${i}@exemple.demo`, `+216 ${randInt(20, 99)} ${randInt(100, 999)} ${randInt(100, 999)}`, pick(S.districts), null, new Date(Date.now() - randInt(0, 20) * 864e5)]);
  }
  await bulk(c, 'preinscriptions', ['school_id', 'child_first_name', 'child_last_name', 'birth_date', 'gender', 'level', 'parent_name', 'parent_email', 'parent_phone', 'city', 'medical_notes', 'created_at'], piRows);

  return { sid, name: S.name, slug: S.slug, students: students.filter((s) => s.activeYear === CUR).length, demo: { teacher: demoT.name, student: `${kid1.fn} ${kid1.fam.ln}`, class: demoClass.name, kid2: `${kid2.fn} (${otherClass.name})` } };
}

async function run() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  const hash = bcrypt.hashSync(PASSWORD, 10);
  const CUR = currentYear();
  const years = [prevYear(prevYear(prevYear(CUR))), prevYear(prevYear(CUR)), prevYear(CUR), CUR];
  const c = await pool.connect();
  const summary = [];
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO users (school_id, role, email, password_hash, first_name, last_name, last_login) VALUES (NULL,'superadmin','superadmin@scolaris.demo',$1,'Super','Administrateur',now())`, [hash]);
    for (let i = 0; i < SCHOOLS.length; i++) {
      const t = Date.now();
      summary.push(await seedSchool(c, SCHOOLS[i], hash, years, i));
      console.log(`  ✓ ${SCHOOLS[i].name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  await pool.query('ANALYZE');
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

module.exports = { run, SCHOOLS, PASSWORD };
if (require.main === module) run().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
