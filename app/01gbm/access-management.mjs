// The Central owns both the plan and each activation. Nothing is persisted in the browser.
const levels={consulta:'Consulta',editor:'Editor',administrador:'Administrador'};
const statuses={pending_first_access:'Primeiro acesso pendente',blocked:'Conta bloqueada',
  outside_unit:'Fora da unidade',missing_binding:'Sem vínculo'};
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
  let root,sequence=0,timer,search='',dialog,changed=false,busy=false,pending=null;
  const valid=t=>t===sequence && current();
  const blocked=()=>busy || !!pending;
  const dirty=()=>changed || blocked() || !!dialog?.open;
  const canLeave=()=>!blocked() && !dialog?.open &&
    (!changed || window.confirm('Descartar as alterações de acesso ainda não salvas?'));
  function reset(){
    ++sequence; clearTimeout(timer); dialog?.close(); dialog=null; root=null;
    search=''; changed=busy=false; pending=null;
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
  function list(){
    if(!current()||!canLeave())return;
    root.scrollIntoView({block:'start'});
    changed=false;
    const input=node('input','');
    input.type='search';input.placeholder='Digite o nome ou RG';input.autocomplete='off';input.maxLength=120;
    input.value=search;
    const count=node('strong',''),rows=div('bn-ac-rows'),feedback=div('');
    const more=button('Carregar mais',()=>query(cursor));
    const summary=div('bn-ac-summary',count,node('small','','Em ordem de antiguidade'));
    const card=div('bn-ac-card',div('bn-ac-top',field('Buscar militar',input),
      button('Voltar à Central',back)),summary,rows,feedback,more);
    root.replaceChildren(message('Minha escala, Meu RAS, Minhas permutas e Serviço ficam disponíveis para todos do piloto. Só as áreas autorizadas aparecem na Central.'),
      card);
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
    async function query(after=null){
      const t=++sequence;
      more.hidden=true; feedback.replaceChildren(message('Consultando o efetivo…'));
      if(!after){rows.replaceChildren();count.textContent='';}
      try{
        const data=await command('access-list',{search:search.trim(),cursor:after});
        if(!valid(t))return;
        rows.append(...data.items.map(result));
        cursor=data.nextCursor;
        more.hidden=!cursor;
        count.textContent=rows.childElementCount+' de '+data.total+(data.total===1?' militar':' militares');
        feedback.replaceChildren();
        if(!data.total)feedback.append(message('Nenhum militar encontrado.'));
      }catch(error){
        if(valid(t))feedback.replaceChildren(message(errorText(error),'error'),button('Tentar novamente',()=>query(after)));
      }
    }
    input.addEventListener('input',()=>{
      clearTimeout(timer); ++sequence;search=input.value;
      rows.replaceChildren();count.textContent='';more.hidden=true;feedback.replaceChildren();
      timer=setTimeout(()=>{if(current()&&root?.contains(input))void query();},260);
    });
    input.addEventListener('keydown',e=>{if(e.key==='Enter'){clearTimeout(timer);void query();}});
    void query();
  }
  async function detail(target,notice='',tone='ok',focusArea=null){
    clearTimeout(timer);
    const t=++sequence;
    changed=false;
    const goList=button('Voltar à lista',list);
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
    const top=div('bn-ac-card',badge,node('p','bn-ac-hint','O plano vale também na Central original. Salve e ative cada área desejada. O acesso ao piloto é separado.'));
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
      const reason=node('input','');
      reason.autocomplete='off';reason.maxLength=300;reason.required=true;
      reason.placeholder='Informe o motivo da alteração';
      const report=div(''),cancel=button('Voltar',()=>modal.close()),confirm=button(title,()=>send(false),'main');
      const controls=div('bn-ac-controls',cancel,confirm);
      const heading=node('h2','',title);
      heading.id='bn-ac-confirm';
      const modal=node('dialog','bn-ac-modal',heading,node('p','bn-ac-target',nameOf(user)),description,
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
        const kind=area?'activation':'plan';
        if(!receipt){
          if(confirm.disabled||!reason.value.trim())return;
          pending={kind,id:user.id,requestId:crypto.randomUUID()};
        }
        const request=pending;
        const data={...target,requestId:request.requestId,reason:reason.value.trim()};
        if(area)Object.assign(data,{area:area.code,planRevision:user.revision,activationRevision:area.activationRevision,active});
        else Object.assign(data,{revision:user.revision,level:level.value,enabled:allowed.checked,
          permissions:fields.map(({area,box})=>({area:area.code,view:box.value!=='none',edit:box.value==='edit'}))});
        busy=true;reason.disabled=cancel.disabled=confirm.disabled=true;
        controls.hidden=true;
        report.replaceChildren(message(receipt?'Consultando a confirmação…':'Salvando…'));
        try{
          const result=await command(receipt?'access-receipt':area?'access-activate':'access-save',receipt?request:data);
          if(!valid(t))return;
          if(result?.requestId!==request.requestId||result.id!==request.id||
            !['saved','conflict','not_found'].includes(result.status))throw Error();
          pending=null;busy=false;
          if(result.status==='not_found'){
            report.replaceChildren(message('A tentativa foi encerrada sem gravação. Revise antes de tentar novamente.','warn'));
            controls.replaceChildren(cancel);controls.hidden=cancel.disabled=false;return;
          }
          modal.close();
          if(result.status==='conflict'){
            await detail(target,'A configuração mudou em outra sessão. Nenhuma alteração deste envio foi aplicada. Confira a versão atual.','warn');
          }else{
            const notice=area?rightName(area)+(active?' ativada.':' desativada.'):
              !allowed.checked?'Acesso à Central desabilitado.':waiting?'Plano salvo. Aguarde o primeiro acesso para ativar as áreas.':
              'Plano salvo. Ative as áreas que deseja liberar.';
            await detail(target,notice,'ok',area?.code);
          }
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
              node('small','','Referência '+request.requestId));
            controls.replaceChildren(button('Consultar resultado',()=>send(true),'main'));
            controls.hidden=false;
          }
        }
      }
    }
  }
  function render(content){
    reset();root=div('bn-ac');content.append(root);list();
  }
  return {render,reset,canLeave,dirty,blocked};
}
