import {rasLabels} from './ras-labels.mjs?v=1.2';

// The gateway sends civil dates in Brasília. Keep date arithmetic independent
// of the device time zone, including the watch after midnight and year changes.
const fmt = options => new Intl.DateTimeFormat('pt-BR',{...options,timeZone:'UTC'});
const monthName = fmt({month:'long',year:'numeric'});
const weekday = fmt({weekday:'long'});
const shortDay = fmt({weekday:'short'});
const upper = value => value.charAt(0).toUpperCase()+value.slice(1);
const civil = date => date.split('-').reverse().join('/');
const time = date => Date.parse(date+'T12:00:00Z');
const addDay = (date,n) => new Date(time(date)+86400000*n).toISOString().slice(0,10);
function addMonth(month,n) {
  const first = new Date(time(month+'-01'));
  first.setUTCMonth(first.getUTCMonth()+n);
  return first.toISOString().slice(0,7);
}

const types = {
  duty:'Serviço', ras:'RAS', swap:'Permuta', call:'Sobreaviso',
  leave:'Afastamento', vacation:'Férias', back:'Retorno'
};
const swapStatus = {
  'AUTORIZADA':'Autorizada', 'AGUARDANDO ANÁLISE':'Aguardando análise',
  'CANCELADA':'Cancelada', 'DUPLICADA':'Duplicada'
};
const activeSwap = item => ['AUTORIZADA','AGUARDANDO ANÁLISE'].includes(item.status);
const sameDay = (items,date) => items.filter(item=>item.date===date);
const join = items => items.filter(Boolean).join(' · ');
const eventIcons = {
  duty:'shield',ras:'clock',swap:'exchange',call:'cal-bell',leave:'cal-leave',
  vacation:'cal-sun',back:'cal-return',shift:'calendar'
};

// Same anchor as the daily schedule. A rotation describes the unit, not
// whether this person is on duty. Prefer the finalized shift when provided.
const wingOne = time('2026-07-15');
export function serviceWing(date,shift) {
  if(shift?.date===date && [1,2,3,4].includes(shift.wing))return shift.wing;
  const days=(time(date)-wingOne)/86400000;
  return ((days%4)+4)%4+1;
}

function roleType(role) {
  if(/^sobreaviso\b/i.test(role))return 'call';
  if(/ · RAS$/i.test(role))return 'ras';
  if(/ · Permuta$/i.test(role))return 'swap';
  return 'duty';
}

// A day may have several sources for the same service. Mark each category
// only once. A request for a swap, for example, is not an additional shift.
function makeDay(data,date) {
  const shift=data.shifts.find(item=>item.date===date);
  const ras=sameDay(data.ras,date), swaps=sameDay(data.swaps,date), oncall=sameDay(data.oncall,date);
  const leaves=data.leaves.filter(item=>item.start<=date && date<item.returnDate);
  const returns=data.leaves.filter(item=>item.returnDate===date);
  const kinds=new Set();
  if(shift) {
    for(const role of shift.roles)kinds.add(roleType(role));
    if(!shift.roles.length && (shift.watch.length || shift.coffee))kinds.add('duty');
  }
  if(ras.length)kinds.add('ras');
  if(swaps.some(activeSwap))kinds.add('swap');
  if(oncall.length)kinds.add('call');
  for(const leave of leaves)kinds.add(leave.kind);
  if(returns.length)kinds.add('back');
  const final=data.finalized.includes(date);
  return {date,shift,wing:serviceWing(date,shift),final,ras,swaps,oncall,leaves,returns,kinds:[...kinds],
    pdf:final && data.pdfs.includes(date)};
}

function swapText(item) {
  const other=item.counterpart;
  if(item.status==='AUTORIZADA')return item.direction==='in'
    ? (other?'Você entra no lugar de '+other:'Você entra')
    : (other?other+' entra no seu lugar':'Você sai');
  return item.direction==='in'?join(['Sua entrada',other && 'Sai '+other]):
    join(['Sua saída',other && 'Entra '+other]);
}

function serviceText(day,today) {
  const current=day.date===today;
  if(day.shift)return current?'Você consta na escala de hoje':'Você consta na escala deste dia';
  if(day.final)return current?'Nenhuma função vinculada ao seu RG hoje':'Nenhuma função vinculada ao seu RG nesta escala';
  return current?'Escala de hoje sem confirmação':'Escala do dia sem confirmação';
}

export function renderCalendar(content,data,{node,div,pill,selected,choose,changeMonth,openPdf}) {
  const {month,today}=data, currentMonth=today.slice(0,7), first=month+'-01';
  const last=addDay(addMonth(month,1)+'-01',-1);
  const days=Array.from({length:Number(last.slice(8))},(_,i)=>makeDay(data,addDay(first,i)));
  const initial=days.find(d=>d.date===selected) || days.find(d=>d.date===today)
    || days.find(d=>d.kinds.length) || days[0];
  const button=(css,label,action)=>{
    const control=node('button',css,label);
    control.type='button';
    control.addEventListener('click',action);
    return control;
  };
  const dot=kind=>{
    const mark=node('i','cal-dot cal-'+kind);
    mark.setAttribute('aria-hidden','true');
    return mark;
  };
  const dayTitle=day=>upper(weekday.format(time(day.date)))+' · '+civil(day.date);
  const wingBadge=day=>{
    const badge=node('span','cal-wing','Ala '+day.wing);
    badge.dataset.wing=day.wing;
    badge.setAttribute('aria-label','Ala de serviço '+day.wing);
    return badge;
  };
  const detail=node('section','cal-detail card');
  detail.setAttribute('aria-live','polite');
  detail.setAttribute('aria-atomic','true');
  const tag=kind=>node('span','cal-tag',dot(kind),types[kind]);

  function showDay(day) {
    const {date,shift,final}=day;
    const heading=node('h2','',dayTitle(day));
    const head=div('cal-detail-head',heading,wingBadge(day));
    if(date===today)head.append(pill('Hoje'));
    const statement=node('p','cal-statement',serviceText(day,today));
    detail.replaceChildren(head,statement);
    if(day.pdf) {
      const open=button('cal-pdf','Abrir PDF da escala',()=>openPdf(date,open));
      detail.append(open);
    }
    if(shift) {
      const block=div('cal-record',node('h3','','Escala finalizada'));
      for(const role of shift.roles)block.append(node('p','event-info',role));
      const periods=new Map();
      for(const {start,end} of shift.watch) {
        const civilDay=parseInt(start,10)<8 ? addDay(date,1) : date;
        if(!periods.has(civilDay))periods.set(civilDay,[]);
        periods.get(civilDay).push(pill(start+' às '+end,'blue'));
      }
      for(const [value,times] of periods)block.append(div('periods',
        node('span','watch-date','Guarda '+civil(value).slice(0,5)),...times));
      if(shift.coffee)block.append(div('periods',pill('Café da manhã','amber')));
      detail.append(block);
    }
    function record(kind,status,text,extra,tone) {
      const row=div('cal-row',tag(kind));
      if(status)row.append(pill(status,tone));
      const block=div('cal-record',row,node('p','event-info',text));
      if(extra)block.append(node('p','cal-note',extra));
      detail.append(block);
    }
    for(const item of day.ras) {
      record('ras',item.situation,join([item.origin,item.location,item.role]),
        join([item.startTime,item.hours+'h',item.cancellationStatus==='PENDENTE'?'Cancelamento em análise':'']),'blue');
    }
    for(const item of day.swaps)record('swap',swapStatus[item.status],swapText(item),'',
      item.status==='AGUARDANDO ANÁLISE'?'amber':item.status==='AUTORIZADA'?'violet':'grey');
    for(const item of day.oncall)record('call','Planejado',item.role,'','amber');
    for(const item of day.leaves)record(item.kind,'',
      civil(item.start)+' a '+civil(addDay(item.returnDate,-1)),'Retorno em '+civil(item.returnDate));
    for(const item of day.returns)record('back','',item.kind==='vacation'?'Retorno de férias':'Retorno de afastamento',
      'Último dia em '+civil(addDay(date,-1)));
    if(!final)detail.append(node('p','cal-note','A distribuição de funções depende da finalização da escala.'));
  }

  const buttons=[];
  function select(day,focus=false) {
    buttons.forEach((control,i)=>{
      const pressed=days[i]===day;
      control.setAttribute('aria-pressed',String(pressed));
      control.tabIndex=pressed?0:-1;
    });
    showDay(day);
    choose(day.date);
    if(focus)buttons[days.indexOf(day)].focus();
  }
  function arrow(shift,css,label) {
    const control=button(css,node('span','cal-chevron'),()=>changeMonth(addMonth(month,shift)));
    control.setAttribute('aria-label',label);
    control.disabled=month===addMonth(currentMonth,12*shift);
    return control;
  }
  const home=button('cal-today','Hoje',()=>{
    if(month===currentMonth)select(days.find(d=>d.date===today),true);
    else {choose(today);changeMonth(currentMonth);}
  });
  const title=node('h2','cal-month',upper(monthName.format(time(first))));
  const controls=div('cal-controls',title,home,arrow(-1,'cal-prev','Mês anterior'),arrow(1,'cal-next','Próximo mês'));
  const grid=div('cal-grid');
  grid.setAttribute('role','group');
  grid.setAttribute('aria-label',title.textContent);
  for(const day of ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']) {
    const label=node('span','cal-weekday',day);
    label.setAttribute('aria-hidden','true');
    grid.append(label);
  }
  const offset=new Date(time(first)).getUTCDay();
  for(let i=0;i<offset;i++)grid.append(div('cal-blank'));
  days.forEach((day,index)=>{
    const control=button('cal-day',node('span','',String(index+1)),()=>{
      select(day);
      if(window.matchMedia('(max-width:760px)').matches && detail.getBoundingClientRect().bottom>window.innerHeight)
        detail.scrollIntoView({block:'nearest'});
    });
    control.dataset.date=day.date;
    if(today===day.date)control.setAttribute('aria-current','date');
    const marks=div('cal-marks',...day.kinds.map(dot));
    const caption=join([dayTitle(day),'Ala '+day.wing+' de serviço',day.final?'Escala finalizada':'Escala sem confirmação',
      ...day.kinds.map(kind=>types[kind]),day.pdf?'PDF disponível':'']);
    control.setAttribute('aria-label',caption);
    control.title=caption;
    if(day.pdf)control.classList.add('cal-has-pdf');
    control.append(wingBadge(day),marks);
    control.addEventListener('keydown',event=>{
      const moves={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-index,End:days.length-1-index};
      if(!Object.hasOwn(moves,event.key) || event.altKey || event.ctrlKey || event.metaKey)return;
      event.preventDefault();
      const target=days[index+moves[event.key]];
      if(target)select(target,true);
    });
    buttons.push(control);
    grid.append(control);
  });
  const legend=div('cal-legend',...Object.keys(types).map(tag));
  if(days.some(day=>day.pdf))legend.append(node('span','cal-tag cal-has-pdf','PDF'));
  const calendar=node('section','cal-board card',controls,grid,legend);
  for(const warning of data.warnings)content.append(node('p','cal-warning',warning));
  content.append(div('cal-layout',calendar,detail));
  select(initial);

  // A long leave appears as a range, then a separate return. Selecting an
  // intermediate day still shows the complete range in the details panel.
  const entries=node('ul','cal-list');
  function eventLine(kind,description,status='',tone='') {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const use=document.createElementNS(svg.namespaceURI,'use');
    use.setAttribute('href','#'+eventIcons[kind]);
    svg.setAttribute('aria-hidden','true');
    svg.append(use);
    const badge=node('span','cal-event-label',svg,kind==='shift'?'Escala':types[kind]);
    const line=div('cal-event cal-event-'+kind,badge,div('cal-description',description));
    if(status)line.append(pill(status,tone));
    return line;
  }
  for(const day of days) {
    const summary=[];
    if(day.shift) {
      const {roles,watch,coffee}=day.shift;
      const text=join([...roles,watch.length?'Guarda':'',coffee?'Café da manhã':'']);
      summary.push(eventLine(day.kinds.includes('duty')?'duty':'shift',text||'Escala finalizada'));
    }
    for(const r of day.ras) {
      const pending=r.cancellationStatus==='PENDENTE';
      const info=div('cal-ras-info',node('strong','',join([r.startTime,r.hours+'h',pending && r.situation])),rasLabels(r));
      summary.push(eventLine('ras',info,pending?'Cancelamento em análise':r.situation,
        pending?'amber':r.situation==='Agendado'?'blue':''));
    }
    for(const s of day.swaps.filter(activeSwap))summary.push(eventLine('swap',swapText(s),swapStatus[s.status],
      s.status==='AGUARDANDO ANÁLISE'?'amber':'violet'));
    for(const o of day.oncall)summary.push(eventLine('call',o.role,'Planejado','amber'));
    for(const l of day.leaves)if(l.start===day.date || day.date===first)
      summary.push(eventLine(l.kind,civil(l.start)+' a '+civil(addDay(l.returnDate,-1))));
    for(const l of day.returns)summary.push(eventLine('back',l.kind==='vacation'?'Retorno de férias':'Retorno de afastamento'));
    if(!summary.length)continue;
    const tile=node('time','cal-mini',node('strong','',day.date.slice(8)),shortDay.format(time(day.date)).replace('.',''));
    tile.dateTime=day.date;
    const action=button('cal-item',div('cal-agenda-date',tile,wingBadge(day)),()=>{
      select(day);
      detail.tabIndex=-1;
      detail.focus({preventScroll:true});
      detail.scrollIntoView({block:'nearest'});
    });
    action.append(div('cal-lines',...summary),node('span','cal-chevron'));
    entries.append(node('li','',action));
  }
  const agenda=node('details','cal-agenda',node('summary','','Agenda do mês'));
  agenda.append(entries.children.length ? entries : node('p','cal-note','Sem compromissos nas informações disponíveis.'));
  content.append(agenda);
}
