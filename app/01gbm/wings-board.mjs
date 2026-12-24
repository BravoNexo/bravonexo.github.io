// The board receives an already authorized model. All slots, totals and movement
// permissions come from that snapshot, including during a local draft.
const ranks=[['subten','SUBTEN'],['sgt','SGT'],['cb','CB'],['sd','SD']];
const mainGroup=id=>/^[1-4]$/.test(id)||id==='office';
const count=(n,singular,plural)=>n+' '+(n===1?singular:plural);
const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const nameOf=p=>p?.displayName||[p?.rankShort,p?.warName].filter(Boolean).join(' ');
const nameFor=slot=>nameOf(slot.person)||(slot.kind==='pool'?'Sem função':'Vago');
const dateLabel=date=>/^\d{4}-\d\d-\d\d$/.test(date)?date.split('-').reverse().join('/'):date;
function el(tag,css,...contents){
  const n=document.createElement(tag);
  if(css)n.className=css;
  n.append(...contents);
  return n;
}
const div=(css,...contents)=>el('div',css,...contents);
const span=(css,value)=>el('span',css,value);
function button(css,text,action){
  const n=el('button',css,text);
  n.type='button';
  n.onclick=action;
  return n;
}
function groupTitle(group){
  const {totals:t,id,label}=group;
  const title=el('h3','wb-title',label);
  const box=div('wb-head',title);
  if(group.serviceDays?.length){
    const days=group.serviceDays.map(day=>String(day).padStart(2,'0')).join(' · ');
    box.append(div('wb-days',el('strong','','Dias de serviço'),span('',days)));
  }
  if(mainGroup(id)){
    const list=el('dl','wb-ranks');
    for(const [key,abbr] of ranks){
      list.append(div('',el('dt','',abbr),el('dd','',String(t[key]))));
    }
    box.append(list,div('wb-strength',span('', 'Praças disponíveis'),el('strong','',String(t.total))));
  }
  const total=count(t.occupied,'militar','militares');
  const vacancies=t.vacant && id!=='pool' && id!=='away'?count(t.vacant,'vaga','vagas'):'';
  box.append(div('wb-total',total,...(vacancies?[span('wb-vacancies',vacancies)]:[])));
  return box;
}
function slotRow(slot,group,options){
  const {editable,planning,selected,onSelect,onRelocate,onReturn,onExternal}=options;
  const {person,role,section,key}=slot;
  const name=nameFor(slot);
  const label=[group.label,section,role,name,person?.rg,slot.note].filter(Boolean).join(' · ');
  const row=div('wb-slot');
  const canMove=editable && slot.movable && typeof onSelect==='function';
  const content=el('span','wb-content');
  if(role && role!==section && role!==group.label && role!=='Afastado' && (person || canMove || slot.kind==='wing')){
    content.append(span('wb-role',role));
  }
  content.append(el('strong','wb-name',name));
  if(person){
    const registration=person.registration||person.rg;
    const info=[];
    if(registration)info.push(String(registration).includes('/')?registration:'RG '+registration);
    if(person.dbm)info.push('DBM 1/1');
    if(group.id==='away'&&/^(?:\d\d\/\d\d\/\d{4}|\d{4}-\d\d-\d\d)$/.test(person.returnDate))
      info.push('Retorno em '+dateLabel(person.returnDate));
    if(group.id==='pool' && /^[1-4]$/.test(person.originWing)){
      row.dataset.origin=String(person.originWing);
      info.push('Origem na Ala '+person.originWing);
    }
    if(info.length)content.append(span('wb-registration',info.join(' · ')));
    if(slot.kind==='away' && /^\d\d\/\d\d\/\d{4}$/.test(dateLabel(person.returnDate))){
      content.append(span('wb-registration','Retorno em '+dateLabel(person.returnDate)));
    }
  }else row.classList.add('wb-empty');
  if(slot.note)content.append(span('wb-note',slot.note));
  if(canMove){
    const select=button('wb-pick',content,()=>{
      row.closest('.wb-board').dataset.active=group.id;
      onSelect(key,slot);
    });
    select.dataset.wingSlot=key;
    select.setAttribute('aria-label',label);
    select.setAttribute('aria-pressed',String(key===selected));
    if(key===selected)select.append(span('wb-check','✓'));
    row.append(select);
  }else row.append(content);

  function action(text,kind,fn){
    const act=button('wb-action',text,()=>fn(key,slot));
    act.dataset[kind]=key;
    act.setAttribute('aria-label',text+' · '+label);
    row.append(act);
  }
  if(editable && !planning && slot.canRelocate && onRelocate)
    action(slot.currentTarget==='sem-ala'?'Definir vínculo':'Alterar vínculo','wingRelocate',onRelocate);
  if(editable && !planning && slot.canReturn && onReturn)
    action('Voltar ao 1º GBM','wingReturn',onReturn);
  if(editable && !planning && slot.canExternal && onExternal)
    action('Auxiliar externo','wingExternal',onExternal);
  return row;
}

function renderColumn(group,options){
  const column=el('section','wb-column',groupTitle(group));
  column.dataset.wingGroup=group.id;
  const sections=[];
  let current;
  for(const slot of group.slots){
    if(slot.synthetic && (!options.editable || !slot.movable))continue;
    if(!current || current.name!==slot.section){
      current={name:slot.section,element:div('wb-section'),rows:[]};
      if(slot.section)current.element.append(el('h4','wb-section-title',slot.section));
      sections.push(current);
      column.append(current.element);
    }
    const row=slotRow(slot,group,options);
    const p=slot.person;
    const index=[group.label,slot.section,slot.role,nameFor(slot),p?.rg,p?.registration,p?.warName]
      .map(fold).join(' ');
    current.rows.push({row,index});
    current.element.append(row);
  }
  if(!sections.length)column.append(el('p','wb-none','Nenhum militar neste grupo.'));
  return {column,filter(term){
    let total=0;
    for(const part of sections){
      let n=0;
      for(const {row,index} of part.rows){
        row.hidden=!!term && !index.includes(term);
        if(!row.hidden)n++;
      }
      part.element.hidden=!n;
      total+=n;
    }
    column.hidden=!!term && !total;
    return total;
  }};
}

// Keep mobile navigation local to this mounted map. A search always covers
// all groups and changes neither the totals nor the set of printable records.
export function renderWingBoard(host,groups,options={}){
  const previous=host.querySelector('.wb-board')?.dataset.active;
  const active=groups.find(g=>g.id===previous)?.id||groups[0]?.id;
  const root=div('wb-board');
  const tabs=div('wb-tabs');
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label','Grupos do mapa');
  const query=el('input','');
  query.type='search';
  query.name='wingSearch';
  query.autocomplete='off';
  query.maxLength=90;
  query.placeholder='Nome, RG, função ou viatura';
  query.setAttribute('aria-label','Buscar no mapa inteiro');
  const reset=button('wb-clear','Limpar',()=>{query.value='';filter();query.focus();});
  const status=el('p','wb-search-status');
  status.setAttribute('role','status');
  const grid=div('wb-columns');
  const entries=groups.map(group=>{
    const id=group.id;
    const entry=renderColumn(group,options);
    const tab=button('wb-tab',id==='ceded'?'Cedidos':group.label,()=>{
      query.value='';
      filter();
      activate(id);
      if(window.matchMedia('(max-width: 979px)').matches){
        if(root.getBoundingClientRect().top<50)root.scrollIntoView({block:'start'});
      }else{
        entry.column.scrollIntoView({block:'start'});
        entry.column.focus({preventScroll:true});
      }
    });
    entry.column.tabIndex=-1;
    tab.setAttribute('aria-label',group.label);
    tab.dataset.wingTab=id;
    tabs.append(tab);
    grid.append(entry.column);
    return {...entry,id,tab};
  });
  function activate(id){
    root.dataset.active=id;
    for(const entry of entries){
      entry.tab.setAttribute('aria-pressed',String(entry.id===id));
      entry.column.classList.toggle('wb-active',entry.id===id);
    }
  }
  function filter(){
    const term=fold(query.value);
    const hits=entries.reduce((total,e)=>total+e.filter(term),0);
    root.classList.toggle('wb-searching',!!term);
    reset.hidden=!query.value;
    status.hidden=!term;
    status.textContent=term?(hits?count(hits,'resultado','resultados')+' no mapa inteiro.':'Nenhum resultado. Tente outro nome, RG ou função.'):'';
  }
  query.oninput=filter;
  reset.hidden=status.hidden=true;
  activate(active);
  root.append(div('wb-controls',div('wb-search',query,reset),tabs),status,grid);
  host.replaceChildren(root);
}

// Print the complete authorized snapshot, never the currently filtered DOM.
// Omit personal identifiers, operational actions and medical details.
function paperGroup(group){
  const column=el('section','wb-paper-column',groupTitle(group));
  const main=mainGroup(group.id);
  column.dataset.wingGroup=group.id;
  let section;
  let hasRows=false;
  for(const slot of group.slots){
    if(!slot.person && slot.kind!=='wing')continue;
    if(main && slot.section && slot.section!==section){
      section=slot.section;
      column.append(el('h4','wb-section-title',section));
    }
    const row=div('wb-line');
    const label=main?slot.role:slot.section;
    if(label && label!==group.label && (!main||label!==slot.section))row.append(span('wb-role',label));
    const name=el('strong',slot.person?'':'wb-vacant',nameFor(slot));
    if(main && slot.note)name.append(span('wb-paper-note',' · '+slot.note));
    row.append(name);
    column.append(row);
    hasRows=true;
  }
  if(!hasRows)column.append(div('wb-line','Sem militares'));
  return column;
}
export function printWingBoard(groups,{date,planning=false,status=''}={}){
  const label=[planning?'Planejamento mensal':'Mapa vigente',status].filter(Boolean).join(' · ');
  const title=div('wb-paper-title',
    div('',span('','BravoNexo · 1º GBM'),el('h2','','Mapa das Alas')),
    div('wb-paper-date',el('strong','',dateLabel(date)),span('',label)));
  const primary=div('wb-paper-main'),extra=div('wb-paper-extra');
  for(const group of groups){
    (mainGroup(group.id)?primary:extra).append(paperGroup(group));
  }
  const paper=el('article','wb-paper',title,primary,extra);
  document.body.append(paper);
  try{
    // Measure in physical units before opening the system dialog. For unusually
    // large maps allow the browser to paginate rather than clip the final rows.
    const maxHeight=paper.offsetWidth*192/281;
    for(const density of ['compact','dense','small']){
      if(paper.offsetHeight<=maxHeight)break;
      paper.dataset.density=density;
    }
    document.body.classList.add('wb-printing');
    window.print();
  }finally{
    document.body.classList.remove('wb-printing');
    paper.remove();
  }
}
