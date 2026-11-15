// Calculs partagés : moyennes pondérées (coefficients), soldes financiers
const { all } = require('./db');

// Moyenne par élève × matière × trimestre (notes ramenées sur 20, pondérées par le poids de l'évaluation)
const SUBJECT_AVG_CTE = `
  sa AS (
    SELECT g.student_id, e.subject_id, e.trimester, e.class_id,
      SUM(g.score / e.max_score * 20 * e.weight) / NULLIF(SUM(e.weight), 0) AS avg
    FROM grades g JOIN evaluations e ON e.id = g.evaluation_id
    WHERE e.school_id = $1 AND e.annee_scolaire = $2 AND e.deleted_at IS NULL AND g.score IS NOT NULL
    GROUP BY 1, 2, 3, 4
  ),
  ga AS (
    SELECT sa.student_id, sa.trimester, sa.class_id,
      SUM(sa.avg * sb.coefficient) / NULLIF(SUM(sb.coefficient), 0) AS avg
    FROM sa JOIN subjects sb ON sb.id = sa.subject_id
    GROUP BY 1, 2, 3
  )`;

async function subjectAverages(schoolId, year, { classId = null, studentIds = null, trimester = null } = {}) {
  return all(`WITH ${SUBJECT_AVG_CTE}
    SELECT sa.student_id, sa.subject_id, sa.trimester, sa.class_id, round(sa.avg::numeric, 2)::float AS avg
    FROM sa WHERE ($3::int IS NULL OR sa.class_id=$3) AND ($4::int[] IS NULL OR sa.student_id = ANY($4)) AND ($5::int IS NULL OR sa.trimester=$5)`,
  [schoolId, year, classId, studentIds, trimester]);
}

async function generalAverages(schoolId, year, { classId = null, studentIds = null, trimester = null } = {}) {
  return all(`WITH ${SUBJECT_AVG_CTE}
    SELECT * FROM (
      SELECT ga.student_id, ga.trimester, ga.class_id, round(ga.avg::numeric, 2)::float AS avg,
        RANK() OVER (PARTITION BY ga.class_id, ga.trimester ORDER BY ga.avg DESC)::int AS rank,
        COUNT(*) OVER (PARTITION BY ga.class_id, ga.trimester)::int AS class_size
      FROM ga WHERE ($3::int IS NULL OR ga.class_id=$3) AND ($5::int IS NULL OR ga.trimester=$5)
    ) ranked WHERE ($4::int[] IS NULL OR ranked.student_id = ANY($4))`,
  [schoolId, year, classId, studentIds, trimester]);
}

// Soldes par élève : dû total, dû à date, payé
async function balances(schoolId, year, { studentIds = null, asOf = null } = {}) {
  return all(`
    WITH due AS (
      SELECT COALESCE(SUM(amount),0) AS total, COALESCE(SUM(amount) FILTER (WHERE due_date <= COALESCE($4::date, CURRENT_DATE)),0) AS to_date
      FROM fee_grid WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL
    ), paid AS (
      SELECT student_id, SUM(amount) AS paid, MAX(date) AS last_payment FROM payments
      WHERE school_id=$1 AND annee_scolaire=$2 AND deleted_at IS NULL GROUP BY student_id
    )
    SELECT s.id AS student_id, s.first_name, s.last_name, s.parent_user_id, s.parent_name, s.parent_phone, c.name AS class_name,
      due.total::float AS total_due, due.to_date::float AS due_to_date, COALESCE(paid.paid,0)::float AS paid,
      (due.total - COALESCE(paid.paid,0))::float AS balance,
      GREATEST(due.to_date - COALESCE(paid.paid,0), 0)::float AS overdue, paid.last_payment
    FROM enrollments en JOIN students s ON s.id=en.student_id LEFT JOIN classes c ON c.id=en.class_id
    CROSS JOIN due LEFT JOIN paid ON paid.student_id=s.id
    WHERE en.school_id=$1 AND en.annee_scolaire=$2 AND en.status='actif' AND s.deleted_at IS NULL
      AND ($3::int[] IS NULL OR s.id = ANY($3))`,
  [schoolId, year, studentIds, asOf]);
}

const mention = (avg) => avg == null ? '' : avg >= 16 ? 'Excellent travail, félicitations.' : avg >= 14 ? 'Très bon trimestre, continuez ainsi.'
  : avg >= 12 ? 'Bon travail dans l\'ensemble.' : avg >= 10 ? 'Résultats passables, des efforts sont attendus.'
    : 'Trimestre insuffisant : un accompagnement pédagogique est recommandé.';

module.exports = { subjectAverages, generalAverages, balances, mention, SUBJECT_AVG_CTE };
