import { createSession } from './session.mjs?v=1.1';

const get = id => document.getElementById(id);
const session = createSession({
  url: 'https://ciqctdckqmopdeoigzfz.supabase.co', key: 'sb_publishable_pajRNKn6fzVrI4ppzQBT4Q_yeH7naZT',
  onExpired: () => reset('Sua sessão terminou. Entre novamente.')
});
const headings = {schedule:'Minha escala',swaps:'Minhas permutas',personal:'Meu RAS', service:'Meu serviço', central:'Meus acessos'};
const localTime = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'});
const number = new Intl.NumberFormat('pt-BR');
let active, generation = 0, screen = 0, installPrompt;
const pending = new Map(), snapshots = new Map();
let personalView = 'ras';
let rasQueue = Promise.resolve();

function node(tag, css, ...children) {
  const part = document.createElement(tag);
  if (css) part.className = css;
  part.append(...children);
  return part;
}
const div = (css,...children) => node('div',css,...children);
const pill = (text, tone='') => node('span','pill '+tone, text);
const metric = (title,value) => div('metric',node('span','',title),node('strong','',value));
const empty = text => node('p','empty',text);
const title = (text, n) => div('section-title',node('h2','',text),node('span','fine',String(n)));
const updated = date => node('span','','Atualizado em '+date);
const count = (n,one,many) => String(n)+' '+(n === 1 ? one : many);

function shift(item, badge, chosen=false) {
  const date = [item.date, item.startTime, number.format(item.hours)+'h'].filter(Boolean).join(' · ');
  const slot = div('slot');
  if (item.origin) slot.append(pill(item.origin,/DBM/i.test(item.origin)?'violet':'blue'));
  if (item.location) slot.append(node('strong','',item.location));
  if (item.role) slot.append(pill(item.role,/condutor/i.test(item.role)?'amber':''));
  return node('article',chosen?'card pref':'card',div('top',node('h3','',date),badge),slot);
}

function portal(content, data, preferences) {
  const {balance,position,cycle,eligibleToday,opportunities,preferenceOrder} = data;
  const ranks = new Map(preferenceOrder.map((id,i)=>[id,i+1]));
  const byId = new Map(opportunities.map(item=>[item.id,item]));
  const list = preferences ? preferenceOrder.map(id=>byId.get(id)) : opportunities;
  const cycleCount = cycle.opportunityLimit ? cycle.granted+'/'+cycle.opportunityLimit : '—';
  content.append(div('stats',
    metric('Saldo',number.format(balance)+'h'),metric('Posição na fila',position ? position+'º':'—'),
    metric('RAS no ciclo',cycleCount)),
    div('meta',node('span','',eligibleToday ? 'Apto hoje':'Inapto hoje'),updated(data.generatedAt)),
    title(preferences?'Minhas preferências':'Oportunidades abertas',list.length));
  if (!list.length) return content.append(empty(preferences?'Nenhuma preferência salva.':'Nenhuma oportunidade aberta.'));
  const grid = div('tiles');
  list.forEach((item,i) => {
    if (!item) {
      grid.append(node('article','card pref',node('h3','',(i+1)+'ª escolha'),
        node('p','sub','Esta oportunidade já não consta na lista de vagas abertas.')));
      return;
    }
    const rank = ranks.get(item.id);
    const card = shift(item, rank ? pill(rank+'ª escolha','blue') :
      item.eligible ? pill('Apto') : pill('Indisponível','grey'), Boolean(rank));
    const notes = [item.serviceWing && 'Ala '+item.serviceWing,count(item.participantCount,'inscrito','inscritos')];
    if (rank && !item.eligible) notes.push('Indisponível para esta data');
    card.append(node('p','sub',notes.filter(Boolean).join(' · ')),div('fine','Escolha até '+item.deadline));
    grid.append(card);
  });
  content.append(grid);
}

function history(content, data) {
  content.append(div('meta',updated(data.generatedAt)),title('Meus RAS',data.services.length));
  if (!data.services.length) return content.append(empty('Nenhum RAS encontrado para o seu cadastro.'));
  const grid = div('tiles');
  for (const item of data.services) {
    const card = shift(item,pill(item.situation,/agendado/i.test(item.situation)?'blue':'grey'));
    if (item.cancellationStatus) card.append(div('fine','Pedido de cancelamento · '+item.cancellationStatus));
    grid.append(card);
  }
  content.append(grid);
  if (data.truncated) content.append(node('p','sub','Esta consulta exibe até 100 registros.'));
}

const civilLabel = value => value.split('-').reverse().join('/');
const dateHeading = new Intl.DateTimeFormat('pt-BR',{weekday:'long',timeZone:'UTC'});
const dateTile = new Intl.DateTimeFormat('pt-BR',{month:'short',timeZone:'UTC'});
function personalEvent(value, today, badge, ...items) {
  const instant = new Date(value+'T12:00:00Z');
  const date = node('time','date-tile',node('strong','',value.slice(8)),node('span','',dateTile.format(instant).replace('.','')));
  date.dateTime = value;
  date.setAttribute('aria-label',civilLabel(value));
  const weekday = dateHeading.format(instant);
  const heading = (value===today?'Hoje · ':'')+weekday[0].toUpperCase()+weekday.slice(1)+(value.slice(0,4)===today.slice(0,4)?'':' · '+value.slice(0,4));
  return node('li','card event'+(value===today?' current':''),date,
    div('event-body',div('event-heading',node('h3','',heading),badge),...items));
}
function pastEvents(content, description, from, today, rows, render) {
  const group = node('details','history',node('summary','',description+' ('+rows.length+')'));
  const yesterday = new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  group.append(node('p','caption','De '+civilLabel(from)+' a '+civilLabel(yesterday)+'.'));
  group.append(rows.length?node('ul','day-list',...rows.map(render)):empty('Sem registros neste período.'));
  content.append(group);
}

function schedule(content, data) {
  const {today,from,through,finalized,shifts} = data;
  const next = shifts.filter(item=>item.date>=today);
  const past = shifts.filter(item=>item.date<today).reverse();
  const todayText = next[0]?.date===today ? 'Você consta na escala de hoje' :
    finalized.includes(today) ? 'Nenhuma função vinculada ao seu RG hoje' : 'Escala de hoje sem confirmação';
  content.append(div('summary',node('strong','',todayText),node('span','',civilLabel(today))));
  const to = finalized.at(-1);
  content.append(node('p','caption','Somente escalas finalizadas. Consulta até '+civilLabel(through)+'.'+
    (to?' Última data confirmada no período — '+civilLabel(to)+'.':'')));
  function render(day) {
    const lines = day.roles.map(text=>node('p','event-info',text));
    if (day.watch.length) {
      // A escala começa às 08h de Brasília. Os quartos da madrugada pertencem
      // à mesma escala, mas começam no dia civil seguinte.
      const byDate = new Map();
      for (const w of day.watch) {
        const offset = parseInt(w.start,10)<8 ? 86400000 : 0;
        const startDate = new Date(Date.parse(day.date+'T12:00:00Z')+offset).toISOString().slice(0,10);
        if (!byDate.has(startDate)) byDate.set(startDate,[]);
        byDate.get(startDate).push(pill(w.start+' às '+w.end,'blue'));
      }
      for (const [value,periods] of byDate) {
        lines.push(div('periods',node('span','watch-date','Guarda '+civilLabel(value).slice(0,5)),...periods));
      }
    }
    if (day.coffee) lines.push(div('periods',pill('Café da manhã','amber')));
    return personalEvent(day.date,today,pill('Ala '+day.wing),...lines);
  }
  content.append(title('Hoje e próximos dias',next.length),
    next.length?node('ul','day-list',...next.map(render)):
    empty('Nenhuma função confirmada neste período. Confira novamente quando saírem novas escalas.'));
  pastEvents(content,'Últimos 7 dias',from,today,past,render);
}

function swaps(content, data) {
  const {today,historyStart,upcoming,history} = data;
  const captions = new Map([
    ['AUTORIZADA',['Autorizada','']],['AGUARDANDO ANÁLISE',['Aguardando análise','amber']],
    ['CANCELADA',['Cancelada','negative']],['DUPLICADA',['Duplicada','grey']]
  ]);
  function render(item) {
    const [label,tone] = captions.get(item.status);
    const incoming = item.direction==='in';
    const counterpart = item.counterpart;
    const who = incoming ? (counterpart ? 'Você entra no lugar de '+counterpart : 'Você entra') :
      (counterpart ? counterpart+' entra no seu lugar' : 'Você sai');
    const direction = incoming ? 'Sua entrada' : 'Sua saída';
    const line = node('p','event-info',item.status==='AUTORIZADA' ? who :
      direction+(counterpart?' · '+(incoming?'Sai ':'Entra ')+counterpart:''));
    return personalEvent(item.date,today,pill(label,tone),line);
  }
  const authorized = upcoming.filter(x=>x.status==='AUTORIZADA').length;
  const pendingCount = upcoming.filter(x=>x.status==='AGUARDANDO ANÁLISE').length;
  content.append(div('summary',node('strong','',count(authorized,'troca autorizada','trocas autorizadas')),
    node('span','',count(pendingCount,'solicitação em análise','solicitações em análise'))),
    node('p','caption','Situação das permutas a partir de '+civilLabel(today)+'. Confira sua função em Minha escala após a finalização.'),
    title('Hoje e próximas datas',upcoming.length),
    upcoming.length ? node('ul','day-list',...upcoming.map(render)):empty('Nenhuma permuta para hoje ou para os próximos dias.'));
  pastEvents(content,'Histórico de 40 dias',historyStart,today,history,render);
}

function duty(content, data) {
  content.append(title('Serviço de '+data.date.split('-').reverse().join('/'),count(data.mine.length,'função','funções')));
  if (!data.mine.length) content.append(empty('Você não tem função assumida neste serviço.'));
  else {
    const grid = div('tiles');
    for (const role of data.mine) {
      const card = node('article','card',div('top',node('h3','',role.title),pill('Em serviço')));
      if (role.since) card.append(node('p','sub','Assumida em '+localTime.format(new Date(role.since))));
      grid.append(card);
    }
    content.append(grid);
  }
  content.append(node('p','sub','Para assumir ou encerrar uma função, use o Gestão de Serviço.'));
}

function access(content, data) {
  content.append(node('p','meta','Estes são os seus acessos na Central atual. O piloto permite apenas consultas.'));
  if (!data.permissions.length) return content.append(empty('Nenhuma área disponível para consulta neste painel.'));
  const grid = div('tiles'), groups = new Map();
  for (const {group,title,edit} of data.permissions) {
    if (!groups.has(group)) groups.set(group,node('article','card',node('h3','',group)));
    groups.get(group).append(div('row',node('span','',title),edit ? pill('Edição') : pill('Consulta','blue')));
  }
  grid.append(...groups.values());
  content.append(grid);
}

// Reuse one read for both lists. The historic and open RAS endpoints share
// capacity, so queue them without blocking the two other areas.
function read(view, force) {
  const key = view === 'preferences' ? 'ras' : view;
  if (pending.has(key)) return pending.get(key);
  const recent = snapshots.get(key);
  if (!force && recent && Date.now()-recent.at < 45000) return Promise.resolve(recent.data);
  snapshots.delete(key);
  const gen = generation;
  const run = () => {
    if (gen !== generation) return;
    return session.read(key);
  };
  const queued = key === 'ras' || key === 'services';
  const request = (queued ? rasQueue.then(run) : run()).then(data => {
    if (gen === generation) snapshots.set(key,{data,at:Date.now()});
    return data;
  }).finally(() => { if (pending.get(key) === request) pending.delete(key); });
  pending.set(key,request);
  if (queued) rasQueue = request.then(()=>{},()=>{});
  return request;
}

async function show(area, view=area, force=false) {
  if (!active) return;
  const ticket = ++screen;
  active = {area,view};
  for (const b of document.querySelectorAll('[data-area]')) b.setAttribute('aria-pressed',String(b.dataset.area === area));
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed',String(b.dataset.view === view));
  const tool = ['schedule','swaps'].includes(view) ? view : 'ras';
  if (area === 'personal') personalView = view;
  get('my-tools').hidden = area !== 'personal';
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed',String(b.dataset.tool===tool));
  get('tabs').hidden = area !== 'personal' || tool !== 'ras';
  get('heading').textContent = headings[view] || headings[area];
  get('panel').replaceChildren();
  get('panel').setAttribute('aria-busy','true');
  get('refresh').disabled = true;
  get('message').dataset.state = 'loading';
  get('message').textContent = 'Consultando…';
  if (!force) window.scrollTo(0,0);
  try {
    const data = await read(view,force);
    if (ticket !== screen) return;
    const content = document.createDocumentFragment();
    if (area === 'service') duty(content,data);
    else if (area === 'central') access(content,data);
    else if (view === 'schedule') schedule(content,data);
    else if (view === 'swaps') swaps(content,data);
    else if (view === 'services') history(content,data);
    else portal(content,data,view === 'preferences');
    get('message').textContent = '';
    get('panel').replaceChildren(content);
  } catch (error) {
    if (ticket !== screen) return;
    get('message').dataset.state = 'error';
    const messages = {MODULE_DENIED:'Esta consulta não está liberada para o seu cadastro.',
      BUSY:'O serviço está ocupado. Aguarde um momento e use Atualizar.',
      STALE:'O RAS aguarda a atualização dos afastamentos. Tente Atualizar em instantes.'};
    get('message').textContent = messages[error.code] || 'Não foi possível carregar esta área. Tente Atualizar em instantes.';
  } finally {
    if (ticket === screen) {
      get('panel').setAttribute('aria-busy','false');
      get('refresh').disabled = false;
    }
  }
}

function reveal(shown) {
  get('password').type = shown ? 'text':'password';
  get('reveal').setAttribute('aria-label',shown?'Ocultar senha':'Mostrar senha');
  get('reveal').setAttribute('aria-pressed',String(shown));
}

function submitting(busy) {
  for (const id of ['go','rg','password','reveal']) get(id).disabled = busy;
  get('go').querySelector('span').textContent = busy ? 'Conferindo acesso…':'Entrar';
}

function reset(message='') {
  ++generation;
  ++screen;
  active = null;
  personalView = 'ras';
  snapshots.clear();
  pending.clear();
  rasQueue = Promise.resolve();
  get('inside').hidden = true;
  for (const id of ['identity','panel','message']) get(id).replaceChildren();
  get('sign-in').reset();
  get('password').value = '';
  get('rg').value = '';
  reveal(false);
  submitting(false);
  get('entry').hidden = false;
  get('notice').textContent = message;
}
function leave() {
  reset();
  void session.logout();
}
get('sign-in').addEventListener('submit',async event => {
  event.preventDefault();
  if (active || get('go').disabled) return;
  const gen = ++generation;
  submitting(true);
  get('notice').textContent = '';
  reveal(false);
  const attempt = session.login(get('rg').value,get('password').value);
  get('password').value = '';
  try {
    const identity = await attempt;
    if (gen !== generation) return;
    get('identity').textContent = identity.label;
    get('rg').value = '';
    get('entry').hidden = true;
    get('inside').hidden = false;
    active = {};
    void show('personal','ras');
  } catch (error) {
    if (gen !== generation) return;
    get('notice').textContent = error.code === 'DENIED' ? 'Esta conta não participa do piloto.' :
      ['INVALID','EXPIRED','BUSY'].includes(error.code) ? error.message : 'Não foi possível conferir o acesso. Tente novamente em instantes.';
    submitting(false);
    get('password').focus();
  }
});
get('reveal').addEventListener('click',()=>reveal(get('password').type==='password'));
get('logout').addEventListener('click',()=>{ leave(); get('rg').focus(); });
get('refresh').addEventListener('click',()=>{ if (active) void show(active.area, active.view, true); });
for (const button of document.querySelectorAll('[data-area]')) {
  button.addEventListener('click',()=> {
    const area = button.dataset.area;
    void show(area,area === 'personal'?personalView:area);
  });
}
for (const button of document.querySelectorAll('[data-tool]')) {
  button.addEventListener('click',()=>void show('personal',button.dataset.tool));
}
for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click',()=>void show('personal',button.dataset.view));
}
window.addEventListener('pagehide',leave);
submitting(false);

window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  installPrompt = event;
  get('install').hidden = false;
});
get('install').addEventListener('click',async()=>{
  const prompt = installPrompt;
  installPrompt = null;
  get('install').hidden = true;
  if (prompt) await prompt.prompt().catch(()=>{});
});
if ('serviceWorker' in navigator && location.origin === 'https://bravonexo.github.io' &&
    location.pathname.startsWith('/app/01gbm/')) {
  void navigator.serviceWorker.register('/app/01gbm/sw.js',{scope:'/app/01gbm/',updateViaCache:'none'}).catch(()=>{});
}
