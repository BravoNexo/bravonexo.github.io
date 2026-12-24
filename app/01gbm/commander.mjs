import { createRetro } from './commander-retro.mjs?v=1.11';
import { createPeopleHistory } from './people-history.mjs?v=1.11';

const block='comandante_guarda';
const sameDuty=(draft,book)=>draft.date===book.date && Date.parse(draft.since)===Date.parse(book.since);

export function createCommander({node,div,civilLabel,localTime,current,command,go,canStart,changed,readDuty,finish}){
  let version=0, waiting=false, receipt=null, notes=null, selection=null, notice=null, history=null;
  let controls=null, focusBook=false;
  const active=()=>current(block);
  const button=(text,cls,fn)=>{
    const el=node('button','cmd-btn '+cls,text);
    el.type='button';el.onclick=fn;return el;
  };
  const message=(text,ok=false)=>{
    const box=node('p','cmd-message'+(ok?' ok':''),text);
    box.setAttribute('role','status');return box;
  };
  const retro=createRetro({node,div,command,current:active,localTime,civilLabel,
    canStart:()=>!receipt && !waiting && canStart(),changed:update,
    go:({message:text})=>{
      notice={text,ok:true};focusBook=true;
      go(block,true,{movement:true});
    }});
  const pending=()=>!!receipt || retro.pending();
  const busy=()=>waiting || retro.busy();
  const unsaved=()=>!!notes || !!selection || !!receipt || retro.unsaved();
  function update(){
    controls?.();
    changed();
  }
  function suspend(){
    version++;
    history?.dispose();history=null;
    retro.suspend();
    controls=null;
  }
  function refresh(team=false) {
    focusBook=true;
    go(team?'service':block,true);
  }
  function feedback(surface,failedView){
    if(notice){
      surface.append(message(notice.text,notice.ok));
      notice=null;
    }
    if(receipt){
      const ref=receipt;
      const check=button('Consultar resultado','plain',()=>{
        if(receipt===ref && active() && !busy())void send(null);
      });
      check.dataset.commanderReceipt='';
      surface.append(div('cmd-pending',message('Aguardando confirmação do Gestão. Confira a tentativa original antes de continuar. Referência '+ref.requestId+'.'),check));
    }
    if(failedView){
      if(retro.pending())retro.render(surface,null);
      if(notes || selection || (retro.unsaved() && !retro.pending())){
        const box=message('Seu rascunho está preservado nesta sessão. Confira a função e atualize o livro.');
        if(!pending())box.append(button('Descartar rascunhos locais','plain',()=>{
          if(busy() || pending() || !active() || !window.confirm('Descartar os rascunhos locais do Comandante? Os registros do Gestão serão preservados.'))return;
          notes=selection=null;retro.dispose();changed();refresh(true);
        }));
        surface.append(box);
      }
    }
  }
  // The receipt carries the original request id. Never retry a write when
  // the connection was lost between dispatch and confirmation.
  async function send(values) {
    if(!active() || busy() || (values ? pending() || !canStart() : !receipt))return;
    if(values)receipt={requestId:crypto.randomUUID(),date:values.date,action:values.action};
    const ref=receipt;
    waiting=true;notice=null;update();
    let result;
    try{
      result=await command(values?'commander-write':'commander-receipt',values?{...values,...ref}:ref);
    }catch(e){
      if(values && ['MODULE_DENIED','NOT_SENT','STALE','INVALID','BUSY'].includes(e.code))
        result={requestId:ref.requestId,state:e.code==='STALE'?'conflict':'rejected'};
    }finally{waiting=false;}
    if(receipt!==ref || !active())return;
    const state=result?.requestId===ref.requestId?result.state:null;
    if(state==='confirmed'){
      if(ref.action==='notes')notes=null;else selection=null;
      notice={text:ref.action==='notes'?'Observações salvas. O serviço continua aberto.':'Oficial de Dia atualizado no Gestão.',ok:true};
      receipt=null;
    }else if(state==='conflict' || state==='rejected'){
      receipt=null;
      notice={text:state==='conflict'?'O serviço mudou. Confira os dados atuais e seu rascunho antes de salvar.':
        'Não foi possível gravar. Confira os dados e sua função. Seu rascunho foi mantido.'};
    }
    changed();
    refresh(state==='confirmed');
  }
  function render(surface,book) {
    suspend();
    const ticket=version;
    const live=()=>ticket===version && active();
    const writable=book.canWrite && !book.until;
    const panel=div('cmd-book');
    surface.append(panel);
    const top=div('cmd-heading',div('cmd-by',node('strong','',book.holder),
      node('span','','Assumiu em '+localTime.format(new Date(book.since)))),
      node('span','cmd-date',civilLabel(book.date)));
    panel.append(top);
    feedback(panel);
    if(focusBook){
      focusBook=false;
      requestAnimationFrame(()=>{if(live() && panel.isConnected)panel.closest('.sb-block')?.scrollIntoView({block:'start'});});
    }
    if(book.until)panel.append(message('Encerramento confirmado para '+localTime.format(new Date(book.until))+'.',true));
    else if(!writable)panel.append(message('Livro disponível somente para consulta.'));
    const info=node('div','cmd-info');
    info.setAttribute('role','status');
    const warn=text=>{info.replaceChildren(message(text));info.scrollIntoView({block:'nearest'});};
    function ready(){
      if(!live() || pending() || busy())return false;
      if(!canStart()){warn('Consulte o envio pendente antes de continuar.');return false;}
      return true;
    }

    const official=div('cmd-officer'), identity=div('cmd-by',node('span','','Oficial de Dia'),
      node('strong','',book.official || (book.officialAvailable?'Ainda não informado':'Consulta indisponível')));
    const officerRow=div('cmd-row',identity);
    official.append(officerRow);
    const choice=()=>selection && sameDuty(selection,book);
    const allowed=!!(writable && book.canSetOfficial && book.officialAvailable);
    const toggle=button(book.official?'Trocar':'Informar','plain',()=>{
      if(!ready())return;
      selection={date:book.date,since:book.since,officer:'',reason:''};
      showChoices();
      select.focus();
    });
    toggle.dataset.commanderOfficial='';
    const form=node('form','cmd-officer-form');
    const select=node('select',''),reason=node('input','');
    select.name='officer';select.required=true;
    reason.name='reason';reason.required=true;reason.minLength=10;reason.maxLength=1000;
    reason.autocomplete='off';reason.placeholder='Pelo menos 10 caracteres';
    const option=(label,value)=>{const item=node('option','',label);item.value=value;select.append(item);};
    option('Selecione o oficial','');
    for(const person of book.officers)option(person.name,person.stamp);
    const saveOfficer=button('Salvar Oficial de Dia','primary');
    saveOfficer.type='submit';saveOfficer.dataset.commanderSaveOfficial='';
    const discardChoice=button('Cancelar','plain',()=>{
      if(!live() || busy() || pending())return;
      selection=null;showChoices();
    });
    const warning=node('p','cmd-muted');
    form.append(node('label','cmd-field','Novo Oficial de Dia',select),
      node('label','cmd-field','Justificativa',reason),warning,
      div('cmd-actions',discardChoice,saveOfficer));
    official.append(form);
    officerRow.append(toggle);
    if(!book.officialAvailable)officerRow.append(button('Consultar','plain',()=>{if(live() && !busy())refresh();}));
    else if(allowed && !book.officers.length)official.append(node('p','cmd-muted','Nenhum oficial disponível para indicação.'));
    function showChoices(){
      toggle.hidden=!!selection || !allowed || !book.officers.length;
      form.hidden=!selection;
      if(selection){
        select.value=choice()?selection.officer:'';
        reason.value=selection.reason;
        warning.textContent=!choice()?'Este rascunho pertence a outro serviço. Cancele a seleção para continuar.':
          !allowed?'A indicação não está disponível. Confira sua função antes de continuar.':
          !select.value && selection.officer?'A lista mudou. Confira e selecione o oficial novamente.':'';
      }
      update();
    }
    select.onchange=()=>{if(choice()){selection.officer=select.value;warning.textContent='';}};
    reason.oninput=()=>{reason.setCustomValidity('');if(choice())selection.reason=reason.value;};
    form.onsubmit=e=>{
      e.preventDefault();
      if(!ready() || !allowed || !choice() || !select.value || !book.officers.some(o=>o.stamp===select.value))return;
      if([...reason.value.trim()].length<10){
        reason.setCustomValidity('Informe uma justificativa de pelo menos 10 caracteres.');reason.reportValidity();return;
      }
      void send({date:book.date,action:'official',stamp:book.stamp,officer:select.value,reason:reason.value.trim()});
    };
    panel.append(official,info);

    const entry=div('cmd-entry');
    const field=node('textarea','');
    field.maxLength=20000;field.rows=5;field.name='commanderNotes';
    field.placeholder='Registre as alterações e observações do serviço.';
    const saved=node('p','cmd-muted'), conflict=div('cmd-conflict');
    const discard=button('Descartar rascunho','plain',()=>{
      if(!live() || pending() || busy() || !window.confirm('Descartar somente o rascunho local das observações?'))return;
      notes=null;field.value=book.notes;update();
    });
    const saveNotes=button('Salvar observações','primary',()=>{
      if(!ready() || !writable || !notes || !sameDuty(notes,book) || notes.base!==book.notes)return;
      if(!field.value.trim()){field.focus();return;}
      void send({date:book.date,action:'notes',stamp:book.stamp,notes:field.value});
    });
    saveNotes.dataset.commanderSaveNotes='';
    entry.append(node('label','cmd-field','Alterações e observações',field),conflict,
      div('cmd-row',saved,div('cmd-actions',discard,saveNotes)));
    field.value=notes?.text??book.notes;
    field.oninput=()=>{
      if(!live() || !writable || pending() || field.readOnly)return;
      notes=field.value===book.notes?null:{date:book.date,since:book.since,base:book.notes,text:field.value};
      update();
    };
    panel.append(entry);
    retro.render(panel,book);

    const moves=node('details','cmd-moves',node('summary','','Movimentações do serviço'));
    const events=div('cmd-events');
    moves.append(events);
    moves.ontoggle=()=>{
      if(!live() || !moves.open || history)return;
      history=createPeopleHistory({node,div,command,current:live,civilLabel,localTime,now:book.now,shift:book});
      events.append(history.element);
    };
    panel.append(moves);

    const exit=button('Encerrar serviço','end',async()=>{
      if(!ready() || unsaved() || !book.canClose || book.until)return;
      waiting=true;update();
      let team;
      try{team=await readDuty();}catch{}finally{waiting=false;}
      if(!live())return;
      update();
      if(!team || !canStart() || unsaved() || !finish(team,book))
        warn('Não foi possível conferir a equipe e as observações. Atualize o livro antes de encerrar.');
    });
    exit.dataset.commanderClose='';
    const note=node('span','cmd-muted');
    const endRow=div('cmd-row cmd-end',note,exit);
    if(book.canClose && !book.until)panel.append(endRow);
    controls=()=>{
      const lock=busy() || pending(), valid=notes && sameDuty(notes,book);
      toggle.disabled=lock;
      select.disabled=reason.disabled=saveOfficer.disabled=lock || !choice() || !allowed;
      discardChoice.disabled=lock;
      discard.disabled=lock;
      discard.hidden=!notes;
      saveNotes.hidden=!writable;
      const mismatch=notes && (!valid || notes.base!==book.notes);
      field.readOnly=lock || !writable || !!mismatch;
      saveNotes.disabled=field.readOnly || !notes || !field.value.trim();
      conflict.replaceChildren();
      if(mismatch){
        conflict.append(message(!valid?'O rascunho pertence a outro serviço. Copie o texto antes de descartá-lo.':
          'O livro foi alterado no Gestão. Seu rascunho está acima. Confira o texto salvo antes de prosseguir.'));
        if(valid){
          conflict.append(node('p','cmd-remote',book.notes||'Sem observações salvas.'));
          if(writable && !lock)conflict.append(button('Revisar meu texto para esta versão','plain',()=>{
            if(!live() || busy() || pending() || !notes)return;
            notes.base=book.notes;
            update();field.focus();
          }));
        }
      }
      saved.textContent=notes && !field.value.trim()?'Informe o texto antes de salvar.':notes?'Rascunho nesta janela':book.savedAt?'Salvo em '+localTime.format(new Date(book.savedAt)):
        book.notes?'Texto salvo no Gestão':'Nenhuma observação salva';
      exit.disabled=lock || unsaved();
      note.textContent=waiting?'Conferindo com o Gestão…':pending()?'Consulte a confirmação pendente.':
        unsaved()?'Salve ou descarte os ajustes antes de encerrar.':'O encerramento exige confirmação.';
    };
    showChoices();
  }
  return {render,feedback,suspend,unsaved,pending,busy,
    initial:()=>command('commander-book',{}),
    dispose(){suspend();retro.dispose();waiting=false;receipt=notes=selection=notice=null;focusBook=false;}};
}
