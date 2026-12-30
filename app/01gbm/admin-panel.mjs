// The catalogue describes the areas available in the existing Central.
// Section names are separately granted and rechecked by the pilot on each read.
const blocks={
  swaps:['Permutas','Aguardando análise','M3 7h17l-4-4m4 4-4 4M21 17H4l4 4m-4-4 4-4'],
  returns:['Retornos','Hoje e próximos 7 dias','M3 12h12m-5-5 5 5-5 5M15 3h5v18h-5'],
  schedules:['Escalas','Pendências de hoje e dos próximos 7 dias','M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 15l2 2 5-4'],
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
    node('summary','',icon('M4 10h16v11H4zM7 10V7a5 5 0 0 1 10 0v3m-5 5v2'),'Meus acessos na Central',
      node('span','',String(permissions.length)),icon('M9 6l6 6-6 6')),
    div('tiles',...groups.values()));
  details.open=expanded;
  return details;
}

// Visibility belongs to individual screens. A shortcut never grants its sibling's access.
export function rasGroups(rights=[]){
  const has=(key,edit=false)=>rights.some(g=>g.area==='ras.'+key && (!edit||g.edit===true));
  const admin=has('administracao');
  const groups=[
    ['Fila e Saldos','M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12',[
      [has('fila'),'queue','Fila contínua'],[has('saldos'),'balances','Saldos']]],
    ['Oportunidades','M3 6h18v15H3zM7 3v6m10-6v6M3 11h18m-12 5 2 2 4-4',[
      [admin||has('oportunidades'),'slots','Oportunidades'],[has('administracao',true),'direct','Concessão direta']]],
    ['Aptidão','M12 2 3 6v6q1 7 9 10 8-3 9-10V6ZM8 12l3 3 5-6',[
      [has('aptidao'),'fitness','Aptidão']]],
    ['Histórico','M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l3 2',[
      [has('historico'),'history','Histórico'],[admin,'cancellations','Cancelamentos']]],
    ['Cotas e Ciclos','M3 5h18v15H3zM3 10h18m-10 0v10M3 15h18',[
      [admin,'budget','Cotas'],[admin,'cycle','Ciclos']]],
    ['Relatórios','M3 3v18h18M8 16v-4m5 4V5m5 11V9',[
      [has('relatorios'),'reports','Relatórios']]]
  ];
  return groups.flatMap(([label,path,items])=>{
    const sections=items.filter(([allowed])=>allowed).map(([,id,label])=>({id:'admin-ras-'+id,label}));
    if(!sections.length)return [];
    return [{id:sections[0].id,label:sections.length===1?sections[0].label:label,path,sections}];
  });
}

async function cancellationCount(button,{current,node,query}){
  if(!current())return;
  const detail=node('span','bn-admin-sr','Consultando cancelamentos pendentes');
  detail.setAttribute('aria-live','polite');
  button.append(detail);
  try{
    const result=await query('admin-ras-read',{action:'getRasCancellationRequestsAdmin',args:[],summary:true});
    if(!current())return;
    if(!Number.isSafeInteger(result?.pending)||result.pending<0||typeof result.partial!=='boolean')throw Error();
    if(!result.pending){detail.remove();return;}
    const count=String(result.pending)+(result.partial?'+':'');
    const badge=node('strong','bn-admin-count bn-ras-count',count);
    badge.setAttribute('aria-hidden','true');
    button.append(badge);
    button.title=detail.textContent=count+(count==='1'?' cancelamento aguardando análise':' cancelamentos aguardando análise');
  }catch(error){
    if(!current())return;
    if(error?.code==='MODULE_DENIED'){detail.remove();return;}
    button.title=detail.textContent='Contagem de cancelamentos indisponível. Use Atualizar para conferir.';
    const notice=node('span','bn-admin-count','—');
    notice.setAttribute('aria-hidden','true');
    button.append(notice);
  }
}

export function renderAdminPanel(content,data,ui){
  const {node,div,current,query,civilLabel}=ui;
  const sections=Object.keys(blocks).filter(k=>data.sections?.includes(k));
  if(!data.permissions.length){
    content.append(node('p','empty','Você não tem áreas administrativas liberadas. Volte ao Início para acessar sua escala, seus RAS e suas permutas ou abra Serviço.'));
    return;
  }
  const root=div('bn-admin');
  const military=div('bn-admin-grid'),scales=div('bn-admin-grid');
  const indicators=div('bn-admin-indicators'),body=div('bn-admin-details');
  function group(key,name,grid,action){
    if(!grid.childElementCount)return;
    const heading=node('h2','',name);
    heading.id='bn-admin-'+key;
    const header=div('bn-admin-heading',heading);
    if(action)header.append(action);
    const section=node('section','bn-admin-group',header,grid);
    section.dataset.adminGroup=key;
    section.setAttribute('aria-labelledby',heading.id);
    root.append(section);
    return section;
  }
  function shortcut(grid,title,shape,action){
    const button=node('button','bn-admin-shortcut',icon(shape),node('span','bn-admin-name',title));
    button.type='button';
    button.addEventListener('click',action);
    grid.append(button);
    return button;
  }
  function add(grid,view,title,shape,pending){
    const button=shortcut(grid,title,shape,()=>ui.openPersonnel(view));
    button.dataset.militaryView=view;
    if(pending || ui.supportPending?.has(view)){
      button.append(node('small','bn-admin-pending',pending||'Conferir envio pendente'));
    }
    return button;
  }
  if(data.personnel?.directory)add(military,'personnel','Efetivo',
    'M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7.5M22 21v-2a5 5 0 0 0-4-5',
    ui.pendingProfile && 'Conferir cadastro pendente');
  if(data.personnel?.leaves)add(military,'leaves','Afastamentos',
    'M8 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3M8 2h8v5H8zM12 11v7m-3.5-3.5h7',
    ui.pendingLeave && 'Conferir tentativa pendente');
  if(data.vacations)add(military,'vacations','Férias',
    'M16.6 12a4.6 4.6 0 1 1-9.2 0 4.6 4.6 0 1 1 9.2 0M12 2v2m7.07.93-1.42 1.42M22 12h-2m-.93 7.07-1.42-1.42M12 22v-2m-7.07-.93 1.42-1.42M2 12h2M4.93 4.93l1.42 1.42',
    ui.pendingVacation && 'Conferir lote pendente');
  group('military','Militares',military);

  // Each entry uses its own grant. Planning opens directly without syncing the live map.
  let planning,swaps;
  if(sections.includes('schedules'))add(scales,'daily','Montar escala',blocks.schedules[2]);
  if(data.wings){
    add(scales,'wings','Mapa das Alas','M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16',
      ui.pendingMap && 'Conferir operação pendente');
    if(!ui.pendingMap){
      planning=node('button','bn-admin-plan','Planejamento mensal',icon('M9 6l6 6-6 6'));
      planning.type='button';
      planning.dataset.militaryView='wings-planning';
      planning.addEventListener('click',()=>ui.openPersonnel('wings-planning'));
    }
  }
  if(sections.includes('swaps')){
    swaps=shortcut(scales,blocks.swaps[0],blocks.swaps[2],ui.open);
    if(ui.pending){
      const check=node('button','bn-admin-check','Conferir decisão de permuta pendente');
      check.type='button';
      check.addEventListener('click',ui.open);
      root.prepend(check);
    }
  }
  if(data.support?.includes('expediente')){
    const shift=add(scales,'expediente','Expediente',
      'M4 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM8 7V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v3M2 12q10 5 20 0m-10 1v3');
    shift.title='Expediente 24h';
  }
  if(data.support?.includes('oncall'))add(scales,'oncall','Sobreavisos',
    'M5 10a7 7 0 0 1 14 0c0 4.5 2 5 2 7H3c0-2 2-2.5 2-7Zm5 10q2 3 4 0M12 2v1');
  if(sections.includes('schedules'))add(scales,'extras','Serviços extras',
    'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M12 13v5M9.5 15.5h5');
  group('scales','Escalas',scales,planning);

  const ras=div('bn-admin-grid');
  let cancellations;
  for(const option of ui.rasGroups){
    const pending=option.sections.some(s=>s.id===ui.pendingRas);
    const tile=add(ras,pending?ui.pendingRas:option.id,option.label,option.path,pending && 'Conferir envio');
    if(option.sections.some(s=>s.id==='admin-ras-cancellations'))cancellations=tile;
  }
  group('ras','Controle de RAS',ras);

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
    count.setAttribute('aria-live','polite');
    const detail=node('span','bn-admin-sr',description);
    let button,holder;
    if(isSwap){
      button=swaps;
      button.append(count,detail,node('span','bn-admin-sr',data.editSwaps?'Gerenciar permutas':'Consultar permutas'));
    }else{
      button=node('button','bn-admin-indicator',node('span','bn-admin-value',icon(d),count),node('span','',name),detail);
      button.type='button';
      indicators.append(button);
      holder=div('bn-admin-body',node('p','bn-admin-note','Consultando…'));
      const box=node('section','bn-admin-box',node('h3','',name+' · '+description),holder);
      box.id='admin-'+section;
      box.hidden=true;
      button.setAttribute('aria-controls',box.id);
      button.setAttribute('aria-expanded','false');
      button.addEventListener('click',()=>{
        const expand=box.hidden;
        for(const item of indicators.children)item.setAttribute('aria-expanded',String(expand&&item===button));
        for(const item of body.children)item.hidden=!expand||item!==box;
        if(expand)box.scrollIntoView({block:'nearest'});
      });
      body.append(box);
    }
    button.dataset.adminTile=section;
    async function load(){
      if(!current() || button.getAttribute('aria-busy')==='true')return;
      button.setAttribute('aria-busy','true');
      count.textContent='…';
      if(isSwap)count.classList.remove('has-pending');
      button.title=detail.textContent=description;
      try{
        const result=await (isSwap?query('admin-swaps',{period:'upcoming',summary:true}):query('admin-panel',{section}));
        if(!current())return;
        if(isSwap){
          if(!Number.isSafeInteger(result.pending)||result.pending<0)throw Error();
          count.textContent=String(result.pending);
          count.classList.toggle('has-pending',result.pending>0);
        }else{
          if(result.section!==section||!Array.isArray(result.items))throw Error();
          drawList(holder,section,result);
          count.textContent=String(result.items.length)+(result.partial?'+':'');
        }
      }catch(error){
        if(!current())return;
        count.textContent='—';
        button.title=detail.textContent=error.code==='MODULE_DENIED'?'Sem acesso':'Consulta indisponível';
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
  if(cancellations)queue.splice(swaps?1:0,0,()=>cancellationCount(cancellations,ui));
  const summary=group('summary','Acompanhamento',indicators);
  if(summary)summary.append(body);
  const rights=catalogue(data.permissions,!root.childElementCount && data.manageAccess!==true,ui);
  if(data.manageAccess===true){
    const controls=div('bn-admin-access');
    add(controls,'admin-access','Usuários e permissões',
      'M13 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2m9-13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM18 9l4 1.5v3c0 3-1.8 5.5-4 6.5-2.2-1-4-3.5-4-6.5v-3ZM16.4 14l1.2 1.2 2.2-2.2');
    controls.append(rights);
    group('access','Acessos',controls);
  }else root.append(rights);
  content.append(root);
  // Keep slow sources independent without starting four permission checks at once.
  async function next(){
    while(current() && queue.length)await queue.shift()();
  }
  void next();
  void next();
}
