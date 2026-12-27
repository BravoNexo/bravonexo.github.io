// One board, one service day. Lists and crew preparation are reads. Only
// the review dialog can send the per-vehicle commands and verify receipts.
import { createConvoy, crewProblem } from './convoy.mjs?v=1.27';

export function createAutoVtr({node,div,button,clock,command,dropdown,notesField,reference,rosterFields,
  msg,annotation,crewEditor,returnEditor,review,date,read,live,blocked,external,feedback,icon}) {
  const el=div('av-panel vh-fields'),receipts=div('av-receipts');
  const arrival=button('Veículo externo','plain',()=>{
    if(active() && !arrival.disabled)external.openExternal(pages.external);
  });
  arrival.dataset.accessTarget='external';
  arrival.prepend(icon('external'));
  const header=div('av-head',node('strong','','Frota da unidade'),arrival);
  const destinationBox=div('av-destination');
  const title=node('h3',''),clear=button('Limpar seleção','plain',()=>{
    if(!ordered().some(modified) || window.confirm('Descartar as alterações nas guarnições selecionadas?'))resetSelection();
  });
  clear.dataset.autoClear='';
  const fleet=div('av-group'),visits=div('av-group av-visits');
  const groups={fleet,external:visits};
  const roster=div('vh-rosters'),footer=div('av-footer'),issue=node('p','pp-hint');
  issue.setAttribute('role','status');
  const notes=notesField(footer);
  notes.placeholder='Ocorrência, endereço ou outra informação';
  const register=button('Registrar entrada','solid av-register',prepare);
  register.dataset.autoRegister='';
  footer.append(issue,register);
  el.append(receipts,header,destinationBox,div('av-title',title,clear),fleet,visits,roster,footer);

  let direction,destination,disposed=false,at=0,loading=0,customDestination=false;
  const pages={},jobs={},selected=new Map(),queue=[];
  const active=()=>!disposed && live() && el.isConnected;
  const returning=()=>direction==='entrada';
  const dirty=()=>!!(selected.size || notes.value.trim() || customDestination);
  const ordered=()=>Array.from(selected.values()).sort((a,b)=>a.order-b.order);
  const modified=({editor,original})=>{
    if(!editor)return false;
    const {driver,crew}=editor.value();
    return original.driver?.id!==driver?.id || original.crew.length!==crew.length ||
      crew.some((p,i)=>p.id!==original.crew[i].id);
  };
  function syncDestination(){
    // Keep the active native picker when the other group finishes loading.
    if(returning()){
      destination=node('input','');
      destination.name='destination';destination.readOnly=true;destination.value='Quartel';
    }else{
      const options=[...new Set([...(pages.fleet?.destinations||[]),...(pages.external?.destinations||[])])];
      if(destination?.tagName==='SELECT'){
        const existing=new Set([...destination.options].map(o=>o.value));
        for(const value of options)if(!existing.has(value))destination.append(node('option','',value));
        if(!customDestination && options.includes('SOS'))destination.value='SOS';
        return;
      }
      destination=dropdown(options,'destination');
      if(options.includes('SOS'))destination.value='SOS';
      destination.onchange=()=>{customDestination=true;validate();};
    }
    destinationBox.replaceChildren(node('label','pp-field',returning()?'Destino da entrada':'Destino da saída',destination));
  }
  function validate(){
    if(!direction || disposed)return;
    const locked=!!blocked();
    const canWrite=pages.fleet?.canWrite || (!returning() && pages.external?.canWrite);
    const chosen=ordered(),count=chosen.length;
    arrival.hidden=!pages.external?.canWrite || !pages.external?.stamp;
    arrival.disabled=locked || !!count;
    footer.hidden=!canWrite;
    notes.disabled=locked;
    destination.disabled=!canWrite || locked;
    clear.hidden=!count;
    for(const check of el.querySelectorAll('[data-vehicle-action]'))check.disabled=locked;
    const entries=[];
    let reason='';
    for(const item of chosen){
      if(!returning() && destination.value && !pages[item.view]?.destinations.includes(destination.value))
        reason='Confira o destino de '+item.title+'.';
      if(item.view==='external')continue;
      if(!item.editor){
        reason=item.failed?'Confira a viatura antes de continuar.':'Conferindo as guarnições…';
        continue;
      }
      if(item.editor.searching())reason='Conclua a busca de militar.';
      const {driver,crew}=item.editor.value();
      const caption=item.caption;
      caption.replaceChildren(node('strong','',item.title));
      if(modified(item))caption.append(node('span','vh-adjusted','Ajustada'));
      caption.append(node('span','vh-return-crew','Condutor · '+(driver?.name||'Selecione o condutor')),
        node('span','vh-return-crew','Guarnição · '+(crew.map(p=>p.name).join(' · ')||'Sem integrantes')),
        node('span','av-help',returning()?'Conferir ou ajustar quem retorna':'Conferir ou editar a composição'));
      entries.push({title:item.title,driver,crew});
    }
    reason=reason || crewProblem(entries) || (count && !destination.value?'Selecione o destino da saída.':'');
    if(locked)reason='Confira o envio pendente antes de registrar outra movimentação.';
    issue.textContent=reason;
    register.textContent=(returning()?'Registrar entrada':'Registrar saída')+
      (count?' · '+count+(count===1?' viatura':' viaturas'):'');
    register.disabled=!count || !!reason || !canWrite || notes.value.length>notes.maxLength;
    return !register.disabled;
  }
  function prepare(){
    if(!active() || !validate())return;
    const items=[],details=[];
    for(const {view,row,title,editor} of ordered()){
      const people=editor?.value();
      items.push({view,...reference(row),title,destination:destination.value,...annotation(notes),
        ...(people?rosterFields(people):{})});
      details.push({title,origin:row.origin,driver:people?people.driver.name:row.driver,
        crew:people?people.crew.map(p=>p.name):row.crew});
    }
    review(createConvoy('auto',date,direction,items),details);
  }
  function remove(item){
    item.editor?.cancel();
    item.card.classList.remove('selected');
    item.check.checked=false;
    item.section.remove();
    selected.delete(item.row.id);
  }
  function resetSelection(){
    for(const item of selected.values())remove(item);
    queue.length=0;
    validate();
  }
  function current(item){
    return active() && selected.get(item.row.id)===item;
  }
  // Bound concurrent reads even when several boxes are ticked in quick succession.
  function drain(){
    while(queue.length && loading<2){
      const item=queue.shift();
      if(!current(item))continue;
      loading++;
      void loadCrew(item).finally(()=>{loading--;drain();});
    }
  }
  async function loadCrew(item){
    const {row,section,caption}=item;
    const valid=()=>current(item);
    item.failed=false;
    section.replaceChildren(caption,node('p','pp-hint','Conferindo a guarnição…'));
    try{
      const data=await command('fleet-edit',reference(row));
      if(!valid())return;
      if(data.id!==row.id || data.stamp!==row.stamp || data.date!==date || data.action!==direction)
        throw Error('STALE');
      item.original=data;
      section.replaceChildren(caption,...data.warnings.map(text=>msg(text)));
      section.open=!data.driver || !!data.warnings.length;
      item.editor=(returning()?returnEditor:crewEditor)(section,data,valid,validate,'-auto-'+item.order);
    }catch{
      if(!valid())return;
      item.failed=true;
      section.open=true;
      section.replaceChildren(caption,msg('Não foi possível conferir esta composição. Se houve uma mudança, atualize a lista.'),
        button('Tentar novamente','plain',()=>{if(valid()){queue.push(item);drain();}}));
    }
    validate();
  }
  function choose(view,row,card,check,order){
    if(!active() || blocked()){check.checked=selected.has(row.id);return;}
    if(!check.checked){
      const old=selected.get(row.id);
      if(old && modified(old) && !window.confirm('Descartar as alterações na guarnição de '+old.title+'?')){
        check.checked=true;return;
      }
      if(old)remove(old);
    }else{
      const name=row.prefix||row.plate;
      const caption=node('summary','',name);
      const section=node('details','vh-roster',caption);
      section.dataset.convoyVehicle=row.id;
      const item={view,row,title:name,section,caption,order,card,check};
      selected.set(row.id,item);
      card.classList.add('selected');
      const next=ordered().find(entry=>entry.order>order);
      roster.insertBefore(section,next?.section||null);
      if(view==='fleet'){queue.push(item);drain();}
      else {
        caption.append(node('span','vh-return-crew','Condutor · '+row.driver),
          node('span','vh-return-crew','Guarnição · '+(row.crew.join(' · ')||'Sem integrantes')));
        section.append(node('p','pp-hint','A composição da entrada será mantida.'));
      }
    }
    validate();
  }
  function render(view){
    const panel=groups[view],page=pages[view],own=view==='fleet';
    if(!page)return;
    const list=div('av-list');
    const rows=page.rows.filter(row=>!own || row.inside!==returning());
    const legend=node('legend','',own?'Viaturas do quartel':'Veículos externos');
    const group=node('fieldset','av-group-box',legend,list);
    panel.replaceChildren(group);
    if(!page.canWrite)list.append(msg('Somente consulta. O registro depende da sua função no serviço.'));
    for(const warning of page.warnings)list.append(msg(warning));
    if(!rows.length)list.append(node('p','pp-hint',!own?'Nenhum veículo externo na unidade.':
      returning()?'Todas as viaturas estão na unidade.':'Não há viaturas na unidade.'));
    for(const [index,row] of rows.entries()){
      const name=row.prefix||row.plate;
      const top=div('vh-name',node('strong','',name));
      if(own)top.append(node('span','vh-type '+row.category,row.category==='administrativa'?'Administrativa':'Operacional'));
      const info=div('vh-info',top);
      if(!own && row.origin)info.append(node('span','vh-text',row.origin));
      if(row.at)info.append(node('span','vh-text',(own?'Saída · ':'Entrada · ')+clock(row.at)));
      if(row.destination)info.append(node('span','vh-text','Destino · '+row.destination));
      if(own && row.condition && !/^(dispon[ií]vel|operante|em servi[cç]o|ativa|pront[ao]|normal)$/i.test(row.condition.trim()))
        info.append(node('span','vh-text','Condição · '+row.condition));
      const eligible=page.canWrite && row.stamp;
      const card=node(eligible?'label':'div','vh-card'+(returning()?' away':''),info);
      if(eligible){
        const check=node('input','');
        check.type='checkbox';check.dataset.vehicleAction=direction;
        check.setAttribute('aria-label',(returning()?'Selecionar entrada · ':'Selecionar saída · ')+name);
        card.classList.add('vh-selectable');
        card.prepend(node('span','vh-check',check));
        check.onchange=()=>choose(view,row,card,check,own?index:1000+index);
      }
      list.append(card);
    }
  }
  function load(view){
    const group=groups[view];
    if(jobs[view] || pages[view])return;
    if(view==='fleet' || !returning())group.replaceChildren(node('p','sb-wait','Consultando…'));
    const job=jobs[view]=read(view);
    void job.then(page=>{
      if(!active() || jobs[view]!==job)return;
      if(page.date!==date || !Array.isArray(page.rows))throw Error('STALE');
      pages[view]=page;
      if(view==='fleet' || !returning())render(view);
      else group.replaceChildren();
      if(!returning())syncDestination();
      validate();
    }).catch(()=>{
      if(!active() || jobs[view]!==job)return;
      delete pages[view];
      const retry=button('Tentar novamente','plain',()=>load(view));
      group.replaceChildren(div('sb-problem',node('span','',view==='fleet'?
        'Não foi possível consultar as viaturas.':'Não foi possível consultar os veículos externos.'),retry));
      validate();
    }).finally(()=>{if(jobs[view]===job)delete jobs[view];});
  }
  function refreshFeedback(){
    receipts.replaceChildren();
    feedback(receipts);external.feedback(receipts);
    if(receipts.childElementCount)receipts.scrollIntoView({block:'nearest'});
  }
  function invalidate(externalOnly=false){
    at=0;
    if(externalOnly && direction && !selected.size){
      // A separate visit must not discard a note or destination already typed.
      delete jobs.external;delete pages.external;visits.replaceChildren();
      return;
    }
    resetSelection();
    destination=null;notes.value='';customDestination=false;
    for(const view of Object.keys(groups)){
      delete jobs[view];delete pages[view];groups[view].replaceChildren();
    }
    direction=null;
  }
  function show(next){
    if(!active())return;
    if(at && Date.now()-at>30000 && !dirty())invalidate();
    if(!at){at=Date.now();refreshFeedback();}
    if(direction!==next){
      resetSelection();
      direction=next;
      customDestination=false;notes.value='';
      el.dataset.direction=direction;
      title.textContent='Selecionar viaturas para '+(returning()?'entrada':'saída');
      syncDestination();
      render('fleet');
      if(returning())visits.replaceChildren();
      else render('external');
    }
    load('fleet');load('external');
    validate();
  }
  function canChange(){
    return !(notes.value.trim() || ordered().some(modified)) ||
      window.confirm('Descartar os ajustes de guarnição e as observações para trocar o sentido da movimentação?');
  }
  return {el,show,validate,canChange,dirty,invalidate,
    dispose(){disposed=true;invalidate();}};
}
