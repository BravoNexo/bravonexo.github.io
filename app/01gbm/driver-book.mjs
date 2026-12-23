import { createDriverForms } from './driver-forms.mjs?v=1.8';

const events={
  ABASTECIMENTO:'Abastecimento', CONDICAO:'Condição', ALTERACAO:'Alteração', COLISAO:'Colisão',
  MANUTENCAO:'Manutenção', SISGEO:'SISGEO', OBSERVACAO_GERAL:'Observação geral'
};
const labels={...events,MOV_ADMINISTRATIVA:'Movimento administrativo',
  ALTERACAO_CADASTRO:'Alteração de cadastro',SUBSTITUICAO:'Substituição'};
const paths={
  ABASTECIMENTO:'M3 21h12M5 21V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v17M5 10h8m0 3h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V9l-4-4m4 6h-2a1 1 0 0 1-1-1V7',
  CONDICAO:'M4 4h16v16H4zM8 12l3 3 5-6',
  ALTERACAO:'M4 9V4h5l11 11-5 5L4 9zm8-2 4 4M6 15l-3 6 6-3',
  COLISAO:'M11 4a1.2 1.2 0 0 1 2 0l9 15a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zM12 10v4m0 3h.01',
  MANUTENCAO:'M21 7a6 6 0 0 1-8 7L6 21a2 2 0 0 1-3-3l7-7a6 6 0 0 1 7-8l-4 4 4 4 4-4z',
  SISGEO:'M12 21s7-7 7-12a7 7 0 1 0-14 0c0 5 7 12 7 12zm3-12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  OBSERVACAO_GERAL:'M5 3h10l4 4v14H5zM14 3v5h5m-10 4h6m-6 4h6'
};
function icon(kind) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'), p=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  p.setAttribute('d',paths[kind]||paths.OBSERVACAO_GERAL);
  svg.append(p);return svg;
}
const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const decimal=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3});
const dayOf=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'});
const clean=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().replace(/[\s-]+/g,'');
const titleOf=kind=>labels[kind]||'Registro do Gestão';
const eligible=(row,day)=>Object.hasOwn(events,row.kind) && (row.kind==='ABASTECIMENTO' || row.date===day);

export function createDriverBook({node,div,identity,localTime,civilLabel,command,current,go,canStart,readDuty,finish}) {
  const view='book', clock=value=>localTime.format(new Date(value));
  let version=0, section='new', pending=null, notice='', failed=false, waiting=false, data=null;
  const live=ticket=>version===ticket && current(view);
  const forms=createDriverForms({node,div,identity,localTime,civilLabel,command,
    current:()=>current(view),send,refresh:()=>go(view,true)});
  const button=(text,css,action)=>{
    const b=node('button','db-btn '+css,text);b.type='button';b.onclick=action;return b;
  };
  function status(text,good=false){
    const box=node('div','pp-message'+(good?' ok':''),text);
    box.setAttribute('role','status');return box;
  }
  function feedback(container){
    if(notice){container.append(status(notice,!failed));notice='';failed=false;}
    if(!pending)return;
    const check=button('Consultar resultado','solid',async()=>{
      if(waiting || !pending)return;
      const ticket=version;
      waiting=check.disabled=true;check.textContent='Consultando…';
      try {
        const reply=await command('book-receipt',pending.request);
        if(!live(ticket))return;
        if(accept(reply))return;
        if(reply?.requestId===pending.request.requestId && ['rejected','conflict'].includes(reply.state)){
          notice='O Gestão não confirmou este registro. Confira o histórico antes de lançar novamente.';
          failed=true;pending=null;waiting=false;go(view,true);return;
        }
      } catch { /* Keep the reference for an explicit receipt check. */ }
      if(!live(ticket))return;
      waiting=check.disabled=false;check.textContent='Consultar resultado';
      hint.textContent='O Gestão ainda não confirmou este lançamento. Consulte o comprovante antes de lançar novamente.';
    });
    check.dataset.bookReceipt='';
    const hint=node('p','','Aguardando confirmação. Nenhum lançamento será repetido automaticamente.');
    const box=status(pending.title+' · '+civilLabel(pending.request.date));
    box.append(hint,node('small','','Referência '+pending.request.requestId),check);
    container.append(box);
  }
  function accept(reply){
    if(!pending || reply?.requestId!==pending.request.requestId || reply.state!=='confirmed')return false;
    failed=false;notice=pending.title+' · '+(pending.request.action==='correct'?'Correção confirmada':'Registro confirmado')+
      (reply.at?' às '+clock(reply.at).slice(-5):'')+'.';
    pending=null;waiting=false;
    forms.close();go(view,true);return true;
  }
  async function send(body) {
    if(!current(view)||!data||pending||!canStart())throw Object.assign(Error(),{code:'BUSY'});
    const ticket=version, {id,kind,action}=body;
    const request={id,kind,action,requestId:crypto.randomUUID(),date:data.date};
    pending={request,title:action==='notes'?'Observações do serviço':titleOf(kind)};
    notice='';
    let reply;
    try {
      reply=await command('book-write',{...body,...request,stamp:data.stamp});
    } catch(error) {
      if(!live(ticket))return;
      if(['MODULE_DENIED','STALE','INVALID','NOT_SENT','BUSY'].includes(error.code)){
        pending=null;throw error;
      }
    }
    if(!live(ticket) || accept(reply))return;
    if(reply?.requestId===request.requestId && ['conflict','rejected'].includes(reply.state)){
      pending=null;
      throw Object.assign(Error(),{code:reply.state==='conflict'?'STALE':'REJECTED'});
    }
    // An interrupted response can only be reconciled with the original ID.
    forms.close();go(view,true);
  }
  function render(container,page) {
    data=page;
    const ticket=version;
    const available=()=>live(ticket)&&canStart()&&!waiting&&!forms.busy();
    // The server clock belongs to the book read, not the moment the dialog opens.
    const sampledAt=performance.now();
    const open=opts=>{if(available())forms.open(page,opts,sampledAt);};
    feedback(container);
    for(const warning of page.warnings)container.append(status(warning));
    const write=page.canWrite && !page.closed;
    if(!write && section==='new')section='fleet';
    const surface=div('db-surface');
    const tomorrow=new Date(Date.parse(page.date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
    const banner=div('db-banner',div('',node('h2','','Livro de serviço'),
      node('p','',civilLabel(page.date).slice(0,5)+' às 8h até '+civilLabel(tomorrow).slice(0,5)+' às 8h')),node('span','db-badge',
      page.closed?'Encerramento confirmado':write?'Em serviço':'Somente consulta'));
    const stats=div('db-stats');
    for(const [key,title] of [['operating','Operantes'],['inactive','Inoperantes'],['outside','Fora'],['sisgeo','SISGEO pendente']]){
      const value=page.totals[key];
      const metric=div('db-metric '+key+(value?' nonzero':''),node('strong','',String(value)),node('span','',title));
      stats.append(metric);
    }
    const tabs=div('db-tabs'),content=div('db-body');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Livro de motoristas');
    const error=status('');error.hidden=true;
    if(!page.review)surface.append(banner);
    surface.append(stats,tabs,content);container.append(surface);
    const links=[];
    for(const [key,text] of [['new','Lançar'],['fleet','Frota'],['history','Histórico'],['notes','Passagem']]){
      if(key==='new'&&!write)continue;
      const link=button(text,'',()=>{section=key;paint();});
      link.dataset.bookTab=key;links.push(link);tabs.append(link);
    }
    function paint(){
      for(const link of links)link.setAttribute('aria-pressed',String(link.dataset.bookTab===section));
      content.replaceChildren();
      if(section==='new'){
        content.append(node('h3','','Novo lançamento'));
        const grid=div('db-launch');
        for(const [kind,title] of Object.entries(events)){
          const b=button(title,'db-tile '+kind,()=>open({action:'event',kind}));
          b.prepend(div('db-symbol',icon(kind)));b.dataset.bookKind=kind;b.disabled=!available();
          grid.append(b);
        }
        content.append(grid);
      } else if(section==='fleet')fleet(content,page,open,available);
      else if(section==='history')history(content,page,open,available,ticket);
      else {
        const heading=div('db-heading',node('h3','','Observações do serviço'));
        if(page.canNotes && !page.closed){
          const edit=button(page.notes?'Editar':'Escrever','plain',()=>open({action:'notes'}));
          edit.dataset.bookNotes='';edit.disabled=!available();heading.append(edit);
        }
        content.append(heading,node('p','db-notes',page.notes||'Nenhuma observação registrada para a passagem de serviço.'));
        if(page.canNotes&&!page.closed)content.append(node('p','db-muted','Salve as observações durante o serviço. O texto salvo será apresentado no encerramento.'));
        if(page.review)return;
        const actions=div('db-actions',button('Equipe de serviço','plain',()=>go('service',true)));
        if(page.canNotes && !page.closed){
          const end=button('Encerrar serviço','end',async()=>{
            if(!available())return;
            waiting=end.disabled=true;
            end.textContent='Conferindo…';error.hidden=true;
            try {
              const team=await readDuty();
              if(live(ticket) && !finish(team,page)){
                error.textContent='Confira a equipe e as observações atuais antes de encerrar. Use Atualizar para consultar o livro.';
                error.hidden=false;
              }
            } catch {
              if(live(ticket)){error.textContent='Não foi possível conferir a equipe. Tente novamente.';error.hidden=false;}
            } finally {
              if(live(ticket)){waiting=end.disabled=false;end.textContent='Encerrar serviço';}
            }
          });
          end.dataset.bookEnd='';end.disabled=!available();actions.append(end);
        }
        content.append(error,actions);
      }
    }
    paint();
  }

  function fleet(content,page,open,available){
    const filter=node('input','');filter.type='search';filter.autocomplete='off';
    filter.placeholder='Prefixo ou descrição';filter.setAttribute('aria-label','Buscar viatura');
    const type=node('select','');type.setAttribute('aria-label','Situação da frota');
    for(const [key,value] of [['','Todas'],['Operante','Operantes'],['Inoperante','Inoperantes'],['away','Fora da unidade'],['repair','Em manutenção']]){
      const op=node('option','',value);op.value=key;type.append(op);
    }
    const list=div('db-grid');
    content.append(div('db-filters',filter,type),list);
    const draw=()=>{
      list.replaceChildren();
      for(const v of page.vehicles) {
        if(type.value && !(type.value==='away'?!v.inside:type.value==='repair'?v.status==='Em manutenção':v.condition===type.value))continue;
        if(!clean([v.prefix,v.description].join(' ')).includes(clean(filter.value)))continue;
        const item=node('article','db-card');
        const title=div('db-heading',node('h3','',v.prefix),node('span','db-flag'+(v.condition==='Inoperante'?' alert':''),v.condition));
        item.append(title,node('p','db-muted',[v.description,v.inside?'Na unidade':'Fora da unidade',
          v.status,v.km!=null?decimal.format(v.km)+' km':null].filter(Boolean).join(' · ')));
        if(v.notes)item.append(node('p','db-copy',v.notes));
        if(page.canWrite && v.stamp && !page.closed){
          const actions=div('db-links');
          for(const [kind,text] of [['ABASTECIMENTO','Abastecer'],['CONDICAO','Alterar condição']]){
            const b=button(text,'plain',()=>open({action:'event',kind,vehicleId:v.id}));
            b.disabled=!available();b.setAttribute('aria-label',text+' · '+v.prefix);actions.append(b);
          }
          item.append(actions);
        }
        list.append(item);
      }
      if(!list.childElementCount)list.append(node('p','db-muted','Nenhuma viatura encontrada.'));
    };
    filter.oninput=type.onchange=draw;draw();
  }
  function history(content,page,open,available,ticket){
    const query=node('input','');query.type='search';query.maxLength=100;query.autocomplete='off';
    query.placeholder='Prefixo, condutor ou texto';query.id='db-search';query.setAttribute('aria-label','Buscar no histórico');
    const type=node('select','');type.id='db-type';type.setAttribute('aria-label','Tipo de lançamento');
    for(const [key,label] of Object.entries({'':'Todos os tipos',...labels})){
      const op=node('option','',label);op.value=key;type.append(op);
    }
    function dateField(name){
      const input=node('input','');input.type='date';input.setAttribute('aria-label',name);
      return input;
    }
    const from=dateField('De'),to=dateField('Até');
    const caption=node('p','db-muted');caption.setAttribute('role','status');
    const list=div('db-history'),more=button('Carregar anteriores','plain',load);
    more.dataset.bookMore='';let loading=false;
    const issue=status('');issue.hidden=true;
    const filters=div('db-filters',query,type);
    const dates=div('db-dates',node('label','','De',from),node('label','','Até',to));
    content.append(filters,dates,caption,list,issue,more);
    function draw(){
      list.replaceChildren();
      const invalid=from.value && to.value && from.value>to.value;
      const needle=clean(query.value);
      const matches=invalid?[]:page.rows.filter(row=>{
        const day=dayOf.format(new Date(row.at));
        return (!from.value || day>=from.value) && (!to.value || day<=to.value)
          && (!type.value || row.kind===type.value)
          && (!needle || clean([row.prefix,row.driver,row.place,row.result,row.notes,titleOf(row.kind)].join(' ')).includes(needle));
      });
      const hasMore=!!page.cursor && (!from.value||dayOf.format(new Date(page.cursor.at))>=from.value);
      caption.textContent=invalid?'A data final precisa ser igual ou posterior à inicial.':
        (matches.length?matches.length+(matches.length===1?' registro':' registros'):'Nenhum resultado')+
        (hasMore?' nas páginas consultadas. Há registros anteriores.':'.');
      more.hidden=invalid||!hasMore;
      for(const row of matches){
        const heading=node('strong','',titleOf(row.kind)+(row.prefix?' · '+row.prefix:''));
        const at=node('time','',clock(row.at));at.dateTime=row.at;
        const item=node('article','db-entry',div('db-line',heading,at));
        const info=[row.driver,row.result,row.liters!=null?decimal.format(row.liters)+' L':'',
          row.amount!=null?currency.format(row.amount/100):'',row.km!=null?decimal.format(row.km)+' km':'',row.place].filter(Boolean);
        if(info.length)item.append(node('p','db-details',info.join(' · ')));
        if(row.notes)item.append(node('p','db-copy',row.notes));
        const foot=div('db-line');
        const extra=[row.date?'Serviço de '+civilLabel(row.date):'',
          row.recordedAt && dayOf.format(new Date(row.recordedAt))!==dayOf.format(new Date(row.at))?'Lançado em '+clock(row.recordedAt):''];
        foot.append(node('small','db-muted',extra.filter(Boolean).join(' · ')));
        if(page.canCorrect && !page.closed && row.stamp && eligible(row,page.date)){
          const edit=button('Editar','plain',()=>open({action:'correct',row}));
          edit.dataset.bookEdit=row.id;edit.disabled=!available();
          edit.setAttribute('aria-label','Editar '+heading.textContent+' de '+at.textContent);
          foot.append(edit);
        }
        item.append(foot);
        if(row.kmReason)item.append(node('details','db-muted',node('summary','','Justificativa do hodômetro'),node('p','db-copy',row.kmReason)));
        list.append(item);
      }
    }
    async function load(){
      if(loading || !page.cursor || !live(ticket))return;
      loading=more.disabled=true;more.textContent='Consultando…';issue.hidden=true;
      try{
        const cursor=page.cursor;
        const next=await command('book-list',{cursor});
        if(!live(ticket)||!list.isConnected)return;
        if(next.date!==page.date || next.stamp!==page.stamp || next.role!==page.role ||
            next.closed!==page.closed || next.canWrite!==page.canWrite ||
            (page.review && (next.holder.since!==page.holder.since || next.holder.name!==page.holder.name ||
             next.notes!==page.notes || next.holder.confirmedAt!==page.holder.confirmedAt))){
          issue.textContent='O serviço ou o livro mudou. Use Atualizar antes de continuar.';issue.hidden=false;
          more.hidden=true;return;
        }
        if(next.cursor && next.cursor.id===cursor.id)throw Error();
        const seen=new Set(page.rows.map(r=>r.id));
        for(const row of next.rows)if(!seen.has(row.id)){page.rows.push(row);seen.add(row.id);}
        page.cursor=next.cursor;
        draw();
      }catch(error){
        if(!live(ticket)||!list.isConnected)return;
        if(error.code==='MODULE_DENIED')return go(view,true);
        issue.textContent='Não foi possível carregar a página anterior. Os registros já consultados continuam visíveis.';
        issue.hidden=false;
      }finally{
        loading=more.disabled=false;more.textContent='Carregar anteriores';
      }
    }
    query.oninput=type.onchange=from.onchange=to.onchange=draw;
    draw();
  }
  function suspend(){++version;data=null;}
  return {
    initial(force){if(!force)section='new';return command('book-list',{cursor:null});},
    render,feedback,suspend,busy:()=>waiting||forms.busy(),pending:()=>!!pending,
    unsaved:()=>!!pending||forms.unsaved(),
    dispose(){suspend();forms.close();pending=null;waiting=false;notice='';}
  };
}
