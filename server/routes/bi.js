const express = require('express');
const { one, all } = require('../db');
const { h, fail, notify, currentYear, prevYear, nextYear, audit } = require('../util');
const { allow } = require('../auth');
const { subjectAverages, generalAverages, balances } = require('../stats');

const r = express.Router();
r.use(allow('admin', 'director', 'accountant'));

/* ---------- utilitaires statistiques ---------- */
const round = (x, d = 2) => (x == null || Number.isNaN(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
function linreg(points) { // [{x,y}]
  const n = points.length;
  if (n < 2) return { a: 0, b: n ? points[0].y : 0, predict: () => (n ? points[0].y : 0), r2: 0 };
  const mx = mean(points.map((p) => p.x)), my = mean(points.map((p) => p.y));
  let sxy = 0, sxx = 0, syy = 0;
  for (const p of points) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; }
  const a = sxx ? sxy / sxx : 0; const b = my - a * mx;
  return { a, b, predict: (x) => a * x + b, r2: syy ? (sxy * sxy) / (sxx * syy) : 1 };
}
function pearson(xs, ys) {
  const n = xs.length; if (n < 3) return null;
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
const yearStart = (ay) => `${ay.slice(0, 4)}-09-15`;
const yearEnd = (ay) => `${ay.slice(5, 9)}-06-30`;
function schoolDays(ay) {
  const s = new Date(yearStart(ay)); const e = new Date(Math.min(Date.now(), new Date(yearEnd(ay)).getTime()));
  let n = 0; for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) if (d.getDay() !== 0) n++;
  return Math.max(n, 1);
}
const MONTHS = ['Sept', 'Oct', 'Nov', 'Déc', 'Janv', 'Févr', 'Mars', 'Avr', 'Mai', 'Juin', 'Juil', 'Août'];
const monthIdx = (dateStr) => { const m = Number(dateStr.slice(5, 7)); return (m + 3) % 12; }; // Sept=0
const years = async (sid) => (await all(`SELECT DISTINCT annee_scolaire FROM enrollments WHERE school_id=$1 ORDER BY 1`, [sid])).map((x) => x.annee_scolaire);

const enrolledCount = async (sid, y) => (await one(`SELECT count(*)::int n FROM enrollments WHERE school_id=$1 AND annee_scolaire=$2 AND status='actif'`, [sid, y])).n;

/* ===== 1. Vue globale ===== */
async function general(sid, y) {
  const school = await one(`SELECT capacity, name FROM schools WHERE id=$1`, [sid]);
  const [counts, byLevel, byClass, evo] = await Promise.all([
    one(`SELECT (SELECT count(*) FROM enrollments WHERE school_id=$1 AND annee_scolaire=$2 AND status='actif')::int students,
      (SELECT count(DISTINCT teacher_id) FROM timetable_slots WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL)::int active_teachers,
      (SELECT count(*) FROM teachers WHERE school_id=$1 AND deleted_at IS NULL)::int teachers,
      (SELECT count(*) FROM classes WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL)::int classes,
      (SELECT count(*) FROM rooms WHERE school_id=$1 AND deleted_at IS NULL)::int rooms,
      (SELECT COALESCE(sum(capacity),0) FROM classes WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL)::int class_capacity,
      (SELECT count(*) FILTER (WHERE s.gender='F') FROM enrollments e JOIN students s ON s.id=e.student_id WHERE e.school_id=$1 AND e.annee_scolaire=$2 AND e.status='actif')::int girls`, [sid, y]),
    all(`SELECT c.level, sum(x.n)::int AS students, count(*)::int AS classes, sum(c.capacity)::int AS cap
      FROM classes c CROSS JOIN LATERAL (SELECT count(*) n FROM enrollments e WHERE e.class_id=c.id AND e.status='actif') x
      WHERE c.school_id=$1 AND c.annee_scolaire=$2 AND c.deleted_at IS NULL GROUP BY c.level ORDER BY c.level`, [sid, y]),
    all(`SELECT c.id, c.name, c.level, c.capacity, count(e.id)::int AS students
      FROM classes c LEFT JOIN enrollments e ON e.class_id=c.id AND e.status='actif'
      WHERE c.school_id=$1 AND c.annee_scolaire=$2 AND c.deleted_at IS NULL GROUP BY c.id ORDER BY c.level, c.name`, [sid, y]),
    all(`SELECT annee_scolaire AS year, count(*)::int AS total, count(*) FILTER (WHERE type='nouvelle')::int AS new_students
      FROM enrollments WHERE school_id=$1 GROUP BY 1 ORDER BY 1`, [sid]),
  ]);
  const classes = byClass.map((c) => ({ ...c, fill: round((c.students / c.capacity) * 100, 1) }));
  const alerts = [
    ...classes.filter((c) => c.fill >= 100).map((c) => ({ level: 'danger', text: `${c.name} est surchargée : ${c.students}/${c.capacity} élèves (${c.fill}%)` })),
    ...classes.filter((c) => c.fill >= 92 && c.fill < 100).map((c) => ({ level: 'warning', text: `${c.name} est presque pleine : ${c.students}/${c.capacity}` })),
    ...classes.filter((c) => c.fill < 65).map((c) => ({ level: 'info', text: `${c.name} est sous-remplie : ${c.students}/${c.capacity} (${c.fill}%) — envisager une fusion` })),
  ];
  return {
    counts: { ...counts, school_capacity: school.capacity, fill_rate: round((counts.students / school.capacity) * 100, 1), class_fill_rate: round((counts.students / (counts.class_capacity || 1)) * 100, 1), ratio: round(counts.students / (counts.active_teachers || 1), 1) },
    byLevel, classes, evolution: evo, alerts,
  };
}

/* ===== 2. Finances ===== */
async function finance(sid, y) {
  const py = prevYear(y);
  const [bals, fees, monthly, prevMonthly, methods, expenses] = await Promise.all([
    balances(sid, y),
    all(`SELECT label, amount::float, due_date FROM fee_grid WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL ORDER BY due_date`, [sid, y]),
    all(`SELECT to_char(date,'YYYY-MM') AS ym, sum(amount)::float AS total, count(*)::int AS n FROM payments WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL GROUP BY 1 ORDER BY 1`, [sid, y]),
    all(`SELECT to_char(date,'YYYY-MM') AS ym, sum(amount)::float AS total FROM payments WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL GROUP BY 1 ORDER BY 1`, [sid, py]),
    all(`SELECT method, sum(amount)::float AS total, count(*)::int n FROM payments WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL GROUP BY 1 ORDER BY 2 DESC`, [sid, y]),
    all(`SELECT category, sum(amount)::float AS total FROM expenses WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL GROUP BY 1 ORDER BY 2 DESC`, [sid, y]),
  ]);
  const expected = bals.reduce((s, b) => s + b.total_due, 0);
  const dueToDate = bals.reduce((s, b) => s + b.due_to_date, 0);
  const collected = bals.reduce((s, b) => s + b.paid, 0);
  const late = bals.filter((b) => b.overdue > 0).sort((a, b) => b.overdue - a.overdue);
  // série mensuelle Sept→Août + prévision
  const series = MONTHS.map((m, i) => ({ month: m, actual: 0, previous: 0, forecast: null }));
  monthly.forEach((x) => { series[monthIdx(x.ym + '-01')].actual = round(x.total, 0); });
  prevMonthly.forEach((x) => { series[monthIdx(x.ym + '-01')].previous = round(x.total, 0); });
  const nowIdx = y === currentYear() ? monthIdx(new Date().toISOString().slice(0, 10)) : 11;
  const ytd = series.slice(0, nowIdx + 1).reduce((s, x) => s + x.actual, 0);
  const prevYtd = series.slice(0, nowIdx + 1).reduce((s, x) => s + x.previous, 0);
  const growth = prevYtd ? ytd / prevYtd : 1;
  // prévision : (mois N-1) × croissance observée, plafonnée par le reste à encaisser
  let remainingCap = Math.max(expected - collected, 0);
  for (let i = nowIdx + 1; i < 12; i++) {
    const f = Math.min(series[i].previous * growth, remainingCap);
    series[i].forecast = round(f, 0); remainingCap -= f;
  }
  if (nowIdx < 11) series[nowIdx].forecast = series[nowIdx].actual;
  const forecastRest = series.reduce((s, x, i) => s + (i > nowIdx ? x.forecast || 0 : 0), 0);
  const totalExp = expenses.reduce((s, e) => s + e.total, 0);
  return {
    kpis: {
      expected: round(expected, 0), collected: round(collected, 0), remaining: round(expected - collected, 0), due_to_date: round(dueToDate, 0),
      recovery_rate: round((collected / (expected || 1)) * 100, 1), recovery_to_date: round((collected / (dueToDate || 1)) * 100, 1),
      late_count: late.length, overdue_total: round(late.reduce((s, b) => s + b.overdue, 0), 0), growth: round((growth - 1) * 100, 1),
      forecast_rest: round(forecastRest, 0), projected_total: round(collected + forecastRest, 0), expenses: round(totalExp, 0),
    },
    fees, series, methods, expenses, late: late.slice(0, 60),
  };
}

/* ===== 3. Pédagogie ===== */
async function pedagogy(sid, y, tri) {
  const [subs, gens, subjects, classes] = await Promise.all([
    subjectAverages(sid, y, { trimester: tri }), generalAverages(sid, y, {}),
    all(`SELECT id, name, coefficient FROM subjects WHERE school_id=$1 AND deleted_at IS NULL`, [sid]),
    all(`SELECT id, name, level FROM classes WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL ORDER BY level, name`, [sid, y]),
  ]);
  const trimesters = [...new Set(gens.map((g) => g.trimester))].sort();
  const T = tri || (trimesters.length ? trimesters[trimesters.length - 1] : 1);
  const genT = gens.filter((g) => g.trimester === T);
  const studentRows = await all(`SELECT s.id, s.first_name, s.last_name, c.name AS class_name, c.level FROM enrollments e JOIN students s ON s.id=e.student_id JOIN classes c ON c.id=e.class_id WHERE e.school_id=$1 AND e.annee_scolaire=$2`, [sid, y]);
  const sMap = new Map(studentRows.map((s) => [s.id, s]));
  const byClass = classes.map((c) => {
    const g = genT.filter((x) => x.class_id === c.id);
    return { id: c.id, name: c.name, level: c.level, avg: round(mean(g.map((x) => x.avg))), success: round((g.filter((x) => x.avg >= 10).length / (g.length || 1)) * 100, 1), n: g.length };
  }).filter((c) => c.n);
  const levels = [...new Set(classes.map((c) => c.level))].map((l) => {
    const g = genT.filter((x) => (sMap.get(x.student_id) || {}).level === l);
    return { level: l, avg: round(mean(g.map((x) => x.avg))), success: round((g.filter((x) => x.avg >= 10).length / (g.length || 1)) * 100, 1) };
  }).filter((x) => x.avg != null);
  const subjT = subs.filter((s) => s.trimester === T);
  const bySubject = subjects.map((sb) => {
    const v = subjT.filter((x) => x.subject_id === sb.id).map((x) => x.avg);
    return { id: sb.id, name: sb.name, coefficient: sb.coefficient, avg: round(mean(v)), fail_rate: round((v.filter((x) => x < 10).length / (v.length || 1)) * 100, 1) };
  }).filter((s) => s.avg != null).sort((a, b) => b.avg - a.avg);
  const prevSrc = T > 1 ? gens.filter((g) => g.trimester === T - 1) : await generalAverages(sid, prevYear(y), { trimester: 3 });
  const prev = new Map(prevSrc.map((g) => [g.student_id, g.avg]));
  const pyGens = await generalAverages(sid, prevYear(y), {});
  const pyTris = [...new Set(pyGens.map((g) => g.trimester))].sort();
  const evoOf = (src, t, label) => { const g = src.filter((x) => x.trimester === t); return { trimester: label, avg: round(mean(g.map((x) => x.avg))), success: round((g.filter((x) => x.avg >= 10).length / (g.length || 1)) * 100, 1) }; };
  const evolution = [...pyTris.map((t) => evoOf(pyGens, t, `${prevYear(y).slice(2, 4)}-${prevYear(y).slice(7, 9)} T${t}`)), ...trimesters.map((t) => evoOf(gens, t, `${y.slice(2, 4)}-${y.slice(7, 9)} T${t}`))];
  const difficulty = genT.filter((g) => g.avg < 10 || (prev.has(g.student_id) && g.avg - prev.get(g.student_id) <= -2))
    .map((g) => {
      const s = sMap.get(g.student_id) || {}; const p = prev.get(g.student_id);
      const weak = subjT.filter((x) => x.student_id === g.student_id && x.avg < 10).map((x) => (subjects.find((sb) => sb.id === x.subject_id) || {}).name);
      return { student_id: g.student_id, name: `${s.first_name} ${s.last_name}`, class_name: s.class_name, avg: g.avg, previous: p ?? null, delta: p != null ? round(g.avg - p) : null,
        weak_subjects: weak, support: g.avg < 8 ? 'Soutien renforcé + rencontre parents' : g.avg < 10 ? 'Soutien scolaire ciblé' : 'Suivi : baisse significative' };
    }).sort((a, b) => a.avg - b.avg);
  const dist = [0, 4, 8, 10, 12, 14, 16].map((lo, i, arr) => {
    const hi = arr[i + 1] ?? 20.01;
    return { range: `${lo}–${Math.floor(hi)}`, n: genT.filter((g) => g.avg >= lo && g.avg < hi).length };
  });
  return {
    trimester: T, trimesters,
    kpis: { avg: round(mean(genT.map((g) => g.avg))), success: round((genT.filter((g) => g.avg >= 10).length / (genT.length || 1)) * 100, 1),
      fail: round((genT.filter((g) => g.avg < 10).length / (genT.length || 1)) * 100, 1), evaluated: genT.length, difficulty: difficulty.length,
      best_subject: bySubject[0] ? bySubject[0].name : null, worst_subject: bySubject.length ? bySubject[bySubject.length - 1].name : null },
    byClass, levels, bySubject, evolution, difficulty: difficulty.slice(0, 80), distribution: dist,
  };
}

/* ===== 4. Absences ===== */
async function attendance(sid, y) {
  const days = schoolDays(y);
  const [byClass, byStudent, monthly, totals, gens] = await Promise.all([
    all(`SELECT c.id, c.name, count(DISTINCT e.student_id)::int AS students,
        count(a.id) FILTER (WHERE a.type='absence')::int AS absences, count(a.id) FILTER (WHERE a.type='retard')::int AS late
      FROM classes c LEFT JOIN enrollments e ON e.class_id=c.id LEFT JOIN absences a ON a.student_id=e.student_id AND a.annee_scolaire=$2 AND a.deleted_at IS NULL
      WHERE c.school_id=$1 AND c.annee_scolaire=$2 AND c.deleted_at IS NULL GROUP BY c.id ORDER BY c.level, c.name`, [sid, y]),
    all(`SELECT s.id, s.first_name||' '||s.last_name AS name, c.name AS class_name,
        count(*) FILTER (WHERE a.type='absence')::int AS absences, count(*) FILTER (WHERE a.type='absence' AND NOT a.justified)::int AS unjustified,
        count(*) FILTER (WHERE a.type='retard')::int AS late, max(a.date) AS last_absence
      FROM absences a JOIN students s ON s.id=a.student_id LEFT JOIN classes c ON c.id=s.class_id
      WHERE a.school_id=$1 AND a.annee_scolaire=$2 AND a.deleted_at IS NULL GROUP BY s.id, c.name ORDER BY absences DESC`, [sid, y]),
    all(`SELECT to_char(date,'YYYY-MM') AS ym, count(*) FILTER (WHERE type='absence' AND justified)::int AS justified,
        count(*) FILTER (WHERE type='absence' AND NOT justified)::int AS unjustified, count(*) FILTER (WHERE type='retard')::int AS late
      FROM absences WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL GROUP BY 1 ORDER BY 1`, [sid, y]),
    one(`SELECT count(*) FILTER (WHERE type='absence')::int absences, count(*) FILTER (WHERE type='absence' AND justified)::int justified,
        count(*) FILTER (WHERE type='absence' AND NOT justified)::int unjustified, count(*) FILTER (WHERE type='retard')::int late
      FROM absences WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL`, [sid, y]),
    generalAverages(sid, y, {}),
  ]);
  const students = byClass.reduce((s, c) => s + c.students, 0);
  const classes = byClass.map((c) => ({ ...c, rate: round((c.absences / ((c.students || 1) * days)) * 100, 2) }));
  const repeat = byStudent.filter((s) => s.absences / days >= 0.05 || s.unjustified >= 3).map((s) => ({ ...s, rate: round((s.absences / days) * 100, 1) }));
  // corrélation absences ↔ moyenne générale (moyenne de l'année)
  const avgBy = new Map();
  gens.forEach((g) => { const a = avgBy.get(g.student_id) || []; a.push(g.avg); avgBy.set(g.student_id, a); });
  const absBy = new Map(byStudent.map((s) => [s.id, s.absences]));
  const scatter = [...avgBy.entries()].map(([id, a]) => ({ absences: absBy.get(id) || 0, avg: round(mean(a)) }));
  const rr = pearson(scatter.map((p) => p.absences), scatter.map((p) => p.avg));
  const buckets = [[0, 0, '0'], [1, 3, '1–3'], [4, 7, '4–7'], [8, 999, '8+']].map(([lo, hi, label]) => {
    const v = scatter.filter((p) => p.absences >= lo && p.absences <= hi).map((p) => p.avg);
    return { bucket: label, avg: round(mean(v)), n: v.length };
  });
  return {
    days, kpis: { ...totals, rate: round((totals.absences / ((students || 1) * days)) * 100, 2), repeat: repeat.length, correlation: round(rr, 3), students },
    classes, top: byStudent.slice(0, 15), repeat, monthly: monthly.map((m) => ({ ...m, month: MONTHS[monthIdx(m.ym + '-01')] })), scatter: scatter.slice(0, 600), buckets,
  };
}

/* ===== 5. Enseignants ===== */
async function teachers(sid, y) {
  const [rows, bySubject, byLevel, abs] = await Promise.all([
    all(`SELECT t.id, t.first_name||' '||t.last_name AS name, t.specialty, t.max_hours,
        COALESCE(sum(EXTRACT(EPOCH FROM (s.end_time-s.start_time))/3600),0)::float AS hours, count(DISTINCT s.class_id)::int AS classes,
        (SELECT count(*) FROM teacher_absences a WHERE a.teacher_id=t.id AND a.annee_scolaire=$2 AND a.deleted_at IS NULL)::int AS absences,
        (SELECT count(*) FROM teacher_absences a WHERE a.replaced_by=t.id AND a.annee_scolaire=$2 AND a.deleted_at IS NULL)::int AS replacements
      FROM teachers t LEFT JOIN timetable_slots s ON s.teacher_id=t.id AND s.deleted_at IS NULL AND s.annee_scolaire=$2
      WHERE t.school_id=$1 AND t.deleted_at IS NULL GROUP BY t.id ORDER BY hours DESC`, [sid, y]),
    all(`SELECT sb.name AS subject, count(DISTINCT s.teacher_id)::int AS teachers, sum(EXTRACT(EPOCH FROM (s.end_time-s.start_time))/3600)::float AS hours
      FROM timetable_slots s JOIN subjects sb ON sb.id=s.subject_id WHERE s.school_id=$1 AND s.annee_scolaire=$2 AND s.deleted_at IS NULL GROUP BY 1 ORDER BY hours DESC`, [sid, y]),
    all(`SELECT c.level, count(DISTINCT s.teacher_id)::int AS teachers, sum(EXTRACT(EPOCH FROM (s.end_time-s.start_time))/3600)::float AS hours
      FROM timetable_slots s JOIN classes c ON c.id=s.class_id WHERE s.school_id=$1 AND s.annee_scolaire=$2 AND s.deleted_at IS NULL GROUP BY 1 ORDER BY 1`, [sid, y]),
    all(`SELECT a.date, a.hours::float, a.reason, t.first_name||' '||t.last_name AS teacher, rt.first_name||' '||rt.last_name AS replacement
      FROM teacher_absences a JOIN teachers t ON t.id=a.teacher_id LEFT JOIN teachers rt ON rt.id=a.replaced_by
      WHERE a.school_id=$1 AND a.annee_scolaire=$2 AND a.deleted_at IS NULL ORDER BY a.date DESC LIMIT 40`, [sid, y]),
  ]);
  const list = rows.map((t) => ({ ...t, hours: round(t.hours, 1), load: round((t.hours / (t.max_hours || 24)) * 100, 0),
    status: t.hours > t.max_hours ? 'surcharge' : t.hours < t.max_hours * 0.6 ? 'sous-charge' : 'equilibre' }));
  const absHours = abs.reduce((s, a) => s + a.hours, 0);
  return {
    kpis: { teachers: list.length, total_hours: round(list.reduce((s, t) => s + t.hours, 0), 0), avg_hours: round(mean(list.map((t) => t.hours)), 1),
      overloaded: list.filter((t) => t.status === 'surcharge').length, underloaded: list.filter((t) => t.status === 'sous-charge').length,
      absences: abs.length, replaced_rate: round((abs.filter((a) => a.replacement).length / (abs.length || 1)) * 100, 0), absence_hours: absHours },
    teachers: list, bySubject: bySubject.map((x) => ({ ...x, hours: round(x.hours, 0) })), byLevel: byLevel.map((x) => ({ ...x, hours: round(x.hours, 0) })), absences: abs,
  };
}

/* ===== 6. Inscriptions & fidélisation ===== */
async function enrollment(sid, y) {
  const yrs = await years(sid);
  const perYear = await all(`SELECT annee_scolaire AS year,
      count(*)::int AS total, count(*) FILTER (WHERE type='nouvelle')::int AS new_students, count(*) FILTER (WHERE type='reinscription')::int AS reenrolled,
      count(*) FILTER (WHERE status='parti')::int AS departures, count(*) FILTER (WHERE status='abandon')::int AS dropouts
    FROM enrollments WHERE school_id=$1 GROUP BY 1 ORDER BY 1`, [sid]);
  // taux de renouvellement : réinscrits en N / élèves de N-1 non diplômés (6ème année exclue)
  const eligible = await all(`SELECT e.annee_scolaire AS year, count(*)::int AS n,
      count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM enrollments e2 WHERE e2.student_id=e.student_id AND e2.annee_scolaire > e.annee_scolaire))::int AS not_back
    FROM enrollments e JOIN classes c ON c.id=e.class_id
    WHERE e.school_id=$1 AND c.level<>'6ème année' AND e.status='actif' GROUP BY 1`, [sid]);
  const grads = await all(`SELECT e.annee_scolaire AS year, count(*)::int AS n FROM enrollments e JOIN classes c ON c.id=e.class_id
    WHERE e.school_id=$1 AND c.level='6ème année' AND e.status='actif' GROUP BY 1`, [sid]);
  const series = perYear.map((p) => {
    const el = eligible.find((e) => e.year === prevYear(p.year));
    const gr = grads.find((g) => g.year === prevYear(p.year));
    // départs = sorties en cours d'année + élèves non réinscrits à la rentrée
    return { ...p, graduates: gr ? gr.n : 0, departures: p.departures + (el ? el.not_back : 0), mid_year_departures: p.departures,
      renewal: el ? round((p.reenrolled / el.n) * 100, 1) : null };
  });
  const cur = series.find((s) => s.year === y) || {};
  const origins = await all(`SELECT COALESCE(s.city,'Non renseignée') AS city, count(*)::int AS n FROM enrollments e JOIN students s ON s.id=e.student_id
    WHERE e.school_id=$1 AND e.annee_scolaire=$2 GROUP BY 1 ORDER BY 2 DESC`, [sid, y]);
  const byLevelNew = await all(`SELECT c.level, count(*) FILTER (WHERE e.type='nouvelle')::int AS new_students, count(*) FILTER (WHERE e.type='reinscription')::int AS reenrolled
    FROM enrollments e JOIN classes c ON c.id=e.class_id WHERE e.school_id=$1 AND e.annee_scolaire=$2 GROUP BY 1 ORDER BY 1`, [sid, y]);
  // Prévision N+1 : méthode des cohortes (élèves non sortants × taux de renouvellement moyen + nouvelles inscriptions tendancielles)
  const renewals = series.filter((s) => s.renewal != null).map((s) => s.renewal / 100);
  const avgRenewal = mean(renewals) || 0.9;
  const staying = (await one(`SELECT count(*)::int n FROM enrollments e JOIN classes c ON c.id=e.class_id WHERE e.school_id=$1 AND e.annee_scolaire=$2 AND e.status='actif' AND c.level<>'6ème année'`, [sid, y])).n;
  const lrNew = linreg(series.map((s, i) => ({ x: i, y: s.new_students })));
  const lrTot = linreg(series.map((s, i) => ({ x: i, y: s.total })));
  const newForecast = Math.max(0, Math.round(lrNew.predict(series.length)));
  const cohort = Math.round(staying * avgRenewal + newForecast);
  const trend = Math.round(lrTot.predict(series.length));
  const pending = (await one(`SELECT count(*)::int n FROM preinscriptions WHERE school_id=$1 AND status='en_attente'`, [sid])).n;
  return {
    kpis: { total: cur.total || 0, new_students: cur.new_students || 0, reenrolled: cur.reenrolled || 0, renewal: cur.renewal, departures: cur.departures || 0, dropouts: cur.dropouts || 0, pending_preinscriptions: pending },
    series, origins, byLevel: byLevelNew,
    forecast: { year: nextYear(y), cohort, trend, final: Math.round((cohort * 2 + trend) / 3), avg_renewal: round(avgRenewal * 100, 1), staying, new_forecast: newForecast, r2: round(lrTot.r2, 3) },
    years: yrs,
  };
}

/* ===== 7. Communication avec les parents ===== */
async function communication(sid, y) {
  const from = yearStart(y);
  const [kpi, monthly, byRole, parents, complaints, byCat] = await Promise.all([
    one(`SELECT (SELECT count(*) FROM messages WHERE school_id=$1 AND status='sent' AND sent_at >= $2)::int messages,
        (SELECT count(*) FROM message_recipients mr JOIN messages m ON m.id=mr.message_id JOIN users u ON u.id=mr.user_id WHERE m.school_id=$1 AND m.sent_at >= $2 AND u.role='parent')::int to_parents,
        (SELECT count(*) FROM message_recipients mr JOIN messages m ON m.id=mr.message_id JOIN users u ON u.id=mr.user_id WHERE m.school_id=$1 AND m.sent_at >= $2 AND u.role='parent' AND mr.read_at IS NOT NULL)::int to_parents_read,
        (SELECT count(*) FROM notifications WHERE school_id=$1 AND created_at >= $2)::int notifications,
        (SELECT count(*) FROM notifications WHERE school_id=$1 AND created_at >= $2 AND read_at IS NOT NULL)::int notifications_read,
        (SELECT count(*) FROM announcements WHERE school_id=$1 AND published_at >= $2)::int announcements,
        (SELECT count(*) FROM delivery_log WHERE school_id=$1 AND created_at >= $2)::int deliveries`, [sid, from]),
    all(`SELECT to_char(sent_at,'YYYY-MM') AS ym, count(*)::int AS n FROM messages WHERE school_id=$1 AND status='sent' AND sent_at >= $2 GROUP BY 1 ORDER BY 1`, [sid, from]),
    all(`SELECT u.role, count(*)::int AS n FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.school_id=$1 AND m.status='sent' AND m.sent_at >= $2 GROUP BY 1 ORDER BY 2 DESC`, [sid, from]),
    all(`SELECT u.id, u.first_name||' '||u.last_name AS name, u.last_login, u.phone,
        (SELECT string_agg(s.first_name, ', ') FROM students s WHERE s.parent_user_id=u.id AND s.deleted_at IS NULL) AS children,
        (SELECT count(*) FROM notifications n WHERE n.user_id=u.id AND n.created_at >= $2)::int AS received,
        (SELECT count(*) FROM notifications n WHERE n.user_id=u.id AND n.created_at >= $2 AND n.read_at IS NULL)::int AS unread
      FROM users u WHERE u.school_id=$1 AND u.role='parent' AND u.active AND u.deleted_at IS NULL`, [sid, from]),
    all(`SELECT c.id, c.subject, c.category, c.status, c.created_at, c.resolved_at, u.first_name||' '||u.last_name AS parent
      FROM complaints c JOIN users u ON u.id=c.parent_id WHERE c.school_id=$1 AND c.deleted_at IS NULL ORDER BY c.created_at DESC LIMIT 40`, [sid]),
    all(`SELECT category, count(*)::int AS n, count(*) FILTER (WHERE status<>'resolue')::int AS open FROM complaints WHERE school_id=$1 AND deleted_at IS NULL GROUP BY 1 ORDER BY 2 DESC`, [sid]),
  ]);
  const inactive = parents.map((p) => ({ ...p, read_rate: p.received ? round(((p.received - p.unread) / p.received) * 100, 0) : null,
    days_since_login: p.last_login ? Math.floor((Date.now() - new Date(p.last_login)) / 864e5) : null }))
    .filter((p) => p.last_login == null || p.days_since_login > 30 || (p.received >= 3 && p.read_rate < 40))
    .sort((a, b) => (a.read_rate ?? -1) - (b.read_rate ?? -1));
  const resolved = complaints.filter((c) => c.resolved_at);
  // élèves à risque dont les parents sont peu joignables → renforcer le suivi parental
  const risks = (await earlyWarning(sid, y)).students.filter((s) => s.score >= 40);
  const inactiveIds = new Set(inactive.map((p) => p.id));
  const followUp = risks.filter((s) => inactiveIds.has(s.parent_user_id)).map((s) => ({ ...s, parent: (inactive.find((p) => p.id === s.parent_user_id) || {}).name }));
  return {
    kpis: { ...kpi, read_rate: round((kpi.notifications_read / (kpi.notifications || 1)) * 100, 1), parent_read_rate: round((kpi.to_parents_read / (kpi.to_parents || 1)) * 100, 1),
      parents: parents.length, inactive_parents: inactive.length, open_complaints: complaints.filter((c) => c.status !== 'resolue').length,
      avg_resolution_days: round(mean(resolved.map((c) => (new Date(c.resolved_at) - new Date(c.created_at)) / 864e5)), 1) },
    monthly: monthly.map((m) => ({ ...m, month: MONTHS[monthIdx(m.ym + '-01')] })), byRole, inactive: inactive.slice(0, 40), complaints, byCategory: byCat, followUp,
  };
}

/* ===== 8. Emplois du temps & ressources ===== */
const WEEK_HOURS = 5 * 7 + 4; // lun-ven 8h-12h/14h-17h + samedi matin
async function resources(sid, y) {
  const [rooms, slots, conflicts] = await Promise.all([
    all(`SELECT r.id, r.name, r.type, r.capacity, r.available, COALESCE(sum(EXTRACT(EPOCH FROM (s.end_time-s.start_time))/3600),0)::float AS hours
      FROM rooms r LEFT JOIN timetable_slots s ON s.room_id=r.id AND s.deleted_at IS NULL AND s.annee_scolaire=$2
      WHERE r.school_id=$1 AND r.deleted_at IS NULL GROUP BY r.id ORDER BY hours DESC`, [sid, y]),
    all(`SELECT s.class_id, c.name AS class_name, s.day, EXTRACT(EPOCH FROM (s.end_time-s.start_time))/3600 AS h, s.start_time, s.teacher_id
      FROM timetable_slots s JOIN classes c ON c.id=s.class_id WHERE s.school_id=$1 AND s.annee_scolaire=$2 AND s.deleted_at IS NULL`, [sid, y]),
    all(`SELECT a.id AS a_id, b.id AS b_id, a.day, to_char(a.start_time,'HH24:MI') AS a_start, to_char(a.end_time,'HH24:MI') AS a_end,
        to_char(b.start_time,'HH24:MI') AS b_start, ca.name AS a_class, cb.name AS b_class,
        CASE WHEN a.teacher_id=b.teacher_id THEN 'enseignant' ELSE 'salle' END AS kind,
        CASE WHEN a.teacher_id=b.teacher_id THEN t.first_name||' '||t.last_name ELSE r.name END AS resource
      FROM timetable_slots a JOIN timetable_slots b ON a.id<b.id AND a.school_id=b.school_id AND a.annee_scolaire=b.annee_scolaire AND a.day=b.day
        AND a.start_time < b.end_time AND b.start_time < a.end_time AND b.deleted_at IS NULL
        AND ((a.teacher_id IS NOT NULL AND a.teacher_id=b.teacher_id) OR (a.room_id IS NOT NULL AND a.room_id=b.room_id))
      JOIN classes ca ON ca.id=a.class_id JOIN classes cb ON cb.id=b.class_id LEFT JOIN teachers t ON t.id=a.teacher_id LEFT JOIN rooms r ON r.id=a.room_id
      WHERE a.school_id=$1 AND a.annee_scolaire=$2 AND a.deleted_at IS NULL`, [sid, y]),
  ]);
  const roomList = rooms.map((r) => ({ ...r, hours: round(r.hours, 1), occupancy: round((r.hours / WEEK_HOURS) * 100, 1) }));
  // équilibre : heures par jour et par classe
  const DAYS = ['', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const classMap = new Map();
  for (const s of slots) {
    const c = classMap.get(s.class_id) || { class_name: s.class_name, days: [0, 0, 0, 0, 0, 0, 0] };
    c.days[s.day] += Number(s.h); classMap.set(s.class_id, c);
  }
  const balance = [...classMap.values()].map((c) => {
    const d = c.days.slice(1, 6); const m = mean(d); const sd = Math.sqrt(mean(d.map((x) => (x - m) ** 2)));
    return { class_name: c.class_name, total: round(c.days.reduce((a, b) => a + b, 0), 1), max_day: round(Math.max(...c.days), 1), stddev: round(sd, 2),
      ...Object.fromEntries(DAYS.slice(1).map((dn, i) => [dn, round(c.days[i + 1], 1)])), verdict: sd > 1.2 || Math.max(...c.days) > 6 ? 'déséquilibré' : 'équilibré' };
  }).sort((a, b) => b.stddev - a.stddev);
  const byDay = DAYS.slice(1).map((dn, i) => ({ day: dn, hours: round(slots.filter((s) => s.day === i + 1).reduce((a, s) => a + Number(s.h), 0), 0) }));
  const heat = [];
  for (let d = 1; d <= 6; d++) for (const hh of [8, 9, 10, 11, 14, 15, 16]) {
    const n = slots.filter((s) => s.day === d && Number(String(s.start_time).slice(0, 2)) === hh).length;
    if (d === 6 && hh >= 14) continue;
    heat.push({ day: DAYS[d], hour: `${hh}h`, n, rate: round((n / (rooms.filter((r) => r.available).length || 1)) * 100, 0) });
  }
  const tl = await teachers(sid, y);
  return {
    kpis: { rooms: rooms.length, avg_occupancy: round(mean(roomList.map((r) => r.occupancy)), 1), underused: roomList.filter((r) => r.occupancy < 35).length,
      conflicts: conflicts.length, unbalanced: balance.filter((b) => b.verdict !== 'équilibré').length, week_hours: WEEK_HOURS },
    rooms: roomList, conflicts, balance, byDay, heat, teacherHours: tl.teachers.map((t) => ({ name: t.name, hours: t.hours, max: t.max_hours })),
  };
}

/* ===== 9. Early Warning System ===== */
async function earlyWarning(sid, y) {
  const days = schoolDays(y);
  const prevGens = await generalAverages(sid, prevYear(y), { trimester: 3 });
  const prevBy = new Map(prevGens.map((g) => [g.student_id, g.avg]));
  const [students, gens, abs, bals, subs] = await Promise.all([
    all(`SELECT s.id, s.first_name||' '||s.last_name AS name, s.parent_user_id, c.name AS class_name, c.homeroom_teacher_id,
        (SELECT u.last_login FROM users u WHERE u.id=s.parent_user_id) AS parent_last_login
      FROM enrollments e JOIN students s ON s.id=e.student_id LEFT JOIN classes c ON c.id=e.class_id
      WHERE e.school_id=$1 AND e.annee_scolaire=$2 AND e.status='actif' AND s.deleted_at IS NULL`, [sid, y]),
    generalAverages(sid, y, {}),
    all(`SELECT student_id, count(*) FILTER (WHERE type='absence')::int AS absences, count(*) FILTER (WHERE type='absence' AND NOT justified)::int AS unjustified,
        count(*) FILTER (WHERE type='absence' AND date >= CURRENT_DATE - 30)::int AS recent
      FROM absences WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL GROUP BY 1`, [sid, y]),
    balances(sid, y),
    subjectAverages(sid, y, {}),
  ]);
  const gBy = new Map(); gens.forEach((g) => { const a = gBy.get(g.student_id) || {}; a[g.trimester] = g.avg; gBy.set(g.student_id, a); });
  const aBy = new Map(abs.map((a) => [a.student_id, a]));
  const bBy = new Map(bals.map((b) => [b.student_id, b]));
  const weakBy = new Map(); subs.forEach((s) => { if (s.avg < 8) weakBy.set(s.student_id, (weakBy.get(s.student_id) || 0) + 1); });
  const out = students.map((s) => {
    const g = gBy.get(s.id) || {}; const ts = Object.keys(g).map(Number).sort();
    const last = ts.length ? g[ts[ts.length - 1]] : null;
    const prev = ts.length > 1 ? g[ts[ts.length - 2]] : (prevBy.has(s.id) ? prevBy.get(s.id) : null);
    const delta = last != null && prev != null ? last - prev : null;
    const a = aBy.get(s.id) || { absences: 0, unjustified: 0, recent: 0 };
    const b = bBy.get(s.id) || { overdue: 0, balance: 0 };
    const absRate = (a.absences / days) * 100;
    const factors = []; let academic = 0, attendance_ = 0, financial = 0;
    if (last != null && last < 8) { academic += 45; factors.push(`Moyenne très faible (${last.toFixed(2)})`); }
    else if (last != null && last < 10) { academic += 30; factors.push(`Moyenne insuffisante (${last.toFixed(2)})`); }
    if (delta != null && delta <= -1.5) { academic += 20; factors.push(`Baisse de ${Math.abs(delta).toFixed(1)} pt entre trimestres`); }
    if ((weakBy.get(s.id) || 0) >= 2) { academic += 10; factors.push(`${weakBy.get(s.id)} matières sous 8/20`); }
    if (absRate >= 8) { attendance_ += 30; factors.push(`${a.absences} absences (${absRate.toFixed(1)}% des jours)`); }
    else if (absRate >= 5) { attendance_ += 18; factors.push(`${a.absences} absences (${absRate.toFixed(1)}%)`); }
    if (a.unjustified >= 3) { attendance_ += 12; factors.push(`${a.unjustified} absences non justifiées`); }
    if (a.recent >= 3) { attendance_ += 8; factors.push(`${a.recent} absences ce mois-ci`); }
    if (b.overdue > 0) { financial += b.overdue >= 1000 ? 25 : 12; factors.push(`Impayé échu : ${Math.round(b.overdue)} DT`); }
    const parentInactive = !s.parent_last_login || (Date.now() - new Date(s.parent_last_login)) / 864e5 > 30;
    const score = Math.min(100, Math.round(academic * 0.55 + attendance_ * 0.35 + financial * 0.1 + (academic && attendance_ ? 15 : 0)));
    const dropout = Math.min(100, Math.round(attendance_ * 1.1 + (delta != null && delta < 0 ? Math.abs(delta) * 6 : 0) + (b.overdue > 0 ? 15 : 0) + (parentInactive ? 10 : 0) + (last != null && last < 9 ? 15 : 0)));
    return { student_id: s.id, name: s.name, class_name: s.class_name, parent_user_id: s.parent_user_id, homeroom_teacher_id: s.homeroom_teacher_id,
      average: last, previous: prev, delta: round(delta), absences: a.absences, unjustified: a.unjustified, overdue: round(b.overdue, 0),
      academic, attendance: attendance_, financial, score, dropout, parent_inactive: parentInactive, factors,
      combined: (delta != null && delta < -0.5) && absRate >= 4,
      level: score >= 60 ? 'critique' : score >= 40 ? 'eleve' : score >= 20 ? 'modere' : 'faible' };
  });
  const atRisk = out.filter((s) => s.score >= 20).sort((a, b) => b.score - a.score);
  return {
    kpis: { students: out.length, critical: out.filter((s) => s.level === 'critique').length, high: out.filter((s) => s.level === 'eleve').length,
      moderate: out.filter((s) => s.level === 'modere').length, dropout: out.filter((s) => s.dropout >= 50).length,
      combined: out.filter((s) => s.combined).length, payment: out.filter((s) => s.overdue > 0).length },
    students: atRisk,
    dropout: out.filter((s) => s.dropout >= 35).sort((a, b) => b.dropout - a.dropout).slice(0, 40),
    combined: out.filter((s) => s.combined).sort((a, b) => a.delta - b.delta).slice(0, 40),
    payment: out.filter((s) => s.overdue > 0).sort((a, b) => b.overdue - a.overdue).slice(0, 40),
    distribution: ['faible', 'modere', 'eleve', 'critique'].map((l) => ({ level: l, n: out.filter((s) => s.level === l).length })),
  };
}

/* ===== 10. Stratégie & prévisions ===== */
async function strategy(sid, y) {
  const yrs = (await years(sid)).filter((x) => x <= y);
  const comp = [];
  for (const yr of yrs) {
    const [n, g, abs, pay, exp, fee] = await Promise.all([
      enrolledCount(sid, yr), generalAverages(sid, yr, {}),
      one(`SELECT count(*) FILTER (WHERE type='absence')::int n FROM absences WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL`, [sid, yr]),
      one(`SELECT COALESCE(sum(amount),0)::float t FROM payments WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL`, [sid, yr]),
      one(`SELECT COALESCE(sum(amount),0)::float t FROM expenses WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL`, [sid, yr]),
      one(`SELECT COALESCE(sum(amount),0)::float t FROM fee_grid WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL`, [sid, yr]),
    ]);
    const lastT = Math.max(0, ...g.map((x) => x.trimester));
    const gt = g.filter((x) => x.trimester === lastT);
    comp.push({ year: yr, students: n, avg: round(mean(gt.map((x) => x.avg))), success: round((gt.filter((x) => x.avg >= 10).length / (gt.length || 1)) * 100, 1),
      absences_per_student: round(abs.n / (n || 1), 1), revenue: round(pay.t, 0), expenses: round(exp.t, 0), fee: fee.t,
      recovery: round((pay.t / ((fee.t * n) || 1)) * 100, 1), partial: yr === currentYear() });
  }
  const enr = await enrollment(sid, y);
  const fin = await finance(sid, y);
  const res_ = await resources(sid, y);
  const tch = await teachers(sid, y);
  const ped = await pedagogy(sid, y);
  const ew = await earlyWarning(sid, y);
  const cur = comp[comp.length - 1] || {};
  const full = comp.filter((c) => !c.partial);
  const lrExp = linreg(full.map((c, i) => ({ x: i, y: c.expenses })));
  const nextStudents = enr.forecast.final;
  const fee = cur.fee || 0;
  const avgRecovery = mean(full.map((c) => c.recovery).filter(Boolean)) || 92;
  const forecastRevenue = round(nextStudents * fee * (avgRecovery / 100), 0);
  const forecastExpenses = round(Math.max(lrExp.predict(full.length + 1), (full[full.length - 1] || {}).expenses || 0), 0);
  const classes = (await general(sid, y)).classes;
  const avgCap = round(mean(classes.map((c) => c.capacity)) || 28, 0);
  const hoursPerClass = round(mean(res_.balance.map((b) => b.total)) || 27, 1);
  const avgTeacherHours = 24;
  const baseline = {
    students: cur.students, next_students: nextStudents, class_capacity: avgCap, classes: classes.length, fee, recovery: round(avgRecovery, 1),
    hours_per_class: hoursPerClass, teacher_max_hours: avgTeacherHours, teachers: tch.kpis.teachers, rooms: res_.kpis.rooms,
    expenses: forecastExpenses, cost_per_teacher: round((cur.expenses || 0) * 0.62 / (tch.kpis.teachers || 1), 0),
  };
  const neededClasses = Math.ceil(nextStudents / avgCap);
  const neededTeachers = Math.ceil((neededClasses * hoursPerClass) / avgTeacherHours);
  // Recommandations automatiques (règles métier)
  const reco = [];
  const growth = cur.students && nextStudents ? ((nextStudents - cur.students) / cur.students) * 100 : 0;
  if (neededClasses > classes.length) reco.push({ area: 'Capacité', priority: 'haute', text: `Prévoir ${neededClasses - classes.length} classe(s) supplémentaire(s) pour ${nextStudents} élèves attendus en ${enr.forecast.year}.` });
  if (neededTeachers > tch.kpis.teachers) reco.push({ area: 'Ressources humaines', priority: 'haute', text: `Recruter ${neededTeachers - tch.kpis.teachers} enseignant(s) pour couvrir ${round(neededClasses * hoursPerClass, 0)} h/semaine.` });
  if (growth < -3) reco.push({ area: 'Inscriptions', priority: 'haute', text: `Baisse prévue de ${Math.abs(growth).toFixed(1)}% des effectifs : lancer une campagne de réinscription et de communication.` });
  if (enr.kpis.renewal != null && enr.kpis.renewal < 88) reco.push({ area: 'Fidélisation', priority: 'moyenne', text: `Taux de renouvellement à ${enr.kpis.renewal}% : enquêter auprès des familles parties (${enr.kpis.departures} départs).` });
  if (fin.kpis.recovery_to_date < 90) reco.push({ area: 'Finances', priority: 'haute', text: `Recouvrement à ${fin.kpis.recovery_to_date}% des échéances : ${fin.kpis.late_count} familles en retard (${Math.round(fin.kpis.overdue_total).toLocaleString('fr-FR')} DT). Envoyer les relances et proposer un échéancier.` });
  if (ped.kpis.fail > 15) reco.push({ area: 'Pédagogie', priority: 'haute', text: `${ped.kpis.fail}% des élèves sous 10/20 au T${ped.trimester} : renforcer le soutien en ${ped.kpis.worst_subject}.` });
  if (ew.kpis.critical > 0) reco.push({ area: 'Prévention', priority: 'haute', text: `${ew.kpis.critical} élève(s) en risque critique : organiser des entretiens famille-enseignant sous 15 jours.` });
  if (res_.kpis.underused > 0) reco.push({ area: 'Infrastructures', priority: 'basse', text: `${res_.kpis.underused} salle(s) occupée(s) à moins de 35% : les affecter au soutien scolaire ou aux activités.` });
  if (res_.kpis.conflicts > 0) reco.push({ area: 'Emplois du temps', priority: 'moyenne', text: `${res_.kpis.conflicts} conflit(s) d'horaire détecté(s) : corriger les créneaux concernés.` });
  if (tch.kpis.overloaded > 0) reco.push({ area: 'Ressources humaines', priority: 'moyenne', text: `${tch.kpis.overloaded} enseignant(s) en surcharge : rééquilibrer avec les ${tch.kpis.underloaded} en sous-charge.` });
  if (forecastExpenses > forecastRevenue) reco.push({ area: 'Budget', priority: 'haute', text: `Dépenses prévues (${forecastExpenses.toLocaleString('fr-FR')} DT) supérieures aux recettes prévues : revoir la grille tarifaire ou les charges.` });
  if (!reco.length) reco.push({ area: 'Global', priority: 'basse', text: 'Indicateurs au vert : maintenir le pilotage actuel.' });
  return {
    comparison: comp, forecast: { ...enr.forecast, revenue: forecastRevenue, expenses: forecastExpenses, margin: round(forecastRevenue - forecastExpenses, 0),
      classes_needed: neededClasses, teachers_needed: neededTeachers, rooms_needed: neededClasses + 2, growth: round(growth, 1) },
    baseline, recommendations: reco,
  };
}

const DASH = { general, finance, pedagogy, attendance, teachers, enrollment, communication, resources, 'early-warning': earlyWarning, strategy };

r.get('/years', h(async (req, res) => res.json({ years: await years(req.schoolId), current: currentYear() })));
r.get('/:name', h(async (req, res) => {
  const fn = DASH[req.params.name];
  if (!fn) fail(404, 'Tableau de bord inconnu');
  if (!req.schoolId) fail(400, 'Sélectionnez un établissement');
  if (req.user.role === 'accountant' && !['finance', 'enrollment', 'general'].includes(req.params.name)) fail(403, 'Accès réservé à la direction');
  const y = req.query.annee || currentYear();
  res.json(await fn(req.schoolId, y, req.query.trimester ? +req.query.trimester : null));
}));

// Génération des alertes d'intervention précoce
r.post('/early-warning/alerts', allow('admin', 'director'), h(async (req, res) => {
  const ew = await earlyWarning(req.schoolId, currentYear());
  const targets = ew.students.filter((s) => s.score >= 40);
  const direction = (await all(`SELECT id FROM users WHERE school_id=$1 AND role IN ('admin','director') AND active`, [req.schoolId])).map((u) => u.id);
  for (const s of targets) {
    const t = s.homeroom_teacher_id ? await one(`SELECT user_id FROM teachers WHERE id=$1`, [s.homeroom_teacher_id]) : null;
    await notify(req.schoolId, [...direction, t && t.user_id], { type: 'alerte', title: `Alerte précoce : ${s.name} (${s.class_name})`, body: s.factors.join(' · '), link: `/eleves/${s.student_id}` });
  }
  await audit(req, 'create', 'alertes_ews', null, null, { count: targets.length });
  res.json({ alerts: targets.length });
}));

module.exports = r;
