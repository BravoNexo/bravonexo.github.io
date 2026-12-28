const hours=value=>Number.isFinite(value)?String(value).replace('.',',')+'h':'—';
const unitNames=['1º GBM','DBM 1/1'];
const owners=[['GBM_1',unitNames[0]],['DBM_1_1',unitNames[1]]];
const unit=id=>owners.find(([code])=>code===id)?.[1]||'A classificar';
const join=items=>items.filter(Boolean).join(' · ');

function cycleCard(ui,cycle){
  const {node,div,day}=ui;
  if(!cycle)return node('p','ra-note','Nenhum ciclo aberto.');
  const count=Number.isInteger(cycle.granted)&&Number.isInteger(cycle.opportunityLimit);
  const card=div('ra-cycle',
    div('',node('h2','',cycle.name||cycle.id||'Ciclo atual'),
      node('p','',join([cycle.status,'Abertura em '+day(cycle.openDate||cycle.openedAt)]))));
  if(count){
    const value=node('strong','',cycle.granted+' / '+cycle.opportunityLimit);
    card.append(div('',value,node('p','',Number.isInteger(cycle.remaining)?cycle.remaining+' restantes':'Concessões')));
    const bar=node('progress','');
    bar.max=cycle.opportunityLimit;
    bar.value=cycle.granted;
    bar.setAttribute('aria-label','RAS concedidos neste ciclo');
    card.append(bar);
  }
  return card;
}

function people(root,ui,kind){
  const {dashboard:d,div,field,input,select,who,norm,day,table,node,pill,can,btn}=ui;
  const aptitude=kind==='eligibility', queue=kind==='queue';
  const search=input('search'),filters=div('ra-fields',field('Buscar por nome ou RG',search));
  const status=select([['all','Todos'],...aptitude?
    [['eligible','Concorrem hoje'],['excluded','Não concorrem hoje']]:
    [['zero','Saldo zero'],['positive','Com saldo'],['scheduled','Agendados'],['released','Acesso liberado'],['blocked','Acesso pendente']]],'all');
  const scope=select([['','Todas'],...unitNames.map(label=>[label,label])],'');
  if(aptitude)filters.append(field('Unidade',scope));
  if(queue||aptitude)filters.append(field(aptitude?'Resultado hoje':'Condição',status));
  const list=div('ra-box'),counter=node('p','caption');
  if(!aptitude)root.append(cycleCard(ui,d.activeCycle));
  if(aptitude){
    const policies=div('ra-fields');
    for(const policy of d.unitEligibility||[]){
      if(!unitNames.includes(policy.scopeUnit)||typeof policy.concorre!=='boolean')continue;
      const card=div('ra-card',div('ra-row',node('h3','',policy.scopeUnit),
        pill(policy.concorre?'Habilitada':'Desabilitada',policy.concorre?'':'amber')));
      if(!policy.concorre&&policy.reason)card.append(node('p','sub',policy.reason));
      if(can('ras.aptidao',true)&&policy.policyHash)
        card.append(btn('Alterar unidade',()=>editEligibility(ui,policy,true)));
      policies.append(card);
    }
    if(policies.childElementCount)root.append(policies);
    root.append(node('p','sub','A habilitação da unidade preserva as definições individuais e os impedimentos por afastamento.'));
  }
  root.append(filters,counter,list);
  const source=(d[kind]||[]).map((p,i)=>({...p,position:p.position??i+1}));
  if(queue)source.sort((a,b)=>a.position-b.position);
  function paint(){
    const filter=norm(search.value).trim();
    const rows=source.filter(p=>{
      if(filter&&!norm(join([who(p),p.rank,p.reason,p.situation])).includes(filter))return false;
      if(aptitude)return (!scope.value||scope.value===p.scopeUnit)&&(status.value==='all'||p.eligibilityKey===status.value);
      switch(status.value){
        case 'zero':return p.balance===0;
        case 'positive':return p.balance>0;
        case 'scheduled':return !!p.scheduled;
        case 'released':return p.accessKey==='released';
        case 'blocked':return p.accessKey!=='released';
        default:return true;
      }
    });
    counter.textContent=rows.length+(rows.length===1?' militar':' militares');
    if(!rows.length){list.replaceChildren(node('p','empty','Nenhum militar encontrado.'));return;}
    if(aptitude){
      const cards=rows.map(p=>{
        const card=div('ra-card',div('ra-row',node('strong','',who(p)),
          pill(p.eligibility||'A conferir',p.eligibilityKey==='eligible'?'':'amber')),
          node('p','sub',join([p.scopeUnit,p.administrativeEligibility&&'Definição individual · '+p.administrativeEligibility,p.accessStatus])));
        const reasons=[p.unitAllowed===false?'Unidade desabilitada':'',p.administrativeReason,p.automaticReason,
          !p.automaticReason&&p.automaticBlocked&&p.returnDate?'Retorno em '+day(p.returnDate):''];
        if(!reasons.some(Boolean)&&p.reason)reasons.push(p.reason);
        if(reasons.some(Boolean))card.append(node('p','ra-reason',join([...new Set(reasons)])));
        if(can('ras.aptidao',true))card.append(btn('Alterar concorrência',()=>editEligibility(ui,p,false)));
        return card;
      });
      list.replaceChildren(div('ra-cards',...cards));
    }else if(queue){
      list.replaceChildren(table(['Posição','Militar','Saldo','Último RAS','Agendamento','Acesso'],
        rows.map(p=>[node('b','ra-position',p.position),div('',node('strong','',who(p)),node('p','sub',p.status||'')),hours(p.balance),day(p.lastRas),
          p.scheduled?join([day(p.scheduled.date),p.scheduled.overdue?'Conferir resultado':'']):'—',p.accessStatus||'—'])));
    }else list.replaceChildren(table(['Militar','Anterior','No ciclo','Saldo atual','Próximo ciclo'],
      rows.map(p=>[who(p),hours(p.previous),hours(p.currentCycle),node('strong','',hours(p.current)),hours(p.nextCycle)])));
  }
  search.oninput=scope.onchange=status.onchange=paint;
  paint();
}
function editEligibility(ui,p,bulk){
  const {dialog,field,select,node,btn,who,write,message}=ui;
  const subject=bulk?p.scopeUnit:who(p);
  const {box}=dialog(bulk?'Habilitação da unidade':'Concorrência individual');
  const initial=bulk?p.concorre:p.administrativeEligibilityKey!=='excluded';
  const choice=select([['yes',bulk?'Habilitada':'Concorre'],['no',bulk?'Desabilitada':'Não concorre']],initial?'yes':'no');
  const reason=node('textarea','');
  reason.maxLength=300;
  reason.value=(bulk?p.reason:p.administrativeReason)||'';
  const label=field('Motivo',reason);
  choice.onchange=()=>{label.hidden=choice.value==='yes';};
  choice.onchange();
  box.append(node('strong','',subject),field(bulk?'Unidade':'Definição individual',choice),label);
  if(bulk||p.automaticBlocked||p.unitAllowed===false)box.append(node('p','ra-note',bulk?
    'A alteração vale para a unidade inteira. Restrições individuais e afastamentos continuam valendo.':
    'A definição individual não remove um impedimento por afastamento ou por unidade.'));
  box.append(btn('Salvar definição',()=>{
    const concorre=choice.value==='yes',note=concorre?'':reason.value.trim();
    if(!concorre&&note.length<3)return message('Informe um motivo com pelo menos três caracteres.');
    if(initial===concorre&&(concorre||note===(bulk?p.reason:p.administrativeReason)))return message('Essa definição já está registrada.');
    const data=bulk?{scopeUnit:p.scopeUnit,expectedPolicyHash:p.policyHash}:{rg:p.rg};
    return write('updateRasEligibility',[{...data,concorre,reason:note}],
      'Confirmar a alteração de '+subject+' para “'+choice.selectedOptions[0].textContent+'”?'+(note?'\n'+note:''));
  },'primary'));
}

function cycle(root,ui){
  const {node,field,input,btn,can,dialog,admin,dashboard,message,table,day}=ui;
  const c=admin.cycle;
  root.append(cycleCard(ui,c));
  if(c){
    if(c.observations)root.append(node('p','sub',c.observations));
    if(!c.id||c.id!==dashboard.activeCycle?.id||c.granted!==dashboard.activeCycle.granted||c.opportunityLimit!==dashboard.activeCycle.opportunityLimit){
      root.append(node('p','ra-note','O ciclo mudou durante a consulta. Atualize antes de alterar o limite.'));
    }else if(can('ras.administracao',true)&&Number.isInteger(c.granted)&&Number.isInteger(c.opportunityLimit)){
      root.append(btn('Alterar limite do ciclo',()=>{
        const {box}=dialog('Limite de concessões');
        const limit=input('number',c.opportunityLimit);
        limit.min=c.granted+1;
        box.append(node('p','sub','A contagem atual será mantida. O limite valerá para este ciclo e os próximos.'),
          field('RAS por ciclo',limit),btn('Salvar limite',()=>{
            const n=limit.valueAsNumber;
            if(!Number.isSafeInteger(n)||n<=c.granted||n===c.opportunityLimit)
              return message('Informe um novo limite inteiro acima das '+c.granted+' concessões registradas.');
            return ui.write('configureRasCycleAdmin',[{opportunityLimit:n,expectedCycleId:c.id,expectedGranted:c.granted,
              expectedOpportunityLimit:c.opportunityLimit,idempotencyKey:crypto.randomUUID()}],
              'Mudar de '+c.opportunityLimit+' para '+n+' concessões por ciclo? Restarão '+(n-c.granted)+' vagas no ciclo atual.');
          },'primary'));
      }));
    }
  }
  if(dashboard.cycles?.length)root.append(node('h3','','Ciclos registrados'),
    table(['Ciclo','Abertura','Fechamento','Situação'],dashboard.cycles.map(r=>
      [r.name||r.id,day(r.openDate||r.openedAt),day(r.closeDate||r.closedAt),r.status])));
}

async function cancellations(root,ui){
  const {read,current,field,select,node,div,day,can,btn,who}=ui;
  root.append(node('p','caption','Consultando os pedidos de cancelamento…'));
  const data=await read('getRasCancellationRequestsAdmin');
  if(!current())return;
  const pending=data.requests.filter(r=>r.status==='PENDENTE');
  const filter=select([['pending','Pendentes ('+pending.length+')'],['all','Todas']],'pending');
  const list=div('ra-list');
  root.replaceChildren(field('Solicitações de cancelamento',filter),list);
  if(data.truncated)root.append(node('p','ra-note','A consulta retornou apenas parte das solicitações.'));
  function decide(item,decision){
    const approve=decision==='approve';
    const {box}=ui.dialog(approve?'Aprovar cancelamento':'Rejeitar cancelamento');
    const note=node('textarea','');
    note.maxLength=500;
    box.append(node('strong','',who(item)),node('p','sub',join([day(item.dateIso||item.date),item.startTime,item.reason])),
      field(approve?'Motivo da decisão (opcional)':'Motivo da decisão',note),
      btn(approve?'Aprovar cancelamento':'Rejeitar cancelamento',()=>{
        const reason=note.value.trim();
        if(!approve&&!reason)return ui.message('Informe o motivo da rejeição.');
        return ui.write('decideRasCancellationRequestAdmin',[{requestId:item.id,decision,reason}],
          (approve?'Aprovar':'Rejeitar')+' o cancelamento do RAS de '+who(item)+' em '+day(item.dateIso||item.date)+'?');
      },approve?'primary':'danger'));
  }
  filter.onchange=()=>{
    const items=filter.value==='all'?data.requests:pending;
    list.replaceChildren(...items.map(r=>{
      const card=div('ra-card',div('ra-row',node('strong','',who(r)),ui.pill(r.status,'blue')),
        node('p','sub',join([day(r.dateIso||r.date),r.startTime,r.hours+'h',r.origin,r.location,r.role])),
        node('p','',r.reason||'Sem motivo informado.'));
      if(can('ras.administracao',true)&&r.status==='PENDENTE'&&r.canDecide)
        card.append(div('ra-tools',btn('Aprovar',()=>decide(r,'approve'),'primary'),btn('Rejeitar',()=>decide(r,'reject'),'danger')));
      else if(r.blockReason||r.decisionReason)card.append(node('p','sub',r.blockReason||r.decisionReason));
      return card;
    }));
    if(!items.length)list.append(node('p','empty','Nenhuma solicitação neste filtro.'));
  };
  filter.onchange();
}

function receipt(ui,month,entry){
  const {box}=ui.dialog(entry?'Editar recebimento':'Registrar recebimento');
  const {field,input,node,btn,div}=ui;
  const target=input('month',month),total=input('number',entry?.quantity??''),reason=node('textarea','');
  target.disabled=!entry;
  reason.maxLength=2000;
  reason.value=entry?.reason??'';
  total.min=1;total.max=100000;
  const amounts=owners.map(([id])=>input('number',entry?.allocations?.find(r=>r.quotaOwner===id)?.quantity??''));
  for(const value of amounts){value.min=0;value.max=100000;}
  box.append(div('ra-fields',field('Mês de utilização',target),field('Total recebido',total)),
    div('ra-fields',...amounts.map((v,i)=>field(unitNames[i],v))),field('Motivo ou referência',reason),
    btn('Salvar recebimento',()=>{
      const quantity=total.valueAsNumber,allocations=owners.map(([quotaOwner],i)=>({quotaOwner,quantity:amounts[i].valueAsNumber}));
      if(!target.value||!total.checkValidity()||!quantity||amounts.some(v=>!v.value||!v.checkValidity())||
         quantity!==allocations[0].quantity+allocations[1].quantity)
        return ui.message('Preencha o total e as duas cotas com números inteiros. A soma deve coincidir com o total recebido.');
      if(!reason.value.trim())return ui.message('Informe a referência do recebimento.');
      const data={month:target.value,quantity,allocations,reason:reason.value.trim()};
      if(entry){
        data.id=entry.id;
        data.expected={month,quantity:entry.quantity,reason:entry.reason,allocations:entry.allocations,allocationRevision:entry.allocationRevision};
      }
      return ui.write(entry?'updateRasMonthlyReceiptAdmin':'saveRasMonthlyReceiptAdmin',[data],
        'Confirmar '+quantity+' vagas para '+target.value.split('-').reverse().join('/')+'?\n1º GBM · '+allocations[0].quantity+'\nDBM 1/1 · '+allocations[1].quantity);
    },'primary'));
}
function classify(ui,row){
  const {box}=ui.dialog('Cota da oportunidade');
  const pick=ui.select([['','Selecione'],...owners],row.quotaOwner||'');
  const note=ui.node('textarea','');
  note.maxLength=2000;
  box.append(ui.node('strong','',join([ui.day(row.date),row.startTime,row.origin,row.location,row.role])),
    ui.field('Cota utilizada',pick),ui.field('Motivo',note),ui.btn('Salvar cota',()=>{
      if(!pick.value||pick.value===row.quotaOwner||!note.value.trim())return ui.message('Escolha outra cota e informe o motivo.');
      const data={opportunityId:row.opportunityId,quotaOwner:pick.value,expectedQuotaOwner:row.quotaOwner,
        expectedQuotaRevision:row.quotaRevision,reason:note.value.trim()};
      return ui.write('setRasOpportunityQuotaAdmin',[data],'Usar a cota de '+unit(pick.value)+' sem mudar o local do serviço?');
    },'primary'));
}

async function budget(root,ui){
  const {state,day,div,btn,table,node,field,can,input,read,current}=ui;
  const month=input('month',state.month||ui.today.slice(0,7)),body=div('ra-box'),pages=[];
  const edit=can('ras.administracao',true);
  const pending=input('checkbox');
  const tools=div('ra-tools',field('Mês de utilização',month));
  root.append(tools,body);
  let seq=0;
  async function update(){
    const ticket=++seq,period=month.value;
    body.replaceChildren(node('p','caption','Consultando as cotas…'));
    if(!/^\d{4}-\d{2}$/.test(period)){body.replaceChildren(node('p','ra-note','Escolha o mês para consultar.'));return;}
    state.month=period;
    try{
      const data=await read('getRasHistoryQuotaBudgetAdmin',[{month:period,cursor:pages.at(-1)??null,limit:100}]);
      if(!current()||ticket!==seq)return;
      const result=div('ra-box');
      const detail=data.manualSummary;
      result.append(table(['Cota','Recebido','Reservado','Concedido','Utilizado','Disponível'],
        [...data.quotas,{...data.unclassified,quotaOwner:null},{...data,quotaOwner:'total'}].map(q=>
          [q.quotaOwner==='total'?'Total do mês':unit(q.quotaOwner),q.received,q.reserved,q.granted,q.used,node('strong','',q.available??'—')])));
      if(detail)result.append(node('p','sub',detail.used===1?'Um lançamento manual já incluído no total.':detail.used+' lançamentos manuais já incluídos no total.'));
      if(data.unresolvedCount)result.append(node('p','ra-note',data.unresolvedCount+' registro(s) com vínculo a conferir no histórico.'));
      const head=div('ra-row',node('h3','','Recebimentos'));
      if(edit)head.append(btn('Registrar recebimento',()=>receipt(ui,period),'primary'));
      result.append(head);
      if(!data.entries.length)result.append(node('p','empty','Sem recebimentos neste mês.'));
      for(const e of data.entries){
        const row=div('ra-row ra-card',div('',node('strong','',e.quantity+' vagas · '+day(e.createdAt)),
          node('p','sub',e.allocations?.map(a=>unit(a.quotaOwner)+' · '+a.quantity).join(' / ')||'A classificar'),node('p','',e.reason)));
        if(edit)row.append(btn('Editar',()=>receipt(ui,period,e)));
        result.append(row);
      }
      result.append(node('h3','','Cota por oportunidade'),node('label','ra-check',pending,'Só vagas a classificar nesta página'));
      const list=div('ra-list');
      result.append(list);
      pending.onchange=()=>{
        const rows=data.opportunities.filter(r=>!pending.checked||r.quotaOwner===null);
        list.replaceChildren(rows.length?table(['Serviço','Situação','Cota'],rows.map(r=>[
          join([day(r.date),r.startTime,r.origin,r.location,r.role]),r.status,
          edit?btn(unit(r.quotaOwner),()=>classify(ui,r)):unit(r.quotaOwner)])):node('p','empty','Sem vagas nesta página.'));
      };
      pending.onchange();
      const nav=div('ra-tools');
      if(pages.length)nav.append(btn('Anterior',()=>{pages.pop();return update();}));
      if(data.page.hasMore)nav.append(btn('Próxima página',()=>{pages.push(data.page.nextCursor);return update();}));
      if(nav.childElementCount)result.append(nav);
      body.replaceChildren(result);
    }catch{
      if(current()&&ticket===seq)body.replaceChildren(node('p','ra-note','Não foi possível conferir as cotas deste mês.'),btn('Consultar novamente',update));
    }
  }
  month.onchange=()=>{pages.length=0;return update();};
  await update();
}

export const management={queue:(root,ui)=>people(root,ui,'queue'),balances:(root,ui)=>people(root,ui,'balances'),
  fitness:(root,ui)=>people(root,ui,'eligibility'),cycle,cancellations,budget};
