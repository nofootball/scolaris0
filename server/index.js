const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const { pool } = require('./db');
const { authenticate, needSchool } = require('./auth');
const { HttpError } = require('./util');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(compression());
app.use(express.json({ limit: '2mb' }));

// Redirection HTTPS en production (derrière un proxy cloud)
app.use((req, res, next) => {
  if (process.env.FORCE_HTTPS === 'true' && req.headers['x-forwarded-proto'] === 'http') return res.redirect(301, `https://${req.headers.host}${req.url}`);
  next();
});

app.get('/api/health', async (req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true }); } catch (e) { res.status(503).json({ ok: false }); }
});

const core = require('./routes/core');
const messaging = require('./routes/messaging');
app.use('/api', core.pub);
app.use('/api', core.r);

const tenant = express.Router();
tenant.use(authenticate, needSchool);
tenant.use('/', require('./routes/entities'));
tenant.use('/timetable', require('./routes/timetable'));
tenant.use('/', require('./routes/grades'));
tenant.use('/absences', require('./routes/attendance'));
tenant.use('/payments', require('./routes/payments'));
tenant.use('/homeworks', require('./routes/homework'));
tenant.use('/messages', messaging.messages);
tenant.use('/announcements', messaging.announcements);
tenant.use('/notifications', messaging.notifications);
tenant.use('/complaints', messaging.complaints);
tenant.use('/bi', require('./routes/bi'));
app.use('/api', tenant);

app.use('/api', (req, res) => res.status(404).json({ error: 'Route inconnue' }));

// Frontend (React build) + PWA
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { maxAge: '1h', index: false }));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Fichier trop volumineux (8 Mo max.)' });
  if (err.code === '23505') return res.status(409).json({ error: 'Cet enregistrement existe déjà' });
  if (err.code === '23503') return res.status(409).json({ error: 'Référence invalide ou enregistrement lié' });
  if (err.code === '22P02' || err.code === '22007' || err.code === '22008') return res.status(422).json({ error: 'Valeur saisie invalide' });
  if (err.code === 'P0001') return res.status(403).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Erreur serveur' });
});

const PORT = process.env.PORT || 3000;
async function start() {
  // Initialisation automatique de la base au premier démarrage (cloud)
  const { rows } = await pool.query(`SELECT to_regclass('public.schools') AS t`);
  if (!rows[0].t) {
    console.log('Base vide : création du schéma et des données de démonstration…');
    await require('./seed').run();
  }
  app.listen(PORT, () => console.log(`Scolaris en écoute sur le port ${PORT}`));
}
if (require.main === module) start().catch((e) => { console.error(e); process.exit(1); });
module.exports = app;
