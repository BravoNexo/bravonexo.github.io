import { sessionDevice } from './session-device.mjs?v=1.36';

// Revalidate the exact RG with the pilot before showing any user data.
const LOGIN = '/functions/v1/gestao-password-entry';
const PILOT = '/functions/v1/bravonexo-piloto?view=';
const REFRESH = '/auth/v1/token?grant_type=refresh_token';
const LOGOUT = '/auth/v1/logout?scope=local';
const POSTS = new Set(['duty-write','duty-receipt','calendar','calendar-pdf','applicants','save','receipt','cancel-request',
  'admin-panel','admin-swaps','admin-swap-write','admin-swap-receipt',
  'access-list','access-detail','access-save','access-activate','access-receipt',
  'access-app-list','access-app-monitor','access-app-save','access-app-receipt',
  'access-pre-save','access-pre-receipt',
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
  'personnel-active-leaves','personnel-leaves','personnel-leave-edit','personnel-leave-write','personnel-leave-receipt',
  'people-inside','people-search','people-history','people-write','people-receipt',
  'private-owner','private-inside','private-write','private-receipt',
  'fleet-list','fleet-edit','fleet-search','fleet-write','fleet-receipt',
  'crew-edit','crew-search','crew-write','crew-receipt',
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
    path===PILOT+'oncall-month'||path===PILOT+'expediente-month'||path===PILOT+'personnel-active-leaves' ? 4*1024*1024 :
    path===PILOT+'access-list'||path===PILOT+'access-app-list' ? 524288 :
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

export function createSession({ url, key, onExpired, fetchImpl = fetch, device }) {
  if (typeof url !== 'string' || !/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(url)
    || typeof key !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]{16,256}$/.test(key)
    || typeof fetchImpl !== 'function') throw new SessionError();
  const origin = url.replace(/\/$/, '');
  if (device === undefined && typeof window !== 'undefined') device = sessionDevice(origin);
  let current = null, recovery = null;
  function check(scope) {
    if (!scope || scope !== current) throw new SessionError('EXPIRED');
    if (scope.handle && !device.matches(scope.handle)) {
      void close(scope, true, false);
      throw new SessionError('EXPIRED');
    }
  }
  device?.watch(() => {
    if (current?.handle && !device.matches(current.handle)) void close(current, true, false);
  });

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

  function close(scope, notify = false, revoke = true) {
    if (!scope || current !== scope) return Promise.resolve();
    current = null;
    if (revoke && scope.handle) device.remove(scope.handle);
    for (const request of scope.pending) request.abort();
    const access = scope.tokens?.access ?? scope.proof?.access;
    scope.proof = null;
    scope.tokens = null;
    if (notify && scope.ready) {
      try { onExpired?.(); } catch { /* The session stays closed even if the UI fails. */ }
    }
    return revoke && access ? exchange(null, LOGOUT, { access }).catch(() => {}) : Promise.resolve();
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

  async function login(rg, password, remember = false) {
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
      if (device) {
        try {
          scope.handle = await device.start({rg:scope.rg,...scope.tokens}, remember === true, () => current === scope);
        } catch { /* A browser that blocks storage can still sign in for this page. */ }
        check(scope);
      }
      scope.ready = true;
      return result;
    } catch (error) {
      void close(scope);
      throw error;
    }
  }

  // This scope never becomes a signed-in session. No refresh token, device
  // retention or pilot data is available from a password verification.
  function beginPassword(flow) {
    if (current || recovery) throw new SessionError('BUSY');
    if (!['first_access','recovery'].includes(flow)) throw new SessionError('INVALID');
    const scope = { pending:new Set(), ready:false, proof:null };
    current = scope;
    let step='request', requestId, expires=0;
    function requireStep(expected) {
      check(scope);
      if (step!==expected || scope.pending.size) throw new SessionError('BUSY');
      if (expires && Date.now()>=expires) {
        void close(scope);
        throw new SessionError('EXPIRED');
      }
    }
    async function send(action, fields) {
      const data=await exchange(scope,LOGIN,{body:{v:1,unit:'01gbm',action,...fields}});
      check(scope);
      if (data?.v!==1) throw new SessionError();
      if (exact(data,['v','status'])) {
        if (data.status==='invalid') throw new SessionError('INVALID');
        if (data.status==='rate_limited') throw new SessionError('BUSY');
      }
      return data;
    }
    async function request(rg, email) {
      requireStep('request');
      if (typeof rg!=='string' || !/^\d{4,12}$/.test(rg)) throw new SessionError('INVALID');
      const fields={flow,rg};
      if (flow==='first_access') {
        if (typeof email!=='string' || email.trim().length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
          throw new SessionError('INVALID');
        fields.email=email.trim().toLowerCase();
      }
      const started=Date.now();
      const data=await send('request',fields);
      check(scope);
      if (!exact(data,['v','status','requestId']) || data.status!=='accepted' || typeof data.requestId!=='string'
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.requestId))
        throw new SessionError();
      requestId=data.requestId;
      expires=started+600000;
      step='verify';
    }
    async function verify(code) {
      requireStep('verify');
      if (typeof code!=='string' || !/^\d{6,8}$/.test(code)) throw new SessionError('INVALID');
      const started=Date.now();
      const data=await send('verify',{requestId,code});
      check(scope);
      if (!exact(data,['v','status','ticket','session']) || data.status!=='verified' ||
          typeof data.ticket!=='string' || !data.ticket.startsWith(requestId+'.') ||
          !/^[0-9a-f]{64}$/.test(data.ticket.slice(37))) throw new SessionError();
      const {access}=tokens(data.session,true);
      if (access.length<30 || access.length>8192 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(access)) throw new SessionError();
      scope.proof={ticket:data.ticket,access};
      expires=Math.min(expires,started+300000);
      step='complete';
    }
    async function complete(password, repeat) {
      requireStep('complete');
      if (typeof password!=='string' || password.length<8 || password.length>1024 || repeat!==password)
        throw new SessionError('INVALID');
      // Consume before dispatch. Never retry a password change or revoke its
      // temporary token while the server might still be committing it.
      const {ticket,access}=scope.proof;
      scope.proof=null;
      step='spent';
      try {
        const data=await send('complete',{ticket,accessToken:access,password});
        check(scope);
        if (exact(data,['v','status']) && data.status==='completed') {
          void exchange(null,LOGOUT,{access}).catch(()=>{});
          return 'completed';
        }
        if (flow==='recovery' && exact(data,['v','status','message']) && data.status==='same_password' &&
            data.message==='A senha informada já é a atual. Entre com seu RG e essa senha.') return 'same_password';
        throw new SessionError();
      } finally {
        void close(scope);
      }
    }
    return Object.freeze({request,verify,complete,cancel:()=>close(scope),get expiresAt(){return expires;}});
  }

  async function credentials(scope) {
    check(scope);
    const handle = scope.handle;
    if (handle) {
      const saved = await device.read(handle);
      check(scope);
      if (!exact(saved,['rg','access','refresh','renewAt']) || typeof saved.rg !== 'string' || !/^\d{1,20}$/.test(saved.rg)
        || (scope.rg && scope.rg !== saved.rg) || !Number.isSafeInteger(saved.renewAt)
        || saved.renewAt > Date.now()+86400000) throw new SessionError('EXPIRED');
      let restored;
      try {
        restored = tokens({access_token:saved.access, refresh_token:saved.refresh, token_type:'bearer', expires_in:3600}, false);
      } catch { throw new SessionError('EXPIRED'); }
      scope.rg = saved.rg;
      scope.tokens = {...restored, renewAt:saved.renewAt};
    }
    if (Date.now() < scope.tokens.renewAt) return;
    const data = await exchange(scope, REFRESH, { body: { refresh_token: scope.tokens.refresh } });
    check(scope);
    scope.tokens = tokens(data, false);
    scope.confirming = true;
    // Commit a rotated token before attempting the remote proof. A network
    // failure during that proof must not consume the old token a second time.
    if (handle) {
      let written;
      try {
        written = await device.put(handle, {rg:scope.rg,...scope.tokens}, () => current === scope);
      } catch {
        // The old credential cannot be used again, even if storage is full.
        check(scope);
        device.remove(handle);
        scope.handle = null;
        return;
      }
      if (!written) throw new SessionError('EXPIRED');
    }
  }

  async function renew(scope) {
    // Re-read under the lock: another tab may already have rotated the token.
    try {
      if (scope.handle) await device.exclusive(scope.handle, () => credentials(scope));
      else await credentials(scope);
    } catch (error) {
      throw error instanceof SessionError ? error : new SessionError();
    }
    check(scope);
    scope.confirming = true;
    const result = await query(scope, 'session');
    check(scope);
    scope.confirming = false;
    return result;
  }

  async function restore() {
    if (current) throw new SessionError('BUSY');
    const handle = recovery || device?.peek();
    if (!handle) throw new SessionError('EXPIRED');
    const scope = { handle, pending:new Set(), ready:false };
    current = scope;
    recovery = null;
    try {
      const identity = await renew(scope);
      check(scope);
      scope.ready = true;
      return identity;
    } catch (error) {
      const stop = error.code === 'EXPIRED' || error.code === 'DENIED';
      if (!stop && current === scope && device.matches(handle)) recovery = handle;
      void close(scope, false, stop);
      throw error;
    }
  }

  function logout() {
    const handle = recovery;
    recovery = null;
    if (!handle) return close(current);
    // A failed startup proof never opens the account. Forget it even offline.
    const saved = device.read(handle);
    device.remove(handle);
    return saved.then(data => {
      if (data?.access) return exchange(null, LOGOUT, {access:data.access});
    }).catch(() => {});
  }

  async function foreground(force = false) {
    const scope = current;
    if (!scope?.ready) return;
    check(scope);
    if (force || scope.confirming || Date.now() >= scope.tokens.renewAt) await invoke('session');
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
  return Object.freeze({ login, beginPassword, restore, foreground, logout, detach: () => close(current, false, false),
    hasSaved: () => !!(recovery || device?.peek()),
    retention: () => !current?.handle ? 'page' : current.handle.remember ? 'device' : 'tab',
    read:view=>invoke(view), command:(view,body)=>invoke(view,body||{}) });
}
