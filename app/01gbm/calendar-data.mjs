const localDate = new Intl.DateTimeFormat('pt-BR',{
  timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit'
});

export function brasiliaToday(now=new Date()) {
  return localDate.format(now).split('/').reverse().join('-');
}

const situations = new Map([['AGENDADO','Agendado'],['REALIZADO','Realizado']]);
const byDate = (a,b)=>a.date.localeCompare(b.date);

// Classify by exact vehicle prefix, never a partial match in a location name.
const roleKey=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();
export function agendaVehicle(location) {
  return /^(ABT|ABS|ASE|AT|AEM|AR)(?:[\s./–—-]*\d+)?$/.exec(roleKey(location))?.[1]||'';
}

const roleNames=new Map([
  ['CONDUTOR',['driver','Condutor']],['GUARNICAO',['crew','Guarnição']],
  ['CHEFE DA GUARNICAO',['chief','Chefe de Guarnição']],
  ['CHEFE DE GUARNICAO',['chief','Chefe de Guarnição']],
  ['ADJUNTO',['deputy','Adjunto']],['ADJUNTO DA ALA CEGA',['deputy','Adjunto da ala cega']],
  ['CMT DA GUARDA',['commander','Comandante da Guarda']],
  ['COMANDANTE DA GUARDA',['commander','Comandante da Guarda']],
  ['ENC. MOTORISTAS',['driverLead','Encarregado de Motoristas']],
  ['ENCARREGADO DE MOTORISTAS',['driverLead','Encarregado de Motoristas']],
  ['OPERADOR DE HIDRANTE',['crew','Operador de hidrante']],
  ['OPERADOR DE CESTO',['crew','Operador de cesto']],
  ['GUARDA',['guard','Guarda']],['SENTINELA',['guard','Sentinela']],
  ['CAFE DA MANHA',['coffee','Café da manhã']],
  ['SOBREAV. SERV. GERAIS',['standby','Sobreaviso de Serviços Gerais']],
  ['RESP. P/ CONSERVACAO',['other','Responsável pela conservação']],
  ['PERMANENCIA SSMOP',['other','Permanência SsMOp']]
]);

export function agendaRole(role,location='') {
  const key=roleKey(role);
  const known=roleNames.get(key);
  // Only the agenda summary groups the lower ABS/ABT positions. The day
  // details use the original assignment, including line and auxiliary numbers.
  const vehicle=agendaVehicle(location);
  if((vehicle==='ABS'||vehicle==='ABT') && key && key!=='FUNCAO A DEFINIR') {
    if(key==='CONDUTOR'||key==='COND.')return {kind:'driver',label:'Condutor'};
    if(key==='CHEFE'||known?.[0]==='chief'||/^CH(?:EFE)?\.? (?:(?:DE|DA) )?GUARN(?:ICAO)?\.?$/.test(key))
      return {kind:'chief',label:'Chefe'};
    return {kind:'crew',label:'Guarnição'};
  }
  if(key==='CHEFE')return {kind:'crew',label:'Chefe'};
  if(known)return {kind:known[0],label:known[1]};
  const numbered=/^(CHEFE (?:DE )?LINHA|AJUDANTE (?:DE )?LINHA|AUXILIAR|EMERGENCIA MEDICA|COMUNICANTE)( \d+)?$/.exec(key);
  if(numbered) {
    const name=numbered[1].replace(' DE LINHA',' LINHA'),number=numbered[2]||'';
    if(name==='COMUNICANTE')return {kind:'radio',label:'Comunicante'+number};
    if(name==='CHEFE LINHA')return {kind:'crew',label:'Chefe de Linha'+number};
    if(name==='EMERGENCIA MEDICA')return {kind:'medical',label:'Emergência médica'+number};
    return {kind:'crew',label:(name==='AUXILIAR'?'Auxiliar':'Ajudante de Linha')+number};
  }
  if(/^TOQUE (?:DE )?FOGO\b/.test(key)) {
    const period=/^TOQUE (?:DE )?FOGO (\d{1,2})H? A[S]? (\d{1,2})H?$/.exec(key);
    return {kind:'fire',label:period?'Toque de Fogo '+period[1]+'h às '+period[2]+'h':role};
  }
  return {kind:'other',label:role};
}

export function agendaAssignment(raw) {
  // Only the last suffix is provenance. Other slashes may be part of the
  // position, e.g. "RESP. P/ CONSERVAÇÃO" or a security post and its time.
  const source=raw.match(/\s+·\s+(RAS|Permuta|Expediente)$/)?.[1]||'';
  const value=source?raw.slice(0,raw.lastIndexOf('·')).trim():raw.trim();
  const pair=/^(.+?)\s+\/\s+(.+)$/.exec(value);
  if(!pair)return {...agendaRole(value),location:'',source};
  let [,location,role]=pair;
  const area=roleKey(location);
  if(area==='COMUNICACAO' && /^OPERADOR [12]$/.test(roleKey(role))) {
    return {kind:'radio',label:'Comunicante '+role.slice(-1),location:'',source};
  }
  if(area==='SEGURANCA')return {kind:'guard',label:'Guarda · '+role,location:'',source};
  const parsed=agendaRole(role,location);
  if(area==='SERVICO INTERNO')location=parsed.kind==='other'?'Serviço interno':'';
  if(area==='SOBREAVISO')location='Sobreaviso';
  if(area==='SOBREAVISO GRD')location='Sobreaviso GRD';
  return {...parsed,location,source};
}

// Only some records carry an ID. Use the full visible event for older
// records, never just the date: a day can include several different services.
function addOnce(events,seen,id,item) {
  const key=id ? 'id:'+id : JSON.stringify(item);
  if(seen.has(key))return;
  seen.add(key);
  events.push(item);
}

export function personalCalendar(data,services,swaps) {
  const month=data.month+'-';
  const warnings=new Set(data.warnings);
  const ras=[], permutas=[];
  if(!Array.isArray(services?.services)) {
    warnings.add('Não foi possível consultar seus RAS. A agenda pode estar incompleta.');
  } else {
    if(services.truncated)warnings.add('O Controle de RAS mostra até 100 registros. Alguns serviços podem não aparecer neste mês.');
    const seen=new Set();
    for(const row of services.services) {
      const {dateIso:date,startTime,hours,origin,location,role,cancellationStatus}=row;
      const situation=situations.get(row.situation.trim().toUpperCase());
      if(!date.startsWith(month) || !situation || ['APROVADA','RESOLVIDA'].includes(cancellationStatus))continue;
      addOnce(ras,seen,row.recordId,{date,startTime,hours,origin,location,role,situation,
        cancellationStatus:cancellationStatus==='PENDENTE'?'PENDENTE':''});
    }
    ras.sort((a,b)=>byDate(a,b) || a.startTime.localeCompare(b.startTime));
  }

  if(!Array.isArray(swaps?.history) || !Array.isArray(swaps?.upcoming)) {
    warnings.add('Não foi possível consultar suas permutas. A agenda pode estar incompleta.');
  } else {
    if(month+'01'<swaps.historyStart) {
      const first=swaps.historyStart.split('-').reverse().join('/');
      warnings.add('O histórico de permutas cobre os últimos 40 dias. As permutas anteriores a '+first+' não aparecem aqui.');
    }
    const seen=new Set();
    for(const row of [...swaps.history,...swaps.upcoming]) {
      const {date,status,direction,counterpart}=row;
      if(!date.startsWith(month) || !['AUTORIZADA','AGUARDANDO ANÁLISE'].includes(status))continue;
      addOnce(permutas,seen,row.cancel?.requestId,{date,status,direction,counterpart});
    }
    permutas.sort(byDate);
  }
  return {...data,ras,swaps:permutas,warnings:[...warnings]};
}
