import { Contacts } from '@capacitor-community/contacts';

window.parresContacts = Contacts;

const API_URL_KEY = 'parres_backend_url';
const API_TOKEN_KEY = 'parres_backend_token';
const $ = (id) => document.getElementById(id);

function apiUrl(path) {
  const base = $('backendUrl').value.trim().replace(/\/+$/, '');
  if (!base) throw new Error('Introduce la URL del backend.');
  return `${base}${path}`;
}

async function request(path, options = {}) {
  const token = sessionStorage.getItem(API_TOKEN_KEY);
  const response = await fetch(apiUrl(path), {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) sessionStorage.removeItem(API_TOKEN_KEY);
    throw new Error(body.error || `Error del backend (${response.status}).`);
  }
  return body;
}

function reminderPayload(appointment) {
  return {
    date: appointment.date,
    time: appointment.time,
    phone: appointment.phone || '',
    greetingName: appointment.greetingName || '',
    consent: !!appointment.consent,
    consentDate: appointment.consentDate || '',
    reminders: appointment.reminders || (appointment.reminder ? [appointment.reminder] : []),
    cancelled: !!appointment.cancelled,
  };
}

async function syncAppointment(appointment) {
  if (!sessionStorage.getItem(API_TOKEN_KEY) || !appointment?.id) return;
  await request(`/api/appointments/${encodeURIComponent(appointment.id)}`, {
    method: 'PUT',
    body: JSON.stringify(reminderPayload(appointment)),
  });
}

function localAppointments() {
  const data = JSON.parse(localStorage.getItem('parres_agenda_v1') || '{"appointments":[]}');
  return Array.isArray(data.appointments) ? data.appointments : [];
}

function setBackendStatus(message, isError = false) {
  const status = $('backendStatus');
  status.textContent = message;
  status.style.color = isError ? 'var(--red)' : '';
}

$('backendUrl').value = localStorage.getItem(API_URL_KEY) || '';
if (sessionStorage.getItem(API_TOKEN_KEY)) {
  $('disconnectBackendBtn').classList.remove('hidden');
  setBackendStatus('Sesión de backend activa en este dispositivo.');
}

$('connectBackendBtn').addEventListener('click', async () => {
  const base = $('backendUrl').value.trim().replace(/\/+$/, '');
  const username = $('backendUsername').value.trim();
  const password = $('backendPassword').value;
  try {
    const parsedUrl = new URL(base);
    if (parsedUrl.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsedUrl.hostname)) {
      throw new Error('La URL del backend debe usar HTTPS.');
    }
    if (!username || !password) throw new Error('Introduce el usuario y la contraseña de administrador.');
    localStorage.setItem(API_URL_KEY, base);
    const result = await request('/api/auth/login', {
      method: 'POST',
      headers: {},
      body: JSON.stringify({ username, password }),
    });
    sessionStorage.setItem(API_TOKEN_KEY, result.token);
    $('backendPassword').value = '';
    $('disconnectBackendBtn').classList.remove('hidden');
    const appointments = localAppointments();
    for (const appointment of appointments) await syncAppointment(appointment);
    const status = await request('/api/status');
    setBackendStatus(
      status.whatsappConfigured
        ? `Backend conectado. ${appointments.length} citas sincronizadas; WhatsApp está configurado.`
        : `Backend conectado. ${appointments.length} citas sincronizadas; falta configurar Meta y la plantilla aprobada.`,
    );
  } catch (error) {
    setBackendStatus(error.message || 'No se pudo conectar con el backend.', true);
  } finally {
    $('backendPassword').value = '';
  }
});

$('disconnectBackendBtn').addEventListener('click', () => {
  sessionStorage.removeItem(API_TOKEN_KEY);
  $('disconnectBackendBtn').classList.add('hidden');
  setBackendStatus('Backend desconectado. Las nuevas citas solo se guardarán en este dispositivo.');
});

$('appointmentForm').addEventListener('submit', () => {
  window.setTimeout(async () => {
    const appointments = localAppointments();
    const latest = appointments.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))[0];
    if (!latest || !sessionStorage.getItem(API_TOKEN_KEY)) return;
    try {
      await syncAppointment(latest);
      setBackendStatus('Cita guardada y recordatorios sincronizados.');
    } catch (error) {
      setBackendStatus(`Cita guardada localmente, pero no se sincronizó: ${error.message}`, true);
    }
  }, 0);
});

document.addEventListener('click', (event) => {
  const cancelButton = event.target.closest('[data-cancel]');
  if (!cancelButton) return;
  const appointmentId = cancelButton.dataset.cancel;
  window.setTimeout(async () => {
    const appointment = localAppointments().find((item) => item.id === appointmentId);
    if (!appointment?.cancelled || !sessionStorage.getItem(API_TOKEN_KEY)) return;
    try {
      await syncAppointment(appointment);
      setBackendStatus('Cita cancelada y recordatorios pendientes anulados.');
    } catch (error) {
      setBackendStatus(`Cita cancelada localmente, pero no se sincronizó: ${error.message}`, true);
    }
  }, 0);
});
