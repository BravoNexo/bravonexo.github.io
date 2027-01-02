import { wingAccess, wingGroups, wingPayload, moveWing, wingExternal } from './wings-model.mjs?v=1.53';
import { renderWingBoard, printWingBoard } from './wings-board.mjs?v=1.14';

const clock=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
const today=()=>clock.format(Date.now());
const dateLabel=d=>d?.split('-').reverse().join('/')||'';
const stamp=s=>s.replace(/^(\d{4})-(\d\d)-(\d\d)[T ](\d\d:\d\d)(?::\d\d)?$/,'$3/$2/$1 $4');
const planLabels={DRAFT:'Rascunho',REVIEW_REQUIRED:'Revisão necessária',APPROVED:'Aprovado',
  APPLYING:'Em ativação',ACTIVE:'Em vigor',ACTIVATED:'Ativado',ARCHIVED:'Arquivado',CLOSED:'Encerrado'};
const logLabels={synchronize:'Sincronização',apply:'Alteração do mapa',move:'Movimentação',swap:'Troca de função',
  save_planning:'Planejamento salvo',approve_planning:'Planejamento aprovado',unapprove_planning:'Aprovação retirada',
  activate_due:'Ativação do planejamento',move_away:'Alteração de vínculo',return_ceded:'Retorno ao 1º GBM',other:'Atualização do mapa'};
const locationLabels={'ala-1':'Ala 1','ala-2':'Ala 2','ala-3':'Ala 3','ala-4':'Ala 4',expediente:'Expediente'};
const safeDate=d=>typeof d==='string'&&/^(?:20[2-9]\d|2100)-\d\d-\d\d$/.test(d)&&
  Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const nextMonth=()=>new Date(Date.UTC(+today().slice(0,4),+today().slice(5,7),1)).toISOString().slice(0,10);
const amount=(n,singular,plural)=>n+' '+(n===1?singular:plural);

function actionLabel(action,date){
  switch(action){
    case 'apply':return 'Aplicar alterações';
    case 'save':return 'Salvar planejamento';
    case 'approve':return 'Aprovar '+dateLabel(date.slice(0,7));
    case 'unapprove':return 'Retirar aprovação';
    case 'move-away':return 'Confirmar vínculo';
    case 'return-ceded':return 'Confirmar retorno';
    default:return 'Atualizar mapa';
  }
}
function confirmation(action,date){
  const month=dateLabel(date.slice(0,7));
  switch(action){
    case 'apply':return 'As trocas serão aplicadas ao mapa vigente da Central.';
    case 'save':return 'A cópia de '+month+' vai considerar estas alterações a partir de '+dateLabel(date)+
      '. O mapa vigente e os dias anteriores serão preservados. A ativação depende da aprovação do mês.';
    case 'approve':return 'A aprovação abrange todo o planejamento de '+month+
      ', inclusive as alterações nas outras datas. Cada mudança poderá entrar em vigor na data prevista, pelo horário de Brasília.';
    case 'unapprove':return 'As mudanças ainda não aplicadas de '+month+
      ' deixarão de ser ativadas até que o planejamento seja aprovado novamente. Os dias já aplicados serão preservados.';
    default:return '';
  }
}
const notices={NOT_SENT:'A Central não recebeu a alteração. Seu rascunho foi mantido.',
  INVALID:'Confira os dados da operação e a data escolhida.',
  MODULE_DENIED:'Sua permissão para esta operação mudou. Volte ao painel para conferir.',
  STALE:'O mapa mudou na Central. Confira o rascunho e atualize a consulta antes de aplicar.',
  BUSY:'A Central está ocupada. Aguarde um momento antes de consultar novamente.'};

export function createWings({node,div,pill,current,back,changed,command}){
  let ui,rights={},serial=0,busy=false,dialog=null,waiting=null,timer;
  let original=null,map=null,date='',steps=[],redo=[],selected='',lastDate='',stale=false;
  let message='',tone='',checks=0,loadedDay='';
  const live=run=>run===serial&&!!ui&&current();
  const can=()=>wingAccess(map,rights.edit===true&&!stale);
  const dirty=()=>!!waiting||steps.length>0;
  const pending=()=>!!waiting;
  const blocked=()=>busy&&!!waiting;
  const enabled=()=>!!ui&&current()&&!busy&&!waiting;

  // Only fresh Central responses become editable. These read-only copies
  // live for at most two minutes within the same open panel.
  const recent=new Map();
  let preview=null;
  function remember(){
    recent.delete(date);
    recent.set(date,{source:original,day:today(),at:performance.now()});
    if(recent.size>3)recent.delete(recent.keys().next().value);
  }
  function provisional(key){
    const entry=recent.get(key);
    if(!entry||entry.day!==today()||performance.now()-entry.at>120000){
      recent.delete(key);return null;
    }
    return entry.source;
  }
  async function readPreview(run){
    try{
      const result=await command('wings-preview',{});
      const source=result?.preview;
      if(!live(run)||!busy||date||map||!source||source.readOnly!==true||source.planning||
        source.exportMonth!==today().slice(0,7)||source.wings?.length!==4)return;
      preview=source;
      draw();
    }catch{
      // Optional preview. Leave the live request running even if this read fails.
      if(live(run))preview=null;
    }
  }
  function renderPreview(){
    if(!preview||!busy){ui.board.replaceChildren();return;}
    const groups=wingGroups(preview);
    renderWingBoard(ui.board,groups,{editable:false,planning:!!date,date:date||today()});
    const label=date?'Projeção de '+dateLabel(date):'Último mapa confirmado';
    const hint=div('wm-preview',node('strong','',label+' · '+stamp(preview.generatedAt)),
      node('span','','Prévia para consulta. Aguarde a atualização para editar ou imprimir.'));
    ui.board.querySelector('.wb-controls').prepend(hint);
  }

  const count=()=>amount(steps.length,'alteração','alterações');
  const note=(s,type='')=>node('p','wm-note '+type,s);
  const btn=(label,action,key,variant='light')=>{
    const b=node('button','wm-btn wm-'+variant,label);
    b.type='button';b.dataset.wm=key;b.onclick=action;
    return b;
  };
  function dismiss(){
    if(!dialog)return;
    const d=dialog;dialog=null;
    if(d.open)d.close();
    d.remove();
  }
  function popup(title){
    dismiss();
    const d=node('dialog','wm-dialog');
    const heading=node('h2','',title);heading.id='wm-dialog-title';
    const body=div('wm-dialog-body'),bar=div('wm-dialog-actions',btn('Voltar',dismiss,'close'));
    d.setAttribute('aria-labelledby',heading.id);
    d.append(heading,body,bar);
    d.oncancel=e=>{e.preventDefault();dismiss();};
    document.body.append(d);dialog=d;
    d.showModal();
    return {d,body,bar};
  }
  function say(s,type=''){
    message=s;tone=type;
    if(!ui)return;
    ui.feedback.replaceChildren();
    if(message)ui.feedback.append(note(s,type));
  }
  function warn(error){
    say(error.message,'warn');
    ui.feedback.scrollIntoView({block:'nearest'});
  }
  function clearDraft(){
    steps=[];redo=[];selected='';map=original;
  }
  function mayDiscard(){
    return !steps.length||window.confirm('Descartar as alterações da prévia? Total de '+count()+'.');
  }
  function selectDay(value){
    if(!enabled()||value===date)return;
    if(value&&!safeDate(value)){say('Escolha uma data válida entre 2020 e 2100.','warn');return;}
    if(!mayDiscard())return;
    void load(value);
  }
  function exportMap(){
    if(!enabled()||!map||stale||dialog||ui.board.inert)return;
    const snapshot=map,run=serial,reference=date||loadedDay,plan=map.planning;
    const status=plan?planLabels[plan.status]||'Projeção':'Mapa vigente';
    const dirty=steps.length>0;
    const {d,body,bar}=popup('Prévia do Mapa das Alas');
    d.classList.add('wm-pdf-dialog');
    const valid=()=>live(run)&&enabled()&&dialog===d&&d.open&&snapshot===map&&!stale&&
      !ui.board.inert&&(!date||ui.controls.querySelector('[name=wingDate]')?.value===reference);
    const settings=div('wm-pdf-settings',node('strong','',[(plan?'Planejamento mensal':'Mapa vigente'),dateLabel(reference),plan?status:''].filter(Boolean).join(' · ')));
    if(dirty)settings.append(note('Há alterações não salvas. O PDF sairá como rascunho.','warn'));
    const filters=node('fieldset','wm-pdf-filters',node('legend','','Incluir no PDF'));
    const choices={};
    function checkFilter(key,label,checked=true){
      const input=node('input','');
      input.type='checkbox';input.name=key;input.checked=checked;
      input.onchange=refresh;
      choices[key]=input;
      return node('label','',input,label);
    }
    filters.append(checkFilter('includeDbm','Militares do DBM'),checkFilter('includeAway','Afastados'),
      checkFilter('includeCeded','Cedidos'),checkFilter('includeUnassigned','Sem função'));
    const empty=checkFilter('hideEmptyRows','Ocultar linhas vagas nas 4 alas',false);
    empty.className='wm-pdf-empty';
    const paper=node('select','');
    paper.name='wingPaper';
    for(const size of ['A3','A4'])paper.append(new Option(size+' · Paisagem',size));
    const info=node('small','wm-pdf-info','Para ocultar os cedidos ao DBM, desmarque “Cedidos”. A busca na tela não limita o PDF. “Filtrado” indica um posto ocupado.');
    const feedback=div('wm-pdf-message');
    feedback.setAttribute('role','status');
    settings.append(filters,empty,node('label','wm-pdf-paper','Papel',paper),info,feedback);
    const view=div('wm-pdf-preview','Preparando prévia…');
    view.tabIndex=0;
    view.setAttribute('role','region');
    view.setAttribute('aria-label','Folha do mapa');
    let pdf,layoutFor,groups,report,layout,index=0,zoom=0;
    function tool(label,description,action,key){
      const b=btn(label,action,'pdf-'+key);
      b.title=description;b.setAttribute('aria-label',description);
      return b;
    }
    const page=node('span','wm-pdf-page');
    page.setAttribute('aria-live','polite');
    const prev=tool('‹','Página anterior',()=>showPage(index-1),'prev');
    const next=tool('›','Próxima página',()=>showPage(index+1),'next');
    const smaller=tool('−','Reduzir',()=>setZoom(zoom-1),'zoom-out');
    const larger=tool('+','Ampliar',()=>setZoom(zoom+1),'zoom-in');
    const fit=tool('Ajustar','Ajustar à tela',()=>setZoom(0),'fit');
    const tools=div('wm-pdf-tools',prev,page,next,smaller,larger,fit);
    tools.setAttribute('role','group');tools.setAttribute('aria-label','Navegação da prévia');
    prev.disabled=next.disabled=true;
    function setZoom(level){
      zoom=Math.min(4,Math.max(0,level));
      view.dataset.zoom=String(zoom);
      smaller.disabled=fit.disabled=zoom===0;
      larger.disabled=zoom===4;
      if(!zoom)view.scrollLeft=0;
    }
    setZoom(0);
    body.append(settings,div('wm-pdf-viewer',tools,view));
    function showPage(n){
      if(!layout||!valid())return;
      const count=layout.sheets.length;
      const target=Math.max(0,Math.min(count-1,n));
      if(target!==index)view.scrollTop=view.scrollLeft=0;
      index=target;
      view.replaceChildren(pdf.wingPreview(layout,index));
      page.textContent=(index+1)+' / '+count;
      prev.disabled=!index;
      next.disabled=index===count-1;
    }
    function unavailable(){
      layout=report=null;
      download.disabled=prev.disabled=next.disabled=true;
      page.textContent='';
      view.replaceChildren(note('Não foi possível preparar a prévia. Feche e tente novamente.','warn'));
      feedback.replaceChildren();
    }
    function refresh(){
      if(!layoutFor||!valid())return;
      try{
        const options=Object.fromEntries(Object.entries(choices).map(([key,input])=>[key,input.checked]));
        report=pdf.wingReport(groups,{...options,date:reference,planning:!!plan,status,dirty});
        layout=layoutFor(report);
        showPage(index);
        feedback.textContent=options.hideEmptyRows?amount(report.omitted,'linha vazia oculta','linhas vazias ocultas'):'';
        download.disabled=false;
      }catch{unavailable();}
    }
    const download=btn('Baixar PDF',async()=>{
      if(!valid()||!layout||download.disabled)return;
      download.disabled=filters.disabled=choices.hideEmptyRows.disabled=paper.disabled=true;
      download.textContent='Gerando…';
      feedback.replaceChildren();
      try{
        const bytes=await pdf.makePdf(report,paper.value,layout);
        if(!valid())return;
        pdf.downloadPdf(bytes,report.filename);
        dismiss();
      }catch{
        if(valid())feedback.append(note('Não foi possível gerar o PDF. Tente novamente. Seus ajustes foram mantidos.','warn'));
      }finally{
        download.disabled=filters.disabled=choices.hideEmptyRows.disabled=paper.disabled=false;
        download.textContent='Baixar PDF';
      }
    },'download-pdf','solid');
    download.disabled=true;
    bar.append(download);
    async function prepare(){
      try{
        pdf=await import('./wings-pdf.mjs?v=1.53');
        if(!valid())return;
        layoutFor=await pdf.prepareWingLayout();
        if(!valid())return;
        groups=wingGroups(snapshot);
        refresh();
      }catch{if(valid())unavailable();}
    }
    void prepare();
  }
  function controls(){
    const state=can(),p=map?.planning;
    const bar=ui.controls;
    const tabs=div('wm-tabs');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Visualização do mapa');
    for(const [target,label,key] of [['','Vigente','current'],[lastDate||nextMonth(),'Planejamento mensal','plan']]){
      const b=btn(label,()=>selectDay(target),key,'tab');
      b.setAttribute('aria-pressed',String(!!target===!!date));
      b.disabled=!!waiting||busy;
      tabs.append(b);
    }
    const row=div('wm-toolbar',btn('‹ Painel',back,'back'),tabs);
    const extra=div('wm-tools');
    const log=btn('Histórico',history,'history');
    log.disabled=busy;
    extra.append(log);
    if(map&&!waiting&&!stale){
      const print=btn('Imprimir',()=>{
        if(!enabled())return;
        const status=[p?planLabels[p.status]||'Planejamento':'',steps.length?'Prévia sem salvar':''].filter(Boolean).join(' · ');
        printWingBoard(wingGroups(map),{date:date||loadedDay,planning:!!date,status});
      },'print');
      const pdf=btn('Gerar PDF',exportMap,'pdf','solid');
      print.disabled=pdf.disabled=busy;
      extra.append(print,pdf);
    }
    row.append(extra);bar.replaceChildren(row);
    if(date){
      const input=node('input','wm-date');
      input.type='date';input.min='2020-01-01';input.max='2100-12-31';input.value=date;input.name='wingDate';
      const go=btn('Consultar',()=>selectDay(input.value),'date','solid');
      const dates=div('wm-dates',node('label','',node('span','','Data de vigência'),input),go);
      const warning=note('Consulte a nova data para carregar a distribuição correspondente.','warn');
      warning.hidden=true;
      input.oninput=()=>{
        const changing=input.value!==date;
        go.disabled=!changing||!input.value||!input.validity.valid;
        warning.hidden=!changing;
        for(const b of bar.querySelectorAll('[data-wm=save],[data-wm=approve],[data-wm=unapprove],[data-wm=print],[data-wm=pdf]'))b.disabled=changing;
        ui.board.inert=ui.dock.inert=changing;
      };
      input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!go.disabled)go.click();}};
      go.disabled=true;
      if(!date.endsWith('-01'))dates.append(btn('Dia 1º',()=>selectDay(date.slice(0,7)+'-01'),'first'));
      if(!busy&&!waiting&&map&&state.canEdit)dates.append(btn('Salvar planejamento',()=>review('save'),'save','solid'));
      if(!steps.length&&!waiting&&!busy){
        if(state.canApprove)dates.append(btn('Aprovar planejamento',()=>review('approve'),'approve'));
        if(state.canUnapprove)dates.append(btn('Retirar aprovação',()=>review('unapprove'),'unapprove','warn'));
      }
      if(busy||waiting)for(const el of dates.querySelectorAll('button,input'))el.disabled=true;
      bar.append(dates,warning);
    }
    if(!map)return;
    const subtitle=p?'A partir de '+dateLabel(date):'Vigente em '+dateLabel(loadedDay);
    const info=div('wm-status',node('strong','',subtitle));
    if(p)info.append(pill(state.isNew?'Nova cópia':planLabels[p.status]||'Planejamento','blue'));
    info.append(pill(state.canEdit?'Edição liberada':'Somente consulta',state.canEdit?'':'blue'));
    if(map.generatedAt)info.append(node('span','wm-time','Consulta de '+stamp(map.generatedAt)));
    bar.append(info);
    if(p){
      if(state.isNew)bar.append(note('Salve a cópia mensal para poder aprovar o planejamento.'));
      else if(!state.canEdit&&state.canUnapprove)bar.append(note('Para editar o mês, retire a aprovação e aprove de novo ao concluir.'));
      else if(state.canEdit)bar.append(note('Ao salvar, os dias anteriores serão mantidos. A aprovação vale para o mês completo.'));
      const events=p.events||[],dated=p.datedMovements||[];
      if(dated.length||events.length){
        const timeline=node('details','wm-events',node('summary','','Movimentações e eventos do mês'));
        const list=div('wm-timeline');
        for(const m of dated){
          if(!safeDate(m.effectiveDate)||m.effectiveDate.slice(0,7)!==date.slice(0,7))continue;
          const item=btn(dateLabel(m.effectiveDate)+' · '+amount(m.movementCount,'troca','trocas'),
            ()=>selectDay(m.effectiveDate),'dateLink');
          item.disabled=!!waiting||busy||m.effectiveDate===date;
          list.append(item);
        }
        timeline.append(list);
        for(const event of events){
          const start=dateLabel(event.start),end=dateLabel(event.end);
          timeline.append(div('wm-event',node('strong','',event.name),node('span','',
            [event.type,start&&end?start+' a '+end:start,event.returnDate?'Retorno em '+dateLabel(event.returnDate):''].filter(Boolean).join(' · '))));
        }
        bar.append(timeline);
      }
    }
    for(const warning of [...(p?.warnings||[]),...(map.sync?.warnings||[])])if(typeof warning==='string')bar.append(note(warning,'warn'));
  }


  function pair(first,second,from,to){
    return div('wm-pair',node('strong','',first+' ⇄ '+second),node('span','',from+' ⇄ '+to));
  }
  function history(){
    if(!ui||busy)return;
    const {body,d}=popup('Histórico do Mapa das Alas');
    const run=serial,log=div('wm-log');
    const more=btn('Carregar mais',()=>void page(),'more');
    const hint=note('');
    body.append(log,hint,more);
    let cursor=0;
    async function page(){
      if(dialog!==d||!live(run)||more.disabled)return;
      more.disabled=true;hint.textContent='Consultando histórico…';hint.hidden=false;
      try{
        const result=await command('wings-history',{before:cursor});
        if(dialog!==d||!live(run))return;
        for(const r of result.items){
          const title=[logLabels[r.action]||'Atualização do mapa',dateLabel(r.date||r.month)].filter(Boolean).join(' · ');
          const row=div('wm-record',node('strong','',title),node('small','',r.at+' · '+r.actor));
          if(r.moves.length){
            const details=node('details','',node('summary','',amount(r.moves.length,'movimentação','movimentações')));
            for(const m of r.moves)details.append(pair(m.first.name,m.second.name,m.first.place,m.second.place));
            row.append(details);
          }
          log.append(row);
          cursor=r.revision;
        }
        more.hidden=!result.more;
        hint.hidden=!!cursor;
        hint.textContent='Ainda não há movimentações registradas.';
      }catch(error){
        hint.textContent=notices[error.code]||'Não foi possível consultar o histórico. Tente novamente.';
        more.textContent='Consultar novamente';
      }finally{more.disabled=false;}
    }
    void page();
  }
  function review(action){
    if(!enabled()||!map||stale)return;
    let payload;
    try{payload=wingPayload(map,action,steps);}catch(error){warn(error);return;}
    const title=actionLabel(action,date);
    const {body,bar}=popup(title);
    body.append(note(confirmation(action,date),'warn'));
    if(['save','apply'].includes(action)){
      const groups=wingGroups(map);
      const people=groups.find(g=>g.id==='pool').totals.occupied;
      const office=groups.find(g=>g.id==='office').slots.filter(s=>s.kind==='pool').length;
      if(people)body.append(note(amount(people,'militar sem função','militares sem função')+'. Confira antes de concluir.','warn'));
      if(office)body.append(note(amount(office,'militar disponível no Expediente','militares disponíveis no Expediente')+'.'));
      if(!people&&!office)body.append(note('Nenhum militar disponível ficou sem função.','ok'));
    }
    for(const w of map.planning?.warnings||[])body.append(note(w,'warn'));
    for(const [i,s] of steps.entries())body.append(pair((i+1)+'. '+s.firstName,s.secondName,s.firstDescription,s.secondDescription));
    bar.append(btn(title,()=>submit(action,payload),'confirm','solid'));
  }
  function link(action,key,slot){
    if(!enabled()||date||!can().canEdit)return;
    const returning=action==='return-ceded';
    if(returning&&(!rights.canReturnCeded||!slot.canReturn))return;
    const {body,bar}=popup(returning?'Retorno ao 1º GBM':'Vínculo do afastado');
    body.append(node('strong','',slot.person.displayName),note(returning?
      'O retorno altera o vínculo no Mapa das Alas e no Efetivo. Confira a referência da movimentação.':
      'O afastamento será mantido. A nova lotação de referência será registrada no mapa vigente.'));
    const field=node(returning?'input':'select','');
    if(returning){field.maxLength=80;field.name='bolMov';}
    else{
      field.append(new Option('Selecione o destino',''));
      for(const [k,v] of Object.entries(locationLabels))if(k!==slot.currentTarget)field.append(new Option(v,k));
    }
    const error=note('','warn');error.hidden=true;
    body.append(node('label','',node('span','',returning?'Boletim ou referência':'Novo vínculo'),field),error);
    const save=btn(actionLabel(action,date),()=>{
      if(!enabled())return;
      try{submit(action,wingPayload(map,action,steps,{key,target:field.value,bolMov:field.value}));}
      catch(e){error.hidden=false;error.textContent=e.message;}
    },'confirm','solid');
    save.disabled=true;field.oninput=()=>{save.disabled=!field.value.trim();};
    bar.append(save);field.focus();
  }
  function external(key,slot){
    if(!enabled()||date||!can().canEdit||!slot.canExternal)return;
    const {body,bar}=popup('Auxiliar externo');
    body.append(note(slot.label));
    const choices=wingExternal(map);
    if(!choices.length){body.append(note('Nenhum auxiliar externo disponível para esta função.'));return;}
    const field=node('select','');
    field.append(new Option('Selecione o militar',''));
    for(const s of choices)field.append(new Option(s.person.displayName+' · RG '+s.person.rg,s.key));
    body.append(node('label','',node('span','','Militar de saúde'),field));
    const add=btn('Incluir na prévia',()=>{dismiss();stage(field.value,key);},'add','solid');
    add.disabled=true;field.oninput=()=>{add.disabled=!field.value;};
    bar.append(add);
  }
  function stage(a,b,again=false){
    if(!enabled()||!can().canEdit)return;
    try{
      if(steps.length>=250)throw Error('Confira as 250 movimentações antes de incluir outras.');
      const result=moveWing(map,a,b,original);
      map=result.map;steps.push({...result.move,a,b});
      if(again)redo.pop();else redo=[];
      selected='';say('');draw();
    }catch(error){warn(error);}
  }
  function undo(){
    if(!enabled()||!steps.length)return;
    const kept=steps.slice(0,-1);
    try{
      const restored=kept.reduce((acc,s)=>moveWing(acc,s.a,s.b,original).map,original);
      redo.push(steps.pop());map=restored;
      selected='';say('');draw();
    }catch(error){warn(error);}
  }
  function pick(key){
    if(!enabled()||!can().canEdit)return;
    if(!selected||selected===key){
      selected=selected?'':key;say('');draw();
    }else stage(selected,key);
  }
  function dock(groups){
    const box=ui.dock;
    box.replaceChildren();
    const slot=groups.flatMap(g=>g.slots).find(s=>s.key===selected);
    if(slot){
      const label=[slot.person?.displayName,slot.label].filter(Boolean).join(' · ');
      box.append(div('wm-selection',node('strong','',label),node('small','','Selecione outra posição para trocar.')));
      if(slot.person&&slot.kind!=='pool')box.append(btn('Sem função',()=>stage(slot.key,'pool:empty'),'empty'));
      box.append(btn('Cancelar seleção',()=>pick(slot.key),'cancel'));
    }else if(steps.length||redo.length){
      box.append(node('strong','',steps.length?count()+' na prévia':'Tudo desfeito'));
      if(steps.length)box.append(btn('Desfazer',undo,'undo'));
      if(redo.length)box.append(btn('Refazer',()=>{const s=redo.at(-1);if(s)stage(s.a,s.b,true);},'redo'));
      if(steps.length)box.append(btn('Descartar',()=>{
        if(enabled()&&mayDiscard()){clearDraft();say('');draw();}
      },'discard','warn'),btn(date?'Revisar planejamento':'Revisar alterações',()=>review(date?'save':'apply'),'review','solid'));
    }
    ui.root.classList.toggle('wm-drafting',!!box.childElementCount);
  }
  function draw(){
    if(!ui||!current())return;
    ui.board.inert=ui.dock.inert=false;
    controls();say(message,tone);
    ui.dock.replaceChildren();ui.root.classList.remove('wm-drafting');
    if(waiting&&(!busy||waiting.action!=='sync')){
      const check=btn('Conferir operação',()=>{if(!busy&&waiting)void send(true);},'check');
      check.disabled=busy;
      ui.feedback.append(div('wm-check',node('small','','Referência '+waiting.operationId),check));
    }else if(!busy&&(!map||stale))ui.feedback.append(btn('Atualizar mapa',refresh,'reload'));
    const previous=ui.board.querySelector('.wm-preview')&&ui.board.querySelector('[name=wingSearch]');
    const hadFocus=previous&&previous===document.activeElement;
    if(!map){renderPreview();return;}
    const groups=wingGroups(map);
    const editable=enabled()&&can().canEdit;
    const immediate=editable&&!date&&!steps.length&&!selected;
    renderWingBoard(ui.board,groups,{editable,selected,onSelect:pick,date:date||loadedDay,planning:!!date,
      status:planLabels[map.planning?.status]||'',
      onRelocate:immediate?(k,s)=>link('move-away',k,s):null,
      onReturn:immediate&&rights.canReturnCeded&&map.canReturnCeded?(k,s)=>link('return-ceded',k,s):null,
      onExternal:editable&&!date&&!selected?external:null});
    if(previous){
      const input=ui.board.querySelector('[name=wingSearch]');
      if(previous.value){input.value=previous.value;input.dispatchEvent(new Event('input'));}
      if(hadFocus)input.focus({preventScroll:true});
    }
    if(editable)dock(groups);
  }


  function install(result){
    const source=result?.map,p=source?.planning;
    if(!Array.isArray(source?.wings)||source.wings.length!==4||
      (date?p?.month!==date.slice(0,7)||p.referenceDate!==date:!!p))return false;
    original=source;
    loadedDay=today();
    stale=false;
    clearDraft();
    if(result.edit!==true)map.readOnly=true;
    remember();
    return true;
  }
  function submit(action,payload){
    if(!enabled()||rights.edit!==true||stale)return;
    dismiss();
    if(action!=='sync')recent.clear();
    waiting={operationId:crypto.randomUUID(),action,payload};
    selected='';checks=0;
    void send(false);
  }
  function uncertain(){
    const delay=[2200,5000,10000][checks];
    say(delay?'Aguardando confirmação. Vou conferir automaticamente, sem repetir o envio.':
      'A confirmação ainda não chegou. Confira a operação original antes de continuar. Nenhum envio foi repetido.','warn');
    if(delay)timer=setTimeout(()=>{if(waiting&&!busy&&ui&&current())void send(true);},delay);
  }
  async function send(checkOnly){
    if(!waiting||!ui||!current()||busy)return;
    clearTimeout(timer);
    const run=++serial,request=waiting;
    busy=true;
    if(checkOnly)checks++;
    say(checkOnly?'Conferindo a operação original…':request.action==='sync'?
      'Atualizando o mapa, os afastamentos e os retornos…':'Aguardando a confirmação da Central…');
    draw();
    if(!checkOnly&&request.action==='sync'&&!preview)void readPreview(run);
    if(!checkOnly&&map)ui.feedback.scrollIntoView({block:'nearest'});
    let result;
    try{
      result=await command(checkOnly?'wings-receipt':'wings-write',request);
    }catch(error){
      if(!live(run))return;
      preview=null;
      if(error.code==='MODULE_DENIED'){
        recent.clear();
        busy=false;original=map=null;clearDraft();rights.edit=false;
        if(!checkOnly)waiting=null;
        say(notices.MODULE_DENIED,'warn');draw();return;
      }
      if(!checkOnly&&['NOT_SENT','INVALID'].includes(error.code)){
        busy=false;waiting=null;say(notices[error.code],'warn');draw();return;
      }
    }
    if(!live(run)||request!==waiting)return;
    preview=null;
    busy=false;
    if(result?.operationId!==request.operationId||result.action!==request.action||
      !['confirmed','unchanged','rejected'].includes(result.state)){
      uncertain();draw();return;
    }
    waiting=null;
    if(result.state==='rejected'){
      say(result.message||'A operação não foi gravada. Confira os dados.','warn');draw();return;
    }
    const texts={sync:'Mapa atualizado.',apply:'Alterações aplicadas ao mapa vigente.',
      save:'Planejamento salvo para '+dateLabel(date)+'.',approve:'Planejamento do mês aprovado.',
      unapprove:'Aprovação retirada.', 'move-away':'Vínculo atualizado.', 'return-ceded':'Retorno confirmado.'};
    if(result.state==='confirmed'){recent.clear();changed();}
    if(!install(result)){
      original=null;clearDraft();stale=true;
      say('Operação confirmada. Atualize o mapa para ver a distribuição atual.','ok');
    }else if(result.requiresSynchronization){
      recent.clear();
      stale=true;say('Vínculo confirmado. Atualize o mapa para conferir a nova distribuição.','warn');
    }else{
      const synced=map.sync;
      const report=request.action==='sync'&&synced?[
        [synced.movedToAway,'afastamento','afastamentos'],
        [(synced.returnedToUnassigned||0)+(synced.returnedToWing||0),'retorno','retornos']
      ].filter(a=>a[0]).map(a=>amount(...a)).join(' · '):'';
      const msg=result.message||(result.state==='unchanged'&&request.action!=='sync'?
        'Operação confirmada. Não houve mudança no mapa.':texts[request.action]);
      say([msg,report].filter(Boolean).join(' '),'ok');
    }
    draw();
    if(request.action!=='sync')ui.feedback.scrollIntoView({block:'nearest'});
  }
  async function load(value,force=false){
    if(!enabled())return;
    date=value;
    if(date)lastDate=date;
    stale=false;original=null;clearDraft();
    preview=provisional(value);
    if(!date&&rights.edit&&rights.canSync){
      submit('sync',force);return;
    }
    busy=true;
    const run=++serial;
    say(date?'Consultando a projeção de '+dateLabel(date)+'…':'Consultando o mapa vigente…');
    draw();
    if(!date&&!preview)void readPreview(run);
    try{
      const result=await (date?command('wings-plan',{month:date.slice(0,7),date}):command('wings-current',{refresh:force}));
      if(!live(run))return;
      if(!install(result))throw Error();
      say('');
    }catch(error){
      if(!live(run))return;
      if(error.code==='MODULE_DENIED')recent.clear();
      say(notices[error.code]||'Não foi possível carregar esta distribuição. Atualize o mapa para consultar novamente.','warn');
    }
    if(live(run)){preview=null;busy=false;draw();}
  }
  function refresh(){
    if(!ui||!current())return false;
    if(busy||dialog)return true;
    if(waiting)void send(true);
    else if(mayDiscard())void load(date,true);
    return true;
  }
  function suspend(){
    serial++;clearTimeout(timer);dismiss();ui=null;busy=false;
    recent.clear();preview=null;
    message=tone='';stale=false;
    if(!waiting){original=map=null;clearDraft();date=lastDate='';}
  }
  function reset(){
    waiting=null;rights={};checks=0;suspend();
  }
  function render(host,access,openPlanning=false){
    rights={...access};
    if(waiting&&(!rights.edit||waiting.action==='return-ceded'&&!rights.canReturnCeded||
      waiting.action==='sync'&&!rights.canSync)){
      original=map=null;clearDraft();
    }
    const root=div('wm-root'),controls=div('wm-controls'),feedback=div('wm-feedback');
    feedback.setAttribute('role','status');
    const board=div('wm-board'),dock=div('wm-dock');
    root.append(controls,feedback,board,dock);
    host.append(root);
    ui={root,controls,feedback,board,dock};
    if(waiting)void send(true);
    else void load(openPlanning?nextMonth():'');
  }
  return {render,refresh,canLeave:()=>!blocked()&&(pending()||mayDiscard()),suspend,reset,pending,blocked,dirty};
}
