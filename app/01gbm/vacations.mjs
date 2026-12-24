import { createVacationBatch } from './vacation-batch.mjs?v=1.15';

const iso=ms=>new Date(ms).toISOString().slice(0,10);
const date=s=>s.split('-').reverse().join('/');
const fold=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
const monthNames=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const monthTitle=key=>key==='missing'?'Sem lançamento':monthNames[Number(key.slice(5))-1]+' '+key.slice(0,4);
const bySeniority=(a,b)=>a.person.seniority-b.person.seniority ||
  a.person.name.localeCompare(b.person.name,'pt-BR') || (a.item?.startDate||'').localeCompare(b.item?.startDate||'');
const count=(n,one,many)=>n+' '+(n===1?one:many);
const wingLabel=p=>p.wing?'Ala '+p.wing:'—';

// Return is exclusive. Select the longest monthly segment once and keep the
// earlier segment in a tie. In gozo mode consider only days in the chosen year.
export function planningMonth(item,year=''){
  const start=Date.parse(item.startDate),end=Date.parse(item.returnDate);
  let cursor=year?Math.max(start,Date.UTC(+year,0,1)):start;
  const limit=year?Math.min(end,Date.UTC(+year+1,0,1)):end;
  let key='',max=0;
  while(cursor<limit){
    const d=new Date(cursor);
    const next=Math.min(limit,Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1));
    if(next-cursor>max){key=iso(cursor).slice(0,7);max=next-cursor;}
    cursor=next;
  }
  return key;
}

export function vacationGroups(data,filters){
  const {search='',officers=true,ranks=true,wing='',status='',includeOther=true}=filters;
  const parts=fold(search).trim().split(/\s+/).filter(Boolean);
  const members=new Map(),groups=new Map(),planned=new Set();
  for(const person of data.members){
    if(!(person.officer?officers:ranks))continue;
    if(wing && String(person.wing||'-')!==wing)continue;
    const term=fold(person.name+' '+person.rg);
    if(parts.every(x=>term.includes(x)))members.set(person.rg,person);
  }
  const put=(key,person,item)=>{
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push({person,item});
  };
  let periods=0;
  if(status!=='missing')for(const item of data.items){
    const person=members.get(item.rg);
    if(!person || (data.mode==='gozo' && !includeOther && item.referenceYear!==data.year))continue;
    const key=planningMonth(item,data.mode==='gozo'?data.year:'');
    if(!key)continue;
    planned.add(item.rg);
    put(key,person,item);
    periods++;
  }
  // Hiding other reference years must not fabricate a missing period.
  if(status!=='scheduled')for(const rg of data.missingRGs){
    const person=members.get(rg);
    if(person)put('missing',person,null);
  }
  return {planned:planned.size,periods,missing:groups.get('missing')?.length||0,
    groups:[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([key,rows])=>[key,rows.sort(bySeniority)])};
}

export function createVacations(ui){
  const {node,div,pill,today,current,command,changed,leaves,back,profilePending}=ui;
  const batch=createVacationBatch({...ui,onClose:()=>screen?.closed()});
  let serial=0,screen=null,year=today().slice(0,4),mode='reference';
  const button=(action,label,fn)=>{
    const b=node('button','vac-btn',label);
    b.type='button';b.dataset.vac=action;
    b.onclick=()=>{if(current()&&!batch.blocked()&&!leaves.blocked())fn();};
    return b;
  };
  function suspend(){
    serial++;
    screen?.dispose();
    screen=null;
    batch.suspend();
    leaves.suspend();
  }
  function render(content,{edit,permissions}){
    const generation=++serial;
    const active=()=>generation===serial && current();
    let data=null,loading=false,personOpen=false,selected=null;
    const expanded=new Map();
    const root=div('bn-vac');
    const tools=div('vac-tools'),stats=div('vac-stats'),results=div('vac-results');
    const alerts=div('vac-alerts'),personBox=div('vac-person-box'),host=div('vac-batch-host');
    const printHead=div('vac-print-heading');
    const updates=div('vac-message');
    updates.setAttribute('role','status');
    const action=button('batch','Lançar em lote',()=>{
      if(!data?.edit||!edit||profilePending()||leaves.pending())return;
      hidePerson();
      batch.open(host,{members:data.members,year,refresh:text=>{if(active())void load(text);}});
    });
    // Closed details may be omitted by the print renderer. Restore their
    // state as soon as the print dialogue is closed, including cancellation.
    let printing=null;
    function preparePrint(){
      if(!active()||printing||!data)return;
      printing=[...results.querySelectorAll('details:not([open])')];
      for(const group of printing)group.open=true;
    }
    function finishPrint(){
      for(const group of printing||[])group.open=false;
      printing=null;
    }
    const print=button('print','Imprimir',()=>window.print());
    window.addEventListener('beforeprint',preparePrint);
    window.addEventListener('afterprint',finishPrint);
    const toolbar=div('vac-actions',button('back','← Voltar ao painel',back),print,action);
    const chooseMode=value=>{
      if(value!==mode){mode=value;expanded.clear();void load();}
    };
    const ref=button('reference','Ano de referência',()=>chooseMode('reference'));
    const gozo=button('gozo','Ano de gozo',()=>chooseMode('gozo'));
    const pickYear=node('select','');
    pickYear.name='vacationYear';pickYear.setAttribute('aria-label','Ano');
    for(let y=2100;y>=2000;y--)pickYear.add(new Option(String(y),String(y)));
    pickYear.value=year;
    const moveYear=v=>{
      if(+v>=2000 && +v<=2100 && year!==String(v)){
        year=String(v);pickYear.value=year;expanded.clear();void load();
      }
    };
    pickYear.onchange=()=>moveYear(pickYear.value);
    const prev=button('prev','‹',()=>moveYear(+year-1)),next=button('next','›',()=>moveYear(+year+1));
    prev.setAttribute('aria-label','Ano anterior');next.setAttribute('aria-label','Próximo ano');
    const types=div('vac-types',ref,gozo);
    const period=div('vac-period',types,div('vac-year',prev,pickYear,next));
    const find=node('input','');
    Object.assign(find,{type:'search',name:'vacationSearch',placeholder:'Nome de guerra ou RG',autocomplete:'off'});
    find.setAttribute('aria-label',find.placeholder);
    function select(label,options){
      const input=node('select','');
      input.setAttribute('aria-label',label);
      for(const [text,value] of options)input.add(new Option(text,value));
      input.onchange=draw;
      return input;
    }
    const wing=select('Ala',[['Todas as alas',''],...[1,2,3,4].map(n=>['Ala '+n,n]),['Sem ala informada','-']]);
    const status=select('Lançamentos',[['Todos',''],['Com férias','scheduled'],['Sem lançamento','missing']]);
    function check(title){
      const input=node('input','');
      Object.assign(input,{type:'checkbox',checked:true,onchange:draw});
      return {input,label:node('label','',input,title)};
    }
    const officers=check('Oficiais'),ranks=check('Praças'),other=check('Incluir outras referências');
    const filters=div('vac-filters',find,wing,status);
    const toggles=div('vac-checks',officers.label,ranks.label,other.label);
    find.oninput=draw;
    tools.append(period,filters,toggles);
    root.append(toolbar,tools,updates,alerts,personBox,stats,printHead,results,host);
    content.append(root);

    function hidePerson(){
      if(!personOpen)return;
      personOpen=false;
      leaves.suspend();
      personBox.replaceChildren();
    }
    function showPerson(p){
      if(!active()||loading||!data||batch.pending())return;
      if(leaves.pending()&&leaves.pendingRg()!==p.rg)return;
      hidePerson();
      personOpen=true;
      const box=div('pl-host');
      const close=button('close-person','Fechar',()=>{
        hidePerson();selected?.focus();
      });
      personBox.append(div('vac-person-top',node('strong','',p.name+' · RG '+p.rg),close),box);
      leaves.render(box,{rg:p.rg,name:p.name,permissions,vacationYear:year,
        profilePending:profilePending()||!data.edit||!edit,profileBusy:()=>batch.pending(),
        refresh:text=>{if(active()){changed();void load(text);}}});
      personBox.scrollIntoView({block:'start'});
      close.focus({preventScroll:true});
    }
    function rowFor(person,item){
      const otherYear=item && item.referenceYear!==year;
      const row=div('vac-row'+(otherYear?' vac-other':''));
      const who=div('vac-who',node('strong','',person.name),
        node('small','','RG '+person.rg+(person.wing?' · '+wingLabel(person):' · Ala não informada')));
      row.append(who);
      if(item){
        const dates=date(item.startDate)+' a '+date(item.lastDate);
        row.append(div('vac-dates',node('span','',dates),node('small','','Retorno em '+date(item.returnDate))),
          div('vac-labels',node('span','','Ref. '+item.referenceYear),node('span','',count(item.days,'dia','dias'))));
      }else row.append(div('vac-dates','Sem lançamento'));
      const canEdit=data.edit&&edit&&!profilePending();
      if(canEdit||leaves.pendingRg()===person.rg){
        const open=button('person',leaves.pendingRg()===person.rg?'Conferir':item?'Ver férias':'Lançar férias',()=>{
          selected=open;showPerson(person);
        });
        open.disabled=batch.pending()||(leaves.pending()&&leaves.pendingRg()!==person.rg);
        open.setAttribute('aria-label',open.textContent+' de '+person.name);
        row.append(open);
      }
      return row;
    }

    function draw(){
      if(!data||!active())return;
      const filters={search:find.value,officers:officers.input.checked,ranks:ranks.input.checked,
        wing:wing.value,status:status.value,includeOther:other.input.checked};
      const {planned,missing,periods,groups}=vacationGroups(data,filters);
      const measure=(value,label)=>div('',node('strong','',String(value)),node('span','',label));
      stats.replaceChildren(measure(planned,'Com férias'),measure(periods,'Períodos'),measure(missing,'Sem lançamento'));
      const title=(mode==='gozo'?'Ano de gozo':'Ano de referência')+' · '+year;
      const limits=[wing.value?wing.selectedOptions[0].text:'',status.value?status.selectedOptions[0].text:'',
        !filters.officers?'Praças':!filters.ranks?'Oficiais':'',find.value.trim(),
        mode==='gozo'&&!filters.includeOther?'Somente referência '+year:''].filter(Boolean);
      printHead.replaceChildren(node('strong','','BravoNexo · 1º GBM · Planejamento de férias'),
        node('span','',[title,...limits].join(' · ')));
      results.replaceChildren();
      print.disabled=!groups.length;
      if(!groups.length)results.append(node('p','empty',!filters.ranks&&!filters.officers?
        'Marque Oficiais ou Praças para ver a relação.':'Nenhum militar encontrado com esses filtros.'));
      let index=0;
      for(const [key,rows] of groups){
        const total=new Set(rows.map(row=>row.person.rg)).size;
        const heading=node('summary','',node('strong','',monthTitle(key)),node('span','',count(total,'militar','militares')));
        const section=node('details','vac-group',heading);
        section.open=!!filters.search.trim()||(expanded.get(key)??index===0);
        section.ontoggle=()=>{if(!printing&&section.isConnected&&!find.value.trim())expanded.set(key,section.open);};
        for(const {person,item} of rows)section.append(rowFor(person,item));
        index++;
        results.append(section);
      }
      results.classList.toggle('vac-dense',periods+missing>90);
    }
    const selectors=[prev,pickYear,next,ref,gozo];
    function controls(){
      for(const el of selectors)el.disabled=loading;
      prev.disabled=loading||year==='2000';next.disabled=loading||year==='2100';
      ref.setAttribute('aria-pressed',String(mode==='reference'));
      gozo.setAttribute('aria-pressed',String(mode==='gozo'));
      other.label.hidden=mode!=='gozo';
      action.hidden=!edit||!data?.edit;
      action.disabled=loading||profilePending()||leaves.pending();
      action.textContent=batch.pending()?'Conferir lote':batch.dirty()?'Retomar lote':'Lançar em lote';
      print.disabled=!data;
      for(const el of [find,wing,status,ranks.input,officers.input,other.input])el.disabled=!data;
      root.setAttribute('aria-busy',String(loading));
    }

    async function load(notice=''){
      if(!active()||loading||leaves.blocked()||(leaves.dirty()&&!leaves.pending())||batch.blocked())return;
      hidePerson();
      loading=true;
      data=null;
      results.replaceChildren();stats.replaceChildren();alerts.replaceChildren();printHead.replaceChildren();
      controls();
      updates.textContent=[notice,'Consultando férias de '+year+'…'].filter(Boolean).join(' ');
      try{
        const answer=await command('vacation-year',{year,mode});
        if(!active())return;
        if(answer?.year!==year||answer.mode!==mode||
          ![answer.members,answer.items,answer.missingRGs,answer.warnings].every(Array.isArray))throw Error();
        data=answer;
        updates.textContent=notice;
        for(const text of data.warnings)alerts.append(node('p','',text));
        if(leaves.pending())alerts.append(node('p','','Confira a tentativa individual em Afastamentos antes de lançar outras férias.'));
        if(profilePending())alerts.append(node('p','','Confira o cadastro pendente em Efetivo antes de lançar férias.'));
        if(data.edit&&edit&&batch.pending())alerts.append(node('p','','Há um lote aguardando confirmação. Use Conferir lote.'));
      }catch(error){
        if(!active())return;
        const denied=error.code==='MODULE_DENIED';
        updates.textContent=[notice,denied?'A consulta de férias não está liberada para seu perfil.':
          'Não foi possível consultar as férias deste ano.'].filter(Boolean).join(' ');
        if(!denied)alerts.append(button('retry','Tentar novamente',()=>load(notice)));
      }finally{
        if(active()){loading=false;controls();draw();}
      }
    }
    screen={load,closed(){
      if(active()&&data){controls();draw();}
    },dispose(){
      window.removeEventListener('beforeprint',preparePrint);
      window.removeEventListener('afterprint',finishPrint);
    }};
    void load();
  }
  return {render,suspend,blocked:()=>batch.blocked(),dirty:()=>batch.dirty(),pending:()=>batch.pending(),
    refresh:()=>{if(!screen)return false;void screen.load();return true;},
    reset(){suspend();batch.reset();}};
}
