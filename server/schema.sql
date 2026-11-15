-- Scolaris — schéma multi-établissements (multi-tenant par school_id)
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;

CREATE TABLE schools (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  city TEXT, address TEXT, phone TEXT, email TEXT,
  capacity INT DEFAULT 400,
  motto TEXT,
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  school_id INT REFERENCES schools(id),
  role TEXT NOT NULL CHECK (role IN ('superadmin','admin','director','teacher','accountant','parent','student')),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  first_name TEXT NOT NULL, last_name TEXT NOT NULL,
  phone TEXT,
  active BOOLEAN DEFAULT TRUE,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX ON users(school_id, role);

CREATE TABLE teachers (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  user_id INT REFERENCES users(id),
  first_name TEXT NOT NULL, last_name TEXT NOT NULL,
  email TEXT, phone TEXT, specialty TEXT,
  hire_date DATE, max_hours INT DEFAULT 24,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE INDEX ON teachers(school_id);

CREATE TABLE rooms (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  name TEXT NOT NULL, capacity INT DEFAULT 30, type TEXT DEFAULT 'Salle de classe',
  available BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);

CREATE TABLE classes (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  name TEXT NOT NULL, level TEXT NOT NULL, section TEXT,
  capacity INT DEFAULT 28,
  annee_scolaire TEXT NOT NULL,
  homeroom_teacher_id INT REFERENCES teachers(id),
  room_id INT REFERENCES rooms(id),
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE INDEX ON classes(school_id, annee_scolaire);

CREATE TABLE subjects (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  name TEXT NOT NULL, coefficient NUMERIC(4,2) DEFAULT 1,
  level TEXT, color TEXT DEFAULT '#1B3461',
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);

CREATE TABLE students (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  user_id INT REFERENCES users(id),
  parent_user_id INT REFERENCES users(id),
  matricule TEXT,
  first_name TEXT NOT NULL, last_name TEXT NOT NULL,
  birth_date DATE, gender TEXT,
  city TEXT, address TEXT,
  parent_name TEXT, parent_phone TEXT, parent_email TEXT,
  medical_notes TEXT,
  entry_year TEXT,
  status TEXT DEFAULT 'actif' CHECK (status IN ('actif','parti','abandon','diplome')),
  class_id INT REFERENCES classes(id),
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE INDEX ON students(school_id, class_id);
CREATE INDEX ON students(parent_user_id);

CREATE TABLE enrollments (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  student_id INT NOT NULL REFERENCES students(id),
  class_id INT REFERENCES classes(id),
  annee_scolaire TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('nouvelle','reinscription')),
  status TEXT DEFAULT 'actif' CHECK (status IN ('actif','parti','abandon','diplome')),
  left_at DATE,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX ON enrollments(school_id, annee_scolaire);

CREATE TABLE teacher_assignments (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  teacher_id INT NOT NULL REFERENCES teachers(id),
  subject_id INT NOT NULL REFERENCES subjects(id),
  class_id INT NOT NULL REFERENCES classes(id),
  annee_scolaire TEXT NOT NULL,
  hours_per_week NUMERIC(4,1) DEFAULT 2,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);

CREATE TABLE timetable_slots (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  class_id INT NOT NULL REFERENCES classes(id),
  subject_id INT NOT NULL REFERENCES subjects(id),
  teacher_id INT REFERENCES teachers(id),
  room_id INT REFERENCES rooms(id),
  day INT NOT NULL CHECK (day BETWEEN 1 AND 6),
  start_time TIME NOT NULL, end_time TIME NOT NULL,
  annee_scolaire TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE INDEX ON timetable_slots(school_id, annee_scolaire);

CREATE TABLE evaluations (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  class_id INT NOT NULL REFERENCES classes(id),
  subject_id INT NOT NULL REFERENCES subjects(id),
  teacher_id INT REFERENCES teachers(id),
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('controle','devoir_surveille','examen','oral','continu')),
  date DATE NOT NULL,
  trimester INT NOT NULL CHECK (trimester BETWEEN 1 AND 3),
  max_score NUMERIC(5,2) DEFAULT 20,
  weight NUMERIC(4,2) DEFAULT 1,
  annee_scolaire TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE INDEX ON evaluations(school_id, annee_scolaire, class_id);

CREATE TABLE grades (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  evaluation_id INT NOT NULL REFERENCES evaluations(id),
  student_id INT NOT NULL REFERENCES students(id),
  score NUMERIC(5,2),
  comment TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (evaluation_id, student_id)
);
CREATE INDEX ON grades(student_id);

CREATE TABLE absences (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  student_id INT NOT NULL REFERENCES students(id),
  class_id INT REFERENCES classes(id),
  date DATE NOT NULL,
  period TEXT DEFAULT 'Journée',
  type TEXT DEFAULT 'absence' CHECK (type IN ('absence','retard')),
  minutes INT,
  justified BOOLEAN DEFAULT FALSE,
  justification TEXT,
  justified_at TIMESTAMPTZ,
  annee_scolaire TEXT NOT NULL,
  recorded_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE INDEX ON absences(school_id, annee_scolaire);
CREATE INDEX ON absences(student_id);

CREATE TABLE teacher_absences (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  teacher_id INT NOT NULL REFERENCES teachers(id),
  date DATE NOT NULL, hours NUMERIC(4,1) DEFAULT 4,
  reason TEXT,
  replaced_by INT REFERENCES teachers(id),
  annee_scolaire TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);

CREATE TABLE fee_grid (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  annee_scolaire TEXT NOT NULL,
  label TEXT NOT NULL,
  category TEXT DEFAULT 'scolarite',
  amount NUMERIC(10,2) NOT NULL,
  due_date DATE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);

CREATE TABLE payments (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  student_id INT NOT NULL REFERENCES students(id),
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('especes','virement','mobile_money','cheque')),
  date DATE NOT NULL,
  reference TEXT, label TEXT,
  annee_scolaire TEXT NOT NULL,
  receipt_number TEXT,
  recorded_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE INDEX ON payments(school_id, annee_scolaire);
CREATE INDEX ON payments(student_id);

CREATE TABLE expenses (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  annee_scolaire TEXT NOT NULL,
  category TEXT NOT NULL, label TEXT,
  amount NUMERIC(12,2) NOT NULL, date DATE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);

CREATE TABLE files (
  id SERIAL PRIMARY KEY,
  school_id INT REFERENCES schools(id),
  filename TEXT NOT NULL, mime TEXT, size INT,
  data BYTEA NOT NULL,
  uploaded_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE homeworks (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  class_id INT NOT NULL REFERENCES classes(id),
  subject_id INT NOT NULL REFERENCES subjects(id),
  teacher_id INT REFERENCES teachers(id),
  title TEXT NOT NULL, description TEXT,
  due_date TIMESTAMPTZ NOT NULL,
  max_score NUMERIC(5,2) DEFAULT 20,
  correction_file_id INT REFERENCES files(id),
  annee_scolaire TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE TABLE homework_files (homework_id INT REFERENCES homeworks(id), file_id INT REFERENCES files(id), PRIMARY KEY (homework_id, file_id));

CREATE TABLE submissions (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  homework_id INT NOT NULL REFERENCES homeworks(id),
  student_id INT NOT NULL REFERENCES students(id),
  submitted_at TIMESTAMPTZ DEFAULT now(),
  note TEXT,
  score NUMERIC(5,2), comment TEXT, graded_at TIMESTAMPTZ,
  UNIQUE (homework_id, student_id)
);
CREATE TABLE submission_files (submission_id INT REFERENCES submissions(id) ON DELETE CASCADE, file_id INT REFERENCES files(id), PRIMARY KEY (submission_id, file_id));
CREATE TABLE homework_views (homework_id INT REFERENCES homeworks(id), user_id INT REFERENCES users(id), student_id INT REFERENCES students(id), seen_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (homework_id, user_id, student_id));

CREATE TABLE calendar_events (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('examen','oral','vacances','evenement','reunion','sortie')),
  start_date TIMESTAMPTZ NOT NULL, end_date TIMESTAMPTZ,
  class_id INT REFERENCES classes(id),
  description TEXT,
  annee_scolaire TEXT NOT NULL,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);

CREATE TABLE messages (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  sender_id INT NOT NULL REFERENCES users(id),
  subject TEXT NOT NULL, body TEXT NOT NULL,
  student_id INT REFERENCES students(id),
  thread_id INT REFERENCES messages(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent')),
  draft_recipients INT[],
  important BOOLEAN DEFAULT FALSE,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX ON messages(school_id, sender_id);
CREATE TABLE message_recipients (
  id SERIAL PRIMARY KEY,
  message_id INT NOT NULL REFERENCES messages(id),
  user_id INT NOT NULL REFERENCES users(id),
  read_at TIMESTAMPTZ,
  hidden BOOLEAN DEFAULT FALSE
);
CREATE INDEX ON message_recipients(user_id);
CREATE INDEX ON message_recipients(message_id);
CREATE TABLE message_files (message_id INT REFERENCES messages(id), file_id INT REFERENCES files(id), PRIMARY KEY (message_id, file_id));

-- Messages envoyés : immuables (trigger)
CREATE OR REPLACE FUNCTION protect_sent_messages() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'sent' THEN
    RAISE EXCEPTION 'Un message envoyé est immuable';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_protect_sent BEFORE UPDATE OR DELETE ON messages FOR EACH ROW EXECUTE FUNCTION protect_sent_messages();

CREATE TABLE announcements (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  author_id INT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL, body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all','parents','teachers','students','staff')),
  corrects_id INT REFERENCES announcements(id),
  published_at TIMESTAMPTZ DEFAULT now()
);
CREATE OR REPLACE FUNCTION protect_announcements() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'Une annonce publiée est immuable'; END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_protect_ann BEFORE UPDATE OR DELETE ON announcements FOR EACH ROW EXECUTE FUNCTION protect_announcements();
CREATE TABLE announcement_reads (announcement_id INT REFERENCES announcements(id), user_id INT REFERENCES users(id), read_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (announcement_id, user_id));

CREATE TABLE notifications (
  id SERIAL PRIMARY KEY,
  school_id INT REFERENCES schools(id),
  user_id INT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL, title TEXT NOT NULL, body TEXT, link TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX ON notifications(user_id, read_at);
CREATE INDEX ON notifications(school_id, created_at);

CREATE TABLE delivery_log (
  id SERIAL PRIMARY KEY,
  school_id INT REFERENCES schools(id),
  recipient_id INT REFERENCES users(id),
  channel TEXT NOT NULL, subject TEXT,
  status TEXT NOT NULL DEFAULT 'envoye',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE complaints (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  parent_id INT NOT NULL REFERENCES users(id),
  student_id INT REFERENCES students(id),
  category TEXT DEFAULT 'Autre',
  subject TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT DEFAULT 'ouverte' CHECK (status IN ('ouverte','en_cours','resolue')),
  response TEXT, resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ
);

CREATE TABLE preinscriptions (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id),
  child_first_name TEXT NOT NULL, child_last_name TEXT NOT NULL,
  birth_date DATE, gender TEXT, level TEXT,
  parent_name TEXT NOT NULL, parent_email TEXT, parent_phone TEXT,
  city TEXT, medical_notes TEXT,
  status TEXT DEFAULT 'en_attente' CHECK (status IN ('en_attente','acceptee','refusee')),
  student_id INT REFERENCES students(id),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE audit_log (
  id SERIAL PRIMARY KEY,
  school_id INT REFERENCES schools(id),
  user_id INT REFERENCES users(id),
  action TEXT NOT NULL, entity TEXT NOT NULL, entity_id INT,
  old_values JSONB, new_values JSONB,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX ON audit_log(school_id, created_at DESC);
