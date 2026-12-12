import crypto from 'node:crypto';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { DateTime } from 'luxon';
import pg from 'pg';
import cron from 'node-cron';
import { ALLOWED_REMINDERS, appointmentInstant, normalizeWhatsAppPhone, reminderInstants, whatsappTemplatePayload } from './scheduler.js';

const { Pool } = pg;
const app = express();
const port = Number(process.env.PORT || 3000);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'disable' ? false : { rejectUnauthorized: false } });

app.disable('x-powered-by');
app.set('trust proxy', 1);
const allowedOrigins = new Set((process.env.ALLOWED_ORIGINS || 'https://localhost,http://localhost,capacitor://localhost').split(',').map((origin) => origin.trim()).filter(Boolean));
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    callback(new Error('Origen no autorizado.'));
  },
  methods: ['GET', 'PUT', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json({ limit: '32kb' }));

const required = ['DATABASE_URL', 'ADMIN_USERNAME', 'ADMIN_PASSWORD', 'JWT_SECRET'];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
if (process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters.');

const configuredWhatsApp = () => [
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_TEMPLATE_NAME',
  'WHATSAPP_LANGUAGE_CODE',
  'WHATSAPP_GRAPH_API_VERSION',
].every((key) => process.env[key]);

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      appointment_date DATE NOT NULL,
      appointment_time TIME NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      greeting_name TEXT NOT NULL DEFAULT '',
      consent BOOLEAN NOT NULL DEFAULT FALSE,
      consent_date DATE,
      cancelled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS reminder_jobs (
      id BIGSERIAL PRIMARY KEY,
      appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
      hours_before INTEGER NOT NULL,
      send_at TIMESTAMPTZ NOT NULL,
      appointment_at TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
      attempts INTEGER NOT NULL DEFAULT 0,
      claimed_at TIMESTAMPTZ,
      last_error TEXT,
      sent_at TIMESTAMPTZ,
      UNIQUE (appointment_id, hours_before)
    );
    CREATE INDEX IF NOT EXISTS reminder_jobs_due_idx ON reminder_jobs (send_at) WHERE status = 'pending';
  `);
}

function authenticate(req, res, next) {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Sesión no autenticada.' });
  try {
    req.admin = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'La sesión ha caducado. Vuelve a iniciar sesión.' });
  }
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

function constantTimeEqual(left, right) {
  const leftHash = crypto.createHash('sha256').update(left).digest();
  const rightHash = crypto.createHash('sha256').update(right).digest();
  return crypto.timingSafeEqual(leftHash, rightHash);
}

app.get('/health', (_req, res) => res.json({ ok: true }));

app.post('/api/auth/login', loginLimiter, (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const userValid = constantTimeEqual(username, process.env.ADMIN_USERNAME);
  const passwordValid = constantTimeEqual(password, process.env.ADMIN_PASSWORD);
  if (!userValid || !passwordValid) return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
  const token = jwt.sign({ sub: username }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.json({ token });
});

app.get('/api/status', authenticate, (_req, res) => {
  res.json({ whatsappConfigured: configuredWhatsApp() });
});

app.put('/api/appointments/:id', authenticate, async (req, res, next) => {
  try {
    const id = req.params.id;
    const { date, time, phone, greetingName, consent, consentDate, reminders, cancelled } = req.body || {};
    if (!/^[\w-]{1,100}$/.test(id)) return res.status(400).json({ error: 'Identificador de cita no válido.' });
    if (typeof date !== 'string' || typeof time !== 'string') return res.status(400).json({ error: 'La fecha y hora son obligatorias.' });
    const appointmentAt = appointmentInstant(date, time);
    if (typeof phone !== 'string' || phone.length > 40 || typeof greetingName !== 'string' || greetingName.length > 100) {
      return res.status(400).json({ error: 'Teléfono o nombre de saludo no válido.' });
    }
    if (typeof consent !== 'boolean' || typeof cancelled !== 'boolean') return res.status(400).json({ error: 'Consentimiento o estado de cita no válido.' });
    let normalizedPhone;
    let normalizedGreetingName;
    if (consent) {
      try {
        normalizedPhone = normalizeWhatsAppPhone(phone);
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      normalizedGreetingName = greetingName.trim();
    } else {
      normalizedPhone = '';
      normalizedGreetingName = '';
    }
    if (!Array.isArray(reminders) || reminders.some((value) => !ALLOWED_REMINDERS.has(Number(value)))) {
      return res.status(400).json({ error: 'Los intervalos de recordatorio no son válidos.' });
    }
    const consentDay = consentDate ? String(consentDate) : null;
    const todayInMadrid = DateTime.now().setZone('Europe/Madrid').toISODate();
    const parsedConsentDate = consentDay ? DateTime.fromISO(consentDay, { zone: 'Europe/Madrid' }) : null;
    const validConsentDate = parsedConsentDate?.isValid && parsedConsentDate.toISODate() === consentDay;
    if (consent && (!validConsentDate || consentDay > todayInMadrid)) {
      return res.status(400).json({ error: 'El consentimiento requiere una fecha válida.' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO appointments (id, appointment_date, appointment_time, phone, greeting_name, consent, consent_date, cancelled, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
         ON CONFLICT (id) DO UPDATE SET appointment_date = EXCLUDED.appointment_date, appointment_time = EXCLUDED.appointment_time,
         phone = EXCLUDED.phone, greeting_name = EXCLUDED.greeting_name, consent = EXCLUDED.consent, consent_date = EXCLUDED.consent_date,
         cancelled = EXCLUDED.cancelled, updated_at = NOW()`,
        [id, date, time, normalizedPhone, normalizedGreetingName, consent, consent ? consentDay : null, cancelled],
      );
      await client.query(
        `UPDATE reminder_jobs SET status = 'skipped', last_error = 'La cita se modificó mientras se procesaba el recordatorio.'
         WHERE appointment_id = $1 AND status = 'sending'`,
        [id],
      );
      await client.query(`DELETE FROM reminder_jobs WHERE appointment_id = $1 AND status IN ('pending', 'failed', 'skipped')`, [id]);

      const eligible = consent && !!consentDay && !!normalizedPhone && !!normalizedGreetingName && !cancelled && appointmentAt > new Date();
      if (eligible) {
        const scheduled = reminderInstants(date, time, reminders.map(Number));
        for (const item of scheduled) {
          if (item.expired || item.sendAt <= new Date()) continue;
          await client.query(
            `INSERT INTO reminder_jobs (appointment_id, hours_before, send_at, appointment_at)
             VALUES ($1, $2, $3, $4) ON CONFLICT (appointment_id, hours_before) DO UPDATE
             SET send_at = EXCLUDED.send_at, appointment_at = EXCLUDED.appointment_at, status = 'pending',
             attempts = 0, claimed_at = NULL, last_error = NULL, sent_at = NULL
             WHERE reminder_jobs.status IN ('pending', 'failed', 'skipped')`,
            [id, item.hoursBefore, item.sendAt, item.appointmentAt],
          );
        }
      }
      await client.query('COMMIT');
      res.json({ ok: true, scheduled: eligible ? reminders.length : 0 });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('fecha u hora')) return res.status(400).json({ error: error.message });
    next(error);
  }
});

async function sendWhatsAppMessage(job) {
  const apiUrl = `https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_API_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const payload = whatsappTemplatePayload({
    phone: job.phone,
    greetingName: job.greeting_name,
    date: job.appointment_date,
    time: String(job.appointment_time).slice(0, 5),
    templateName: process.env.WHATSAPP_TEMPLATE_NAME,
    languageCode: process.env.WHATSAPP_LANGUAGE_CODE,
  });
  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error?.message || `Meta Graph API respondió ${response.status}.`);
  }
}

async function claimDueJob() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT j.id, j.appointment_id, j.attempts, a.phone, a.greeting_name, a.appointment_date, a.appointment_time, j.appointment_at
      FROM reminder_jobs j
      JOIN appointments a ON a.id = j.appointment_id
      WHERE (j.status = 'pending' AND j.send_at <= NOW())
         OR (j.status = 'sending' AND j.claimed_at < NOW() - INTERVAL '15 minutes')
      ORDER BY j.send_at
      LIMIT 1
      FOR UPDATE OF j SKIP LOCKED
    `);
    const job = result.rows[0];
    if (!job) {
      await client.query('COMMIT');
      return null;
    }
    await client.query(
      `UPDATE reminder_jobs SET status = 'sending', attempts = attempts + 1, claimed_at = NOW() WHERE id = $1`,
      [job.id],
    );
    await client.query('COMMIT');
    return { ...job, attempts: Number(job.attempts) + 1 };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function processDueJobs() {
  if (!configuredWhatsApp()) return;
  for (let count = 0; count < 10; count += 1) {
    const job = await claimDueJob();
    if (!job) return;
    const active = await pool.query(
      `SELECT 1 FROM reminder_jobs j JOIN appointments a ON a.id = j.appointment_id
       WHERE j.id = $1 AND j.status = 'sending' AND a.consent = TRUE AND a.cancelled = FALSE
       AND a.phone <> '' AND a.greeting_name <> '' AND a.consent_date <= CURRENT_DATE`,
      [job.id],
    );
    if (!active.rowCount) {
      await pool.query(`UPDATE reminder_jobs SET status = 'skipped', last_error = 'La cita ya no cumple las condiciones de envío.' WHERE id = $1`, [job.id]);
      continue;
    }
    if (new Date(job.appointment_at) <= new Date()) {
      await pool.query(`UPDATE reminder_jobs SET status = 'skipped', last_error = 'La cita ya ha pasado.' WHERE id = $1`, [job.id]);
      continue;
    }
    try {
      await sendWhatsAppMessage(job);
      await pool.query(`UPDATE reminder_jobs SET status = 'sent', sent_at = NOW(), last_error = NULL WHERE id = $1`, [job.id]);
    } catch (error) {
      const failed = job.attempts >= 3;
      const message = String(error.message || 'Error al enviar recordatorio.').slice(0, 500);
      await pool.query(
        `UPDATE reminder_jobs SET status = $2, send_at = CASE WHEN $2 = 'pending' THEN NOW() + INTERVAL '5 minutes' ELSE send_at END,
         last_error = $3 WHERE id = $1`,
        [job.id, failed ? 'failed' : 'pending', message],
      );
      console.error(`WhatsApp reminder ${job.id} ${failed ? 'failed permanently' : 'will retry'}: ${message}`);
    }
  }
}

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Error interno del backend.' });
});

await initializeDatabase();
cron.schedule('* * * * *', () => {
  processDueJobs().catch((error) => console.error('Reminder scheduler failed:', error));
});
app.listen(port, '0.0.0.0', () => console.log(`Parres Agenda API listening on ${port}`));
