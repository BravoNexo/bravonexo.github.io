// A session lives only in this page. The gateway verifies the selected RG
// against the signed-in user before we make any module available.
const LOGIN = '/functions/v1/gestao-password-entry';
const PILOT = '/functions/v1/bravonexo-piloto?view=';
const REFRESH = '/auth/v1/token?grant_type=refresh_token';
const LOGOUT = '/auth/v1/logout?scope=local';
const POSTS = new Set(['duty-write','duty-receipt','calendar','calendar-pdf','applicants','save','receipt','cancel-request',
  'admin-panel','admin-swaps','admin-swap-write','admin-swap-receipt',
  'admin-ras-read','admin-ras-write','admin-ras-receipt',
  'vacation-year','vacation-batch','vacation-batch-receipt',
  'daily-read','daily-write','daily-receipt','daily-prepare','daily-build-plan','daily-build','daily-build-receipt',
  'daily-pdf-generate','daily-pdf-status','daily-pdf-receipt','daily-pdf-file',
  'daily-archive','daily-archive-status','daily-archive-receipt',
  'daily-guard','daily-guard-advanced','daily-vacancy',
  'daily-notes','daily-notes-save','daily-notes-receipt',
  'daily-swap-review','daily-swap-write','daily-swap-receipt','daily-swap-source',
  'extras-month','extras-search','extras-write','extras-receipt',
  'expediente-month','expediente-write','expediente-receipt','oncall-month','oncall-write','oncall-receipt',
  'wings-preview','wings-current','wings-plan','wings-write','wings-receipt','wings-history',
  'personnel-list','personnel-detail','personnel-prepare','personnel-release','personnel-recover','personnel-write','personnel-receipt',
  'personnel-leaves','personnel-leave-edit','personnel-leave-write','personnel-leave-receipt',
  'people-inside','people-search','people-history','people-write','people-receipt',
  'private-owner','private-inside','private-write','private-receipt',
  'fleet-list','fleet-edit','fleet-search','fleet-write','fleet-receipt',
  'external-list','external-write','external-receipt',
  'service-review','book-list','book-drivers','book-edit','book-write','book-receipt',
  'commander-book','commander-write','commander-receipt',
  'commander-retro-search','commander-retro-write','commander-retro-receipt',
  'deputy-book','deputy-write','deputy-receipt',
  'swap-lookup','swap-create','swap-code','swap-resume-code','swap-confirm','swap-receipt']);
const VIEWS = new Set(['duty','crews','choices','my-services','session', 'ras', 'services', 'service', 'central', 'schedule', 'swaps']);
const STATUS = Object.freeze({ INVALID: 400, DENIED: 403, EXPIRED: 401, BUSY: 503, STALE: 409, UNAVAILABLE: 503, MODULE_DENIED: 403, NOT_SENT: 503 });
const MESSAGES = {
  NOT_SENT: 'A conferência parou antes do envio.',
  INVALID: 'Confira seu RG e sua senha.',
  EXPIRED: 'Sua sessão terminou. Entre novamente.',
  DENIED: 'Seu acesso não está liberado.',
  MODULE_DENIED: 'Seu acesso a esta área não está liberado.',
  BUSY: 'Há uma consulta em andamento. Aguarde um momento.',
  STALE: 'As informações precisam ser atualizadas. Tente novamente em instantes.',
  UNAVAILABLE: 'Não foi possível concluir a consulta agora.'
};
class SessionError extends Error {
  constructor(code = 'UNAVAILABLE') { super(MESSAGES[code]); this.code = code; }
}
function exact(data, fields) {
  return !!data && typeof data === 'object' && !Array.isArray(data)
    && Object.keys(data).length === fields.length && fields.every(k => Object.hasOwn(data, k));
}

function tokens(data, initial) {
  if (!data || (initial && !exact(data, ['access_token', 'refresh_token', 'expires_in', 'token_type']))
    || data.token_type !== 'bearer' || !Number.isInteger(data.expires_in) || data.expires_in < 1 || data.expires_in > 86400
    || typeof data.access_token !== 'string' || !/^[A-Za-z0-9_.-]{16,16384}$/.test(data.access_token)
    || typeof data.refresh_token !== 'string' || !/^(?:[A-Za-z0-9]{12}|[A-Za-z0-9_.-]{16,2048})$/.test(data.refresh_token)) {
    throw new SessionError();
  }
  return { access: data.access_token, refresh: data.refresh_token, renewAt: Date.now() + data.expires_in * 1000 - 60000 };
}

async function json(response, pilot, path) {
  if (!/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') || '') || !response.body) throw new SessionError();
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
  // Larger frames are limited to reads and receipts that include a full map or book.
  let left = path.startsWith(PILOT+'daily-') || ['admin-ras-read','admin-swaps','extras-month','wings-preview','wings-current','wings-plan','wings-write','wings-receipt'].some(v=>path===PILOT+v) ? 8*1024*1024 :
    path===PILOT+'oncall-month'||path===PILOT+'expediente-month' ? 4*1024*1024 :
    path===PILOT+'deputy-book' ? 6500000 : pilot ? 1000000 : 64000, text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      left -= chunk.value.byteLength;
      if (left < 0) throw new SessionError();
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode(), pilot ? (key, value) => {
      if (/^(?:__proto__|constructor|prototype|access_token|refresh_token|password|authorization)$/i.test(key)) throw new SessionError();
      return value;
    } : undefined);
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createSession({ url, key, onExpired, fetchImpl = fetch }) {
  if (typeof url !== 'string' || !/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(url)
    || typeof key !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]{16,256}$/.test(key)
    || typeof fetchImpl !== 'function') throw new SessionError();
  const origin = url.replace(/\/$/, '');
  let current = null;
  function check(scope) {
    if (scope !== current || !scope) throw new SessionError('EXPIRED');
  }

  async function exchange(scope, path, { body, access } = {}) {
    const pilot = path.startsWith(PILOT), control = new AbortController();
    const headers = { apikey: key, Accept: 'application/json' };
    const pdfRequest=path===PILOT+'calendar-pdf'||path===PILOT+'daily-pdf-file';
    if(pdfRequest) headers.Accept='application/pdf, application/json';
    if (body) headers['Content-Type'] = 'application/json';
    if (access) headers.Authorization = 'Bearer ' + access;
    scope?.pending.add(control);
    const timeout = setTimeout(() => control.abort(), path === LOGOUT ? 5000 : path.startsWith(PILOT+'daily-') ? 125000 : pilot && body ? 100000 : 40000);
    const interrupted = new Promise((_, reject) => control.signal.addEventListener('abort', () => reject(new SessionError()), { once: true }));
    try {
      const response = await Promise.race([interrupted, fetchImpl(origin + path, {
        method: pilot && !body ? 'GET' : 'POST', headers, ...(body ? { body: JSON.stringify(body) } : {}),
        signal: control.signal, redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'
      })]);
      if (scope) check(scope);
      if (response.redirected) throw new SessionError();
      if (path === LOGOUT) return;
      if (response.status === 401 || path === REFRESH && [400, 403].includes(response.status)) throw new SessionError('EXPIRED');
      if (response.status === 429) throw new SessionError('BUSY');
      if(pdfRequest && response.status===200) {
        if(!/^application\/pdf(?:;|$)/i.test(response.headers.get('Content-Type')||''))throw new SessionError();
        const pdf=await Promise.race([interrupted,response.blob()]);
        check(scope);
        if(pdf.size<5 || pdf.size>4194304 || await pdf.slice(0,5).text()!=='%PDF-')throw new SessionError();
        return {v:1,status:'ok',result:{pdf}};
      }
      const data = await Promise.race([interrupted, json(response, pilot, path)]);
      check(scope);
      if (pilot && exact(data, ['v', 'status', 'code']) && data.v === 1 && data.status === 'error'
        && typeof data.code === 'string' && Object.hasOwn(STATUS, data.code) && STATUS[data.code] === response.status) {
        throw new SessionError(data.code);
      }
      if (response.status !== 200) throw new SessionError();
      return data;
    } catch (error) {
      if (scope) check(scope);
      throw error instanceof SessionError ? error : new SessionError();
    } finally {
      clearTimeout(timeout);
      scope?.pending.delete(control);
    }
  }

  function close(scope, notify = false) {
    if (!scope || current !== scope) return Promise.resolve();
    current = null;
    for (const request of scope.pending) request.abort();
    const access = scope.tokens?.access;
    scope.tokens = null;
    if (notify && scope.ready) {
      try { onExpired?.(); } catch { /* The session stays closed even if the UI fails. */ }
    }
    return access ? exchange(null, LOGOUT, { access }).catch(() => {}) : Promise.resolve();
  }

  async function query(scope, view, body) {
    check(scope);
    const data = await exchange(scope, PILOT + view, { body, access: scope.tokens.access });
    check(scope);
    if (!exact(data, ['v', 'status', 'result']) || data.v !== 1 || data.status !== 'ok'
      || !data.result || typeof data.result !== 'object') throw new SessionError();
    const result = data.result;
    if (view === 'session') {
      if (!exact(result, ['label', 'rg']) || typeof result.label !== 'string' || !result.label.trim()
        || result.label.length > 200 || /[\x00-\x1f\x7f]/.test(result.label)) throw new SessionError();
      if (result.rg !== scope.rg) throw new SessionError('DENIED');
    }
    return result;
  }

  async function login(rg, password) {
    if (current) throw new SessionError('BUSY');
    if (typeof rg !== 'string' || !/^\d{1,20}$/.test(rg.trim())
      || typeof password !== 'string' || !password || password.length > 1024) throw new SessionError('INVALID');
    const scope = { rg: rg.trim(), pending: new Set(), ready: false };
    current = scope;
    try {
      const data = await exchange(scope, LOGIN, { body: { v: 1, unit: '01gbm', action: 'login', rg: scope.rg, password } });
      check(scope);
      if (exact(data, ['v', 'status']) && data.v === 1) {
        if (data.status === 'invalid') throw new SessionError('INVALID');
        if (data.status === 'rate_limited') throw new SessionError('BUSY');
      }
      if (!exact(data, ['v', 'status', 'session']) || data.v !== 1 || data.status !== 'authenticated') throw new SessionError();
      scope.tokens = tokens(data.session, true);
      const result = await query(scope, 'session');
      check(scope);
      scope.ready = true;
      return result;
    } catch (error) {
      void close(scope);
      throw error;
    }
  }

  async function renew(scope) {
    if (!scope.confirming) {
      const data = await exchange(scope, REFRESH, { body: { refresh_token: scope.tokens.refresh } });
      check(scope);
      scope.tokens = tokens(data, false);
      // The refresh token may rotate. If proof fails transiently, retry only
      // the proof on the next read, never the already consumed refresh token.
      scope.confirming = true;
    }
    const result = await query(scope, 'session');
    check(scope);
    scope.confirming = false;
    return result;
  }

  async function invoke(view,body) {
    if (!(body ? POSTS : VIEWS).has(view)) throw new SessionError('MODULE_DENIED');
    const scope = current;
    check(scope);
    if (!scope.ready) throw new SessionError('BUSY');
    try {
      if (scope.renewing || scope.confirming || Date.now() >= scope.tokens.renewAt) {
        scope.renewing ??= renew(scope).finally(() => { scope.renewing = null; });
        const identity = await scope.renewing;
        check(scope);
        if (view === 'session') return identity;
      }
      const result = await query(scope, view, body);
      check(scope);
      return result;
    } catch (error) {
      if (error.code === 'EXPIRED' || error.code === 'DENIED') void close(scope, true);
      throw error;
    }
  }
  return Object.freeze({ login, read:view=>invoke(view),
    command:(view,body)=>invoke(view,body||{}), logout: () => close(current) });
}
