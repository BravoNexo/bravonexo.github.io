import { createCrewEditor } from './crew-edit.mjs?v=1.38';

const verbs={
  assume:'Assumir',cover:'Assumir guarda',end:'Encerrar serviço',resume:'Retomar guarda',
  close:'Encerrar serviço',previous:'Encerrar livro'
};
const success={
  assume:'Função assumida',cover:'Cobertura iniciada',resume:'Guarda retomada',
  end:'Serviço encerrado',close:'Encerramento confirmado',previous:'Livro encerrado'
};
const sourceLabels={central:'Central',manual:'Manual',escala:'Escala'};
const find=(role,action)=>role.actions.find(item=>item.action===action);

export function createDuty({node,div,pill,identity,localTime,civilLabel,command,readCrews,crewBlocked,crewChanged,current,refresh,openBook,bookPending,openDeputy,deputyPending,openCommander,commanderPending}) {
  let dialog, receipt, notice='', sending=false, dirty=false, expanded=false;
  let pastState;
  const time=iso=>localTime.format(new Date(iso));
  const editor=createCrewEditor({node,div,button,status,current,command,civilLabel,
    blocked:()=>!!receipt || !!dialog || crewBlocked?.(),changed:crewChanged});
  function button(label,css,click) {
    const b=node('button','duty-btn '+css,label);
    b.type='button';
    if(click)b.addEventListener('click',click);
    return b;
  }
  function status(text,kind='') {
    const p=node('p','duty-note '+kind,text);
    p.setAttribute('role','status');
    return p;
  }
  function dismiss() {
    if(!dialog)return;
    dialog.close();
    dialog.remove();
    dialog=null;
    dirty=false;
  }
  function feedback(content) {
    editor.feedback(content);
    if(notice)content.append(status(notice,'ok'));
    if(!receipt)return;
    const box=status('Envio em conferência · '+receipt.title+' de '+civilLabel(receipt.request.date)+
      '. A operação não será reenviada. Referência '+receipt.request.requestId+'.');
    box.append(button('Consultar resultado','primary',()=>open(receipt.card,receipt.choice,true)));
    content.append(box);
  }
  function open(card,choice,recover=false) {
    if(dialog || !current() || (receipt && !recover))return;
    if(editor.pending()){
      editor.remind();
      return;
    }
    if(!recover && card.role==='adjunto' && deputyPending?.())return;
    if(!recover && card.role==='comandante_guarda' && choice.action==='close' && commanderPending?.())return;
    const book=['close','previous'].includes(choice.action);
    const oldBook=choice.action==='previous', adj=card.role==='adjunto';
    const guard=card.role==='guarda' && ['cover','assume'].includes(choice.action);
    const date=card.date;
    const shell=node('dialog','duty-dialog');
    dialog=shell;
    const form=node('form','');
    const heading=node('h2','',guard?'Assumir guarda':verbs[choice.action]);
    heading.id='duty-heading';
    shell.setAttribute('aria-labelledby',heading.id);
    const details=div('duty-form',node('strong','',card.title+' · '+civilLabel(date)),
      node('p','duty-small','Conta de '+identity.label));
    const desc=node('p','duty-prompt');
    const output=node('p','duty-response');
    output.setAttribute('role','status');
    const submit=button('Confirmar','primary');
    submit.type='submit';
    const back=button('Voltar','secondary',leave);
    let stale=false;
    function leave() {
      if(sending || (dirty && !receipt && !window.confirm('Descartar as alterações deste formulário?')))return;
      dismiss();
      if(receipt || stale)refresh();
    }
    shell.addEventListener('cancel',event=>{event.preventDefault();leave();});
    let selected=choice;
    const options=[];
    function describe() {
      const {action,early}=selected;
      submit.textContent='Confirmar';
      if(action==='cover')desc.textContent='Você vai cobrir a Guarda como Toque de Fogo'+
        (card.name?' no lugar de '+card.name+'. O titular poderá retomar a guarda.':'.');
      if(action==='assume')desc.textContent=(card.name?'Você vai substituir '+card.name+' nesta função.':
        'Você vai assumir esta função no serviço atual.')+(card.coverage?' A cobertura em andamento será encerrada.':'');
      if(action==='resume')desc.textContent='Você vai retomar a Guarda e encerrar a cobertura de '+(card.coverage?.name||'quem está cobrindo o posto')+'.';
      if(action==='end')desc.textContent='Você vai encerrar sua função na Guarda.'+(card.coverage?' Isso encerra também a cobertura atual.':'');
      if(book) {
        desc.textContent=oldBook?'O encerramento vale somente para o seu livro anterior. Quem assumiu depois continuará em serviço.':
          early?'Antes das 7h, o encerramento é imediato. Registre as observações e o motivo.':
          'O encerramento ficará confirmado para as 8h. Confira as observações antes de concluir.';
        submit.textContent=oldBook?'Encerrar livro':'Confirmar encerramento';
      }
    }
    if(guard && !recover) {
      const modes=node('fieldset','duty-modes',node('legend','','Como vai assumir?'));
      for(const [code,label] of [['assume','Sentinela'],['cover','Toque de Fogo']]) {
        const option=find(card,code);
        if(!option)continue;
        const radio=node('input','');
        radio.type='radio';radio.name='mode';radio.value=code;
        radio.checked=selected.action===code;
        radio.onchange=()=>{if(radio.checked){selected=option;describe();}};
        modes.append(node('label',code,radio,label));
        options.push(radio);
      }
      details.append(modes);
    }
    describe();
    details.append(desc);
    let text, reason;
    function textarea(key,title,max,rows,required,value) {
      const field=node('textarea','');
      field.name=key;field.rows=rows;field.maxLength=max;field.required=required;
      field.value=value;
      details.append(node('label','duty-field',title,field));
      field.oninput=()=>{dirty=true;field.setCustomValidity('');};
      return field;
    }
    if(book) {
      text=textarea('text','Alterações e observações'+(choice.early||adj?'':' (opcional)'),adj?10000:20000,5,choice.early||adj,receipt?.text??card.notes??'');
      if(choice.early)reason=textarea('reason','Motivo do encerramento antecipado (mínimo de 10 caracteres)',adj?1000:500,3,true,receipt?.reason??'');
    }
    const panel=div('duty-actions',back,submit);
    details.append(output,panel);
    form.append(heading,details);
    shell.append(form);
    document.body.append(shell);

    function lock(busy) {
      sending=busy;
      back.disabled=busy;
      submit.disabled=busy;
      for(const r of options)r.disabled=busy || !!receipt;
      for(const field of [text,reason])if(field)field.readOnly=busy || !!receipt;
    }
    function awaitConfirmation() {
      lock(false);
      submit.textContent='Consultar resultado';
      output.textContent='Aguardando confirmação do Gestão. Consulte sem repetir o envio. Referência '+receipt.request.requestId+'.';
    }
    function handleResult(result) {
      if(!receipt || result?.requestId!==receipt.request.requestId ||
        !['confirmed','rejected','conflict'].includes(result.state))return awaitConfirmation();
      receipt=null;
      lock(false);
      if(result.state==='confirmed') {
        const when=result.at?time(result.at):'';
        notice=success[selected.action]+' · '+card.title+(oldBook?' de '+civilLabel(date):'')+
          (when?' · '+(oldBook?when:when.slice(-5)):'')+'.';
        dismiss();
        refresh();
        return;
      }
      if(result.state==='conflict') {
        output.textContent='A equipe ou o livro mudou. Confira seus ajustes e atualize a equipe antes de confirmar outra operação.';
        submit.disabled=true;
        back.textContent='Voltar e atualizar';
        stale=true;
      } else {
        output.textContent='O Gestão recusou a operação. Revise os dados e confira se a função ainda está disponível.';
      }
      describe();
    }
    form.onsubmit=async event=>{
      event.preventDefault();
      if(sending || !current() || submit.disabled)return;
      const checking=!!receipt;
      if(!checking) {
        if(text?.required && !text.value.trim()) {
          text.setCustomValidity('Informe as alterações ou observações do serviço.');
          return text.reportValidity();
        }
        if(reason && Array.from(reason.value.trim()).length<10) {
          reason.setCustomValidity('Escreva um motivo com pelo menos 10 caracteres.');
          return reason.reportValidity();
        }
        receipt={request:{requestId:crypto.randomUUID(),action:selected.action,role:card.role,date},
          title:card.title,choice:selected,card,text:text?.value||'',reason:reason?.value.trim()||''};
      }
      const {request}=receipt;
      lock(true);
      notice='';
      output.textContent=checking?'Consultando o comprovante…':'Conferindo a função e registrando no Gestão…';
      try {
        const result=checking ? await command('duty-receipt',request) :
          await command('duty-write',{...request,stamp:selected.stamp,text:receipt.text,reason:receipt.reason});
        if(current() && dialog===shell)handleResult(result);
      } catch(error) {
        if(!current() || dialog!==shell)return;
        if(!checking && ['STALE','NOT_SENT','BUSY','MODULE_DENIED'].includes(error.code)) {
          if(error.code==='STALE')return handleResult({state:'conflict',requestId:request.requestId});
          receipt=null;
          lock(false);
          output.textContent=error.code==='MODULE_DENIED'?'Sua conta não tem permissão para esta ação.':
            'A conferência parou antes do envio. Seus dados foram preservados.';
        } else awaitConfirmation();
      }
    };
    if(recover)awaitConfirmation();
    shell.showModal();
    if(recover)form.requestSubmit();
  }

  function cardFor(card,past=false) {
    const {role,title,name,mine,since,coverage}=card;
    const heading=node('h3','',title);
    const body=div('duty-body',heading);
    const root=node('article','duty-card '+role+(mine||coverage?.mine?' own':''),body);
    const who=past?'Livro de '+civilLabel(card.date):name||'Posto livre';
    body.append(node('strong',name||past?'':'vacant',who));
    if(!past && (mine || coverage?.mine))body.append(node('span','duty-mine',mine?'Você':'Você na cobertura'));
    if(since)body.append(node('small','',(past?'Assumiu em ':'Desde ')+time(since)));
    if(coverage)body.append(node('small','duty-cover','Cobertura · '+coverage.name));
    if(card.until)body.append(node('small','','Encerramento confirmado para '+time(card.until)));
    if(mine && !past && !card.until && card.role!=='guarda' && card.started && card.started<card.date && !card.actions.length)
      body.append(node('small','','Confira os livros anteriores.'));
    const group=div('duty-controls');
    for(const choice of card.actions) {
      const code=choice.action;
      if(code==='cover' && find(card,'assume'))continue;
      const end=['end','close','previous'].includes(code);
      const label=role==='guarda' && code==='assume'?'Assumir guarda':verbs[code];
      const b=button(label,end?'end':'primary',()=>open(card,choice));
      b.setAttribute('aria-label',label+' · '+title+' · '+civilLabel(card.date));
      b.dataset.dutyAction=code;
      b.disabled=!!receipt || (role==='encarregado_motoristas' && !!bookPending?.()) ||
        (role==='adjunto' && !!deputyPending?.()) ||
        (role==='comandante_guarda' && code==='close' && !!commanderPending?.());
      group.append(b);
    }
    if(role==='comandante_guarda' && mine && !past && card.started===card.date && openCommander){
      const link=button('Abrir livro','secondary',openCommander);
      link.dataset.openCommander='';
      link.setAttribute('aria-label','Abrir livro do Comandante da Guarda');
      group.append(link);
    }
    if(role==='adjunto' && mine && !past && openDeputy){
      const link=button('Abrir livro','secondary',openDeputy);
      link.dataset.openDeputy='';
      link.setAttribute('aria-label','Abrir livro do Adjunto');
      group.append(link);
    }
    if(role==='encarregado_motoristas' && mine && !past && openBook){
      const link=button('Abrir livro','secondary',openBook);
      link.dataset.openBook='';
      group.append(link);
    }
    if(group.childElementCount)root.append(group);
    return root;
  }
  function previousBooks(data) {
    const size=8, books=data.previous;
    const total=Number.isSafeInteger(data.previousTotal)?Math.max(books.length,data.previousTotal):books.length;
    // Keep the user's place while closing several books in the same shift.
    if(pastState?.date!==data.date)pastState={date:data.date,open:false,limit:size};
    const state=pastState;
    const label='Meus livros em aberto';
    const count=node('span','duty-past-count',String(total)+(data.previousIncomplete?'+':''));
    const summary=node('summary','',node('span','',label),count);
    summary.setAttribute('aria-label',label+' · '+(data.previousIncomplete?'Pelo menos ':'')+
      total+(total===1?' livro':' livros'));
    const list=div('duty-grid');
    const more=button('Mostrar mais','secondary duty-past-more',()=>appendBooks(size,true));
    const block=node('details','duty-past',summary,
      node('p','duty-small','Serviços em que você permaneceu na função até as 8h.'),list,more);
    function appendBooks(amount,focus=false) {
      const start=list.childElementCount;
      const next=books.slice(start,start+amount).map(book=>cardFor(book,true));
      list.append(...next);
      state.limit=Math.max(size,list.childElementCount);
      more.hidden=list.childElementCount>=books.length;
      if(focus && next.length) {
        const target=next[0];
        target.tabIndex=-1;
        target.focus();
      }
    }
    appendBooks(state.limit);
    block.ontoggle=()=>{if(block.isConnected)state.open=block.open;};
    block.open=state.open;
    return block;
  }
  function crews(day) {
    const list=div('crew-content');
    list.setAttribute('aria-live','polite');
    const count=node('span','crew-count');
    count.hidden=true;
    const block=node('details','duty-crew',node('summary','',node('span','','Guarnições de serviço'),count),list);
    let loading=false, loaded=false;
    const report=div('crew-report');
    block.insertBefore(report,list);
    editor.attach(report,()=>{
      loaded=false;
      void fetchList();
    });
    async function fetchList() {
      if(loading || loaded || !block.open || !current())return;
      loading=true;
      count.hidden=true;
      list.replaceChildren(node('p','duty-small','Consultando as guarnições…'));
      let data;
      try {data=await readCrews();} catch {data=null;}
      loading=false;
      if(!current() || !block.isConnected)return;
      list.replaceChildren();
      if(!data || data.status==='unavailable' || !Array.isArray(data.vehicles)) {
        list.append(status('Não foi possível consultar as guarnições.'),button('Tentar novamente','secondary',fetchList));
        return;
      }
      if(data.date!==day)return list.append(status('O dia de serviço mudou. Use Atualizar para conferir a nova equipe.'));
      if(data.status==='denied')return list.append(status('A consulta das guarnições não está liberada para sua conta.'));
      if(data.official)list.append(node('p','crew-official','Oficial de Dia · ',node('strong','',data.official)));
      if(data.status!=='ready') {
        list.append(status((data.status==='absent'?'A escala ainda não foi recebida.':
          'A atualização da escala está pendente.')+' Confira os registros disponíveis no Gestão.'),
          button('Tentar novamente','secondary',fetchList));
      }
      loaded=data.status==='ready';
      count.textContent=data.vehicles.length+(data.vehicles.length===1?' viatura':' viaturas');
      count.hidden=false;
      const grid=div('crew-grid');
      for(const v of data.vehicles) {
        const heading=node('h3','',v.prefix);
        const item=node('article','crew-item',div('crew-top',heading,pill(sourceLabels[v.source]||'Sem previsão','grey')));
        item.append(div('crew-driver',node('span','crew-key','Condutor'),node('strong','',v.driver||'Não informado')),
          node('p','crew-key','Guarnição'));
        if(v.crew.length)item.append(node('ul','',...v.crew.map(m=>node('li','',m))));
        else item.append(node('p','duty-small','Sem integrantes informados.'));
        if(v.edit){
          const edit=button('Editar guarnição','crew-link',()=>editor.open(day,v));
          edit.setAttribute('aria-label','Editar guarnição de '+v.prefix);
          edit.setAttribute('aria-haspopup','dialog');
          item.append(edit);
        }
        grid.append(item);
      }
      list.append(grid.childElementCount?grid:node('p','duty-small','Nenhuma viatura operacional disponível.'));
    }
    block.ontoggle=()=>{if(block.isConnected && current()){expanded=block.open;void fetchList();}};
    block.open=expanded;
    return block;
  }
  function render(content,data,options={}) {
    feedback(content);
    notice='';
    const duty=div('duty-grid'), touches=div('duty-touch',node('h3','','Toque de Fogo'));
    for(const role of data.roles) {
      if(role.role.startsWith('toque_')) {
        const day=role.role==='toque_diurno';
        touches.append(div('touch-slot',node('small','',day?'08h às 22h':'22h às 08h'),
          node('strong','',role.name||'Não informado'),...(role.designated?[pill('Você')]:[])));
      } else duty.append(cardFor({...role,date:data.date}));
    }
    for(const warning of data.warnings)content.append(status(warning));
    if(!options.standaloneCrews)
      content.append(div('duty-strip',node('strong','','Equipe de serviço'),node('span','',civilLabel(data.date))));
    content.append(duty);
    if(touches.childElementCount>1)content.append(touches);
    if(data.previous.length && data.previousTotal!==0)content.append(previousBooks(data));
    else pastState=null;
    if(!options.standaloneCrews)content.append(crews(data.date));
  }
  // Use the same confirmation and revisions as the team card, after a fresh
  // read. A handover or changed notes must be reviewed before closing.
  function openDriverClose(team,book) {
    const card=team.roles.find(r=>r.role==='encarregado_motoristas');
    const choice=card && find(card,'close');
    if(!current() || receipt || dialog || bookPending?.() || !choice || !card.mine ||
        team.date!==book.date || card.notes!==book.notes)return false;
    open({...card,date:team.date},choice);
    return true;
  }
  function openDeputyClose(team,page) {
    const card=team?.roles.find(r=>r.role==='adjunto');
    const choice=card && find(card,'close');
    if(!current() || receipt || dialog || deputyPending?.() || !choice || !card.mine ||
       !page.canClose || card.until || team.date!==page.date || card.started!==page.date ||
       !card.since || Date.parse(card.since)!==Date.parse(page.since))return false;
    open({...card,date:team.date},choice);
    return true;
  }
  function openCommanderClose(team,page) {
    const card=team?.roles.find(r=>r.role==='comandante_guarda');
    const choice=card && find(card,'close');
    if(!current() || receipt || dialog || commanderPending?.() || !choice || !card.mine ||
       !page.canClose || card.until || team.date!==page.date || card.started!==page.date ||
       !card.since || Date.parse(card.since)!==Date.parse(page.since) || card.notes!==page.notes)return false;
    open({...card,date:team.date},choice);
    return true;
  }
  return {render,crews,feedback,openDriverClose,openDeputyClose,openCommanderClose,pending:()=>!!receipt || editor.pending(),busy:()=>!!dialog || editor.busy(),unsaved:()=>!!receipt || dirty || editor.unsaved(),
    dispose(){editor.dispose();dismiss();receipt=null;notice='';sending=false;pastState=null;}};
}
