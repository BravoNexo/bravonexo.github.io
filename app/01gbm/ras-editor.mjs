import { rasLabels } from './ras-labels.mjs?v=1.2';

const equal = (a,b) => a.length===b.length && a.every((id,i)=>id===b[i]);
const qty = (n,one,many)=>n+' '+(n===1?one:many);
const hoursLabel = new Intl.NumberFormat('pt-BR');
const heading = item=>[item.date,item.startTime,hoursLabel.format(item.hours)+'h'].filter(Boolean).join(' · ');
const duty = item=>[heading(item),item.origin,item.location,item.role].filter(Boolean).join(' · ');
const isOpenView = view=>view==='ras'||view==='preferences';

export function createRasEditor({node,div,pill,metric,title,updated,empty,command,cache,current,go}) {
  let portal, services, order=[], busy=false, pending=null, closed=false, dialog, timer;
  let note='', tone='', needsRefresh=false, dragging=null;
  const byId = id=>portal.opportunities.find(o=>o.id===id);
  const dirty = ()=>!!portal && !equal(order,portal.preferenceOrder);
  const reserved = ()=>busy || !!pending;
  const unsaved = ()=>reserved() || dirty() || Boolean(dialog?.open);
  function action(text,style,click,disabled=false,label='') {
    const b=node('button',style,text);
    b.type='button';
    b.disabled=disabled;
    if(label){b.setAttribute('aria-label',label);b.title=label;}
    b.addEventListener('click',click);
    return b;
  }
  function message(text='',style='') {note=text;tone=style;}
  function closeDialog() {
    if(dialog){dialog.close();dialog.remove();dialog=null;}
  }
  function modal(label) {
    closeDialog();
    const d=node('dialog','ras-dialog');
    d.setAttribute('aria-labelledby','dialog-title');
    const h=node('h2','',label);h.id='dialog-title';
    d.append(div('dialog-head',h,action('×','round',closeDialog,false,'Fechar')));
    d.addEventListener('close',()=>{d.remove();if(dialog===d) dialog=null;},{once:true});
    document.body.append(d);
    dialog=d;
    return d;
  }
  function accept(data) {
    portal=data;
    order=[...data.preferenceOrder];
    needsRefresh=false;
    message();
  }
  function paint(focus) {
    if(closed) return;
    const view=current();
    if(!isOpenView(view) && view!=='services')return;
    const container=document.getElementById('panel');
    if(container.getAttribute('aria-busy')==='true')return;
    const fragment=document.createDocumentFragment();
    render(fragment,view==='services'?services:portal,view);
    container.replaceChildren(fragment);
    document.getElementById('refresh').disabled=reserved();
    if(focus) {
      const next=[...container.querySelectorAll('[data-focus]')].find(b=>b.dataset.focus===focus && !b.disabled);
      next?.focus({preventScroll:true});
      next?.scrollIntoView({block:'nearest'});
    }
  }
  function toggle(id) {
    if(reserved()||!portal.canChoose||needsRefresh)return;
    if(order.includes(id)) order=order.filter(v=>v!==id);
    else if(byId(id)?.eligible) {
      if(order.length>=50) {message('O limite é de 50 opções de preferência.','warn');paint();return;}
      order.push(id);
    } else return;
    message();
    paint('toggle-'+id);
  }
  function move(from,to,focus='') {
    if(reserved()||!portal.canChoose||needsRefresh||from===to||to<0||to>=order.length||!byId(order[from])?.eligible)return;
    const id=order.splice(from,1)[0];
    order.splice(to,0,id);
    message();
    paint(focus);
  }
  function handle(index) {
    const grip=action('⠿','grip',()=>{},reserved()||needsRefresh||!portal.canChoose||!byId(order[index]).eligible,'Arrastar escolha '+(index+1));
    grip.tabIndex=-1;
    function release() {
      dragging?.classList.remove('drop-here');
      dragging=null;
      grip.closest('article')?.classList.remove('moving');
    }
    grip.addEventListener('pointerdown',e=>{
      if(!e.isPrimary || e.button!==0 || grip.disabled)return;
      grip.setPointerCapture(e.pointerId);
      grip.closest('article').classList.add('moving');
    });
    grip.addEventListener('pointermove',e=>{
      if(!grip.hasPointerCapture(e.pointerId))return;
      const dest=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-rank]');
      if(dragging!==dest) {
        dragging?.classList.remove('drop-here');
        dragging=dest;
        dragging?.classList.add('drop-here');
      }
      if(e.clientY>innerHeight-60)window.scrollBy(0,15);
      if(e.clientY<60)window.scrollBy(0,-15);
    });
    grip.addEventListener('pointerup',e=>{
      if(!grip.hasPointerCapture(e.pointerId))return;
      const target=dragging?.dataset.rank;release();
      if(target!==undefined)move(index,Number(target));
    });
    grip.addEventListener('lostpointercapture',release);
    grip.addEventListener('pointercancel',release);
    return grip;
  }
  async function participants(item) {
    if(reserved())return;
    const d=modal('Militares inscritos');
    const list=div('dialog-list','Consultando inscrições…');
    d.append(node('p','sub',duty(item)),list);
    d.showModal();
    try {
      const res=await command('applicants',{id:item.id,revision:portal.revision});
      if(closed||dialog!==d)return;
      if(res.state==='changed'){list.textContent='A lista mudou. Atualize as oportunidades para conferir.';return;}
      if(res.state!=='ok')throw Error();
      item.participantCount=res.count;
      paint();
      list.replaceChildren(node('strong','',qty(res.count,'inscrito','inscritos')));
      if(!res.people)list.append(node('p','sub','A lista nominal requer acesso à Administração do RAS e não está disponível nesta consulta.'));
      else if(res.count) {
        list.append(node('p','caption','Ordem da fila do RAS'));
        const ul=node('ul','roster');
        for(const person of res.people)ul.append(node('li','',pill(person.position?person.position+'º':'—','blue'),
          node('span','',[person.rank,person.name].filter(Boolean).join(' '))));
        list.append(ul);
      }
    } catch {if(dialog===d)list.textContent='Não foi possível consultar os inscritos. Tente novamente.';}
  }

  // A dropped response may follow a successful write. Check just its receipt.
  async function send(operation,check=false) {
    if(closed||busy||(!check && pending)||(check && operation!==pending))return;
    clearTimeout(timer);
    busy=true;
    pending=operation;
    const saving=operation.kind==='save';
    message(check?'Conferindo o envio…':saving?'Salvando preferências…':'Enviando pedido…','info');
    paint();
    let response;
    try {
      response=await command(check?'receipt':operation.kind,check?
        {kind:operation.kind,requestId:operation.body.requestId}:operation.body);
    } catch(error) {
      if(!check && error.code==='NOT_SENT')response={state:'stopped'};
      if(!check && error.code==='MODULE_DENIED')response={state:'denied'};
      if(!check && error.code==='BUSY')response={state:'busy'};
      if(!check && error.code==='STALE')response={state:'stale'};
    }
    if(closed)return;
    busy=false;
    if(response?.state==='confirmed' && (saving ? response.portal && equal(operation.body.order,response.portal.preferenceOrder):
        response.recordId===operation.body.recordId)) {
      pending=null;
      if(saving) {
        accept(response.portal);
        cache('ras',portal);
        message(order.length?'Preferências salvas no Controle de RAS.':'Lista de preferências salva sem escolhas.','success');
      } else {
        const row=services.services.find(s=>s.recordId===response.recordId);
        if(row){delete row.recordId;row.cancellationStatus='PENDENTE';}
        cache('services',services);
        message('Pedido registrado. Aguarde a análise da administração.','success');
      }
    } else if(response && ['busy','stale','changed','invalid','rejected','stopped','denied'].includes(response.state)) {
      pending=null;
      const reasons={
        changed:saving?'As vagas ou escolhas mudaram no Controle de RAS. Seu rascunho está preservado. Use Atualizar para revisar a lista atual antes de salvar.':'Este serviço mudou. Atualize Meus RAS para conferir.',
        invalid:'Revise as opções indisponíveis e a quantidade de escolhas antes de salvar.',
        busy:'O Controle de RAS está ocupado. Nada foi gravado. Tente novamente em instantes.',
        stale:'Aguarde a atualização dos afastamentos. O envio não foi aceito.',
        stopped:'A consulta parou antes da gravação. Nenhum envio foi feito. Tente de novo em instantes.',
        denied:'Não foi possível autorizar o envio. Confira seu acesso e tente novamente.',
        rejected:'O Controle de RAS recusou o envio. Atualize os dados e confira as regras antes de tentar novamente.'
      };
      if(saving && response.state==='changed')needsRefresh=true;
      message(reasons[response.state],'warn');
    } else {
      operation.checks+=1;
      const delay=[1800,4000,8000][operation.checks-1];
      if(delay)timer=setTimeout(()=>void send(operation,true),delay);
      message('Ainda sem confirmação. '+(delay?'Vou conferir novamente. ':'Use Conferir envio. ')+
        'Nenhum envio será repetido. Referência '+operation.body.requestId+'.','warn');
    }
    paint();
  }
  function save() {
    if(!dirty()||reserved()||needsRefresh||!portal.canChoose||order.some(id=>!byId(id)?.eligible))return;
    const original=portal;
    const submit=()=>{
      if(portal!==original||reserved())return;
      closeDialog();
      void send({kind:'save',checks:0,body:{requestId:crypto.randomUUID(),revision:portal.revision,
        order:[...order],acknowledgeClosed:portal.closedCount>0}});
    };
    if(order.length && !portal.closedCount){submit();return;}
    const d=modal(order.length?'Revisar preferências':'Remover todas as escolhas?');
    if(portal.closedCount)d.append(node('p','',qty(portal.closedCount,'vaga das escolhas anteriores já saiu','vagas das escolhas anteriores já saíram')+
      ' da lista de abertas. Ao salvar, apenas as opções abaixo ficarão nas suas preferências.'));
    if(order.length)d.append(node('ol','review',...order.map(id=>node('li','',duty(byId(id))))));
    else d.append(node('p','','Sua lista de preferências ficará vazia nos dois aplicativos.'));
    d.append(div('dialog-actions',action('Voltar','plain',closeDialog),action('Confirmar e salvar','save',submit)));
    d.showModal();
  }
  function requestCancellation(item) {
    if(reserved()||!item.recordId)return;
    const d=modal('Solicitar cancelamento');
    const reason=node('textarea','reason');reason.maxLength=500;reason.rows=4;reason.id='cancel-reason';
    const label=node('label','','Motivo do pedido');label.htmlFor=reason.id;
    const submit=action('Enviar pedido','save',()=>{
      if(!reason.value.trim()||reserved()||!item.recordId)return;
      closeDialog();
      void send({kind:'cancel-request',checks:0,body:{requestId:crypto.randomUUID(),recordId:item.recordId,reason:reason.value.trim()}});
    },true);
    reason.addEventListener('input',()=>{submit.disabled=!reason.value.trim();});
    d.append(node('p','',duty(item)),node('p','caption','O RAS permanece concedido até a decisão da administração.'),
      label,reason,div('dialog-actions',action('Voltar','plain',closeDialog),submit));
    d.showModal();reason.focus();
  }
  function bar(editor) {
    const warning=editor && order.some(id=>!byId(id)?.eligible);
    const status=div('save-status');
    status.setAttribute('role','status');
    if(editor)status.append(current()==='ras' && order.length ?
      action(qty(order.length,'escolha','escolhas')+' ›','priority-link',()=>go('preferences'),false,'Ver ordem de preferência'):
      node('strong','',qty(order.length,'escolha','escolhas')));
    const alert = !editor?'':!portal.canChoose?'Participação não liberada.':warning?'Remova as opções indisponíveis.':
      dirty()?'Alterações não salvas':'Em dia com o Controle de RAS';
    if(note||alert)status.append(node('span',tone || (warning?'warn':''),note||alert));
    const row=div('choice-bar',status);
    if(pending)row.append(action(busy?'Aguarde…':'Conferir envio','save',()=>void send(pending,true),busy));
    else if(editor) {
      if(needsRefresh) row.append(action('Revisar agora','save',()=>document.getElementById('refresh').click()));
      else {
        if(dirty())row.append(action('Desfazer','plain',()=>{
          order=[...portal.preferenceOrder];message();paint();
        },reserved()));
        row.append(action('Salvar preferências','save',save,!portal.canChoose||!dirty()||warning||reserved()));
      }
    }
    return row;
  }
  function listChoices(content,preferences) {
    const {balance,position,cycle,eligibleToday,opportunities,canChoose,closedCount}=portal;
    const cycleCount=cycle.opportunityLimit ? cycle.granted+'/'+cycle.opportunityLimit : '—';
    const list=preferences ? order.map(byId) : opportunities;
    const locked=!canChoose || reserved() || needsRefresh;
    const total=opportunities.reduce((sum,item)=>sum+item.slots,0);
    content.append(div('stats',metric('Saldo',hoursLabel.format(balance)+'h'),metric('Posição na fila',position ? position+'º':'—'),
      metric('RAS no ciclo',cycleCount)),div('meta',node('span','',eligibleToday?'Apto hoje':'Inapto hoje'),updated(portal.generatedAt)));
    if(canChoose && !eligibleToday)content.append(node('p','caption','A aptidão é verificada para a data de cada RAS.'));
    content.append(title(preferences?'Minhas preferências':'Oportunidades abertas',preferences?order.length:qty(total,'vaga','vagas')));
    if(preferences&&list.length)content.append(node('p','caption','A primeira escolha tem prioridade. Arraste pela alça ou use as setas para mudar a ordem.'));
    if(closedCount)content.append(node('p','closed-caption',qty(closedCount,'vaga de uma escolha anterior saiu','vagas de escolhas anteriores saíram')+
      ' da lista de abertas. Você poderá revisar antes de salvar.'));
    if(!list.length) {
      content.append(empty(preferences?'Você ainda não selecionou uma oportunidade aberta.':'Nenhuma oportunidade aberta.'));
      if(preferences)content.append(action('Ver oportunidades','plain',()=>go('ras')));
    }
    const grid=div('tiles '+(preferences?'preference-list':'opportunity-list'));
    for (const item of list) {
      const index=order.indexOf(item.id),selected=index!==-1;
      const card=node('article','card choice'+(selected?' pref':''));
      const left=div('choice-heading');
      if(selected)left.append(pill((index+1)+'ª escolha','blue'));
      left.append(node('h3','',heading(item)));
      const toggleButton=action(selected?(preferences?'×':'✓'):'+','round add-choice',()=>toggle(item.id),
        locked||(!selected&&!item.eligible),(selected?'Remover ':'Selecionar ')+duty(item));
      toggleButton.dataset.focus='toggle-'+item.id;
      toggleButton.setAttribute('aria-pressed',String(selected));
      if(preferences) {
        card.dataset.rank=index;
        const up=action('↑','round',()=>move(index,index-1,'up-'+item.id),locked||!item.eligible||index===0,'Subir preferência '+(index+1));
        const down=action('↓','round',()=>move(index,index+1,'down-'+item.id),locked||!item.eligible||index===order.length-1,'Descer preferência '+(index+1));
        up.dataset.focus='up-'+item.id;down.dataset.focus='down-'+item.id;
        card.append(div('top',left,div('choice-controls',handle(index),up,down,toggleButton)));
      } else card.append(div('top',left,toggleButton));
      card.append(rasLabels(item));
      const info=div('choice-info');
      if(item.serviceWing)info.append(node('span','','Ala '+item.serviceWing));
      info.append(node('strong','',qty(item.slots,'vaga','vagas')),
        action(qty(item.participantCount,'inscrito','inscritos'),'link-count',()=>void participants(item),reserved()));
      card.append(info,div('fine','Escolher até '+item.deadline));
      if(!item.eligible)card.append(node('p','unavailable','Indisponível para a data deste RAS.'));
      grid.append(card);
    }
    content.append(grid,bar(true));
  }
  function listHistory(content) {
    content.append(div('meta',updated(services.generatedAt)),title('Meus RAS',services.services.length));
    if(!services.services.length)content.append(empty('Nenhum RAS encontrado para o seu cadastro.'));
    const grid=div('tiles');
    for(const item of services.services) {
      const card=node('article','card',div('top',node('h3','',heading(item)),
        pill(item.situation,/agendado/i.test(item.situation)?'blue':'grey')),rasLabels(item));
      if(item.cancellationStatus)card.append(div('fine','Pedido de cancelamento · '+item.cancellationStatus));
      if(item.recordId)card.append(action('Solicitar cancelamento','cancel-link',()=>requestCancellation(item),reserved()));
      grid.append(card);
    }
    content.append(grid);
    if(services.truncated)content.append(node('p','sub','Esta consulta exibe até 100 registros.'));
    if(note||pending)content.append(bar(false));
  }
  function render(content,data,view) {
    if(view==='services'){services=data;listHistory(content);}
    else {if(data!==portal)accept(data);listChoices(content,view==='preferences');}
  }
  function dispose() {
    closed=true;clearTimeout(timer);closeDialog();
    portal=services=pending=dragging=null;
    order=[];
  }
  function beforeRefresh(view) {
    if(!isOpenView(view)&&view!=='services')return true;
    if(reserved())return false;
    return !isOpenView(view)||!dirty()||window.confirm('Carregar as escolhas atuais do Controle de RAS e descartar as alterações não salvas desta janela?');
  }
  return {render,unsaved,reserved,dispose,beforeRefresh,
    keep:view=>isOpenView(view) && (dirty()||reserved()||needsRefresh),
    isCurrent:view=>isOpenView(view)||view==='services',
    error:()=>{message('Não foi possível atualizar agora. As alterações locais foram mantidas.','warn');paint();}};
}
