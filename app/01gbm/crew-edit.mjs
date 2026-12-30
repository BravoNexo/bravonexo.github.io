// Composition for the service, independently of departures and returns.
const reference=p=>p && {id:p.id,stamp:p.stamp};
const duplicate=(p,q)=>p && q && ((p.id && p.id===q.id) || (p.rg && p.rg===q.rg));
const same=(a,b)=>a?.id===b?.id && a?.name===b?.name && !!a===!!b;
const labelled=p=>p.name+(p.rg?' · RG '+p.rg:'');

export function createCrewEditor({node,div,button,status,current,command,civilLabel,blocked,changed}){
  let dialog=null, dirty=false, pending=null, report, refresh, reminder, timer;
  function dismiss(){
    clearTimeout(timer);
    dialog?.close();
    dialog?.remove();
    dialog=null;
    dirty=false;
  }
  function remind(){
    if(!reminder?.isConnected)feedback(report);
    const block=reminder?.closest('details');
    if(block)block.open=true;
    reminder?.scrollIntoView({block:'nearest'});
    reminder?.querySelector('button')?.focus();
  }
  function feedback(container){
    if(!pending)return;
    reminder?.remove();
    reminder=status('Guarnição de '+pending.prefix+' aguardando confirmação. Referência '+pending.requestId+'.');
    reminder.append(button('Consultar resultado','secondary',()=>open(pending.date,{prefix:pending.prefix},true)));
    container.append(reminder);
  }
  function open(day,v,recover=false){
    if(dialog || !current())return;
    if(!recover && pending){remind();return;}
    if(!recover && blocked()){
      report.replaceChildren(status('Conclua a edição de Auto/VTR ou confira o envio pendente antes de alterar a guarnição.'));
      report.scrollIntoView({block:'nearest'});
      return;
    }
    report.replaceChildren();
    const key={date:day,stamp:v.edit};
    const shell=dialog=node('dialog','duty-dialog ce-dialog');
    const heading=node('h2','','Guarnição · '+v.prefix);
    heading.id='ce-title';
    shell.setAttribute('aria-labelledby',heading.id);
    const live=()=>dialog===shell && current();
    const form=node('form','duty-form');
    const message=node('p','duty-response');
    message.setAttribute('role','status');
    const body=div('ce-body');
    const back=button('Cancelar','secondary',cancel);
    const submit=button('Salvar guarnição','primary');
    submit.type='submit';
    submit.hidden=true;
    form.append(body,message,div('duty-actions',back,submit));
    shell.append(heading,form);
    document.body.append(shell);
    let sending=false,stale=false,people=[],original=[],reason,rows,picker,searchVersion=0;
    function closeSearch(){
      clearTimeout(timer);
      searchVersion++;
      picker?.remove();
      picker=null;
    }
    function cancel(){
      if(sending)return;
      if(picker){closeSearch();return;}
      if(!pending && dirty && !window.confirm('Descartar as alterações desta guarnição?'))return;
      dismiss();
      if(pending){feedback(report);remind();}
      else if(stale)refresh();
    }
    shell.oncancel=e=>{e.preventDefault();cancel();};
    function differs(){
      return people.length!==original.length || people.some((p,i)=>!same(p,original[i]));
    }
    function update(){
      dirty=differs() || !!reason.value.trim();
      message.textContent='';
    }
    function showStale(){
      stale=true;
      submit.hidden=true;
      body.inert=true;
      back.textContent='Voltar e atualizar';
      message.textContent='A função, a guarnição ou um cadastro mudou. Confira a composição atual antes de editar novamente.';
    }
    function pick(index,anchor){
      closeSearch();
      const input=node('input','');
      input.type='search';
      input.autocomplete='off';
      input.maxLength=100;
      input.placeholder='Nome ou RG';
      const target=index===0?'condutor':'integrante';
      const results=div('ce-results');
      results.setAttribute('aria-live','polite');
      const close=button('Voltar','secondary',()=>{closeSearch();anchor.querySelector('button')?.focus();});
      picker=div('ce-picker',node('label','','Buscar '+target,input),results,close);
      anchor.after(picker);
      const box=picker;
      function show(text){results.replaceChildren(node('p','',text));}
      show('Digite pelo menos 2 caracteres.');
      input.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
      input.oninput=()=>{
        const start=input.selectionStart,end=input.selectionEnd;
        input.value=input.value.toLocaleUpperCase('pt-BR');
        if(start!==null)input.setSelectionRange(start,end);
        const query=input.value.trim(),version=++searchVersion;
        const valid=()=>live() && version===searchVersion && box===picker;
        clearTimeout(timer);
        if(query.length<2)return show('Digite pelo menos 2 caracteres.');
        show('Buscando militares…');
        timer=setTimeout(async()=>{
          if(!valid())return;
          try{
            const data=await command('crew-search',{...key,query});
            if(!valid())return;
            results.replaceChildren();
            for(const warning of data.warnings||[])results.append(status(warning));
            for(const p of data.rows){
              const used=people.some((other,i)=>i!==index && duplicate(p,other));
              const choice=button(p.name,'ce-choice',()=>{
                if(!valid() || used)return;
                people[index]=p;
                closeSearch();
                draw();
                update();
                rows.children[index]?.querySelector('button')?.focus();
              });
              choice.disabled=used;
              if(p.rg || used)choice.append(node('small','',[p.rg?'RG '+p.rg:'',used?'Já selecionado':''].filter(Boolean).join(' · ')));
              results.append(choice);
            }
            if(!results.childElementCount)show('Nenhum militar encontrado.');
          }catch(error){
            if(!valid())return;
            if(['STALE','MODULE_DENIED'].includes(error.code)){closeSearch();showStale();return;}
            show('Não foi possível consultar agora. Tente a busca novamente.');
          }
        },260);
      };
      input.focus();
      box.scrollIntoView({block:'nearest'});
    }
    function draw(){
      rows.replaceChildren();
      people.forEach((p,index)=>{
        const title=index===0?'Condutor':'Integrante '+index;
        const label=div('ce-person',node('span','ce-kind',title),
          node('strong','',p?.name||'Não informado'));
        if(p?.unresolved)label.append(node('small','ce-fix','Vínculo a conferir'));
        else if(p?.rg)label.append(node('small','','RG '+p.rg));
        const actions=div('ce-actions');
        const row=div('ce-row',label,actions);
        const swap=button(p?'Trocar':'Selecionar','secondary',()=>pick(index,row));
        swap.setAttribute('aria-label',(p?'Trocar ':'Selecionar ')+title);
        actions.append(swap);
        if(p){
          const remove=button('Remover','end',()=>{
            closeSearch();
            if(index===0)people[0]=null;
            else people.splice(index,1);
            draw();
            update();
          });
          remove.setAttribute('aria-label','Remover '+p.name);
          actions.append(remove);
        }
        rows.append(row);
      });
      if(people.length<31){
        const add=button('+ Adicionar militar','ce-add',()=>pick(people.length,add));
        rows.append(add);
      }
    }
    async function load(){
      message.textContent='Conferindo a composição no Gestão…';
      try{
        const data=await command('crew-edit',key);
        if(!live())return;
        if(data.date!==day || data.stamp!==key.stamp)return showStale();
        original=[data.driver,...data.crew];
        people=original.slice();
        rows=div('ce-rows');
        reason=node('textarea','');
        reason.name='reason';
        reason.maxLength=1000;
        reason.required=true;
        reason.rows=2;
        reason.placeholder='Informe o motivo em pelo menos 10 caracteres';
        reason.oninput=update;
        const note=node('p','duty-small','Serviço de '+civilLabel(day)+' · A mudança vale para as próximas saídas. A escala oficial será preservada.');
        body.append(note,...(data.warnings||[]).map(s=>status(s)),rows,
          node('label','duty-field','Motivo da alteração',reason));
        draw();
        message.textContent='';
        submit.hidden=false;
      }catch(error){
        if(!live())return;
        if(error.code==='STALE')return showStale();
        message.textContent=error.code==='MODULE_DENIED'?'Sua função atual não permite editar esta guarnição.':
          'Não foi possível conferir a guarnição. Feche e tente novamente.';
        back.textContent='Fechar';
      }
    }
    function waitForReceipt(){
      body.inert=true;
      submit.hidden=false;
      submit.textContent='Consultar resultado';
      back.textContent='Conferir depois';
      message.textContent='Aguardando confirmação do Gestão. O envio não será repetido. Referência '+pending.requestId+'.';
    }
    function invalid(text){
      message.textContent=text;
      message.scrollIntoView({block:'nearest'});
    }
    async function save(){
      if(sending || stale || !live() || submit.hidden)return;
      const checking=!!pending;
      let payload;
      if(!checking){
        if(blocked())return invalid('Confira a operação pendente antes de salvar.');
        if(picker)return invalid('Escolha um militar ou feche a busca antes de salvar.');
        if(!differs())return invalid('Altere a composição antes de salvar.');
        if(!people[0] && people.length>1)return invalid('Selecione um condutor para a guarnição.');
        if(people.some(p=>p && (!p.id || !p.stamp)))return invalid('Confira o vínculo de cada militar antes de salvar.');
        const reasonText=reason.value.trim().replace(/\s+/g,' ');
        if([...reasonText].length<10)return invalid('Informe um motivo com pelo menos 10 caracteres.');
        if(!people[0] && !window.confirm('Deixar '+v.prefix+' sem condutor e sem guarnição neste serviço?'))return;
        pending={requestId:crypto.randomUUID(),date:day,prefix:v.prefix};
        payload={...key,driver:reference(people[0]),crew:people.slice(1).map(reference),
          reason:reasonText,requestId:pending.requestId};
      }
      const {date,requestId}=pending;
      sending=back.disabled=submit.disabled=body.inert=true;
      message.textContent=checking?'Consultando o comprovante…':'Salvando no Gestão…';
      let result;
      try{
        result=checking?await command('crew-receipt',{date,requestId}):await command('crew-write',payload);
      }catch(error){
        if(!checking && ['STALE','INVALID','NOT_SENT','MODULE_DENIED'].includes(error.code))
          result={requestId,state:error.code==='STALE'?'conflict':error.code==='NOT_SENT'?'notSent':'rejected'};
      }
      if(!live())return;
      sending=back.disabled=submit.disabled=false;
      if(result?.requestId!==requestId || !['confirmed','conflict','rejected','notSent'].includes(result.state))
        return waitForReceipt();
      pending=null;
      reminder?.remove();
      if(result.state==='confirmed'){
        dismiss();
        const done=status('Guarnição de '+v.prefix+' atualizada no Gestão.','ok');
        report.replaceChildren(done);
        if(!report.closest('details')?.open)report.closest('.service-list')?.prepend(done);
        refresh();
        changed?.();
        return;
      }
      if(result.state==='conflict')return showStale();
      if(recover)submit.hidden=true;
      body.inert=false;
      submit.textContent='Salvar guarnição';
      message.textContent=result.state==='notSent'?'A conferência parou antes do envio. Seus ajustes estão preservados.':
        'O Gestão recusou a alteração. Confira sua função, os militares e o motivo.';
    }
    form.onsubmit=e=>{e.preventDefault();void save();};
    shell.showModal();
    if(recover){waitForReceipt();void save();}
    else void load();
  }
  return {open,remind,feedback,attach(container,reload){report=container;refresh=reload;},
    pending:()=>!!pending,busy:()=>!!dialog,unsaved:()=>!!pending || dirty,
    dispose(){dismiss();pending=null;report=null;reminder=null;refresh=null;}};
}
