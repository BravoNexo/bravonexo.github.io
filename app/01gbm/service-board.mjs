// Only a confirmed assignment can change the initial layout. The corresponding
// Gestão endpoint still decides which actions, if any, can be performed.
export function onWatch(roles) {
  const post=roles.find(r=>r.role==='guarda');
  return (post?.coverage ? post.coverage.mine : post?.mine)===true;
}
const titles={
  service:'Equipe de Serviço',access:'Controle de Acesso',inside:'Pessoas atualmente dentro',
  private:'Veículos particulares',fleet:'Viaturas do quartel',external:'Veículos externos',
  history:'Histórico de movimentações',book:'Encarregado de Motoristas',
  comandante_guarda:'Comandante da Guarda',deputy:'Adjunto de Serviço'
};
const paths={
  service:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 1 0 0 8 M22 21v-2a4 4 0 0 0-3-3.9 M16 3.2a4 4 0 0 1 0 7.6',
  access:'M4 7h16m-5-5 5 5-5 5 M20 17H4m5 5-5-5 5-5',
  inside:'M3 21V9l9-7 9 7v12H3 M12 14a2.5 2.5 0 1 0 0-5 2.5 2.5 0 1 0 0 5 M7 21v-1a5 4 0 0 1 10 0v1',
  private:'M3 16v-5l3-6h12l3 6v5H3 M3 11h18 M5 16v3 M19 16v3 M6 13.5h1 M17 13.5h1',
  fleet:'M2 17V6h12v11H8 M14 9h4l4 5v3h-2 M14 17h2 M6 19a2 2 0 1 0 0-4 2 2 0 1 0 0 4 M18 19a2 2 0 1 0 0-4 2 2 0 1 0 0 4 M6 3h4 M17 10v3h4',
  external:'M2 9h7 M6 6l3 3-3 3 M11 6h8l3 6v5H5v-2 M12 12h10 M8 17v2 M20 17v2 M18 14.5h1',
  history:'M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l3 2',
  comandante_guarda:'M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5z M8 10h8 M9 13h6',
  deputy:'M6 3h14v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 3v18 M11 8h6 M11 12h6 M11 16h4',
  book:'M5 3h14v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2 M3 19a2 2 0 0 1 2-2h14 M8 8h7 M8 12h5',
  crews:'M4 14v-1a8 8 0 0 1 5-7.4 M15 5.6a8 8 0 0 1 5 7.4v1 M9 11l.6-7h4.8l.6 7 M3 14h18a1 1 0 0 1 1 1v2H2v-2a1 1 0 0 1 1-1z M6 17v3h12v-3',
  apps:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'
};
function icon(key) {
  const make=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
  const svg=make('svg'),path=make('path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',paths[key]||paths.book);
  svg.append(path);return svg;
}
const peopleView=k=>['access','inside','history'].includes(k);
const counts={'people-inside':'inside','private-inside':'private','fleet-list':'fleet','external-list':'external'};
export function summaryCount(key,page) {
  if(key==='inside'||key==='private'){
    if(Number.isSafeInteger(page.total)&&page.total>=0)return String(page.total);
    return page.cursor && page.rows?.length?page.rows.length+'+':'';
  }
  if(key==='fleet'){
    const inside=page.rows.filter(row=>row.inside).length;
    return inside+' dentro · '+(page.rows.length-inside)+' fora';
  }
  return String(page.rows.length);
}

export function createServiceBoard({node,div,duty,people,panels,team,civilLabel,localTime,request,remember}) {
  const root=div('service-list'),blocks=new Map(),reads=new Map();
  root.id='service-board';
  const guard=onWatch(team.roles);
  const retain=remember?.date===team.date && remember.guard===guard;
  let mode=retain?remember.mode:'individual',disposed=false,totalsStarted=false;
  let recentFleet=null,autoVtr;
  let direction=retain && remember.direction==='saida'?'saida':'entrada';
  const live=()=>!disposed;
  const busy=()=>duty.busy()||people.busy()||Object.values(panels).some(p=>p.busy());
  const titleBar=(key,text)=>node('summary','sb-head',icon(key),node('span','sb-label',text),node('span','sb-count'));
  function add(key,expanded=false) {
    const head=titleBar(key,titles[key]),body=div('sb-body');
    const el=node('details','sb-block',head,body);
    el.dataset.block=key;head.dataset.peopleTab=key;
    el.open=expanded;
    const part={key,el,head,body,count:head.lastChild,version:0,ready:false,loading:false};
    blocks.set(key,part);root.append(el);
    return part;
  }
  function reveal(part) {
    part.el.open=true;
    rememberOpen(part.el);
    part.head.focus({preventScroll:true});
    part.el.scrollIntoView({block:'start'});
  }
  const isOpen=key=>retain && remember.open.includes(key);
  const teamBlock=add('service',duty.pending() ||
    (!guard && !!remember?.focusTeam) || isOpen('service'));
  const posts=team.roles.filter(r=>!r.role.startsWith('toque_'));
  const mine=posts.filter(r=>r.mine||r.coverage?.mine);
  teamBlock.count.textContent=guard?'Guarda da hora':civilLabel(team.date);
  duty.render(teamBlock.body,team,{standaloneCrews:true});
  // Reuse the personal list and its verified total, including incomplete pages.
  const myBooks=teamBlock.body.querySelector('details.duty-past');
  if(myBooks){
    const header=myBooks.querySelector('summary');
    myBooks.classList.add('sb-block');
    header.classList.add('sb-head');
    header.firstElementChild.classList.add('sb-label');
    header.lastElementChild.classList.add('sb-count');
    header.prepend(icon('book'));
  }
  // Warnings (including incomplete totals) must be readable even on the grid.
  root.prepend(...teamBlock.body.querySelectorAll(':scope > .duty-note'));

  // Keep one live details element per area. Its summary becomes the shortcut
  // when folded, so opening another area never rebuilds a form or a receipt.
  const openedByUser=new Set();
  function rememberOpen(el){
    openedByUser.delete(el);
    openedByUser.add(el);
  }
  function returnToShortcuts(el){
    openedByUser.delete(el);
    el.open=false;
    el.querySelector('summary').focus({preventScroll:true});
    el.scrollIntoView({block:'nearest'});
  }
  function backWithin(){
    for(const el of [...openedByUser].reverse()){
      if(!el.open||el.hidden)continue;
      if(!busy())returnToShortcuts(el);
      return true;
    }
    return false;
  }
  function setupSummary(el,shortLabel){
    const head=el.querySelector('summary');
    if(shortLabel){
      el.classList.add('sb-tile');
      const full=head.querySelector('.sb-label')||head.querySelector('span');
      full.classList.add('sb-label');
      full.after(node('span','sb-short',shortLabel));
      head.setAttribute('aria-label',head.getAttribute('aria-label')||full.textContent);
    }
    const back=node('span','sb-back',icon('apps'),'Atalhos');
    back.setAttribute('aria-hidden','true');
    head.append(back);
    head.addEventListener('click',event=>{
      if(event.defaultPrevented||!live())return;
      if(el.open){
        openedByUser.delete(el);
      }else rememberOpen(el);
      // Wait until the native toggle has changed the grid position.
      requestAnimationFrame(()=>{
        if(live() && el.isConnected && !el.hidden)
          el.scrollIntoView({block:el.open?'start':'nearest'});
      });
    });
  }
  function setupShortcuts(){
    const previous=myBooks||node('details','sb-block',
      titleBar('book','Meus livros em aberto'),node('p','sb-wait',
        team.previousIncomplete?'A lista de livros está incompleta. Use Atualizar para conferir.':'Nenhum livro em aberto.'));
    previous.dataset.block='previous';
    if(!retain){crews.open=false;previous.open=false;}
    const groups=[
      ['Equipe e livros',[[teamBlock.el,'Equipe de serviço'],[crews,'Guarnições'],[previous,'Meus livros']]],
      ['Controle de acesso',[[blocks.get('access').el,'Registrar acesso'],[blocks.get('inside').el,'Pessoas dentro'],[blocks.get('history').el,'Histórico']]],
      ['Veículos',[[blocks.get('fleet').el,'Viaturas'],[blocks.get('private').el,'Particulares'],[blocks.get('external').el,'Externos']]]
    ];
    for(const [label,items] of groups){
      root.append(node('h3','sb-group',label));
      for(const [el,shortLabel] of items){
        setupSummary(el,shortLabel);
        root.append(el);
      }
    }
    root.append(node('h3','sb-quick','Atalhos'));
  }

  // The same ownership rules that mounted the book govern its shortcut.
  // An unresolved draft is a recovery action, never a new duty assignment.
  function highlight(part,role){
    const {el,head,key}=part;
    const old=role?.started && role.started<team.date;
    const status=!role?(panels[key].pending()?'Conferir envio':'Revisar rascunho'):
      role.until?'Encerramento confirmado':old?'Serviço anterior':'Em serviço';
    el.classList.add('sb-role');
    if(role)head.dataset.sbBook=key;
    else el.classList.add('sb-recovery');
    const label=head.querySelector('.sb-label');
    const info=div('sb-role-name',node('small','',status));
    label.before(info);
    info.append(label);
    head.append(node('span','sb-cta',role?'Abrir livro':'Conferir'));
    setupSummary(el);
  }
  function watchStatus(){
    const b=action('Ver equipe',()=>{if(live()&&!busy())reveal(teamBlock);});
    const label=team.roles.find(r=>r.role==='guarda')?.coverage?.mine?'Em cobertura':'Em serviço';
    const bar=div('sb-watch',icon('comandante_guarda'),div('sb-role-name',
      node('small','',label),node('strong','','Guarda da hora')),b);
    root.prepend(bar);
  }

  // Share the first page between the individual search and the list, and
  // between badge reads and a block expanded while that read is in flight.
  // Never store paginated results, mutating requests, or receipts here.
  function read(view,body) {
    const key=counts[view];
    if(!key || body.query || body.cursor)return request(view,body);
    if(reads.has(key))return reads.get(key);
    if(key==='fleet')recentFleet=null;
    const job=request(view,body).then(page=>{
      if(live() && reads.get(key)===job){
        if(page.date && page.date!==team.date)throw Object.assign(Error(),{code:'STALE'});
        const total=summaryCount(key,page);
        // The count already uses the full, authorized fleet for this service.
        if(key==='fleet')recentFleet={page,at:Date.now()};
        const {head,count}=blocks.get(key);
        const label=total && ['private','external'].includes(key)?total+' dentro':total;
        const prefix=label.match(/^\d+\+?/)?.[0]||'';
        count.replaceChildren(prefix);
        if(label!==prefix)count.append(node('span','sb-count-detail',label.slice(prefix.length)));
        head.setAttribute('aria-label',titles[key]+(label?' · '+label:''));
      }
      return page;
    }).finally(()=>{if(reads.get(key)===job)reads.delete(key);});
    reads.set(key,job);
    return job;
  }
  const controller=key=>peopleView(key)?people:panels[key];
  function retire(part) {
    part.version++;part.ready=part.loading=false;
    part.updateDirection=null;
    controller(part.key).suspend(part.key);
    part.mount.replaceChildren();
  }
  function load(part,force=false) {
    if(disposed || !part.mount || (!force && (part.ready || part.loading)))return;
    if(part.loading||part.ready)retire(part);
    const {key,mount}=part,panel=controller(key),version=++part.version;
    part.loading=true;
    mount.setAttribute('aria-busy','true');
    mount.replaceChildren(node('p','sb-wait','Consultando…'));
    const active=()=>live() && part.version===version;
    async function run(){
      try {
        const recent=key==='fleet' && !force && recentFleet && Date.now()-recentFleet.at<15000;
        const data=recent?recentFleet.page:peopleView(key)?await people.initial(key,force):await panel.initial(force);
        if(!active())return;
        const responseDay=data?.date||data?.garage?.date;
        if(responseDay && responseDay!==team.date)throw Object.assign(Error(),{code:'STALE'});
        const content=document.createDocumentFragment();
        if(part.fromAccess && !panel.pending()) {
          const label=node('strong','');
          const clear=action('Ver todos',()=>go(key,true,{all:true}));
          content.append(div('sb-filter',label,clear));
          const update=panel.render(content,data,key,direction);
          part.updateDirection=()=>{
            if(label.dataset.direction===direction)return;
            label.textContent=direction==='entrada'?'Entrada':'Saída';
            label.dataset.direction=direction;
            update?.(direction);
          };
          part.updateDirection();
        } else panel.render(content,data,key);
        mount.replaceChildren(content);
        part.ready=true;part.at=key==='fleet' && recentFleet?recentFleet.at:Date.now();
        if(key==='access' && data.canWrite)void fillCounts();
      } catch(error) {
        if(!active())return;
        const denied=error.code==='MODULE_DENIED';
        const label=error.code==='STALE'?'O serviço mudou. Use Atualizar para conferir.':
          denied?'Sua função atual não permite esta consulta.':'Não foi possível carregar este bloco.';
        mount.replaceChildren();
        panel.feedback(mount,key);
        const box=div('sb-problem',node('span','',label));
        const retry=node('button','pp-btn plain','Tentar novamente');
        retry.onclick=()=>{if(active() && !busy())load(part,true);};
        box.append(retry);
        mount.append(box);
        part.count.textContent='';
        if(Object.values(counts).includes(key))part.head.setAttribute('aria-label',titles[key]);
      } finally {
        if(active()){part.loading=false;mount.setAttribute('aria-busy','false');}
      }
    }
    void run();
  }

  const pendingKey=()=>people.pendingView()||['private','fleet','external','book','deputy','comandante_guarda'].find(key=>panels[key].pending());
  const action=(label,fn)=>{
    const b=node('button','',label);b.type='button';b.onclick=fn;return b;
  };
  const keepFleet=part=>panels.fleet.pending() || part.mount.querySelector('input:checked') ||
    part.mount.querySelector('input[type=search]')?.value;
  function refreshOnOpen(part) {
    return part.ready && part.key!=='history' && Date.now()-part.at>30000 &&
      !(part.key==='fleet' && keepFleet(part)) &&
      !(part.key==='comandante_guarda' && panels.comandante_guarda.unsaved());
  }
  function autoVisible(){
    return mode==='auto' && blocks.get('access').el.open;
  }
  function syncFleet(showList=false){
    const access=blocks.get('access');
    if(!live() || !root.isConnected || busy())return;
    // Keep independent consultation blocks when not working on the Auto/VTR form.
    for(const key of ['fleet','external']){
      const part=blocks.get(key);
      part.el.hidden=autoVisible();
      if(!part.el.hidden && part.el.open)load(part,refreshOnOpen(part));
    }
    if(!autoVisible())return;
    autoVtr.show(direction);
    if(showList && window.innerHeight-autoVtr.el.getBoundingClientRect().top<340)
      access.el.scrollIntoView({block:'start'});
  }
  function buildAccess(part) {
    autoVtr=panels.fleet.createAuto({date:team.date,external:panels.external,feedback:panels.fleet.feedback,
      live,icon,blocked:()=>duty.pending() || !!pendingKey(),read:key=>{
        if(key==='fleet' && recentFleet && Date.now()-recentFleet.at<15000)return Promise.resolve(recentFleet.page);
        return read(key+'-list',{});
      }});
    const choices=div('sb-modes'),auto=div('sb-auto',autoVtr.el);
    choices.setAttribute('role','group');choices.setAttribute('aria-label','Forma do registro');
    const directions=div('sb-directions');
    directions.setAttribute('role','group');directions.setAttribute('aria-label','Tipo de movimentação');
    function selectDirection(value){
      direction=value;
      for(const btn of directions.children)btn.setAttribute('aria-pressed',String(btn.dataset.accessDirection===value));
      people.setDirection(value);
      for(const block of blocks.values())block.updateDirection?.();
    }
    for(const [value,label] of [['entrada','Entrada'],['saida','Saída']]){
      const b=action(label,()=>{
        if(!live() || busy())return;
        if(direction!==value){
          if(!autoVtr.canChange())return;
          if(mode!=='auto')autoVtr.invalidate();
          selectDirection(value);
        }
        if(mode==='auto')syncFleet(true);
      });
      b.dataset.accessDirection=value;directions.append(b);
    }
    selectDirection(direction);
    function setMode(next){
      mode=next;
      for(const btn of choices.children)btn.setAttribute('aria-pressed',String(btn.dataset.accessMode===next));
      auto.hidden=mode!=='auto';
      part.mount.hidden=!auto.hidden;
      syncFleet(true);
      if(!part.mount.hidden && part.el.open && root.isConnected)load(part);
    }
    for(const [key,label] of [['individual','Individual'],['auto','Auto/VTR']]){
      const b=action(label,()=>{if(live() && !busy())setMode(key);});
      b.dataset.accessMode=key;b.prepend(icon(key==='auto'?'fleet':'service'));choices.append(b);
    }
    const privateLink=action('Veículos particulares',()=>go('private',false,{fromAccess:true}));
    privateLink.dataset.accessTarget='private';privateLink.prepend(icon('private'));
    auto.append(div('sb-targets',privateLink));
    const movement=div('sb-movement',node('span','','Tipo de movimentação'),directions);
    part.body.prepend(choices,movement,auto);
    part.setMode=setMode;
    setMode(people.pendingView()==='access'?'individual':mode);
  }
  function section(key) {
    const part=add(key,pendingKey()===key || (retain?isOpen(key):key==='access' && guard));
    part.mount=div('sb-content');
    part.body.append(part.mount);
    if(key==='access')buildAccess(part);
    part.el.ontoggle=()=>{
      if(key==='access')syncFleet();
      if(!live() || !part.el.open || part.el.hidden || part.mount.hidden)return;
      if(!busy())load(part,refreshOnOpen(part));
    };
    return part;
  }
  for(const key of ['access','inside','private','fleet','external','history'])section(key);
  const crews=duty.crews(team.date);
  crews.classList.add('sb-block');crews.dataset.block='crews';
  const crewHead=crews.querySelector('summary');
  crewHead.prepend(icon('crews'));crewHead.classList.add('sb-head');
  root.append(crews);

  // Only show the participant's own operational tools. The administrator's
  // read-only view has a separate lifecycle and never uses these controls.
  const driver=mine.find(r=>r.role==='encarregado_motoristas');
  const deputy=mine.find(r=>r.role==='adjunto');
  const commander=mine.find(r=>r.role==='comandante_guarda' && r.started===team.date);
  if(driver || panels.book.pending())highlight(section('book'),driver);
  if(deputy || panels.deputy.unsaved())highlight(section('deputy'),deputy);
  if(commander || panels.comandante_guarda.unsaved())highlight(section('comandante_guarda'),commander);
  if(guard)watchStatus();
  setupShortcuts();
  const reminder=div('sb-reminder');
  root.prepend(reminder);
  function warn(){
    const key=pendingKey();
    autoVtr.validate();
    reminder.replaceChildren();
    // The team and books can be visible together. Guard both ways to close
    // a book while it has an unresolved receipt or an Adjunto draft.
    for(const [role,book] of [['encarregado_motoristas',panels.book],['adjunto',panels.deputy]]){
      for(const b of root.querySelectorAll('.'+role+' [data-duty-action]')){
        b.disabled=duty.pending() || (role==='adjunto'?book.unsaved():book.pending());
      }
    }
    for(const b of root.querySelectorAll('.comandante_guarda [data-duty-action="close"]')){
      b.disabled=duty.pending() || panels.comandante_guarda.unsaved() || panels.comandante_guarda.busy();
    }
    if(!key)return;
    const button=action('Conferir envio',()=>{
      if(autoVisible() && ['fleet','external'].includes(key))reveal(blocks.get('access'));
      else go(key);
    });
    reminder.append(div('pp-message','Há uma confirmação pendente em '+titles[key]+'. ',button));
  }
  function go(key,force=false,options={}) {
    const part=blocks.get(key);
    if(!live()||!part || busy())return;
    if(key==='access')part.setMode('individual');
    if(options.fromAccess || options.selected || options.all || (options.movement && key!=='fleet'))
      part.fromAccess=!!options.fromAccess;
    if(!force)reveal(part);
    const vehicles=options.auto?['fleet','external']:['fleet','external'].includes(key)?[key]:[];
    if(vehicles.length && force){
      if(vehicles.includes('fleet'))recentFleet=null;
      for(const k of vehicles)reads.delete(k);
      autoVtr.invalidate(key==='external' && !options.auto && autoVisible());
    }
    if(options.movement){
      // Trips can change the presence of multiple people. A response that
      // started before the confirmation must not restore the old count.
      people.resetSearch();
      const changed=[key,...vehicles,'inside','access'];
      const vehicle=['fleet','external','private'].includes(key);
      const historyGroups=options.auto?['fleet','external']: [vehicle?key:''];
      if((key==='comandante_guarda' || peopleView(key) || vehicle) &&
         (!blocks.get('history').el.open || !historyGroups.every(group=>people.refreshHistory(group))))changed.push('history');
      for(const k of new Set(changed)){
        const slot=blocks.get(k);
        reads.delete(k);
        if(k!=='comandante_guarda'){
          slot.count.textContent='';
          slot.head.setAttribute('aria-label',titles[k]);
        }
        retire(slot);
      }
      for(const k of new Set(changed)){
        const slot=blocks.get(k);
        if(slot.el.open && !slot.el.hidden && !slot.mount.hidden)load(slot,true);
      }
      if(!blocks.get('inside').el.open && !reads.has('inside'))
        void read('people-inside',{query:'',cursor:null}).catch(()=>{});
    } else if(vehicles.length && force && autoVisible()){
      for(const k of vehicles)retire(blocks.get(k));
    } else load(part,force || !!options.selected || !!options.fromAccess);
    if(vehicles.length && force && autoVisible())autoVtr.show(direction);
    warn();
  }
  async function fillCounts(){
    if(totalsStarted)return;
    totalsStarted=true;
    // Use the existing lists sequentially, behind the guard's main search.
    // A missing count is unknown and must not be shown as zero.
    for(const [view,key] of Object.entries(counts)){
      if(!live())return;
      const part=blocks.get(key);
      if(part.count.textContent || part.el.open)continue;
      const args=key==='inside'?{query:'',cursor:null}:key==='private'?{cursor:null}:{};
      try{await read(view,args);}catch{/* Keep the individual retry in the block. */}
    }
  }
  function start(){
    warn();
    syncFleet();
    for(const p of blocks.values()){
      if(p.mount && p.el.open && !p.el.hidden && !p.mount.hidden && !p.loading)load(p,retain);
    }
    if(guard)void fillCounts();
  }
  // An edited plan changes the people suggested for the next departure.
  // Keep the other panels mounted and never rebuild an in-progress convoy.
  function crewChanged(){
    if(!live())return;
    recentFleet=null;
    reads.delete('fleet');
    const part=blocks.get('fleet');
    if(autoVtr.dirty() || panels.fleet.unsaved() || keepFleet(part))return;
    retire(part);
    autoVtr.invalidate();
    if(autoVisible())syncFleet();
    else if(part.el.open && !part.el.hidden)load(part,true);
  }
  function dispose() {
    disposed=true;reads.clear();recentFleet=null;autoVtr.dispose();
    for(const part of blocks.values()){
      if(part.mount)retire(part);
    }
  }
  function capture(focusTeam=false){
    const open=Array.from(blocks.values()).filter(b=>b.el.open).map(b=>b.key);
    if(focusTeam)open.push('service');
    return {date:team.date,guard,mode,direction,open,focusTeam};
  }
  return {root,start,go,dispose,capture,backWithin,read,warn,crewChanged,autoDirty:autoVtr.dirty,
    has:key=>live() && blocks.has(key),
    editing:()=> (root.contains(document.activeElement) && document.activeElement.matches('input,textarea,select')) ||
      !!root.querySelector('details[open][data-block="history"], details.duty-past[open], .vh-check input:checked') ||
      [...root.querySelectorAll('details[open] input[type=search]')].some(field=>field.value.trim())};
}
