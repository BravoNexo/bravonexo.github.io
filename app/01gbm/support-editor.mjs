// Build small patches against the revision that the user actually reviewed.
// Untouched assignments, including historical ones, are never sent back.
const roleNames={chefe:'Chefe',auxiliar:'Auxiliar',condutor:'Condutor'};
const short=date=>date.slice(8)+'/'+date.slice(5,7);
const sortDates=dates=>[...dates].sort();
const describe=dates=>dates.length?sortDates(dates).map(short).join(' e '):'Sem serviço';
const original=slot=>slot.status==='not_required'?'not_required':slot.rg;
const slotLabel=(day,slot,value)=>{
  if(value==='not_required')return 'Sem previsão';
  if(!value)return 'Vago';
  return day.candidates.find(c=>c.rg===value)?.name || slot.name || 'Registro anterior';
};
const normalized=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();

// Count the calendar dates cleared by Central. Saved services do not reduce
// the monthly allowance. The server validates a fresh snapshot before saving.
export function expedienteQuota(member,dates,checked){
  if(checked!==true || !Array.isArray(member.blocked) ||
     member.blocked.some(d=>!dates.includes(d)))return {available:null,limit:0};
  const available=dates.length-new Set(member.blocked).size;
  return {available,limit:available>=25?2:available>=15?1:0};
}

function validChoices(member,selected,dates,limit){
  if(selected.length>2 || new Set(selected).size!==selected.length ||
     selected.some(d=>!dates.includes(d)))return false;
  // Keep existing choices visible and allow removal even if an absence or
  // reassignment later makes the remaining service exceed today's limit.
  const additions=selected.filter(d=>!member.dates.includes(d));
  return !additions.length || (selected.length<=limit && !additions.some(d=>member.blocked.includes(d)));
}

// Count the effective slots once per change. An edit replaces the saved slot,
// including when the draft explicitly empties it or marks it not required.
export function oncallCounts(editor,draft){
  const counts=new Map();
  for(const day of editor.days)for(const slot of day.slots){
    const rg=draft.slots(day,slot);
    if(rg && rg!=='not_required')counts.set(rg,(counts.get(rg)||0)+1);
  }
  return counts;
}

// Stable sort keeps the Central's seniority order for equal totals.
export function oncallQueue(roster,counts,query=''){
  const words=normalized(query).trim().split(/\s+/).filter(Boolean);
  const queue=[];
  for(const person of roster){
    if(words.length){
      const key=normalized(person.name+' '+person.rg);
      if(!words.every(word=>key.includes(word)))continue;
    }
    queue.push({...person,count:counts.get(person.rg)||0});
  }
  return queue.sort((a,b)=>a.count-b.count);
}

export function createScheduleDraft(view,editor,dates){
  const changes=new Map();
  const items=()=>Array.from(changes.values());
  const oncall=view==='oncall';
  const slots=(day,slot)=>changes.get(day.date+'|'+slot.role)?.value??original(slot);
  const currentDates=m=>changes.get(m.rg)?.patch.dates??m.dates;
  function setDates(member,selected){
    const datesNext=sortDates(selected);
    if(oncall || !editor.members.includes(member) ||
       !validChoices(member,datesNext,dates,expedienteQuota(member,dates,editor.availabilityChecked).limit))return false;
    if(datesNext.join()===sortDates(member.dates).join())changes.delete(member.rg);
    else changes.set(member.rg,{title:member.name+' · RG '+member.rg,from:describe(member.dates),
      to:describe(datesNext),patch:{rg:member.rg,dates:datesNext}});
    return true;
  }
  function setSlot(day,slot,value){
    if(!oncall || !Object.hasOwn(roleNames,slot.role) || !dates.includes(day.date))return false;
    const key=day.date+'|'+slot.role;
    if(value===original(slot)){changes.delete(key);return true;}
    if(value && value!=='not_required' && !day.candidates.some(c=>c.rg===value))return false;
    const patch={date:day.date,role:slot.role,rg:value==='not_required'?'':value};
    if(value==='not_required')patch.status=value;
    changes.set(key,{value,title:short(day.date)+' · '+roleNames[slot.role],
      from:slotLabel(day,slot,original(slot)),to:slotLabel(day,slot,value),patch});
    return true;
  }
  function error(){
    if(!oncall)return changes.size>500?'Altere até 500 militares de cada vez.':'';
    const touched=new Set(items().map(c=>c.patch.date));
    for(const day of editor.days){
      if(!touched.has(day.date))continue;
      const rgs=day.slots.map(s=>slots(day,s)).filter(v=>v && v!=='not_required');
      if(new Set(rgs).size!==rgs.length)return 'Em '+short(day.date)+', selecione um militar diferente para cada função.';
    }
    return '';
  }
  return {items,error,currentDates,slots,setDates,setSlot,dirty:()=>changes.size>0};
}

export function renderScheduleEditor(container,view,editor,{node,div,button,dates,today,monthLabel,close,save,exportTools,exportState}){
  const oncall=view==='oncall';
  const draft=createScheduleDraft(view,editor,dates);
  const controls=div('bn-support-fields');
  const info=node('p','bn-support-help',oncall?
    'As opções de cada função respeitam a ala e a disponibilidade do dia. A contagem já inclui o rascunho.':
    'Com 15 a 24 dias disponíveis no Expediente, escolha um serviço de 24h. A partir de 25 dias, escolha até dois. Com menos de 15 dias, só é possível retirar marcações. Para retirar, selecione “Sem data”.');
  const warn=node('p','bn-support-flag');
  warn.setAttribute('role','alert');
  const cancel=button('Cancelar edição','Cancelar',close);
  const review=button('Revisar alterações','Revisar alterações',()=>showReview(true));
  const back=button('Voltar à edição','Voltar à edição',()=>showReview(false));
  const confirm=button('Salvar alterações','Salvar alterações',()=>{
    if(!reviewing || draft.error() || !draft.dirty())return;
    save(draft.items().map(i=>i.patch));
  });
  review.className=confirm.className='bn-support-primary';
  const footer=div('bn-support-actions',cancel,review,back,confirm);
  if(oncall && exportTools)footer.prepend(exportTools);
  const details=div('bn-support-review');
  const form=div('bn-support-form',info,controls);
  const header=node('h3','');
  const wrap=div('bn-support-edit',header,form,details,warn,footer);
  container.replaceChildren(wrap);
  let reviewing=false;
  function update(){
    const n=draft.items().length;
    warn.textContent=draft.error();
    warn.hidden=!warn.textContent;
    review.disabled=!n || !warn.hidden;
    if(oncall)exportState?.(!warn.hidden);
    review.textContent=n?'Revisar alterações ('+n+')':'Revisar alterações';
  }
  function showReview(show){
    if(show && (!draft.dirty()||draft.error()))return;
    reviewing=show;
    form.hidden=cancel.hidden=review.hidden=show;
    details.hidden=back.hidden=confirm.hidden=!show;
    header.textContent=show?'Confira antes de salvar':oncall?'Editar sobreavisos':'Editar expediente';
    details.replaceChildren();
    if(show)for(const {title,from,to} of draft.items()){
      details.append(div('bn-support-diff',node('strong','',title),node('span','','Antes · '+from),node('b','','Agora · '+to)));
    }
    update();
    if(wrap.isConnected)wrap.scrollIntoView({block:'nearest'});
  }
  function makeSelect(label){
    const select=node('select','');
    select.setAttribute('aria-label',label);
    return select;
  }
  function option(select,value,text,disabled=false){
    const item=node('option','',text);
    item.value=value;
    item.disabled=disabled;
    select.append(item);
  }
  function expediente(){
    const search=node('input','');
    search.type='search';search.autocomplete='off';
    search.placeholder='Buscar por nome, RG ou setor';
    search.setAttribute('aria-label',search.placeholder);
    const rows=div('bn-support-members');
    if(!editor.availabilityChecked)info.textContent='Disponibilidade não confirmada. Você pode retirar datas já marcadas. Atualize antes de incluir novas datas.';
    function draw(){
      rows.replaceChildren();
      const words=normalized(search.value).trim().split(/\s+/);
      for(const member of editor.members){
        const key=normalized([member.name,member.rg,member.role].join(' '));
        if(!words.every(w=>key.includes(w)))continue;
        const {available,limit}=expedienteQuota(member,dates,editor.availabilityChecked);
        if(!limit && !member.dates.length)continue;
        const legend=div('bn-support-legend',node('strong','',member.name),
          node('small','',member.role+' · RG '+member.rg));
        const card=div('bn-support-member',legend);
        const pick=[1,2].map(i=>makeSelect(i+'º serviço de '+member.name+' · RG '+member.rg));
        const blocked=d=>available===null || member.blocked.includes(d);
        const summary=available===null?'Disponibilidade não confirmada':
          available+(available===1?' dia disponível':' dias disponíveis')+' · '+
          (limit===0?'Sem novas escolhas':limit===1?'1 serviço':'Até 2 serviços');
        const issue=node('small','bn-support-flag');
        issue.setAttribute('role','status');
        const undo=button('Desfazer alterações de '+member.name+' · RG '+member.rg,'Desfazer',()=>{
          draft.setDates(member,member.dates);
          updateMember();
        });
        undo.className='bn-exp-undo';
        legend.append(node('small','bn-exp-limit',summary),issue,undo);
        function updateMember(){
          const chosen=draft.currentDates(member);
          issue.textContent=chosen.length>limit && available!==null?'Marcações acima do limite. Revise os serviços salvos.':
            chosen.some(blocked)?'Confira a disponibilidade na data já marcada.':'';
          issue.hidden=!issue.textContent;
          undo.hidden=chosen===member.dates;
          card.classList.toggle('is-modified',!undo.hidden);
          pick.forEach((select,i)=>{
            select.value=chosen[i]||'';
            select.disabled=i>=limit && !chosen[i];
            for(const opt of select.options){
              opt.disabled=!!opt.value && !validChoices(member,[opt.value,chosen[1-i]].filter(Boolean),dates,limit);
            }
          });
          update();
        }
        pick.forEach((select,i)=>{
          option(select,'','Sem data');
          for(const date of dates)option(select,date,short(date)+(blocked(date)?' · indisponível':''));
          select.onchange=()=>{
            draft.setDates(member,pick.map(s=>s.value).filter(Boolean));
            updateMember();
          };
          card.append(node('label','',node('span','',(i+1)+'º serviço'),select));
        });
        updateMember();
        rows.append(card);
      }
      if(!rows.childElementCount)rows.append(node('p','bn-support-help',search.value.trim()?
        'Nenhum militar encontrado.':'Nenhum militar disponível para escolha ou com serviço marcado neste mês.'));
    }
    search.oninput=draw;
    controls.append(search,rows);
    draw();
  }
  function sobreavisos(){
    wrap.classList.add('bn-oncall-edit');
    const month=div('bn-oncall-month');
    const monthTitle=node('span','bn-oncall-period',monthLabel);
    const full=button('Mês inteiro','Mês inteiro',()=>setView(true));
    const single=button('Por dia','Por dia',()=>setView(false));
    const modes=div('bn-oncall-tabs bn-oncall-modes',full,single);
    const bar=div('bn-oncall-bar',header,monthTitle,modes);
    wrap.prepend(bar);
    function setView(monthly){
      wrap.classList.toggle('is-month',monthly);
      full.setAttribute('aria-pressed',String(monthly));
      single.setAttribute('aria-pressed',String(!monthly));
    }
    setView(true);
    const picker=makeSelect('Dia do sobreaviso');
    const step=(offset)=>{picker.selectedIndex+=offset;draw();};
    const prev=button('Dia anterior','‹',()=>step(-1));
    const next=button('Próximo dia','›',()=>step(1));
    const assignments=div('bn-support-slots');
    for(const day of editor.days)option(picker,day.date,short(day.date)+' · Ala '+day.wing);
    const currentDate=today();
    if(dates.includes(currentDate))picker.value=currentDate;
    const changed=node('small','bn-support-help');
    const hasRoster=Array.isArray(editor.roster);
    let dayOnly=!hasRoster, counts;
    const search=node('input','');
    search.type='search';
    search.autocomplete='off';
    search.placeholder='Buscar por nome ou RG';
    search.setAttribute('aria-label','Buscar na fila por nome ou RG');
    const size=node('span','bn-oncall-size');
    size.setAttribute('role','status');
    const queue=node('ol','bn-oncall-list');
    queue.setAttribute('aria-label','Sobreavisos por militar no mês');
    const empty=node('p','bn-support-help');
    const all=button('Todos do mês','Todos do mês',()=>{dayOnly=false;drawQueue(true);});
    const eligible=button('Ala do dia','Ala do dia',()=>{dayOnly=true;drawQueue(true);});
    const tabs=div('bn-oncall-tabs',all,eligible);
    tabs.hidden=!hasRoster;
    const panel=node('section','bn-oncall-queue',
      div('bn-oncall-title',node('h4','','Fila do mês'),size),tabs,search,
      node('p','bn-oncall-hint','Menos sobreavisos primeiro. Em caso de empate, o mais moderno.'),
      queue,empty);
    function drawQueue(reset=false){
      const scroll=reset||dayOnly?0:queue.scrollTop;
      const day=editor.days[picker.selectedIndex];
      const roster=dayOnly?day.candidates:editor.roster;
      const people=oncallQueue(roster,counts,search.value);
      all.setAttribute('aria-pressed',String(!dayOnly));
      eligible.setAttribute('aria-pressed',String(dayOnly));
      eligible.textContent='Ala '+day.wing+' · '+short(day.date);
      size.textContent=people.length+(people.length===1?' militar':' militares');
      const assigned=new Map();
      for(const slot of day.slots){
        const rg=draft.slots(day,slot);
        if(rg && rg!=='not_required')assigned.set(rg,roleNames[slot.role]);
      }
      const rows=document.createDocumentFragment();
      for(const person of people){
        const {name,rg,count}=person;
        const detail=node('small','','RG '+rg+' · Ala '+(dayOnly?day.wing:person.wing));
        if(assigned.has(rg))detail.append(node('b','',' · '+assigned.get(rg)+' em '+short(day.date)));
        const total=node('span','bn-oncall-total',String(count));
        const number=div('bn-oncall-number',total,node('small','',count===1?'serviço':'serviços'));
        const row=node('li',count===0?'is-zero':'',div('bn-oncall-name',node('strong','',name),detail),number);
        row.dataset.rg=rg;
        rows.append(row);
      }
      queue.replaceChildren(rows);
      queue.scrollTop=scroll;
      queue.hidden=!people.length;
      empty.hidden=!!people.length;
      empty.textContent=search.value.trim()?'Nenhum militar encontrado.':
        dayOnly?'Nenhum militar disponível nesta data e ala.':'Nenhum militar na fila deste mês.';
    }
    search.oninput=()=>drawQueue(true);
    const fields=[],rows=[];
    function fill(day,cells){
      // Both layouts edit the same draft and keep the same dated candidates.
      const candidates=oncallQueue(day.candidates,counts);
      for(const {slot,select,field,caption} of cells){
        const value=draft.slots(day,slot);
        select.replaceChildren();
        option(select,'','Vago');
        option(select,'not_required','Sem previsão');
        if(slot.rg && !day.candidates.some(p=>p.rg===slot.rg))
          option(select,slot.rg,(slot.name||'Registro anterior')+' · revisar');
        for(const p of candidates)option(select,p.rg,p.count+'× · '+p.name+' · '+p.rg);
        select.value=value;
        field.classList.toggle('is-modified',value!==original(slot));
        if(caption){
          caption.textContent=slotLabel(day,slot,value);
          field.classList.toggle('is-empty',!value);
          field.classList.toggle('is-omitted',value==='not_required');
          field.classList.toggle('is-historical',!!value && value!=='not_required' && !candidates.some(p=>p.rg===value));
          select.title=select.getAttribute('aria-label')+' · '+select.selectedOptions[0].textContent;
        }
      }
    }
    function updateDay(day){
      fill(day,fields);
      for(const item of rows)item.tr.classList.toggle('is-active',item.day===day);
      drawQueue();
      const count=day.slots.filter(s=>draft.slots(day,s)!==original(s)).length;
      changed.textContent=count?'Alterações neste dia · '+count:'';
      picker.selectedOptions[0].textContent=short(day.date)+' · Ala '+day.wing+(count?' *':'');
      update();
    }
    function choose(day,slot,value){
      const previous=draft.slots(day,slot);
      draft.setSlot(day,slot,value);
      counts=oncallCounts(editor,draft);
      // Only affected rosters need their options sorted again.
      for(const item of rows){
        if(item.day===day || item.day.candidates.some(p=>p.rg===value || p.rg===previous))
          fill(item.day,item.cells);
      }
      if(picker.value!==day.date){picker.value=day.date;draw();}
      else updateDay(day);
    }
    function buildMonth(){
      if(rows.length)return;
      const split=Math.ceil(editor.days.length/2);
      const week=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
      for(const part of [editor.days.slice(0,split),editor.days.slice(split)]){
        const headings=node('tr','');
        for(const title of ['Dia','Ala',...Object.values(roleNames)]){
          const th=node('th','',title);
          th.scope='col';
          headings.append(th);
        }
        const body=node('tbody','');
        const table=node('table','',node('thead','',headings),body);
        table.setAttribute('aria-label','Sobreavisos de '+short(part[0].date)+' a '+short(part.at(-1).date));
        for(const day of part){
          const weekday=new Date(day.date+'T12:00:00Z').getUTCDay();
          const focusDay=()=>{
            if(picker.value!==day.date){picker.value=day.date;draw();}
          };
          const date=button('Selecionar '+short(day.date)+' · Ala '+day.wing,day.date.slice(-2),focusDay);
          date.append(node('small','',week[weekday]));
          if(day.date===currentDate)date.setAttribute('aria-current','date');
          const wing=node('span','bn-oncall-wing',String(day.wing));
          wing.dataset.wing=day.wing;
          const rowHead=node('th','',date);
          rowHead.scope='row';
          const tr=node('tr',weekday===0||weekday===6?'is-weekend':'',rowHead,node('td','',wing));
          tr.classList.toggle('is-active',day.date===picker.value);
          const cells=[];
          for(const slot of day.slots){
            const select=makeSelect(roleNames[slot.role]+' em '+short(day.date));
            const caption=node('span','');
            caption.setAttribute('aria-hidden','true');
            const field=node('td','bn-oncall-cell',caption,select);
            select.onfocus=focusDay;
            select.onchange=()=>choose(day,slot,select.value);
            cells.push({slot,select,field,caption});
            tr.append(field);
          }
          rows.push({day,tr,cells});
          fill(day,cells);
          body.append(tr);
        }
        month.append(div('bn-oncall-half',table));
      }
    }
    function draw(){
      const day=editor.days[picker.selectedIndex];
      prev.disabled=picker.selectedIndex===0;
      next.disabled=picker.selectedIndex===editor.days.length-1;
      assignments.replaceChildren();
      fields.length=0;
      for(const slot of day.slots){
        const label=roleNames[slot.role],select=makeSelect(label);
        const field=node('label','',node('span','',label),select);
        select.onchange=()=>choose(day,slot,select.value);
        fields.push({slot,select,field});
        assignments.append(field);
      }
      updateDay(day);
    }
    picker.onchange=draw;
    controls.classList.add('bn-oncall-layout');
    controls.append(month,div('bn-oncall-day',div('bn-support-nav',prev,picker,next),assignments,changed,warn),panel);
    counts=oncallCounts(editor,draft);
    draw();
    // Phones never need to build a second set of selectors. Build once if
    // the window later grows enough to display the whole month.
    if(month.clientWidth)buildMonth();
    else {
      const observer=new ResizeObserver(()=>{
        if(!month.clientWidth)return;
        observer.disconnect();
        buildMonth();
      });
      observer.observe(month);
    }
  }
  if(oncall)sobreavisos();else expediente();
  showReview(false);
  return {dirty:draft.dirty,slots:draft.slots,error:draft.error,back:()=>reviewing?showReview(false):close()};
}
