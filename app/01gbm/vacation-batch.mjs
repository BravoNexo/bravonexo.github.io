import {leavePeriod} from './personnel-leaves.mjs?v=1.15';

const limit=15;
const yearOK=value=>/^(?:20\d{2}|2100)$/.test(value);
const day=value=>value.split('-').reverse().join('/');
const normalize=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const title=row=>row.name+' · RG '+row.rg;
const optional={note:['Nota ou documento',150],bulletin:['Boletim',150],observations:['Observações',500]};
const failures={
  INVALID:'Revise os dados do lote antes de confirmar.',
  MODULE_DENIED:'A Central não autorizou esta operação. Confira seu acesso.',
  NOT_SENT:'O lote não foi enviado. Os dados foram preservados.',
  STALE:'Os registros mudaram. Atualize as férias antes de continuar.'
};
function period(row){
  if(!yearOK(row.startDate.slice(0,4)) || !/^\d{1,3}$/.test(row.days))return null;
  return leavePeriod(row.startDate,Number(row.days));
}
function item(row){
  return {itemId:crypto.randomUUID(),rg:row.rg,startDate:row.startDate,days:Number(row.days),
    referenceYear:row.referenceYear,note:row.note.trim(),bulletin:row.bulletin.trim(),observations:row.observations.trim()};
}
// An incomplete or mismatched receipt must never release a second submission.
function validResults(reply,body){
  return ['confirmed','unchanged'].includes(reply?.state) && Array.isArray(reply.items) &&
    reply.items.length===body.items.length && reply.items.every((result,i)=>{
      const expected=body.items[i];
      if(result?.itemId!==expected.itemId)return false;
      if(result.status==='invalid')return typeof result.message==='string' && !!result.message.trim();
      return ['saved','unchanged'].includes(result.status) && result.rg===expected.rg &&
        result.days===expected.days && result.startDate===expected.startDate &&
        result.returnDate===leavePeriod(expected.startDate,expected.days).returnDate;
    });
}

export function createVacationBatch({node,div,pill,current,command,changed,onClose=()=>{}}){
  let dialog=null,members=[],year='',refresh=null,rows=[],stage='edit',notice='';
  let waiting=null,checked=false,busy=false,results=null,refreshText='',paint=0;
  const here=()=>dialog && dialog.isConnected!==false && current();
  const status=(text,tone='')=>{
    const el=div('vb-status '+tone,text);
    el.setAttribute('role','status');
    return el;
  };
  const button=(key,text,action,style='')=>{
    const ticket=paint;
    const b=node('button','vb-button '+style,text);
    b.type='button';
    b.dataset.vacationBatch=key;
    b.disabled=busy;
    b.onclick=()=>{if(here() && ticket===paint && !busy && !b.disabled)return action();};
    return b;
  };
  function suspend(){
    paint++;
    if(dialog){dialog.close();dialog.remove();dialog=null;}
    members=[];year='';refresh=null;
  }
  function clear(){
    rows=[];stage='edit';notice='';waiting=null;checked=false;results=null;
  }
  function reset(){
    suspend();clear();busy=false;refreshText='';
  }
  function close(discard=false){
    if(busy)return;
    if(discard || results)clear();
    const fn=refresh,text=refreshText;
    suspend();
    refreshText='';
    if(text && fn && current())fn(text);
    else if(current())onClose();
  }
  function open(host,options){
    if(dialog || !current())return;
    const counts=new Map();
    for(const p of options.members)counts.set(p.rg,(counts.get(p.rg)||0)+1);
    members=options.members.filter(p=>counts.get(p.rg)===1 && /^\d{3,12}$/.test(p.rg));
    year=String(options.year);
    refresh=options.refresh;
    // A changed roster requires explicit selection again before sending.
    if(stage==='review')stage='edit';
    dialog=node('dialog','vb-dialog');
    dialog.setAttribute('aria-label','Lançar férias em lote');
    dialog.oncancel=e=>{e.preventDefault();close();};
    host.append(dialog);
    dialog.showModal();
    render();
  }
  function showPeriod(row){
    const p=period(row);
    if(!p)return div('vb-period vb-hint','Informe o início e de 1 a 365 dias.');
    return div('vb-period',node('span','',day(row.startDate)+' a '+day(p.lastDate)),
      node('strong','','Retorno em '+day(p.returnDate)));
  }
  function lookup(){
    const ticket=paint;
    const search=node('input','vb-search');
    Object.assign(search,{type:'search',placeholder:'RG ou nome de guerra',maxLength:90,
      autocomplete:'off',name:'vacationLookup',disabled:rows.length===limit});
    const suggestions=div('vb-suggestions');
    const info=div('vb-help');
    info.setAttribute('aria-live','polite');
    search.oninput=()=>{
      if(ticket!==paint || !here())return;
      const q=normalize(search.value);
      info.replaceChildren();
      suggestions.replaceChildren();
      if(!q)return;
      const matches=members.filter(p=>normalize(p.name).includes(q)||p.rg.includes(q));
      const choices=matches.filter(p=>!rows.some(row=>row.rg===p.rg));
      if(!choices.length)info.append(matches.length?'O militar já está no lote.':'Nenhum militar encontrado.');
      if(choices.length>12)info.append('Primeiros 12 resultados. Digite mais para refinar.');
      for(const p of choices.slice(0,12)){
        const add=button('add',title(p),()=>{
          if(rows.length>=limit || rows.some(row=>row.rg===p.rg))return;
          rows.push({rg:p.rg,name:p.name,days:'30',referenceYear:year,startDate:'',note:'',bulletin:'',observations:''});
          notice='';render(rows.length-1);
        });
        add.dataset.rg=p.rg;
        suggestions.append(add);
      }
    };
    return div('vb-lookup',node('label','vb-field',rows.length===limit?'Limite de 15 militares atingido':'Adicionar militar',search),
      suggestions,info);
  }
  function editor(body,foot,focusIndex){
    const top=lookup();
    dialog.insertBefore(top,body);
    const search=top.querySelector('input');
    const controls=[];
    if(!rows.length)body.append(status('Busque e selecione cada militar, depois informe os períodos. Você poderá revisar antes de enviar.'));
    rows.forEach((row,i)=>{
      const card=div('vb-card');
      const remove=button('remove','Remover',()=>{rows.splice(i,1);notice='';render();},'vb-danger');
      remove.setAttribute('aria-label','Remover '+title(row));
      card.append(div('vb-line',node('strong','',title(row)),remove));
      const member=members.some(p=>p.rg===row.rg && p.name===row.name);
      if(!member)card.append(status('O cadastro mudou. Remova esta linha e selecione o militar novamente.','vb-warn'));
      const fields=div('vb-fields'),dates=div('vb-dates',showPeriod(row));
      const details=node('details','vb-extras',node('summary','','Nota, boletim e observações'));
      const controlsForRow={member,remove};
      controls.push(controlsForRow);
      function add(container,key,caption,props){
        const field=node(props.rows?'textarea':'input','');
        Object.assign(field,props,{name:key,value:row[key],autocomplete:'off'});
        controlsForRow[key]=field;
        const ticket=paint;
        field.oninput=()=>{
          if(ticket!==paint || !here())return;
          row[key]=field.value;
          if(key==='days'||key==='startDate')dates.replaceChildren(showPeriod(row));
        };
        container.append(node('label','vb-field vb-'+key,caption,field));
      }
      add(fields,'startDate','Início',{type:'date',min:'2000-01-01',max:'2100-12-31',required:true});
      add(fields,'days','Dias',{type:'number',min:1,max:365,inputMode:'numeric',required:true});
      add(fields,'referenceYear','Ano de referência',{type:'number',min:2000,max:2100,inputMode:'numeric',required:true});
      for(const [key,[caption,maxLength]] of Object.entries(optional)){
        add(details,key,caption,{maxLength,...(key==='observations'?{rows:2}:{type:'text'})});
      }
      if(Object.keys(optional).some(k=>row[k]))details.open=true;
      card.append(fields,dates,details);
      body.append(card);
    });
    const validation=div('vb-validation');
    validation.setAttribute('role','alert');
    const review=button('review','Revisar lote',()=>{
      for(const [i,row] of rows.entries()){
        const fields=controls[i];
        const bad=!fields.member?'remove':!period(row)?(!yearOK(row.startDate.slice(0,4)) || !leavePeriod(row.startDate,1)?'startDate':'days'):
          !yearOK(row.referenceYear)?'referenceYear':Object.keys(optional).find(k=>row[k].length>optional[k][1]);
        if(bad){
          validation.replaceChildren('Confira os dados de '+row.name+'.');
          fields[bad].focus();
          return;
        }
      }
      notice='';stage='review';render();
    },'vb-primary');
    review.disabled=!rows.length;
    if(rows.length)foot.append(button('discard','Descartar',()=>{
      if(window.confirm('Descartar os períodos ainda não enviados?'))close(true);
    },'vb-danger'));
    foot.append(button('close','Fechar',()=>close()),review);
    foot.prepend(validation);
    if(controls[focusIndex])controls[focusIndex].startDate.focus();
    else if(!search.disabled)search.focus();
  }
  function summary(row,result){
    const head=div('vb-line',node('strong','',title(row)));
    const card=div('vb-card',head,div('vb-help',row.days+(Number(row.days)===1?' dia':' dias')+' · Referência '+row.referenceYear),showPeriod(row));
    if(result){
      const invalid=result.status==='invalid';
      head.append(pill(invalid?'Revisar':result.status==='saved'?'Gravado':'Já registrado',invalid?'amber':''));
      if(invalid)card.append(status(result.message,'vb-warn'));
    }else if(!waiting){
      for(const [key,[caption]] of Object.entries(optional)){
        if(row[key].trim())card.append(div('vb-detail',node('strong','',caption),row[key].trim()));
      }
    }
    return card;
  }
  function render(focusIndex){
    if(!here())return;
    paint++;
    const heading=results?'Resultado do lote':waiting?'Confirmação do lote':stage==='review'?'Revisar férias':'Lançar férias em lote';
    const head=div('vb-head',node('h3','',heading),node('span','vb-count',rows.length+' / '+limit));
    const body=div('vb-body'),foot=div('vb-foot');
    dialog.replaceChildren(head,body,foot);
    if(notice)body.append(status(notice,'vb-warn'));
    if(results){
      const invalid=results.filter(x=>x.status==='invalid').length;
      const saved=results.filter(x=>x.status==='saved').length;
      const existing=rows.length-invalid-saved;
      body.append(status(saved+(saved===1?' gravado':' gravados')+' · '+existing+
        (existing===1?' já registrado':' já registrados')+' · '+invalid+' para revisar',
        invalid?'vb-warn':'vb-ok'));
      rows.forEach((row,i)=>body.append(summary(row,results[i])));
      if(invalid)foot.append(button('fix','Corrigir recusados',()=>{
        rows=rows.filter((_,i)=>results[i].status==='invalid');
        results=null;stage='edit';notice='Apenas os períodos recusados continuam neste lote.';render();
      }));
      foot.append(button('done','Concluir',()=>close(),'vb-primary'));
    }else if(waiting){
      body.append(status(busy?(checked?'Conferindo a tentativa original…':'Aguardando confirmação da Central…'):
        'A confirmação está pendente. Consulte o resultado do envio original. Nenhum lançamento será repetido.',busy?'':'vb-warn'),
        div('vb-reference','Referência '+waiting.operationId));
      for(const row of rows)body.append(summary(row));
      if(checked && !busy)foot.append(button('resolve','Encerrar tentativa sem registro',()=>{
        if(window.confirm('Conferir e encerrar somente se o lote não tiver sido gravado?'))return send(true,true);
      },'vb-danger'));
      foot.append(button('close','Fechar',()=>close()),
        button('receipt','Consultar resultado',()=>send(true),'vb-primary'));
    }else if(stage==='review'){
      body.append(status('Confira os períodos antes de enviar. Os lançamentos aceitos retiram os militares da escala durante as férias.'));
      for(const row of rows)body.append(summary(row));
      foot.append(button('back','Voltar',()=>{stage='edit';render();}),
        button('confirm',rows.length===1?'Confirmar 1 lançamento':'Confirmar '+rows.length+' lançamentos',()=>send(false),'vb-primary'));
    }else editor(body,foot,focusIndex);
  }
  async function send(receipt,resolve=false){
    if(busy || receipt!==!!waiting)return;
    if(!receipt)waiting={operationId:crypto.randomUUID(),items:rows.map(item)};
    const body=waiting;
    busy=true;notice='';render();
    let reply,error;
    try{
      reply=await command(receipt?'vacation-batch-receipt':'vacation-batch',resolve?{...body,resolve:true}:body);
    }catch(e){error=e;}
    if(body!==waiting)return;
    busy=false;
    const matches=reply?.operationId===body.operationId;
    if(matches && validResults(reply,body)){
      results=reply.items;waiting=null;checked=false;
      if(results.some(x=>x.status!=='invalid')){
        refreshText='Resultado do lote de férias confirmado.';
        changed();
      }
    }else if((matches && ['abandoned','not_sent'].includes(reply.state)) ||
      (!receipt && Object.hasOwn(failures,error?.code))){
      waiting=null;checked=false;stage='edit';
      notice=failures[error?.code]||'Tentativa encerrada sem gravação. Confira os dados antes de enviar novamente.';
    }else{
      if(receipt && matches && reply.state==='pending')checked=true;
      if(error?.code==='MODULE_DENIED')notice=failures.MODULE_DENIED;
    }
    render();
  }
  return {open,suspend,reset,pending:()=>!!waiting,blocked:()=>busy,
    dirty:()=>!!waiting || (!results && rows.length>0)};
}
