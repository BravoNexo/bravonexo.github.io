import {renderAccessMonitor} from './access-monitor.mjs?v=1.43';

// The Central owns both the plan and each activation. Nothing is persisted in the browser.
const levels={consulta:'Consulta',editor:'Editor',administrador:'Administrador'};
const statuses={pending_first_access:'Primeiro acesso pendente',blocked:'Conta bloqueada',
  outside_unit:'Fora da unidade',missing_binding:'Sem vínculo'};
const rasLabels={ready:'RAS compatível',missing:'RAS sem cadastro',mismatch:'RAS divergente',
  duplicate:'RAS duplicado',blocked:'RAS bloqueado',unavailable:'RAS indisponível'};
const appActions={
  grant:{enabled:true,title:'Liberar acesso',review:'Revisar liberação',success:'Acesso ao Unificado liberado para ',
    description:'O acesso ao Unificado inclui as áreas pessoais e Serviço. As permissões já ativas na Central também serão respeitadas.'},
  preauthorize:{pre:true,enabled:true,title:'Pré-autorizar',review:'Revisar pré-autorização',success:'Pré-autorização registrada para ',
    description:'Após concluir o primeiro acesso, o militar poderá entrar no Unificado se o vínculo, o contato e a unidade continuarem válidos. As permissões da Central serão mantidas.'},
  withdraw:{pre:true,enabled:false,title:'Retirar pré-autorização',review:'Revisar retirada',success:'Pré-autorização retirada para ',
    description:'Concluir o primeiro acesso deixará de liberar o Unificado automaticamente. As contas e as permissões da Central serão mantidas.'},
  revoke:{enabled:false,title:'Suspender acesso',review:'Revisar suspensão',success:'Acesso ao Unificado suspenso para ',
    description:'Os selecionados perderão o acesso ao Unificado. As contas, as permissões da Central e os demais aplicativos serão mantidos.'}
};
const readOnly=new Set(['ras.fila','ras.oportunidades','ras.saldos','ras.relatorios','guarda.movimentacoes','viaturas.livro']);
const notes={
  'escalas.montagem':'Inclui Serviços Extras.',
  'escalas.alas':'Inclui o planejamento mensal.',
  'militares.ferias':'Inclui os afastamentos de férias.',
  'militares.licencas':'Demais afastamentos.',
  'ras.administracao':'Inclui oportunidades, cotas, ciclos e cancelamentos.',
  'escalas.oficiais':'Na Central original.',
  'boletins.notas':'Na Central original.',
  'guarda.cadastros':'Na Central original.',
  'guarda.movimentacoes':'Inclui o indicador de livros da Guarda.',
  'viaturas.livro':'Inclui o indicador de livros do Encarregado.',
  'viaturas.frota':'Na Central original.'
};
const modeOf=({view,edit})=>edit?'edit':view?'view':'none';
const modes={none:'Sem acesso',view:'Consulta',edit:'Edição'};
const nameOf=u=>u.name+(u.rg?' · RG '+u.rg:'');
const rightName=a=>a.group+' · '+a.label;

export function createAccessManagement({node,div,pill,command,current,back}){
  let root,sequence=0,timer,search='',dialog,changed=false,busy=false,pending=null,refreshMonitor=null;
  const valid=t=>t===sequence && current();
  const blocked=()=>busy || !!pending;
  const dirty=()=>changed || blocked() || !!dialog?.open;
  const canLeave=()=>!blocked() && !dialog?.open &&
    (!changed || window.confirm('Descartar as alterações de acesso ainda não salvas?'));
  function reset(){
    ++sequence; clearTimeout(timer); dialog?.close(); dialog=null; root=null;
    search=''; changed=busy=false; pending=null; refreshMonitor=null;
  }
  function button(label,fn,style=''){
    const b=node('button','bn-ac-btn '+style,label);
    b.type='button';
    b.addEventListener('click',fn);
    return b;
  }
  function message(value,tone=''){
    const m=node('p','bn-ac-msg '+tone,value);
    m.setAttribute('role',tone==='error'?'alert':'status');
    return m;
  }
  function select(label,options,value){
    const box=node('select','');
    box.setAttribute('aria-label',label);
    for(const [id,name] of Object.entries(options))box.add(new Option(name,id));
    box.value=value;
    return box;
  }
  function field(label,input){return node('label','bn-ac-field',node('span','',label),input);}
  function errorText(error){
    if(error?.code==='MODULE_DENIED')return 'Acesso indisponível. Confira sua autorização e o vínculo do militar.';
    if(error?.code==='STALE')return 'Esta configuração mudou. Reabra o militar para conferir as permissões atuais.';
    return 'Não foi possível consultar as permissões agora.';
  }
  function sections(selected){
    const tabs=div('bn-ac-tabs');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Tipo de acesso');
    for(const [id,name,open] of [
      ['central','Permissões da Central',()=>list()],
      ['app','Acesso ao Unificado',()=>list(true)],
      ['monitor','Acompanhamento',monitor]
    ]){
      const tab=button(name,()=>{if(selected!==id)open();});
      tab.setAttribute('aria-pressed',String(selected===id));
      tabs.append(tab);
    }
    return tabs;
  }
  function monitor(){
    if(!current()||!canLeave())return;
    clearTimeout(timer); ++sequence;
    changed=false;
    const view=div('bn-ac-monitor');
    root.replaceChildren(div('bn-ac-top',sections('monitor'),button('Voltar à Central',back)),view);
    root.scrollIntoView({block:'start'});
    let loading=false,filters={},selection;
    async function load(){
      if(loading||!current()||!root?.contains(view))return;
      loading=true;
      const t=++sequence;
      if(selection)filters=selection();
      selection=null;
      view.replaceChildren(message('Conferindo acessos e pendências…'));
      try{
        const data=await command('access-app-monitor',{});
        if(!valid(t))return;
        if(!Array.isArray(data?.items)||data.items.length!==data.total)throw Error('Catálogo incompleto');
        selection=renderAccessMonitor(view,data,filters);
      }catch(error){
        if(!valid(t))return;
        const text=error?.code==='MODULE_DENIED'?errorText(error):'Não foi possível consultar o acompanhamento dos acessos.';
        view.replaceChildren(message(text,'error'),button('Tentar novamente',load));
      }finally{loading=false;}
    }
    refreshMonitor=load;
    void load();
  }
  function appFilters(initial,input,apply){
    const unit=select('Unidade',{'':'Todas','1º GBM':'1º GBM','DBM 1/1':'DBM 1/1',other:'Outros registros'},initial.unit||'');
    const rank=select('Posto/graduação',{'':'Todos'},'');
    if(initial.rank)rank.add(new Option(initial.rank,initial.rank,false,true));
    unit.className='bn-ac-unit';rank.className='bn-ac-rank';
    const pre=node('input','bn-ac-preonly');
    pre.type='checkbox';pre.checked=initial.preauthorized===true;
    for(const control of [unit,rank,pre])control.addEventListener('change',apply);
    const clear=button('Limpar filtros',()=>{
      input.value=unit.value=rank.value='';pre.checked=false;
      apply();
    });
    return {
      panel:div('bn-ac-filters',field('Unidade',unit),field('Posto/graduação',rank),
        node('label','bn-ac-toggle',pre,'Só pré-autorizados'),clear),
      values:()=>({unit:unit.value,rank:rank.value,...(pre.checked?{preauthorized:true}:{})}),
      update(ranks){
        // Retain an active filter even if the last person with this rank has left.
        const active=rank.value,options=new Set(ranks);
        if(active)options.add(active);
        rank.replaceChildren(new Option('Todos',''),...Array.from(options,r=>new Option(r,r)));
        rank.value=active;
      }
    };
  }
  function list(app=false,notice='',tone='ok',initial={}){
    if(!current()||!canLeave())return;
    clearTimeout(timer); ++sequence;
    root.scrollIntoView({block:'start'});
    changed=false;
    refreshMonitor=null;
    const tabs=sections(app?'app':'central');
    const input=node('input','');
    input.type='search';input.placeholder='Digite o nome ou RG';input.autocomplete='off';input.maxLength=120;
    input.value=search;
    const count=node('strong',''),rows=div('bn-ac-rows'),feedback=div('');
    const more=button('Carregar mais',()=>query(cursor));
    const summary=div('bn-ac-summary',count,node('small','','Em ordem de antiguidade'));
    const card=div('bn-ac-card',div('bn-ac-top bn-ac-search',field('Buscar militar',input),
      button('Voltar à Central',back)),summary,rows,feedback,more);
    const hint=app?'A liberação do Unificado mantém as permissões da Central. A compatibilidade com o RAS é verificada separadamente.':
      'Minha escala, Meu RAS, Minhas permutas e Serviço ficam disponíveis para quem tem acesso ao Unificado. Só as áreas autorizadas aparecem na Central.';
    root.replaceChildren(tabs,message(hint),...(notice?[message(notice,tone)]:[]),card);
    const filters=app?appFilters(initial,input,()=>{
      clearTimeout(timer);search=input.value;void query();
    }):null;
    if(filters)summary.before(filters.panel);
    const batch=app?appSelection(rows,filters):null;
    let cursor=null;
    const result=row=>{
      const label=row.protected?'Administrador principal':statuses[row.status]||
        (row.enabled?'Plano de '+(levels[row.level]||'acesso').toLowerCase():'Sem acesso à Central');
      const identity=div('bn-ac-person',node('strong','',row.name),
        node('small','',[row.rg?'RG '+row.rg:'',row.unit].filter(Boolean).join(' · ')));
      const line=div('bn-ac-result',identity,pill(label,row.protected||row.enabled&&row.status==='ready'?'blue':'bn-ac-muted'));
      if(row.canConfigure && row.id && !row.protected){
        const open=button('Configurar',()=>detail({id:row.id,rg:row.rg}));
        open.setAttribute('aria-label','Configurar '+nameOf(row));line.append(open);
      }
      return line;
    };
    function prepare(after){
      more.hidden=true; feedback.replaceChildren(message('Consultando o efetivo…'));
      if(!after){rows.replaceChildren();count.textContent='';}
      batch?.loading(!after);
    }
    async function query(after=null){
      const t=++sequence;
      prepare(after);
      try{
        const data=await command(app?'access-app-list':'access-list',{search:search.trim(),cursor:after,...filters?.values()});
        if(!valid(t))return;
        feedback.replaceChildren();
        if(batch){
          filters.update(data.ranks);
          batch.loaded(data.items);
        }
        else rows.append(...data.items.map(result));
        cursor=data.nextCursor;
        more.hidden=!cursor;
        count.textContent=rows.childElementCount+' de '+data.total+(data.total===1?' militar':' militares');
        if(!data.total)feedback.append(message('Nenhum militar encontrado.'));
      }catch(error){
        if(!valid(t))return;
        feedback.replaceChildren(message(errorText(error),'error'),button('Tentar novamente',()=>query(after)));
      }
    }
    input.addEventListener('input',()=>{
      clearTimeout(timer);++sequence;search=input.value;
      prepare(null);
      timer=setTimeout(()=>{if(current()&&root?.contains(input))void query();},260);
    });
    input.addEventListener('keydown',e=>{if(e.key==='Enter'){clearTimeout(timer);void query();}});
    void query();
  }
  function appSelection(rows,filters){
    // Selection spans searches and pages but belongs only to this screen and session.
    const selected=new Map(),visible=[],limit=50;
    let action='grant',loading=false;
    const mode=select('Ação no aplicativo',{grant:'Liberar acesso',preauthorize:'Pré-autorizar para o primeiro login',
      withdraw:'Retirar pré-autorização',revoke:'Suspender acesso'},action);
    const mark=button('Selecionar disponíveis',()=>{
      for(const {row} of visible)if(eligible(row))selected.set(row.id,row);
      refresh();
    });
    const alert=div(''),tip=node('small','');
    const actions=div('bn-ac-batch',field('Ação no aplicativo',mode),mark,tip);
    rows.before(actions,alert);
    const counter=node('strong',''),outside=node('small',''),clear=button('Limpar seleção',()=>{selected.clear();refresh();});
    const review=button('',()=>reviewApp(),'main');
    const footer=div('bn-ac-footer bn-ac-batch-footer',div('bn-ac-person',counter,outside),div('bn-ac-controls',clear,review));
    counter.setAttribute('aria-live','polite');
    root.append(footer);
    mode.addEventListener('change',()=>{
      if(!canLeave()){mode.value=action;return;}
      action=mode.value;selected.clear();refresh();
    });
    const revision=row=>appActions[action].pre?row.preRevision:row.appRevision;
    // A residual authorization and an older app admission can share an RG
    // or account. Only compare records that belong to the active operation.
    function otherOperation(row){
      const app=row.canGrant||row.canRevoke,pre=row.canPreauthorize||row.canWithdraw;
      return appActions[action].pre?app&&!pre:pre&&!app;
    }
    const isSelected=row=>eligible(row)&&selected.get(row.id)?.rg===row.rg;
    function eligible(row){
      if(row.protected!==false||!row.id||!row.rg||!Number.isSafeInteger(revision(row))||revision(row)<0)return false;
      switch(action){
        case 'grant':return row.canGrant===true && row.status==='ready' && row.appEnabled===false;
        case 'revoke':return row.canRevoke===true && row.appEnabled===true && row.appRevision>0;
        case 'preauthorize':return row.canPreauthorize===true && row.status==='pending_first_access' &&
          row.appEnabled===false && row.preauthorized===false;
        case 'withdraw':return row.canWithdraw===true && row.preauthorized===true && row.preRevision>0;
        default:return false;
      }
    }
    function refresh(){
      changed=selected.size>0;
      const {enabled,review:label}=appActions[action];
      const remaining=visible.filter(({row})=>eligible(row)&&!selected.has(row.id)).length;
      mark.disabled=loading || !remaining || selected.size+remaining>limit;
      mark.textContent=remaining?'Selecionar disponíveis ('+remaining+')':'Selecionar disponíveis';
      tip.textContent=(action==='preauthorize'?'Acesso liberado somente após confirmar a identidade e entrar. ':'')+
        (selected.size+remaining>limit?'O limite é de 50 militares por vez. Marque os nomes individualmente.':
          'A seleção é mantida entre buscas, filtros e páginas. Até 50 militares por vez.');
      footer.hidden=!changed;
      review.disabled=loading||!changed;
      review.textContent=label;
      review.classList.toggle('negative',!enabled);
      counter.textContent=selected.size+(selected.size===1?' selecionado':' selecionados');
      const hidden=selected.size-visible.filter(({row})=>isSelected(row)).length;
      outside.hidden=loading||hidden<=0;
      outside.textContent=hidden+' fora da lista visível';
      for(const {box,row} of visible){
        box.checked=isSelected(row);
        box.disabled=loading||!eligible(row)||(!box.checked&&selected.size>=limit);
      }
    }
    function rasBadge(row){
      const status=Object.hasOwn(rasLabels,row.rasStatus)?row.rasStatus:'unavailable';
      const badge=pill(rasLabels[status],'bn-ac-ras');
      badge.dataset.status=status;
      return badge;
    }
    const preBadge=row=>row.preStale?pill('Pré-autorização a rever','bn-ac-pre-stale'):pill('Pré-autorizado','blue');
    const profile=row=>[row.rg?'RG '+row.rg:'',row.unit,row.rank].filter(Boolean).join(' · ');
    function append(row){
      const box=node('input','');box.type='checkbox';
      box.setAttribute('aria-label',nameOf(row));
      const name=node('span','bn-ac-person',node('strong','',row.name),node('small','',profile(row)));
      if(row.centralActive)name.append(node('small','bn-ac-existing','Já tem permissões ativas na Central'));
      const label=row.protected?'Administrador principal':row.appEnabled?'App liberado':row.appRevision?'App suspenso':'Sem acesso ao app';
      if(!row.protected && statuses[row.status])name.append(node('small','',statuses[row.status]));
      const badges=node('span','bn-ac-badges');
      if(!row.preauthorized||row.protected||row.appEnabled||row.appRevision)badges.append(pill(label,row.protected?'blue':row.appEnabled?'':'bn-ac-muted'));
      if(row.preauthorized)badges.append(preBadge(row));
      badges.append(rasBadge(row));
      const entry=node('label','bn-ac-choice',box,name,badges);
      box.addEventListener('change',()=>{
        if(!box.checked&&isSelected(row))selected.delete(row.id);
        else if(box.checked&&eligible(row)&&selected.size<limit)selected.set(row.id,row);
        refresh();
      });
      visible.push({box,row});rows.append(entry);
    }
    function reviewApp(){
      if(!current()||blocked()||dialog?.open||loading||!changed)return;
      const people=[...selected.values()];
      if(!people.length||people.length>limit||!people.every(eligible))return;
      const targets=people.map(row=>({id:row.id,rg:row.rg,revision:revision(row)}));
      const {pre,enabled,title,description:effect,success}=appActions[action];
      const count=people.length+(people.length===1?' militar':' militares');
      const names=node('ul','bn-ac-names',...people.map(row=>node('li','',row.name,node('small','',profile(row)),
        row.centralActive?node('small','bn-ac-existing','Central já autorizada'):'',
        row.preStale?preBadge(row):'',
        row.rasStatus!=='ready'?rasBadge(row):'')));
      const description=div('bn-ac-review',message(effect,!enabled||people.some(p=>p.centralActive)?'warn':''));
      if(people.some(row=>row.preStale))description.append(message(
        'Uma pré-autorização a rever não libera o acesso automático. Revise o cadastro e o vínculo antes de autorizar novamente.','warn'));
      const pendingRas=people.filter(row=>row.rasStatus!=='ready').length;
      if(pendingRas)description.append(message(pendingRas+(pendingRas===1?' militar':' militares')+
        ' sem compatibilidade confirmada com o RAS. Esta ação não altera o cadastro do RAS.','warn'));
      description.append(names);
      confirmChange({title,subject:'BravoNexo Unificado · '+count,description,t:sequence,danger:!enabled,
        submit:(requestId,reason,receipt)=>receipt?command(pre?'access-pre-receipt':'access-app-receipt',{requestId}):
          command(pre?'access-pre-save':'access-app-save',{requestId,reason,enabled,targets}),
        matches:r=>r.status!=='saved'||(r.enabled===enabled&&r.count===people.length),
        complete:result=>{
          changed=false;
          if(result.status==='conflict')list(true,'A situação de um ou mais militares mudou. '+
            (pre?'Nenhuma pré-autorização foi alterada':'Nenhum acesso foi alterado')+
            ' neste envio. Revise a lista e selecione novamente.','warn',filters.values());
          else list(true,success+count+'.','ok',filters.values());
        }});
    }
    return {
      loading(resetRows){
        loading=true;
        if(resetRows)visible.length=0;
        refresh();
      },
      loaded(items){
        loading=false;
        for(const row of items){
          const prior=!otherOperation(row)&&(selected.get(row.id)||[...selected.values()].find(p=>p.rg===row.rg));
          if(prior&&(!eligible(row)||['id','rg','name','unit','rank','status','rasStatus','appRevision','preRevision',
              'preauthorized','preStale','centralActive'].some(key=>row[key]!==prior[key]))){
            selected.delete(prior.id);
            alert.replaceChildren(message('Um cadastro selecionado mudou e saiu da seleção. Confira os nomes antes de confirmar.','warn'));
          }
          append(row);
        }
        refresh();
      }
    };
  }
  async function detail(target,notice='',tone='ok',focusArea=null){
    clearTimeout(timer);
    const t=++sequence;
    changed=false;
    const goList=button('Voltar à lista',()=>list());
    goList.dataset.accessList='';
    root.replaceChildren(goList,message('Conferindo os acessos do militar…'));
    try{
      const data=await command('access-detail',target);
      if(!valid(t))return;
      if(data.user.id!==target.id || data.user.rg!==target.rg || !data.user.canConfigure || data.user.protected)throw Error();
      editor(target,data,goList,notice,tone,t,focusArea);
    }catch(error){
      if(!valid(t))return;
      root.replaceChildren(goList,...(notice?[message(notice,tone)]:[]),message(errorText(error),'error'),
        button('Reconsultar acessos',()=>detail(target,notice,tone)));
    }
  }
  function editor(target,{user,areas},goList,notice,tone,t,focusArea){
    const waiting=user.status==='pending_first_access';
    const allowed=node('input','');
    allowed.type='checkbox';allowed.checked=user.enabled;
    const level=select('Nível de acesso',levels,user.level||'consulta');
    const controls=div('bn-ac-settings',node('label','bn-ac-toggle',allowed,'Habilitar Central'),field('Nível de acesso',level));
    const roleHint=node('p','bn-ac-hint');
    const card=div('bn-ac-card',div('bn-ac-top',div('bn-ac-person',node('h2','',user.name),
      node('small','','RG '+user.rg+' · '+user.unit)),goList),controls,roleHint);
    const groups=div('bn-ac-groups'),byGroup=new Map(),fields=[];
    const total=areas.filter(a=>a.effectiveView).length;
    const applied=node('strong','',total===1?'1 área liberada':total+' áreas liberadas');
    const selected=node('span','');
    const badge=div('bn-ac-summary',applied,selected);
    const save=button('Salvar configuração',()=>review(null),'main');
    const discard=button('Desfazer',()=>{if(canLeave())editor(target,{user,areas},goList,'','',t);});
    const warning=message('','warn');
    const bar=div('bn-ac-footer',warning,div('bn-ac-controls',discard,save));
    const top=div('bn-ac-card',badge,node('p','bn-ac-hint','O plano vale também na Central original. Salve e ative cada área desejada. O acesso ao Unificado é separado.'));
    for(const area of areas){
      if(!byGroup.has(area.group)){
        const counter=node('span','');
        const group=node('details','bn-ac-group',node('summary','',area.group,counter));
        group.open=byGroup.size===0 || !window.matchMedia('(max-width:750px)').matches ||
          areas.some(a=>a.group===area.group&&(a.view||a.effectiveView||a.code===focusArea));
        byGroup.set(area.group,{group,counter});groups.append(group);
      }
      const options={...modes};
      if((!waiting&&!area.readyEdit||waiting&&readOnly.has(area.code))&&!area.edit)delete options.edit;
      const box=select(rightName(area),options,modeOf(area));
      const title=div('bn-ac-person',node('strong','',area.label));
      if(notes[area.code])title.append(node('small','',notes[area.code]));
      const state=area.effectiveEdit?'Edição ativa':area.effectiveView?'Consulta ativa':
        waiting?'Aguarda primeiro acesso':!area.readyView?'Indisponível':area.active&&area.view&&user.enabled?
        'Reativação necessária':area.view&&user.enabled?'Aguardando ativação':'Sem acesso';
      const footer=div('bn-ac-status',pill(state==='Sem acesso'?'Sem acesso ativo':state,area.effectiveView?'':'bn-ac-muted'));
      const actions=[];
      if(!waiting && user.revision>0){
        if(user.enabled && area.view && area.readyView && (!area.edit || area.readyEdit) && !area.effectiveView){
          actions.push(button(area.active?'Reativar':'Ativar',()=>review(area,true)));
        }
        if(area.active)actions.push(button('Desativar',()=>review(area,false),'danger'));
      }
      for(const action of actions){
        action.setAttribute('aria-label',action.textContent+' '+rightName(area));
        footer.append(action);
      }
      box.addEventListener('change',update);
      const row=div('bn-ac-area',title,box,footer);
      if(area.code===focusArea)row.append(message(notice,tone));
      byGroup.get(area.group).group.append(row);
      fields.push({area,box,actions,footer,row});
    }
    function update(){
      const configured=fields.filter(f=>f.box.value!=='none').length;
      changed=allowed.checked!==user.enabled || level.value!==(user.level||'consulta') ||
        fields.some(({area,box})=>box.value!==modeOf(area));
      roleHint.textContent=level.value==='consulta'?'Permite apenas consultar as áreas ativadas.':
        'A edição depende da escolha em cada área. Só o administrador principal pode gerenciar acessos.';
      selected.textContent=configured+(configured===1?' área no plano':' áreas no plano');
      for(const [key,{counter}] of byGroup){
        const items=fields.filter(f=>f.area.group===key);
        counter.textContent=items.filter(f=>f.box.value!=='none').length+' de '+items.length+' no plano';
      }
      for(const {area,box,actions,footer} of fields){
        footer.hidden=!area.active&&!area.view&&box.value==='none'&&area.readyView;
        const edit=box.querySelector('option[value="edit"]');
        if(edit)edit.disabled=level.value==='consulta'||!waiting&&!area.readyEdit;
        box.disabled=!allowed.checked||!waiting&&!area.readyView;
        for(const action of actions)action.disabled=changed;
      }
      warning.hidden=!changed;
      warning.textContent=!allowed.checked?'Salvar suspende o acesso à Central e mantém os atalhos pessoais e de Serviço.':
        total?'Ao salvar, as áreas ativas ficarão suspensas até que você as reative uma a uma.':
        waiting?'O plano só poderá ser ativado após o primeiro acesso.':'A liberação de cada área é feita depois de salvar.';
      save.disabled=!changed || allowed.checked&&!configured;
      if(changed&&allowed.checked&&!configured)warning.textContent='Escolha ao menos uma área ou desmarque Habilitar Central.';
      discard.hidden=!changed;bar.hidden=!changed;
    }
    let previous=level.value;
    level.addEventListener('change',()=>{
      if(level.value==='consulta'&&fields.some(f=>f.box.value==='edit')){
        if(!window.confirm('Mudar para Consulta converte as edições do plano em consultas. Continuar?')){
          level.value=previous;return;
        }
        for(const f of fields)if(f.box.value==='edit')f.box.value='view';
      }
      previous=level.value;update();
    });
    allowed.addEventListener('change',update);
    root.replaceChildren(card,...(notice&&!focusArea?[message(notice,tone)]:[]),
      ...(waiting?[message('O militar ainda precisa concluir o primeiro acesso. Você pode preparar o plano agora.','warn')]:[]),
      top,groups,bar);
    update();
    if(focusArea)fields.find(f=>f.area.code===focusArea)?.row.scrollIntoView({block:'center'});
    else window.scrollTo(0,0);

    function review(area,active){
      if(!valid(t)||blocked()||dialog?.open|| (area?changed:!changed))return;
      const title=area?(active?(area.active?'Reativar':'Ativar'):'Desativar')+' área':'Salvar configuração';
      const description=node('div','bn-ac-review');
      if(area){
        description.append(node('strong','',rightName(area)),message(active?
          'O militar terá acesso de '+(area.edit?'edição':'consulta')+' nesta área.':'O acesso a esta área será retirado.',active?'':'warn'));
      }else{
        description.append(node('strong','',allowed.checked?'Central habilitada · '+levels[level.value]:'Central desabilitada'));
        const changes=fields.filter(({area,box})=>box.value!==modeOf(area));
        if(changes.length)description.append(node('ul','',...changes.map(({area,box})=>
          node('li','',rightName(area)+' · '+modes[modeOf(area)]+' → '+modes[box.value]))));
        if(total)description.append(message('Atenção! Salvar suspende todos os acessos atuais à Central. Será preciso reativar cada área desejada.','warn'));
        else description.append(message(allowed.checked?'A ativação de cada área será feita separadamente.':'O militar ficará sem acesso à Central.'));
      }
      confirmChange({title,subject:nameOf(user),description,t,
        submit:(requestId,reason,receipt)=>{
          if(receipt)return command('access-receipt',{requestId,id:user.id,kind:area?'activation':'plan'});
          const data={...target,requestId,reason};
          if(area)Object.assign(data,{area:area.code,planRevision:user.revision,activationRevision:area.activationRevision,active});
          else Object.assign(data,{revision:user.revision,level:level.value,enabled:allowed.checked,
            permissions:fields.map(({area,box})=>({area:area.code,view:box.value!=='none',edit:box.value==='edit'}))});
          return command(area?'access-activate':'access-save',data);
        },
        matches:result=>result.id===user.id,
        complete:result=>{
          if(result.status==='conflict'){
            return detail(target,'A configuração mudou em outra sessão. Nenhuma alteração deste envio foi aplicada. Confira a versão atual.','warn');
          }
          const notice=area?rightName(area)+(active?' ativada.':' desativada.'):
            !allowed.checked?'Acesso à Central desabilitado.':waiting?'Plano salvo. Aguarde o primeiro acesso para ativar as áreas.':
            'Plano salvo. Ative as áreas que deseja liberar.';
          return detail(target,notice,'ok',area?.code);
        }});
    }
  }
  function confirmChange({title,subject,description,t,submit,matches,complete,danger=false}){
    const reason=node('input','');
    reason.autocomplete='off';reason.maxLength=300;reason.required=true;
    reason.placeholder='Informe o motivo da alteração';
    const report=div(''),cancel=button('Voltar',()=>modal.close()),confirm=button(title,()=>send(false),danger?'main negative':'main');
    const controls=div('bn-ac-controls',cancel,confirm);
    const heading=node('h2','',title);
    heading.id='bn-ac-confirm';
    const modal=node('dialog','bn-ac-modal',heading,node('p','bn-ac-target',subject),description,
      field('Motivo para o histórico',reason),report,controls);
    dialog=modal;
    modal.setAttribute('aria-labelledby',heading.id);
    confirm.disabled=true;
    reason.addEventListener('input',()=>{
      const invalid=/[<>\p{C}]/u.test(reason.value);
      confirm.disabled=!reason.value.trim()||invalid;
      report.replaceChildren(...(invalid?[message('Retire os caracteres especiais do motivo.','warn')]:[]));
    });
    modal.addEventListener('cancel',e=>{if(blocked())e.preventDefault();});
    modal.addEventListener('close',()=>{modal.remove();if(dialog===modal)dialog=null;});
    root.append(modal);modal.showModal();reason.focus();
    async function send(receipt){
      if(!valid(t)||busy||!modal.open||receipt!==!!pending)return;
      if(!receipt){
        if(confirm.disabled||!reason.value.trim())return;
        pending=crypto.randomUUID();
      }
      const requestId=pending;
      busy=true;reason.disabled=cancel.disabled=confirm.disabled=true;
      controls.hidden=true;
      report.replaceChildren(message(receipt?'Consultando a confirmação…':'Salvando…'));
      let result;
      try{
        result=await submit(requestId,reason.value.trim(),receipt);
        if(!valid(t))return;
        if(result?.requestId!==requestId||!['saved','conflict','not_found'].includes(result.status)||!matches(result))throw Error();
      }catch(error){
        if(!valid(t))return;
        busy=false;
        if(!receipt&&['INVALID','NOT_SENT','MODULE_DENIED','STALE'].includes(error?.code)){
          pending=null;
          const msg=error.code==='INVALID'?'Revise os dados e o motivo.':error.code==='NOT_SENT'?
            'A solicitação parou antes do envio. Revise e tente novamente.':errorText(error);
          report.replaceChildren(message(msg,'error'));
          controls.replaceChildren(cancel);controls.hidden=cancel.disabled=false;
        }else{
          report.replaceChildren(message('A confirmação ainda não chegou. Consulte a tentativa original para evitar um novo envio.','warn'),
            node('small','','Referência '+requestId));
          controls.replaceChildren(button('Consultar resultado',()=>send(true),'main'));
          controls.hidden=false;
        }
        return;
      }
      pending=null;busy=false;
      if(result.status==='not_found'){
        report.replaceChildren(message('A tentativa foi encerrada sem gravação. Revise antes de tentar novamente.','warn'));
        controls.replaceChildren(cancel);controls.hidden=cancel.disabled=false;return;
      }
      modal.close();
      await complete(result);
    }
  }
  function render(content){
    reset();root=div('bn-ac');content.append(root);list();
  }
  return {render,reset,canLeave,dirty,blocked,refresh(){
    if(!refreshMonitor||!current())return false;
    void refreshMonitor();
    return true;
  }};
}
