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

export function createScheduleDraft(view,editor,dates){
  const changes=new Map();
  const items=()=>Array.from(changes.values());
  const oncall=view==='oncall';
  const slots=(day,slot)=>changes.get(day.date+'|'+slot.role)?.value??original(slot);
  const currentDates=m=>changes.get(m.rg)?.patch.dates??m.dates;
  function setDates(member,selected){
    const datesNext=sortDates(selected);
    if(oncall || datesNext.length>2 || new Set(datesNext).size!==datesNext.length ||
      datesNext.some(d=>!dates.includes(d) || (!member.dates.includes(d) &&
        (!editor.availabilityChecked || member.blocked.includes(d)))))return false;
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

export function renderScheduleEditor(container,view,editor,{node,div,button,dates,today,close,save}){
  const oncall=view==='oncall';
  const draft=createScheduleDraft(view,editor,dates);
  const controls=div('bn-support-fields');
  const info=node('p','bn-support-help',oncall?
    'Escolha um dia e defina as funções. A lista considera a ala e a disponibilidade nessa data.':
    'Escolha até dois dias de serviço de 24h por militar. Selecione “Sem data” para retirar uma marcação.');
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
        const legend=div('bn-support-legend',node('strong','',member.name),
          node('small','',member.role+' · RG '+member.rg));
        const card=div('bn-support-member',legend);
        const pick=[1,2].map(i=>makeSelect(i+'º serviço de '+member.name+' · RG '+member.rg));
        const blocked=d=>member.blocked.includes(d)||!editor.availabilityChecked;
        const issue=node('small','bn-support-flag','Confira a disponibilidade na data já marcada.');
        legend.append(issue);
        function updateMember(){
          const chosen=draft.currentDates(member);
          issue.hidden=!chosen.some(blocked);
          card.classList.toggle('is-modified',chosen!==member.dates);
          pick.forEach((select,i)=>{
            select.value=chosen[i]||'';
            for(const opt of select.options){
              opt.disabled=!!opt.value && (opt.value===chosen[1-i] ||
                (blocked(opt.value) && !member.dates.includes(opt.value)));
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
      if(!rows.childElementCount)rows.append(node('p','bn-support-help','Nenhum militar encontrado.'));
    }
    search.oninput=draw;
    controls.append(search,rows);
    draw();
  }
  function sobreavisos(){
    const picker=makeSelect('Dia do sobreaviso');
    const step=(offset)=>{picker.selectedIndex+=offset;draw();};
    const prev=button('Dia anterior','‹',()=>step(-1));
    const next=button('Próximo dia','›',()=>step(1));
    const assignments=div('bn-support-slots');
    for(const day of editor.days)option(picker,day.date,short(day.date)+' · Ala '+day.wing);
    if(dates.includes(today()))picker.value=today();
    const changed=node('small','bn-support-help');
    function updateDay(day){
      const count=day.slots.filter(s=>draft.slots(day,s)!==original(s)).length;
      changed.textContent=count?'Alterações neste dia · '+count:'';
      picker.selectedOptions[0].textContent=short(day.date)+' · Ala '+day.wing+(count?' *':'');
      update();
    }
    function draw(){
      const day=editor.days[picker.selectedIndex];
      prev.disabled=picker.selectedIndex===0;
      next.disabled=picker.selectedIndex===editor.days.length-1;
      assignments.replaceChildren();
      for(const slot of day.slots){
        const label=roleNames[slot.role],select=makeSelect(label);
        option(select,'','Vago');
        option(select,'not_required','Sem previsão');
        if(slot.rg && !day.candidates.some(p=>p.rg===slot.rg))
          option(select,slot.rg,(slot.name||'Registro anterior')+' · revisar');
        for(const p of day.candidates)option(select,p.rg,p.name+' · '+p.rg);
        select.value=draft.slots(day,slot);
        const field=node('label','',node('span','',label),select);
        function mark(){field.classList.toggle('is-modified',select.value!==original(slot));}
        select.onchange=()=>{draft.setSlot(day,slot,select.value);mark();updateDay(day);};
        mark();
        assignments.append(field);
      }
      updateDay(day);
    }
    picker.onchange=draw;
    controls.append(div('bn-support-nav',prev,picker,next),assignments,changed);
    draw();
  }
  if(oncall)sobreavisos();else expediente();
  showReview(false);
  return {dirty:draft.dirty,back:()=>reviewing?showReview(false):close()};
}
