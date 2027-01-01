import {makeDailyState,refreshDaily,dailyAssignments,dailyGroups,moveDaily,suggestDaily,changeDaily,
  dailyReview,syncDailyPermutas,syncDailyNotes,personRg} from './daily-model.mjs?v=1.22.2';
import {dailyFlow} from './daily-flow.mjs?v=1.18';
import {dailyFiles} from './daily-files.mjs?v=1.35';
import {dailyBoard,dailyIcon} from './daily-board.mjs?v=1.22';
import {dailyDrag} from './daily-drag.mjs?v=1.20';
import {dailyNotes,dailyNotesReader,dayNoteRows} from './daily-notes.mjs?v=1.46';

const records=value=>Array.isArray(value)?value:Array.isArray(value?.records)?value.records:[];
const plain=v=>typeof v==='string'||typeof v==='number'?String(v).trim():'';
const join=(...values)=>values.map(plain).filter(Boolean).join(' · ');
const name=r=>plain(r)||plain(r?.militar||r?.scaleMilitary||r?.military?.displayName||r?.displayName||
  r?.nomeGuerra||r?.name||r?.military||r?.nome)||(r?.rg?'RG '+r.rg:'');
const role=s=>join(s.vehicle,s.role||s.funcao);
const mark=r=>join(r.isRas?'RAS':'',r.isExtraService?'Reforço':'',r.isExpediente24h?'Expediente':'',r.permutaTag);
const match=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();
const assigned=r=>r.situacao==='DISPONÍVEL'&&!!r.militar;
const rasClass=person=>person?.isRas===true && person.militar && (!person.situacao||assigned(person))?' bd-ras':'';
const denied=e=>['DENIED','MODULE_DENIED','EXPIRED'].includes(e?.code);

export function renderDaily(holder,ui){
  const document=holder.ownerDocument,window=document.defaultView;
  const {current,date,command,node,div,pill,back}=ui;
  const day=date.split('-').reverse().join('/'),flow=dailyFlow(ui);
  let item=null,state=null,edit=false,editing=false,dirty=false,busy=false,stale=false,reload=false;
  let files=null;
  function clearFiles(){files?.dispose();files=null;}
  // A marcação pertence ao RG, nunca à vaga nem ao histórico de edição.
  let drivers=new Set();
  function driverList(data){
    return data.precariousRgs===null?null:new Set(data.precariousRgs);
  }
  function militaryLabel(person,text=name(person),tag='strong'){
    const label=node(tag,'',text);
    if(!person?.manualExternal && drivers?.has(personRg(person))){
      label.classList.add('bd-precarious');
      label.title='Condutor precário';
    }
    return label;
  }
  function infoName(person){
    return name(person)?militaryLabel(person,name(person),'span'):null;
  }
  const undo=[],redo=[],folded=new Set(),searches=new Map();
  let measure, lastVacancy='';
  const swaps=ui.swapReview;
  let swapPanel=null,swapSyncNeeded=false;
  const undecided=()=>swaps?.pendingDate()===date;
  const checkSwaps=()=>swapSyncNeeded||undecided();
  const root=div('bn-day');
  holder.replaceChildren(root);
  let notesStale=false,notesQueued=false,readingNotes=false,disposed=false,notesGeneration=0;
  const notePending=()=>ui.pending.has('notes');
  const checkNotes=()=>notePending()||notesStale||notesQueued||readingNotes;
  const reader=dailyNotesReader(date,()=>command('notes',{dateIso:date}));
  // The full program belongs to this editor, never to a saved roster.
  let noteSource=null,noteFeedback=null,noteFocus='';
  function previewNotes(sources){
    noteSource=reader.preview(sources);
    if(!noteSource)notesQueued=true;
  }
  function invalidateNotes(){
    notesGeneration++;
    reader.clear();
  }
  const notes=dailyNotes(root,{
    node,div,date,current,command,read:reader.read,pending:ui.pending,edit:()=>editing&&!stale,
    changed:()=>{noteFeedback=null;invalidateNotes();ui.settled?.();showNotesStatus();},
    toggled:(message,tone)=>{
      if(!current()||disposed)return;
      noteFeedback=message?[message,tone]:null;
      showNotesStatus();
      if(document.activeElement===document.body){
        const box=root.querySelector('.bd-observations');
        const target=[...box?.querySelectorAll('input')||[]].find(c=>c.value===noteFocus&&!c.disabled);
        (target||box?.querySelector('button'))?.focus({preventScroll:true});
      }
      noteFocus='';
      void readQueuedNotes();
    },
    conflict:()=>{invalidateNotes();notesStale=true;showNotesStatus();},
    denied:blocked,
    accept:(snapshot,saved)=>{
      notesGeneration++;
      try{
        syncNotes(snapshot);
        if(saved&&!notesQueued)reader.saved(snapshot);
      }catch{reader.clear();notesStale=true;}
      if(saved){ui.changed();ui.notesChanged?.();}
      showNotesStatus();
    },
    closed:()=>{
      if(!current())return;
      showNotesStatus();
      void readQueuedNotes();
      root.querySelector('.bd-tool-notes')?.focus({preventScroll:true});
    }
  });
  ui.listenNotes?.(queueNotes);

  // An observation is saved independently of a roster edit. Never let a
  // previous distribution restore an old set of observations on undo/redo.
  function syncNotes(snapshot){
    const next=syncDailyNotes(state,snapshot);
    noteSource=snapshot;
    noteFeedback=null;
    // All positions in this history belong to the same day. Keep one
    // immutable projection instead of copying the program for every move.
    const update=s=>({...s,preview:{...s.preview,observations:next.preview.observations}});
    state=next;
    undo.splice(0,undo.length,...undo.map(update));
    redo.splice(0,redo.length,...redo.map(update));
    notesStale=false;
  }
  function showNotesStatus(){
    if(disposed||!current()||!editing||stale)return;
    const warning=root.querySelector('.bd-notes-warning');
    if(!warning)return;
    warning.hidden=!checkNotes();
    warning.textContent=notes.sending()?'Salvando observação de '+day+'…':
      notePending()?'Abra Observações e consulte o resultado do envio antes de finalizar a escala.':
      readingNotes||notesQueued?'Conferindo as observações desta escala…':notesStale?
      'Abra Observações para conferir a programação atual antes de finalizar. Sua distribuição foi mantida.':'';
    const tool=root.querySelector('.bd-tool-notes');
    tool.classList.toggle('bd-pending',notePending()||notesStale);
    tool.disabled=notes.sending();
    root.querySelector('.bd-tool-finish').disabled=checkSwaps()||checkNotes();
    lockRosterTools();
    const box=root.querySelector('.bd-observations');
    if(box)renderNoteLines(box);
  }
  function queueNotes(){
    invalidateNotes();
    notesQueued=true;
    showNotesStatus();
    void readQueuedNotes();
  }
  async function readQueuedNotes(){
    if(!notesQueued||disposed||!current()||busy||readingNotes||notes.active()||notePending()||
      !editing||stale||flow.task())return;
    notesQueued=false;
    readingNotes=true;
    const ticket=++notesGeneration;
    showNotesStatus();
    try{
      const fresh=await reader.read();
      if(disposed||!current()||ticket!==notesGeneration)return;
      // If the dialog joined this read it will accept the same snapshot.
      // If it has already closed, update the day here instead.
      if(notes.active())return;
      if(busy||flow.task())notesQueued=true;
      else if(!notesQueued&&editing&&!stale)syncNotes(fresh);
    }catch(error){
      if(disposed||!current()||ticket!==notesGeneration)return;
      if(denied(error)){blocked();return;}
      reader.clear();
      notesStale=true;
    }finally{
      readingNotes=false;
      showNotesStatus();
      if(notesQueued)void readQueuedNotes();
    }
  }

  function button(label,fn,style=''){
    const b=node('button','bd-action '+style,label);
    b.type='button';
    if(typeof label==='string')b.setAttribute('aria-label',label);
    b.onclick=()=>{if(current()&&!busy&&b.isConnected)fn();};
    return b;
  }
  function notice(message,style=''){
    const text=node('p','bd-message '+style,message);
    text.setAttribute('role','status');
    return text;
  }
  const leave=()=>!busy&&!files?.busy()&&!swaps?.blocked()&&!notes.active()&&(!dirty||!!flow.task()||window.confirm('Sair de '+day+' e descartar os ajustes não salvos?'));
  function toCalendar(){if(current() && leave())back(reload);}
  function home(){return button('Voltar ao calendário',toCalendar,'bn-extra-home');}
  const title=()=>div('bn-extra-top',home(),node('strong','',day));
  const scroll=()=>{if(current())root.scrollIntoView({block:'start'});};
  function blocked(){
    clearFiles();
    clearSwapPanel();
    drivers=new Set();
    measure?.disconnect();
    notes.dispose();
    item=state=null;
    dirty=edit=editing=false;
    undo.length=redo.length=0;
    ui.denied();
  }
  function waiting(message){
    const task=flow.task();
    const stage={draft:'Gravação do rascunho',build:'Montagem oficial',link:'Confirmação final'}[task.phase];
    root.replaceChildren(title(),node('section','bd-box',node('h2','',stage),
      notice(message||'Há uma solicitação para esta data. Confira o resultado antes de editar a escala.','bd-warning'),
      button('Conferir envio',()=>save('check'),'bd-main')));
    if(task.canResume)root.lastChild.append(button('Retomar confirmação',()=>save('resume')));
    scroll();
  }
  async function run(message,fn){
    if(!current()||busy||swaps?.blocked()||notes.sending())return;
    clearFiles();
    clearSwapPanel();
    measure?.disconnect();
    busy=true;
    try{
      root.replaceChildren(title(),notice(message,'bd-loading'));
      root.setAttribute('aria-busy','true');
      scroll();
      await fn();
    }catch(error){
      if(!current())return;
      if(denied(error))blocked();
      else if(flow.task())waiting();
      else if(state)draw('Não foi possível concluir. Sua distribuição foi preservada.','bd-warning');
      else root.replaceChildren(title(),notice('Não foi possível conferir a escala de '+day+'. Nenhuma alteração foi enviada.','bd-warning'),
        button('Tentar novamente',load));
    }finally{
      busy=false;
      root.removeAttribute('aria-busy');
      void readQueuedNotes();
    }
  }
  function load(){
    if(flow.task()){waiting();return;}
    if(!leave())return;
    return run('Conferindo a escala de '+day+' na Central…',async()=>{
      invalidateNotes();
      noteSource=noteFeedback=null;
      notesQueued=false;
      const data=await command('read',{dateIso:date});
      if(!current())return;
      if(data.dateIso!==date||typeof data.edit!=='boolean'||data.item?.dateIso&&data.item.dateIso!==date)throw Error();
      const saved=data.item;
      let next=saved?.state;
      let directory=data;
      if(!saved&&data.edit){
        root.lastChild.textContent='Conferindo a ala, os oficiais, o RAS e as permutas…';
        const sources=await command('prepare',{dateIso:date});
        if(!current())return;
        next=makeDailyState(date,sources);
        directory=sources;
        if(!notesQueued&&!notePending())previewNotes(sources);
      }
      if(saved?.legacy){
        // Historic compositions have no reversible draft. Never replace one
        // with a freshly generated distribution for that day.
        const c=saved.composition;
        next={dateIso:date,preview:{ala:c.wing},draft:{funcoes:c.assignments,disponiveis:[],guardSuggestion:c.guardSuggestion}};
      }
      if(!next){
        if(saved)throw Error();
        item=state=null;
        dirty=editing=edit=false;
        undo.length=redo.length=0;
        root.replaceChildren(title(),notice('Ainda não há escala salva para esta data.'));
        return;
      }
      if(next.dateIso!==date)throw Error();
      drivers=data.edit?driverList(directory):new Set();
      item=saved;
      state=next;
      edit=data.edit&&!saved?.legacy;
      editing=edit&&saved?.status!=='finalized';
      dirty=stale=swapSyncNeeded=false;
      notesStale=false;
      if(editing&&saved)notesQueued=true;
      undo.length=redo.length=0;
      // Saved drafts can predate requests or decisions made elsewhere.
      if(swaps&&editing&&saved){
        try{
          const response=await command('swap-source',{dateIso:date});
          if(!current())return;
          syncSwaps(response);
        }catch(error){
          if(!current())return;
          if(denied(error))throw error;
          swapSyncNeeded=true;
        }
      }
      draw(saved?.legacy?'Escala histórica disponível para consulta.':
        editing&&item?'Rascunho da Central. Use Atualizar dados do dia para conferir as mudanças sem refazer a distribuição.':'');
    });
  }
  async function save(mode){
    if(!flow.task()&&(!editing||stale||notes.active()||mode==='finish'&&(checkSwaps()||checkNotes())))return;
    return run(mode==='finish'?'Salvando o rascunho e conferindo a escala oficial…':
      mode==='save'?'Salvando o rascunho…':'Conferindo a solicitação da escala…',async()=>{
      const result=await flow.run(mode,state,item);
      if(!current()||!result)return;
      reload=true;
      ui.settled?.(result.saved&&!result.stale?result.item?.status:null);
      if(result.pending){waiting(result.message);return;}
      item=result.item;
      state=result.state;
      dirty=!result.saved;
      stale=!!result.stale;
      edit=true;
      editing=item?.status!=='finalized'||dirty;
      if(stale||!editing)invalidateNotes();
      if(item?.status==='finalized'&&!dirty)undo.length=redo.length=0;
      draw(result.message,stale||dirty||mode==='finish'&&editing?'bd-warning':'bd-success');
      if(result.output==='failed')root.prepend(notice('A escala foi finalizada, mas a saída para a planilha precisa de conferência na Central.','bd-warning'));
      if(result.alerts?.length)root.prepend(section('receipt','Avisos da Central',div('bd-alerts',...result.alerts.map(t=>node('p','',t)))));
    });
  }

  function dialog(label){
    const dlg=node('dialog','bd-dialog');
    const close=()=>{dlg.close();dlg.remove();};
    const msg=notice('','bd-warning');
    msg.hidden=true;
    const body=div('bd-body');
    dlg.setAttribute('aria-label',label);
    const cancel=button('Fechar',close);
    dlg.append(div('bd-caption',node('h2','',label),cancel),msg,body);
    dlg.onclose=()=>dlg.remove();
    root.append(dlg);
    dlg.showModal();
    return {body,close,error:text=>{msg.hidden=false;msg.textContent=text;dlg.scrollTop=0;}};
  }
  // A Central decision is independent of local edits. Update all snapshots
  // atomically so undo/redo can change the roster but never undo a decision.
  function syncSwaps(response){
    const update=snapshot=>syncDailyPermutas(snapshot,response);
    const next=update(state),past=undo.map(update),future=redo.map(update);
    state=next;
    undo.splice(0,undo.length,...past);
    redo.splice(0,redo.length,...future);
    swapSyncNeeded=false;
  }
  function clearSwapPanel(){
    if(!swapPanel)return;
    swapPanel=null;
    swaps.suspend();
  }
  function canApplySwaps(){
    return state.sources.permutas.some(r=>r.statusKey==='authorized' && r.participantsEligible===true &&
      !r.hasFormerParticipant && !state.draft.appliedPermutaKeys?.[r.requestKey]);
  }
  function lockRosterTools(){
    const writing=notes.sending()||!!swaps?.blocked();
    for(const key of ['save','refresh','guard','advanced'])root.querySelector('.bd-tool-'+key).disabled=writing;
  }
  function swapStatus(){
    if(!swapPanel?.isConnected||!current()||!editing||stale)return;
    const waiting=checkSwaps(),rows=state.sources.permutas;
    const n=rows.filter(r=>r.statusKey==='pending').length;
    const writing=swaps.blocked();
    const count=writing?'Enviando…':waiting?'Conferir':n+' '+(n===1?'pendente':'pendentes');
    const jump=root.querySelector('.bd-open-swaps');
    jump.classList.toggle('bd-pending',Boolean(n||waiting));
    jump.classList.toggle('bd-unreviewed',n>0&&!waiting);
    jump.querySelector('.bd-swap-count').textContent=count;
    jump.title='Permutas · '+count;
    jump.setAttribute('aria-label',jump.title);
    root.querySelector('.bd-tool-apply').disabled=waiting||!canApplySwaps();
    root.querySelector('.bd-tool-finish').disabled=waiting||checkNotes();
    lockRosterTools();
  }
  function showSwapPanel(){
    if(swapPanel){root.append(swapPanel);swapStatus();return;}
    const panel=node('section','bd-swaps');
    panel.setAttribute('aria-label','Permutas de '+day);
    panel.tabIndex=-1;
    swapPanel=panel;
    root.append(panel);
    swapStatus();
    const visible=()=>!disposed&&current()&&swapPanel===panel&&panel.isConnected;
    swaps.renderDay(panel,{
      dateIso:date,edit:ui.editSwaps===true,current:visible,command,
      status:swapStatus,collapsed:folded.has('day-swaps'),
      expanded:open=>{if(open)folded.delete('day-swaps');else folded.add('day-swaps');},
      pendingCount:state.sources.permutas.filter(r=>r.statusKey==='pending').length,
      needsRefresh:()=>{swapSyncNeeded=true;swapStatus();},
      load:async()=>{
        // Only the public scale projection may enter a draft. Keep reasons,
        // administrative actions and receipts inside the review panel.
        const data=await command('swap-review',{dateIso:date});
        if(!visible())return;
        if(data?.dateIso!==date || !Array.isArray(data.records) ||
          data.records.some(r=>r.serviceIso!==date))throw Error();
        const same=(source)=>{
          const entries=new Map(source.map(r=>[r.requestId,r]));
          return source.length===data.records.length && data.records.every(r=>{
            const s=entries.get(r.requestId);
            return s && s.rgIn===r.rgIn && s.rgOut===r.rgOut && s.statusKey===r.statusKey &&
              (!r.decisionRevision || !s.decisionRevision || s.decisionRevision===r.decisionRevision);
          });
        };
        if(swapSyncNeeded || !same(state.sources.permutas)){
          swapSyncNeeded=true;
          swapStatus();
          try{
            const response=await command('swap-source',{dateIso:date});
            if(!visible())return;
            if(!same(response.records))throw Error();
            syncSwaps(response);
            // Keep the board, current dialogs, scroll position and local edits.
            const checks=root.querySelector('.bd-checks');
            checks.querySelector('.bd-review')?.remove();
            warningsForDay(checks);
            checks.querySelector('.bd-info-panel')?.replaceWith(info());
          }catch(error){
            if(denied(error))throw error;
            return {...data,syncFailed:true};
          }
        }
        return data;
      }
    });
  }
  function history(from,to){
    to.push(state);
    state=from.pop();
    dirty=true;
    draw();
  }
  function apply(fn,popup){
    if(!editing||stale||flow.task())return;
    try{
      const next=fn();
      popup?.close();
      undo.push(state);
      if(undo.length>15)undo.shift();
      redo.length=0;
      state=next;
      dirty=true;
      draw();
    }catch(error){
      const message=error?.name==='Error'?error.message:'Confira a distribuição antes de continuar.';
      if(popup)popup.error(message);
      else{draw(message,'bd-warning');scroll();}
    }
  }
  function review(){
    const {blockers,warnings}=dailyReview(state);
    const reviewedSwaps=state.sources.permutas;
    const reviewedNotes=state.preview.observations?.fingerprint;
    const prompt=dialog('Finalizar escala de '+day+'?');
    prompt.body.append(node('p','','A Central vai salvar e conferir a distribuição. Após a confirmação, você poderá gerar e baixar o PDF e arquivar a cópia no Drive nesta janela.'));
    if(blockers.length)prompt.body.append(notice('Resolva os impedimentos antes de finalizar.','bd-warning'));
    for(const text of [...blockers,...warnings])prompt.body.append(notice(text,'bd-warning'));
    if(!blockers.length)prompt.body.append(button('Confirmar finalização',()=>{
      prompt.close();
      if(checkSwaps()||reviewedSwaps!==state.sources.permutas){
        draw('Confira as permutas atualizadas antes de finalizar. Sua distribuição foi mantida.','bd-warning');
        return;
      }
      if(checkNotes()||reviewedNotes!==state.preview.observations?.fingerprint){
        draw('As observações foram atualizadas ou aguardam conferência. Revise o texto do dia antes de finalizar.','bd-warning');
        return;
      }
      void save('finish');
    },'bd-main'));
  }
  function sources(){
    return run('Conferindo fontes do dia…',async()=>{
      // If the new preview fails, a superseded background check must not
      // leave the old draft ready for finalization without a fresh check.
      if(readingNotes)notesStale=true;
      invalidateNotes();
      const fresh=await command('prepare',{dateIso:date});
      if(!current())return;
      apply(()=>{
        const next=refreshDaily(state,fresh);
        if(swaps)syncSwaps(fresh.permutas);
        if(next.preview.observations?.rules){notesGeneration++;syncNotes(next.preview.observations);}
        if(!notesQueued&&!notePending())previewNotes(fresh);
        drivers=driverList(fresh);
        return next;
      });
    });
  }
  function guard(advanced){
    let assignments;
    try{assignments=dailyAssignments(state);}
    catch{draw('Confira as funções da guarda e atualize os dados do dia antes de pedir a sugestão.','bd-warning');scroll();return;}
    return run('Consultando a sugestão da Guarda…',async()=>{
      const result=await command(advanced?'guard-advanced':'guard',{dateIso:date,assignments});
      if(!current())return;
      if(!result.ok){
        draw(result.error?.message||result.bloqueios?.[0]||result.mensagem||'Não foi possível sugerir a guarda.','bd-warning');
        return;
      }
      let next;
      try{next=suggestDaily(state,result);}
      catch(error){draw(error.name==='Error'?error.message:'A sugestão de guarda está incompleta.','bd-warning');return;}
      draw();
      const prompt=dialog(advanced?'Sugestão avançada':'Sugestão de guarda');
      for(const slot of dailyGroups(next).flatMap(g=>g.slots).filter(s=>s.inicio||s.destino==='I35')){
        prompt.body.append(div('bd-line'+rasClass(slot),node('small','',role(slot)),militaryLabel(slot.militar?slot:null,slot.militar||'Vago')));
        if(slot.restWarning)prompt.body.append(notice(slot.restWarning,'bd-warning'));
      }
      for(const warning of [...(result.avisos||[]),...(result.pendencias||[])])prompt.body.append(notice(warning,'bd-warning'));
      prompt.body.append(button('Aplicar sugestão',()=>apply(()=>next,prompt),'bd-main'));
    });
  }
  function input(label,css=''){
    const field=node('input',css);
    field.type='search';
    field.placeholder=label;
    field.setAttribute('aria-label',label);
    field.autocomplete='off';
    field.maxLength=100;
    return field;
  }
  function searchable(key,placeholder,items,make){
    const box=div('bd-options'),field=input(placeholder);
    field.value=searches.get(key)||'';
    function update(){
      const q=match(field.value);
      searches.set(key,field.value);
      const found=items.filter(it=>match(it.text).includes(q));
      box.replaceChildren(...found.map(make));
      if(!found.length)box.append(node('p','bd-muted',q?'Nenhum resultado.':'Nenhum militar disponível.'));
    }
    field.oninput=update;
    update();
    return div('bd-list',field,box);
  }
  function vacant(prompt,slot){
    const box=node('details','bd-support',node('summary','','Buscar apoio por RG'));
    const field=input('RG do apoio');
    field.type='text';
    field.inputMode='numeric';
    field.maxLength=12;
    const extra=div('bd-list'),rank=input('Posto ou graduação'),warName=input('Nome de guerra');
    rank.maxLength=40;
    const check=button('Conferir RG',async()=>{
      const candidate={dateIso:date,destination:slot.destino,rg:field.value.trim(),manualOverride:true};
      if(!/^\d{3,12}$/.test(candidate.rg)){prompt.error('Informe o RG com números.');return;}
      if(extra.contains(rank))Object.assign(candidate,{manualExternal:true,rank:rank.value.trim().toUpperCase(),warName:warName.value.trim().toUpperCase()});
      if(candidate.manualExternal&&(!candidate.rank||!candidate.warName)){prompt.error('Informe a graduação e o nome de guerra.');return;}
      check.disabled=true;
      try{
        const result=await command('vacancy',{candidate});
        if(!current()||!check.isConnected||field.value.trim()!==candidate.rg)return;
        if(!result.ok){prompt.error(result.error?.message||'Não foi possível conferir o apoio.');return;}
        if(result.requiresManual){
          extra.replaceChildren(node('p','','Militar externo. Confira a identificação.'),rank,warName);
          check.textContent='Conferir identificação';
          check.setAttribute('aria-label',check.textContent);
        }else{
          extra.replaceChildren(...(result.occupant.manualWarnings||[]).map(text=>notice(text,'bd-warning')),
            button('Incluir '+name(result.occupant),()=>apply(()=>changeDaily(state,{action:'vacancy',
              destination:slot.destino,result,rg:candidate.rg}),prompt),'bd-main'));
        }
      }catch(e){if(current()&&check.isConnected){if(denied(e))blocked();else prompt.error('A consulta do apoio falhou.');}}
      finally{check.disabled=false;}
    });
    field.oninput=()=>{extra.replaceChildren();check.textContent='Conferir RG';check.setAttribute('aria-label',check.textContent);};
    box.append(field,extra,check);
    return box;
  }
  function options(){
    return state.draft.disponiveis.filter(p=>assigned(p)&&p.rg)
      .map(p=>({person:p,from:'rg:'+p.rg,text:join(p.militar,p.rg,mark(p))}));
  }
  function peopleRow(p,sub,fn,occupant){
    const label=typeof p==='string'?node('strong','',p):militaryLabel(p);
    const b=button(label,fn,'bd-person'+rasClass(occupant??p));
    if(label.title)b.setAttribute('aria-description',label.title);
    if(sub)b.append(militaryLabel(occupant,sub,'small'));
    return b;
  }
  function choose(slot,slots){
    const prompt=dialog(role(slot));
    if(assigned(slot)){
      prompt.body.append(div('bd-row'+rasClass(slot),militaryLabel(slot),button('Deixar vago',
        ()=>apply(()=>moveDaily(state,slot.destino,''),prompt),'bd-red')));
    }
    for(const [destination,label,action] of [['I37','Usar condutor mais moderno','auto-fogo'],['AA36','Usar o mais antigo','auto-motoristas']]){
      if(slot.destino===destination)prompt.body.append(button(label,()=>apply(()=>changeDaily(state,{action}),prompt)));
    }
    const choices=options();
    for(const p of slots.filter(p=>assigned(p)&&p.destino!==slot.destino)){
      choices.push({person:p,from:p.destino,text:join(p.militar,p.rg,role(p))});
    }
    searches.delete('candidate');
    prompt.body.append(vacant(prompt,slot),node('h3','','Disponíveis e escalados'),
      node('p','bd-muted','Escolha um militar disponível ou selecione outra função para trocar os ocupantes.'),
      searchable('candidate','Nome ou RG',choices,({person,from})=>peopleRow(person,
        join(person.destino?role(person):'Disponível',mark(person),person.rg?'RG '+person.rg:''),
        ()=>apply(()=>moveDaily(state,from,slot.destino),prompt))));
  }
  function allocate(p,slots){
    const prompt=dialog(name(p.person));
    searches.delete('target');
    prompt.body.append(node('p','bd-muted','Selecione a função que o militar vai assumir.'),
      searchable('target','Viatura ou função',slots.map(slot=>({slot,text:role(slot)})),({slot})=>
        peopleRow(role(slot),slot.militar||'Vago',()=>apply(()=>moveDaily(state,p.from,slot.destino),prompt),slot.militar?slot:null)));
  }
  function section(key,label,contents,startClosed=false){
    const summary=node('summary','',label);
    const block=node('details','bd-section',summary,contents);
    block.open=folded.has(key)?!startClosed:startClosed===false;
    block.ontoggle=()=>{
      if(block.isConnected){if(block.open===startClosed)folded.add(key);else folded.delete(key);}
    };
    return block;
  }
  function renderNoteLines(box){
    const data=state.preview.observations;
    const printed=records(data?.applicable||data);
    const editingDay=editing&&!stale;
    const source=editingDay&&noteSource&&noteSource.wing===Number(state.preview.ala)&&
      noteSource.revision===data?.revision&&noteSource.fingerprint===data?.fingerprint?noteSource:null;
    const rows=source?dayNoteRows(source):printed.map((r,i)=>({
      rule:{text:plain(r?.text||r?.texto||r),automatic:r?.automatic},position:i+1
    }));
    const waiting=editingDay&&checkNotes();
    box.setAttribute('aria-busy',String(notes.sending()||readingNotes));
    box.replaceChildren();
    if(rows.some(r=>r.selectable)){
      box.append(node('p','bd-notes-guide','Desmarque para retirar só de '+day+'. A alteração é salva na hora.'));
    }
    if(!rows.length&&!waiting)box.append(node('p','bd-notes-guide','Nenhuma observação para esta escala.'));
    for(const {rule,position,selectable} of rows){
      const line=node('span',position?'bd-observation':'bd-omitted-text',
        (position?'OBS '+position+'. ':'')+rule.text);
      if(!selectable){
        const row=div('bd-note-fixed',line);
        if(editingDay)row.append(node('small','',rule.automatic?'Automática':'Data única'));
        box.append(row);
        continue;
      }
      const check=node('input','');
      check.type='checkbox';
      check.value=rule.id;
      check.checked=!!position;
      check.disabled=waiting;
      check.setAttribute('aria-label','Incluir nesta escala de '+day+' · '+rule.text);
      check.onchange=()=>{
        const exclude=!check.checked;
        check.checked=!!position;
        if(!current()||disposed||!editing||stale||busy||notes.active()||flow.task()||checkNotes()||
          !check.isConnected||source!==noteSource||exclude!==!!position)return;
        noteFocus=rule.id;
        void notes.toggle(source,rule,exclude);
      };
      const row=node('label','bd-note-toggle',check,line);
      if(!position){
        row.classList.add('bd-note-omitted');
        row.append(node('small','','Fora desta escala'));
      }
      box.append(row);
    }
    if(printed.reduce((sum,r)=>sum+(r?.text||'').split('\n').length,0)>20)
      box.append(notice('O modelo oficial comporta até 20 linhas de observações. Resuma os textos antes de finalizar.','bd-warning'));
    if(waiting){
      const resolve=notes.sending()?null:notePending()?'Conferir envio da observação':notesStale?'Atualizar observações':null;
      const text=notes.sending()?'Salvando somente para '+day+'…':notePending()?
        'Envio sem confirmação. Confira o resultado antes de continuar.':notesStale?
        'A programação precisa ser conferida.':'Conferindo as observações…';
      const status=notice(text,resolve?'bd-warning':'');
      if(resolve)status.append(button(resolve,notes.open));
      box.append(status);
    }else if(editingDay&&noteFeedback)box.append(notice(...noteFeedback));
  }
  function noteSection(){
    const lines=div('bd-observations');
    renderNoteLines(lines);
    const block=section('observations','Observações',lines);
    block.dataset.group='observations';
    return block;
  }
  function info(){
    const {preview:p,sources:s,draft}=state;
    const box=div('bd-info');
    const field=(title,rows)=>{
      const list=rows.filter(Boolean);
      const heading=node('h4','',title+' ('+list.length+')');
      if(title==='RAS'){
        heading.dataset.ras='';
        heading.tabIndex=-1;
      }
      box.append(heading);
      for(const text of list)box.append(node('p',title==='RAS'?'bd-ras':'',text));
    };
    const entry=(person,...fields)=>{
      const label=infoName(person),details=join(...fields);
      return label&&details?node('span','',label,' · ',details):label||details;
    };
    field('Expediente 24h',records(p.expediente24h).map(r=>entry(r,r.sector,r.available===false?'Indisponível':'')));
    field('Serviços Extras',records(p.extraServices).map(r=>entry(r,r.originObm,r.available===false?'Indisponível':'')));
    field('RAS',s.ras.map(r=>entry(r,r.serviceUnit,r.location,r.role,r.status)));
    field('Permutas',s.permutas.map(r=>{
      const status=draft.appliedPermutaKeys?.[r.requestKey]?'Aplicada':r.statusLabel||r.status;
      return node('span','',militaryLabel({rg:r.rgIn},r.militaryIn||r.rgIn,'span'),' no lugar de ',
        militaryLabel({rg:r.rgOut},r.militaryOut||r.rgOut,'span'),status?' · '+status:'');
    }));
    const start=box.childElementCount;
    field('Afastados',records(p.afastados).map(infoName));
    for(const entry of [...box.children].slice(start))entry.classList.add('bd-away-mobile');
    field('Cedidos e apoios',records(p.cedidosApoio).map(infoName));
    const sources=section('sources','Dados do dia',box,true);
    sources.classList.add('bd-info-panel');
    return sources;
  }
  function availableList(available,slots,drag,prompt){
    return searchable(prompt?'picker':'available','Buscar por nome ou RG',available,p=>{
      const row=peopleRow(p.person,join(mark(p.person),'RG '+p.person.rg),()=>{
        prompt?.close();
        allocate(p,slots);
      });
      drag?.source(row,p.from);
      return row;
    });
  }
  function tools(available,slots){
    const bar=div('bd-actions'),extra=div('bd-secondary');
    const add=(holder,label,icon,fn,disabled=false)=>{
      const b=button(label,fn,'bd-tool-'+icon);
      b.title=label;
      b.replaceChildren(dailyIcon(icon),node('span','bd-label',label));
      b.disabled=disabled;
      holder.append(b);
      return b;
    };
    add(bar,'Desfazer','undo',()=>history(undo,redo),!undo.length);
    add(bar,'Refazer','redo',()=>history(redo,undo),!redo.length);
    const picker=add(bar,'Disponíveis','people',()=>{
      searches.delete('picker');
      const prompt=dialog('Militares disponíveis ('+available.length+')');
      prompt.body.append(availableList(available,slots,null,prompt));
    });
    picker.classList.add('bd-open-pool');
    picker.setAttribute('aria-haspopup','dialog');
    picker.setAttribute('aria-label','Militares disponíveis · '+available.length);
    picker.append(node('span','bd-swap-count',String(available.length)));
    if(swaps){
      const open=add(bar,'Permutas','swaps',()=>{
        swaps.expandDay();
        swapPanel?.focus({preventScroll:true});
        swapPanel?.scrollIntoView({block:'start'});
      });
      open.classList.add('bd-open-swaps');
      open.append(node('span','bd-swap-count'));
    }
    add(extra,'Atualizar dados do dia','refresh',sources);
    add(extra,'Aplicar permutas','apply',()=>apply(()=>changeDaily(state,{action:'permutas'})),checkSwaps()||!canApplySwaps());
    add(extra,'Sugerir guarda','guard',()=>guard(false));
    add(extra,'Guarda avançada','advanced',()=>guard(true));
    const openNotes=add(extra,'Observações','notes',notes.open);
    openNotes.setAttribute('aria-haspopup','dialog');
    const saveBar=div('bd-save');
    add(saveBar,'Salvar rascunho','save',()=>save('save'));
    add(saveBar,'Finalizar escala','finish',review,checkSwaps()||checkNotes()).classList.add('bd-main');
    const ribbon=div('bd-ribbon',bar,extra,saveBar);
    ribbon.setAttribute('role','group');
    ribbon.setAttribute('aria-label','Ações da escala de '+day);
    return ribbon;
  }
  function reveal(element){
    if(!element)return;
    for(let parent=element.parentElement;parent&&parent!==root;parent=parent.parentElement){
      if(parent.tagName==='DETAILS')parent.open=true;
    }
    element.focus({preventScroll:true});
    element.scrollIntoView({block:'center'});
  }
  function shortcuts(groups,slots,active){
    const stats=div('bd-stats');
    if(active){
      const empty=slots.filter(s=>s.required);
      const label=empty.length===1?'Vaga obrigatória':'Vagas obrigatórias';
      const missing=button(label,()=>{
        const rows=[...root.querySelectorAll('.bd-slot.bd-missing')];
        const next=(rows.findIndex(r=>r.dataset.dest===lastVacancy)+1)%rows.length;
        if(rows[next]){
          lastVacancy=rows[next].dataset.dest;
          reveal(rows[next]);
        }
      },empty.length?'bd-missing':'');
      missing.disabled=!empty.length;
      missing.prepend(node('strong','',String(empty.length)));
      missing.setAttribute('aria-label',empty.length+' '+label.toLowerCase()+(empty.length?'. Ir para a próxima vaga':''));
      if(empty.length)missing.title='Ir para a próxima vaga obrigatória';
      const ras=button('RAS',()=>reveal(root.querySelector('.bd-info h4[data-ras]')));
      if(state.sources.ras.length)ras.classList.add('bd-ras');
      ras.prepend(node('strong','',String(state.sources.ras.length)));
      ras.setAttribute('aria-label','Ver RAS do dia · '+state.sources.ras.length);
      stats.append(missing,ras);
    }
    const jump=node('select','bd-jump',node('option','','Ir para…'));
    jump.firstChild.value='';
    jump.setAttribute('aria-label','Ir para seção da escala');
    const links=[...groups];
    if(edit&&!stale){
      const i=links.findIndex(g=>g.key==='internal');
      links.splice(i<0?links.length:i+1,0,{key:'observations',title:'Observações'});
    }
    for(const group of links){
      const option=node('option','',group.title);
      option.value=group.key;
      jump.append(option);
    }
    jump.onchange=()=>{
      const block=[...root.querySelectorAll('[data-group]')].find(el=>el.dataset.group===jump.value||el.dataset.link===jump.value);
      if(!block)return;
      block.open=true;
      reveal(block.firstChild);
      jump.value='';
    };
    if(groups.length)stats.append(jump);
    return stats;
  }

  function warningsForDay(checks){
    const {blockers,warnings}=dailyReview(state),all=[...blockers,...warnings];
    if(!all.length)return;
    const block=section('warnings','Conferir antes de finalizar ('+all.length+')',
      div('bd-alerts',...all.map(t=>node('p','',t))),true);
    block.classList.add('bd-review');
    checks.prepend(block);
  }
  function draw(message='',tone=''){
    clearFiles();
    measure?.disconnect();
    const poolScroll=root.querySelector('.bd-pool .bd-options')?.scrollTop||0;
    const groups=dailyGroups(state),slots=groups.flatMap(g=>g.slots);
    const available=options();
    const active=editing&&!stale;
    const status=dirty?'Alterações locais':item?.status==='finalized'?'Finalizada':item?'Rascunho':'Prévia';
    const head=div('bn-extra-top',home(),pill(edit?status:status+' · Consulta','blue'));
    const titleBar=div('bd-date',node('h2','','Escala de '+day),pill('Ala '+(state.preview.ala||'—'),'blue'));
    root.replaceChildren(div('bd-heading',head,titleBar));
    if(message)root.append(notice(message,tone));
    if(!drivers)root.append(notice('Não foi possível conferir os condutores precários. A escala está sem esse destaque.','bd-warning'));
    if(stale)root.append(button('Conferir versão da Central',load));
    if(item?.status==='finalized'&&!editing&&!stale&&edit){
      const finalItem=item;
      files=dailyFiles({document,item,date,wing:state.preview.ala,command,archives:ui.archives,
        current:()=>current()&&!disposed&&item===finalItem&&!editing&&!stale,
        denied:blocked,
        stale:()=>{
          stale=true;
          draw('A versão finalizada mudou. Confira a versão da Central antes de gerar ou arquivar arquivos.','bd-warning');
        },
        changed:complete=>{
          reload=true;
          ui.changed();
          if(complete)ui.settled?.('archived');
        },
        edit:()=>{
          if(window.confirm('Ao salvar uma edição, a escala de '+day+' voltará a rascunho. Continuar?')){editing=true;draw();queueNotes();}
        }});
      root.append(files.root);
    }
    const checks=div('bd-checks');
    if(active){
      root.append(tools(available,slots),notice('','bd-warning bd-notes-warning'));
      showNotesStatus();
      if(swaps)showSwapPanel();
      warningsForDay(checks);
    }
    checks.append(shortcuts(groups,slots,active));
    if(edit&&!stale)checks.append(info());
    root.append(checks);
    const frame=div('bd-grid');
    // Adopt the board into its destination before binding gestures to its viewport.
    root.append(frame);
    const drag=active?dailyDrag(frame,(from,to)=>{
      if(!current()||busy||!frame.isConnected||root.querySelector('dialog[open]'))return;
      apply(()=>moveDaily(state,from,to));
    }):null;
    if(active){
      const list=availableList(available,slots,drag);
      const aside=section('available','Militares disponíveis ('+available.length+')',list);
      aside.classList.add('bd-pool');
      list.prepend(node('p','bd-drag-hint','Arraste até uma função ou clique no militar. Para retirá-lo, arraste de volta para cá.'));
      drag.target(aside,'');
      frame.append(aside);
    }
    function slotRow(slot,guardTime){
      const person=slot.required?'Vaga obrigatória':slot.militar||'Vago';
      const text=div('bd-description');
      if(!guardTime)text.append(node('span','',slot.role||slot.funcao));
      const label=militaryLabel(slot.militar&&!slot.required?slot:null,person);
      text.append(label);
      const tag=join(mark(slot),slot.restWarning,slot.situacao==='AFASTADO'?'Afastado':'');
      if(tag)text.append(node('small','',tag));
      const css='bd-slot'+rasClass(slot)+(slot.required?' bd-missing':slot.restWarning?' bd-rest':'');
      const row=active?button(text,()=>choose(slot,slots),css):div(css,text);
      row.dataset.dest=slot.destino;
      if(label.title)row.setAttribute('aria-description',label.title);
      if(active){
        row.setAttribute('aria-label',join(guardTime?join(slot.vehicle,guardTime):role(slot),person,tag));
        drag.target(row,slot.destino);
        if(assigned(slot))drag.source(row,slot.destino);
      }
      return row;
    }
    const periods=state.draft.guardSuggestion?.periodos||[];
    // One distribution and one set of targets. Rebuild only the presentation
    // at the breakpoint, leaving drafts, history, dialogs and requests intact.
    const wide=window.matchMedia('(min-width:1024px)');
    const away=edit&&!stale?records(state.preview.afastados).map(infoName).filter(Boolean):null;
    let board,desktop;
    function layout(){
      if(board&&desktop===wide.matches)return;
      desktop=wide.matches;
      const next=dailyBoard(groups,periods,{node,div,section,slotRow,desktop,away});
      if(edit&&!stale){
        const internal=next.querySelector('[data-group="internal"]');
        if(internal)internal.after(noteSection());
        else next.append(noteSection());
      }
      const focus=board?.contains(document.activeElement)?document.activeElement.dataset.dest:null;
      if(board)board.replaceWith(next);
      else frame.append(next);
      board=next;
      if(focus)[...board.querySelectorAll('[data-dest]')].find(r=>r.dataset.dest===focus)?.focus({preventScroll:true});
    }
    layout();
    const ribbon=root.querySelector('.bd-ribbon'),bar=ribbon?.querySelector('.bd-actions');
    measure=new window.ResizeObserver(()=>{
      if(!frame.isConnected)return;
      layout();
      if(!ribbon)return;
      const height=ribbon.offsetHeight||bar.offsetHeight;
      const nav=document.querySelector('#inside > nav');
      root.style.setProperty('--bd-nav',(nav?.offsetHeight??0)+'px');
      root.style.setProperty('--bd-tools',height+'px');
    });
    measure.observe(frame);
    if(ribbon){measure.observe(ribbon);measure.observe(bar);}
    if(active&&poolScroll)frame.querySelector('.bd-pool .bd-options').scrollTop=poolScroll;
  }
  if(flow.task())waiting();else void load();
  return {dirty:()=>dirty||!!flow.task()||notes.dirty()||!!files?.busy(),canLeave:leave,backWithin:toCalendar,
    dispose:()=>{disposed=true;clearFiles();clearSwapPanel();invalidateNotes();notes.dispose();measure?.disconnect();},
    refresh:()=>!swaps?.blocked()&&!notes.active()&&(flow.task()?save('check'):load())};
}
