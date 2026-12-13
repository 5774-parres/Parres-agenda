(() => {
  const CONFIG_KEY = 'parres_supabase_config_v1';
  const SESSION_KEY = 'parres_supabase_session_v1';
  const USER_KEY = 'parres_supabase_user_v1';
  const DEFAULT_URL = 'https://nedflrehrzjqgeybnnyw.supabase.co';
  const $ = id => document.getElementById(id);
  const statusElement = $('syncStatus');
  let config = readJson(CONFIG_KEY, { url: DEFAULT_URL, anonKey: '' });
  let session = readJson(SESSION_KEY, null);
  let syncPromise = null;
  let syncTimer = null;

  function readJson(key, fallback) {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch (error) {
      console.error(`No se pudo leer ${key}.`, error);
      return fallback;
    }
  }

  function setStatus(message) {
    statusElement.textContent = message;
  }

  function saveSession(value) {
    session = value;
    localStorage.setItem(SESSION_KEY, JSON.stringify(value));
    updateControls();
  }

  function updateControls() {
    const configured = Boolean(config.url && config.anonKey);
    const signedIn = Boolean(session?.access_token && session?.user?.id);
    $('syncLogin').disabled = !configured;
    $('syncSignup').disabled = !configured;
    $('syncNow').classList.toggle('hidden', !signedIn);
    $('syncLogout').classList.toggle('hidden', !signedIn);
  }

  function apiUrl(path) {
    return `${config.url.replace(/\/+$/, '')}${path}`;
  }

  async function request(path, { method = 'GET', body, token, authEndpoint = false, prefer, retry = true } = {}) {
    if (!config.url || !config.anonKey) throw new Error('Guarda la URL y la clave pública de Supabase antes de continuar.');
    const headers = { apikey: config.anonKey, Accept: 'application/json' };
    const bearer = token || (!authEndpoint ? session?.access_token : null);
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;

    let response;
    try {
      response = await fetch(apiUrl(path), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch (error) {
      throw new Error(`No se pudo conectar con Supabase: ${error.message}`);
    }

    if (response.status === 401 && retry && !authEndpoint && session?.refresh_token) {
      await refreshSession();
      return request(path, { method, body, token: session.access_token, authEndpoint, prefer, retry: false });
    }

    const responseText = await response.text();
    let result = null;
    if (responseText) {
      try {
        result = JSON.parse(responseText);
      } catch {
        throw new Error('Supabase devolvió una respuesta que no se pudo interpretar.');
      }
    }
    if (!response.ok) {
      const detail = result?.msg || result?.message || result?.error_description || result?.hint || result?.details;
      throw new Error(detail ? `Supabase: ${detail}` : `La solicitud a Supabase falló (${response.status}).`);
    }
    return result;
  }

  function persistAuthResult(result) {
    if (!result?.access_token || !result?.refresh_token || !result?.user?.id) {
      throw new Error('La respuesta de autenticación no contiene una sesión válida.');
    }
    const expiresAt = result.expires_at
      ? (result.expires_at < 10000000000 ? result.expires_at * 1000 : result.expires_at)
      : Date.now() + (result.expires_in || 3600) * 1000;
    saveSession({
      access_token: result.access_token,
      refresh_token: result.refresh_token,
      expires_at: expiresAt,
      user: result.user
    });
  }

  async function refreshSession() {
    if (!session?.refresh_token) throw new Error('La sesión ha caducado. Inicia sesión de nuevo.');
    const result = await request('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: session.refresh_token },
      authEndpoint: true,
      retry: false
    });
    persistAuthResult(result);
  }

  async function accessToken() {
    if (!session?.access_token || !session?.refresh_token) throw new Error('Inicia sesión para sincronizar la agenda.');
    if (session.expires_at < Date.now() + 60000) await refreshSession();
    return session.access_token;
  }

  function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  }

  function recordTime(record) {
    const value = Date.parse(record.updatedAt || record.createdAt || '');
    return Number.isNaN(value) ? 0 : value;
  }

  function mergeRecords(localRecords, remoteRecords) {
    const byId = new Map();
    for (const candidate of [...remoteRecords, ...localRecords]) {
      if (!candidate || typeof candidate.id !== 'string') continue;
      const current = byId.get(candidate.id);
      if (!current || recordTime(candidate) > recordTime(current) ||
        (recordTime(candidate) === recordTime(current) &&
          stableStringify(candidate) > stableStringify(current))) {
        byId.set(candidate.id, candidate);
      }
    }
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  function mergeSnapshots(local, remote) {
    return {
      appointments: mergeRecords(local.appointments || [], remote.appointments || []),
      people: mergeRecords(local.people || [], remote.people || [])
    };
  }

  function currentSnapshot() {
    const current = window.getAgendaData();
    return JSON.parse(JSON.stringify({
      appointments: current.appointments || [],
      people: current.people || []
    }));
  }

  async function syncNow() {
    if (syncPromise) return syncPromise;
    syncPromise = (async () => {
      const token = await accessToken();
      const userId = session.user.id;
      const linkedUserId = localStorage.getItem(USER_KEY);
      if (linkedUserId && linkedUserId !== userId) {
        throw new Error('Este dispositivo contiene datos vinculados a otra cuenta. Inicia sesión con la cuenta usada anteriormente para evitar mezclar datos.');
      }

      for (let attempt = 0; attempt < 4; attempt++) {
        const rows = await request(
          `/rest/v1/agenda_snapshots?user_id=eq.${encodeURIComponent(userId)}&select=payload,revision`,
          { token }
        );
        if (!Array.isArray(rows) || rows.length > 1) {
          throw new Error('No se pudo leer una copia válida de la agenda en Supabase.');
        }

        const row = rows[0];
        const remote = row?.payload || { appointments: [], people: [] };
        if (!Array.isArray(remote.appointments) || !Array.isArray(remote.people)) {
          throw new Error('La copia remota no tiene el formato esperado; no se modificaron los datos.');
        }
        const merged = mergeSnapshots(currentSnapshot(), remote);
        window.replaceAgendaData(merged);

        if (row && stableStringify(merged) === stableStringify(remote)) {
          localStorage.setItem(USER_KEY, userId);
          setStatus(`Sincronizado · ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`);
          return;
        }

        if (!row) {
          try {
            await request('/rest/v1/agenda_snapshots', {
              method: 'POST',
              token,
              prefer: 'return=minimal',
              body: { user_id: userId, payload: merged, revision: 1 }
            });
            localStorage.setItem(USER_KEY, userId);
            setStatus(`Sincronizado · ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`);
            return;
          } catch (error) {
            if (/duplicate|unique|already exists/i.test(error.message) && attempt < 3) continue;
            throw error;
          }
        }

        const revision = Number(row.revision);
        if (!Number.isSafeInteger(revision) || revision < 1) {
          throw new Error('La revisión remota de la agenda no es válida; no se modificaron los datos.');
        }
        const updated = await request(
          `/rest/v1/agenda_snapshots?user_id=eq.${encodeURIComponent(userId)}&revision=eq.${revision}`,
          {
            method: 'PATCH',
            token,
            prefer: 'return=representation',
            body: { payload: merged, revision: revision + 1, updated_at: new Date().toISOString() }
          }
        );
        if (Array.isArray(updated) && updated.length === 1) {
          localStorage.setItem(USER_KEY, userId);
          setStatus(`Sincronizado · ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`);
          return;
        }
      }
      throw new Error('La agenda cambió en el otro móvil durante la sincronización. Vuelve a intentarlo.');
    })().catch(error => {
      setStatus(`No se pudo sincronizar: ${error.message}`);
      throw error;
    }).finally(() => {
      syncPromise = null;
    });
    return syncPromise;
  }

  async function authenticate(action) {
    const email = $('syncEmail').value.trim();
    const password = $('syncPassword').value;
    if (!email || !password) {
      setStatus('Introduce el correo y la contraseña.');
      return;
    }
    if (password.length < 6) {
      setStatus('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    try {
      setStatus(action === 'signup' ? 'Creando la cuenta…' : 'Iniciando sesión…');
      const result = action === 'signup'
        ? await request('/auth/v1/signup', { method: 'POST', body: { email, password }, authEndpoint: true })
        : await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password }, authEndpoint: true });

      if (!result?.access_token) {
        setStatus('Cuenta creada. Confirma el correo desde el enlace enviado y después inicia sesión.');
        return;
      }
      persistAuthResult(result);
      $('syncPassword').value = '';
      setStatus('Sesión iniciada. Sincronizando los datos…');
      await syncNow();
    } catch (error) {
      setStatus(`No se pudo completar la autenticación: ${error.message}`);
    }
  }

  $('supabaseUrl').value = config.url || DEFAULT_URL;
  $('supabaseAnonKey').value = config.anonKey || '';
  $('saveSupabaseConfig').addEventListener('click', () => {
    const url = $('supabaseUrl').value.trim().replace(/\/+$/, '');
    const anonKey = $('supabaseAnonKey').value.trim();
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      setStatus('Introduce una URL válida del proyecto Supabase.');
      return;
    }
    if (!['https:', 'http:'].includes(parsed.protocol) || (parsed.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(parsed.hostname))) {
      setStatus('La URL de Supabase debe usar HTTPS.');
      return;
    }
    if (!anonKey) {
      setStatus('Introduce la clave pública anon / publishable de Supabase.');
      return;
    }
    const changed = config.url !== url || config.anonKey !== anonKey;
    config = { url, anonKey };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    if (changed && session) {
      session = null;
      localStorage.removeItem(SESSION_KEY);
    }
    updateControls();
    setStatus(changed ? 'Configuración guardada. Inicia sesión para sincronizar.' : 'Configuración guardada.');
  });

  $('syncLogin').addEventListener('click', () => authenticate('login'));
  $('syncSignup').addEventListener('click', () => authenticate('signup'));
  $('syncNow').addEventListener('click', () => syncNow().catch(() => {}));
  $('syncLogout').addEventListener('click', async () => {
    try {
      if (session?.access_token) {
        await request('/auth/v1/logout', { method: 'POST', token: session.access_token, authEndpoint: true });
      }
    } catch (error) {
      console.error('No se pudo invalidar la sesión remota.', error);
    } finally {
      session = null;
      localStorage.removeItem(SESSION_KEY);
      updateControls();
      setStatus('Sesión cerrada. Los datos locales se conservan en este dispositivo.');
    }
  });

  window.addEventListener('agenda:data-changed', () => {
    if (!session?.access_token) return;
    clearTimeout(syncTimer);
    setStatus('Cambios guardados en este móvil; sincronizando…');
    syncTimer = setTimeout(() => syncNow().catch(() => {}), 800);
  });
  window.addEventListener('focus', () => {
    if (session?.access_token) syncNow().catch(() => {});
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && session?.access_token) syncNow().catch(() => {});
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && session?.access_token) syncNow().catch(() => {});
  }, 30000);

  updateControls();
  if (session?.access_token && session?.refresh_token && config.anonKey) {
    setStatus('Sesión guardada. Comprobando sincronización…');
    syncNow().catch(() => {});
  } else if (!config.anonKey) {
    setStatus('Introduce y guarda la clave pública de Supabase para activar la sincronización.');
  }
})();
