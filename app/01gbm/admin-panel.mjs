// The catalogue describes the areas available in the existing Central.
// Section names are separately granted and rechecked by the pilot on each read.
const blocks={
  swaps:['Permutas','Aguardando análise','M3 7h17l-4-4m4 4-4 4M21 17H4l4 4m-4-4 4-4'],
  returns:['Retornos','Hoje e próximos 7 dias','M3 12h12m-5-5 5 5-5 5M15 3h5v18h-5'],
  schedules:['Escalas','Pendências de hoje a 7 dias','M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 15l2 2 5-4'],
  books:['Meus livros','Encerramentos em aberto','M12 6C9 4 6 4 2 5v14q5-2 10 1 5-3 10-1V5q-6-1-10 1v14']
};
const none={returns:'Nenhum retorno previsto.',schedules:'Nenhuma pendência no período.',books:'Você não tem livros a encerrar.'};

function icon(d){
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',d);
  svg.append(path);
  return svg;
}

function catalogue(permissions,expanded,{node,div,pill}){
  const groups=new Map();
  for(const {group,title,edit} of permissions){
    if(!groups.has(group))groups.set(group,node('article','card',node('h3','',group)));
    groups.get(group).append(div('row',node('span','',title),edit?pill('Edição'):pill('Consulta','blue')));
  }
  const details=node('details','bn-admin-rights',
    node('summary','', 'Meus acessos na Central',node('span','',String(permissions.length))),
    div('tiles',...groups.values()));
  details.open=expanded;
  return details;
}

export function renderAdminPanel(content,data,ui){
  const {node,div,current,query,civilLabel}=ui;
  const sections=Object.keys(blocks).filter(k=>data.sections?.includes(k));
  if(!data.permissions.length){
    content.append(node('p','empty','Você não tem áreas administrativas liberadas. Volte ao Início para acessar sua escala, seus RAS e suas permutas ou abra Serviço.'));
    return;
  }
  const grid=div('bn-admin-grid');
  const body=div('bn-admin-details');
  const root=div('bn-admin',grid,body,catalogue(data.permissions,!sections.length&&!data.wings&&!data.vacations&&!data.support?.length,ui));
  if(data.personnel||data.wings||data.vacations||data.support?.length||sections.includes('schedules')){
    const shortcuts=div('bn-admin-military');
    const add=(view,title,caption,shape)=>{
      const action=node('button','',icon(shape),node('span','',node('strong','',title),node('small','',caption)),
        icon('M9 6l6 6-6 6'));
      action.type='button';
      action.dataset.militaryView=view;
      action.onclick=()=>ui.openPersonnel(view);
      shortcuts.append(action);
    };
    if(data.personnel?.directory)add('personnel','Efetivo',ui.pendingProfile?'Conferir cadastro pendente':'Lista e fichas dos militares',
      'M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7.5M22 21v-2a5 5 0 0 0-4-5');
    if(data.personnel?.leaves)add('leaves','Afastamentos',ui.pendingLeave?'Conferir tentativa pendente':'Consultar por RG',
      'M9 5H4v16h16V5h-5M9 3h6v4H9zM8 12h8M8 16h5');
    if(data.vacations)add('vacations','Férias',ui.pendingVacation?'Conferir lote pendente':'Planejamento anual',
      'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-14 5 3 3 6-5');
    if(data.wings)add('wings','Mapa das Alas',ui.pendingMap?'Conferir operação pendente':'Distribuição vigente',
      'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16');
    if(data.wings&&!ui.pendingMap)add('wings-planning','Planejamento mensal','Mapa das Alas por data',
      'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm2-2v4m10-4v4M3 10h18m-14 5 3 3 6-5');
    if(data.support?.includes('expediente'))add('expediente','Expediente 24h',
      ui.supportPending?.has('expediente')?'Conferir envio pendente':'Serviços por mês',
      'M3 21h18M5 21V3h10v18m0-13h4v13M8 7h4M8 11h4M8 15h4');
    if(data.support?.includes('oncall'))add('oncall','Sobreavisos',
      ui.supportPending?.has('oncall')?'Conferir envio pendente':'Militares por dia e função',
      'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 7v5l4 2');
    if(sections.includes('schedules'))add('daily','Montar Escala',
      ui.supportPending?.has('daily')?'Conferir envio pendente':'Distribuição e guarda do dia',
      'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 15l2 2 5-4');
    if(sections.includes('schedules'))add('extras','Serviços Extras',
      ui.supportPending?.has('extras')?'Conferir envio pendente':'Calendário e reforços de 24h',
      'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M12 13v5M9.5 15.5h5');
    root.prepend(shortcuts);
  }
  if(!sections.length){grid.hidden=true;body.hidden=true;}
  content.append(root);

  function drawList(holder,section,result){
    const {today,items,partial}=result;
    const list=node('ul','bn-admin-list');
    for(const item of items){
      const when=node('time','',civilLabel(item.date));
      when.dateTime=item.date;
      const row=node('li','',when,node('span','',item.name||item.title||item.status));
      if(section==='returns'){
        const days=(Date.parse(item.date)-Date.parse(today))/86400000;
        if(days<=3){
          row.className=days<=1?'urgent':'soon';
          row.append(node('strong','',days===0?'Hoje':days===1?'Amanhã':'Em '+days+' dias'));
        }
      }
      list.append(row);
    }
    holder.replaceChildren();
    if(items.length)holder.append(list);
    else if(!partial)holder.append(node('p','bn-admin-note',none[section]));
    if(partial)holder.append(node('p','bn-admin-note','Consulta parcial. Pode haver outros registros.'));
  }

  const queue=[];
  for(const section of sections){
    const [name,description,d]=blocks[section];
    const isSwap=section==='swaps';
    const count=node('strong','bn-admin-count','…');
    const lead=node('span','bn-admin-lead',icon(d),node('span','',name));
    const detail=node('span','bn-admin-caption',description);
    const button=node('button','bn-admin-tile',lead,node('span','bn-admin-middle',count,detail));
    button.type='button';
    button.dataset.adminTile=section;
    count.setAttribute('aria-live','polite');
    const footer=node('span','bn-admin-link',isSwap?(data.editSwaps?'Gerenciar permutas':'Consultar permutas'):'Ver detalhes',
      icon(isSwap?'M5 12h14m-6-6 6 6-6 6':'M6 9l6 6 6-6'));
    button.append(footer);
    grid.append(button);
    const holder=div('bn-admin-body',node('p','bn-admin-note','Consultando…'));
    const box=node('details','bn-admin-box',node('summary','',name),holder);
    if(isSwap){
      button.addEventListener('click',ui.open);
      if(ui.pending){
        const check=node('button','bn-admin-check','Conferir decisão de permuta pendente');
        check.type='button';
        check.addEventListener('click',ui.open);
        grid.before(check);
      }
    }else{
      box.id='admin-'+section;
      button.setAttribute('aria-controls',box.id);
      button.addEventListener('click',()=>{
        box.open=true;
        box.querySelector('summary').focus({preventScroll:true});
        box.scrollIntoView({block:'nearest'});
      });
      body.append(box);
    }
    async function load(){
      if(!current() || button.getAttribute('aria-busy')==='true')return;
      button.setAttribute('aria-busy','true');
      count.textContent='…';
      detail.textContent=description;
      try{
        const result=await (isSwap?query('admin-swaps',{period:'upcoming',summary:true}):query('admin-panel',{section}));
        if(!current())return;
        if(isSwap){
          if(!Number.isSafeInteger(result.pending)||result.pending<0)throw Error();
          count.textContent=String(result.pending);
        }else{
          if(result.section!==section||!Array.isArray(result.items))throw Error();
          drawList(holder,section,result);
          count.textContent=String(result.items.length)+(result.partial?'+':'');
          if(section==='returns' && result.items.length)box.open=true;
        }
      }catch(error){
        if(!current())return;
        count.textContent='—';
        detail.textContent=error.code==='MODULE_DENIED'?'Sem acesso':'Consulta indisponível';
        if(!isSwap){
          const retry=node('button','bn-admin-retry','Tentar novamente');
          retry.type='button';
          retry.addEventListener('click',load);
          holder.replaceChildren(node('p','bn-admin-note',detail.textContent+'.'),retry);
        }
      }finally{button.removeAttribute('aria-busy');}
    }
    queue.push(load);
  }
  // Keep slow sources independent without starting four permission checks at once.
  async function next(){
    while(current() && queue.length)await queue.shift()();
  }
  void next();
  void next();
}
