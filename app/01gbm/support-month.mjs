import {renderScheduleEditor} from './support-editor.mjs?v=1.54';
// Monthly views use the Central's own roster. Never retain a roster across
// screens or apply results from another request after leaving the panel.
const months=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});
const weekday=new Intl.DateTimeFormat('pt-BR',{weekday:'short',timeZone:'UTC'});
const upper=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
const capital=s=>s.charAt(0).toUpperCase()+s.slice(1);
const validMonth=s=>typeof s==='string' && /^(?:20[2-9]\d|2100)-(?:0[1-9]|1[0-2])$/.test(s);
const first=month=>new Date(month+'-01T12:00:00Z');

export function relativeMonth(month,offset) {
  if(!validMonth(month)||![-1,1].includes(offset))return null;
  const d=first(month);
  d.setUTCMonth(d.getUTCMonth()+offset);
  const result=d.toISOString().slice(0,7);
  return validMonth(result)?result:null;
}

export function monthRows(result,month) {
  if(!validMonth(month)||result?.month!==month||!Array.isArray(result.days)||
    !Array.isArray(result.warnings)||!result.warnings.every(w=>typeof w==='string'))throw Error();
  const d=first(month);
  d.setUTCMonth(d.getUTCMonth()+1,0);
  const n=d.getUTCDate(),index=new Map();
  for(const day of result.days){
    const date=day?.date;
    if(typeof date!=='string'||date.slice(0,8)!==month+'-'||!/^\d{2}$/.test(date.slice(8))||
      +date.slice(8)<1||+date.slice(8)>n||index.has(date)||!Array.isArray(day.people))throw Error();
    for(const p of day.people){
      if(typeof p?.name!=='string'||!p.name.trim()||typeof p.role!=='string'||
        (p.status!=null&&typeof p.status!=='string'))throw Error();
    }
    if(day.wing!==undefined && ![1,2,3,4].includes(day.wing))throw Error();
    if(day.notRequired!==undefined && (!Array.isArray(day.notRequired) ||
      day.notRequired.some(r=>!['Chefe','Auxiliar','Condutor'].includes(r))))throw Error();
    index.set(date,day);
  }
  return Array.from({length:n},(_,i)=>{
    const date=month+'-'+String(i+1).padStart(2,'0');
    return index.get(date)||{date,people:[]};
  });
}

export function visibleRows(rows,search,allDays) {
  const words=upper(search).trim().split(/\s+/).filter(Boolean);
  if(!words.length)return allDays?rows:rows.filter(r=>r.people.length||r.notRequired?.length);
  return rows.map(row=>({...row,notRequired:[],people:row.people.filter(p=>{
    const text=upper(p.name+' '+p.role+(row.wing?' Ala '+row.wing:''));
    return words.every(w=>text.includes(w));
  })})).filter(r=>r.people.length);
}

export function renderSupportMonth(content,view,{node,div,pill,current,today,command,back,pending,changed}) {
  const oncall=view==='oncall';
  let month=pending.get(view)?.month||today().slice(0,7),rows=null,busy=false,showAll=false;
  let editor=null,editing=null,sending=false;
  const button=(title,label,fn)=>{
    const b=node('button','',label);
    b.type='button';
    b.setAttribute('aria-label',title);
    b.onclick=()=>{if(current())fn();};
    return b;
  };
  const exit=button('Voltar ao painel','Voltar ao painel',back);
  const jump=button('Mês atual','Mês atual',()=>load(today().slice(0,7)));
  const prev=button('Mês anterior','‹',()=>load(relativeMonth(month,-1)));
  const next=button('Próximo mês','›',()=>load(relativeMonth(month,1)));
  const caption=node('h2','');
  const filter=node('input','');
  filter.type='search';filter.autocomplete='off';
  filter.placeholder='Buscar militar ou função';
  filter.setAttribute('aria-label',filter.placeholder);
  const days=button('Exibir todos os dias','Todos os dias',()=>{
    showAll=!showAll;
    days.setAttribute('aria-pressed',String(showAll));
    draw();
  });
  days.setAttribute('aria-pressed','false');
  const status=node('p','bn-support-count');
  status.setAttribute('role','status');
  const list=node('ul','bn-support-days');
  const notices=div('bn-support-notices');
  const title=div('bn-support-nav',prev,caption,next);
  const controls=div('bn-support-controls',div('bn-support-search',filter),days);
  const edit=button('Editar escala','Editar escala',startEdit);
  edit.className='bn-support-primary';
  const print=button('Imprimir escala','Imprimir',()=>window.print());
  const tools=div('bn-support-commands',print,edit);
  let exporting=false, invalid=false, pdfRevision=0, warnings=[];
  const paper=node('select','');
  paper.setAttribute('aria-label','Papel do PDF');
  for(const size of ['A3','A4'])paper.append(node('option','',size));
  const pdf=button('Gerar PDF','Gerar PDF',exportMonth);
  pdf.title='Baixar o mês inteiro. Alterações ainda não salvas saem como rascunho.';
  const pdfStatus=node('span','bn-oncall-pdf-status');
  pdfStatus.setAttribute('role','status');
  const exportTools=div('bn-oncall-pdf',paper,pdf,pdfStatus);
  if(oncall)tools.prepend(exportTools);
  const mode=pill('Consulta','blue');
  const toolbar=div('bn-support-tools',div('bn-support-top',exit,mode,jump),title,controls);
  const banner=div('bn-support-feedback');
  banner.setAttribute('role','status');
  const workspace=div('bn-support-workspace');
  const printLabel=node('p','bn-support-print-label');
  const results=div('bn-support-results',printLabel,div('bn-support-summary',status,tools),list);
  const root=div('bn-support',toolbar,notices,banner,workspace,results);
  content.append(root);

  function syncPdf(){
    pdf.disabled=paper.disabled=!rows||invalid||busy||sending||exporting||pending.has(view);
    pdf.textContent=exporting?'Gerando…':'Gerar PDF';
  }
  function exportState(blocked){
    pdfRevision++;
    invalid=blocked;
    pdfStatus.textContent='';
    syncPdf();
  }
  async function exportMonth(){
    if(!oncall||pdf.disabled||!current()||editing?.error())return;
    const revision=pdfRevision;
    const valid=()=>current() && revision===pdfRevision && !busy && !sending && !pending.has(view);
    exporting=true;
    pdfStatus.textContent='';
    syncPdf();
    try{
      const {oncallReport,makePdf,downloadPdf}=await import('./oncall-pdf.mjs?v=1.50');
      if(!valid())return;
      // A busca filtra só a tela. O PDF representa o mês e o rascunho inteiros.
      const report=oncallReport({month,rows,editor,draft:editing,warnings});
      const bytes=await makePdf(report,paper.value);
      if(valid())downloadPdf(bytes,report.filename);
    }catch{
      if(valid())pdfStatus.textContent='Não foi possível gerar o PDF. Confira o mês e tente novamente.';
    }finally{
      exporting=false;
      syncPdf();
    }
  }
  function tell(message,ok=false){
    banner.replaceChildren();
    if(message){
      banner.append(node('p',ok?'bn-support-saved':'bn-support-flag',message));
      if(banner.isConnected)banner.scrollIntoView({block:'nearest'});
    }
  }
  function dirty(){return !!editing?.dirty();}
  function canLeave(){
    if(sending)return false;
    return pending.has(view)||!dirty()||window.confirm('Descartar as alterações ainda não enviadas desta escala?');
  }
  function stopEdit(){
    editing=null;
    if(oncall){tools.prepend(exportTools);exportState(false);}
    workspace.replaceChildren();
    updateControls();
  }
  function startEdit(){
    if(!editor||busy||sending||pending.has(view)||editing)return;
    tell('');
    editing=renderScheduleEditor(workspace,view,editor,{node,div,button,today,monthLabel:caption.textContent,dates:rows.map(r=>r.date),
      exportTools,exportState,
      close:()=>{if(canLeave()){stopEdit();tell('');edit.focus();}},
      save:changes=>{
        if(!current()||!editing||!editor||busy||sending||pending.has(view))return;
        const body={month,revision:editor.revision,operationId:crypto.randomUUID(),changes};
        pending.set(view,body);
        void submit(body,'write');
      }});
    updateControls();
    workspace.scrollIntoView({block:'nearest'});
  }
  function offerReceipt(){
    const body=pending.get(view);
    if(!body)return;
    tell('Aguardando confirmação da Central. Confira o envio deste mês antes de fazer outra alteração.');
    const check=button('Consultar resultado','Consultar resultado',()=>submit(body,'receipt'));
    banner.append(check);
    check.scrollIntoView({block:'nearest'});
    updateControls();
  }
  async function submit(body,action){
    if(!current()||busy||sending||body!==pending.get(view))return;
    sending=true;
    tell(action==='write'?'Salvando na Central…':'Consultando o envio original…',true);
    updateControls();
    let response;
    try{
      response=await command(action,body);
    }catch(e){
      if(!current())return;
      if(e?.code==='MODULE_DENIED'){
        if(action==='write')pending.delete(view);
        sending=false;
        editor=rows=null;
        stopEdit();
        list.replaceChildren();notices.replaceChildren();status.textContent='';
        tell('Sua permissão para esta escala mudou. Atualize o painel para conferir o acesso.');
        return;
      }
      if(action==='write' && ['NOT_SENT','INVALID','STALE'].includes(e?.code)){
        response={operationId:body.operationId,month,state:'not_sent'};
      }
    }
    if(!current() || pending.get(view)!==body)return;
    sending=false;
    if(response?.operationId!==body.operationId || response.month!==month ||
        (action==='receipt' && response.state!=='confirmed') ||
        !['confirmed','rejected','not_sent'].includes(response.state)){
      offerReceipt();
      return;
    }
    pending.delete(view);
    if(response.state==='confirmed'){
      changed();
      stopEdit();
      filter.value='';
      await load(month,'Alterações confirmadas na Central.');
      return;
    }
    tell(response.message||'A Central não gravou as alterações. Confira os dados antes de salvar.');
    updateControls();
  }

  function draw(){
    if(!rows||!current())return;
    const visible=visibleRows(rows,filter.value,showAll);
    const total=visible.reduce((sum,r)=>sum+r.people.length,0);
    const withPeople=visible.filter(r=>r.people.length).length;
    const todayIso=today();
    const summary=total===1?'1 serviço':total+' serviços';
    const empty=filter.value.trim()?'Nenhum resultado para essa busca.':
      oncall?'Nenhum sobreaviso registrado neste mês.':'Nenhum serviço de 24h registrado neste mês.';
    status.textContent=total?summary+' em '+withPeople+(withPeople===1?' dia':' dias'):
      visible.some(r=>r.notRequired?.length)?'Nenhum militar escalado neste mês.':empty;
    printLabel.textContent=filter.value.trim()?'Relação filtrada por “'+filter.value.trim()+'”':'';
    print.disabled=!visible.length;
    const frag=document.createDocumentFragment();
    for(const {date,people,wing,notRequired} of visible){
      const isToday=date===todayIso;
      const tile=node('time','',node('b','',date.slice(-2)),
        node('span','',capital(weekday.format(new Date(date+'T12:00:00Z')).replace('.',''))));
      tile.dateTime=date;
      tile.setAttribute('aria-label',date.split('-').reverse().join('/'));
      if(isToday)tile.setAttribute('aria-current','date');
      const body=div('bn-support-people');
      if(isToday)body.append(pill('Hoje'));
      if(wing)body.append(node('small','bn-support-wing','Ala '+wing));
      if(!people.length&&!notRequired?.length)body.append(node('span','bn-support-muted','Sem registro'));
      for(const person of people){
        const line=div('bn-support-person',node('strong','',person.name));
        if(person.role)line.append(node('span','',person.role));
        if(person.status)line.append(node('small','bn-support-flag',person.status));
        body.append(line);
      }
      if(notRequired?.length)body.append(node('small','bn-support-muted','Sem previsão · '+notRequired.join(', ')));
      frag.append(node('li',isToday?'is-today':'',tile,body));
    }
    list.replaceChildren(frag);
  }
  function updateControls(){
    const locked=busy||sending||!!editing||pending.has(view);
    edit.hidden=!editor || locked;
    mode.textContent=editing?'Edição':editor?'Edição liberada':'Consulta';
    workspace.inert=sending||pending.has(view);
    for(const b of workspace.querySelectorAll('.bn-support-actions button:not([hidden])')){
      if(b.dataset.locked==='true' && !workspace.inert){b.disabled=false;delete b.dataset.locked;}
      if(workspace.inert && !b.disabled){b.disabled=true;b.dataset.locked='true';}
    }
    results.hidden=!!editing;
    tools.hidden=!rows;
    controls.hidden=!!editing;
    exit.disabled=sending;
    prev.disabled=locked||!relativeMonth(month,-1);
    next.disabled=locked||!relativeMonth(month,1);
    jump.disabled=locked||month===today().slice(0,7);
    filter.disabled=days.disabled=busy||!rows;
    days.disabled=days.disabled||!!filter.value.trim();
    root.setAttribute('aria-busy',String(busy||sending));
    if(oncall)syncPdf();
  }
  filter.oninput=()=>{updateControls();draw();};
  async function load(target,confirmation=''){
    if(!current()||busy||sending||!validMonth(target)||!canLeave())return;
    if(pending.has(view)&&target!==month)return;
    busy=true;
    editor=null;
    stopEdit();
    tell(confirmation,true);
    month=target;
    rows=null;
    notices.replaceChildren();
    list.replaceChildren();
    caption.textContent=capital(months.format(first(month)));
    status.textContent=oncall?'Consultando sobreavisos…':'Consultando serviços do expediente…';
    updateControls();
    try{
      const result=await command('month',{month});
      if(!current())return;
      rows=monthRows(result,month);
      if(result.editor && /^[0-9a-f]{64}$/.test(result.editor.revision) &&
        (oncall?result.editor.days?.length===rows.length &&
          rows.every((r,i)=>result.editor.days[i].date===r.date):
          Array.isArray(result.editor.members)&&result.editor.members.length>0))editor=result.editor;
      warnings=result.warnings;
      for(const w of warnings)notices.append(node('p','bn-support-flag',w));
      if(!oncall && result.editor?.availabilityChecked && result.editor.members?.length===0){
        notices.append(node('p','bn-support-help','Nenhum militar do Expediente tem 15 dias disponíveis para serviço de 24h neste mês.'));
      }
      draw();
    }catch(error){
      if(!current())return;
      rows=editor=null;
      list.replaceChildren();
      const denied=error?.code==='MODULE_DENIED';
      status.textContent=denied?'A consulta desta escala não está liberada para seu perfil.':
        'Não foi possível consultar o mês selecionado.';
      if(!denied)notices.append(button('Tentar novamente','Tentar novamente',()=>load(month)));
    }finally{
      busy=false;
      if(current()){
        if(pending.has(view))offerReceipt();
        updateControls();
      }
    }
  }
  void load(month);
  return {canLeave,dirty,backWithin(){
    if(!editing || pending.has(view))return false;
    if(!busy && !sending)editing.back();
    return true;
  },refresh:()=>{
    const body=pending.get(view);
    if(body)void submit(body,'receipt');
    else void load(month);
  }};
}
