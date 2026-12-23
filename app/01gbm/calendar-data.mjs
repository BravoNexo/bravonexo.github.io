const localDate = new Intl.DateTimeFormat('pt-BR',{
  timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit'
});

export function brasiliaToday(now=new Date()) {
  return localDate.format(now).split('/').reverse().join('-');
}

const situations = new Map([['AGENDADO','Agendado'],['REALIZADO','Realizado']]);
const byDate = (a,b)=>a.date.localeCompare(b.date);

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
