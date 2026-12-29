const statusLabels={pending:'Pendente',authorized:'Autorizada',cancelled:'Cancelada',duplicate:'Duplicada',other:'Outra'};
const actionLabels={authorize:'Autorizar',deny:'Indeferir',cancel:'Cancelar permuta',duplicate:'Marcar como duplicada'};
const outcomes={authorize:'Permuta autorizada.',deny:'Solicitação indeferida e registrada como cancelada.',cancel:'Permuta cancelada.',duplicate:'Permuta marcada como duplicada.'};
const normalized=value=>String(value||'').toUpperCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[^A-Z0-9]/g,'');
const civil=iso=>iso.split('-').reverse().join('/');
const yearNow=()=>Number(new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',year:'numeric'}).format(Date.now()));
const batch=30;

export function filterAdminSwaps(rows,{search='',status='',from='',to=''}={}) {
  const q=normalized(search);
  return rows.filter(row=>(!status || row.statusKey===status) &&
    (!from || row.serviceIso>=from) && (!to || row.serviceIso<=to) &&
    (!q || [row.militaryIn,row.militaryOut,row.rgIn,row.rgOut].some(v=>normalized(v).includes(q))));
}

export function createAdminSwaps({node,div,pill,query,command,current,back,changed,otherPending}) {
  let ui, dialog, ticket=0, busy=false, pending=null, disposed=false;
  let group='pending', year, search='', status='', from='', to='', limit=batch;
  const visible=()=>!disposed && (ui?.day?ui.day.current():current());
  const history=()=>group==='history';
  function button(label,css,key,click,value='') {
    const part=node('button','asw-btn '+css,label);
    part.type='button';
    part.dataset[key]=value;
    part.addEventListener('click',()=>{if(visible() && !busy)click();});
    return part;
  }
  function notice(message,tone='') {
    const p=node('p','asw-note '+tone,message);
    p.setAttribute('role',tone==='error'?'alert':'status');
    return p;
  }
  const inform=(message,tone)=>ui.feedback.replaceChildren(notice(message,tone));
  function field(title,name,type,value) {
    const input=node('input','');
    input.type=type;input.name=name;input.value=value;input.autocomplete='off';
    return [input,node('label','asw-label',title,input)];
  }
  function participants(row){
    function person(title,tone,military,rg) {
      const name=military||'RG '+rg;
      const line=div('asw-person',pill(title,tone),node('strong','',name));
      if(rg && name!=='RG '+rg)line.append(node('span','asw-rg','RG '+rg));
      return line;
    }
    return div('asw-pair',person('Entra','',row.militaryIn,row.rgIn),person('Sai','blue',row.militaryOut,row.rgOut));
  }
  function badge(row) {
    if(ui.day && row.statusKey==='cancelled' && row.cancellationReason?.startsWith('Indeferida: '))
      return pill('Indeferida','asw-red');
    const label=row.statusKey==='other'?row.statusLabel:statusLabels[row.statusKey];
    return pill(label||'Outra',{pending:'amber',authorized:'',cancelled:'asw-red',duplicate:'violet'}[row.statusKey]??'grey');
  }
  function allowed(row){
    if(!ui.edit || pending || otherPending?.(row.serviceIso) || !Array.isArray(row.actions))return [];
    if(ui.day)return row.statusKey==='pending'?['authorize','cancel','duplicate','deny'].filter(k=>row.actions.includes(k)):[];
    return Object.keys(actionLabels).filter(k=>row.actions.includes(k));
  }
  function dayCard(row,tags){
    const review=button('Detalhes','asw-review','adminReview',()=>details(row));
    const pair=row.militaryIn+' e '+row.militaryOut;
    review.setAttribute('aria-label','Detalhes · '+pair);
    const people=participants(row);
    if(row.statusKey==='pending'){
      if(row.observation)people.append(node('p','asw-observation',row.observation));
      const issues=[row.eligibilityReason,...(row.conflicts||[])].filter(Boolean);
      if(issues.length)people.append(notice(issues.join(' '),'warn'));
    }
    const li=node('li','asw-card',people,tags,review);
    li.dataset.adminRow='';
    const options=allowed(row);
    const actions=div('asw-choices');
    actions.setAttribute('role','group');
    actions.setAttribute('aria-label','Decisão de permuta · '+pair);
    for(const [action,label] of [['authorize','Autorizada'],['cancel','Cancelada'],['duplicate','Duplicada']]){
      if(!options.includes(action))continue;
      const choose=button(label,'asw-'+action,'dayAction',()=>{
        if(!choose.isConnected||dialog||!ui.rows.includes(row))return;
        if(!allowed(row).includes(action)){
          inform(otherPending?.(row.serviceIso)||'Atualize as permutas antes de decidir.','warn');
          return;
        }
        if(action==='authorize')sendDecision(row,action,'',message=>inform(message,'error'));
        else details(row,action);
      },action);
      actions.append(choose);
    }
    if(actions.childElementCount)li.append(actions);
    return li;
  }
  function card(row){
    const time=node('time','asw-day',civil(row.serviceIso));time.dateTime=row.serviceIso;
    const tags=div('asw-tags',badge(row));
    if(row.conflicts?.length)tags.append(pill('Conflito','asw-red'));
    if(row.deadlineKey==='late')tags.append(pill('Fora do prazo','grey'));
    if(ui.day)return dayCard(row,tags);
    const review=button(allowed(row).length?'Analisar':'Detalhes','asw-review','adminReview',()=>details(row));
    review.setAttribute('aria-label',review.textContent+' · '+time.textContent+' · '+row.militaryIn+' e '+row.militaryOut);
    const li=node('li','asw-card',time,participants(row),tags,review);
    li.dataset.adminRow='';
    return li;
  }
  function paint(){
    const {list,summary,more}=ui;
    if(ui.day){
      const rows=ui.rows,n=rows.length,count=rows.filter(r=>r.statusKey==='pending').length;
      showDayCount(count);
      summary.textContent=n?(n===1?'1 permuta':'Total de '+n+' permutas'):'Nenhuma permuta para esta data.';
      list.replaceChildren(...rows.map(card));
      return;
    }
    const wrongYear=history() && [from,to].some(d=>d && !d.startsWith(year+'-'));
    const invalid=wrongYear || (from && to && from>to);
    const matches=invalid?[]:filterAdminSwaps(ui.rows,{search,status:history()?status:'pending',from,to});
    const n=matches.length,shown=Math.min(limit,n);
    const message=wrongYear?'Use datas de '+year+' ou consulte outro ano.':invalid?'A data final deve ser igual ou posterior à inicial.':!n?
      (!history() && !search && !from && !to?'Nenhuma solicitação pendente para hoje ou para os próximos dias.':'Nenhuma permuta encontrada com esses filtros.'):
      (shown<n?shown+' de ':'')+n+(n===1?' permuta':' permutas')+(!history()?' · A partir de hoje':' · '+year);
    ui.clear.hidden=!(search || status || from || to);
    summary.textContent=message;
    list.replaceChildren(...matches.slice(0,shown).map(card));
    more.hidden=shown===n;
  }
  function filters(){
    const box=div('asw-filters'+(history()?' asw-wide':''));
    const [q,byName]=field('Militar','swapSearch','search',search);
    q.placeholder='Nome ou RG';q.maxLength=100;
    const [a,start]=field('De','swapFrom','date',from);
    const [b,end]=field('Até','swapTo','date',to);
    const select=node('select','');select.name='swapStatus';
    for(const [key,label] of Object.entries({'':'Todas',...statusLabels})) {
      const option=node('option','',label);option.value=key;select.append(option);
    }
    select.value=status;
    const update=()=>{
      search=q.value;from=a.value;to=b.value;status=select.value;
      limit=batch;paint();
    };
    q.oninput=a.onchange=b.onchange=select.onchange=update;
    const clear=button('Limpar','asw-link','adminClear',()=>{
      q.value=a.value=b.value=select.value='';update();q.focus();
    });
    ui.clear=clear;
    box.append(byName);
    if(history()){
      a.min=b.min=year+'-01-01';a.max=b.max=year+'-12-31';
      box.append(node('label','asw-label','Situação',select));
    }
    box.append(start,end,clear);
    return box;
  }
  function chooseGroup(next){
    if(group===next)return;
    if(next==='history')year??=yearNow();
    group=next;from=to=status='';limit=batch;void load();
  }
  function navigation(){
    const tabs=div('asw-groups');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Exibição de permutas');
    for(const [value,label] of [['pending','Pendentes'],['history','Histórico']]){
      const tab=button(label,'','adminGroup',()=>chooseGroup(value),value);
      tab.setAttribute('aria-pressed',String(group===value));
      tabs.append(tab);
    }
    const line=div('asw-navigation',tabs);
    if(history()){
      const [input,label]=field('Ano','swapYear','number',String(year));
      input.min='1900';input.max='2099';input.required=true;input.inputMode='numeric';
      const submit=node('button','asw-btn asw-link','Consultar');submit.type='submit';
      const form=node('form','asw-year',label,submit);
      form.onsubmit=event=>{
        event.preventDefault();
        if(!visible() || busy || !form.reportValidity())return;
        year=input.valueAsNumber;from=to='';limit=batch;void load();
      };
      line.append(form);
    }
    return line;
  }
  async function loadDay(){
    const run=++ticket,{day,results}=ui;
    const valid=()=>run===ticket && visible();
    ui.edit=false;ui.rows=[];
    if(!ui.list || !results.contains(ui.list))results.replaceChildren(notice('Consultando as permutas do dia…'));
    results.setAttribute('aria-busy','true');
    // A pending receipt can be checked on reopening. Serialize that check
    // with this read to prevent an older list replacing a newer decision.
    ui.tools.inert=ui.progress.inert=results.inert=true;
    try{
      const data=await day.load();
      if(!valid())return;
      if(data?.dateIso!==day.dateIso || !Array.isArray(data.records) ||
        data.records.some(r=>r.serviceIso!==day.dateIso))throw Error();
      ui.rows=data.records.slice().sort((a,b)=>Number(b.statusKey==='pending')-Number(a.statusKey==='pending'));
      ui.edit=ui.canEdit && data.edit===true;
      ui.mode.replaceChildren(pill(ui.edit?'Consulta e edição':'Somente consulta',ui.edit?'':'blue'));
      ui.summary=node('p','asw-summary');
      ui.summary.setAttribute('role','status');
      ui.list=node('ul','asw-list');
      results.replaceChildren(ui.summary,ui.list);
      paint();
      if(data.syncFailed)results.prepend(notice('Confira a lista novamente em Atualizar permutas antes de aplicar as trocas. Sua distribuição foi mantida.','warn'));
    }catch(error){
      if(!valid())return;
      ui.mode.replaceChildren();
      showDayCount(0);
      expandDay();
      results.replaceChildren(notice(error?.code==='MODULE_DENIED'?
        'A análise de permutas não está liberada para esta conta.':
        'Não foi possível consultar as permutas do dia. Use Atualizar permutas. Seus ajustes foram mantidos.','error'));
    }finally{
      if(valid()){
        results.removeAttribute('aria-busy');
        ui.tools.inert=ui.progress.inert=results.inert=false;
        day.status();
      }
    }
  }
  async function load() {
    if(ui.day)return loadDay();
    const run=++ticket;
    ui.edit=false;ui.rows=[];
    ui.tools.replaceChildren(navigation());
    ui.results.replaceChildren(notice('Consultando permutas…'));
    ui.results.setAttribute('aria-busy','true');
    try{
      const data=await query('admin-swaps',history()?{period:'year',year}:{period:'upcoming'});
      if(run!==ticket || !visible())return;
      if(!Array.isArray(data.records) || (history() && data.year!==year))throw Error();
      ui.rows=history()?data.records:data.records.slice().sort((a,b)=>a.serviceIso.localeCompare(b.serviceIso));
      if(!history() && !year)year=Number(data.todayIso?.slice(0,4))||yearNow();
      ui.edit=ui.canEdit && data.edit===true;
      ui.mode.replaceChildren(pill(ui.edit?'Consulta e edição':'Somente consulta',ui.edit?'':'blue'));
      ui.tools.append(filters());
      ui.summary=node('p','asw-summary');ui.summary.setAttribute('role','status');
      ui.list=node('ul','asw-list');
      ui.more=button('Mostrar mais','asw-more','adminMore',()=>{limit+=batch;paint();});
      ui.results.replaceChildren(ui.summary,ui.list,ui.more);
      paint();
    }catch(error){
      if(run!==ticket || !visible())return;
      ui.rows=[];ui.edit=false;ui.mode.replaceChildren();
      const denied=error.code==='MODULE_DENIED';
      ui.results.replaceChildren(notice(denied?'O acesso às permutas não está liberado para esta conta.':
        'A lista não pôde ser carregada. Use Atualizar para consultar novamente.','error'));
      if(denied)ui.tools.replaceChildren();
    }finally{
      if(run===ticket && visible())ui.results.setAttribute('aria-busy','false');
    }
  }

  function dismiss(){
    if(!dialog)return;
    dialog.close();dialog.remove();dialog=null;
  }
  function modified(){
    return Boolean(dialog?.querySelector('[name=swapReason]')?.value.trim());
  }
  function close(){
    if(!modified() || dialog.ownerDocument.defaultView.confirm('Descartar a justificativa que você escreveu?'))dismiss();
  }
  function detailBody(row,action){
    const title=node('h2','',action?actionLabels[action]:'Detalhes da permuta');
    title.id='asw-heading';title.tabIndex=-1;
    const exit=button('×','asw-dismiss','adminClose',close);
    exit.setAttribute('aria-label','Fechar');
    const info=div('asw-detail',div('asw-line',node('strong','asw-day',civil(row.serviceIso)),badge(row)),participants(row));
    const panel=div('asw-body',info);
    if(row.conflicts?.length){
      const issues=node('ul','asw-issues',...row.conflicts.map(c=>node('li','',c)));
      panel.append(div('asw-note warn',node('strong','','Conflitos apontados'),issues));
    }else if(Array.isArray(row.conflicts)){
      panel.append(node('p','asw-ok','Sem conflito com outras permutas pendentes ou autorizadas nesta data.'));
    }
    dialog.replaceChildren(div('asw-line asw-top',title,exit),panel);
    dialog.scrollTop=0;
    return panel;
  }
  function details(row,initialAction){
    if(dialog || busy || !ui.rows.includes(row))return;
    dialog=node('dialog','asw-dialog');
    dialog.setAttribute('aria-labelledby','asw-heading');
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    ui.feedback.ownerDocument.body.append(dialog);
    function summary(){
      const panel=detailBody(row);
      const fields=node('dl','asw-fields');
      for(const [title,value] of [['Solicitação',row.requestedAt],['Responsável',row.responsible],
        ['Prazo',[row.deadlineLabel,row.deadlineDetail].filter(Boolean).join(' · ')],
        ['Observações',row.observation],['Motivo registrado',row.cancellationReason]]){
        if(value)fields.append(node('dt','',title),node('dd','',value));
      }
      if(fields.childElementCount)panel.append(fields);
      if(row.eligibilityReason)panel.append(notice(row.eligibilityReason,'warn'));
      const actions=allowed(row);
      if(actions.length){
        const controls=div('asw-actions');
        for(const action of actions)controls.append(button(actionLabels[action],'asw-'+action,'adminAction',()=>decide(row,action,summary),action));
        panel.append(controls);
      }else if(otherPending?.(row.serviceIso))panel.append(notice(otherPending(row.serviceIso),'warn'));
      else if(pending)panel.append(notice('Confira a decisão pendente na lista antes de iniciar outra.','warn'));
      else if(!ui.edit)panel.append(notice('Somente consulta.'));
      if(dialog.open)dialog.querySelector('h2').focus();
    }
    if(initialAction)decide(row,initialAction,dismiss);
    else summary();
    dialog.showModal();
    (dialog.querySelector('[name=swapReason]')||dialog.querySelector('h2')).focus();
  }
  function decide(row,action,summary){
    if(!allowed(row).includes(action))return;
    const panel=detailBody(row,action);
    const revision=row.statusKey!=='pending';
    const required=revision || action==='deny' || action==='cancel';
    if(action==='deny')panel.append(notice('O sistema atual mostrará esta solicitação como cancelada e registrará o indeferimento no motivo.','warn'));
    if(revision)panel.append(notice('Esta decisão altera uma permuta já analisada. Confira o serviço antes de confirmar.','warn'));
    const includeReason=required || action!=='authorize';
    const reason=node('textarea','');
    reason.name='swapReason';reason.rows=3;reason.maxLength=action==='deny'?288:300;
    reason.required=required;reason.autocomplete='off';
    const error=node('p','asw-issue');error.setAttribute('role','alert');
    reason.oninput=()=>{error.textContent='';reason.removeAttribute('aria-invalid');};
    const undo=button('Voltar','asw-review','adminUndo',()=>{
      if(!modified() || dialog.ownerDocument.defaultView.confirm('Descartar a justificativa que você escreveu?'))summary();
    });
    const confirm=button({authorize:'Confirmar autorização',deny:'Confirmar indeferimento',
      cancel:'Confirmar cancelamento',duplicate:'Confirmar duplicidade'}[action],
      'asw-final asw-'+action,'adminConfirm',()=>{
        const elsewhere=otherPending?.(row.serviceIso);
        if(elsewhere){error.textContent=elsewhere;return;}
        if(pending || !allowed(row).includes(action) || !ui.rows.includes(row) || !dialog?.contains(confirm))return;
        const text=reason.value.trim();
        if(required && !text){
          error.textContent='Informe uma justificativa para esta decisão.';reason.setAttribute('aria-invalid','true');reason.focus();return;
        }
        sendDecision(row,action,text,message=>{error.textContent=message;});
      });
    if(includeReason)panel.append(node('label','asw-label',required?'Justificativa':'Observação (opcional)',reason));
    panel.append(error,div('asw-actions',undo,confirm));
    if(includeReason)reason.focus();else dialog.querySelector('h2').focus();
  }
  // Inline authorization and the detailed form share one receipt and one
  // dispatch path. A lost response is never retried as a new decision.
  function sendDecision(row,action,reason,fail){
    if(busy||pending||!visible()||!ui.rows.includes(row)||!allowed(row).includes(action))return;
    const operationId=globalThis.crypto?.randomUUID?.();
    if(!operationId){fail('Não foi possível identificar a tentativa. Nenhuma decisão foi enviada.');return;}
    const {requestId,requestKey,sourceRow,decisionRevision}=row;
    const ref={operationId,requestId,requestKey,sourceRow,decisionRevision,action};
    pending={ref:{...ref,revisionMode:row.statusKey!=='pending'},date:row.serviceIso,checked:false};
    dismiss();
    void submit({...ref,expectedStatus:row.status,reason});
  }

  // Only the first invocation receives a decision body. All follow-up calls
  // use the minimal receipt reference, even after leaving and reopening the tab.
  function showPending(){
    const box=ui.progress;
    box.replaceChildren();
    if(!pending)return;
    if(ui.day && (pending.date!==ui.day.dateIso || pending.ref.revisionMode ||
        !['authorize','deny','cancel','duplicate'].includes(pending.ref.action))){
      box.append(notice('Há uma decisão de '+civil(pending.date)+' aguardando confirmação. Confira o resultado em Central → Permutas.','warn'));
      return;
    }
    const id=pending.ref.operationId;
    const intro=node('strong','',actionLabels[pending.ref.action]+' · '+civil(pending.date));
    const info=node('p','',busy?'Aguarde a confirmação.':pending.checked?
      'O resultado continua pendente. Você pode conferir de novo ou pedir o encerramento da tentativa se não houver registro.':
      'A decisão ainda não foi confirmada. Consulte o resultado antes de enviar outra decisão.');
    info.setAttribute('role','status');
    box.append(intro,info,node('small','','Referência '+id));
    if(!busy && ui.canEdit){
      const line=div('asw-options',button('Consultar resultado','asw-review','adminReceipt',()=>submit()));
      if(pending.checked)line.append(button('Encerrar tentativa sem registro','asw-link','adminResolve',()=>{
        if(ui.feedback.ownerDocument.defaultView.confirm('Conferir novamente e encerrar a tentativa somente se a decisão não tiver sido gravada?'))void submit(null,true);
      }));
      box.append(line);
    }
  }
  async function submit(body=null,resolve=false){
    if(busy || !pending || !visible())return;
    busy=true;
    const {ref}=pending;
    const {day}=ui;
    const payload=body || (resolve?{...ref,resolve:true}:ref);
    ui.feedback.replaceChildren();
    showPending();
    if(day){
      day.status();
      ui.results.setAttribute('aria-busy','true');
    }
    else ui.progress.scrollIntoView({block:'nearest'});
    ui.tools.inert=ui.results.inert=true;
    let state;
    try{
      const result=day?await day.command(body?'swap-write':'swap-receipt',{...payload,dateIso:day.dateIso}):
        await command(body?'admin-swap-write':'admin-swap-receipt',payload);
      if(disposed || pending?.ref!==ref)return;
      if(result.requestId===ref.requestId && result.operationId===ref.operationId)state=result.state;
    }catch(error){
      if(disposed || pending?.ref!==ref)return;
      if(body && error.code==='NOT_SENT')state='notSent';
      if(error.code==='MODULE_DENIED')state='denied';
    }finally{
      busy=false;
      if(ui){
        ui.tools.inert=ui.results.inert=false;
        if(day)ui.results.removeAttribute('aria-busy');
      }
    }
    if(!visible() || pending?.ref!==ref)return;
    if(state==='denied'){
      if(body)pending=null;
      ui.canEdit=false;
      showPending();
      ui.edit=false;ui.rows=[];ui.tools.replaceChildren();ui.mode.replaceChildren();ui.results.replaceChildren();
      if(day){showDayCount(0);expandDay();ui.toggle.disabled=true;}
      inform('Seu acesso a esta operação não está liberado. Atualize para conferir suas permissões.','error');
      day?.status();
      return;
    }
    if(state==='confirmed'){
      pending=null;changed();
      day?.needsRefresh();
      inform(outcomes[ref.action]+(day&&ref.action==='authorize'?' Use Aplicar permutas na escala para efetuar a troca.':''),'success');
    }else if(state==='abandoned' && !body){
      pending=null;
      inform('Tentativa encerrada sem registro. Confira a situação antes de tomar outra decisão.','warn');
    }else if(body && ['conflict','invalid','notSent'].includes(state)){
      pending=null;
      if(state==='conflict')day?.needsRefresh();
      inform(state==='conflict'?'A permuta mudou ou há um impedimento. Revise a situação atual antes de decidir.':
        state==='invalid'?'A decisão foi recusada. Confira as regras e a justificativa.':
        'A conferência parou antes do envio. Nenhuma decisão foi enviada.','error');
    }else{
      if(!body && state==='pending')pending.checked=true;
      showPending();
      if(ui.list && ui.results.contains(ui.list))paint();
      if(day){day.status();ui.progress.scrollIntoView({block:'nearest'});}
      return;
    }
    showPending();
    day?.status();
    void load();
  }
  function render(content,data){
    if(disposed || busy)return;
    dismiss();
    const mode=div('asw-mode');
    const header=div('asw-line',button('← Painel da Central','asw-link','adminBack',back),mode);
    ui={mode,canEdit:data.edit===true,tools:div('asw-tools'),results:div('asw-results'),
      feedback:div('asw-feedback'),progress:div('asw-progress')};
    content.append(div('asw-panel',header,ui.feedback,ui.progress,ui.tools,ui.results));
    showPending();void load();
  }
  function showDayCount(n){
    ui.count.hidden=n===0;
    ui.count.textContent=n?n+(n===1?' pendente':' pendentes'):'';
  }
  function expandDay(expanded=true){
    if(!ui?.day)return;
    ui.results.hidden=!expanded;
    ui.toggle.setAttribute('aria-expanded',String(expanded));
    ui.toggle.title=expanded?'Recolher permutas':'Expandir permutas';
    ui.day.expanded(expanded);
  }
  function renderDay(content,day){
    if(disposed || busy || !day.current())return;
    dismiss();
    const mode=div('asw-mode');
    const refresh=button('Atualizar permutas','asw-link','dayRefresh',()=>{ui.feedback.replaceChildren();void load();});
    refresh.setAttribute('aria-label','Atualizar permutas');
    refresh.title='Atualizar permutas';
    const count=node('span','asw-count');
    count.dataset.dayCount='';
    count.setAttribute('aria-live','polite');
    const toggle=button('Permutas do dia','asw-toggle','dayToggle',()=>expandDay(ui.results.hidden));
    toggle.append(count);
    const results=div('asw-results');
    results.id='bd-day-permutas';
    toggle.setAttribute('aria-controls',results.id);
    const tools=div('asw-controls',mode,refresh);
    ui={day,mode,canEdit:day.edit===true,tools,results,toggle,count,
      feedback:div('asw-feedback'),progress:div('asw-progress')};
    content.append(div('asw-panel',div('asw-line',node('h3','',toggle),tools),ui.feedback,ui.progress,results));
    showDayCount(day.pendingCount);
    expandDay(!day.collapsed);
    showPending();void load();
  }
  function suspend(keepFilters=false){
    ticket++;dismiss();ui=null;
    if(!keepFilters){search=from=to=status='';limit=batch;group='pending';year=null;}
  }
  function reset(){
    disposed=true;suspend();pending=null;
  }
  return {render,renderDay,expandDay,reset,suspend,blocked:()=>busy,dirty:()=>Boolean(pending || modified()),
    pending:()=>Boolean(pending),pendingDate:()=>pending?.date};
}
