const civil = iso => iso.split('-').reverse().join('/');
const brasilia = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
const late = date => Date.parse(date+'T00:00:00-03:00') < Date.now()+48*3600000;
const lateText = 'O prazo de 48 horas de antecedência já passou. Você ainda pode enviar a solicitação para análise.';
const waitText = 'O envio ainda não foi confirmado. Consulte o resultado antes de fazer outra tentativa.';

export function createSwapEditor({node,div,pill,command,identity,refresh,current}) {
  let top, today, draft, dialog, opened, running, success='', disposed=false;
  // Cada pedido mantém o próprio desafio. Uma entrega incerta não impede
  // solicitar uma nova permuta ou acompanhar um pedido diferente.
  const cancellations = new Map();
  const busy = () => Boolean(running);
  const unsaved = () => Boolean(draft || running || cancellations.size);

  function button(label,css,fn) {
    const b=node('button',css,label);
    b.type='button';
    b.addEventListener('click',()=>{if(!disposed && !running)fn();});
    return b;
  }
  function field(title,id,control,container=control) {
    const label=node('label','',title);
    label.htmlFor=id;
    control.id=id;
    return div('swap-field',label,container);
  }
  function numeric(max) {
    const input=node('input','');
    input.inputMode='numeric';
    input.autocomplete='off';
    input.maxLength=max;
    input.addEventListener('input',()=>{input.value=input.value.replace(/\D/g,'');});
    return input;
  }
  function notice(text,tone='') {
    const p=node('p','swap-notice '+tone,text);
    p.setAttribute('role',tone==='error'?'alert':'status');
    return p;
  }
  function participants(item) {
    const other=item.counterpart || 'Outro militar';
    const [incoming,outgoing]=item.direction==='in'?[identity.label,other]:[other,identity.label];
    return div('swap-parties',node('strong','',civil(item.date)),
      div('',pill('Entra'),node('span','',incoming)),div('',pill('Sai','blue'),node('span','',outgoing)));
  }
  function close() {
    if(!dialog)return;
    const code=dialog.querySelector('#swap-code');
    if(code)code.value='';
    dialog.close();
    dialog.remove();
    dialog=opened=null;
  }
  function dismiss() {
    if(!opened)return;
    if(opened===draft && !draft.direction && !draft.date && !draft.otherRg && !draft.notes)draft=null;
    if(opened?.item && !opened.pending && !opened.challenge)cancellations.delete(opened.item.cancel.requestId);
    close();
    toolbar();
  }
  function open(flow) {
    if(disposed || running || dialog || !current())return;
    success='';
    opened=flow;
    dialog=node('dialog','swap-dialog');
    dialog.setAttribute('aria-labelledby','swap-title');
    dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
    document.body.append(dialog);
    draw(flow);
    dialog.showModal();
    dialog.querySelector('h2').focus();
  }
  function draw(flow,focusId) {
    if(disposed || opened!==flow)return;
    const heading=node('h2','',flow.item?'Cancelar permuta':flow.review?'Revisar solicitação':'Nova permuta');
    heading.id='swap-title';
    heading.tabIndex=-1;
    const exit=node('button','round','×');
    exit.type='button';
    exit.setAttribute('aria-label','Fechar');
    exit.addEventListener('click',dismiss);
    const body=div('swap-content');
    dialog.replaceChildren(div('dialog-head',heading,exit),body);
    if(flow.pending) {
      body.append(participants(flow.item || {...flow,counterpart:flow.name}),
        notice(flow.message || waitText,'warn'),
        node('p','fine','Se a confirmação demorar, atualize a lista para conferir a situação. Seu envio será preservado nesta sessão.'),
        div('swap-controls',
          button('Atualizar lista','plain',()=>{dismiss();refresh();}),
          button('Consultar resultado','save',()=>send(flow,'receipt'))));
      if(flow.pending.kind==='code' && flow.canResume)
        body.append(button('Retomar envio do código','plain',()=>send(flow,'resume-code')));
    } else if(flow.item) cancelForm(flow,body);
    else if(flow.review) review(flow,body);
    else createForm(flow,body);
    dialog.scrollTop=0;
    if(dialog.open)(dialog.querySelector(focusId ? '#'+focusId : 'h2') || heading).focus();
  }
  function begin(flow,text) {
    running=flow;
    const body=dialog.querySelector('.swap-content');
    body.replaceChildren(notice(text));
    dialog.querySelector('h2').focus();
    toolbar();
  }
  async function lookup(flow) {
    begin(flow,'Buscando militar…');
    try {
      const result=await command('swap-lookup',{otherRg:flow.otherRg});
      if(disposed)return;
      if(result.state==='found' && result.name) {
        flow.name=result.name;
        flow.message='';
      } else flow.message=result.message || 'Confira o RG do outro militar.';
    } catch {
      flow.message='Não foi possível consultar o militar. Tente a busca novamente.';
    }
    if(disposed)return;
    running=null;
    toolbar();
    draw(flow,flow.name?'swap-notes':'swap-rg');
  }
  function createForm(flow,body) {
    const direction=div('swap-direction');
    direction.setAttribute('role','group');
    direction.setAttribute('aria-label','Sua participação');
    for(const [value,label] of [['in','Eu entro'],['out','Eu saio']]) {
      const b=button(label,'',()=>{
        flow.direction=value;
        for(const choice of direction.children)choice.setAttribute('aria-pressed',String(choice===b));
        validate();
      });
      b.setAttribute('aria-pressed',String(flow.direction===value));
      direction.append(b);
    }
    const date=node('input','');
    date.type='date';
    date.value=flow.date;
    const warning=notice(lateText,'warn');
    const rg=numeric(7);
    rg.value=flow.otherRg;
    rg.placeholder='4 a 7 dígitos';
    const search=button('Buscar militar','swap-search',()=>lookup(flow));
    const peer=node('p','swap-person');
    peer.setAttribute('role','status');
    const notes=node('textarea','');
    notes.rows=2;
    notes.maxLength=4000;
    notes.value=flow.notes;
    notes.addEventListener('input',()=>{
      const clean=notes.value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'');
      if(clean!==notes.value)notes.value=clean;
      flow.notes=clean;
    });
    const next=button('Revisar solicitação','save',()=>{
      flow.review=true;
      draw(flow);
    });
    const discard=button('Descartar','plain',()=>{
      if((flow.direction || flow.date || flow.otherRg || flow.notes) && !window.confirm('Descartar o rascunho desta permuta?'))return;
      draft=null;
      close();
      toolbar();
    });
    function validate() {
      const self=flow.otherRg===identity.rg;
      search.disabled=self || !/^\d{4,7}$/.test(flow.otherRg);
      peer.textContent=self?'Informe o RG do outro militar.':flow.message || flow.name;
      peer.hidden=!peer.textContent;
      peer.classList.toggle('invalid',self || !!flow.message);
      warning.hidden=!flow.date || !late(flow.date);
      next.disabled=!flow.name || !flow.direction || !/^\d{4}-\d\d-\d\d$/.test(flow.date) || !date.validity.valid;
    }
    date.addEventListener('input',()=>{flow.date=date.value;validate();});
    rg.addEventListener('input',()=>{flow.otherRg=rg.value;flow.name=flow.message='';validate();});
    rg.addEventListener('keydown',e=>{if(e.key==='Enter')search.click();});
    body.append(div('swap-owner',pill('Você','violet'),identity.label),direction,
      field('Data do serviço','swap-date',date),warning,
      field('RG do outro militar','swap-rg',rg,div('swap-search-row',rg,search)),peer,
      field('Observações (opcional)','swap-notes',notes),
      div('swap-controls',discard,next));
    validate();
  }
  function review(flow,body) {
    body.append(participants({...flow,counterpart:flow.name+' · RG '+flow.otherRg}));
    if(flow.notes.trim())body.append(node('p','swap-notes',flow.notes));
    if(late(flow.date))body.append(notice(lateText,'warn'));
    body.append(node('p','fine','O pedido seguirá para análise com o e-mail da sua conta.'));
    if(flow.message)body.append(notice(flow.message,'error'));
    body.append(div('swap-controls',
      button('Voltar','plain',()=>{flow.review=false;flow.message='';draw(flow);}),
      button('Enviar solicitação','save',()=>send(flow,'create'))));
  }
  function cancelForm(flow,body) {
    body.append(participants(flow.item));
    if(flow.message)body.append(notice(flow.message,flow.error?'error':'warn'));
    if(!flow.challenge) {
      body.append(node('p','fine','Vamos enviar um código de seis dígitos ao e-mail cadastrado no seu RG. A permuta só será cancelada após a confirmação.'),
        div('swap-controls',button('Voltar','plain',dismiss),button('Enviar código','save',()=>send(flow,'code'))));
      return;
    }
    const code=numeric(6);
    code.autocomplete='one-time-code';
    code.placeholder='000000';
    const confirm=button('Confirmar cancelamento','swap-danger',()=>{
      const value=code.value;
      code.value='';
      if(/^\d{6}$/.test(value))void send(flow,'confirm',value);
    });
    confirm.disabled=true;
    code.addEventListener('input',()=>{confirm.disabled=!/^\d{6}$/.test(code.value);});
    const expiry=Date.parse(flow.challenge.expiresAt);
    if(Number.isFinite(expiry))body.append(node('p','fine','Código válido até '+brasilia.format(expiry)+' (Brasília).'));
    body.append(field('Código de confirmação','swap-code',code),confirm,
      div('swap-controls',
        button('Desistir','plain',()=>{
          if(!window.confirm('Desistir do cancelamento? A permuta será mantida.'))return;
          flow.challenge=null;
          dismiss();
        }),
        button('Solicitar novo código','plain',()=>send(flow,'code'))));
  }

  // Apenas os identificadores da operação ficam na pendência. A consulta
  // nunca reenvia o pedido, a observação ou o código digitado.
  async function send(flow,kind,code) {
    const checking=kind==='receipt';
    const resuming=kind==='resume-code';
    if(disposed || running || opened!==flow || (checking || resuming)!==Boolean(flow.pending))return;
    if(resuming && (!flow.canResume || flow.pending.kind!=='code'))return;
    flow.canResume=false;
    if(!checking && !resuming) {
      flow.pending={kind,operationId:crypto.randomUUID(),
        ...(flow.item?flow.item.cancel:{requestId:crypto.randomUUID()})};
      if(kind==='confirm')Object.assign(flow.pending,{
        challengeId:flow.challenge.challengeId,challengeRevision:flow.challenge.challengeRevision
      });
    }
    const op=flow.pending;
    const {kind:original,...ids}=op;
    begin(flow,checking?'Conferindo o envio…':original==='code'?'Solicitando código…':original==='create'?'Enviando solicitação…':'Confirmando cancelamento…');
    let result;
    try {
      const {direction,date,otherRg,name,notes}=flow;
      result=await command('swap-'+kind,checking?op:kind==='create'?{...ids,direction,date,otherRg,name,notes}:
        kind==='confirm'?{...ids,code}:ids);
    } catch(error) {
      if(!checking && !resuming && ['NOT_SENT','BUSY','MODULE_DENIED'].includes(error.code)) {
        result={state:'rejected',message:error.code==='MODULE_DENIED'?'Seu acesso a esta operação não está liberado.':
          'O envio não chegou a ser feito. Confira os dados e tente novamente.'};
      }
    }
    if(disposed)return;
    running=null;
    const state=result?.state;
    if((original==='create' && state==='created') || (original==='confirm' && state==='cancelled')) {
      if(flow.item)cancellations.delete(op.requestId);
      else draft=null;
      success=result.message || (flow.item?'Permuta cancelada.':'Solicitação enviada para análise.');
      if(!flow.item && flow.date<today)success+=' Consulte o histórico de 40 dias para conferir as datas recentes.';
      if(opened===flow)close();
      toolbar();
      refresh();
      return;
    }
    flow.error=true;
    if(original==='code' && state==='code' && result.challengeId && Number.isInteger(result.challengeRevision)) {
      const {challengeId,challengeRevision,expiresAt}=result;
      flow.challenge={challengeId,challengeRevision,expiresAt};
      flow.message=result.message || 'Confira seu e-mail e digite o código.';
      flow.error=false;
    } else if(original==='confirm' && state==='invalid-code' && Number.isInteger(result.challengeRevision)) {
      flow.challenge.challengeRevision=result.challengeRevision;
      flow.message=result.message || 'Código incorreto. Confira o último e-mail recebido.';
    } else if(original==='confirm' && ['blocked','expired'].includes(state)) {
      flow.challenge=null;
      flow.message=result.message || 'Este código perdeu a validade. Solicite outro.';
    } else if(state==='rejected' && !resuming) {
      flow.message=result.message || 'O pedido foi recusado. Confira os dados antes de continuar.';
    } else {
      flow.canResume=original==='code' && state==='pending' && result.canResume===true;
      flow.message=state==='pending' && result.message || waitText;
      toolbar();
      draw(flow);
      return;
    }
    flow.pending=null;
    toolbar();
    draw(flow,flow.challenge?'swap-code':null);
  }

  function toolbar() {
    if(!top || disposed)return;
    top.replaceChildren();
    if(success)top.append(notice(success,'success'));
    const start=button(draft?'Continuar permuta':'Nova permuta','swap-start',()=>{
      draft ??= {direction:'',otherRg:'',name:'',date:'',notes:'',message:''};
      open(draft);
    });
    start.disabled=busy();
    const info=busy()?'Aguarde a resposta do sistema…':draft?.pending?'Aguardando confirmação do pedido.':draft?'Rascunho nesta sessão':'Escolha com quem trocar o serviço.';
    top.append(div('swap-bar',node('p','fine',info),start));
    for(const flow of cancellations.values()) {
      if(!flow.pending && !flow.challenge)continue;
      const resume=button('Continuar cancelamento','plain',()=>open(flow));
      resume.disabled=busy();
      top.append(div('swap-resume',node('span','',civil(flow.item.date)+' · '+(flow.item.counterpart || 'Permuta')),resume));
    }
  }
  function render(content,data) {
    today=data.today;
    if(today && Array.isArray(data.upcoming)) {
      const revisions=new Map(data.upcoming.filter(item=>item.cancel).map(item=>[item.cancel.requestId,item.cancel.revision]));
      for(const [id,flow] of cancellations) {
        // Somente a lista confirmada pode aposentar um desafio. Um envio
        // sem resposta continua disponível para consulta, mesmo após a troca.
        if(!flow.pending && flow!==opened && revisions.get(id)!==flow.item.cancel.revision)cancellations.delete(id);
      }
    }
    top=div('swap-toolbar');
    content.append(top);
    toolbar();
  }
  function actions(item) {
    const area=div('swap-actions');
    if(item.cancel)area.append(button('Solicitar cancelamento','cancel-link',()=>{
      const id=item.cancel.requestId;
      if(!cancellations.has(id))cancellations.set(id,{item});
      open(cancellations.get(id));
    }));
    else if(item.status==='AGUARDANDO ANÁLISE')area.append(node('p','sub','Para cancelar, procure a Administração.'));
    return area;
  }
  function dispose() {
    disposed=true;
    close();
    cancellations.clear();
    draft=running=top=null;
    success='';
  }
  return {render,actions,unsaved,busy,dispose};
}
