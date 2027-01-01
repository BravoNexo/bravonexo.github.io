const weekdays=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const civil=value=>value.split('-').reverse().join('/');
const modeOf=rule=>rule.mode==='daily'&&rule.wings?.length?'wing':rule.mode;
const dayValid=value=>/^(?:20\d\d|2100)-\d\d-\d\d$/.test(value)&&
  Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;

function schedule(rule){
  if(rule.automatic)return 'Automática · Serviço do Expediente';
  const parts=[];
  if(rule.mode==='date')parts.push(civil(rule.date));
  if(rule.mode==='weekly')parts.push(rule.weekdays.map(i=>weekdays[i]).join(', '));
  if(rule.mode==='daily'&&!rule.wings.length)parts.push('Todos os dias');
  if(rule.wings.length)parts.push((rule.wings.length===1?'Ala ':'Alas ')+rule.wings.join(', '));
  if(rule.startDate)parts.push('De '+civil(rule.startDate));
  if(rule.endDate)parts.push('Até '+civil(rule.endDate));
  return parts.join(' · ');
}

function noteEditor({node,div,date},rule){
  const label=(title,input,extra='')=>{
    input.setAttribute('aria-label',title);
    return node('label','bd-note-field',node('span','bd-row',node('span','',title),extra),input);
  };
  const check=(title,checked)=>{
    const c=node('input','');
    c.type='checkbox';
    c.checked=checked;
    c.setAttribute('aria-label',title);
    return node('label','bd-note-choice',c,title);
  };
  const group=(legend,options,selected=[],offset=0)=>{
    const items=options.map((title,i)=>check(title,selected.includes(i+offset)));
    const input=items.map(el=>el.firstChild);
    const box=node('fieldset','',node('legend','',legend),div('bd-note-choices',...items));
    return {box,first:input[0],values:()=>input.flatMap((c,i)=>c.checked?[i+offset]:[])};
  };
  const dayInput=value=>{
    const field=node('input','');
    field.type='date';
    field.min='2000-01-01';
    field.max='2100-12-31';
    field.value=value||'';
    return field;
  };
  const text=node('textarea','');
  text.value=rule.text;
  text.maxLength=500;
  text.rows=4;
  text.placeholder='Escreva o texto que será impresso na escala oficial.';
  const counter=node('small','bd-note-counter');
  const mode=node('select','');
  for(const [key,title] of [['date','Somente nesta data'],['daily','Todos os dias'],['wing','Por ala'],['weekly','Dias da semana']]){
    const opt=node('option','',title);
    opt.value=key;
    mode.append(opt);
  }
  mode.value=modeOf(rule);
  const day=dayInput(rule.date||date),start=dayInput(rule.startDate),end=dayInput(rule.endDate);
  const dayField=label('Data da observação',day);
  const period=div('bd-note-pair',label('Começar em',start,'Opcional'),label('Terminar em',end,'Opcional'));
  const wings=group('Alas',['Ala 1','Ala 2','Ala 3','Ala 4'],rule.wings,1);
  const week=group('Repetir nestes dias da semana',weekdays,rule.weekdays);
  const active=check('Programação ativa',rule.active!==false);
  const hint=node('p','bd-note-hint');
  const box=node('fieldset','bd-note-form',
    label('Texto da observação',text,counter),
    div('bd-note-pair',label('Quando deve aparecer?',mode),dayField),
    week.box,wings.box,period,div('bd-note-active',active,hint));
  function update(){
    counter.textContent=text.value.length+' / 500';
    dayField.hidden=mode.value!=='date';
    period.hidden=mode.value==='date';
    week.box.hidden=mode.value!=='weekly';
    wings.box.firstChild.textContent=mode.value==='wing'?'Marque pelo menos uma ala':'Alas · deixe em branco para todas';
    hint.textContent=rule.id&&rule.mode!=='date'?
      (active.firstChild.checked?'Você está editando toda a série. Para alterar só este dia, use a caixa “Incluir nesta escala” em “Nesta escala”.':
        'A série será desativada em todas as datas. Para retirar só deste dia, volte e desmarque “Incluir nesta escala”.'):
      !active.firstChild.checked?'A programação ficará salva e não será impressa.':
      mode.value==='date'?'A observação vale só para a data escolhida.':
      'A observação se repete nas escalas correspondentes. Sem data final, continua até ser desativada.';
  }
  update();
  box.oninput=box.onchange=update;
  function read(){
    const choice=mode.value;
    // "Por ala" is the Central's daily rule with at least one wing selected.
    return {...(rule.id?{id:rule.id}:{}),text:text.value.trim(),active:active.firstChild.checked,
      mode:choice==='wing'?'daily':choice,wings:wings.values(),weekdays:choice==='weekly'?week.values():[],
      date:choice==='date'?day.value:'',startDate:choice==='date'?'':start.value,endDate:choice==='date'?'':end.value};
  }
  function validate(){
    const r=read();
    if(!r.text)return [text,'Escreva o texto da observação.'];
    if(text.value.length>500)return [text,'Use no máximo 500 caracteres.'];
    if(mode.value==='wing'&&!r.wings.length)return [wings.first,'Marque pelo menos uma ala.'];
    if(r.mode==='weekly'&&!r.weekdays.length)return [week.first,'Marque pelo menos um dia da semana.'];
    if(r.mode==='date'&&!dayValid(r.date))return [day,'Informe uma data válida para a observação.'];
    if(r.mode!=='date'){
      if(start.validity.badInput||r.startDate&&!dayValid(r.startDate))return [start,'Confira a data de início.'];
      if(end.validity.badInput||r.endDate&&!dayValid(r.endDate))return [end,'Confira a data de término.'];
      if(r.startDate&&r.endDate&&r.startDate>r.endDate)return [end,'A data final deve ser igual ou posterior à inicial.'];
    }
  }
  const signature=()=>JSON.stringify([read(),text.value,mode.value,day.value,start.value,end.value,week.values()]);
  const original=signature();
  return {box,rule,text,read,validate,dirty:()=>original!==signature()};
}

const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const editable=r=>r?.id&&!r.automatic&&r.editable!==false;
const recurring=r=>editable(r)&&['daily','weekly'].includes(r.mode);
const dayChange=step=>typeof step?.body?.dayExcluded==='boolean';
function scheduled(rule,date,wing){
  return recurring(rule)&&rule.active===true&&(!rule.wings.length||rule.wings.includes(wing))&&
    (!rule.startDate||rule.startDate<=date)&&(!rule.endDate||rule.endDate>=date)&&
    (rule.mode==='daily'||rule.weekdays.includes(new Date(date+'T12:00:00Z').getUTCDay()));
}
const valid=(data,date)=>data?.ok===true&&data.dateIso===date&&hash(data.revision)&&hash(data.fingerprint)&&
  (data.excludedIds===undefined||Array.isArray(data.excludedIds)&&data.excludedIds.every(id=>typeof id==='string'&&id))&&
  [data.rules,data.applicable].every(rows=>Array.isArray(rows)&&rows.every(r=>r&&typeof r.text==='string'&&
    (r.automatic||r.id&&Array.isArray(r.wings)&&Array.isArray(r.weekdays)&&
      (r.mode==='date'?dayValid(r.date):['daily','weekly'].includes(r.mode)))));
const denied=e=>['DENIED','MODULE_DENIED','EXPIRED'].includes(e?.code);
const signature=r=>JSON.stringify([r.text,r.mode,r.wings,r.weekdays,r.date,r.startDate,r.endDate,r.active]);

// Exceptions stay in schedule order. Only the official list assigns numbers.
export function dayNoteRows(source){
  const positions=new Map(source.applicable.map((r,i)=>[r.id,i+1]));
  const excluded=new Set(source.excludedIds);
  return source.rules.filter(r=>positions.has(r.id)||excluded.has(r.id)&&scheduled(r,source.dateIso,source.wing))
    .concat(source.applicable.filter(r=>r.automatic))
    .map(rule=>({rule,position:positions.get(rule.id),selectable:scheduled(rule,source.dateIso,source.wing)}));
}
function dayResult(data,body){
  const excluded=data.excludedIds?.includes(data.savedId)===true;
  const applies=data.applicable.some(r=>r.id===data.savedId);
  const latest=data.rules.find(r=>r.id===data.savedId);
  const matches=excluded===body.dayExcluded&&applies!==excluded&&signature(latest)===signature(body.rule);
  const day=civil(body.dateIso);
  return matches?['Observação salva. '+(excluded?'Retirada somente da escala de ':'Incluída novamente na escala de ')+day+'.','bd-success']:
    ['O envio foi confirmado, mas a programação atual é diferente. Confira a lista de '+day+'.','bd-warning'];
}

// One instance per editor. A roster draft and its undo stack never contain
// the full set of rules. Only use a verified live preview or a Central reply.
export function dailyNotesReader(date,request,now=Date.now){
  let snapshot=null,at=0,pending=null,generation=0;
  function clear(){
    generation++;
    snapshot=pending=null;
  }
  function remember(data){
    if(!valid(data,date))throw Error('Invalid observations');
    const {requestId,savedId,...current}=data;
    snapshot=current;
    at=now();
    return current;
  }
  function preview(sources){
    clear();
    const data=sources?.preview?.observations;
    if(sources?.notesReady===true&&sources.dateIso===date&&valid(data,date)&&
       data.wing===Number(sources.preview.ala))remember(data);
    return snapshot;
  }
  function saved(data){
    clear();
    remember(data);
  }
  function read(force=false){
    if(pending)return pending;
    const age=now()-at;
    if(!force&&snapshot&&age>=0&&age<30000)return Promise.resolve(snapshot);
    snapshot=null;
    const ticket=generation;
    pending=Promise.resolve().then(()=>{
      if(ticket!==generation)throw Error('Obsolete observations');
      return request();
    }).then(data=>{
      if(ticket!==generation)throw Error('Obsolete observations');
      return remember(data);
    }).finally(()=>{if(ticket===generation)pending=null;});
    return pending;
  }
  return {read,preview,saved,clear};
}

// The inline controls and dialog share one pending operation per date. Only
// the matching receipt can settle it, even if the editor is later reopened.
export function dailyNotes(root,ui){
  const {date,current,command,pending,changed,accept,closed,node,div}=ui;
  const win=root.ownerDocument.defaultView;
  const task=()=>pending.get('notes');
  const canEdit=()=>ui.edit()===true;
  let dialog=null,editor=null,sending=false;
  const active=()=>sending||!!dialog?.open;
  const dirty=()=>!!task()||!!editor?.restored||!!editor?.dirty();
  function dispose(){
    const dlg=dialog;
    dialog=editor=null;
    if(dlg?.open)dlg.close();
    dlg?.remove();
  }
  function begin(source,rule,dayExcluded){
    const body={dateIso:date,operationId:crypto.randomUUID(),expectedRevision:source.revision,rule};
    if(typeof dayExcluded==='boolean')body.dayExcluded=dayExcluded;
    const step={body};
    pending.set('notes',step);
    changed();
    return step;
  }
  async function deliver(step,read,live){
    const {body}=step;
    step.resume=false;
    let reply;
    try{
      reply=await command(read?'notes-receipt':'notes-save',body);
      if(!live()||step!==task())return;
      if(reply?.dateIso!==date||reply.operationId!==body.operationId||!hash(reply.requestHash)||
        step.hash&&step.hash!==reply.requestHash)throw Error();
      step.hash=reply.requestHash;
    }catch(e){
      if(!live()||step!==task())return;
      if(denied(e)){dispose();ui.denied();return;}
      if(!read&&!step.uncertain&&['NOT_SENT','INVALID','STALE'].includes(e?.code))return {rejected:e.code};
      step.uncertain=true;
      return {uncertain:true};
    }
    const {data,outcome,error}=reply;
    if(outcome==='not_sent'&&!read&&['VALIDATION','CONFLICT'].includes(error?.code)){
      return {rejected:error.code};
    }
    if(!['committed','unchanged'].includes(outcome)||!valid(data,date)||data.requestId!==body.operationId||
      !data.savedId||body.rule.id&&body.rule.id!==data.savedId||!data.rules.some(r=>r.id===data.savedId)){
      step.uncertain=true;
      step.resume=read&&outcome==='not_sent'&&error?.code==='SCALE_NOTES_NOT_RECORDED';
      return {uncertain:true};
    }
    return {data};
  }
  async function toggle(source,rule,exclude){
    if(!current()||active()||task()||!canEdit()||source.dateIso!==date||
      !scheduled(rule,date,source.wing)||!source.rules.includes(rule)||
      source.applicable.some(r=>r.id===rule.id)!==exclude||
      !exclude&&!source.excludedIds?.includes(rule.id))return;
    sending=true;
    const step=begin(source,rule,exclude);
    const result=await deliver(step,false,current);
    sending=false;
    if(!result||!current()||step!==task())return;
    if(result.uncertain){ui.toggled();return;}
    pending.delete('notes');
    changed();
    if(result.rejected){
      if(['CONFLICT','STALE'].includes(result.rejected))ui.conflict();
      ui.toggled('A alteração não foi aplicada. Confira as observações antes de tentar novamente.','bd-warning');
      return;
    }
    accept(result.data,true);
    ui.toggled(...dayResult(result.data,step.body));
  }
  function open(){
    if(!current()||dialog||sending||!canEdit())return;
    const dlg=node('dialog','bd-dialog bd-notes');
    dialog=dlg;
    const live=()=>current()&&dialog===dlg&&dlg.open&&dlg.isConnected;
    let source=null,all=false,busy='',conflict=false,adding=false;
    const button=(title,fn,style='')=>{
      const b=node('button','bd-action '+style,title);
      b.type='button';
      b.setAttribute('aria-label',title);
      b.onclick=()=>{if(live()&&b.isConnected&&!b.disabled)fn();};
      return b;
    };
    function leave(){
      if(!live()||busy==='save'||dirty()&&!win.confirm(task()?
        'Fechar e manter o envio pendente? Volte a Observações para consultar o resultado.':
        'Descartar as alterações não salvas desta observação?'))return;
      dispose();
      closed();
    }
    function block(){dispose();ui.denied();}
    const title=node('h2','','Observações da escala');
    const subtitle=node('span','bd-note-subtitle','Escala de '+civil(date));
    const close=button('Fechar',leave);
    const dayTab=button('Nesta escala',()=>{all=false;list();status();});
    const allTab=button('Todas as programações',()=>{all=true;list();status();});
    const add=button('Nova observação',()=>start(null),'bd-main bd-note-add');
    const tabs=div('bd-note-tabs',dayTab,allTab);
    tabs.setAttribute('role','group');
    tabs.setAttribute('aria-label','Exibir observações');
    const tools=div('bd-note-tools',tabs,add);
    const area=div('bd-note-area'),compare=div('bd-note-compare');
    const notice=node('p','bd-message');
    notice.setAttribute('role','status');
    const reload=button('Atualizar programações',()=>load(true));
    const back=button('Voltar',()=>{
      if(!dirty()||win.confirm('Descartar as alterações não salvas desta observação?'))finish();
    });
    const save=button('Salvar observação',send,'bd-main');
    const receipt=button('Consultar resultado',()=>submit(task(),true),'bd-main');
    const resume=button('Retomar envio',()=>submit(task(),false));
    const footer=div('bd-note-footer',notice,div('bd-note-buttons',reload,back,resume,receipt,save));
    const caption=div('bd-caption',div('bd-note-heading',title,subtitle),close);
    dlg.setAttribute('aria-label','Observações da escala de '+civil(date));
    dlg.oncancel=event=>{event.preventDefault();leave();};
    dlg.append(div('bn-day bd-note-shell',caption,tools,area,compare,footer));
    root.ownerDocument.body.append(dlg);

    function status(message='',style=''){
      notice.textContent=message;
      notice.className='bd-message '+style;
      notice.hidden=!message;
      const wait=!!task();
      const lock=!!busy||wait;
      close.disabled=busy==='save';
      for(const tab of [dayTab,allTab])tab.disabled=!source||lock;
      tools.hidden=!!editor||dayChange(task())&&!source;
      add.hidden=!canEdit();
      add.disabled=!source||lock||source.rules.length>=(source.maxRules||2000);
      if(!editor)for(const b of area.querySelectorAll('button,input'))b.disabled=lock||!canEdit();
      reload.hidden=wait||!!editor&&!conflict;
      reload.disabled=lock;
      back.hidden=!editor||wait;
      back.disabled=lock;
      save.hidden=!editor||wait;
      save.disabled=lock||!canEdit()||!source||conflict;
      receipt.hidden=!wait;
      resume.hidden=!task()?.resume;
      receipt.disabled=resume.disabled=!!busy||!canEdit();
      if(editor)editor.box.disabled=lock||!canEdit();
      compare.hidden=!compare.childElementCount;
      dlg.setAttribute('aria-busy',String(!!busy));
    }
    function row(rule,position){
      const tags=div('bd-note-tags',node('span','',schedule(rule)));
      if(!all&&position)tags.prepend(node('b','','OBS '+position+'.'));
      if(rule.active===false)tags.append(node('strong','','Desativada'));
      const article=node('article','bd-note-row',div('',tags,node('p','bd-note-text',rule.text)));
      if(canEdit()&&editable(rule)){
        const edit=button(recurring(rule)?'Editar série':'Editar',()=>start(rule));
        if(!all&&scheduled(rule,date,source.wing)){
          const include=node('input','');
          include.type='checkbox';
          include.checked=!!position;
          include.onchange=()=>{
            const exclude=!include.checked;
            if(!live()||!include.isConnected||busy||task()||editor||!canEdit()||exclude!==!!position)return;
            dispatch(rule,exclude);
          };
          const label=node('label','bd-note-choice bd-note-day',include,
            node('span','','Incluir nesta escala',node('small','',civil(date))));
          article.classList.add('bd-note-recurring');
          if(!position){
            article.classList.add('bd-note-excluded');
            tags.prepend(node('strong','','Não será impressa em '+civil(date)));
          }
          article.append(div('bd-note-options',label,edit));
        }else article.append(edit);
      }
      return article;
    }
    function list(focusId){
      dayTab.setAttribute('aria-pressed',String(!all));
      allTab.setAttribute('aria-pressed',String(all));
      const rows=all?source.rules.map(rule=>({rule})):dayNoteRows(source);
      const items=div('bd-note-list');
      area.replaceChildren(items);
      if(!all&&source.applicable.reduce((total,r)=>total+r.text.split('\n').length,0)>20){
        items.append(node('p','bd-message bd-warning','O modelo oficial comporta até 20 linhas de observações. Resuma os textos desta data antes de finalizar.'));
      }
      if(!rows.length)items.append(node('p','bd-muted',all?'Nenhuma programação cadastrada.':'Nenhuma observação para esta escala.'));
      const more=button('Mostrar mais',next);
      let index=0,focus;
      function next(){
        const page=rows.slice(index,index+40);
        for(const {rule,position} of page){
          const article=row(rule,position);
          if(focusId&&rule.id===focusId)focus=article.querySelector('input');
          items.append(article);
        }
        index+=page.length;
        if(index<rows.length)area.append(more);
        else more.remove();
      }
      do{next();}while(focusId&&!focus&&index<rows.length);
      if(focus)focus.focus();
      else dlg.scrollTop=0;
    }
    function start(rule){
      if(!canEdit()||busy||editor)return;
      editor=noteEditor(ui,rule||{text:'',mode:'date',date,wings:[],weekdays:[],active:true});
      title.textContent=recurring(rule)?'Editar série':rule?.id?'Editar observação':'Nova observação';
      adding=!rule?.id;
      area.replaceChildren(editor.box);
      status();
      dlg.scrollTop=0;
      if(!task())editor.text.focus({preventScroll:true});
    }
    function finish(message=''){
      editor=null;
      conflict=false;
      compare.replaceChildren();
      title.textContent='Observações da escala';
      if(source)list();
      else area.replaceChildren();
      status(message,'bd-success');
      (adding&&!add.disabled?add:all?allTab:dayTab).focus({preventScroll:true});
    }
    function refresh(data,saved){
      source=data;
      subtitle.textContent='Escala de '+civil(date)+' · Ala '+data.wing;
      accept(data,saved);
    }
    async function load(force=false){
      if(!live()||busy||task())return;
      busy='read';
      status('Consultando as observações na Central…');
      let data;
      try{
        data=await ui.read(force);
        if(!live())return;
        if(!valid(data,date))throw Error();
      }catch(e){
        if(!live())return;
        if(denied(e)){block();return;}
        busy='';
        ui.conflict?.();
        status('Não foi possível atualizar as observações. Tente novamente.','bd-warning');
        return;
      }
      busy='';
      refresh(data,false);
      if(!editor){conflict=false;list();status();return;}
      // A revision changed elsewhere. Never replace a local edit while
      // checking which version is currently stored in the Central.
      const prior=editor.rule;
      const recent=source.rules.find(r=>r.id===prior.id);
      conflict=!!prior.id&&!editable(recent);
      compare.replaceChildren();
      if(conflict){status('Esta observação não está mais disponível para edição. Seu texto foi preservado.','bd-warning');return;}
      if(recent&&signature(prior)!==signature(recent)){
        compare.append(node('strong','','Versão atual na Central'),node('p','',schedule(recent)+(recent.active?'':' · Desativada')),
          node('p','bd-note-text',recent.text));
        compare.hidden=false;
        status('Confira as duas versões. Ao salvar, a sua edição substituirá a programação atual.','bd-warning');
        compare.scrollIntoView({block:'nearest'});
      }else status('Programações atualizadas. Confira seu texto antes de salvar.');
    }
    function send(){
      if(!live()||busy||task()||!editor||!source||conflict||!canEdit())return;
      const issue=editor.validate();
      if(issue){status(issue[1],'bd-warning');issue[0].focus();return;}
      if(!compare.hidden&&!win.confirm('Substituir a versão atual da Central pela sua edição?'))return;
      dispatch(editor.read());
    }
    function dispatch(rule,dayExcluded){
      void submit(begin(source,rule,dayExcluded),false);
    }
    function uncertain(){
      busy='';
      status(task().resume?'Ainda não há confirmação. Você pode consultar outra vez ou retomar o mesmo envio.':
        'O envio ainda não foi confirmado. Consulte o resultado antes de continuar.','bd-warning');
    }
    function rejected(code){
      const step=task();
      pending.delete('notes');
      changed();
      busy='';
      conflict=!source||['CONFLICT','STALE'].includes(code);
      if(conflict)ui.conflict?.();
      if(dayChange(step)){
        if(conflict){
          source=null;
          area.replaceChildren();
        }else list(step.body.rule.id);
        status(conflict?'Confira a versão atual em “Atualizar programações” antes de alterar este dia.':
          'A alteração de '+civil(date)+' não foi aplicada. Confira a programação e tente novamente.','bd-warning');
        return;
      }
      status(conflict?'Atualize as programações e confira a versão da Central. Seu texto foi mantido.':
        code==='NOT_SENT'?'A solicitação parou antes do envio. Seu texto foi mantido.':
        'A Central não aceitou a observação. Confira o texto e a programação.','bd-warning');
    }
    async function submit(step,read){
      if(!live()||busy||!step||step!==task()||!editor&&!dayChange(step)||!canEdit())return;
      const {body}=step;
      busy='save';
      status(read?'Consultando o resultado do envio…':dayChange(step)?
        'Salvando somente para '+civil(date)+'…':'Salvando a observação na Central…');
      const result=await deliver(step,read,live);
      if(!result||!live()||step!==task())return;
      if(result.rejected){rejected(result.rejected);return;}
      if(result.uncertain){uncertain();return;}
      const {data}=result;
      busy='';
      pending.delete('notes');
      changed();
      refresh(data,true);
      if(dayChange(step)){
        list(data.savedId);
        status(...dayResult(data,body));
        return;
      }
      const latest=data.rules.find(r=>r.id===data.savedId);
      const applies=data.applicable.some(r=>r.id===data.savedId);
      const text=signature(latest)!==signature(body.rule)?'Outra edição foi feita depois. A lista já mostra a versão atual.':
        !latest.active?'Programação desativada.':applies?'Ela aparece nesta escala.':'Ela não se aplica à escala de '+civil(date)+'.';
      finish('Observação salva. '+text);
    }
    dlg.showModal();
    const previous=task();
    if(previous){
      if(!canEdit()||previous.body?.dateIso!==date){block();return;}
      previous.uncertain=true;
      if(dayChange(previous)){
        area.append(div('bd-note-pending',node('strong','',
          (previous.body.dayExcluded?'Retirar da escala de ':'Incluir na escala de ')+civil(date)),
          node('p','bd-note-text',previous.body.rule.text)));
      }else{
        start(previous.body.rule);
        editor.restored=true;
      }
      uncertain();
    }else void load();
  }
  return {open,active,dirty,dispose,toggle,sending:()=>sending};
}
