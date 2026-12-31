// Datas civis do serviço. O retorno é o primeiro dia fora do período.
const label = iso => iso ? iso.split('-').reverse().join('/') : '—';
export function leavePeriod(start,days){
  if(!/^\d{4}-\d\d-\d\d$/.test(start)||!Number.isInteger(days)||days<1||days>365)return null;
  const ms=Date.parse(start+'T00:00:00Z');
  if(!Number.isFinite(ms))return null;
  const at=n=>new Date(ms+n*86400000).toISOString().slice(0,10);
  return at(0)===start?{lastDate:at(days-1),returnDate:at(days)}:null;
}
const states={active:['Vigente','blue'],future:['Programado','amber'],past:['Encerrado',''],cancelled:['Cancelado','']};
const failures={
  STALE:'O registro mudou. Consulte a ficha novamente antes de editar.',
  INVALID:'Confira os dados e se já existe um período incompatível no cadastro.',
  MODULE_DENIED:'A Central não autorizou esta operação. Confira suas permissões.',
  NOT_SENT:'O envio não chegou à gravação. Os campos foram preservados.',
  BUSY:'O serviço está ocupado. Aguarde um momento e tente novamente.'
};
export function createPersonnelLeaves({node,div,pill,query,command,current,changed,canWrite=()=>true}){
  let ticket=0,dialog=null,waiting=null,busy=false,timer=null,selected='',notice=null;
  const button=(title,click,key,css='')=>{
    const b=node('button','pl-btn '+css,title);
    b.type='button';
    b.dataset.leave=key;
    b.onclick=click;
    return b;
  };
  const message=(text,css='')=>{
    const region=div('pl-message '+css,text);
    region.setAttribute('role','status');
    return region;
  };
  const line=(item)=>label(item.startDate)+' a '+label(item.lastDate)+' · '+item.days+(item.days===1?' dia':' dias');
  function close(){
    if(dialog){dialog.close();dialog.remove();dialog=null;}
  }
  function suspend(keep=false){
    ticket++;
    clearTimeout(timer);
    close();
    busy=false;
    if(!keep){selected='';notice=null;}
  }
  const enabled=permissions=>permissions?.some(p=>p.group==='Militares'&&['Licenças','Férias'].includes(p.title));
  function search(content,{permissions,back,profilePending}){
    const goBack=button('← Painel administrativo',back,'back','pl-back');
    if(!enabled(permissions)){
      content.append(goBack,message('A consulta de afastamentos não está liberada para este perfil.','pl-warn'));
      return;
    }
    const parent=div('pl-search'), host=div('pl-host');
    const rg=node('input','');
    Object.assign(rg,{type:'text',name:'leaveRg',inputMode:'numeric',pattern:'[0-9]{3,12}',required:true,
      maxLength:12,placeholder:'Digite o RG',value:waiting?.body.rg||selected});
    const submit=node('button','pl-btn pl-primary','Consultar');
    submit.type='submit';
    const form=node('form','pl-lookup',node('label','','RG do militar',rg),submit);
    form.autocomplete='off';
    const listLink=button('← Afastados hoje',()=>{
      if(waiting){
        host.querySelector('[data-leave="receipt"]')?.focus();
        return;
      }
      if(ready()){
        void showList(true);
        form.scrollIntoView({block:'nearest'});
      }
    },'list','pl-back');
    listLink.hidden=true;
    parent.append(goBack,form,listLink,host);
    content.append(parent);
    let filterList=null;
    const ready=()=>current() && host.isConnected && !busy && !dialog && !waiting;
    function consult(value){
      filterList=null;
      listLink.hidden=false;
      rg.value=selected=value;
      render(host,{rg:selected,permissions,profilePending});
    }
    form.onsubmit=event=>{
      event.preventDefault();
      if(ready())consult(rg.value);
    };
    rg.oninput=()=>{
      if(!ready()){rg.value=selected;return;}
      if(selected && selected!==rg.value)void showList(false);
      else filterList?.();
    };
    async function showList(clear){
      if(!ready())return;
      const n=++ticket;
      const here=()=>n===ticket && current() && host.isConnected;
      selected='';
      if(clear)rg.value='';
      filterList=null;
      listLink.hidden=true;
      host.replaceChildren(message('Consultando os afastados de hoje…'));
      try{
        const data=await query('personnel-active-leaves',{});
        if(!here())return;
        if(!data?.today || !Array.isArray(data.items))throw Error();
        const people=new Map();
        for(const period of data.items){
          if(!people.has(period.rg))people.set(period.rg,{name:period.name,periods:[]});
          people.get(period.rg).periods.push(period);
        }
        const count=node('span','pl-count');
        count.setAttribute('role','status');
        const heading=div('pl-header',node('h3','','Afastados hoje · '+label(data.today)),count);
        const rights=permissions.filter(p=>p.group==='Militares' && ['Licenças','Férias'].includes(p.title));
        const scope=rights.length===1?(rights[0].title==='Férias'?'Somente férias. ':'Somente licenças e outros afastamentos. '):'';
        const info=node('p','pl-help',scope+'Selecione um militar ou consulte o RG completo para abrir o histórico.');
        const list=div('pl-roster');
        host.replaceChildren(div('pl-zone',heading,info,list));
        filterList=()=>{
          if(!here())return;
          const matches=[...people].filter(([id])=>id.includes(rg.value));
          count.textContent=(rg.value?matches.length+' de ':'')+people.size+(people.size===1?' militar':' militares');
          if(!matches.length){
            list.replaceChildren(message(people.size?'Nenhum afastado com esse RG. Use Consultar para buscar o histórico individual.':
              'Nenhum militar afastado hoje nas áreas que você pode consultar.'));
            return;
          }
          const header=div('pl-columns',...['Militar','Tipo','Período','Retorno'].map(x=>node('span','',x)));
          header.setAttribute('aria-hidden','true');
          const rows=matches.map(([id,{name,periods}])=>{
            const row=button('',()=>{
              if(!here() || !ready())return;
              consult(id);
              listLink.focus({preventScroll:true});
              form.scrollIntoView({block:'nearest'});
            },'person','pl-person');
            const lines=node('span','pl-periods');
            for(const item of periods){
              const date=node('time','',label(item.returnDate));
              date.dateTime=item.returnDate;
              lines.append(node('span','pl-line',
                node('span','pl-kind'+(item.type==='Férias'?' pl-vacation':''),item.type),
                node('span','pl-range',label(item.startDate)+' a '+label(item.lastDate)),
                node('span','pl-due',node('span','pl-mobile-label','Retorno '),date)));
            }
            const arrow=node('span','pl-arrow','›');
            arrow.setAttribute('aria-hidden','true');
            row.replaceChildren(node('span','pl-name',node('strong','',name),node('span','','RG '+id)),lines,arrow);
            return row;
          });
          list.replaceChildren(header,...rows);
        };
        filterList();
      }catch(error){
        if(!here())return;
        const denied=error?.code==='MODULE_DENIED';
        host.replaceChildren(message(denied?'Seu acesso à lista de afastados mudou. Atualize a tela para conferir.':
          'Não foi possível carregar a lista. A consulta individual por RG continua disponível.','pl-warn'));
        if(!denied)host.append(button('Tentar novamente',()=>showList(false),'retry-list'));
      }
    }
    // O painel ainda está em um fragmento durante a montagem. Aguarde a inserção
    // antes de retomar o RG ou conferir o recibo de uma operação pendente.
    const mount=++ticket;
    queueMicrotask(()=>{
      if(mount!==ticket || !current() || !host.isConnected)return;
      if(rg.value)consult(rg.value);
      else {
        void showList(false);
        if(window.matchMedia('(pointer:fine)').matches)rg.focus({preventScroll:true});
      }
    });
  }
  function render(host,{rg,name,permissions,refresh,profilePending=false,initial,profileBusy=()=>false,vacationYear}){
    if(!enabled(permissions))return;
    const n=++ticket;
    clearTimeout(timer);
    let loading=false, attempts=0;
    const here=()=>current() && n===ticket && host.isConnected;
    const zone=div('pl-zone');
    host.replaceChildren(zone);
    const top=div('pl-header',node('h3','',vacationYear?'Férias':'Afastamentos'));
    const feedback=div('pl-feedback'), body=div('pl-list');
    zone.append(top,feedback,body);
    if(notice?.rg===rg){
      feedback.append(message(notice.text,'pl-ok'));
      notice=null;
    }
    async function load(){
      if(loading||busy||!here())return;
      if(waiting){
        if(waiting.body.rg===rg)pending();
        else body.replaceChildren(message('Conclua a consulta pendente em Afastamentos antes de iniciar outra operação.'));
        return;
      }
      loading=true;
      body.replaceChildren(message('Consultando afastamentos…'));
      try{
        let data=initial??await query('personnel-leaves',{rg});
        initial=undefined;
        if(!here())return;
        if(data.rg!==rg||!Array.isArray(data.items)||!Array.isArray(data.editableTypes))throw Error();
        if(vacationYear){
          if(!data.types?.includes('Férias'))throw {code:'MODULE_DENIED'};
          data={...data,editableTypes:data.editableTypes.filter(t=>t==='Férias'),items:data.items.filter(v=>v.type==='Férias')};
        }
        if(!name)top.replaceChildren(node('h3','',data.name+' · RG '+rg));
        body.replaceChildren();
        if(profilePending)body.append(message('Confira a alteração pendente em Efetivo antes de fazer outro lançamento.'));
        if(!canWrite())body.append(message('Confira o lote pendente em Férias antes de fazer outro lançamento.'));
        const editable=profilePending||!canWrite()?[]:data.editableTypes;
        if(editable.length)top.append(button(vacationYear?'Lançar férias':'Lançar afastamento',()=>open(data),'create','pl-primary'));
        else top.append(pill('Consulta'));
        if(!data.items.length)body.append(message(vacationYear?'Nenhum período de férias registrado.':'Nenhum afastamento nas áreas que você pode consultar.'));
        const currentItems=data.items.filter(x=>['active','future'].includes(x.status));
        const past=data.items.filter(x=>['past','cancelled'].includes(x.status));
        if(data.items.length && !currentItems.length)body.append(message('Sem afastamentos vigentes ou programados nesta consulta.'));
        function card(item){
          const record=div('pl-card',div('pl-title',node('strong','',item.type+
            (item.referenceYear?' · Ref. '+item.referenceYear:'')),pill(...states[item.status])),
            div('pl-dates',line(item)));
          if(item.status!=='cancelled'){
            record.append(div('pl-return','Retorno em '+label(item.returnDate)));
            if(item.scaleImpact)record.append(div('pl-impact',item.scaleImpact));
          }
          const row=div('pl-actions');
          if(editable.includes(item.type)){
            if(item.canEdit)row.append(button('Editar período',()=>open(data,item),'edit'));
            if(item.canCancel)row.append(button('Cancelar afastamento',()=>open(data,item,true),'cancel','pl-danger'));
          }
          if(row.childElementCount)record.append(row);
          return record;
        }
        for(const item of currentItems)body.append(card(item));
        if(past.length){
          const history=node('details','pl-history',node('summary','','Histórico de afastamentos ('+past.length+')'));
          history.ontoggle=()=>{
            if(history.open && history.childElementCount===1)history.append(...past.map(card));
          };
          body.append(history);
        }
      }catch(error){
        if(here())body.replaceChildren(message(failures[error.code]||'Não foi possível consultar os afastamentos.','pl-warn'),
          button('Consultar novamente',load,'reload'));
      }finally{loading=false;}
    }
    function success(state){
      const action=waiting.body.action;
      waiting=null;
      close();
      clearTimeout(timer);
      if(!refresh)changed();
      const text=state==='unchanged'?'Não houve mudança no registro.':
        action==='cancel'?'Cancelamento confirmado.':action==='update'?'Alteração confirmada.':'Afastamento registrado.';
      body.replaceChildren();
      feedback.replaceChildren(message(text,'pl-ok'));
      if(refresh)refresh(text);
      else {
        notice={rg,text};
        render(host,{rg,permissions,profilePending,name});
      }
    }
    function pending(){
      if(!here()||!waiting)return;
      close();
      top.replaceChildren(node('h3','','Afastamentos · RG '+rg));
      const {body:original,checked}=waiting;
      const status=message('A confirmação está pendente. Nenhum lançamento será repetido.','pl-warn');
      const controls=div('pl-actions');
      const check=button('Consultar resultado',()=>checkResult(false),'receipt');
      controls.append(check);
      if(checked)controls.append(button('Encerrar tentativa sem registro',()=>{
        if(window.confirm('Conferir e encerrar a tentativa somente se não houver gravação?'))void checkResult(true);
      },'resolve','pl-danger'));
      body.replaceChildren(status,div('pl-impact','Referência da tentativa '+original.operationId),controls);
      async function checkResult(resolve){
        if(!here()||busy||waiting?.body!==original)return;
        clearTimeout(timer);
        busy=true;
        status.textContent='Conferindo a tentativa original…';
        for(const b of controls.children)b.disabled=true;
        let reply;
        try{
          reply=await command('personnel-leave-receipt',resolve?{...original,resolve:true}:original);
        }catch{/* A resposta pode ter se perdido. Preservar o identificador. */}
        if(!here())return;
        busy=false;
        if(reply?.operationId===original.operationId){
          if(['confirmed','unchanged'].includes(reply.state)){success(reply.state);return;}
          if(['abandoned','not_sent'].includes(reply.state)){
            const previous=waiting;
            waiting=null;
            feedback.replaceChildren(message('Tentativa encerrada sem gravação. Confira os dados antes de um novo envio.','pl-warn'));
            if(previous.data){
              top.replaceChildren(node('h3','','Afastamentos'));
              void load();
              editor(previous.data,previous.draft,previous.body.action,previous.body.reason);
            }else void load();
            return;
          }
          waiting.checked=true;
        }
        pending();
      }
      if(attempts<3)timer=setTimeout(()=>{attempts++;void checkResult(false);},[2200,5000,10000][attempts]);
    }
    async function open(data,item,cancel=false){
      if(!here()||busy||loading||dialog||waiting||profileBusy()||!canWrite())return;
      feedback.replaceChildren();
      if(!item){
        editor(data,vacationYear?{type:'Férias',startDate:'',days:30,referenceYear:vacationYear}:
          {type:data.editableTypes[0],startDate:data.today,days:1},'create');
        return;
      }
      loading=true;
      feedback.append(message('Conferindo o período na Central…'));
      try{
        const found=await query('personnel-leave-edit',{rg,id:item.id});
        if(!here())return;
        if(found.rg!==rg||found.id!==item.id||found.type!==item.type||!found.revision)throw {code:'STALE'};
        feedback.replaceChildren();
        editor(data,found,cancel?'cancel':'update');
      }catch(error){
        if(here())feedback.replaceChildren(message(failures[error.code]||'Falha ao abrir este registro. Consulte a ficha novamente.','pl-warn'));
      }finally{loading=false;}
    }
    function editor(data,draft,action,reason=''){
      if(!here()||dialog||busy||waiting||profileBusy())return;
      const cancel=action==='cancel',update=action==='update';
      const title=vacationYear?(cancel?'Cancelar férias':update?'Editar férias':'Lançar férias'):
        cancel?'Cancelar afastamento':update?'Editar afastamento':'Lançar afastamento';
      const modal=dialog=node('dialog','pl-dialog');
      modal.setAttribute('aria-label',title);
      const form=node('form','pl-form'), fields=node('fieldset','pl-fields');
      form.autocomplete='off';
      const status=div('pl-feedback'), review=div('pl-period');
      const submit=node('button','pl-btn '+(cancel?'pl-danger':'pl-primary'),cancel?'Confirmar cancelamento':vacationYear?'Salvar férias':'Salvar afastamento');
      submit.type='submit';
      const leave=button('Voltar',()=>{if(!busy && (!modified||window.confirm('Descartar os dados ainda não enviados?')))close();},'close');
      let modified=false;
      form.oninput=()=>{modified=true;};
      modal.oncancel=e=>{e.preventDefault();leave.click();};
      const controls={};
      function field(key,caption,props={},options=null){
        const el=node(options?'select':props.rows?'textarea':'input','');
        if(options)for(const [value,text] of options)el.add(new Option(text,value));
        Object.assign(el,props,{name:key,value:draft[key]??''});
        controls[key]=el;
        fields.append(node('label','pl-field pl-'+key,caption,el));
        return el;
      }
      if(cancel){
        const period=leavePeriod(draft.startDate,draft.days);
        fields.append(div('pl-period',draft.type+' · '+line({...draft,...period})));
        field('reason','Motivo do cancelamento',{required:true,maxLength:300,rows:3}).value=reason;
      }else{
        const types=data.editableTypes.filter(t=>!update||(t==='Férias')===(draft.type==='Férias'));
        const type=field('type','Tipo',{required:true},types.map(t=>[t,t]));
        const year=field('referenceYear','Ano de referência',{type:'number',min:2000,max:2100,required:true});
        const mode=field('dtsService24h','Serviço de 24h',{required:true},[
          ['','Selecione a restrição'],['COM_RESTRICAO_24H','Com restrição ao serviço de 24h'],
          ['SEM_RESTRICAO_24H','Sem restrição ao serviço de 24h']]);
        const start=field('startDate','Início',{type:'date',required:true,min:'1000-01-01',max:'9998-12-31'});
        const days=field('days','Dias',{type:'number',min:1,max:365,required:true});
        fields.append(review);
        field('note','Nota ou documento',{maxLength:150,placeholder:'Opcional'});
        field('bulletin','Boletim',{maxLength:150,placeholder:'Opcional'});
        field('observations','Observações',{rows:2,maxLength:500,placeholder:'Opcional'});
        const preview=()=>{
          year.parentElement.hidden=year.disabled=type.value!=='Férias';
          mode.parentElement.hidden=mode.disabled=type.value!=='DTS';
          const period=leavePeriod(start.value,days.valueAsNumber);
          review.replaceChildren();
          if(period){
            review.append(div('','Período de '+label(start.value)+' a '+label(period.lastDate)),
              node('strong','','Retorno em '+label(period.returnDate)));
            if(type.value==='DTS' && mode.value==='SEM_RESTRICAO_24H')
              review.append(div('','Pode tirar serviço com restrições.'));
            else if(type.value!=='DTS'||mode.value)review.append(div('','Retira o militar da escala.'));
            if(['DTS','LTS'].includes(type.value))review.append(div('pl-advice',
              'LTS, DTS ou Dispensa vigente com início anterior será encerrada na véspera.'));
          }else review.append('Informe uma data válida e de 1 a 365 dias.');
        };
        fields.addEventListener('input',preview);
        fields.addEventListener('change',preview);
        preview();
      }
      form.append(fields,status,div('pl-actions',leave,submit));
      modal.append(div('pl-dialog-head',node('h3','',title),div('',name||data.name,' · RG '+rg)),form);
      zone.append(modal);
      modal.showModal();
      form.onsubmit=async event=>{
        event.preventDefault();
        if(busy||waiting||!here()||dialog!==modal||!canWrite()||!form.reportValidity())return;
        const payload={rg,action,operationId:crypto.randomUUID(),type:draft.type};
        if(cancel||update)Object.assign(payload,{id:draft.id,revision:draft.revision});
        let summary='';
        if(cancel){
          payload.reason=controls.reason.value.trim();
          if(!payload.reason){controls.reason.focus();return;}
          summary='Cancelar '+draft.type+' com início em '+label(draft.startDate);
        }else{
          for(const [k,el] of Object.entries(controls))payload[k]=el.disabled?'':el.value.trim();
          payload.days=Number(payload.days);
          const dates=leavePeriod(payload.startDate,payload.days);
          if(!dates)return;
          summary='Salvar '+payload.type+' de '+label(payload.startDate)+' a '+label(dates.lastDate);
        }
        if(!window.confirm(summary+' para '+(name||data.name)+' · RG '+rg+'?'))return;
        fields.disabled=submit.disabled=leave.disabled=busy=true;
        status.replaceChildren(message('Aguardando confirmação da Central…'));
        const snapshot=cancel?draft:{...draft,...payload};
        waiting={body:payload,draft:snapshot,data:{name:data.name,editableTypes:data.editableTypes},checked:false};
        let reply,err;
        try{reply=await command('personnel-leave-write',payload);}
        catch(error){err=error;}
        if(!here())return;
        busy=false;
        if(reply?.operationId===payload.operationId && ['confirmed','unchanged'].includes(reply.state)){
          success(reply.state);
        }else if((reply?.operationId===payload.operationId && reply.state==='not_sent')||
           ['STALE','INVALID','MODULE_DENIED','NOT_SENT'].includes(err?.code)){
          waiting=null;
          fields.disabled=submit.disabled=leave.disabled=false;
          if(err?.code==='STALE'||err?.code==='MODULE_DENIED')submit.disabled=true;
          status.replaceChildren(message(failures[err?.code]||'Nenhuma alteração foi gravada. Confira o período e os dados.','pl-warn'));
        }else pending();
      };
    }
    void load();
  }
  return {render,search,suspend,reset(){suspend();waiting=null;},pending:()=>!!waiting,pendingRg:()=>waiting?.body.rg||'',
    dirty:()=>!!(waiting||dialog),blocked:()=>busy};
}
