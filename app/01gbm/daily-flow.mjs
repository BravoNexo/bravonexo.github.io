// All state is scoped to the authenticated tab. Sending and checking are
// separate actions. A receipt never causes a replay of the request it checks.
const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const metadata=item=>item&&({revision:item.revision,status:item.status,stateHash:item.stateHash});
const uncertain='A confirmação ainda não chegou. Confira o envio original antes de continuar.';
const conflict='Outra alteração foi salva na Central. Seus ajustes continuam nesta tela. Confira a versão atual antes de recomeçar.';
function check(condition){if(!condition)throw Error('Resposta divergente.');}

export function dailyFlow({date,command,pending,current,changed,uuid=()=>crypto.randomUUID()}){
  let running=false;
  const task=()=>pending.get('daily');
  function write(phase,state,item,finish,buildReference){
    const operation=phase==='link'?'finalize':item?.status==='finalized'?'edit':'save';
    const body={operation,operationId:uuid(),dateIso:date,expectedRevision:item?.revision??0,
      ...(buildReference?{buildReference}:{})};
    return {phase,state,item:metadata(item),dateIso:date,body,finish};
  }
  function remember(step){pending.set('daily',step);return step;}
  function stop(step,message,stale=false){
    pending.delete('daily');
    return {state:step.state,item:step.item,saved:step.phase!=='draft',message,stale};
  }
  function waiting(step,message=uncertain){
    return {pending:true,message,phase:step.phase,canResume:step.canResume===true};
  }
  async function advance(step,read){
    const {phase,state,body,finish}=step,build=phase==='build';
    const {operationId}=body;
    const action=build?(read?'build-receipt':'build'):(read?'receipt':'write');
    const sent=build||read?{...body}:{...body,state};
    // Every build and receipt carries the fingerprint of the exact saved revision.
    if(!read)step.canResume=false;
    let reply;
    try{
      reply=await command(action,sent);
      if(!current())return;
      check(reply?.operationId===operationId&&reply.dateIso===date);
      if(build){
        const ref=reply.buildReference;
        check(ref?.dateIso===date&&ref.requestId===operationId&&hash(ref.requestHash)&&
          (!body.requestHash||ref.requestHash===body.requestHash));
        body.requestHash=ref.requestHash;
        if(reply.outcome==='not_sent'){
          if(read||step.wasUncertain){
            if(!read&&reply.error?.message)return waiting(step,reply.error.message+' Confira o resultado anterior antes de retomar.');
            step.canResume=true;
            return waiting(step,'A escala oficial não foi localizada. Você pode retomar a mesma solicitação.');
          }
          return stop(step,reply.error?.message||'O rascunho foi salvo. Confira os dados antes de finalizar.');
        }
        if(!['committed','unchanged'].includes(reply.outcome)||reply.data?.saved!==true){
          step.wasUncertain=true;
          if(read&&reply.outcome==='uncertain')step.canResume=true;
          return waiting(step,reply.error?.message||uncertain);
        }
        check(reply.data.dateIso===date);
        changed();
        const link=write('link',state,step.item,true,ref);
        link.alerts=(reply.data.alertas||[]).filter(s=>typeof s==='string');
        link.output=reply.data.output?.status;
        return advance(remember(link),false);
      }
      if(reply.status==='conflict'){
        return stop(step,phase==='link'?'A composição foi confirmada, mas a revisão do dia mudou. Confira a escala na Central antes de qualquer novo envio.':conflict,true);
      }
      if(read&&reply.status==='not_found'){
        // SQL closes a missing workspace request under lock. Only the missing
        // link may get a fresh ID here, never rebuild an official composition.
        if(phase==='link'){
          step.body={...body,operationId:uuid()};
          step.canResume=true;
          return waiting(step,'A escala oficial foi confirmada. Retome apenas a vinculação ao rascunho.');
        }
        return stop(step,'A tentativa foi encerrada sem gravar. Confira a distribuição e salve de novo.');
      }
      const item=reply.item;
      check(reply.status==='saved'&&item?.status===(phase==='link'?'finalized':'draft')&&
        Number.isSafeInteger(item.revision)&&item.revision>0&&
        [body.expectedRevision,body.expectedRevision+1].includes(item.revision)&&hash(item.stateHash));
      if(phase==='link')check(item.buildReference?.requestId===body.buildReference.requestId &&
        item.buildReference.requestHash===body.buildReference.requestHash&&item.stateHash===step.item.stateHash);
      changed();
      if(finish && phase==='draft'){
        // Confirm a fingerprint before dispatch. Even if the network loses
        // the entire build response and the draft changes, this receipt works.
        const intended={dateIso:date,operationId:uuid(),expectedRevision:item.revision,stateHash:item.stateHash};
        try{
          const plan=await command('build-plan',intended);
          if(!current())return;
          check(plan.dateIso===date&&plan.operationId===intended.operationId&&hash(plan.requestHash));
          return advance(remember({phase:'build',dateIso:date,item:metadata(item),state,finish,
            body:{...intended,requestHash:plan.requestHash}}),false);
        }catch(error){
          if(!current())return;
          if(['DENIED','MODULE_DENIED','EXPIRED'].includes(error?.code))throw error;
          return stop({state,item,phase:'build'},error.code==='STALE'?conflict:
            'Rascunho salvo. Não foi possível conferir a composição. A finalização não foi enviada.',error.code==='STALE');
        }
      }
      pending.delete('daily');
      return {item,state,saved:true,alerts:step.alerts,output:step.output,message:phase==='link'?'Escala finalizada na Central.':'Rascunho salvo na Central.'};
    }catch(error){
      if(!current())return;
      if(['DENIED','MODULE_DENIED','EXPIRED'].includes(error?.code))throw error;
      if(build&&error?.code==='STALE')return stop(step,conflict,true);
      if(!read && !step.wasUncertain && ['NOT_SENT','INVALID','STALE'].includes(error?.code)){
        if(phase==='link'){
          step.canResume=true;
          return waiting(step,'A escala oficial foi confirmada. Falta vincular a confirmação ao rascunho. Retome esta etapa.');
        }
        return stop(step,error.code==='STALE'?conflict:error.code==='INVALID'?
          'Confira os dados da escala. A Central recusou esta solicitação.':
          'A solicitação parou antes do envio. Seus ajustes foram mantidos.',error.code==='STALE');
      }
      step.wasUncertain=true;
      return waiting(step);
    }
  }
  async function run(mode,state,item){
    if(!current()||running)return;
    running=true;
    try{
      const open=task();
      if(open){
        check(open.dateIso===date);
        if(mode==='resume'&&open.canResume)return await advance(open,false);
        if(mode==='check')return await advance(open,true);
        return waiting(open);
      }
      check(['save','finish'].includes(mode)&&state?.dateIso===date);
      return await advance(remember(write('draft',structuredClone(state),item,mode==='finish')),false);
    }finally{running=false;}
  }
  return {run,task};
}
