import test from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { appointmentInstant, normalizeWhatsAppPhone, reminderInstants, whatsappTemplatePayload } from './scheduler.js';

test('computes reminders in Europe/Madrid across daylight-saving offsets', () => {
  const reminder = reminderInstants('2027-03-29', '12:00', [24], DateTime.fromISO('2027-03-20', { zone: 'Europe/Madrid' }))[0];
  assert.equal(reminder.sendAt.toISOString(), '2027-03-28T10:00:00.000Z');
});

test('rejects invalid appointment times and unsupported reminder intervals', () => {
  assert.throws(() => appointmentInstant('2027-02-31', '10:00'));
  assert.throws(() => reminderInstants('2027-03-29', '12:00', [3]));
});

test('normalizes Spanish mobile numbers and rejects malformed phone values', () => {
  assert.equal(normalizeWhatsAppPhone('600 111 222'), '34600111222');
  assert.equal(normalizeWhatsAppPhone('+1 (555) 010-1234'), '15550101234');
  assert.equal(normalizeWhatsAppPhone(''), '');
  assert.throws(() => normalizeWhatsAppPhone('600 ext. 222'));
  assert.throws(() => normalizeWhatsAppPhone('---'));
});

test('creates a template message using only the required reminder fields', () => {
  const payload = whatsappTemplatePayload({
    phone: '34600111222',
    greetingName: 'María',
    date: '2027-03-29',
    time: '12:00',
    templateName: 'recordatorio_cita',
    languageCode: 'es',
  });
  assert.equal(payload.type, 'template');
  assert.equal(payload.to, '34600111222');
  assert.deepEqual(payload.template.components[0].parameters.map((parameter) => parameter.text), ['María', '29 mar 2027', '12:00']);
});
