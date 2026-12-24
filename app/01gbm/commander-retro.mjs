import { reasons } from './people.mjs?v=1.11';

const category={militar:'Militar',colaborador:'Colaborador',visitante:'Visitante'};
const brMinute=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',hourCycle:'h23',
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
const minute=instant=>brMinute.format(new Date(instant)).replace(' ','T');
const destination=(type,exit)=>type==='visitante'?'':exit?'Folga':'Prontidão';

// The person may already have a later movement. The Gestão checks both
// neighbouring events and determines current presence on the server.
export function createRetro({node,div,command,current,go,civilLabel,canStart,changed}){
  let active,query='',draft,pending,waiting=false,timer;
  const live=frame=>active===frame && current();
  const button=(text,tone,click)=>{
    const el=node('button','pp-btn '+tone,text);
    el.type='button';el.onclick=click;
    return el;
  };
  const option=(label,value=label)=>{
    const el=node('option','',label);el.value=value;return el;
  };
  const label=(text,el)=>node('label','pp-field',text,el);
  const dateTime=at=>civilLabel(at.slice(0,10))+' às '+at.slice(11,16);
  const caption=record=>(record.action==='entrada'?'Entrada':'Saída')+' · '+record.reason+' · '+dateTime(record.at);
  const person=row=>div('pp-info',node('strong','',row.name),
    node('span','',category[row.type]+(row.document?' · '+(row.type==='militar'?'RG ':'Doc. ')+row.document:'')));

  function searchForm(frame){
    const input=node('input',''),results=div('cr-results'),more=div('cr-more'),hint=node('p','cr-hint');
    hint.setAttribute('role','status');
    input.type='search';input.name='query';input.maxLength=100;input.autocomplete='off';input.autocapitalize='characters';
    input.value=query;input.placeholder='Digite ao menos 2 caracteres';
    frame.body.append(label('Buscar por nome, RG ou documento',input),hint,results,more);
    let serial=0;
    const seen=new Set();
    async function search(cursor=null){
      if(!live(frame) || draft || !input.isConnected || query.length<2)return;
      const source={query,cursor},ticket=++serial;
      more.replaceChildren();
      if(!cursor){results.replaceChildren();seen.clear();}
      hint.textContent='Buscando…';
      let page;
      try{page=await command('commander-retro-search',source);}
      catch{
        if(!live(frame) || draft || ticket!==serial || !input.isConnected)return;
        hint.textContent='Não foi possível consultar os cadastros agora.';
        more.append(button('Tentar novamente','plain',()=>search(cursor)));return;
      }
      if(!live(frame) || draft || ticket!==serial || !input.isConnected)return;
      if(!page.canWrite || frame.book.date!==page.date){
        results.replaceChildren();
        hint.textContent='Confira a função e atualize a equipe antes de lançar.';return;
      }
      const sampled=performance.now();
      for(const row of page.rows){
        if(seen.has(row.id))continue;
        seen.add(row.id);
        const select=button(row.stamp?'Selecionar':'Conferir cadastro','plain',()=>{
          if(!live(frame) || draft || !row.stamp || !select.isConnected || waiting)return;
          draft={row,source,date:page.date,since:frame.book.since,from:page.from,until:page.until,now:Date.parse(page.now),sampled,
            action:'entrada',reason:destination(row.type,false),at:''};
          paint(frame);changed();
          frame.body.querySelector('[name=action]')?.focus();
        });
        select.disabled=!row.stamp;select.dataset.retroPerson='';
        select.setAttribute('aria-label',select.textContent+' · '+row.name);
        results.append(div('cr-person',person(row),select));
      }
      hint.textContent=seen.size?'Escolha quem fez a movimentação.':'Nenhum cadastro encontrado.';
      for(const warning of page.warnings??[])more.append(node('p','cr-hint',warning));
      if(page.cursor)more.append(button('Carregar mais','plain',()=>search(page.cursor)));
    }
    function update(immediate){
      serial++;clearTimeout(timer);
      results.replaceChildren();more.replaceChildren();
      query=input.value.trim();
      if(query.length<2){hint.textContent='Busque uma pessoa já cadastrada.';return;}
      hint.textContent='Buscando…';
      if(immediate)void search();
      else timer=setTimeout(()=>void search(),300);
    }
    input.oninput=()=>{
      const value=input.value.toUpperCase();
      if(value!==input.value){
        const start=input.selectionStart,end=input.selectionEnd;
        input.value=value;input.setSelectionRange(start,end);
      }
      update(false);
    };
    input.onkeydown=e=>{
      if(e.key==='Enter' && !e.isComposing){e.preventDefault();update(true);}
    };
    update(true);
  }

  // Keep the exact receipt, never replay an ambiguous submission. Only the
  // write carries the search origin and the server-issued revision stamp.
  async function transmit(frame,receipt,write){
    const checking=!write;
    waiting=true;pending=receipt;paint(frame);changed();
    let reply,error;
    try{
      reply=await command(checking?'commander-retro-receipt':'commander-retro-write',write||receipt);
    }catch(e){error=e;}
    if(!live(frame) || pending!==receipt)return;
    waiting=false;
    if(reply?.requestId===receipt.requestId && reply.state==='confirmed'){
      const message='Registro confirmado · '+draft.row.name+' · '+caption(receipt);
      pending=draft=null;query='';frame.body.replaceChildren();changed();go({message});return;
    }
    if(reply?.requestId===receipt.requestId && ['conflict','rejected'].includes(reply.state)){
      pending=null;
      draft.error=reply.state==='conflict'?'O histórico mudou ou existe um registro incompatível. Confira as movimentações antes de prosseguir.':
        'O Gestão recusou o lançamento. Revise o horário, o sentido e o destino.';
    } else if(!checking && ['INVALID','NOT_SENT','BUSY','STALE','MODULE_DENIED'].includes(error?.code)){
      pending=null;
      draft.stale=['STALE','MODULE_DENIED'].includes(error.code);
      draft.error=draft.stale?'O cadastro ou serviço mudou. Atualize a equipe e busque a pessoa novamente.':
        'O envio não começou. Confira os dados e a conexão.';
    }
    paint(frame,checking);changed();
  }

  function receiptBox(frame,checked){
    const receipt=pending;
    const box=div('pp-message',node('strong','',draft.row.name),node('p','',caption(receipt)),
      node('p','',waiting?'Aguardando confirmação…':checked?'O resultado ainda não está disponível. Confira novamente em instantes.':
        'Falta confirmar o registro. Consulte o resultado sem repetir o envio.'),
      node('small','','Referência '+receipt.requestId));
    box.setAttribute('role','status');
    if(!waiting){
      const check=button('Consultar resultado','plain',()=>{
        if(live(frame) && !waiting && pending===receipt)void transmit(frame,receipt);
      });
      check.dataset.retroReceipt='';box.append(check);
    }
    frame.body.append(box);
  }

  function editor(frame){
    const record=draft,{row}=record;
    const change=button('Voltar','plain',()=>{
      if(!live(frame) || draft!==record || waiting || pending)return;
      if(record.at && !window.confirm('Descartar o rascunho desta movimentação?'))return;
      draft=null;paint(frame);changed();
      frame.body.querySelector('input')?.focus();
    });
    change.dataset.retroBack='';
    frame.body.append(div('cr-person',person(row),change));
    if(record.stale || !frame.book || !frame.book.canWrite || frame.book.until || frame.book.date!==record.date || frame.book.since!==record.since){
      change.textContent='Descartar';
      frame.body.append(div('pp-message',record.error||'Este rascunho pertence a outro serviço. Confira os dados antes de descartá-lo.',
        node('p','',record.at?caption(record):civilLabel(record.date))));
      return;
    }
    const form=node('form','cr-form'),action=node('select',''),reason=node('select',''),at=node('input','');
    form.noValidate=true;
    const warn=node('p','cr-error',record.error||'');warn.setAttribute('role','alert');
    const save=button('Registrar movimentação','cr-save');
    save.type='submit';save.dataset.retroSave='';
    action.name='action';reason.name='reason';at.name='at';
    action.append(option('Entrada','entrada'),option('Saída','saida'));action.value=record.action;
    const now=()=>minute(record.now+Math.max(0,performance.now()-record.sampled));
    at.type='datetime-local';at.required=reason.required=true;at.min=record.from;at.value=record.at;
    function syncTime(){
      const currentTime=now();
      if(currentTime<record.until)at.max=currentTime;
      else at.removeAttribute('max');
    }
    function updateReasons(){
      const choices=reasons(row.type,record.action==='saida');
      reason.replaceChildren(option('Selecione',''),...choices.map(text=>option(text)));
      reason.value=record.reason;
    }
    syncTime();updateReasons();
    action.onchange=()=>{
      record.action=action.value;
      record.reason=destination(row.type,record.action==='saida');
      updateReasons();
    };
    reason.onchange=()=>{record.reason=reason.value;};
    at.onfocus=syncTime;
    at.oninput=()=>{record.at=at.value;};
    form.oninput=()=>{warn.textContent='';record.error='';};
    form.append(div('cr-pair',label('Movimentação',action),label('Destino',reason)),label('Data e hora de Brasília',at),
      node('p','cr-hint','Informe o horário do fato, a partir de '+dateTime(record.from)+' e antes de '+dateTime(record.until)+'.'),
      warn,save);
    form.onsubmit=e=>{
      e.preventDefault();
      if(!live(frame) || waiting || pending || draft!==record || !save.isConnected)return;
      if(!canStart()){warn.textContent='Confira a operação pendente antes de registrar.';return;}
      syncTime();
      if(!reasons(row.type,record.action==='saida').includes(record.reason)){
        warn.textContent='Selecione o destino desta movimentação.';reason.focus();return;
      }
      if(now()>=record.until){
        warn.textContent='O serviço mudou. Atualize a equipe antes de continuar.';return;
      }
      if(!at.value || at.value<record.from || at.value>=record.until || at.value>now() || !at.validity.valid){
        warn.textContent='Escolha um horário deste serviço até o momento atual, em Brasília.';at.focus();return;
      }
      const receipt={requestId:crypto.randomUUID(),action:record.action,date:record.date,id:row.id,
        type:row.type,reason:record.reason,at:at.value};
      void transmit(frame,receipt,{...receipt,stamp:row.stamp,source:record.source});
    };
    frame.body.append(form);
  }

  function paint(frame,checked=false){
    clearTimeout(timer);frame.body.replaceChildren();
    if(pending)receiptBox(frame,checked);
    // A failed book read must not hide the draft after an unresolved
    // movement turns out to have been rejected by Gestão.
    else if(draft)editor(frame);
    else if(!frame.book || !frame.book.canWrite || frame.book.until)frame.details.hidden=true;
    else searchForm(frame);
  }
  function suspend(){clearTimeout(timer);active=null;waiting=false;}
  function render(parent,book){
    suspend();
    if(!pending && (!book || (!draft && (!book.canWrite || book.until))))return;
    const body=div('cr-body'),details=node('details','cr-panel',node('summary','','Lançar em horário anterior'),body);
    details.dataset.retro='';details.open=!!(draft || pending);
    parent.append(details);
    active={body,details,book};paint(active);
  }
  return {render,suspend,busy:()=>waiting,unsaved:()=>!!draft || !!pending,pending:()=>!!pending,
    dispose(){suspend();query='';draft=pending=null;}};
}
