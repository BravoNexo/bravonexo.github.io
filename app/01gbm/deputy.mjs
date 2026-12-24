// The Gestão book is the only persisted copy. Drafts and receipts are scoped
// to the signed-in account and survive a refresh of the service board.
const meals={cafe:'Café da manhã',almoco:'Almoço',jantar:'Jantar'};
const kinds={alteracao:'Alteração',ocorrencia:'Ocorrência'};
const paths={
  cafe:'M3 8h14v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5ZM17 9h1a3 3 0 0 1 0 6h-1M7 2v3m4-3v3m4-3v3M3 22h16',
  almoco:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  jantar:'M21 14A9 9 0 0 1 10 3a9.2 9.2 0 1 0 11 11ZM17 3v5m-2.5-2.5h5',
  plus:'M5 12h14M12 5v14',
  edit:'M4 16l12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4'
};
function icon(name){
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',paths[name]);svg.append(path);return svg;
}
const brMinute=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',hourCycle:'h23',
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
const minute=value=>brMinute.format(new Date(value)).replace(' ','T');
const fold=text=>text.normalize('NFD').replace(/\p{M}/gu,'').toUpperCase();

export function createDeputy({node,div,civilLabel,localTime,current,command,go,canStart,readDuty,finish}){
  const view='deputy',when=value=>localTime.format(new Date(value));
  let version=0,modal=null,dirty=false,waiting=false,pending=null,draft=null,notice='';
  const live=ticket=>ticket===version && current(view);
  const button=(title,tone,run)=>{
    const b=node('button','pp-btn '+tone,title);b.type='button';b.onclick=run;return b;
  };
  function status(text,ok=false){
    const box=div('pp-message'+(ok?' ok':''),text);
    box.setAttribute('role','status');
    return box;
  }
  function close(){
    modal?.close();modal?.remove();modal=null;dirty=false;
  }
  function reload(){
    close();waiting=false;go(view,true);
  }
  // Never convert an uncertain response into a new submission. Receipt checks
  // carry only the original reference, day and action, even after a handover.
  function resolve(reply){
    if(!pending || reply?.requestId!==pending.request.requestId)return false;
    if(reply.state==='confirmed'){
      notice=pending.caption+' · Registro confirmado.';
      pending=draft=null;
    } else if(['rejected','conflict'].includes(reply.state)){
      draft=pending.draft;pending=null;
    } else return false;
    reload();return true;
  }
  function showDraft(surface,page,sampled,ticket,idle){
    if(draft && !pending){
      const saved=draft,{meal,type,at,text,reason}=saved.values;
      const same=page?.canWrite && !page.until && page.date===saved.date && page.since===saved.since;
      // Never attach a correction to a different record when the book changed.
      const target=same && saved.row && page.entries.find(x=>x.stamp && x.stamp===saved.row.stamp);
      const resume=same && (!saved.row || target);
      const box=status('Registro sem confirmação de gravação. Confira os dados atuais antes de continuar.');
      const contents=meal?saved.caption+' · '+(saved.values.count??'Pendente'):
        [saved.caption,at.replace('T',' '),text,reason].filter(Boolean).join('\n');
      const details=node('details','adj-draft',node('summary','','Rascunho de '+civilLabel(saved.date)),node('p','adj-copy',contents));
      box.append(details);
      if(resume){
        const review=button('Revisar rascunho','adj-solid',()=>{
          if(idle() && saved===draft)formFor(page,sampled,ticket,{meal,row:target,kind:type},saved);
        });
        review.dataset.deputyDraft='';box.append(review);
      } else box.append(node('p','','Não é possível aplicar este rascunho agora. Copie o texto se quiser guardá-lo.'));
      box.append(button('Descartar rascunho','plain',()=>{
        if(live(ticket) && saved===draft && !waiting && window.confirm('Descartar este rascunho?')){
          draft=null;reload();
        }
      }));
      surface.append(box);
    }
  }

  function feedback(container,failedView){
    if(failedView===view)showDraft(container,null,null,version,null);
    if(notice){
      container.append(status(notice,true));
      notice='';
    }
    if(!pending)return;
    const original=pending;
    const hint=node('p','','Aguardando confirmação do Gestão. Nenhum lançamento será repetido.');
    const check=button('Consultar resultado','solid',async()=>{
      if(waiting || modal || pending!==original || !current(view))return;
      const ticket=version;
      waiting=check.disabled=true;check.textContent='Consultando…';
      try{
        const reply=await command('deputy-receipt',original.request);
        if(!live(ticket) || resolve(reply))return;
      } catch { /* Keep the reference for the next explicit check. */ }
      if(!live(ticket))return;
      waiting=check.disabled=false;check.textContent='Consultar resultado';
      hint.textContent='Confirmação ainda indisponível. Confira novamente em instantes.';
    });
    check.dataset.deputyReceipt='';
    const box=status(original.caption+' · '+civilLabel(original.request.date));
    box.append(hint,node('small','','Referência '+original.request.requestId),check);
    container.append(box);
  }

  function formFor(page,sampled,ticket,{meal,row,kind},saved){
    if(!live(ticket) || waiting || modal || pending || !canStart() || !page.canWrite || page.until)return;
    const action=meal?'meal':row?'correct':'entry';
    const source=meal?page.meals[meal]:row||page;
    if(!source.stamp)return;
    const label=meal?meals[meal]:row?'Corrigir registro':kind==='alteracao'?'Nova alteração':'Nova ocorrência';
    const dialog=node('dialog','duty-dialog adj-dialog'),form=node('form','');
    const heading=node('h2','',label),fields=node('fieldset','adj-fields');
    heading.id='adj-heading';dialog.setAttribute('aria-labelledby',heading.id);
    form.noValidate=true;
    const alert=div('duty-response');alert.setAttribute('role','alert');
    const actions=div('duty-actions');
    const submit=button(meal?'Salvar quantidade':row?'Salvar correção':'Salvar registro','adj-solid');
    const back=button('Voltar','plain',leave);
    submit.type='submit';actions.append(back,submit);
    form.append(heading,fields,div('adj-footer',alert,actions));dialog.append(form);
    const today=()=>minute(Date.parse(page.now)+Math.max(0,performance.now()-sampled));
    const start=minute(page.start),end=minute(page.end);
    const field=(name,title,tag,value)=>{
      const el=node(tag,'');el.name=name;el.autocomplete='off';
      fields.append(node('label','adj-field',title,el));
      if(value!=null)el.value=value;
      return el;
    };
    const help=text=>fields.append(node('p','adj-hint',text));
    const entry=saved?.values;
    let count,type,at,text,reason;
    if(meal){
      count=field('count','Quantidade de refeições','input',entry?entry.count:source.count);
      count.type='number';count.inputMode='numeric';count.min='0';count.max='10000';count.step='1';
      count.placeholder='Não informada';
      help('Use zero se não houve refeições. Deixe em branco se a quantidade ainda estiver pendente.');
      if(source.count!=null)help('Quantidade atual · '+source.count);
      if(source.notes)fields.append(node('p','adj-copy',source.notes));
    } else {
      type=field('type','Tipo','select');
      for(const [value,name] of Object.entries(kinds)){
        const option=node('option','',name);option.value=value;type.append(option);
      }
      type.value=entry?.type||row?.type||kind;
      at=field('at','Data e horário de Brasília','input');
      at.type='datetime-local';at.required=true;at.min=start;
      at.value=entry?.at||(row?minute(row.at):today());
      text=field('text','Texto do registro','textarea',entry?.text??row?.text);
      text.rows=5;text.maxLength=10000;text.required=true;
      if(row){
        reason=field('reason','Motivo da correção','textarea',entry?.reason);
        reason.rows=3;reason.minLength=10;reason.maxLength=1000;reason.required=true;
        help('Informe pelo menos 10 caracteres. A correção ficará registrada no Gestão.');
      }
    }
    if(saved)help('Confira o rascunho e os dados atuais antes de salvar.');
    function leave(){
      if(waiting || (dirty && !window.confirm('Descartar as alterações deste formulário?')))return;
      close();
    }
    function invalid(el,message){
      alert.textContent=message;el.setAttribute('aria-invalid','true');el.focus();
    }
    function values(){
      if(meal){
        const raw=count.value;
        if(count.validity.badInput || (raw!=='' && (!/^\d{1,5}$/.test(raw) || Number(raw)>10000)))
          return invalid(count,'Use uma quantidade inteira de 0 a 10.000.');
        const n=raw===''?null:Number(raw);
        if(n===source.count)return invalid(count,'Essa quantidade já consta no rancho.');
        return {meal,count:n};
      }
      if(!at.value || at.value<start || at.value>=end || at.value>today() || !at.validity.valid)
        return invalid(at,'Escolha um horário deste serviço até o momento atual, em Brasília.');
      const value=text.value.trim();
      if(!value)return invalid(text,'Informe o texto do registro.');
      if(row && row.type===type.value && minute(row.at)===at.value && row.text.trim()===value)
        return invalid(text,'Altere o tipo, o horário ou o texto para corrigir o registro.');
      if(row && reason.value.trim().length<10)return invalid(reason,'Informe o motivo com pelo menos 10 caracteres.');
      return {type:type.value,at:at.value,text:value,...(row?{reason:reason.value.trim()}:{})};
    }
    dialog.oncancel=e=>{e.preventDefault();leave();};
    form.oninput=e=>{
      dirty=true;alert.textContent='';e.target.removeAttribute('aria-invalid');
      if(meal)submit.textContent=count.value==='' && source.count!=null?'Marcar pendente':'Salvar quantidade';
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      if(!live(ticket) || waiting || pending || modal!==dialog)return;
      if(!canStart()){alert.textContent='Confira o envio pendente antes de salvar.';return;}
      const data=values();
      if(!data)return;
      const caption=meal?label:kinds[data.type];
      const request={requestId:crypto.randomUUID(),date:page.date,action};
      const recovery={date:page.date,since:page.since,caption,values:data,row};
      const previous=submit.textContent;
      waiting=fields.disabled=back.disabled=submit.disabled=true;
      submit.textContent='Salvando…';alert.textContent='';
      pending={request,caption,draft:recovery};
      let reply;
      try{
        reply=await command('deputy-write',{...request,...data,stamp:source.stamp});
      } catch(error) {
        if(!live(ticket))return;
        if(['INVALID','BUSY','NOT_SENT'].includes(error.code)){
          pending=null;waiting=fields.disabled=back.disabled=submit.disabled=false;
          submit.textContent=previous;
          alert.textContent=error.code==='INVALID'?'Confira os dados do registro.':'O envio não começou. Confira a conexão e tente novamente.';
          return;
        }
        if(['STALE','MODULE_DENIED'].includes(error.code)){
          pending=null;draft=recovery;reload();return;
        }
      }
      if(!live(ticket) || resolve(reply))return;
      reload();
    };
    modal=dialog;dirty=false;document.body.append(dialog);dialog.showModal();
    (count||text).focus();
  }

  function render(container,page){
    const ticket=version,sampled=performance.now();
    const surface=div('adj-book');
    const editable=page.canWrite && !page.until;
    const idle=()=>live(ticket) && !modal && !pending && !waiting && canStart();
    const ready=()=>idle() && !draft;
    const open=options=>{if(ready())formFor(page,sampled,ticket,options);};
    feedback(container);
    container.append(surface);
    const header=div('adj-heading',
      div('',node('h2','','Livro de serviço'),node('p','adj-hint',civilLabel(page.date)+' · '+page.holder)));
    if(!editable)header.append(node('span','adj-state',page.until?'Encerramento confirmado':'Somente consulta'));
    surface.append(header);
    showDraft(surface,page,sampled,ticket,idle);

    const count=Object.values(page.meals).filter(x=>x.count!=null).length;
    const grid=div('adj-meals'),notes=div('adj-notes');
    for(const [meal,label] of Object.entries(meals)){
      const item=page.meals[meal],filled=item.count!=null,amount=filled?String(item.count):'Pendente';
      const card=node(editable && item.stamp?'button':'div','adj-meal'+(filled?' saved':''),
        div('adj-meal-name',icon(meal),node('span','',label)),node('strong','',amount));
      if(card.tagName==='BUTTON'){
        card.type='button';card.dataset.deputyMeal=meal;card.disabled=!ready();
        card.setAttribute('aria-label',label+' · '+amount+' · '+(filled?'Editar':'Informar')+' quantidade');
        card.onclick=()=>open({meal});
      }
      grid.append(card);
      if(item.notes)notes.append(node('p','adj-copy',node('strong','',label+' · '),item.notes));
    }
    const rancho=node('section','adj-section',div('adj-heading',node('h3','','Rancho'),
      node('span','adj-hint',count+' de 3 refeições')),grid);
    if(editable)rancho.append(node('p','adj-hint','Toque na refeição para informar a quantidade.'));
    if(notes.childElementCount)rancho.append(node('details','adj-meal-notes',node('summary','','Observações do rancho'),notes));
    surface.append(rancho);

    if(editable && page.stamp){
      const add=div('adj-add');
      for(const [kind,title] of Object.entries(kinds)){
        const b=button(title,'adj-solid',()=>open({kind}));
        b.prepend(icon('plus'));b.dataset.deputyNew=kind;b.disabled=!ready();
        add.append(b);
      }
      surface.append(node('section','adj-section',node('h3','','Novo registro'),add));
    }
    const history=node('section','adj-section');
    const search=node('input','');search.type='search';search.placeholder='Texto ou autor';
    search.id='deputy-search';search.autocomplete='off';search.maxLength=120;
    search.setAttribute('aria-label','Buscar no histórico do Adjunto');
    const type=node('select','');type.id='deputy-type';type.setAttribute('aria-label','Filtrar por tipo');
    for(const [value,title] of Object.entries({'':'Todos',...kinds})){
      const op=node('option','',title);op.value=value;type.append(op);
    }
    const list=div('adj-list'),counter=node('span','adj-hint');
    counter.setAttribute('role','status');
    let limit=8;
    const more=button('Mostrar mais','plain',()=>{limit+=8;draw();});
    const filters=div('adj-filters',search,type);
    filters.hidden=!page.entries.length;
    history.append(div('adj-heading',node('h3','','Histórico do serviço'),counter),filters,list,more);
    if(page.truncated)history.append(node('p','adj-hint','O Gestão retornou apenas os 100 registros mais recentes.'));
    function draw(){
      const q=fold(search.value.trim());
      const entries=page.entries.filter(row=>(!type.value || row.type===type.value) &&
        (!q || fold([row.text,row.author,kinds[row.type]].join(' ')).includes(q)));
      counter.textContent=entries.length+(entries.length===1?' registro':' registros');
      list.replaceChildren();
      if(!entries.length)list.append(node('p','adj-hint',page.entries.length?
        'Nenhum registro encontrado.':'Nenhuma alteração ou ocorrência registrada neste serviço.'));
      for(const row of entries.slice(0,limit)){
        const time=node('time','',when(row.at));time.dateTime=row.at;
        const heading=div('adj-heading',node('strong','',kinds[row.type]+(row.corrected?' · Corrigida':'')),time);
        const foot=div('adj-heading',node('span','adj-hint',row.author));
        if(editable && row.stamp){
          const b=button('Editar','plain',()=>open({row}));
          b.prepend(icon('edit'));b.dataset.deputyEdit='';b.disabled=!ready();
          b.setAttribute('aria-label','Editar '+kinds[row.type]+' de '+time.textContent);foot.append(b);
        }
        const copy=node('p','adj-copy',row.text);
        const body=row.text.length>500?node('details','adj-long',node('summary','',row.text.slice(0,120)+'…'),copy):copy;
        list.append(node('article','adj-entry '+row.type,heading,body,foot));
      }
      more.hidden=limit>=entries.length;
    }
    search.oninput=type.onchange=()=>{limit=8;draw();};
    draw();surface.append(history);

    const end=node('section','adj-section',node('h3','','Passagem de serviço'));
    if(page.closing)end.append(node('p','adj-copy',page.closing));
    if(page.until)end.append(node('p','adj-hint','Encerramento confirmado para '+when(page.until)+'.'));
    else if(page.canClose)end.append(node('p','adj-hint','Confira o livro e informe as observações finais ao encerrar.'));
    const links=div('adj-links',button('Equipe de serviço','plain',()=>go('service',true)));
    if(page.canClose && !page.until){
      const error=status('Não foi possível conferir o serviço atual. Atualize a equipe antes de encerrar.');
      error.hidden=true;
      const finishButton=button('Encerrar serviço','out',async()=>{
        if(!ready())return;
        waiting=finishButton.disabled=true;
        finishButton.textContent='Conferindo…';error.hidden=true;
        try{
          const team=await readDuty();
          if(live(ticket) && !finish(team,page))error.hidden=false;
        } catch {
          if(live(ticket))error.hidden=false;
        } finally {
          if(live(ticket)){
            waiting=finishButton.disabled=false;
            finishButton.textContent='Encerrar serviço';
          }
        }
      });
      finishButton.dataset.deputyEnd='';finishButton.disabled=!ready();
      links.append(finishButton);end.append(error);
    }
    end.append(links);surface.append(end);
  }
  function suspend(){version++;}
  return {
    initial:()=>command('deputy-book',{}),render,feedback,suspend,
    pending:()=>!!pending,busy:()=>!!modal||waiting,unsaved:()=>dirty||!!pending||!!draft,
    dispose(){suspend();close();waiting=false;pending=draft=null;notice='';}
  };
}
