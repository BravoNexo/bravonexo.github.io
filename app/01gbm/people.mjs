import { createPeopleHistory } from './people-history.mjs?v=1.7';

const categories={militar:'Militar',colaborador:'Colaborador',visitante:'Visitante'};
export function reasons(type,exit) {
  if(!exit)return [...(type==='visitante'?[]:['Prontidão','Expediente']),
    'Apresentação','Cozinha','Limpeza','Obra','Engenharia','SOS','Outro'];
  return ['Fim do serviço','Serviço',...(type==='visitante'?['Visita']:['Folga','Particular','Fiscalização','Missão Externa']),
    ...(type==='militar'?['TFM']:[]),'SOS','Fim do atendimento','Outro'];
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
  // Both searches can stay open together. Only a dialog and its receipt are shared.
  const stateForView=()=>({generation:0,query:'',timer:null,lastRead:0});
  const views={access:stateForView(),inside:stateForView(),history:stateForView()};
  let history, modal, pending, notice, dirty=false, busy=false;
  let direction='entrada', repaintAccess;
  function setDirection(next) {
    if(next===direction)return;
    direction=next;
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
  function feedback(parent,view) {
    if(notice && (!view || notice.view===view))parent.append(banner(notice.text,'ok'));
    if(!pending || (view && pending.view!==view))return;
    const receipt=pending;
    const box=banner('Ainda falta confirmar a movimentação de '+receipt.title+'. Referência '+receipt.check.requestId+'.');
    box.append(button('Consultar resultado','solid',()=>{
      if(receipt===pending)open(receipt.item,true,view||receipt.view);
    }));
    parent.append(box);
  }
  function removeDialog() {
    modal?.close();
    modal?.remove();
    modal=null;
    dirty=false;
  }
  function open(item,recover=false,view=item.source?.view==='people-inside'?'inside':'access') {
    if(modal || busy || !!pending!==recover || !current(view))return;
    const {person,date,source,stamp}=item,query=views[view].query;
    if(!recover && view==='access' && !matchesDirection(person))return;
    const create=!person, exit=!!person?.inside;
    const action=create?'cadastro':exit?'saida':'entrada';
    const title=create?'Cadastrar e registrar entrada':exit?'Registrar saída':'Registrar entrada';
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
    const option=(text,value)=>{const o=node('option','',text);o.value=value;return o;};
    const reason=select('reason'), type=select('type'), name=input('name',200), doc=input('document',100);
    function setReasons() {
      reason.replaceChildren(option('Selecione o motivo',''),
        ...reasons(person?.type||type.value,exit).map(m=>option(m,m)));
    }
    if(recover) {
      fields.append(node('strong','pp-confirm-name',pending.title),node('p','duty-small',pending.reason));
      submit.textContent='Consultar resultado';
    } else {
      if(create) {
        type.append(option('Visitante','visitante'),option('Militar externo','militar'),option('Colaborador','colaborador'));
        type.onchange=setReasons;
        name.required=true;
        if(/^[\d.\s/-]+$/.test(query))doc.value=query;
        else if(/^[\p{L} .'-]+$/u.test(query))name.value=query;
        add('Categoria',type);add('Nome',name);add('RG ou documento (opcional)',doc);
        fields.append(node('p','duty-small','Cadastro externo no Gestão, sem criar login ou vínculo no Efetivo. Sem documento, confira o nome para evitar um cadastro duplicado.'));
      } else {
        fields.append(node('strong','pp-confirm-name',person.name),node('p','duty-small',personInfo(person)));
        if(person.plate)fields.append(node('p','pp-plate','Placa consultada · '+person.plate));
      }
      setReasons();add('Motivo da '+(exit?'saída':'entrada'),reason);
      fields.append(node('p','duty-prompt','O Gestão registrará o horário atual. Esta ação movimenta somente a pessoa. A situação do veículo permanece igual.'));
    }
    fields.append(message,div('duty-actions',back,submit));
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
    function lock(state) {
      busy=state;submit.disabled=state;back.disabled=state;
      for(const field of [reason,type,name,doc])field.disabled=state || !!pending;
    }
    function unresolved() {
      lock(false);
      message.textContent='O Gestão ainda não confirmou. Consulte o resultado sem repetir o registro. Referência '+pending.check.requestId+'.';
      submit.textContent='Consultar resultado';
    }
    function stopped(text,stale=false) {
      pending=null;
      lock(false);
      needsRefresh=stale;
      submit.disabled=stale;
      submit.textContent=title;
      message.textContent=text;
      if(stale)back.textContent='Voltar e atualizar';
    }
    form.onsubmit=async event=>{
      event.preventDefault();
      if(busy || needsRefresh || modal!==dialog || !current(view))return;
      const checking=!!pending;
      if(!checking && create && !name.value.trim()) {
        name.setCustomValidity('Informe o nome.');name.reportValidity();return;
      }
      if(!pending)pending={title:person?.name||name.value.trim().toUpperCase(),reason:reason.value,item,view,
        check:{requestId:crypto.randomUUID(),date,action,id:person?.id??null}};
      const {check}=pending;
      const payload=checking?check:{...check,source,type:person?.type||type.value,stamp,reason:reason.value,
        name:create?name.value.trim().toUpperCase():'',document:create?doc.value.trim().toUpperCase():''};
      lock(true);
      notice=null;
      message.textContent=checking?'Consultando o registro original…':'Conferindo a situação e registrando no Gestão…';
      try {
        const result=await command(checking?'people-receipt':'people-write',payload);
        if(modal!==dialog || !current(view))return;
        if(result?.requestId!==check.requestId)return unresolved();
        if(result.state==='confirmed') {
          notice={view,text:(exit?'Saída registrada':'Entrada registrada')+' · '+pending.title+
            (result.at?' · '+localTime.format(new Date(result.at)):'')};
          pending=null;busy=false;
          removeDialog();
          resetSearch();
          go(view,true,{movement:true});
        } else if(result.state==='duplicate') {
          stopped('O documento já tem vínculo ou exige revisão. Procure o cadastro existente ou confira os Cadastros Externos na Central.',true);
        } else if(result.state==='conflict') {
          stopped('A situação mudou ou já existe um registro. Atualize e confira a presença antes de prosseguir.',true);
        } else if(result.state==='rejected') {
          stopped('O Gestão recusou a movimentação. Confira a função de serviço e os dados informados.',true);
        } else unresolved();
      } catch(error) {
        if(modal!==dialog || !current(view))return;
        if(checking)return unresolved();
        if(['STALE','MODULE_DENIED'].includes(error.code))
          stopped('A função, a pessoa ou o dia de serviço mudou. A movimentação não foi enviada. Atualize para conferir.',true);
        else if(['INVALID','NOT_SENT','BUSY'].includes(error.code))
          stopped('A solicitação parou antes do envio. Confira os dados e a conexão.');
        else unresolved();
      }
    };
    document.body.append(dialog);
    dialog.showModal();
    if(recover)form.requestSubmit();
  }

  function personInfo(row) {
    return categories[row.type]+(row.document?' · '+(row.type==='militar'?'RG ':'Doc. ')+row.document:'');
  }
  function actionButton(person,source,page) {
    const action=person?(person.inside?'saida':'entrada'):'cadastro';
    const b=button(person?(person.inside?'Registrar saída':'Registrar entrada'):'Cadastrar e registrar entrada',
      person?.inside?'out':'solid',()=>open({person,source,date:page.date,stamp:person?person.stamp:page.stamp}));
    b.dataset.peopleAction=action;
    if(person)b.setAttribute('aria-label',b.textContent+' · '+person.name);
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
      if(person.type==='militar' && withVehicle && (!inside || source.query)) {
        const vehicle=button('Com veículo','vehicle',()=>{
          if(!modal && !pending && current(inside?'inside':'access') && (inside || matchesDirection(person)))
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
    if(!force)views[view].query='';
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
    const area=div('pp-results');
    const state=node('p','pp-hint');
    state.setAttribute('role','status');
    const permissions=div('pp-permission');
    function showMode(page) {
      permissions.replaceChildren();
      if(!page.canWrite)permissions.append(banner('Somente consulta. O registro depende da sua função na Guarda e das permissões do Gestão.'));
    }
    showMode(start);
    access.append(permissions,bar,state,area);
    container.append(access);
    let serial=0,list,seen,more,visitorPage;
    const rows=[];
    function visitorOption() {
      more.querySelector('.pp-visitor')?.remove();
      if(visitorPage && direction==='entrada') {
        more.append(div('pp-visitor',
          node('p','pp-hint','Para visitantes, colaboradores ou militares de fora do efetivo, confira o nome e o documento antes de cadastrar.'),
          actionButton(null,null,visitorPage)));
      }
    }
    if(!inside)repaintAccess=()=>{
      // Only re-render the loaded results. Keep the cursor, search and pending receipt intact.
      if(!live() || !list || !area.contains(list))return;
      list.replaceChildren(...rows.map(({row,source,page})=>rowFor(row,source,page,false)));
      visitorOption();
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
        if(seen.has(row.id))continue;
        seen.add(row.id);
        const source={view:action,query,cursor};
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
      if(page.cursor)more.append(button('Carregar mais','plain',()=>void search(page.cursor)));
    }
    function emptySearch() {
      area.replaceChildren();
      state.textContent='Digite pelo menos 2 caracteres do nome ou RG, ou 3 da placa.';
    }
    async function search(cursor=null) {
      if(!live())return;
      const attempt=++serial;
      if(!inside && query.length<2)return emptySearch();
      if(cursor)more.replaceChildren();else resetList();
      state.textContent='Consultando o Gestão…';
      try {
        const result=await command(action,{query,cursor});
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
    field.oninput=()=>{
      if(!live())return;
      caps(field);
      slot.query=query=field.value.trim();
      ++serial;clearTimeout(slot.timer);
      area.replaceChildren();
      if(!inside && query.length<2)return emptySearch();
      state.textContent='Buscando…';
      slot.timer=setTimeout(()=>void search(),300);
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
    slot.timer=null;
    if(view==='access')repaintAccess=null;
    if(view==='history'){history?.dispose();history=null;}
  }
  function resetSearch() {
    for(const key of ['access','inside']) {
      suspend(key);
      views[key].query='';
      views[key].lastRead=0;
    }
  }
  return {initial,render,suspend,feedback,resetSearch,setDirection,pendingView:()=>pending?.view??null,
    onReturn(view){
      if(!modal && !pending && ['access','inside'].includes(view) && current(view) &&
        !views[view].query && Date.now()-views[view].lastRead>30000)go(view,true);
    },
    busy:()=>!!modal,unsaved:()=>!!pending || dirty,pending:()=>!!pending,
    dispose(){resetSearch();suspend('history');removeDialog();pending=null;notice=null;busy=false;}
  };
}
