// Serviços Extras usa o mesmo contrato de inclusão em lote e revisão da Central.
// Não enviar nomes do cadastro como se fossem dados fornecidos pelo operador.
const ranks=['SD','CB','3º SGT','2º SGT','1º SGT','SUBTEN','ASP OF','CAD','2º TEN','1º TEN','CAP','MAJ','TEN CEL','CEL'];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const rgValid=rg=>typeof rg==='string'&&/^[1-9]\d{2,11}$/.test(rg);
const dateLabel=d=>d.split('-').reverse().join('/');
const dateValid=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&d>='1900-01-01'&&d<='2200-12-31'&&
  Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d;
const canonical=s=>String(s||'').trim().normalize('NFC').toUpperCase().replace(/\s+/g,' ');
const label=p=>p.displayName+' · RG '+p.rg+(p.originObm?' · '+p.originObm:'');
const validOriginal=o=>o?.status==='active'&&uuid.test(o.id)&&Number.isSafeInteger(o.revision)&&o.revision>0&&
  o.revision<Number.MAX_SAFE_INTEGER&&dateValid(o.dateIso)&&rgValid(o.rg)&&o.military?.rg===o.rg;
const count=n=>n===1?'1 militar':n+' militares';

function matchesAttempt(response,attempt){
  if(response?.operationId!==attempt.operationId||!Array.isArray(response.issues))return false;
  const {status,count,issues}=response;
  if(status==='saved')return count===attempt.count&&count>0&&!issues.length;
  if(count!==0||issues.length>1500||!issues.every(i=>Number.isSafeInteger(i?.index)&&
    (i.code==='duplicate_batch'?i.index===0:i.index>=1&&i.index<=attempt.count&&
      ['duplicate','not_found','military_unavailable','conflict'].includes(i.code))))return false;
  const expected=issues.some(i=>i.code==='conflict')?'conflict':
    issues.some(i=>i.code==='duplicate'||i.code==='duplicate_batch')?'duplicate':'not_found';
  return status===expected;
}

export function extraExternal(fields){
  const rg=String(fields.rg||'').replace(/\D/g,'').replace(/^0+/,'');
  const name=canonical(fields.name).replace(/’/g,"'");
  const rank=String(fields.rank||'').trim().toUpperCase(),originObm=canonical(fields.originObm);
  if(!rgValid(rg))throw Error('Informe o RG com 3 a 12 números.');
  if(!ranks.includes(rank))throw Error('Selecione o posto ou a graduação.');
  if(/[\r\n\t]/.test(String(fields.name||'').trim())||name.length>60||
    !/^[A-ZÀ-ÖØ-Ý][A-ZÀ-ÖØ-Ý .'-]*$/.test(name)||name.replace(/[^A-ZÀ-ÖØ-Ý]/g,'').length<2)
    throw Error('Use de 2 a 60 caracteres no nome de guerra, com pelo menos duas letras.');
  if(originObm.length<2||originObm.length>100||/[\p{C}<>@]/u.test(originObm))
    throw Error('Informe a OBM de origem com 2 a 100 caracteres, sem os sinais <, > ou @.');
  return {rg,name,rank,originObm,displayName:rank+' '+name,provenance:'external'};
}

export function extraItems({operation,dateIso,people,reason,original}){
  if(!['add','edit','cancel'].includes(operation)||(operation!=='add'&&!validOriginal(original)))
    throw Error('Atualize a lista e abra o serviço novamente.');
  if(typeof reason!=='string'||reason.length>1000||/\p{C}/u.test(reason.replace(/[\n\r\t]/g,'')))
    throw Error('Revise o motivo. Use até 1.000 caracteres.');
  const base=operation==='add'?{}:{id:original.id,expectedRevision:original.revision};
  if(operation==='cancel')return [{...base,reason:reason.trim()}];
  if(!dateValid(dateIso))throw Error('Informe uma data válida para o serviço.');
  if(!people.length||people.length>500||(operation==='edit'&&people.length!==1))
    throw Error(operation==='edit'?'Selecione um militar.':'Selecione de 1 a 500 militares.');
  const seen=new Set();
  const items=people.map(person=>{
    const {rg}=person;
    if(!rgValid(rg)||seen.has(rg))throw Error('Revise a seleção. O RG deve ser válido e aparecer apenas uma vez.');
    seen.add(rg);
    const item={...base,dateIso,rg,reason:reason.trim()};
    if(person.provenance==='external'){
      const {name,rank,originObm}=extraExternal(person);
      item.external={name,rank,originObm};
    }
    return item;
  });
  // O limite no banco considera a representação textual do JSONB, incluindo
  // os espaços depois dos separadores de objetos e de listas.
  const spaces=items.reduce((n,i)=>n+2*Object.keys(i).length-1+(i.external?5:0),items.length-1);
  if(new TextEncoder().encode(JSON.stringify(items)).length+spaces>524288)
    throw Error('O lote excede o tamanho permitido. Reduza o motivo ou divida os militares em grupos menores.');
  return items;
}

export function renderExtraEditor(holder,{node,div,current,command,today,pending,back,saved,denied,original,date}){
  const pendingKey='extras',prior=pending.get(pendingKey),draft=prior?.draft;
  if(draft)original=draft.original;
  const initial=original?.dateIso||date||today();
  const editing=!!original;
  const selected=new Map((draft?.people||(editing?[original.military]:[])).map(p=>[p.rg,p]));
  let busy=false,closed=false,cancelling=prior?.operation==='cancel',reviewing=false;
  let timer,serial=0,hits=new Map(),cursor=null,searching=false,externalRg='';
  const alive=()=>!closed&&current();
  const editable=()=>alive()&&!busy&&!reviewing&&!cancelling&&!pending.has(pendingKey);
  const button=(title,handler,css='')=>{
    const b=node('button',css,title);
    b.type='button';
    b.onclick=()=>{if(alive()&&!busy&&!b.disabled)return handler();};
    return b;
  };
  const field=(title,el)=>{
    el.setAttribute('aria-label',title);
    return node('label','',node('span','',title),el);
  };
  const input=(type='text',max=0)=>{
    const el=node('input','');
    el.type=type;el.autocomplete='off';
    if(max)el.maxLength=max;
    return el;
  };
  const title=node('h2','');
  title.tabIndex=-1;
  const intro=node('p','be-help',editing?
    'Para trocar o militar, selecione outra pessoa. A alteração vale apenas para este serviço de 24h.':
    'Selecione um ou mais militares para o mesmo dia. Cada serviço é de 24h.');
  const dateInput=input('date');
  dateInput.min='1900-01-01';dateInput.max='2200-12-31';
  dateInput.value=draft?.dateIso||initial;
  const search=input('search',200);
  search.placeholder='Digite pelo menos 2 caracteres';
  const results=node('ul','be-results');
  const info=node('p','be-help','');
  info.setAttribute('role','status');
  const more=button('Carregar mais',()=>lookup(true));
  const retry=button('Tentar busca novamente',()=>lookup(!!cursor));
  retry.hidden=more.hidden=true;
  const picked=node('ul','be-picked'),selection=node('h3','');
  const rg=input('text',24),name=input('text',60),originObm=input('text',100),rank=node('select','');
  rg.inputMode='numeric';
  for(const value of ['',...ranks]){
    const opt=node('option','',value||'Selecione');
    opt.value=value;
    rank.append(opt);
  }
  name.autocapitalize=originObm.autocapitalize='characters';
  const extNotice=node('p','be-warning');
  extNotice.setAttribute('role','alert');
  const extAdd=button('Adicionar militar',includeExternal,'be-primary');
  const extClear=button('Limpar campos',resetExternal);
  const external=node('details','be-other',node('summary','','Militar de outra OBM'),
    node('p','be-help','Use esta opção para quem não consta no cadastro da Central.'),
    div('be-grid',field('RG',rg),field('Posto ou graduação',rank),field('Nome de guerra',name),field('OBM de origem',originObm)),
    extNotice,div('be-actions',extClear,extAdd));
  const reason=node('textarea',''),cancelReason=node('textarea','');
  for(const el of [reason,cancelReason]){el.rows=2;el.maxLength=1000;}
  reason.value=draft?.reason??original?.reason??'';
  cancelReason.value=draft?.cancelReason||'';
  const review=button('Revisar planejamento',()=>preview(false),'be-primary');
  const cancel=button('Cancelar serviço',()=>preview(true),'be-danger');
  cancel.hidden=!editing;
  const exit=button('Voltar à lista',leave);
  const form=div('be-form',intro,field('Data do serviço',dateInput),
    div('be-columns',div('be-find',field('Buscar por nome ou RG',search),info,results,more,retry,external),
      div('be-selection',selection,picked,field('Motivo ou documento (opcional)',reason))));
  const actions=div('be-actions',cancel,exit,review);
  const notice=node('p','be-warning');
  notice.setAttribute('role','alert');
  const summary=div('be-review');
  const confirm=button('Salvar planejamento',submit,'be-primary');
  const previous=button('Voltar à edição',()=>editAgain());
  const controls=div('be-actions',previous,confirm);
  const state=node('p','be-help');
  state.setAttribute('role','status');
  const receipt=button('Consultar resultado',refresh,'be-primary');
  const check=div('be-receipt',state,div('be-actions',button('Voltar à lista',leave),receipt));
  const root=div('bn-extra-editor');
  holder.replaceChildren(root);

  function display(){
    const waiting=pending.has(pendingKey);
    title.textContent=waiting?'Confirmação do envio':cancelling?'Cancelar serviço extra':reviewing?'Confira o planejamento':
      editing?'Editar serviço extra':'Planejar serviço extra';
    // Até a consulta revalidar o acesso, nem os campos ocultos do rascunho
    // podem aparecer no documento ao retornar para uma pendência.
    if(waiting)root.replaceChildren(title,check);
    else if(reviewing)root.replaceChildren(title,summary,notice,controls);
    else root.replaceChildren(title,form,notice,actions);
    root.setAttribute('aria-busy',String(busy));
    check.inert=busy;
    receipt.disabled=busy;
    if(waiting)stopLookup();
  }
  function clearNotice(){
    notice.textContent='';
    extNotice.textContent='';
  }
  function warn(text){
    notice.textContent=text;
    notice.scrollIntoView?.({block:'nearest'});
  }
  function externalTouched(){return !!(externalRg||rg.value||name.value||rank.value||originObm.value);}
  function changedSelection(){
    if(!editing)return !!selected.size;
    const p=selected.get(original.rg),o=original.military;
    return !p||(p.provenance==='external')!==(o.provenance==='external')||
      (p.provenance==='external'&&(p.name!==o.name||p.rank!==o.rank||p.originObm!==o.originObm));
  }
  function dirty(){
    return !closed&&(busy||pending.has(pendingKey)||externalTouched()||changedSelection()||
      dateInput.value!==initial||reason.value!==(original?.reason||'')||!!cancelReason.value);
  }
  function canLeave(){
    return !busy&&(pending.has(pendingKey)||!dirty()||window.confirm('Descartar as alterações ainda não enviadas deste serviço extra?'));
  }
  function stopLookup(){
    clearTimeout(timer);
    serial++;
    searching=false;
  }
  function leave(reload=false){
    if(!canLeave())return;
    stopLookup();
    closed=true;
    back(reload);
  }
  function revoke(){
    busy=false;closed=true;
    stopLookup();
    const attempt=pending.get(pendingKey);
    if(attempt)delete attempt.draft;
    holder.replaceChildren();
    denied();
  }
  function update(){
    review.disabled=!selected.size||!dateValid(dateInput.value)||
      (editing&&!changedSelection()&&dateInput.value===initial&&reason.value.trim()===(original.reason||'').trim()&&!externalTouched());
  }
  function renderPeople(){
    selection.textContent=selected.size?count(selected.size)+(editing?' em edição':' na seleção'):'Nenhum militar selecionado';
    picked.replaceChildren();
    for(const p of selected.values()){
      const remove=button('Remover',()=>{
        if(!editable())return;
        if(externalRg===p.rg)resetExternal();
        selected.delete(p.rg);clearNotice();renderPeople();
      });
      remove.setAttribute('aria-label','Remover '+label(p));
      const buttons=div('be-inline');
      if(p.provenance==='external'){
        const change=button('Editar',()=>{
          if(!editable())return;
          if(externalTouched()&&externalRg!==p.rg){
            external.open=true;
            extNotice.textContent='Adicione o militar em edição ou limpe os campos antes de trocar.';
            return;
          }
          externalRg=rg.value=p.rg;
          rank.value=p.rank;name.value=p.name;originObm.value=p.originObm;
          extAdd.textContent='Atualizar militar';
          external.open=true;clearNotice();rg.focus();
        });
        change.setAttribute('aria-label','Editar dados de '+label(p));
        buttons.append(change);
      }
      buttons.append(remove);
      picked.append(node('li','',node('span','',label(p)),buttons));
    }
    results.replaceChildren();
    for(const p of hits.values()){
      const chosen=selected.has(p.rg);
      const choose=button(label(p),()=>{
        if(!editable()||chosen||selected.has(p.rg))return;
        if(editing&&externalTouched()){
          external.open=true;
          extNotice.textContent='Confirme os dados da outra OBM ou limpe os campos antes de trocar.';
          return;
        }
        if(editing)selected.clear();
        if(selected.size>=500)return warn('O máximo por lançamento é de 500 militares.');
        selected.set(p.rg,p);clearNotice();renderPeople();
        search.select?.();
      });
      choose.disabled=chosen;
      if(chosen)choose.append(node('small','','Selecionado'));
      results.append(node('li','',choose));
    }
    update();
  }
  function resetExternal(){
    externalRg=rg.value=name.value=rank.value=originObm.value='';
    external.open=false;extAdd.textContent='Adicionar militar';
    clearNotice();update();
  }
  function includeExternal(){
    if(!editable())return;
    let p;
    try{
      if(!/^[\d. -]+$/.test(rg.value))throw Error('Revise o RG do militar.');
      p=extraExternal({rg:rg.value,name:name.value,rank:rank.value,originObm:originObm.value});
    }catch(e){extNotice.textContent=e.message;return;}
    if(selected.has(p.rg)&&externalRg!==p.rg){
      extNotice.textContent='Esse RG já está na seleção.';
      return;
    }
    if(!editing&&!externalRg&&selected.size>=500){
      extNotice.textContent='O máximo por lançamento é de 500 militares.';
      return;
    }
    if(editing)selected.clear();
    else if(externalRg&&externalRg!==p.rg)selected.delete(externalRg);
    selected.set(p.rg,p);
    resetExternal();renderPeople();search.focus();
  }

  async function lookup(append){
    if(!editable()||searching||(append&&!cursor))return;
    clearTimeout(timer);
    const query=search.value.trim();
    if(query.length<2||query.length>200)return;
    if(/[\p{C}<>@]/u.test(query)){
      info.textContent='Revise a busca e informe apenas nome ou RG.';
      return;
    }
    const ticket=++serial;
    searching=true;
    info.textContent='Buscando no Efetivo…';
    more.hidden=retry.hidden=true;
    const args=append?{query,cursor}:{query};
    try{
      const result=await command('search',args);
      if(ticket!==serial||!editable()||query!==search.value.trim())return;
      const next=result?.nextCursor;
      if(!Array.isArray(result?.items)||result.items.length>100||
        (next!=null&&(!uuid.test(next.id)||typeof next.name!=='string'||next.name.length>300||
         (append&&next.id===cursor?.id&&next.name===cursor?.name))))throw Error();
      const page=append?new Map(hits):new Map();
      for(const p of result.items){
        if(!rgValid(p?.rg)||typeof p.displayName!=='string'||!p.displayName.trim())throw Error();
        if(!page.has(p.rg))page.set(p.rg,p);
      }
      cursor=next?{name:next.name,id:next.id}:null;
      hits=page;
      info.textContent=hits.size?count(hits.size)+(editing?' · Escolha para substituir.':' · Toque para adicionar.'):'Nenhum militar encontrado.';
      more.hidden=!cursor;
      renderPeople();
    }catch(e){
      if(ticket!==serial||!editable())return;
      if(e?.code==='MODULE_DENIED')return revoke();
      info.textContent='Não foi possível consultar o Efetivo. A seleção foi mantida.';
      retry.hidden=false;
    }finally{if(ticket===serial)searching=false;}
  }
  search.oninput=()=>{
    if(!editable())return;
    stopLookup();
    hits.clear();cursor=null;retry.hidden=more.hidden=true;
    results.replaceChildren();
    info.textContent='';
    if(search.value.trim().length>=2)timer=setTimeout(()=>lookup(false),250);
  };
  search.onkeydown=e=>{
    if(e.key==='Enter'){e.preventDefault();return lookup(false);}
  };
  for(const el of [dateInput,reason,rg,rank,name,originObm]){
    el.oninput=el.onchange=()=>{clearNotice();update();};
  }

  function values(){
    return {operation:cancelling?'cancel':editing?'edit':'add',original,
      dateIso:cancelling?original.dateIso:dateInput.value,people:[...selected.values()],
      reason:cancelling?cancelReason.value:reason.value};
  }
  function editAgain(){
    cancelling=reviewing=false;
    clearNotice();renderPeople();display();
    title.focus();
  }
  function preview(cancelMode){
    if(!editable()||(cancelMode&&!editing))return;
    if(!cancelMode&&externalTouched()){
      external.open=true;
      extNotice.textContent='Adicione o militar ou limpe os campos antes de revisar o planejamento.';
      extAdd.focus();
      return;
    }
    cancelling=cancelMode;
    clearNotice();
    const v=values();
    try{extraItems(v);}catch(e){cancelling=false;warn(e.message);return;}
    if(searching)info.textContent='';
    stopLookup();
    reviewing=true;
    summary.replaceChildren();
    if(editing)summary.append(div('be-before',node('h3','','Serviço atual · '+dateLabel(original.dateIso)),
      node('p','',label(original.military)),node('p','',original.reason||'Sem motivo informado')));
    if(cancelling){
      summary.append(node('p','be-warning','O cancelamento vale para o serviço atual. O histórico será mantido.'),
        field('Motivo do cancelamento (opcional)',cancelReason));
    }else{
      summary.append(node('h3','',dateLabel(v.dateIso)+' · 24h · '+count(v.people.length)),
        node('ul','be-picked',...v.people.map(p=>node('li','',label(p)))),
        node('p','be-doc',v.reason.trim()||'Sem motivo informado'));
    }
    confirm.textContent=cancelling?'Confirmar cancelamento':'Salvar planejamento';
    confirm.className=cancelling?'be-danger be-confirm':'be-primary';
    display();title.focus();
  }
  function submit(){
    if(!reviewing||pending.has(pendingKey)||busy||!alive())return;
    const v=values();
    let items;
    try{items=extraItems(v);}catch(e){warn(e.message);return;}
    const operationId=crypto.randomUUID();
    const attempt={operationId,operation:v.operation,dateIso:v.dateIso,count:items.length,
      draft:{original,dateIso:dateInput.value,people:v.people,reason:reason.value,cancelReason:cancelReason.value}};
    pending.set(pendingKey,attempt);
    return send(attempt,{operationId,operation:v.operation,items});
  }
  function awaiting(){
    const attempt=pending.get(pendingKey);
    if(!attempt)return;
    state.textContent='O envio ainda não foi confirmado. Consulte o resultado antes de fazer outra alteração. Referência '+attempt.operationId+'.';
    display();receipt.focus();
  }
  function refresh(){
    if(!alive()||busy)return;
    const attempt=pending.get(pendingKey);
    if(attempt)return send(attempt,null);
    leave(true);
  }
  async function send(attempt,body){
    if(!alive()||busy||pending.get(pendingKey)!==attempt)return;
    busy=true;
    clearNotice();
    state.textContent=body?'Salvando na Central…':'Consultando o envio original…';
    display();
    const {operationId}=attempt;
    let response;
    try{
      response=body?await command('write',body):await command('receipt',{operationId});
    }catch(e){
      if(!alive()||pending.get(pendingKey)!==attempt)return;
      if(e?.code==='MODULE_DENIED'){
        if(body)pending.delete(pendingKey);
        return revoke();
      }
      if(body&&['NOT_SENT','INVALID'].includes(e?.code)){
        pending.delete(pendingKey);
        busy=false;
        editAgain();
        warn('O envio não foi realizado. Confira os dados do serviço e tente novamente.');
        return;
      }
    }
    if(!alive()||pending.get(pendingKey)!==attempt)return;
    busy=false;
    if(!matchesAttempt(response,attempt)){
      awaiting();
      return;
    }
    pending.delete(pendingKey);
    const {status,issues}=response;
    if(status==='saved'){
      closed=true;
      holder.replaceChildren();
      return saved(attempt.dateIso);
    }
    editAgain();
    const message=status==='conflict'?'O serviço mudou na Central. Atualize a lista e confira o registro antes de editar.':
      status==='duplicate'?'Já existe um serviço para essa data e militar. Revise a seleção.':
      issues.some(i=>i.code==='military_unavailable')?'Há militar indisponível no Efetivo. Revise a seleção.':
      issues.length?'A Central não encontrou o registro. Atualize a lista.':
      'A tentativa foi encerrada sem gravar. Revise os dados antes de um novo envio.';
    const names=new Set();
    for(const issue of issues){
      const p=attempt.operation==='cancel'?attempt.draft?.original?.military:attempt.draft?.people[issue.index-1];
      if(p)names.add(p.displayName);
    }
    warn(message+(names.size?' '+[...names].join(', ')+'.':''));
  }

  if(prior)awaiting();
  else{
    renderPeople();
    display();
    title.focus();
  }
  return {canLeave,dirty,refresh,backWithin(){
    if(alive() && !busy && !pending.has(pendingKey)){
      if(reviewing)editAgain();else leave();
    }
  }};
}
