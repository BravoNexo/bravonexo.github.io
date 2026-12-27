const zone=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
const normalized=value=>value.toUpperCase().normalize('NFD').replace(/\p{M}/gu,'').trim().replace(/\s+/g,' ');

// A Gestão shift can span two civil days. Its end belongs to the next team.
export function belongsToShift(instant,shift) {
  const at=Date.parse(instant);
  return at>=Date.parse(shift.start) && at<Date.parse(shift.end);
}

export function filterHistory(rows,query,direction) {
  const q=normalized(query);
  const digits=/^[\d. -]+$/.test(q)?q.replace(/\D/g,''):'';
  const compact=q.replace(/[\s-]/g,'');
  return rows.filter(row=>(!direction || row.direction===direction) &&
    (!q || normalized(row.name).includes(q) || (digits && row.rg?.includes(digits)) ||
     (compact && ['Viatura do quartel','Veículo externo','Particular'].includes(row.category) &&
       normalized(row.name).replace(/[\s-]/g,'').includes(compact))));
}

export function createPeopleHistory({node,div,command,current,localTime,civilLabel,now,shift=null}) {
  const element=div('ph-panel');
  const prefix=shift?'commander-history-':'people-history-';
  let retired=false, version=0, busy=false, failed=false, offset=0;
  let period={start:null,end:null}, cursor=null, rows=[], ids=new Set();
  const dateField=(label,key,value)=>{
    const field=node('input','');
    field.type='date';field.required=true;field.value=value;field.id=prefix+key;
    return [field,node('label','ph-labeled',label,field)];
  };
  const clock=Number.isFinite(Date.parse(now))?Date.parse(now):Date.now();
  let initial=zone.format(clock-48*3600000), today=zone.format(clock);
  if(shift)period={start:shift.date,end:zone.format(Date.parse(shift.end)-1)};
  const [start,from]=dateField('De','start',initial), [end,through]=dateField('Até','end',today);
  const form=node('form','ph-form');
  const consult=node('button','ph-apply','Consultar');
  consult.type='submit';
  const reset=node('button','ph-back','Últimas 48h');
  reset.type='button';
  const query=node('input','');
  query.type='search';query.id=prefix+'query';query.maxLength=100;query.autocomplete='off';
  query.autocapitalize='characters';query.spellcheck=false;query.placeholder='Nome ou RG';
  const direction=node('select','');
  const category=node('select','');
  category.id=prefix+'category';
  for(const [key,title] of [['','Pessoas'],['private','Veículos particulares'],['fleet','Viaturas do quartel'],['external','Veículos externos']]) {
    const option=node('option','',title);option.value=key;category.append(option);
  }
  direction.id=prefix+'direction';direction.name='direction';
  for(const [val,label] of [['','Todas'],['in','Entrada'],['out','Saída']]) {
    const option=node('option','',label);option.value=val;direction.append(option);
  }
  const status=node('p','ph-status'), warning=node('p','ph-warning'), list=node('ol','ph-list');
  status.setAttribute('role','status');warning.setAttribute('role','alert');
  const more=node('button','ph-more');
  more.type='button';
  if(shift)consult.textContent='Atualizar movimentações';
  form.append(node('label','ph-labeled','Categoria',category),...(shift?[]:[div('ph-range',from,through,consult,reset)]),
    div('ph-range ph-search',node('label','ph-labeled','Buscar',query),node('label','ph-labeled','Movimentação',direction)));
  if(shift)form.append(consult);
  element.append(form,status,warning,list,more);

  function item(row) {
    const enter=row.direction==='in', title=enter?'Entrada':'Saída';
    const stamp=node('time','',localTime.format(new Date(row.at)));
    stamp.dateTime=row.at;
    const li=node('li','ph-event '+(enter?'ph-in':'ph-out'),
      div('ph-line',node('strong','',row.name),node('span','ph-tag',title)),
      div('ph-line ph-meta',node('span','',row.category+(row.rg?' · RG '+row.rg:'')),stamp));
    if(row.reason)li.append(node('p','ph-reason',row.reason));
    if(row.notes)li.append(node('p','ph-notes',node('strong','','Observações'), ' · ',row.notes));
    return li;
  }
  function paint() {
    const matches=filterHistory(rows,query.value,direction.value);
    const shown=matches.slice(0,offset+50), left=matches.length-shown.length;
    const label=shift?'Serviço de '+civilLabel(shift.date):period.start?civilLabel(period.start)+' a '+civilLabel(period.end):'Últimas 48h';
    const summary=matches.length===0 ?
      (busy?'Consultando…':cursor || failed?'Sem resultados nas páginas consultadas.':'Nenhuma movimentação encontrada.') :
      (left?shown.length+' de ':'')+matches.length+(matches.length===1?' movimentação':' movimentações');
    status.textContent=label+' · '+summary+(busy && rows.length?' · Consultando…':cursor && !busy?' · Há mais registros no período.':'');
    list.replaceChildren(...shown.map(item));
    more.hidden=!left && !cursor && !failed;
    more.disabled=busy && !left;
    more.textContent=left?'Mostrar mais resultados':failed?'Tentar novamente':busy?'Consultando…':'Consultar mais registros';
    category.disabled=consult.disabled=reset.disabled=busy;
  }
  async function read() {
    if(busy || retired)return;
    const token=++version;
    busy=true;failed=false;warning.textContent='';paint();
    try {
      // Cap each round of background work. A visible continuation also
      // covers periods with many pages or no matching names on the first ones.
      for(let page=0;page<4;page++) {
        const data=await command('people-history',{...period,cursor,...(category.value?{group:category.value}:{})});
        if(retired || token!==version || !current())return;
        if(!cursor && !period.start && Number.isFinite(Date.parse(data.asOf))) {
          const unedited=start.value===initial && end.value===today;
          initial=zone.format(Date.parse(data.asOf)-48*3600000);
          today=zone.format(Date.parse(data.asOf));
          if(unedited){start.value=initial;end.value=today;}
        }
        for(const row of data.rows)if(!ids.has(row.id)) {
          if(shift && !belongsToShift(row.at,shift))continue;
          ids.add(row.id);rows.push(row);
        }
        cursor=data.next;
        if(!cursor)break;
        paint();
      }
    } catch(error) {
      if(retired || token!==version || !current())return;
      const denied=error.code==='MODULE_DENIED';
      if(denied) {rows=[];ids.clear();cursor=null;}
      failed=!denied;
      warning.textContent=denied?'Sua função atual não permite consultar esta categoria.':
        'Não foi possível concluir a consulta.'+(rows.length?' Os registros exibidos são parciais.':'');
    } finally {
      if(!retired && token===version && current()){busy=false;paint();}
    }
  }
  function reload(range) {
    if(busy)return;
    period=range;offset=0;rows=[];cursor=null;ids.clear();void read();
  }
  form.onsubmit=event=>{
    event.preventDefault();
    if(shift)return reload(period);
    if(!start.value || !end.value || start.value>end.value) {
      warning.textContent='Informe a data inicial e uma data final igual ou posterior.';return;
    }
    reload({start:start.value,end:end.value});
  };
  reset.onclick=()=>{start.value=initial;end.value=today;reload({start:null,end:null});};
  more.onclick=()=>{
    if(filterHistory(rows,query.value,direction.value).length>offset+50) {offset+=50;paint();}
    else {offset+=50;void read();}
  };
  direction.onchange=()=>{offset=0;paint();};
  category.onchange=()=>{
    query.value='';
    query.placeholder=category.value==='fleet'?'Prefixo':category.value?'Placa ou identificação':'Nome ou RG';
    reload(period);
  };
  query.oninput=()=>{
    const a=query.selectionStart,b=query.selectionEnd;
    query.value=query.value.toUpperCase();
    if(a!==null && b!==null)query.setSelectionRange(a,b);
    offset=0;paint();
  };
  void read();
  function refresh(group=''){
    if(retired || !current())return false;
    if(category.value!==group)return true;
    // Ignore an older read without clearing the guard's current filters.
    version++;busy=false;
    reload(period);
    return true;
  }
  return {element,refresh,dispose(){retired=true;version++;ids.clear();rows=[];element.replaceChildren();}};
}
