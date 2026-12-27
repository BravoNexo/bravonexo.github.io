import { createPeopleHistory } from './people-history.mjs?v=1.25';

const categories={militar:'Militar',colaborador:'Colaborador',visitante:'Visitante'};
export function reasons(type,exit) {
  if(!exit)return [...(type==='visitante'?[]:['Prontidão','Expediente']),
    'Apresentação','Cozinha','Limpeza','Obra','Engenharia','SOS','Outro'];
  return ['Fim do serviço','Serviço',...(type==='visitante'?['Visita']:['Folga','Particular','Fiscalização','Missão Externa']),
    ...(type==='militar'?['TFM']:[]),'SOS','Fim do atendimento','Outro'];
}
const initialDestination=exit=>exit?'Folga':'Prontidão';
function option(label,value=label){
  const o=document.createElement('option');
  o.textContent=label;o.value=value;
  return o;
}
function fillDestinations(select,options,preferred){
  select.replaceChildren(option('Selecione o destino',''),...options.map(label=>option(label)));
  select.value=options.includes(preferred)?preferred:'';
}
function caps(input) {
  const a=input.selectionStart,b=input.selectionEnd;
  const value=input.value.toUpperCase();
  if(value!==input.value) {
    input.value=value;
    input.setSelectionRange(a,b);
  }
}
export function createPeople({node,div,pill,identity,localTime,civilLabel,command,current,go,withVehicle}) {
  // The two pickers are independent. Both lists share the same write lock.
  const stateForView=()=>({generation:0,query:'',notes:'',timer:null,lastRead:0,destination:null,select:null,sync:null});
  const views={access:stateForView(),inside:stateForView(),history:stateForView()};
  let history, modal, pending, notice, dirty=false, busy=false;
  let direction='entrada', category='militar', repaintAccess;
  function setDirection(next) {
    if(next===direction)return;
    direction=next;
    views.access.destination=null;
    repaintAccess?.();
  }
  const matchesDirection=person=>direction===(person?.inside?'saida':'entrada');
  function button(title,kind,click) {
    const b=node('button','pp-btn '+kind,title);
    b.type='button';
    if(click)b.addEventListener('click',click);
    return b;
  }
  function banner(text,kind='') {
    const message=node('p','pp-message '+kind,text);
    message.setAttribute('role','status');
    return message;
  }
  function notesField(value,id) {
    const field=node('textarea','pp-notes');
    field.id=id;field.name='notes';
    field.rows=1;field.maxLength=500;field.autocomplete='off';
    field.placeholder='Até 500 caracteres';
    field.value=value;
    return field;
  }
  // Both lists and walk-in registration share the same request and receipt.
  // A missing reply can only be checked with the original request ID.
  async function send(view,item,values=null) {
    const checking=values===null;
    if(busy || !current(view) || (!!pending)!==checking || (checking && pending.item!==item))return;
    const {person,source,stamp,date}=item,exit=!!person?.inside;
    if(!checking){
      if(view==='access' && (!matchesDirection(person) || (person && person.type!==category)))return;
      const action=person?(exit?'saida':'entrada'):'cadastro';
      if(!reasons(values.type,exit).includes(values.reason))return;
      const notes=views[view].notes.trim();
      if(notes)values={...values,notes};
      pending={title:person?.name||values.name,reason:values.reason,item,view,
        check:{requestId:crypto.randomUUID(),date,action,id:person?.id??null}};
    }
    const {check,title,reason}=pending;
    busy=true;
    notice=null;
    updateControls();
    let result;
    const stop=(text,stale=false)=>{pending=null;return {text,stale};};
    try {
      result=await command(checking?'people-receipt':'people-write',
        checking?check:{...check,source,stamp,...values});
    } catch(error) {
      if(!current(view) || pending?.check!==check)return;
      if(!checking && ['STALE','MODULE_DENIED'].includes(error.code))
        return stop('A função, a pessoa ou o dia de serviço mudou. A movimentação não foi enviada. Atualize para conferir.',true);
      if(!checking && ['INVALID','NOT_SENT','BUSY'].includes(error.code))
        return stop('A solicitação parou antes do envio. Confira os dados e a conexão.');
    } finally {
      busy=false;
    }
    if(!current(view) || pending?.check!==check)return;
    if(result?.requestId===check.requestId) {
      if(result.state==='confirmed'){
        views[view].notes='';
        notice={view,kind:'ok',text:(exit?'Saída registrada':'Entrada registrada')+' · '+title+' · '+reason+
          (result.at?' · '+localTime.format(new Date(result.at)):'')};
        pending=null;
        removeDialog();
        go(view,true,{movement:true});
        return;
      }
      if(result.state==='notes-unavailable')return stop('O registro com observações precisa de atualização. A movimentação não foi gravada. O texto foi preservado.');
      if(result.state==='duplicate')return stop('O documento já tem vínculo ou exige revisão. Procure o cadastro existente ou confira os Cadastros Externos na Central.',true);
      if(result.state==='conflict')return stop('A situação mudou ou já existe um registro. Confira a presença antes de prosseguir.',true);
      if(result.state==='rejected')return stop('O Gestão recusou a movimentação. Confira a função de serviço e os dados informados.',true);
    }
    return {pending:true};
  }
  function updateControls(){
    views.access.sync?.();
    views.inside.sync?.();
  }
  async function quick(button,view,item,values=null){
    if(modal || busy || !button.isConnected || button.disabled || !current(view) || (values?!!pending:!pending))return;
    if(values && view==='access' && !matchesDirection(item.person))return;
    button.disabled=true;
    button.textContent=values?'Registrando…':'Consultando…';
    const problem=await send(view,item,values);
    if(!problem || !current(view))return;
    if(problem.text)notice={view,text:problem.text};
    updateControls();
    go(view,true);
  }
  function feedback(parent,view) {
    if(notice && (!view || notice.view===view))parent.append(banner(notice.text,notice.kind));
    if(!pending || (view && pending.view!==view))return;
    const receipt=pending;
    const box=banner('Ainda falta confirmar a '+(receipt.check.action==='saida'?'saída':'entrada')+' de '+
      receipt.title+' · '+receipt.reason+'. Referência '+receipt.check.requestId+'.');
    const check=button('Consultar resultado','solid',()=>{
      if(receipt===pending)void quick(check,receipt.view,receipt.item);
    });
    box.append(check);
    parent.append(box);
  }
  function removeDialog() {
    modal?.close();
    modal?.remove();
    modal=null;
    dirty=false;
  }
  function openRegistration(item) {
    const view='access',query=views[view].query;
    if(modal || pending || busy || direction!=='entrada' || !current(view))return;
    const title='Cadastrar e registrar entrada',date=item.date;
    const dialog=node('dialog','duty-dialog pp-dialog');
    modal=dialog;
    const form=node('form','');
    const heading=node('h2','',title);
    heading.id='pp-confirm-title';
    dialog.setAttribute('aria-labelledby',heading.id);
    const fields=div('duty-form',node('p','duty-small','Serviço de '+civilLabel(date)+' · '+identity.label));
    const back=button('Voltar','secondary',leave);
    const submit=button(title,'primary');
    submit.type='submit';
    const message=node('p','duty-response');
    message.setAttribute('role','status');
    const add=(label,field)=>fields.append(node('label','pp-field',label,field));
    const select=key=>{const el=node('select','');el.name=key;el.required=true;return el;};
    const input=(key,limit)=>{
      const el=node('input','');
      el.type='text'; el.name=key; el.autocomplete='off'; el.maxLength=limit; el.autocapitalize='characters';
      el.oninput=()=>{caps(el);el.setCustomValidity('');};
      return el;
    };
    const reason=select('reason'),type=select('type'),name=input('name',200),doc=input('document',100);
    const notes=notesField(views.access.notes,'people-register-notes');
    function setReasons(){
      fillDestinations(reason,reasons(type.value,false),reason.value||views.access.destination||initialDestination(false));
    }
    type.append(option('Visitante','visitante'),option('Militar externo','militar'),option('Colaborador','colaborador'));
    type.value=category;
    type.onchange=setReasons;
    name.required=true;
    if(/^[\d.\s/-]+$/.test(query))doc.value=query;
    else if(/^[\p{L} .'-]+$/u.test(query))name.value=query;
    add('Categoria',type);add('Nome',name);add('RG ou documento (opcional)',doc);
    setReasons();add('Destino',reason);
    add('Observações (opcional)',notes);
    fields.append(node('p','duty-small','Cadastro externo no Gestão, sem criar login ou vínculo no Efetivo. Sem documento, confira o nome para evitar um cadastro duplicado.'),
      message,div('duty-actions',back,submit));
    form.append(heading,fields);
    form.oninput=()=>{dirty=true;};
    dialog.append(form);
    let needsRefresh=false;
    function leave() {
      if(busy || (dirty && !pending && !needsRefresh && !window.confirm('Descartar o preenchimento desta movimentação?')))return;
      removeDialog();
      if(needsRefresh || pending)go(view,true);
    }
    dialog.addEventListener('cancel',e=>{e.preventDefault();leave();});
    form.onsubmit=async event=>{
      event.preventDefault();
      if(busy || needsRefresh || modal!==dialog || !current(view))return;
      if(!pending && !name.value.trim()) {
        name.setCustomValidity('Informe o nome.');name.reportValidity();return;
      }
      submit.disabled=back.disabled=true;
      for(const field of [reason,type,name,doc,notes])field.disabled=true;
      if(!pending)views.access.notes=notes.value;
      message.textContent=pending?'Consultando o registro original…':'Conferindo a situação e registrando no Gestão…';
      const problem=await send(view,item,pending?null:{type:type.value,reason:reason.value,
        name:name.value.trim().toUpperCase(),document:doc.value.trim().toUpperCase()});
      if(!problem || modal!==dialog || !current(view))return;
      updateControls();
      needsRefresh=!!problem.stale;
      submit.disabled=needsRefresh;
      back.disabled=false;
      for(const field of [reason,type,name,doc,notes])field.disabled=needsRefresh || !!pending;
      submit.textContent=pending?'Consultar resultado':title;
      if(needsRefresh)back.textContent='Voltar e atualizar';
      message.textContent=problem.text||'O Gestão ainda não confirmou. Consulte o resultado sem repetir o registro. Referência '+pending.check.requestId+'.';
    };
    document.body.append(dialog);
    dialog.showModal();
  }

  function personInfo(row) {
    return categories[row.type]+(row.document?' · '+(row.type==='militar'?'RG ':'Doc. ')+row.document:'');
  }
  function actionButton(person,source,page) {
    const action=person?(person.inside?'saida':'entrada'):'cadastro';
    const view=source?.view==='people-inside'?'inside':'access';
    const item={person,source,date:page.date,stamp:person?person.stamp:page.stamp};
    const b=button(person?(person.inside?'Registrar saída':'Registrar entrada'):'Cadastrar e registrar entrada',
      person?.inside?'out':'solid',event=>{
        if(!b.isConnected || b.disabled || event.detail>1 || modal || busy || pending || !current(view))return;
        if(!person)return openRegistration(item);
        const reason=views[view].select?.value;
        if(!reasons(person.type,person.inside).includes(reason))return;
        void quick(b,view,item,{type:person.type,reason,name:'',document:''});
      });
    b.dataset.peopleAction=action;
    if(person)b.dataset.peopleType=person.type;
    b.disabled=!!pending;
    return b;
  }
  function rowFor(person,source,page,inside) {
    const heading=node('strong','',person.name);
    const info=div('pp-info',heading,node('span','',personInfo(person)));
    if(person.plate)info.append(node('span','pp-plate','Placa · '+person.plate));
    if(person.inside)info.append(node('span','',person.at?'Entrada · '+localTime.format(new Date(person.at)):'Na unidade'));
    else if(!inside)info.append(node('span','','Fora da unidade'));
    const row=node('li','pp-person'+(person.inside?' in':''),info);
    if(page.canWrite && person.stamp) {
      if(!inside && !matchesDirection(person)) {
        info.append(node('span','pp-direction-warning',person.inside?
          'Já está na unidade. Selecione Saída.':'Selecione Entrada para esta pessoa.'));
        return row;
      }
      const individual=actionButton(person,source,page);
      const detail=node('span','pp-move-detail');
      if(inside)info.children[1].append(detail);
      else info.append(detail);
      if(person.type==='militar' && withVehicle && (!inside || source.query)) {
        const vehicle=button('Com veículo','vehicle',()=>{
          const view=inside?'inside':'access';
          if(busy || modal || pending || !current(view) || (!inside && !matchesDirection(person)))return;
          if(views[view].notes.trim() && !window.confirm('As observações ficam no formulário individual e não serão enviadas com o veículo. Continuar?'))return;
          withVehicle(person,source,inside?undefined:direction);
        });
        vehicle.setAttribute('aria-label','Com veículo · '+person.name);
        vehicle.dataset.withVehicle='';
        vehicle.disabled=!!pending;
        row.append(div('pp-options',individual,vehicle));
      } else row.append(individual);
    }
    else if(page.canWrite)row.append(pill('Conferir cadastro','grey'));
    return row;
  }
  async function initial(view,force) {
    if(!force && !views[view].notes.trim())views[view].query='';
    if(view==='history')return {now:null};
    return command('people-inside',{query:view==='inside'?views.inside.query:'',cursor:null});
  }
  function render(container,start,view) {
    suspend(view);
    const slot=views[view],version=slot.generation;
    const live=()=>slot.generation===version && current(view);
    let query=slot.query;
    slot.lastRead=Date.now();
    feedback(container,view);
    if(notice?.view===view)notice=null;
    const success=container.querySelector('.pp-message.ok');
    if(view==='history') {
      history=createPeopleHistory({node,div,pill,command,current:live,localTime,civilLabel,now:start.now});
      container.append(history.element);
      return;
    }
    const inside=view==='inside';
    const heading=node('h2','',inside?'Pessoas na unidade':'Controle de acesso');
    const total=node('strong','',String(start.total));
    const metric=node(inside?'span':'button','pp-count',total,' na unidade');
    if(!inside) {
      metric.type='button';
      metric.onclick=()=>go('inside');
      metric.setAttribute('aria-label','Ver pessoas na unidade');
    }
    const access=div('pp-surface',div('pp-head',heading,metric));
    const field=node('input','');
    field.type='search';field.id=inside?'people-inside-query':'people-query';field.autocomplete='off';field.autocapitalize='characters';
    field.maxLength=100;field.value=query;
    field.placeholder=inside?'Filtrar por nome ou RG':'Nome, RG ou placa';
    const label=node('label','pp-key',inside?'Buscar na lista':'Movimentação individual');
    label.htmlFor=field.id;
    const bar=div('pp-search',label,field);
    const destination=node('select','');
    destination.id=inside?'people-inside-destination':'people-destination';
    destination.name='reason';
    const destinationLabel=node('label','pp-key',inside?'Destino da saída':'Destino');
    destinationLabel.htmlFor=destination.id;
    const picker=div('pp-destination',destinationLabel,destination);
    const notes=notesField(slot.notes,inside?'people-inside-notes':'people-notes');
    const notesLabel=node('label','pp-key','Observações (opcional)');
    notesLabel.htmlFor=notes.id;
    const annotation=div('pp-annotation',notesLabel,notes);
    notes.oninput=()=>{
      if(!live() || pending || busy)return;
      slot.notes=notes.value;
      success?.remove();
    };
    const filters=inside?div('pp-filters',picker,bar,annotation):div('pp-filters',bar,picker,annotation);
    const exit=()=>inside || direction==='saida';
    slot.select=destination;
    const area=div('pp-results');
    const state=node('p','pp-hint');
    state.setAttribute('role','status');
    const permissions=div('pp-permission');
    const buttons=div('pp-types');
    if(!inside) {
      buttons.id='people-category';
      buttons.setAttribute('role','group');
      buttons.setAttribute('aria-label','Categoria de Pessoa');
      for(const [value,title] of Object.entries(categories)){
        const choice=button(title,'',()=>{
          if(!live() || busy || pending || modal || value===category)return;
          category=value;
          slot.destination=null;
          updateCategory();
          refreshSearch(false);
        });
        choice.dataset.peopleCategory=value;
        buttons.append(choice);
      }
      access.append(div('pp-category',node('span','pp-key','Categoria de Pessoa'),buttons));
      updateCategory();
    }
    function updateCategory(){
      for(const choice of buttons.children)
        choice.setAttribute('aria-pressed',String(choice.dataset.peopleCategory===category));
      field.placeholder=category==='militar'?'Nome, RG ou placa':'Nome ou documento';
    }
    let writable=false;
    function showMode(page) {
      writable=!!page.canWrite;
      picker.hidden=annotation.hidden=!writable;
      permissions.replaceChildren();
      if(!writable)permissions.append(banner('Somente consulta. O registro depende da sua função na Guarda e das permissões do Gestão.'));
    }
    // There is just one selector per list. Never translate a visitor's
    // incompatible destination into a different reason on the user's behalf.
    function sync(){
      const locked=!!pending || busy;
      if(notes.value!==slot.notes)notes.value=slot.notes;
      destination.disabled=notes.disabled=locked || !writable;
      for(const choice of buttons.children)choice.disabled=locked;
      field.disabled=busy;
      for(const el of area.querySelectorAll('[data-with-vehicle],[data-people-action=cadastro]'))
        el.disabled=locked || !writable;
      for(const el of area.querySelectorAll('[data-people-type]')){
        const type=el.dataset.peopleType,valid=reasons(type,exit()).includes(destination.value);
        el.disabled=locked || !writable || !valid;
        const line=el.closest('.pp-person').querySelector('.pp-move-detail');
        line.classList.toggle('pp-direction-warning',!valid);
        line.textContent=valid?(inside?' · ':'Destino · ')+destination.value:
          (inside?' · ':'')+'Selecione um destino válido para '+categories[type].toLowerCase()+'.';
        el.setAttribute('aria-label',el.textContent+' · '+el.closest('.pp-person').querySelector('strong').textContent+
          (valid?' · Destino '+destination.value:''));
      }
    }
    slot.sync=sync;
    function options(){
      const types=new Set(Array.from(area.querySelectorAll('[data-people-type]'),el=>el.dataset.peopleType));
      const choices=inside?Object.keys(categories).filter(t=>!types.size || types.has(t)).flatMap(t=>reasons(t,true)):
        reasons(category,exit());
      fillDestinations(destination,[...new Set(choices)],slot.destination??initialDestination(exit()));
      sync();
    }
    destination.onchange=()=>{
      if(!live() || pending || busy)return;
      success?.remove();
      slot.destination=destination.value;
      sync();
    };
    showMode(start);
    access.append(permissions,filters,state,area);
    container.append(access);
    options();
    let serial=0,list,seen,more,visitorPage;
    const rows=[];
    function visitorOption() {
      more.querySelector('.pp-visitor')?.remove();
      if(visitorPage && direction==='entrada') {
        more.append(div('pp-visitor',
          node('p','pp-hint','Confira o nome e o documento antes de cadastrar. Para militares do efetivo, confira o RG.'),
          actionButton(null,null,visitorPage)));
      }
    }
    if(!inside)repaintAccess=()=>{
      // Only re-render the loaded results. Keep the cursor, search and pending receipt intact.
      if(!live())return;
      success?.remove();
      if(!list || !area.contains(list))return options();
      list.replaceChildren(...rows.map(({row,source,page})=>rowFor(row,source,page,false)));
      visitorOption();
      options();
    };
    const action=inside?'people-inside':'people-search';
    function resetList() {
      rows.length=0;visitorPage=null;
      seen=new Set();
      list=node('ul','pp-list');
      more=div('pp-more');
      area.replaceChildren(list,more);
    }
    function display(page,cursor) {
      if(!cursor)resetList();
      showMode(page);
      if(inside)total.textContent=String(page.total);
      more.replaceChildren();
      for(const warning of page.warnings)more.append(banner(warning));
      for(const row of page.rows) {
        if(!inside && row.type!==category)continue;
        if(seen.has(row.id))continue;
        seen.add(row.id);
        const source={view:action,query,cursor,...(inside?{}:{category})};
        if(!inside)rows.push({row,source,page});
        list.append(rowFor(row,source,page,inside));
      }
      if(!seen.size) {
        state.textContent=inside?(query?'Ninguém encontrado nesta lista.':'Não há pessoas registradas dentro da unidade.'):
          'Nenhum cadastro encontrado para esta busca.';
        if(!inside && page.canWrite && page.stamp && !page.cursor) {
          visitorPage=page;
          visitorOption();
        }
      } else {
        const count=seen.size;
        state.textContent=count+(count===1?' pessoa':' pessoas')+(inside?' na lista':' na busca')+(page.cursor?' · há mais resultados':'');
      }
      options();
      if(page.cursor)more.append(button('Carregar mais','plain',()=>void search(page.cursor)));
    }
    function emptySearch() {
      area.replaceChildren();
      state.textContent=category==='militar'?'Digite pelo menos 2 caracteres do nome ou RG, ou 3 da placa.':
        'Digite pelo menos 2 caracteres do nome ou documento.';
    }
    async function search(cursor=null) {
      if(!live())return;
      const attempt=++serial;
      if(!inside && query.length<2)return emptySearch();
      if(cursor)more.replaceChildren();else resetList();
      state.textContent='Consultando o Gestão…';
      try {
        const result=await command(action,{query,cursor,...(inside?{}:{category})});
        if(!live() || serial!==attempt)return;
        if(cursor && (start.date!==result.date || start.canWrite!==result.canWrite)) {
          state.textContent='A equipe ou a data mudou. Use Atualizar para conferir a lista.';
          area.replaceChildren();
          return;
        }
        slot.lastRead=Date.now();
        display(result,cursor);
      } catch(error) {
        if(!live() || serial!==attempt)return;
        if(error.code==='MODULE_DENIED')area.replaceChildren();
        state.textContent=error.code==='MODULE_DENIED'?'Consulta indisponível para sua conta.':'Não foi possível consultar agora.';
        area.append(button('Tentar novamente','plain',()=>void search()));
      }
    }
    function refreshSearch(debounce) {
      success?.remove();
      ++serial;clearTimeout(slot.timer);
      area.replaceChildren();options();
      if(!inside && query.length<2)return emptySearch();
      state.textContent='Buscando…';
      if(debounce)slot.timer=setTimeout(()=>void search(),300);
      else void search();
    }
    field.oninput=()=>{
      if(!live())return;
      caps(field);
      slot.query=query=field.value.trim();
      refreshSearch(true);
    };
    field.onkeydown=e=>{
      if(live() && e.key==='Enter' && !e.isComposing){e.preventDefault();clearTimeout(slot.timer);void search();}
    };
    if(inside)display(start,null);
    else if(query)void search();
    else emptySearch();
  }
  function suspend(view) {
    if(view===undefined) {
      for(const key of Object.keys(views))suspend(key);
      return;
    }
    const slot=views[view];
    if(!slot)return;
    slot.generation++;
    clearTimeout(slot.timer);
    slot.timer=slot.select=slot.sync=null;
    if(view==='access')repaintAccess=null;
    if(view==='history'){history?.dispose();history=null;}
  }
  function resetSearch() {
    for(const key of ['access','inside']) {
      suspend(key);
      // A confirmed movement in the other list must not detach a draft from its search.
      if(views[key].notes.trim())continue;
      views[key].query='';
      views[key].lastRead=0;
      views[key].destination=null;
    }
  }
  return {initial,render,suspend,feedback,resetSearch,setDirection,pendingView:()=>pending?.view??null,
    refreshHistory:group=>history?.refresh(group)??false,
    onReturn(view){
      if(!modal && !pending && ['access','inside'].includes(view) && current(view) &&
        !views[view].query && Date.now()-views[view].lastRead>30000)go(view,true);
    },
    busy:()=>busy || !!modal,unsaved:()=>!!pending || dirty || !!(views.access.notes.trim() || views.inside.notes.trim()),pending:()=>!!pending,
    dispose(){views.access.notes=views.inside.notes='';category='militar';
      resetSearch();suspend('history');removeDialog();pending=null;notice=null;busy=false;}
  };
}
