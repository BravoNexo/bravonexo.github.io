// Histórico e lançamentos usam os dados oficiais das duas consultas da Central.
// A tela nunca projeta saldos nem redistribui RAS ao editar uma cota.
import {rasLabels} from './ras-labels.mjs?v=1.2';
const owners=[['GBM_1','1º GBM'],['DBM_1_1','DBM 1/1']];
const quotaLabel=owner=>owners.find(([id])=>id===owner)?.[1]||'A classificar';
const quotaText=owner=>owners.some(([id])=>id===owner)?'Cota do '+quotaLabel(owner):'Cota a classificar';
const directId=/^RAS-DIR-[A-F0-9]{20}$/i;
const results=['Realizado','Recusou','Não respondeu','Impedido','Cancelado','Substituído','Outro'];
const list=value=>Array.isArray(value)?value:[];
const trim=value=>String(value??'').trim();
const digits=value=>trim(value).replace(/\D/g,'').replace(/^0+(?=\d)/,'');
const join=parts=>parts.filter(Boolean).join(' · ');
const service=row=>join([row.serviceUnit,row.serviceLocation,row.serviceRole]);
const hours=h=>String(h).replace('.',',')+'h';
const emailStates=new Map([
  ['sent',['Enviado','O serviço de e-mail aceitou o envio. A entrega na caixa de entrada não foi verificada.']],
  ['pending',['Pendente','O aviso aguarda envio ou está em processamento.']],
  ['error',['Erro','O serviço registrou uma falha no envio deste aviso.']],
  ['unconfirmed',['Sem confirmação','O envio pode ter ocorrido, mas ainda não há confirmação.']],
  ['skipped',['Não enviado','O sistema encerrou este aviso sem enviar o e-mail.']],
  ['none',['Sem registro','Não há aviso registrado para este lançamento.']],
  ['unavailable',['Indisponível','Não foi possível consultar o estado do envio. Atualize o Histórico para consultar novamente.']]
]);
const skipReasons=new Map([
  ['retroactive',['Lançamento retroativo','O sistema dispensou o e-mail porque o RAS foi lançado retroativamente.']],
  ['closed',['Aviso encerrado','O aviso foi encerrado sem envio de e-mail.']]
]);
function emailIndicator(pill,state,label,description){
  const badge=pill(label,'rah-email rah-email-'+state);
  badge.title=description;
  badge.setAttribute('role','img');
  badge.setAttribute('aria-label',label+'. '+description);
  return badge;
}
function addRecordIndicators(tags,{pill,norm},row,duplicate){
  const state=!duplicate&&emailStates.has(row.emailStatus)?row.emailStatus:'unavailable';
  const reason=state==='skipped'&&skipReasons.has(row.emailReason)?row.emailReason:null;
  const [label,description]=reason?skipReasons.get(reason):emailStates.get(state);
  const canceled=row.situationKey==='canceled'||norm(row.situation||'')==='cancelado';
  if(canceled){
    const single=state==='none'||state==='skipped';
    const detail='O cancelamento não gera e-mail.'+(single?' '+description:'');
    tags.append(emailIndicator(pill,'canceled','RAS cancelado',detail));
    if(single)return;
  }else{
    tags.append(pill(row.situation||'Sem resultado',
      row.scheduled?(row.overdue?'amber':'blue'):row.situationKey==='completed'?'':'grey'));
  }
  tags.append(emailIndicator(pill,reason||state,(canceled?'E-mail original · ':'E-mail · ')+label,description));
}
const operational=row=>row && !row.isFormer && row.manageable!==false && !!digits(row.rg);
const nextDay=iso=>new Date(Date.parse(iso+'T00:00:00Z')+86400000).toISOString().slice(0,10);
function isoOf(record){
  for(const raw of [record?.dateIso,record?.date]){
    const s=trim(raw);
    const base=s.split(/[T ]/)[0];
    const iso=base.replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,(_,d,m,y)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'));
    if(!iso)continue;
    const d=new Date(iso+'T12:00:00Z');
    if(Number.isFinite(+d)&&d.toISOString().slice(0,10)===iso)return iso;
  }
  return '';
}

function textArea(ui,value='',max=500){
  const el=ui.node('textarea','');
  el.rows=3;
  el.maxLength=max;
  el.value=value;
  return el;
}

function validate(input,message){
  input.setCustomValidity(message);
  input.addEventListener('input',()=>input.setCustomValidity(''),{once:true});
  input.reportValidity();
}

function names(ui,people,original){
  const {input,field,select,node,who,norm,div}=ui;
  const search=input('search'),picker=select([['','Selecione o militar']],'');
  search.autocomplete='off';
  search.placeholder='Nome de guerra ou RG';
  picker.required=true;
  const choices=new Map();
  const current=digits(original?.rg);
  if(current)choices.set(current,who(original)+' (atual)');
  for(const military of people){
    const rg=digits(military.rg);
    if(!operational(military)||choices.has(rg))continue;
    choices.set(rg,join([who(military),military.position?military.position+'º na fila':'',
      Number.isFinite(military.balance)?'Saldo '+hours(military.balance):'']));
  }
  const hint=node('p','caption');
  hint.setAttribute('role','status');
  function filter(initial=false){
    const q=norm(search.value).trim(),rgQuery=/^[\d ./-]+$/.test(q)?digits(q):'';
    const options=[new Option('Selecione o militar','')];
    for(const [rg,label] of choices) {
      if(q && !(rgQuery?rg.includes(rgQuery):norm(label).includes(q)))continue;
      options.push(new Option(label,rg));
    }
    picker.replaceChildren(...options);
    // Mesmo havendo só uma opção, digitar nunca escolhe um militar.
    picker.value=initial?current:'';
    const n=options.length-1;
    hint.textContent=n?(n===1?'1 resultado':'Resultados encontrados · '+n):'Nenhum militar encontrado.';
  }
  search.oninput=()=>filter();
  filter(true);
  return {picker,choices,box:div('rah-person',field('Buscar militar por RG ou nome',search),
    field('Militar',picker),hint)};
}

function correctionBasis(row,ui){
  const day=isoOf(row),id=row.id.replace(/^RAS-DIR-/i,'OP-DIR-').toUpperCase();
  const slot=list(ui.admin.opportunities).find(s=>s.id?.toUpperCase()===id)||
    list(ui.dashboard.opportunities).find(s=>s.id?.toUpperCase()===id);
  if(!slot||slot.cycleId!==row.cycleId||ui.admin.cycle?.id!==row.cycleId||isoOf(slot)!==day||
    Number(slot.hours)!==Number(row.hours))return null;
  const time=trim(slot.startTime).match(/^(\d{1,2}):(\d{2})/);
  if(!time)return null;
  const expected={
    cycleId:row.cycleId,rg:digits(row.rg),date:day,startTime:time[1].padStart(2,'0')+':'+time[2],
    hours:Number(row.hours),origin:trim(slot.origin),location:trim(slot.location),role:trim(slot.role),
    justification:trim(slot.observations||row.observations)
      .replace(/^Concessão direta(?: da oportunidade [^.]+)?\.\s*Justificativa:\s*/i,'').trim(),
    situation:trim(row.situation)
  };
  return Object.values(expected).every(Boolean)&&expected.hours>0?expected:null;
}

function directEditor(root,ui,row){
  const {admin,dashboard,input,field,select,node,div,btn,who,day}=ui;
  const correction=!!row;
  const order=new Map(list(dashboard.queue).map((p,index)=>[digits(p.rg),p.position||index+1]));
  const people=list(admin.eligibleUsers).filter(operational).map(p=>({...p,position:order.get(digits(p.rg))}))
    .sort((a,b)=>(a.position??Infinity)-(b.position??Infinity));
  const expected=correction?correctionBasis(row,ui):null;
  if(correction&&!expected){
    root.append(node('p','ra-note','Os dados da concessão não conferem com a oportunidade. Atualize o Histórico antes de corrigir.'));
    return;
  }
  if(!admin.cycle?.id || (dashboard.activeCycle?.id && dashboard.activeCycle.id!==admin.cycle.id) ||
    (!correction&&!people.length)){
    root.append(node('p','empty',!admin.cycle?.id?'Não há ciclo aberto.':!people.length?
      'Nenhum candidato autorizado para a concessão direta.':'O ciclo mudou. Atualize o Controle de RAS.'));
    return;
  }

  const initial=expected||{date:nextDay(ui.today),startTime:'08:00',hours:24,origin:'1º GBM',location:'',role:'Guarnição'};
  const person=names(ui,people,row);
  const date=input('date',initial.date),time=input('time',initial.startTime),duration=input('number',String(initial.hours));
  duration.min='1';duration.step='1';
  const unit=input('text',initial.origin),location=input('text',initial.location),role=input('text',initial.role);
  unit.maxLength=100;location.maxLength=role.maxLength=120;
  const justification=textArea(ui,expected?.justification);
  const reason=textArea(ui),owner=select([['','Selecione a cota'],...owners],'');
  const key=crypto.randomUUID();
  const form=node('form','rah-form',node('p','ra-note',correction?
    join([who(row),day(expected.date),expected.startTime,hours(expected.hours),expected.origin,expected.location,expected.role]):
    'Concessão excepcional sem etapa de preferências. A aptidão será verificada na data do serviço.'),person.box);
  const fields=div('ra-fields',field('Data do RAS',date),field('Hora inicial',time),field('Duração em horas',duration),
    field('Unidade do serviço',unit),field('Local/viatura',location),field('Função',role));
  if(!correction)fields.append(field('Cota utilizada',owner));
  form.append(fields,field('Justificativa administrativa',justification));
  for(const el of [date,time,duration,unit,location,role,justification,correction?reason:owner])el.required=true;
  justification.minLength=reason.minLength=5;

  const override=input('checkbox'),exception=textArea(ui,'',240);
  const started=()=>Date.parse(date.value+'T'+time.value+':00-03:00')<Date.now();
  if(correction){
    form.append(field('Motivo da correção',reason));
  }else{
    const reasonBox=field('Motivo da exceção administrativa',exception);
    const warning=div('rah-exception',node('strong','','Exceção por afastamento'),
      node('label','rah-check',override,'Confirmo que o RAS já foi realizado durante um afastamento.'),
      node('p','caption','O afastamento será mantido e a exceção ficará registrada na auditoria.'),reasonBox);
    function exposure(){
      warning.hidden=!started();
      if(warning.hidden)override.checked=false;
      exception.required=override.checked;
      reasonBox.hidden=exception.disabled=!override.checked;
    }
    date.oninput=time.oninput=override.onchange=exposure;
    exposure();
    form.append(warning);
    form.addEventListener('input',()=>ui.setDirty(true));
  }

  const save=btn(correction?'Corrigir lançamento':'Conceder RAS diretamente',submit,'primary');
  form.addEventListener('submit',event=>event.preventDefault());
  form.append(div('ra-row',save));
  root.append(form);
  function submit(){
    if(!ui.current()||!form.reportValidity())return;
    const rg=person.picker.value;
    if(!person.choices.has(rg))return;
    for(const el of [unit,location,role])if(!trim(el.value))return validate(el,'Preencha este campo.');
    for(const el of [justification,...(correction?[reason]:override.checked?[exception]:[])]){
      if(trim(el.value).length<5||el.value.length>el.maxLength)return validate(el,'Informe de 5 a '+el.maxLength+' caracteres.');
    }
    const payload={idempotencyKey:key,date:date.value,startTime:time.value,hours:Number(duration.value),
      origin:trim(unit.value),location:trim(location.value),role:trim(role.value),justification:trim(justification.value)};
    const identification=join([day(payload.date),payload.startTime,hours(payload.hours),payload.origin,payload.location,payload.role]);
    const summary=person.choices.get(rg)+'\n'+identification+'\n'+payload.justification;
    if(correction){
      Object.assign(payload,{recordId:row.id,originalDate:expected.date,expected,correctionReason:trim(reason.value),notifyMilitary:true});
      if(rg!==expected.rg)payload.rg=rg;
      const question=(payload.rg?'Substituir '+who(row)+' por outro militar e corrigir o lançamento?':'Corrigir o lançamento?')+
        '\n\n'+summary+'\nMotivo · '+payload.correctionReason+'\nA alteração será registrada e o militar será notificado quando aplicável.';
      return ui.write('correctDirectRasGrantAdmin',[payload],question);
    }
    Object.assign(payload,{rg,quotaOwner:owner.value});
    if(override.checked){
      if(!started())return validate(date,'A exceção exige um RAS que já ocorreu.');
      const reason=trim(exception.value);
      if((payload.justification+'\nExceção administrativa retroativa por afastamento: '+reason).length>500)
        return validate(exception,'Reduza o motivo ou a justificativa para caber no limite conjunto de 500 caracteres.');
      payload.leaveOverride={confirmed:true,reason};
    }
    return ui.write('createDirectRasGrantAdmin',[payload],'Confirmar concessão direta?\n\n'+summary+
      '\nCota · '+quotaLabel(payload.quotaOwner)+(payload.leaveOverride?'\nExceção por afastamento · '+payload.leaveOverride.reason:''));
  }
}

export function renderDirect(root,ui){
  if(!ui.admin||!ui.can('ras.administracao',true))return;
  const card=ui.node('article','ra-card');
  root.append(card);
  directEditor(card,ui);
}

function manual(ui,row){
  const {dashboard,node,div,field,input,btn,select,who,day,today}=ui;
  const {box}=ui.dialog(row?'Finalizar RAS agendado':'Novo lançamento manual');
  const form=node('form','rah-form');
  const person=row?null:names(ui,list(dashboard.launchQueue));
  if(row)form.append(node('strong','',join([who(row),service(row)])));
  else form.append(person.box);
  const date=input('date',row?isoOf(row):today);
  date.required=true;date.readOnly=!!row;
  const available=[24,12,8,6];
  if(row && !available.includes(row.hours))available.unshift(row.hours);
  const duration=select(available.map(h=>[String(h),hours(h)]),String(row?.hours??24));
  const outcome=select([['','Selecione o resultado']],'');
  const observations=textArea(ui,row?.observations||'',300);
  const note=node('p','caption');
  outcome.required=true;
  function situation(){
    const future=date.value>today;
    const options=row?(future?['Cancelado','Substituído']:results):
      (future?['Agendado']:date.value===today?['Agendado',...results]:results);
    const previous=outcome.value;
    outcome.replaceChildren(new Option('Selecione o resultado',''),...options.map(item=>new Option(item,item)));
    outcome.value=options.length===1?options[0]:options.includes(previous)?previous:'';
    note.textContent=row?(future?'Antes do serviço, somente cancelamento ou substituição.':'Confira a carga horária e o resultado.'):
      'As horas de um agendamento ficam reservadas até a confirmação do resultado.';
  }
  date.oninput=situation;
  situation();
  const submit=btn(row?'Salvar resultado':'Salvar lançamento',()=>{
    if(!ui.current()||!form.reportValidity())return;
    // O contrato da Central mantém a observação já existente ao receber
    // texto vazio. Uma justificativa original longa não deve impedir o encerramento.
    const keepLong=row&&observations.value.length>300&&row.observations===observations.value;
    if(!keepLong&&observations.value.length>300)return validate(observations,'A observação pode ter até 300 caracteres.');
    const rg=row?digits(row.rg):person.picker.value;
    if(!row&&!person.choices.has(rg))return;
    const payload={id:row?.id||'',rg,date:date.value,hours:Number(duration.value),situation:outcome.value,
      observations:keepLong?'':trim(observations.value)};
    const personLabel=row?who(row):person.choices.get(rg);
    const confirm='Confirmar RAS como “'+payload.situation+'”?\n\n'+personLabel+'\n'+
      join([day(payload.date),hours(payload.hours),row?service(row):'']);
    return ui.write(row?'finalizeRasSchedule':'createRasRecord',[payload],confirm);
  },'primary');
  form.addEventListener('submit',event=>event.preventDefault());
  form.append(div('ra-fields',field('Data do RAS',date),field('Carga horária',duration),field('Resultado',outcome)),
    field('Motivo ou observações',observations),note,div('ra-row',submit));
  box.append(form);
}

function matchesContext(row,meta,norm){
  const ctx=meta?.context;
  return ctx && meta.recordId===row.id && ctx.dateIso===isoOf(row) && digits(row.rg)===digits(ctx.rg) &&
    norm(row.cycleId)===norm(ctx.cycleId) && norm(row.situation)===norm(ctx.situation) &&
    ctx.hours===Number(row.hours);
}

function serviceLabels(ui,origin,location,role){
  if(!origin&&!location&&!role)return ui.node('p','caption','Local do serviço não identificado');
  const line=rasLabels({origin:origin||'Unidade não informada',location,role});
  line.classList.add('rah-service');
  line.prepend(ui.node('span','rah-service-title','Serviço'));
  return line;
}

function serviceEditor(ui,{row,iso,meta}){
  const {input,node,div,btn,field,day,who}=ui;
  const {box}=ui.dialog('Editar vaga');
  const expected={rg:digits(row.rg),cycleId:row.cycleId,date:iso,hours:Number(row.hours),
    origin:trim(row.serviceUnit),location:trim(row.serviceLocation),role:trim(row.serviceRole),situation:row.situation};
  const key=crypto.randomUUID(),form=node('form','rah-form');
  const unit=input('text',expected.origin),vehicle=input('text',expected.location),reason=textArea(ui);
  unit.maxLength=100;
  vehicle.maxLength=120;
  reason.minLength=5;
  const lists=[];
  for(const [control,name,options] of [[unit,'unidade',owners.map(o=>o[1])],[vehicle,'viatura',['ABT','ABS','ASE']]]){
    const list=node('datalist','');
    list.id='rah-'+name;
    for(const option of options)list.append(new Option(option,option));
    control.setAttribute('list',list.id);
    control.autocomplete='off';
    lists.push(list);
  }
  unit.required=vehicle.required=reason.required=true;
  const preview=div('rah-preview');
  function update(){
    preview.replaceChildren(serviceLabels(ui,trim(unit.value),trim(vehicle.value),expected.role));
  }
  unit.oninput=vehicle.oninput=update;
  update();
  const mail=row.scheduled&&iso>=ui.today?
    'Após salvar, o sistema enviará o aviso por e-mail se o RAS ainda não tiver começado. O motivo fica apenas no histórico administrativo.':
    'O RAS já passou ou foi realizado. A correção ficará registrada sem envio de e-mail.';
  const save=btn('Salvar alteração',()=>{
    if(!ui.current()||!form.reportValidity())return;
    const origin=trim(unit.value),location=trim(vehicle.value),correctionReason=trim(reason.value);
    for(const el of [unit,vehicle,reason]){
      const value=trim(el.value);
      if(!value||/^[=+@-]/.test(value)||el.value.length>el.maxLength||
        (el!==reason&&(/^'|[\u0000-\u001f\u007f-\u009f<>]/u.test(value)||!/[\p{L}\p{N}]/u.test(value))))
        return validate(el,'Informe um texto válido, sem fórmulas.');
    }
    if(correctionReason.length<5)return validate(reason,'Informe o motivo com pelo menos 5 caracteres.');
    if(origin===expected.origin&&location===expected.location)return validate(vehicle,'Altere a unidade ou a viatura.');
    const serviceCorrection={recordId:row.id,opportunityId:meta.opportunityId,origin,location,correctionReason,
      idempotencyKey:key,notifyMilitary:true,expected};
    return ui.write('correctDirectRasGrantAdmin',[{serviceCorrection}],
      'Confirmar alteração da vaga?\n\n'+join([who(row),day(iso)])+'\nDe '+join([expected.origin,expected.location])+
      '\nPara '+join([origin,location])+'\n'+quotaText(meta.quotaOwner)+' (sem alteração)\n\n'+mail);
  },'primary');
  unit.addEventListener('input',()=>vehicle.setCustomValidity(''));
  form.addEventListener('submit',event=>event.preventDefault());
  form.append(node('strong','',join([who(row),day(iso),hours(row.hours)])),
    node('p','caption',join(['Atual',service(row),quotaText(meta.quotaOwner)+' (sem alteração)'])),
    div('ra-fields',field('Unidade / local do serviço',unit),field('Viatura',vehicle)),...lists,preview,
    field('Motivo da alteração',reason),node('p','ra-note',mail),div('ra-row',save));
  box.append(form);
}

function quotaEditor(ui,entries){
  const {node,field,btn,who,day}=ui;
  const {box}=ui.dialog(entries.length===1?'Cota do lançamento':'Definir cotas em lote');
  const owner=ui.select([['','Selecione a cota'],...owners],'');
  owner.required=true;
  const rows=node('ul','rah-selection');
  for(const {row,meta} of entries){
    rows.append(node('li','',join([day(isoOf(row)),who(row),service(row),quotaText(meta.quotaOwner)])));
  }
  const action=btn('Salvar cota',()=>{
    if(!ui.current()||!owner.reportValidity())return;
    const records=entries.filter(({meta})=>meta.quotaOwner!==owner.value).map(({meta})=>({
      recordId:meta.recordId,expectedQuotaOwner:meta.quotaOwner,expectedQuotaRevision:meta.quotaRevision,
      expectedQuotaSource:meta.quotaSource,expectedOpportunityId:meta.opportunityId,expectedBasisHash:meta.basisHash
    }));
    if(!records.length)return validate(owner,'A cota selecionada já está definida.');
    const count=records.length===1?'1 lançamento':records.length+' lançamentos';
    return ui.write('setRasRecordsQuotaAdmin',[{quotaOwner:owner.value,records}],
      'Definir a cota '+quotaLabel(owner.value)+' para '+count+'?');
  },'primary');
  box.append(node('p','ra-note','A cota pertence à vaga quando há vínculo. A alteração preserva o local do serviço, os ciclos e os saldos.'),
    rows,field('Cota utilizada',owner),action);
}

export function renderHistory(root,ui){
  if(!ui.can('ras.historico'))return;
  const {node,div,field,btn,who,input,select,pill,norm,day,dashboard,admin}=ui;
  const edit=ui.can('ras.historico',true),quotas=!!admin&&ui.can('ras.administracao');
  const classify=quotas&&ui.can('ras.administracao',true);
  const pageSize=40,previous=ui.state?.historyFilters||{};
  const entries=list(dashboard.records).map(row=>{
    const origin=directId.test(row.id)?'Direta':/^RAS-MAN-/.test(row.id)?'Manual':
      norm(row.observations||'').includes('concessao automatica')?'Automática':'Outro';
    const query=norm(join([who(row),row.rg,row.rank,row.name,service(row),row.cycleId,row.chance,origin,row.observations]));
    return {row,origin,query,iso:isoOf(row)};
  });
  const sourceIds=new Set();
  const duplicates=new Set();
  for(const {row} of entries){
    if(!row.id||sourceIds.has(row.id))duplicates.add(row.id);
    sourceIds.add(row.id);
  }

  let limit=pageSize,displayed=[],fetching=false,partial=false;
  const failed=new Set(),selected=new Set();
  const q=input('search',previous.q),from=input('date',previous.from),to=input('date',previous.to);
  q.placeholder='RG, nome ou serviço';q.maxLength=100;
  const status=select([['','Todos'],...['Agendado',...results].map(v=>[v,v])],previous.status||'');
  const owner=select([['','Todas'],['pending','A classificar'],...owners],quotas?previous.owner||'':'');
  const count=node('p','caption'),notice=node('p','caption');
  count.setAttribute('role','status');
  const filters=div('rah-filters',field('Buscar',q),field('De',from),field('Até',to),field('Resultado',status));
  if(quotas)filters.append(field('Cota',owner));
  const clear=btn('Limpar',()=>{for(const el of [q,from,to,status,owner])el.value='';update();q.focus();});
  filters.append(clear);
  const batch=btn('Definir cota',()=>quotaEditor(ui,Array.from(selected)),'primary');
  const mark=btn('Selecionar exibidos',()=>{
    const choices=displayed.filter(canClassify);
    if(choices.length>100)return ui.message('Filtre até 100 lançamentos para selecionar todos de uma vez.');
    for(const entry of choices)selected.add(entry);
    paint();
  });
  const clearBatch=btn('Desmarcar',()=>{selected.clear();paint();});
  const tools=div('ra-tools',count);
  if(classify)tools.append(mark,clearBatch,batch);
  const repeat=btn('Consultar cotas novamente',()=>{failed.clear();paint();});
  const group=div('rah-head',filters,tools,notice,repeat);
  const cards=div('ra-list');
  const more=btn('Carregar mais',()=>{limit+=pageSize;paint();});
  if(edit&&dashboard.activeCycle?.id&&list(dashboard.launchQueue).some(operational))
    root.append(div('ra-tools',btn('Novo lançamento manual',()=>manual(ui),'primary')));
  root.append(group,cards,more);
  function update(){
    if(ui.state)ui.state.historyFilters={q:q.value,from:from.value,to:to.value,status:status.value,owner:owner.value};
    limit=pageSize;
    selected.clear();
    paint();
  }
  for(const el of [q,from,to,status,owner])el.oninput=update;

  function canClassify({meta}){
    return classify && !partial && meta?.editable===true && ['record','opportunity'].includes(meta.quotaSource);
  }
  function syncBatch(){
    batch.textContent=selected.size?'Definir cota ('+selected.size+')':'Definir cota';
    batch.disabled=clearBatch.disabled=selected.size===0;
    mark.disabled=!displayed.some(item=>canClassify(item)&&!selected.has(item));
  }
  function rowCard(entry){
    const {row,iso,origin,meta}=entry;
    const card=node('article','ra-card rah-record');
    const line=div('ra-row rah-name');
    const label=join([iso?day(iso):row.date,who(row)]);
    if(canClassify(entry)){
      const check=input('checkbox');
      check.checked=selected.has(entry);
      check.setAttribute('aria-label','Selecionar '+label);
      check.onchange=()=>{
        if(check.checked&&selected.size>=100){
          check.checked=false;
          ui.message('Selecione até 100 lançamentos por lote.');
          return;
        }
        if(check.checked)selected.add(entry);else selected.delete(entry);
        card.classList.toggle('rah-selected',check.checked);
        syncBatch();
      };
      line.append(check);
      card.classList.toggle('rah-selected',check.checked);
    }
    line.append(node('strong','',label));
    const info=div('rah-info',line,serviceLabels(ui,row.serviceUnit,row.serviceLocation,row.serviceRole),
      node('p','caption',join([hours(row.hours),row.cycleId,row.chance,origin])));
    if(row.observations){
      const details=node('details','rah-observations',node('summary','','Observações'),node('p','',row.observations));
      details.open=!!entry.expanded;
      details.ontoggle=()=>{if(details.isConnected)entry.expanded=details.open;};
      info.append(details);
    }
    const tags=div('ra-row rah-tags');
    addRecordIndicators(tags,ui,row,duplicates.has(row.id));
    if(quotas){
      const text=meta?meta.quotaSource==='unresolved'?'Vínculo a conferir':quotaLabel(meta.quotaOwner):
        duplicates.has(row.id)||failed.has(row.id)?'Cota indisponível':'Consultando cota…';
      const caption=meta?meta.quotaSource==='unresolved'?'Cota · '+text:quotaText(meta.quotaOwner):text;
      if(canClassify(entry)){
        const control=btn(caption,()=>quotaEditor(ui,[entry]));
        control.classList.add('rah-quota');
        control.title='Alterar apenas a cota utilizada';
        control.setAttribute('aria-label','Cota · '+text+' · '+label);
        tags.append(control);
      }else tags.append(pill(caption,'grey'));
    }
    const actions=div('ra-row rah-actions');
    if(edit&&operational(row)&&iso&&!duplicates.has(row.id)){
      if(row.scheduled){
        if(iso<=ui.today&&Number.isFinite(row.hours)&&row.hours>0)actions.append(btn('Marcar como realizado',()=>
          ui.write('finalizeRasSchedule',[{id:row.id,rg:digits(row.rg),date:iso,hours:row.hours,situation:'Realizado',confirmUnchangedSchedule:true}],
            'Confirmar RAS realizado?\n\n'+join([label,hours(row.hours),service(row)])),'primary'));
        actions.append(btn('Informar resultado',()=>manual(ui,row)));
      }
      if(classify&&meta?.quotaSource==='opportunity'&&meta.opportunityId&&row.cycleId&&
        ['direct','explicit'].includes(row.serviceDetailsResolution)&&['scheduled','completed'].includes(row.situationKey)){
        actions.append(btn('Editar vaga',()=>serviceEditor(ui,entry)));
      }
      if(classify&&directId.test(row.id)&&['scheduled','completed'].includes(row.situationKey)&&
        row.cycleId&&row.cycleId===dashboard.activeCycle?.id){
        actions.append(btn('Corrigir lançamento',()=>directEditor(ui.dialog('Corrigir lançamento').box,ui,row)));
      }
    }
    card.append(info,tags);
    if(actions.childElementCount)card.append(actions);
    return card;
  }
  // Consultar somente as cotas exibidas. Ao filtrar por cota, examinar
  // todos os candidatos do período em páginas sequenciais de até 100.
  async function loadQuotas(entries){
    fetching=true;
    const recordIds=entries.map(e=>e.row.id);
    try{
      const response=await ui.read('getRasHistoryQuotaAdmin',[{recordIds}]);
      if(!ui.current())return;
      const byId=new Map(list(response?.items).map(item=>[item.recordId,item]));
      if(response.version!==1||byId.size!==entries.length||response.items.length!==entries.length)throw Error();
      for(const entry of entries){
        const meta=byId.get(entry.row.id);
        if(meta?.quotaSource==='unresolved'||matchesContext(entry.row,meta,norm))entry.meta=meta;
        else failed.add(entry.row.id);
      }
    }catch{
      for(const id of recordIds)failed.add(id);
    }finally{
      fetching=false;
      if(ui.current())paint();
    }
  }
  function paint(){
    const query=norm(q.value).trim(),badPeriod=from.value&&to.value&&from.value>to.value;
    const candidates=badPeriod?[]:entries.filter(({row,iso,query:words})=>
      (!query||words.includes(query))&&(!status.value||norm(row.situation)===norm(status.value))&&
      (!from.value||iso>=from.value)&&(!to.value||(iso&&iso<=to.value)));
    const matches=owner.value?candidates.filter(({meta})=>meta&&meta.quotaSource!=='unresolved'&&
      (meta.quotaOwner||'pending')===owner.value):candidates;
    displayed=matches.slice(0,limit);
    const scope=owner.value?candidates:displayed;
    const remaining=quotas?scope.filter(({row,meta})=>!meta&&!duplicates.has(row.id)&&!failed.has(row.id)):[];
    partial=!!(owner.value&&remaining.length);
    const errors=quotas?scope.filter(({row})=>failed.has(row.id)||duplicates.has(row.id)).length:0;
    clear.hidden=!(q.value||from.value||to.value||status.value||owner.value);
    count.textContent=badPeriod?'A data final deve ser igual ou posterior à inicial.':
      displayed.length+' de '+matches.length+(matches.length===1?' lançamento':' lançamentos');
    notice.textContent=join([remaining.length?'Consultando cotas · '+remaining.length+' pendentes':'',
      errors?errors+' com cota indisponível. Atualize o Histórico se o registro mudou.':'']);
    notice.hidden=!notice.textContent;
    repeat.hidden=!errors||fetching||!scope.some(e=>failed.has(e.row.id));
    more.hidden=displayed.length>=matches.length;
    cards.replaceChildren(...displayed.map(rowCard));
    syncBatch();
    if(remaining.length&&!fetching)void loadQuotas(remaining.slice(0,100));
  }
  paint();
}
