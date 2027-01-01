import { createNavigation, cancelDialog, createCentralGate } from './navigation.mjs?v=1.40';
import { createServiceBoard } from './service-board.mjs?v=1.38';
import { createCommander } from './commander.mjs?v=1.25';
import { createDeputy } from './deputy.mjs?v=1.10';
import { createSession } from './session.mjs?v=1.45';
import { setupPasswordEntry } from './password-entry.mjs?v=1.43';
import { renderExtraMonth } from './extra-month.mjs?v=1.35.1';
import {renderDaily} from './daily.mjs?v=1.46';
import {createDailyWindows} from './daily-windows.mjs?v=1.35';
import { renderSupportMonth } from './support-month.mjs?v=1.27.1';
import { createVacations } from './vacations.mjs?v=1.15';
import { renderAdminPanel, rasGroups } from './admin-panel.mjs?v=1.40';
import { createAccessManagement } from './access-management.mjs?v=1.43';
import { createAdminRas } from './admin-ras.mjs?v=1.31.1';
import { createWings } from './wings.mjs?v=1.14.1';
import { createPersonnel } from './personnel.mjs?v=1.13.1';
import { createPersonnelLeaves } from './personnel-leaves.mjs?v=1.45';
import { createAdminSwaps } from './admin-swaps.mjs?v=1.34';
import { createServiceReview } from './service-review.mjs?v=1.8.1';
import { createDriverBook } from './driver-book.mjs?v=1.8.1';
import { createPeople } from './people.mjs?v=1.25';
import { createVehiclePanel } from './vehicles.mjs?v=1.27';
import { createPrivateVehicles } from './private-vehicles.mjs?v=1.25';
import { createDuty } from './duty.mjs?v=1.38';
import { renderCalendar } from './calendar.mjs?v=1.33.2';
import { brasiliaToday, personalCalendar } from './calendar-data.mjs?v=1.33.2';
import { createSwapEditor } from './swap-editor.mjs?v=1.3';
import { createRasEditor } from './ras-editor.mjs?v=1.2';

const get = id => document.getElementById(id);
const session = createSession({
  url: 'https://ciqctdckqmopdeoigzfz.supabase.co', key: 'sb_publishable_pajRNKn6fzVrI4ppzQBT4Q_yeH7naZT',
  onExpired: () => reset('Sua sessão terminou. Entre novamente.')
});
const headings = {schedule:'Minha escala',swaps:'Minhas permutas',personal:'Meu RAS', service:'Meu serviço', review:'Consulta administrativa', book:'Encarregado de Motoristas', central:'Painel administrativo','admin-swaps':'Permutas',
  'admin-access':'Usuários e permissões','admin-ras':'Controle de RAS',vacations:'Planejamento de férias',expediente:'Expediente 24h',oncall:'Sobreavisos',extras:'Serviços Extras',daily:'Montar Escala',
  'wings-planning':'Mapa das Alas',wings:'Mapa das Alas',personnel:'Efetivo',leaves:'Afastamentos'};
const localTime = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'});
const number = new Intl.NumberFormat('pt-BR');
let editor, swapEditor, duty, people, active, generation = 0, screen = 0, installPrompt;
let servicePanels={},board;
let adminAccess,adminRas,adminSwaps,personnel,leaves,wings,vacations,supportMonth,dailyWindows;
const supportPending=new Map();
let reviewAllowed=false,reviewSection=null;
const centralGate=createCentralGate(()=>session.read('central'),(allowed,retry)=>{
  for(const button of document.querySelectorAll('[data-area="central"],[data-open-area="central"]'))button.hidden=!allowed;
  get('access-notice').hidden=!retry;
});
function checkHomeAccess(){
  if(active?.area!=='home')return;
  get('access-notice').hidden=true;
  // Personal and operational menus have no dependency on this read.
  void centralGate.load().catch(()=>{});
}
get('retry-access').addEventListener('click',checkHomeAccess);
const navigation=createNavigation(window,{
  open:({area,view,review})=>{
    if(!active || document.querySelector('dialog[open]'))return false;
    // show commits the change synchronously after every leave guard, before
    // starting the usual authorized reads. A veto keeps the old screen ticket.
    const before=screen;
    if(area==='central'&&!centralGate.allowed())void show('home');
    else void show(area,view,false,review);
    return screen!==before;
  },
  backWithin:()=>{
    if(cancelDialog(document))return true;
    if(supportMonth?.backWithin())return true;
    // A convoy draft keeps its existing discard confirmation on Android Back.
    if(active?.view==='service' && !board?.autoDirty() && board?.backWithin())return true;
    // Use the screen's own return action, including its existing draft checks.
    const parent=get('panel').querySelector('[data-personnel-list],[data-vac="close-person"],[data-access-list],[data-leave="list"]:not([hidden])');
    if(!parent)return false;
    parent.click();
    return true;
  }
});
function pendingAccess() {
  if(people?.pending())return 'access';
  return Object.keys(servicePanels).find(key=>servicePanels[key].pending());
}
function serviceUnsaved() {
  return board?.autoDirty() || duty?.unsaved() || people?.unsaved() || Object.values(servicePanels).some(p=>p.unsaved());
}
const pending = new Map(), snapshots = new Map();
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

let calendarMonth, calendarDate;
const openPdfs=new Set();
function releasePdf(url) {
  if(openPdfs.delete(url))URL.revokeObjectURL(url);
}
async function openPdf(date,button) {
  if(button.disabled)return;
  const ticket=screen, caption=button.textContent;
  let popup;
  try {
    popup=window.open('about:blank','_blank');
    if(popup) {
      popup.opener=null;
      popup.document.title='Escala de '+civilLabel(date);
      popup.document.body.textContent='Conferindo o PDF da escala de '+civilLabel(date)+'…';
    }
  } catch {popup?.close();popup=null;}
  button.disabled=true;
  button.textContent='Conferindo PDF…';
  button.parentNode.querySelector('.cal-pdf-status')?.remove();
  const status=node('p','cal-note cal-pdf-status');
  status.setAttribute('role','status');
  button.after(status);
  try {
    const {pdf}=await session.command('calendar-pdf',{date});
    if(ticket!==screen || !button.isConnected) {popup?.close();return;}
    const url=URL.createObjectURL(pdf);
    openPdfs.add(url);
    setTimeout(()=>{releasePdf(url);status.remove();},120000);
    if(popup && !popup.closed) {
      try {popup.location.replace(url);return;}
      catch {popup.close();}
    }
    const link=node('a','cal-pdf-link','Abrir PDF em nova aba');
    link.href=url;
    link.target='_blank';
    link.rel='noopener noreferrer';
    status.append(link);
  } catch (error) {
    popup?.close();
    if(ticket===screen && button.isConnected)status.textContent=error.code==='STALE'?
      'A versão da escala mudou ou o PDF está indisponível. Use Atualizar para conferir.':
      'Não foi possível abrir o PDF agora. Confira a conexão e tente novamente.';
  } finally {button.disabled=false;button.textContent=caption;}
}

function schedule(content,data) {
  renderCalendar(content,data,{node,div,pill,selected:calendarDate,openPdf,
    choose:date=>{calendarDate=date;},
    changeMonth:month=>{
      calendarMonth=month;
      if(calendarDate?.slice(0,7)!==month)calendarDate=null;
      void show('personal','schedule');
    }
  });
}

// Reuse the same authorized reads as Meu RAS and Minhas permutas. Slow
// secondary sources must not delay the official roster or the PDF button.
async function loadCalendar(force,ticket) {
  calendarMonth??=brasiliaToday().slice(0,7);
  const main=read('schedule',force);
  const sources={};
  const extras=Promise.all(['services','swaps'].map(async view=>{
    try {sources[view]=await read(view,force);}
    catch {sources[view]=null;}
  }));
  const data=await main;
  if(ticket!==screen)return;
  const merged=()=>personalCalendar(data,sources.services,sources.swaps);
  if('services' in sources && 'swaps' in sources)return merged();
  const partial=personalCalendar(data,
    'services' in sources?sources.services:{services:[],truncated:false},
    'swaps' in sources?sources.swaps:{historyStart:data.from,upcoming:[],history:[]});
  partial.warnings.push('Conferindo '+[!('services' in sources)&&'RAS',!('swaps' in sources)&&'permutas'].filter(Boolean).join(' e ')+'…');
  void extras.then(()=>{
    if(ticket!==screen)return;
    const panel=get('panel'), fragment=document.createDocumentFragment();
    const focus=panel.contains(document.activeElement)?document.activeElement:null;
    const agenda=panel.querySelector('.cal-agenda');
    const button=panel.querySelector('.cal-pdf'), status=panel.querySelector('.cal-pdf-status');
    schedule(fragment,merged());
    if(agenda?.open)fragment.querySelector('.cal-agenda').open=true;
    if(button && fragment.querySelector('.cal-pdf')) {
      fragment.querySelector('.cal-pdf').replaceWith(button);
      if(status)button.after(status);
    }
    panel.replaceChildren(fragment);
    if(focus?.isConnected)focus.focus({preventScroll:true});
    else if(focus?.matches('.cal-day'))panel.querySelector('.cal-day[aria-pressed="true"]')?.focus({preventScroll:true});
    else if(focus?.matches('.cal-agenda summary'))panel.querySelector('.cal-agenda summary')?.focus({preventScroll:true});
  });
  return partial;
}

function swaps(content, data) {
  const {today,historyStart,upcoming,history} = data;
  swapEditor.render(content,data);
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
    const event=personalEvent(item.date,today,pill(label,tone),line);
    if(item.date>=today)event.querySelector('.event-body').append(swapEditor.actions(item));
    return event;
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

function access(content,data,view,ticket,force) {
  const current=()=>screen===ticket && active?.area==='central';
  if(view==='admin-access'){
    if(data.manageAccess===true){
      adminAccess.render(content);
      return;
    }
    adminAccess.reset();
    content.append(empty('A gestão de acessos não está liberada para o seu perfil.'));
  }
  const rights=data.personnel;
  const groups=rasGroups(data.ras);
  if(view.startsWith('admin-ras-')){
    const group=groups.find(g=>g.sections.some(s=>s.id===view));
    if(group){
      get('heading').textContent=headings['admin-ras'];
      adminRas.render(content,{view,group,groups,rights:data.ras,directory:!!rights?.directory,current,force,
        open:next=>{if(current())void show('central',next);}});
      return;
    }
    content.append(empty('Esta área do RAS não está liberada para o seu perfil.'));
  }
  const calendarView=view==='extras'||view==='daily';
  if(view==='expediente'||view==='oncall'||calendarView){
    if(calendarView?data.sections?.includes('schedules'):data.support?.includes(view)){
      const ui={node,div,pill,current,today:brasiliaToday,
        pending:supportPending,back:()=>{if(current())void show('central');},
        changed:()=>{
          for(const key of snapshots.keys())if(key.startsWith('calendar:'))snapshots.delete(key);
        },
        openDaily:view==='daily'?renderDaily:null,
        windows:view==='daily'?dailyWindows:null,
        swapReview:view==='daily'&&data.sections?.includes('swaps')?adminSwaps:null,
        editSwaps:data.editSwaps===true,
        command:(action,body)=>current()?session.command((calendarView&&action==='month'?'extras':view)+'-'+action,body):
          Promise.reject(Object.assign(Error('Área fechada.'),{code:'NOT_SENT'}))};
      supportMonth=calendarView?renderExtraMonth(content,ui):renderSupportMonth(content,view,ui);
      return;
    }
    content.append(empty('A consulta desta escala não está liberada para este perfil.'));
  }
  if(view==='vacations'){
    if(data.vacations){
      vacations.render(content,{edit:data.vacations.edit===true,permissions:data.permissions});
      return;
    }
    content.append(empty('A consulta de férias não está liberada para este perfil.'));
  }
  if(view==='wings'||view==='wings-planning'){
    if(data.wings){wings.render(content,data.wings,view==='wings-planning');return;}
    wings.reset();
    content.append(empty('A consulta ao Mapa das Alas não está liberada para este perfil.'));
  }
  if(view==='personnel' && rights?.directory){
    personnel.render(content,{edit:rights.edit===true,permissions:data.permissions,openRg:personnel.pendingRg()||undefined});
    return;
  }
  if(view==='leaves' && rights?.leaves){
    leaves.search(content,{permissions:data.permissions,back:()=>{if(current())void show('central');},
      profilePending:personnel.pending()&&!leaves.pending()});
    return;
  }
  if(view==='personnel'||view==='leaves')content.append(empty('Sua permissão para acessar esta área mudou.'));
  const canOpen=data.sections?.includes('swaps');
  if(view==='admin-swaps' && canOpen){
    adminSwaps.render(content,{edit:data.editSwaps===true});
    return;
  }
  if(!data.permissions.length || (data.manageAccess!==true && !data.ras?.length && !data.wings && !rights && !data.vacations && !data.support?.length && !data.sections?.length))get('heading').textContent='Meus acessos';
  else get('heading').textContent=headings.central;
  if(view==='admin-swaps')content.append(empty('A consulta de permutas não está liberada para este perfil.'));
  renderAdminPanel(content,data,{node,div,pill,civilLabel,current,
    rasGroups:groups,pendingRas:adminRas.pendingView(),
    query:(name,body)=>session.command(name,body),
    pendingProfile:personnel.pending()&&!leaves.pending(),pendingLeave:leaves.pending(),
    pendingVacation:vacations.pending(),supportPending:dailyWindows?.list().some(d=>d.pending)?
      new Map(supportPending).set('daily',true):supportPending,
    pendingMap:wings.pending(),openPersonnel:target=>{if(current())void show('central',target);},
    pending:adminSwaps.pending(),open:()=>{if(current())void show('central','admin-swaps');}});
}

function openEditor() {
  return createRasEditor({node,div,pill,metric,title,updated,empty,
    command:(view,body)=>{
      const gen=generation;
      const request=rasQueue.then(()=>{
        if(gen!==generation)throw Error('Sessão encerrada');
        return session.command(view,body);
      });
      rasQueue=request.then(()=>{},()=>{});
      return request;
    },
    cache:(key,data)=>snapshots.set(key,{at:Date.now(),data}),
    current:()=>active?.area==='personal'?active.view:null,
    go:view=>void show('personal',view)
  });
}

// Reuse one read for both lists. The historic and open RAS endpoints share
// capacity, so queue them without blocking the two other areas.
function read(view, force) {
  const month=calendarMonth;
  const key = view==='schedule'?'calendar:'+month:view === 'preferences' ? 'ras' : view;
  if (pending.has(key)) return pending.get(key);
  const recent = snapshots.get(key);
  if (!force && recent && (editor?.keep(view) || Date.now()-recent.at < 45000)) return Promise.resolve(recent.data);
  if(!editor?.keep(view)) snapshots.delete(key);
  const gen = generation;
  const run = () => {
    if (gen !== generation) return;
    if(view==='schedule')return session.command('calendar',{month});
    return session.read(key==='ras'?'choices':key==='services'?'my-services':key==='service'?'duty':key);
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

async function show(area, view=area, force=false, nextReview=reviewSection, focusTeam=false) {
  if(area==='central' && !centralGate.allowed())return;
  if (!active || (force && !editor.beforeRefresh(view))) return;
  if(adminAccess?.blocked() || (active.view==='admin-access' && !adminAccess.canLeave()))return;
  if(wings?.blocked()||adminSwaps?.blocked()||personnel?.blocked()||leaves?.blocked()||vacations?.blocked())return;
  if(!adminRas?.canLeave())return;
  if(['wings','wings-planning'].includes(active.view)&&!wings.canLeave())return;
  if(['personnel','leaves','vacations'].includes(active.view) && (personnel.dirty()||leaves.dirty()) &&
      !personnel.pending() && !leaves.pending() && !window.confirm('Descartar as alterações ainda não enviadas?'))return;
  if(active.view==='admin-swaps' && adminSwaps.dirty() && !adminSwaps.pending()){
    if(!window.confirm('Descartar as alterações desta análise de permuta?'))return;
  }
  if(duty?.busy() || people?.busy() || Object.values(servicePanels).some(p=>p.busy()))return;
  if(board?.autoDirty() && !window.confirm('Descartar a seleção e os ajustes de Auto/VTR ainda não enviados?'))return;
  if(area==='service' && nextReview)view='review';
  if(view==='review' && (!reviewAllowed || !nextReview))return;
  if(view==='service')force=true;
  if(force && view==='swaps' && swapEditor.busy())return;
  if(supportMonth && !supportMonth.canLeave())return;
  if(active.view==='admin-access')adminAccess.reset();
  if(active.view==='admin-swaps')adminSwaps.suspend(view==='admin-swaps');
  if(active.view?.startsWith('admin-ras-'))adminRas.suspend();
  if(['wings','wings-planning'].includes(active.view))wings.suspend();
  if(active.view==='personnel')personnel.suspend(view==='personnel');
  if(active.view==='leaves')leaves.suspend(view==='leaves');
  if(active.view==='vacations')vacations.suspend();
  if(area==='service')reviewSection=nextReview;
  supportMonth?.dispose?.();
  supportMonth=null;
  const ticket = ++screen;
  const remember=board?.capture(focusTeam);
  board?.dispose();board=null;
  if(active.view==='review')servicePanels.review.suspend();
  const fromHome=active.area==='home';
  active = {area,view};
  navigation.visit(area,view,view==='review'?reviewSection:null);
  const home=area==='home';
  get('home').hidden=!home;
  get('open-review').hidden=true;
  for(const id of ['area-nav','area-controls','panel'])get(id).hidden=home;
  get('panel').replaceChildren();
  if (home) {
    // Use the same leave guards and invalidate outstanding renders before returning here.
    get('panel').setAttribute('aria-busy','false');
    get('message').replaceChildren();
    get('refresh').disabled=true;
    window.scrollTo(0,0);
    get('home-title').focus({preventScroll:true});
    checkHomeAccess();
    return;
  }
  const servicePanel=view==='review'?servicePanels.review:null;
  get('review-nav').hidden=view!=='review';
  for(const button of get('review-nav').querySelectorAll('[data-review-tab]')){
    button.setAttribute('aria-pressed',String(button.dataset.reviewTab===reviewSection));
  }
  for (const b of document.querySelectorAll('[data-area]')) b.setAttribute('aria-pressed',String(b.dataset.area === area));
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed',String(b.dataset.view === view));
  const tool = area === 'personal' ? (['schedule','swaps'].includes(view) ? view : 'ras') : null;
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed',String(b.dataset.tool===tool));
  get('tabs').hidden = tool !== 'ras';
  get('mode').textContent=tool==='ras'?'Controle de RAS':
    tool==='swaps'?'Permutas':area==='service'?'Gestão de Serviço':area==='central'?'Central':'';
  get('heading').textContent = headings[view] || headings[area];
  if(fromHome)get('heading').focus({preventScroll:true});
  get('panel').setAttribute('aria-busy','true');
  get('refresh').disabled = true;
  get('message').dataset.state = 'loading';
  get('message').textContent = 'Consultando…';
  if (!force) window.scrollTo(0,0);
  try {
    // Every administrative screen starts with a fresh catalogue for this account.
    const data = area==='central'?await centralGate.load():
      servicePanel?await servicePanel.initial(force):view==='schedule'?await loadCalendar(force,ticket):await read(view,force);
    if (ticket !== screen) return;
    if(area==='central' && !data)throw Object.assign(Error('Sem acesso.'),{code:'MODULE_DENIED'});
    const content = document.createDocumentFragment();
    if(view==='service'){
      reviewAllowed=data.adminReview===true;
      get('open-review').hidden=!reviewAllowed;
      get('mode').textContent='Serviço de '+civilLabel(data.date);
    }
    if (servicePanel) servicePanel.render(content,data);
    else if (view==='service') {
      board=createServiceBoard({node,div,duty,people,panels:servicePanels,team:data,civilLabel,localTime,
        request:serviceRead,remember});
      content.append(board.root);
    }
    else if (area === 'central') access(content,data,view,ticket,force);
    else if (view === 'schedule') schedule(content,data);
    else if (view === 'swaps') swaps(content,data);
    else editor.render(content,data,view);
    get('message').textContent = '';
    get('panel').replaceChildren(content);
    if(view==='service')board.start();
  } catch (error) {
    if (ticket !== screen) return;
    if(area==='central' && !centralGate.allowed()){
      get('heading').textContent=headings.central;
      get('message').dataset.state='error';
      get('message').textContent=error.code==='MODULE_DENIED'?'Seu acesso à Central não está mais disponível. Volte ao Início.':
        'Não foi possível conferir seu acesso à Central. Volte ao Início para tentar novamente.';
      return;
    }
    if (view==='service') duty.feedback(get('panel'));
    if (servicePanel) servicePanel.feedback(get('panel'));
    if (view==='swaps') {
      const feedback=document.createDocumentFragment();
      swapEditor.render(feedback,{today:null});
      get('panel').replaceChildren(feedback);
    }
    if(editor.keep(view) && snapshots.has('ras')){
      get('message').textContent='';
      get('panel').setAttribute('aria-busy','false');
      editor.error();
      return;
    }
    get('message').dataset.state = 'error';
    const messages = {MODULE_DENIED:'Esta consulta não está liberada para o seu cadastro.',
      BUSY:'O serviço está ocupado. Aguarde um momento e use Atualizar.',
      STALE:area==='service'?'O serviço ou o cadastro mudou. Use Atualizar para conferir.':'O RAS aguarda a atualização dos afastamentos. Tente Atualizar em instantes.'};
    get('message').textContent = messages[error.code] || 'Não foi possível carregar esta área. Tente Atualizar em instantes.';
    if(view==='review' && error.code==='MODULE_DENIED'){
      get('message').textContent='A consulta administrativa não está autorizada nesta sessão. Volte à equipe para conferir seu acesso.';
    }
  } finally {
    if (ticket === screen) {
      get('panel').setAttribute('aria-busy','false');
      get('refresh').disabled = (area==='central' && !centralGate.allowed()) || (editor.isCurrent(view) && editor.reserved());
    }
  }
}

function reveal(shown) {
  get('password').type = shown ? 'text':'password';
  get('reveal').setAttribute('aria-label',shown?'Ocultar senha':'Mostrar senha');
  get('reveal').setAttribute('aria-pressed',String(shown));
}

function submitting(busy) {
  for (const id of ['go','rg','password','reveal','remember','resume','forget','first-access','forgot-password']) get(id).disabled = busy;
  get('go').querySelector('span').textContent = busy ? 'Conferindo acesso…':'Entrar';
}

function serviceRead(view,body){
  if(active?.view!=='service'||reviewSection||!['people-inside','private-inside','fleet-list','external-list'].includes(view))
    throw Object.assign(Error('Leitura indisponível.'),{code:'NOT_SENT'});
  return session.command(view,body);
}
function reset(message='',rewind=true) {
  passwordEntry.reset();
  navigation.reset(rewind);
  centralGate.reset();
  board?.dispose();board=null;
  ++generation;
  ++screen;
  dailyWindows?.reset();
  dailyWindows=null;
  editor?.dispose();
  editor=null;
  swapEditor?.dispose();
  swapEditor=null;
  adminSwaps?.reset();
  adminAccess?.reset();adminAccess=null;
  adminRas?.reset();adminRas=null;
  adminSwaps=null;
  supportMonth=null;
  supportPending.clear();
  vacations?.reset();vacations=null;
  wings?.reset();
  wings=null;
  personnel?.reset();
  personnel=null;
  leaves=null;
  duty?.dispose();
  duty=null;
  people?.dispose();
  people=null;
  for(const panel of Object.values(servicePanels))panel.dispose();
  servicePanels={};
  reviewAllowed=false;reviewSection=null;
  get('open-review').hidden=get('review-nav').hidden=true;
  active = null;
  calendarMonth=calendarDate=null;
  for(const url of openPdfs)releasePdf(url);
  snapshots.clear();
  pending.clear();
  rasQueue = Promise.resolve();
  get('inside').hidden = true;
  for (const id of ['identity','panel','message']) get(id).replaceChildren();
  get('recovery').hidden = true;
  get('sign-in').hidden = false;
  get('retention').hidden = true;
  get('sign-in').reset();
  get('password').value = '';
  get('rg').value = '';
  reveal(false);
  submitting(false);
  get('entry').hidden = false;
  get('notice').textContent = message;
}
function leave(rewind=true) {
  reset('',rewind);
  void session.logout();
}
async function enter(restoring=false) {
  if (active || get('go').disabled || !get('account-form').hidden) return;
  get('account-result').textContent = '';
  const gen = ++generation;
  submitting(true);
  get('notice').textContent = '';
  reveal(false);
  get('sign-in').hidden = restoring;
  get('recovery').hidden = !restoring;
  get('resume-note').textContent = 'Conferindo sua sessão…';
  get('resume').hidden = get('forget').hidden = true;
  const attempt = restoring ? session.restore() : session.login(get('rg').value,get('password').value,get('remember').checked);
  get('password').value = '';
  try {
    const identity = await attempt;
    if (gen !== generation) return;
    get('identity').textContent = identity.label;
    get('recovery').hidden = true;
    const retention = session.retention();
    const warning = retention === 'page' ? 'O navegador bloqueou o armazenamento. Ao recarregar, será preciso entrar novamente.' :
      !restoring && get('remember').checked && retention === 'tab' ? 'Neste navegador, a sessão vale só para esta aba.' : '';
    get('retention').textContent = warning;
    get('retention').hidden = !warning;
    get('rg').value = '';
    get('entry').hidden = true;
    get('inside').hidden = false;
    editor=openEditor();
    const operational=(view,body)=>{
      if(gen!==generation || reviewSection)throw Object.assign(Error('Somente leitura.'),{code:'NOT_SENT'});
      return session.command(view,body);
    };
    const serviceContext={node,div,pill,identity,localTime,civilLabel,
      command:(view,body)=>{
        const own={'people-write':'access','private-write':'private','fleet-write':'fleet','external-write':'external','book-write':'book','deputy-write':'deputy',
          'commander-write':'comandante_guarda','commander-retro-write':'comandante_guarda'}[view];
        if(own && (duty?.pending() || (own!=='access' && people.pending()) ||
          Object.entries(servicePanels).some(([k,p])=>k!==own && p.pending())))
          throw Object.assign(Error('Confira a movimentação pendente.'),{code:'NOT_SENT'});
        if(gen===generation && board && ['people-inside','private-inside','fleet-list','external-list'].includes(view))
          return board.read(view,body);
        return operational(view,body);
      },
      current:view=>gen===generation && active?.area==='service' &&
        (view==='review'?active.view==='review':board?.has(view)===true),
      go:(view,force=false,options)=>{
        if(gen!==generation||active?.area!=='service')return;
        if(view==='review' && reviewSection)void show('service','review',true);
        else if(active.view==='service'){
          if(view==='service')void show('service','service',true,null,true);
          else board?.go(view,force,options);
        }
      }
    };
    servicePanels={private:createPrivateVehicles(serviceContext),fleet:createVehiclePanel(serviceContext,'fleet'),
      external:createVehiclePanel(serviceContext,'external'),
      review:createServiceReview({node,div,civilLabel,localTime,
        section:()=>reviewSection,current:()=>serviceContext.current('review'),
        read:(section,cursor)=>session.command('service-review',{section,cursor}),
        refresh:()=>serviceContext.go('review',true)}),
      comandante_guarda:createCommander({...serviceContext,
        canStart:()=>!pendingAccess() && !duty?.pending() && !duty?.busy(),
        readDuty:()=>session.read('duty'),
        changed:()=>board?.warn(),
        finish:(team,page)=>duty.openCommanderClose(team,page)
      }),
      deputy:createDeputy({...serviceContext,
        canStart:()=>!pendingAccess() && !duty?.pending(),
        readDuty:()=>session.read('duty'),
        finish:(team,page)=>duty.openDeputyClose(team,page)
      }),
      book:createDriverBook({...serviceContext,
        canStart:()=>!pendingAccess() && !duty?.pending(),
        readDuty:()=>session.read('duty'),
        finish:(team,book)=>duty.openDriverClose(team,book)
      })};
    people=createPeople({...serviceContext,withVehicle:(person,source,direction)=>{
      servicePanels.private.select(person,source);
      serviceContext.go('private',false,{selected:true,fromAccess:!!direction});
    }});
    duty=createDuty({node,div,pill,identity,localTime,civilLabel,
      command:operational,
      readCrews:()=>session.read('crews'),
      crewBlocked:()=>!!pendingAccess() || !!board?.autoDirty() || !!servicePanels.fleet?.unsaved(),
      crewChanged:()=>board?.crewChanged(),
      current:()=>gen===generation && active?.area==='service' && active.view==='service',
      openBook:()=>serviceContext.go('book'),
      bookPending:()=>servicePanels.book?.pending(),
      openCommander:()=>serviceContext.go('comandante_guarda'),
      commanderPending:()=>servicePanels.comandante_guarda?.unsaved(),
      openDeputy:()=>serviceContext.go('deputy'),
      deputyPending:()=>servicePanels.deputy?.unsaved(),
      refresh:()=>serviceContext.go('service',true)
    });
    swapEditor=createSwapEditor({node,div,pill,identity,
      command:(view,body)=>session.command(view,body),
      current:()=>gen===generation && active?.view==='swaps',
      refresh:()=>{
        if(gen!==generation)return;
        snapshots.delete('swaps');
        if(active?.view==='swaps')void show('personal','swaps',true);
      }
    });
    const inAdmin=()=>gen===generation && active?.view==='admin-swaps';
    const requestAdmin=(view,body)=>inAdmin()?session.command(view,body):
      Promise.reject(Object.assign(Error('Área fechada.'),{code:'NOT_SENT'}));
    const changedSchedule=()=>{
      if(gen!==generation)return;
      for(const key of snapshots.keys())if(key==='swaps'||key.startsWith('calendar:'))snapshots.delete(key);
    };
    adminSwaps=createAdminSwaps({node,div,pill,current:inAdmin,query:requestAdmin,command:requestAdmin,
      otherPending:date=>dailyWindows?.swapPending(date)?'Confira a decisão pendente na escala de '+civilLabel(date)+'.':'',
      back:()=>{if(inAdmin())void show('central');},changed:changedSchedule});
    const inAccess=()=>gen===generation && active?.area==='central' && active.view==='admin-access' && centralGate.manager();
    adminAccess=createAccessManagement({node,div,pill,current:inAccess,
      command:(view,body)=>inAccess()?session.command(view,body):
        Promise.reject(Object.assign(Error('Área fechada.'),{code:'NOT_SENT'})),
      back:()=>{if(inAccess())void show('central');}});
    dailyWindows=createDailyWindows({node,div,pill,identity:identity.label,render:renderDaily,
      current:()=>gen===generation&&!!active,changed:changedSchedule,
      command:(action,body)=>session.command('daily-'+action,body),
      notify:()=>supportMonth?.updateWindows?.(),
      confirmed:(date,status)=>supportMonth?.confirmed?.(date,status),
      createSwaps:()=>createAdminSwaps({node,div,pill,current:()=>false,changed:changedSchedule,
        otherPending:date=>adminSwaps?.pendingDate()===date?'Confira a decisão pendente em Central → Permutas.':''})});
    const inDirectory=()=>gen===generation && active?.area==='central' && ['personnel','leaves','vacations'].includes(active.view);
    const readPersonnel=(view,body)=>inDirectory()?session.command(view,body):
      Promise.reject(Object.assign(Error('Área fechada.'),{code:'NOT_SENT'}));
    const changed=()=>{
      if(gen!==generation)return;
      for(const key of snapshots.keys()){
        if(key.startsWith('calendar:')||['service','swaps','services'].includes(key))snapshots.delete(key);
      }
      if(!editor?.unsaved())snapshots.delete('ras');
    };
    adminRas=createAdminRas({node,div,pill,changed,today:brasiliaToday,command:(view,body,current)=>{
      const request=rasQueue.then(()=>{
        if(gen!==generation || !current())throw Object.assign(Error('Área fechada.'),{code:'NOT_SENT'});
        return session.command(view,body);
      });
      rasQueue=request.catch(()=>{});
      return request;
    }});
    const inMap=()=>gen===generation && active?.area==='central' && ['wings','wings-planning'].includes(active?.view);
    wings=createWings({node,div,pill,current:inMap,changed,back:()=>{if(inMap())void show('central');},
      command:(view,body)=>inMap()?session.command(view,body):
        Promise.reject(Object.assign(Error('Área fechada.'),{code:'NOT_SENT'}))});
    leaves=createPersonnelLeaves({node,div,pill,query:readPersonnel,command:readPersonnel,current:inDirectory,
      canWrite:()=>!vacations?.pending(),changed});
    const inVacations=()=>inDirectory()&&active.view==='vacations';
    vacations=createVacations({node,div,pill,leaves,changed,today:brasiliaToday,current:inVacations,
      command:(view,body)=>inVacations()?session.command(view,body):
        Promise.reject(Object.assign(Error('Área fechada.'),{code:'NOT_SENT'})),
      profilePending:()=>personnel.pending(),back:()=>{if(inVacations())void show('central');}});
    personnel=createPersonnel({node,div,pill,leaves,query:readPersonnel,command:readPersonnel,changed,
      current:()=>inDirectory()&&active.view==='personnel',back:()=>{if(inDirectory())void show('central');}});
    active = {};
    navigation.start();
    void show('home');
  } catch (error) {
    if (gen !== generation) return;
    if (restoring && session.hasSaved()) {
      get('resume-note').textContent = 'Não foi possível conferir sua sessão. Verifique a conexão e tente novamente.';
      get('resume').hidden = get('forget').hidden = false;
      submitting(false);
      get('resume').focus();
      return;
    }
    get('recovery').hidden = true;
    get('sign-in').hidden = false;
    get('notice').textContent = error.code === 'DENIED' ? 'Acesso ao Unificado ainda não liberado. Consulte a administração da unidade.' :
      ['INVALID','EXPIRED','BUSY'].includes(error.code) ? error.message : 'Não foi possível conferir o acesso. Tente novamente em instantes.';
    submitting(false);
    get(restoring?'rg':'password').focus();
  }
}
const passwordEntry=setupPasswordEntry({session,get,reveal});
get('sign-in').addEventListener('submit',event=>{event.preventDefault();void enter();});
get('resume').addEventListener('click',()=>void enter(true));
get('forget').addEventListener('click',()=>{leave();get('rg').focus();});
window.addEventListener('online',()=>{
  if(!get('recovery').hidden && !get('resume').hidden)void enter(true);
  if(!get('access-notice').hidden)checkHomeAccess();
});
get('reveal').addEventListener('click',()=>reveal(get('password').type==='password'));
get('logout').addEventListener('click',()=>{
  if((adminAccess?.dirty() || dailyWindows?.dirty() || supportPending.size || supportMonth?.dirty() || vacations?.dirty() || editor?.unsaved() || swapEditor?.unsaved() || wings?.dirty() || adminRas?.dirty() || adminSwaps?.dirty() || personnel?.dirty() || leaves?.dirty() || serviceUnsaved()) && !window.confirm('Há alterações locais ou envio aguardando confirmação. Sair desta sessão mesmo assim?'))return;
  leave();get('rg').focus();
});
window.addEventListener('beforeunload',event=>{
  if(adminAccess?.dirty() || dailyWindows?.dirty() || supportPending.size || supportMonth?.dirty() || vacations?.dirty() || editor?.unsaved() || swapEditor?.unsaved() || wings?.dirty() || adminRas?.dirty() || adminSwaps?.dirty() || personnel?.dirty() || leaves?.dirty() || serviceUnsaved()){event.preventDefault();event.returnValue=true;}
});
// On return from Controle de RAS, read the shared source again without discarding edits.
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible' && active)void session.foreground().catch(()=>{});
  if(document.visibilityState==='visible' && active?.view==='service' && !get('refresh').disabled &&
    !board?.editing() && !serviceUnsaved() && Date.now()-(snapshots.get('service')?.at||0)>30000)
    void show('service','service',true);
  if(document.visibilityState==='visible' && active?.view==='schedule' && !get('refresh').disabled &&
     Date.now()-(snapshots.get('calendar:'+calendarMonth)?.at||0)>45000)void show('personal','schedule',true);
  if(document.visibilityState==='visible' && active?.view==='swaps' && !swapEditor.unsaved() &&
     Date.now()-(snapshots.get('swaps')?.at||0)>12000)void show('personal','swaps',true);
  if(document.visibilityState!=='visible'||!editor?.isCurrent(active?.view)||editor.unsaved())return;
  const at=snapshots.get(active.view==='services'?'services':'ras')?.at;
  if(at && Date.now()-at>12000)void show(active.area,active.view,true);
});
get('open-review').addEventListener('click',()=>{
  if(!reviewAllowed || active?.area!=='service' || reviewSection || duty.busy() || people.busy() ||
      Object.values(servicePanels).some(p=>p.busy()))return;
  void show('service','review',false,'drivers');
});
get('exit-review').addEventListener('click',()=>{
  if(active?.view!=='review')return;
  void show('service','service',true,null);
});
for(const button of document.querySelectorAll('[data-review-tab]')){
  button.addEventListener('click',()=>{
    if(active?.view!=='review' || reviewSection===button.dataset.reviewTab)return;
    void show('service','review',true,button.dataset.reviewTab);
  });
}
get('refresh').addEventListener('click',()=>{
  if(active?.view==='admin-access' && adminAccess?.refresh())return;
  if(supportMonth){supportMonth.refresh();return;}
  if(active?.view==='vacations' && vacations?.refresh())return;
  if(['wings','wings-planning'].includes(active?.view) && wings?.refresh())return;
  if(active)void show(active.area,active.view,true);
});
get('goHome').addEventListener('click',()=>void show('home'));
for (const button of document.querySelectorAll('[data-area],[data-open-area]')) {
  button.addEventListener('click',()=> {
    const area = button.dataset.area || button.dataset.openArea;
    void show(area,button.dataset.openTool);
  });
}
for (const button of document.querySelectorAll('[data-tool]')) {
  button.addEventListener('click',()=>void show('personal',button.dataset.tool));
}
for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click',()=>void show('personal',button.dataset.view));
}
// Only an explicit sign-out revokes the session. A cached page keeps its edits.
window.addEventListener('pagehide',event=>{
  passwordEntry.reset();
  if(!event.persisted){void session.detach();reset('',false);}
});
window.addEventListener('pageshow',event=>{
  if(event.persisted && active)void session.foreground(true).catch(()=>{});
});
get('remember').defaultChecked = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
submitting(false);
if(session.hasSaved())void enter(true);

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
