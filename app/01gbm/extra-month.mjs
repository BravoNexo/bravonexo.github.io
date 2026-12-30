import {renderExtraEditor} from './extra-editor.mjs?v=1.27.1';
import {serviceWing} from './calendar.mjs?v=1.33.2';

const monthPattern=/^(?:(?:19|20|21)\d{2}|2200)-(?:0[1-9]|1[0-2])$/;
export function relativeExtraMonth(month,step){
  if(!monthPattern.test(month)||![-1,1].includes(step))return null;
  const d=dateTime(month+'-01');
  d.setUTCMonth(d.getUTCMonth()+step);
  const target=d.toISOString().slice(0,7);
  return monthPattern.test(target)?target:null;
}
const dateTime=date=>new Date(date+'T12:00:00Z');
const format=options=>new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC',...options});
const months=format({month:'long',year:'numeric'});
const weeks=format({weekday:'long'});
const upper=text=>text.charAt(0).toUpperCase()+text.slice(1);
const civil=date=>date.split('-').reverse().join('/');
const dayTitle=date=>upper(weeks.format(dateTime(date)))+' · '+civil(date);
const countLabel=n=>n===1?'1 reforço':n+' reforços';
const labels={none:'Sem escala',draft:'Rascunho',finalized:'Finalizada',archived:'Drive e PDF'};
const nonempty=v=>typeof v==='string' && !!v.trim();

// Derive totals from the people actually returned and verify the independent
// counts. An unavailable official calendar must not hide a valid extra roster.
export function extraCalendar(result,month) {
  if(!monthPattern.test(month)||result?.month!==month||typeof result.edit!=='boolean'||
    !Array.isArray(result.items)||!Array.isArray(result.counts))throw Error('Mês inválido');
  const first=dateTime(month+'-01'),offset=first.getUTCDay();
  first.setUTCMonth(first.getUTCMonth()+1,0);
  const days=Array.from({length:first.getUTCDate()},(_,i)=>{
    const dateIso=month+'-'+String(i+1).padStart(2,'0');
    return {dateIso,wing:serviceWing(dateIso),status:'none',label:'',active:[],cancelled:[]};
  });
  const byDate=new Map(days.map(day=>[day.dateIso,day]));
  const ids=new Set(),counts=new Map();
  for(const item of result.items){
    const day=byDate.get(item?.dateIso);
    if(!day||!nonempty(item.military?.displayName)||!['active','cancelled'].includes(item.status))throw Error('Serviço inválido');
    if(result.edit){
      if(!nonempty(item.id)||ids.has(item.id)||!nonempty(item.rg)||item.revision==null)throw Error('Registro inválido');
      ids.add(item.id);
      day[item.status].push(item);
    }else if(item.status==='active'){
      const {displayName,originObm}=item.military;
      day.active.push({military:{displayName,originObm}});
    }
  }
  for(const entry of result.counts){
    if(!byDate.has(entry?.dateIso)||counts.has(entry.dateIso)||
      !Number.isSafeInteger(entry.count)||entry.count<0)throw Error('Contagem inválida');
    counts.set(entry.dateIso,entry.count);
  }
  if(days.some(d=>d.active.length!==(counts.get(d.dateIso)??0)))throw Error('Contagem divergente');
  const known=result.days!==null;
  if(known){
    if(!Array.isArray(result.days)||result.days.length!==days.length)throw Error('Calendário incompleto');
    const seen=new Set();
    for(const source of result.days){
      const day=byDate.get(source?.dateIso);
      if(!day||seen.has(source.dateIso)||!Object.hasOwn(labels,source.status)||
        typeof source.label!=='string')throw Error('Situação inválida');
      seen.add(source.dateIso);
      day.status=source.status;
      day.label=source.label.trim()||labels[day.status];
    }
  }
  const planned=days.filter(day=>day.active.length);
  return {days,offset,planned,total:planned.reduce((sum,day)=>sum+day.active.length,0),known,edit:result.edit};
}

export function initialExtraDate(calendar,today,selected){
  return calendar.days.find(day=>day.dateIso===selected) || calendar.days.find(day=>day.dateIso===today) ||
    calendar.planned[0] || calendar.days[0];
}

export function renderExtraMonth(content,ui){
  const {node,div,pill,current,today,pending,back,changed,command}=ui;
  const daily=!!ui.openDaily,key=daily?'daily':'extras';
  const root=div('bn-extra-month');
  content.append(root);
  let month=today().slice(0,7),selected=null,calendar=null,editor=null,loading=false,version=0;
  let inline,windowList,updateDay;
  const windows=daily?ui.windows:null;
  const review=!!ui.swapReview;
  function dispose(){
    editor?.dispose?.();
    inline?.release();
    inline=null;
  }
  function updateWindows(){
    if(!current()||!windowList?.isConnected||editor)return;
    const links=[];
    for(const {date,open,pending} of windows.list()){
      if(!open&&!pending)continue;
      const label=(pending?'Conferir envio de ':'Ir para ')+civil(date);
      links.push(button('bd-window-link'+(pending?' bd-wait':''),label,()=>openEditor(null,date)));
    }
    windowList.hidden=!links.length;
    windowList.replaceChildren(...links);
    if(links.length)windowList.append(node('span','','Mantenha esta janela aberta enquanto edita as escalas.'));
  }

  function button(css,label,fn,accessible=label){
    const element=node('button',css,label),ticket=version;
    element.type='button';
    element.setAttribute('aria-label',accessible);
    element.onclick=()=>{if(current()&&ticket===version)fn();};
    return element;
  }
  function home(){return button('bn-extra-home','Voltar ao painel',back);}
  function message(text,css='bn-extra-alert'){
    const p=node('p',css,text);
    p.setAttribute('role','status');
    return p;
  }
  function denied(){
    ++version;
    calendar=editor=null;
    root.replaceChildren(home(),message(daily?'Seu acesso à montagem de escalas mudou. Volte ao painel.':'Seu acesso aos Serviços Extras mudou. Volte ao painel para conferir as permissões.'));
  }
  function openEditor(original,date){
    if(!current()||editor||loading||(!daily&&!calendar?.edit&&!pending.has(key)))return;
    if(windows?.open(date,{review,editSwaps:ui.editSwaps}))return;
    if(windows)inline=windows.inline(date,review);
    const ticket=++version;
    const isCurrent=()=>current()&&ticket===version;
    const holder=div('bn-extra-editor-host');
    root.replaceChildren(holder);
    if(windows)holder.before(message('O navegador bloqueou a nova janela. A escala abriu aqui. Para editar mais de uma data, permita pop-ups para este site.'));
    editor=(ui.openDaily||renderExtraEditor)(holder,{...ui,...inline,current:isCurrent,original,date,
      calendarDay:calendar?.days.find(d=>d.dateIso===date),
      back:(reload=false)=>{
        if(!isCurrent())return;
        dispose();
        editor=null;
        if(pending.has(key))back();
        else if(calendar&&!reload)draw();
        else void load(month,selected);
      },
      saved:dateIso=>{
        if(!isCurrent())return;
        editor=null;
        changed();
        const target=dateIso||date;
        void load(target.slice(0,7),target,'Alteração confirmada na Central.');
      },
      denied:()=>{if(isCurrent()){dispose();denied();}}
    });
    holder.scrollIntoView({block:'nearest'});
  }
  function card(item,cancelled){
    const person=item.military;
    const name=node('strong','',person.displayName);
    const text=div('bn-extra-info',name);
    const meta=[nonempty(person.originObm)?person.originObm:null,calendar.edit?'RG '+item.rg:null,'24h'];
    text.append(node('span','',meta.filter(Boolean).join(' · ')));
    if(calendar.edit&&nonempty(item.reason))text.append(node('p','',item.reason));
    const li=node('li',cancelled?'bn-extra-cancelled':'',text);
    if(cancelled)li.append(pill('Cancelado','bn-extra-inactive'));
    else if(calendar.edit&&!daily)li.append(button('bn-extra-change','Editar',()=>openEditor(item,item.dateIso)));
    return li;
  }
  function wingBadge(day){
    const badge=node('span','cal-wing','Ala '+day.wing);
    badge.dataset.wing=day.wing;
    return badge;
  }
  function describe(day){
    return [dayTitle(day.dateIso),daily?'Ala '+day.wing:'',day.label,
      day.active.length?countLabel(day.active.length):'Sem reforços'].filter(Boolean).join(' · ');
  }
  function draw(confirmation=''){
    const ticket=++version;
    const now=today();
    const {days,planned,total,offset,known,edit}=calendar;
    const title=upper(months.format(dateTime(month+'-01')));
    const summary=total?countLabel(total)+' em '+planned.length+(planned.length===1?' dia':' dias'):'Sem reforços no mês';
    const top=div('bn-extra-top',home(),pill(edit?'Edição liberada':'Consulta','blue'));
    const prev=button('bn-extra-arrow','‹',()=>load(relativeExtraMonth(month,-1)),'Mês anterior');
    const next=button('bn-extra-arrow','›',()=>load(relativeExtraMonth(month,1)),'Próximo mês');
    prev.disabled=!relativeExtraMonth(month,-1);
    next.disabled=!relativeExtraMonth(month,1);
    const jump=button('bn-extra-today','Hoje',()=>{
      const date=today(),item=days.find(day=>day.dateIso===date);
      if(item)select(item,true);else void load(date.slice(0,7),date);
    });
    const controls=div('bn-extra-nav',prev,node('h2','',title),next);
    const summaryLine=div('bn-extra-summary',node('strong','',summary),jump);
    const grid=div(daily?'bn-extra-grid bn-extra-with-wings':'bn-extra-grid');
    grid.setAttribute('role','group');
    grid.setAttribute('aria-label',title);
    for(const dow of ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']){
      const heading=node('span','bn-extra-week',dow);
      heading.setAttribute('aria-hidden','true');
      grid.append(heading);
    }
    const detail=node('section','card bn-extra-day');
    detail.setAttribute('aria-live','polite');
    const buttons=new Map();
    function select(day,focus=false){
      if(!current()||ticket!==version||!day)return;
      selected=day.dateIso;
      for(const [date,btn] of buttons){
        btn.setAttribute('aria-pressed',String(date===selected));
        btn.tabIndex=date===selected?0:-1;
      }
      if(focus)buttons.get(selected).focus();
      const date=node('time','',dayTitle(selected));
      date.dateTime=selected;
      const heading=div('bn-extra-date',node('h2','',date));
      if(daily)heading.append(wingBadge(day));
      if(now===selected)heading.append(pill('Hoje','blue'));
      const block=div('bn-extra-sticky',heading);
      if(known){
        const state=node('span','bn-extra-state',day.label);
        state.dataset.status=day.status;
        block.append(state);
      }
      const names=node('ul','bn-extra-list');
      for(const item of day.active)names.append(card(item,false));
      detail.replaceChildren(block);
      if(daily){
        const label=!edit?'Consultar escala':!known?'Abrir escala':day.status==='none'?'Montar escala':
          day.status==='draft'?'Abrir rascunho':'Ver escala finalizada';
        const launch=button('bn-extra-plan',label,()=>openEditor(null,day.dateIso));
        if(windows){
          launch.title='Abrir a escala de '+civil(day.dateIso)+' em outra janela';
          launch.setAttribute('aria-description',launch.title);
          launch.classList.add('bd-launch');
        }
        detail.append(launch);
      }else if(edit)detail.append(button('bn-extra-plan','Planejar serviço',()=>openEditor(null,day.dateIso)));
      if(day.active.length)detail.append(node('h3','',countLabel(day.active.length)+' de 24h'),names);
      else detail.append(node('p','bn-extra-empty','Nenhum serviço extra planejado para este dia.'));
      if(day.cancelled.length){
        const old=node('ul','bn-extra-list',...day.cancelled.map(item=>card(item,true)));
        detail.append(node('details','bn-extra-history',node('summary','','Cancelados ('+day.cancelled.length+')'),old));
      }
      const upcoming=planned.filter(item=>item.dateIso>selected && item.dateIso>=now);
      if(upcoming.length){
        const chips=div('bn-extra-chips');
        for(const item of upcoming.slice(0,3)){
          const b=button('bn-extra-chip',civil(item.dateIso).slice(0,5),()=>select(item),
            dayTitle(item.dateIso)+' · '+countLabel(item.active.length));
          b.append(node('span','bn-extra-badge','+'+item.active.length));
          chips.append(b);
        }
        detail.append(div('bn-extra-next',node('h3','','Próximos reforços do mês'),chips));
      }
    }
    days.forEach((day,i)=>{
      const date=day.dateIso,n=day.active.length;
      const description=describe(day);
      const cell=button('bn-extra-cell',daily?node('span','bn-extra-number',String(i+1)):String(i+1),()=>{
        select(day);
        if(window.matchMedia('(max-width:760px)').matches && detail.getBoundingClientRect().top>window.innerHeight-130)
          detail.scrollIntoView({block:'start'});
      },description);
      cell.dataset.date=date;
      cell.dataset.status=day.status;
      cell.title=description;
      if(i===0)cell.style.gridColumnStart=String(offset+1);
      if(date===now)cell.setAttribute('aria-current','date');
      if(daily)cell.append(wingBadge(day));
      if(n)cell.append(node('span','bn-extra-badge','+'+n));
      cell.onkeydown=e=>{
        const move={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-i,End:days.length-1-i};
        if(!Object.hasOwn(move,e.key)||e.altKey||e.metaKey||e.ctrlKey)return;
        e.preventDefault();
        select(days[i+move[e.key]],true);
      };
      grid.append(cell);
      buttons.set(date,cell);
    });
    const legend=div('bn-extra-legend',node('span','',node('b','bn-extra-badge','+1'),'Reforço'));
    if(known)for(const status of ['draft','finalized','archived']){
      const dot=node('i','');
      dot.dataset.status=status;
      legend.append(node('span','',dot,labels[status]));
    }
    const board=node('section','card bn-extra-calendar',controls,summaryLine,grid,legend);
    root.replaceChildren(top);
    if(windows){
      windowList=div('bd-windows');
      windowList.setAttribute('aria-label','Escalas abertas e envios pendentes');
      windowList.setAttribute('role','group');
      top.append(windowList);
      updateWindows();
      updateDay=(date,status)=>{
        if(!current()||editor||ticket!==version||!known||!['draft','finalized','archived'].includes(status))return;
        const day=days.find(d=>d.dateIso===date);
        if(!day)return;
        day.status=status;
        day.label=labels[status];
        const cell=buttons.get(date);
        cell.dataset.status=status;
        cell.title=describe(day);
        cell.setAttribute('aria-label',cell.title);
        if(selected===date)select(day);
      };
    }
    if(confirmation)root.append(message(confirmation,'bn-extra-ok'));
    if(!known)root.append(message('A situação das escalas diárias está indisponível. Os serviços extras do mês foram carregados.'));
    root.append(div('bn-extra-board',board,detail));
    select(initialExtraDate(calendar,now,selected));
  }
  async function load(target,choice=null,confirmation=''){
    if(!current()||loading||editor||!monthPattern.test(target))return;
    const ticket=++version;
    month=target;
    selected=choice;
    calendar=null;
    loading=true;
    root.setAttribute('aria-busy','true');
    root.replaceChildren(home(),message((daily?'Consultando as escalas de ':'Consultando os serviços extras de ')+months.format(dateTime(month+'-01'))+'…','bn-extra-loading'));
    if(confirmation)root.append(message(confirmation,'bn-extra-ok'));
    try{
      const result=await command('month',{month});
      if(!current()||ticket!==version)return;
      calendar=extraCalendar(result,month);
      draw(confirmation);
    }catch(e){
      if(!current()||ticket!==version)return;
      if(e?.code==='MODULE_DENIED'){denied();return;}
      root.replaceChildren(home());
      if(confirmation)root.append(message(confirmation,'bn-extra-ok'));
      root.append(message(daily?'Não foi possível consultar o calendário.':'Não foi possível conferir os serviços extras deste mês.'),
        button('bn-extra-retry','Tentar novamente',()=>load(month,selected)));
    }finally{
      loading=false;
      if(current())root.setAttribute('aria-busy','false');
    }
  }
  if(pending.has(key)){
    selected=pending.get(key)?.dateIso||today();
    month=selected.slice(0,7);
    openEditor(null,selected);
  }else void load(month);
  return {
    dispose,updateWindows,confirmed:(date,status)=>updateDay?.(date,status),
    dirty:()=>!!editor?.dirty()||pending.has(key),
    canLeave:()=>!editor||editor.canLeave(),
    backWithin(){
      if(!editor || pending.has(key))return false;
      editor.backWithin();
      return true;
    },
    refresh:()=>editor?editor.refresh():load(month,selected)
  };
}
