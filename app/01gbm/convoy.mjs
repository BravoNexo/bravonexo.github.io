// A single confirmation in the UI, with a separate Gestão receipt for each vehicle.
const keyRg=person=>String(person.rg||'').replace(/\D/g,'').replace(/^0+/,'');
export function crewProblem(entries){
  const ids=new Map(),rgs=new Map();
  for(const {title,driver,crew} of entries){
    if(!driver)return 'Selecione o condutor de '+title+'.';
    for(const person of [driver,...crew]){
      const rg=keyRg(person),prior=ids.get(person.id)||(rg && rgs.get(rg));
      if(prior)return person.name+(prior===title?' aparece duas vezes em '+title:
        ' está em '+prior+' e '+title)+'. Confira a guarnição.';
      ids.set(person.id,title);
      if(rg)rgs.set(rg,title);
    }
  }
  return '';
}

export function createConvoy(view,date,action,items){
  if(!['fleet','external'].includes(view)||!['entrada','saida'].includes(action)||
    (action==='entrada' && (view!=='fleet'||items.some(i=>i.destination!=='Quartel')))||
    items.length<2||new Set(items.map(i=>i.id)).size!==items.length)
    throw Error('Seleção inválida.');
  return {view,action,index:0,running:false,items:items.map(({title,id,...fields})=>({
    title,state:'ready',check:{requestId:crypto.randomUUID(),date,id,action},fields
  }))};
}

// Only "ready" items can be written. A missing reply freezes the queue at
// the original request; checking its receipt never sends the next vehicle.
export async function advanceConvoy(batch,command,checking,live,progress){
  if(batch.running||!live())return;
  const first=batch.items[batch.index];
  if(first?.state!==(checking?'pending':'ready'))return;
  batch.running=true;
  try {
    while(live() && batch.index<batch.items.length){
      const item=batch.items[batch.index],{check}=item;
      if(item.state!==(checking?'pending':'ready'))break;
      item.state=checking?'checking':'writing';progress();
      let outcome='pending';
      try{
        const r=await command(batch.view+(checking?'-receipt':'-write'),checking?check:{...item.fields,...check});
        if(r?.requestId===check.requestId && ['confirmed','conflict','rejected','notes-unavailable'].includes(r.state))
          outcome=r.state;
      }catch(error){
        if(!checking && ['STALE','MODULE_DENIED','INVALID','NOT_SENT','BUSY'].includes(error?.code))outcome='blocked';
      }
      item.state=outcome;
      if(outcome==='confirmed')batch.index++;
      if(!live())break;
      progress();
      if(checking||outcome!=='confirmed')break;
    }
  }finally{batch.running=false;}
}
