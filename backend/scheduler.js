import { DateTime } from 'luxon';

export const TIME_ZONE = 'Europe/Madrid';
export const ALLOWED_REMINDERS = new Set([1, 2, 24, 48]);

export function normalizeWhatsAppPhone(phone) {
  if (typeof phone !== 'string' || phone.length > 40 || (phone && !/^\+?[\d\s().-]+$/.test(phone))) {
    throw new Error('Introduce un teléfono con prefijo internacional válido.');
  }
  const digits = phone.replace(/\D/g, '');
  if (phone.trim() && !digits) throw new Error('Introduce un teléfono con prefijo internacional válido.');
  const normalized = digits.length === 9 ? `34${digits}` : digits;
  if (normalized && (normalized.length < 8 || normalized.length > 15)) {
    throw new Error('Introduce un teléfono con prefijo internacional válido.');
  }
  return normalized;
}

export function appointmentInstant(date, time) {
  const instant = DateTime.fromISO(`${date}T${time}`, { zone: TIME_ZONE });
  if (!instant.isValid || instant.toFormat('yyyy-MM-dd') !== date || instant.toFormat('HH:mm') !== time) {
    throw new Error('La fecha u hora de la cita no es válida.');
  }
  return instant;
}

export function reminderInstants(date, time, reminders, now = DateTime.now().setZone(TIME_ZONE)) {
  const appointment = appointmentInstant(date, time);
  return reminders.map((hoursBefore) => {
    if (!ALLOWED_REMINDERS.has(hoursBefore)) throw new Error('Intervalo de recordatorio no permitido.');
    return {
      hoursBefore,
      sendAt: appointment.minus({ hours: hoursBefore }).toUTC().toJSDate(),
      appointmentAt: appointment.toUTC().toJSDate(),
      expired: appointment <= now,
    };
  });
}

export function whatsappTemplatePayload({ phone, greetingName, date, time, templateName, languageCode }) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: phone,
    type: 'template',
    template: {
      name: templateName,
      language: { code: languageCode },
      components: [{
        type: 'body',
        parameters: [
          { type: 'text', text: greetingName },
          { type: 'text', text: DateTime.fromISO(date, { zone: TIME_ZONE }).toLocaleString(DateTime.DATE_MED, { locale: 'es-ES' }) },
          { type: 'text', text: time },
        ],
      }],
    },
  };
}
