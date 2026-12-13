const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(new URL('../sync.js', `file://${__filename}`), 'utf8');

function createHarness(initialData) {
  const elements = new Map();
  const storage = new Map();
  const requests = [];
  let row = null;
  let authenticatedUserId = 'user-1';

  class Element {
    constructor() {
      this.value = '';
      this.textContent = '';
      this.disabled = false;
      this.handlers = new Map();
      this.classList = { toggle() {} };
    }

    addEventListener(type, handler) {
      if (!this.handlers.has(type)) this.handlers.set(type, []);
      this.handlers.get(type).push(handler);
    }

    async click() {
      for (const handler of this.handlers.get('click') || []) {
        await handler({ target: this });
      }
    }
  }

  const document = {
    visibilityState: 'visible',
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    addEventListener() {}
  };
  const localStorage = {
    getItem(key) {
      return storage.has(key) ? storage.get(key) : null;
    },
    setItem(key, value) {
      storage.set(key, String(value));
    },
    removeItem(key) {
      storage.delete(key);
    }
  };
  const window = {
    getAgendaData: () => initialData,
    replaceAgendaData: value => {
      initialData.appointments = value.appointments;
      initialData.people = value.people;
    },
    addEventListener() {}
  };
  const fetch = async (input, options = {}) => {
    const url = new URL(input);
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ url, options, body });

    if (url.pathname === '/auth/v1/signup' || url.pathname === '/auth/v1/token') {
      return new Response(JSON.stringify({
        access_token: 'test-access-token',
        refresh_token: 'test-refresh-token',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: authenticatedUserId, email: body.email }
      }), { status: 200 });
    }
    if (url.pathname === '/rest/v1/agenda_snapshots' && options.method === 'GET') {
      return new Response(JSON.stringify(row ? [row] : []), { status: 200 });
    }
    if (url.pathname === '/rest/v1/agenda_snapshots' && options.method === 'POST') {
      row = { ...body, updated_at: new Date().toISOString() };
      return new Response('', { status: 201 });
    }
    if (url.pathname === '/rest/v1/agenda_snapshots' && options.method === 'PATCH') {
      const expectedRevision = Number(url.searchParams.get('revision').slice(3));
      if (row && row.revision === expectedRevision) {
        row = { ...row, ...body };
        return new Response(JSON.stringify([row]), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    }
    throw new Error(`Unexpected request: ${options.method} ${url.pathname}`);
  };

  vm.runInNewContext(source, {
    URL,
    Date,
    JSON,
    console,
    document,
    fetch,
    localStorage,
    window,
    setTimeout,
    clearTimeout,
    setInterval() {}
  });

  return {
    elements,
    element: id => document.getElementById(id),
    data: initialData,
    requests,
    localStorage,
    get row() { return row; },
    set authenticatedUserId(value) { authenticatedUserId = value; }
  };
}

test('creates an authenticated snapshot and merges remote appointments', async () => {
  const harness = createHarness({
    appointments: [{
      id: 'local-appointment',
      name: 'Contacto local',
      updatedAt: '2026-12-13T07:00:00.000Z'
    }],
    people: []
  });
  const element = id => harness.element(id);

  element('supabaseAnonKey').value = 'public-test-key';
  await element('saveSupabaseConfig').click();
  element('syncEmail').value = 'admin@example.test';
  element('syncPassword').value = 'test-password';
  await element('syncSignup').click();

  assert.equal(harness.row.user_id, 'user-1');
  assert.equal(harness.row.revision, 1);
  assert.equal(harness.row.payload.appointments.length, 1);
  assert.ok(Number(JSON.parse(harness.localStorage.getItem('parres_supabase_session_v1')).expires_at) > Date.now());

  harness.row.payload.appointments.push({
    id: 'remote-appointment',
    name: 'Contacto remoto',
    updatedAt: '2026-12-13T07:01:00.000Z'
  });
  harness.row.revision = 2;
  harness.data.appointments.push({
    id: 'new-local-appointment',
    name: 'Nueva cita local',
    updatedAt: '2026-12-13T07:02:00.000Z'
  });
  await element('syncNow').click();

  assert.equal(harness.row.revision, 3, element('syncStatus').textContent);
  assert.deepEqual(
    harness.row.payload.appointments.map(item => item.id).sort(),
    ['local-appointment', 'new-local-appointment', 'remote-appointment']
  );
});

test('blocks a different account from reading or uploading linked local data', async () => {
  const harness = createHarness({ appointments: [], people: [] });
  const element = id => harness.element(id);

  element('supabaseAnonKey').value = 'public-test-key';
  await element('saveSupabaseConfig').click();
  element('syncEmail').value = 'admin@example.test';
  element('syncPassword').value = 'test-password';
  await element('syncSignup').click();

  const priorRequestCount = harness.requests.length;
  harness.authenticatedUserId = 'user-2';
  element('syncEmail').value = 'other@example.test';
  element('syncPassword').value = 'test-password';
  await element('syncLogin').click();

  assert.equal(harness.requests.length, priorRequestCount + 1);
  assert.equal(harness.requests.at(-1).url.pathname, '/auth/v1/token');
  assert.match(element('syncStatus').textContent, /vinculados a otra cuenta/);
});
