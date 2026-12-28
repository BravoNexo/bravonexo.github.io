import {rasLabels} from './ras-labels.mjs?v=1.2';

const owners=[['GBM_1','1º GBM'],['DBM_1_1','DBM 1/1']];
const trim=value=>String(value??'').trim();
const rgKey=p=>trim(p.rg).replace(/\D/g,'').replace(/^0+(?=\d)/,'');
const fold=value=>trim(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
const status=row=>fold(row.status);
const active=row=>['aberta','em distribuicao'].includes(status(row));
const openId=id=>typeof id==='string'&&id.length<=119&&/^OP-(?!DIR-)[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(id);
const count=(n,one,many)=>n+' '+(n===1?one:many);
const vacancies=n=>count(n,'vaga','vagas');
const subscriptions=n=>count(n,'inscrito','inscritos');
const pair=(location,role)=>JSON.stringify([fold(location),fold(role)]);

// The Central sends both civil dates and timestamps. The service day never
// shifts to the previous date when the browser uses a different timezone.
function iso(value){
  const base=trim(value).split(/[T ]/)[0];
  const text=base.replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,(_,d,m,y)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'));
  if(!/^\d{4}-\d\d-\d\d$/.test(text))return '';
  const stamp=Date.parse(text+'T00:00:00Z');
  return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===text?text:'';
}
const hour=value=>trim(value).replace(/^(\d?\d:\d\d):00$/,'$1').padStart(5,'0');
const byDay=(a,b)=>iso(a.date).localeCompare(iso(b.date))||hour(a.startTime).localeCompare(hour(b.startTime));
const label=(item,ui)=>[ui.day(iso(item.date)),item.startTime,item.hours+'h',item.origin,item.location,item.role].filter(Boolean).join(' · ');
function snapshot(row){
  const {date,startTime,hours,origin,location,role}=row;
  return {date:iso(date),startTime:hour(startTime),hours:Number(hours),origin:trim(origin),location:trim(location),role:trim(role)};
}

// One preference can cover several identical vacancies. Correct the whole
// group together and reject a change that would merge two preference lists.
function groupFor(row,rows){
  const expected={...snapshot(row),deadline:iso(row.deadline),observations:trim(row.observations)};
  const ids=[],others=new Set();
  for(const entry of rows){
    if(status(entry)!=='aberta')continue;
    const other=snapshot(entry);
    if(['date','startTime','origin','hours'].some(k=>other[k]!==expected[k])||
      iso(entry.deadline)!==expected.deadline||trim(entry.observations)!==expected.observations)continue;
    if(other.location===expected.location&&other.role===expected.role)ids.push(entry.id);
    else others.add(pair(other.location,other.role));
  }
  if(!ids.includes(row.id)||ids.length>100||!ids.every(openId)||new Set(ids).size!==ids.length||!expected.deadline)return null;
  return {ids:ids.sort(),expected,others};
}

function correction(ui,row,rows){
  const {dialog,field,node,input,select,write,btn,div}=ui;
  const group=groupFor(row,rows);
  if(!group)return ui.message('Atualize as oportunidades para conferir as vagas vinculadas.');
  const {ids,expected,others}=group;
  const {box}=dialog('Corrigir oportunidade');
  const place=input('text',expected.location);
  place.maxLength=120;
  const roles=[expected.role,...['Condutor','Guarnição'].filter(r=>fold(r)!==fold(expected.role))];
  const job=select(roles.map(v=>[v,v||'Não informada']),expected.role);
  const note=node('p','ra-note',ids.length>1?
    'Esta escolha reúne '+vacancies(ids.length)+'. A correção será aplicada a todas elas, preservando os inscritos e a ordem de preferência.':
    'Os inscritos e a ordem de preferência serão preservados.');
  const save=btn('Confirmar correção',()=>{
    const role=job.value,location=fold(place.value)===fold(expected.location)?expected.location:trim(place.value);
    if(role===expected.role&&location===expected.location)return ui.message('Altere a viatura ou a função para continuar.');
    if(location!==expected.location&&(/^[=+@-]|[\u0000-\u001f\u007f-\u009f<>]/u.test(location)||!/[\p{L}\p{N}]/u.test(location)||location.length>120))
      return ui.message('Informe uma viatura ou um local válido.');
    if(others.has(pair(location,role)))return ui.message('Já existe uma escolha com essa viatura e função. Corrigir uniria duas listas de inscritos.');
    const roleCorrection={ids,expected,location,role};
    return write('createRasOpportunityAdmin',[{roleCorrection}],
      'Corrigir '+vacancies(ids.length)+' de '+ui.day(expected.date)+'?\n'+
      expected.location+' · '+expected.role+' → '+location+' · '+role+'\nAs escolhas serão mantidas.');
  },'primary');
  box.append(node('strong','',label(row,ui)),note,div('ra-fields',field('Local ou viatura',place),field('Função',job)),save);
}

function manualGrant(ui,row,positions){
  const {node,div,admin,who,field,input,select,dialog,write,btn}=ui;
  const expected=snapshot(row);
  if(!openId(row.id)||!expected.date||!iso(row.deadline))return ui.message('Confira a vaga e o prazo antes da concessão.');
  if(iso(row.deadline)>=ui.today)return ui.message('Aguarde o fim do prazo de escolhas em '+ui.day(iso(row.deadline))+'.');
  const {box}=dialog('Conceder vaga');
  const search=input('search'),pick=select([['','Selecione o militar']],'');
  const people=admin.eligibleUsers.slice().sort((a,b)=>positions(a)-positions(b)||trim(a.name).localeCompare(trim(b.name),'pt-BR'));
  const result=node('p','caption');
  function filter(){
    const query=fold(search.value),matches=people.filter(p=>fold(who(p)).includes(query));
    pick.replaceChildren(node('option','','Selecione o militar'));
    pick.options[0].value='';
    for(const person of matches){
      const pos=positions(person);
      const option=node('option','',who(person)+(Number.isFinite(pos)?' · '+pos+'º':'')+' · '+person.balance+'h');
      option.value=String(person.rg);
      pick.append(option);
    }
    pick.value='';
    result.textContent=matches.length?count(matches.length,'militar encontrado','militares encontrados'):'Nenhum militar encontrado.';
  }
  filter();
  search.addEventListener('input',filter);
  const note=node('textarea','');
  note.maxLength=500;
  const commit=btn('Conceder esta vaga',()=>{
    const person=people.find(p=>String(p.rg)===pick.value);
    if(!person||!pick.value)return ui.message('Selecione o militar na lista.');
    if(trim(note.value).length<5)return ui.message('Informe uma justificativa de 5 a 500 caracteres.');
    const payload={rg:pick.value,opportunityId:row.id,expected,justification:trim(note.value),idempotencyKey:crypto.randomUUID()};
    return write('createDirectRasGrantAdmin',[payload],
      'Conceder esta vaga a '+who(person)+'?\n'+label(row,ui)+'\n'+row.id+'\n'+payload.justification+'\nA cota original será mantida.');
  },'primary');
  box.append(node('strong','',label(row,ui)),node('p','ra-note','A cota da vaga será mantida. A Central verificará a aptidão na data do RAS e o descanso mínimo de 8h entre RAS.'),
    div('ra-fields',field('Buscar por RG ou nome',search),field('Militar',pick)),result,field('Justificativa administrativa',note),commit);
}

function applicants(ui,rows,positions,slot){
  const {box}=ui.dialog(slot?'Inscritos na vaga':'Militares inscritos',{readOnly:true});
  const {node,div,field,select,who}=ui;
  const seen=new Map();
  const incomplete=()=>box.append(node('p','ra-note','O total de inscritos diverge da lista. Atualize as oportunidades e confira novamente.'));
  for(const item of rows){
    if(!Array.isArray(item.applicants)||item.applicants.length!==Number(item.preferenceCount))return incomplete();
    for(const person of item.applicants){
      const key=rgKey(person);
      if(!key||seen.has(key)&&(slot||who(seen.get(key))!==who(person)))return incomplete();
      seen.set(key,person);
    }
  }
  if(!slot&&ui.dashboard.totals?.registeredApplicants!=null&&Number(ui.dashboard.totals.registeredApplicants)!==seen.size)return incomplete();
  const options=[['queue','Fila contínua'],['seniority','Antiguidade']];
  if(slot)options.push(['priority','Preferência'],['date','Inscrição']);
  const order=select(options,'queue'),list=div('ra-list');
  const positive=n=>Number(n)>0?Number(n):Infinity;
  function fill(){
    const key=p=>order.value==='queue'?positions(p):order.value==='date'?positive(p.subscribedAt):
      order.value==='priority'?positive(p.preferenceOrder):positive(p.seniorityOrder);
    const sorted=[...seen.values()].sort((a,b)=>key(a)-key(b)||positive(a.seniorityOrder)-positive(b.seniorityOrder)||positive(a.subscribedAt)-positive(b.subscribedAt));
    list.replaceChildren();
    for(const row of sorted){
      const place=positions(row),line=node('article','ra-slot-person',ui.pill(Number.isFinite(place)?place+'º':'Sem posição'),node('strong','',who(row)));
      if(slot){
        const details=[row.preferenceOrder?row.preferenceOrder+'ª preferência':'Preferência não informada'];
        if(order.value==='date'&&row.subscribedAt)details.push(new Date(row.subscribedAt).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}));
        line.append(node('small','',details.join(' · ')));
      }
      list.append(line);
    }
  }
  order.addEventListener('change',fill);
  if(slot)box.append(node('strong','',label(slot,ui)));
  box.append(node('span','',subscriptions(seen.size)),field('Organizar por',order),list);
  fill();
}

// Accept the Central's clipboard layout (quantity through observations).
// Quota is chosen separately for these rows, never inferred from origin.
function fromSheet(text){
  const rows=[];
  let row=[],cell='',quoted=false;
  const source=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')+'\n';
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(c==='"'&&(quoted||!cell)){
      if(quoted&&source[i+1]==='"'){cell+=c;i++;}
      else quoted=!quoted;
    }else if(!quoted&&(c==='\t'||c==='\n')){
      row.push(trim(cell));cell='';
      if(c==='\n'){
        if(row.some(Boolean))rows.push(row);
        row=[];
      }
    }else cell+=c;
  }
  if(quoted)throw Error('Uma célula ficou com aspas abertas.');
  if(fold(rows[0]?.[0])==='quantidade'&&fold(rows[0]?.[1])==='data')rows.shift();
  if(!rows.length||rows.length>50)throw Error('Cole entre 1 e 50 linhas da planilha.');
  return rows.map((cols,i)=>{
    const [quantity,date,time,hours,origin,location,role,deadline,observations='']=cols;
    if(cols.length<8||cols.length>9||!iso(date)||!iso(deadline)||!/^([01]?\d|2[0-3]):[0-5]\d(:00)?$/.test(time))
      throw Error('Confira a ordem das colunas, as datas e a hora da linha '+(i+1)+'.');
    if(origin.length>100||location.length>120||role.length>120||observations.length>500)
      throw Error('Um texto da linha '+(i+1)+' ultrapassou o limite permitido.');
    return {quantity,date:iso(date),startTime:hour(time),hours:hours.replace(',','.'),origin,location,role,deadline:iso(deadline),observations};
  });
}

function createSlots(ui,batch){
  const {node,div,btn,dialog,field,input,select,today,message}=ui;
  const {box}=dialog(batch?'Criar oportunidades em lote':'Nova oportunidade');
  const defaults={quantity:1,date:new Date(Date.parse(today+'T00:00:00Z')+86400000).toISOString().slice(0,10),
    startTime:'08:00',hours:24,origin:'1º GBM',location:'',role:'Guarnição',deadline:today,observations:''};
  const editor=div('ra-list'),rows=div('ra-list'),review=div('ra-list');
  const models=new Map(),counter=node('strong','');
  function recount(){
    let total=0,n=0;
    for(const item of models.values()){
      total+=Number(item.fields.quantity?.value||0);
      item.title.textContent='Serviço '+(++n);
      item.remove.disabled=models.size<2;
    }
    counter.textContent=total+' de 50 vagas';
  }
  function getValues(fields){
    return Object.fromEntries(Object.entries(fields).map(([k,control])=>[k,control.type==='number'?Number(control.value):trim(control.value)]));
  }
  function add(item=defaults){
    if(models.size>=50)return message('Use até 50 vagas por lote.');
    const card=div('ra-list ra-slot-editor'),grid=div('ra-fields');
    const title=node('strong',''),fields={};
    function control(key,name,type,limits={}){
      const value=String(item[key]??'');
      const el=type==='select'?select([['','Selecione a cota'],...owners],value):input(type,value);
      Object.assign(el,limits);
      el.required=key!=='observations';
      grid.append(field(name,el));
      fields[key]=el;
    }
    const remove=btn('Remover',()=>{models.delete(card);card.remove();recount();});
    if(batch){
      card.append(div('ra-tools',title,btn('Duplicar',()=>add(getValues(fields))),remove));
      control('quantity','Quantidade','number',{min:1,max:20,step:1});
      fields.quantity.addEventListener('input',recount);
    }
    control('date','Data do RAS','date');
    control('startTime','Início','time');
    control('hours','Duração em horas','number',{min:0.01,max:168,step:'any'});
    control('origin','Unidade do serviço','text',{maxLength:100});
    control('location','Local ou viatura','text',{maxLength:120});
    control('role','Função','text',{maxLength:120});
    control('quotaOwner','Cota utilizada','select');
    control('deadline','Escolhas até o fim de','date');
    control('observations','Observações (opcional)','text',{maxLength:500});
    card.append(grid);
    models.set(card,{title,remove,fields});
    rows.append(card);
    if(batch)recount();
  }
  function submit(){
    const items=[];
    let total=0;
    for(const {fields} of models.values()){
      for(const el of Object.values(fields)){
        if(!el.reportValidity())return;
        if(el.required&&!trim(el.value)){el.focus();return message('Preencha os campos obrigatórios.');}
      }
      const item=getValues(fields);
      if(item.deadline>=item.date){fields.deadline.focus();return message('O prazo de escolhas deve terminar antes do dia do RAS.');}
      items.push(item);total+=item.quantity??1;
    }
    if(total>50)return message('O lote não pode ultrapassar 50 vagas.');
    const describe=item=>label(item,ui)+' · Cota '+owners.find(([id])=>id===item.quotaOwner)[1]+' · Escolhas até '+ui.day(item.deadline);
    if(!batch)return ui.write('createRasOpportunityAdmin',items,'Publicar a oportunidade?\n'+describe(items[0]));
    const payload={idempotencyKey:crypto.randomUUID(),items};
    const back=btn('Revisar dados',()=>{review.hidden=true;editor.hidden=false;});
    const publish=btn('Confirmar e publicar',()=>ui.write('createRasOpportunitiesBatchAdmin',[payload],'Publicar '+vacancies(total)+'?'),'primary');
    review.replaceChildren(node('h3','',vacancies(total)+' no lote'),...items.map(item=>
      div('ra-slot-editor',node('strong','',item.quantity+' × '+describe(item)),node('p','caption',item.observations))),div('ra-tools',back,publish));
    editor.hidden=true;review.hidden=false;review.scrollIntoView({block:'start'});
  }
  if(batch){
    const paste=node('textarea','');
    const owner=select([['','Selecionar em cada linha'],...owners],'');
    const panel=node('details','ra-slot-editor',node('summary','','Colar do Excel'),
      node('p','ra-note','Use as colunas Quantidade, Data, Hora, Horas, Unidade, Viatura, Função, Prazo e Observações.'),
      field('Linhas da planilha',paste),field('Cota para as linhas coladas',owner));
    function importRows(replace){
      let parsed;
      try{parsed=fromSheet(paste.value);}catch(e){return message(e.message);}
      if(!replace&&models.size+parsed.length>50)return message('Use até 50 vagas por lote.');
      if(replace){
        if(!window.confirm('Substituir as linhas deste formulário pelas linhas coladas?'))return;
        rows.replaceChildren();models.clear();
      }
      for(const item of parsed)add({...item,quotaOwner:owner.value});
      paste.value='';panel.open=false;
    }
    panel.append(div('ra-tools',btn('Adicionar às linhas',()=>importRows(false)),btn('Substituir linhas',()=>importRows(true))));
    editor.append(panel);
  }
  add();
  const actions=div('ra-tools');
  if(batch)actions.append(counter,btn('Adicionar linha',()=>add()));
  actions.append(btn(batch?'Conferir lote':'Publicar oportunidade',submit,'primary'));
  editor.append(rows,actions);
  review.hidden=true;
  box.append(editor,review);
}

function matches(plan,selected){
  const ids=new Set(selected);
  if(!ids.size||ids.size!==selected.length||!Array.isArray(plan?.grants)||!Array.isArray(plan?.unassigned))return false;
  for(const g of plan.grants)if(!ids.delete(g?.opportunityId)||!/^\d+$/.test(trim(g.rg)))return false;
  for(const u of plan.unassigned)if(!ids.delete(u?.id))return false;
  return !ids.size;
}

// The browser only requests simulations and submits the resulting confirmation.
// It never computes a winner, moves a balance or sends a replacement list.
function simulate(ui,rows,edit){
  const {dialog,node,div,select,field,btn,read,write,who}=ui;
  const {box}=dialog('Simulação da distribuição');
  const originalIds=rows.map(row=>row.id);
  let ids=originalIds.slice(),initial,latest,loading=false,token='',timer;
  const mode=select([['redistribute','Redistribuir pela fila'],['keep','Manter indicações']],'redistribute');
  const picker=field('Ao desmarcar uma vaga',mode);
  const selected=div('ra-list'),statusText=node('strong',''),warnings=div('ra-list'),controls=div('ra-tools');
  const byId=new Map(rows.map(row=>[row.id,row]));
  const stillHere=()=>ui.current()&&box.isConnected&&box.contains(selected);
  const originalPeople=new Map();
  const previous=new Map();
  statusText.setAttribute('role','status');
  box.append(node('p','ra-note','A simulação considera a ordem de preferência e o descanso mínimo de 8h entre RAS. Desmarque uma vaga para deixá-la aberta com os inscritos.'),
    picker,statusText,warnings,selected,controls);
  const confirm=btn('Confirmar distribuição',()=>{
    if(!stillHere()||!token||loading||timer||!edit||!matches(latest,ids)||!latest.grants.length)return;
    const held=originalIds.length-latest.grants.length;
    return write('executeRasDistributionAdmin',[token],'Distribuir '+vacancies(latest.grants.length)+'?\n'+
      (ids.length<originalIds.length?(mode.value==='keep'?'Indicações mantidas.':'Fila recalculada.')+'\n':'')+
      (held?vacancies(held)+(held===1?' ficará em aberto.':' ficarão em aberto.'):''));
  },'primary');
  function render(error=''){
    const pending=loading||!!timer,fresh=!pending&&!error&&ids.length>0&&matches(latest,ids);
    picker.hidden=!initial?.grants.length;
    mode.disabled=loading;
    const n=fresh?latest.grants.length:0;
    statusText.textContent=error||(pending?'Calculando pela fila…':!ids.length?'Marque pelo menos uma vaga.':vacancies(n)+' para distribuir');
    warnings.replaceChildren();controls.replaceChildren();
    if(error)controls.append(btn('Recalcular seleção',request));
    if(fresh&&latest.cycleBoundaryReached)warnings.append(node('p','ra-note',latest.message||'Esta distribuição atinge o limite do ciclo.'));
    const deadlines=ids.map(id=>iso(byId.get(id)?.deadline)).filter(d=>d>=ui.today).sort();
    if(fresh&&deadlines.length)warnings.append(node('p','ra-note',
      'A simulação é uma prévia. A Central só confirma a distribuição após o fim do prazo de escolhas em '+ui.day(deadlines.at(-1))+' ou se você retirar da seleção as vagas ainda no prazo.'));
    if(n&&token&&edit){
      confirm.textContent='Confirmar e distribuir '+vacancies(n);
      controls.append(confirm);
    }
    const focus=selected.contains(document.activeElement)?document.activeElement.dataset.distribute:null;
    selected.replaceChildren();
    if(!initial)return;
    const grants=new Map(latest.grants.map(g=>[g.opportunityId,g]));
    const unassigned=new Map([...initial.unassigned,...latest.unassigned].map(item=>[item.id,item.reason]));
    const lines=[...initial.grants.map(g=>g.opportunityId),...initial.unassigned.map(u=>u.id)];
    for(const id of lines){
      const row=byId.get(id),checked=ids.includes(id),grant=grants.get(id);
      const card=div('ra-slot-choice'),title=node('strong','',label(row,ui));
      if(originalPeople.has(id)){
        const box=node('input','');
        box.type='checkbox';box.checked=checked;box.disabled=loading;box.dataset.distribute=id;
        box.addEventListener('change',()=>{
          const selectedIds=new Set(ids);
          if(box.checked)selectedIds.add(id);else selectedIds.delete(id);
          // An initially unassigned slot cannot replace an excluded winner
          // at a cycle boundary, including when the last winner is rechecked.
          ids=[...originalPeople.keys()].filter(key=>selectedIds.has(key));
          schedule();
        });
        card.append(node('label','ra-slot-select',box,title));
        if(focus===id)queueMicrotask(()=>box.focus({preventScroll:true}));
      }else card.append(title);
      card.append(node('small','',id));
      if(!checked){
        card.classList.add('ra-slot-held');
        card.append(node('strong','','Fica em aberto'));
      }else if(fresh&&grant){
        const prior=previous.get(id)??originalPeople.get(id);
        card.append(node('strong','',who(grant)),node('span','caption',
          [grant.preferenceOrder?grant.preferenceOrder+'ª opção':'',grant.balanceBefore+'h → '+grant.balanceAfter+'h'].filter(Boolean).join(' · ')));
        if(prior&&rgKey(prior)!==rgKey(grant)){
          card.classList.add('ra-slot-changed');
          card.append(node('p','caption','Indicação anterior · '+who(prior)));
        }
      }else if(fresh){
        card.append(node('strong','',unassigned.get(id)==='CYCLE_LIMIT'?'Reavaliar no próximo ciclo':'Sem concessão nesta simulação'));
      }
      selected.append(card);
    }
  }
  function schedule(){
    token='';clearTimeout(timer);
    timer=ids.length?setTimeout(request,300):null;
    render();
  }
  async function request(){
    if(!stillHere()||loading||!ids.length)return;
    timer=null;loading=true;token='';render();
    const keep=mode.value==='keep'&&ids.length<originalIds.length;
    const payload=keep?{mode:'keep',originalIds,selectedIds:ids}:ids;
    let error='';
    try{
      const result=await read('previewRasDistributionAdmin',[payload]);
      if(!stillHere())return;
      const plan=result?.plan;
      if(!matches(plan,ids)||(edit&&plan.grants.length&&!trim(result.confirmationToken)))
        throw Error('A simulação não corresponde às vagas. Confira a seleção e simule novamente.');
      if(!initial){
        initial=plan;
        for(const g of plan.grants)originalPeople.set(g.opportunityId,g);
      }
      for(const prior of latest?.grants||[])previous.set(prior.opportunityId,prior);
      latest=plan;token=edit?result.confirmationToken:'';
    }catch(e){error=e.message||'Não foi possível simular a distribuição.';}
    loading=false;
    if(stillHere())render(error);
  }
  mode.addEventListener('change',()=>{
    if(initial&&ids.length!==originalIds.length)schedule();
  });
  request();
}

export function renderSlots(root,ui){
  const {node,div,pill,btn,field,input,select,day,who,can,dashboard}=ui;
  const admin=can('ras.administracao')?ui.admin:null;
  const edit=!!admin&&can('ras.administracao',true);
  const open=admin?admin.opportunities.filter(active).sort(byDay):[];
  const source=admin?[...open,...dashboard.opportunities.filter(item=>!active(item))]:dashboard.opportunities.slice();
  const positions=new Map();
  if(admin)for(const row of dashboard.queue){
    const key=rgKey(row),value=Number(row.position);
    if(!key||!Number.isSafeInteger(value)||value<=0)continue;
    positions.set(key,positions.has(key)&&positions.get(key)!==value?Infinity:value);
  }
  const position=p=>positions.get(rgKey(p))??Infinity;
  const search=input('search');
  const filter=select([['active','Em aberto'],['all','Todas'],['distribuida','Distribuídas'],['closed','Canceladas ou encerradas']],admin?'active':'all');
  const filters=div('ra-fields',field('Buscar por data, unidade, viatura ou militar',search),field('Situação',filter));
  const tools=div('ra-tools'),actions=div('ra-tools'),list=div('ra-slot-grid'),summary=node('p','caption');
  const checked=new Set();
  const chosen=()=>open.filter(row=>checked.has(row.id));
  let visible=[];
  const run=btn('Simular distribuição',()=>simulate(ui,chosen(),edit),'primary');
  const cancel=btn('Cancelar selecionadas',()=>{
    const selected=chosen();
    if(!selected.length||!edit)return;
    return ui.write('cancelRasOpportunitiesAdmin',[selected.map(row=>row.id)],
      'Cancelar '+vacancies(selected.length)+'?\nAs preferências vinculadas serão canceladas. A ação ficará registrada na auditoria.\n'+
      selected.slice(0,5).map(row=>label(row,ui)).join('\n')+(selected.length>5?'\n…':''));
  },'danger');
  const all=btn('Marcar todas do filtro',()=>{
    for(const item of visible.filter(active))checked.add(item.id);
    show();
  });
  const clear=btn('Limpar seleção',()=>{checked.clear();show();});
  if(admin){
    const total=dashboard.totals?.registeredApplicants??new Set(open.flatMap(slot=>(slot.applicants??[]).map(rgKey))).size;
    const people=btn('Militares inscritos · '+total,()=>applicants(ui,open,position));
    tools.append(people);
    if(edit){
      const add=btn('Nova oportunidade',()=>createSlots(ui,false),'primary');
      const batch=btn('Criar em lote',()=>createSlots(ui,true));
      add.disabled=batch.disabled=!admin.cycle?.id;
      tools.append(add,batch);
      if(!admin.cycle?.id)tools.append(node('p','ra-note','Configure um ciclo para criar vagas.'));
    }
    actions.append(all,clear,run);
    if(edit)actions.append(cancel);
  }
  function buttons(){
    const n=checked.size;
    ui.setDirty?.(n>0);
    run.textContent=n?'Simular distribuição ('+n+')':'Simular distribuição';
    run.disabled=cancel.disabled=!n||n>100;
    all.disabled=!visible.some(item=>active(item)&&!checked.has(item.id));
    clear.disabled=!n;
    actions.hidden=!admin||!n&&all.disabled;
    summary.textContent=vacancies(visible.length)+(n?' · '+n+' na seleção':'')+(n>100?' · Selecione até 100 vagas por vez.':'');
  }
  function card(item){
    const available=admin&&active(item);
    const frame=node('article','ra-card ra-slot');
    const caption=node('strong','',[day(iso(item.date)),item.startTime,item.hours+'h'].filter(Boolean).join(' · '));
    const top=div('ra-row');
    if(available){
      const checkbox=node('input','');checkbox.type='checkbox';checkbox.checked=checked.has(item.id);
      checkbox.setAttribute('aria-label','Selecionar '+label(item,ui)+' · '+item.id);
      checkbox.addEventListener('change',()=>{
        if(checkbox.checked)checked.add(item.id);else checked.delete(item.id);
        buttons();
      });
      top.append(node('label','ra-slot-select',checkbox,caption));
    }else top.append(caption);
    top.append(pill(item.status,active(item)?'':'blue'));
    frame.append(top,rasLabels(item));
    const info=[item.deadline?'Escolhas até '+day(iso(item.deadline)):'',item.serviceWing?'Ala '+item.serviceWing:'',item.id];
    frame.append(node('small','caption',info.filter(Boolean).join(' · ')));
    if(item.observations)frame.append(node('p','caption',item.observations));
    if(item.winner)frame.append(node('strong','',who(item.winner)));
    const bar=div('ra-tools'),total=Number(item.preferenceCount)||0;
    if(available){
      const button=btn(subscriptions(total),()=>applicants(ui,[item],position,item));
      button.disabled=!total;
      bar.append(button);
      if(edit&&status(item)==='aberta'){
        const fix=btn('Corrigir oportunidade',()=>correction(ui,item,open));
        const grant=btn('Conceder vaga',()=>manualGrant(ui,item,position));
        grant.disabled=!admin.cycle?.id||!admin.eligibleUsers.length;
        bar.append(fix,grant);
      }
    }else bar.append(node('small','caption',subscriptions(total)));
    frame.append(bar);
    return frame;
  }
  function show(){
    const query=fold(search.value);
    visible=source.filter(item=>{
      const key=status(item);
      if(filter.value==='active'&&!active(item)||filter.value==='closed'&&!['cancelada','encerrada'].includes(key)||
        filter.value==='distribuida'&&key!=='distribuida')return false;
      return !query||fold([item.id,item.date,day(iso(item.date)),item.origin,item.location,item.role,item.observations,
        item.winner&&who(item.winner),...(item.applicants||[]).map(p=>who(p))].join(' ')).includes(query);
    }).sort(byDay);
    list.replaceChildren();buttons();
    if(!visible.length){list.append(node('p','empty','Nenhuma oportunidade para este filtro.'));return;}
    let cursor=0;
    function more(){
      const group=visible.slice(cursor,cursor+48);
      cursor+=group.length;
      next.remove();
      list.append(...group.map(card));
      if(cursor<visible.length)list.append(next);
    }
    const next=btn('Mostrar mais vagas',more);
    more();
  }
  const reset=()=>{checked.clear();show();};
  search.addEventListener('input',reset);
  filter.addEventListener('change',reset);
  root.append(tools,filters,actions,summary,list);
  show();
}
