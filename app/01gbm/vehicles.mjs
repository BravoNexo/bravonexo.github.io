// Transactions stay in Gestão. Only receipt checks may be sent again.
const normal=s=>s.toUpperCase().normalize('NFD').replace(/\p{M}/gu,'').trim();
function upper(input) {
  const a=input.selectionStart,b=input.selectionEnd;
  input.value=input.value.toLocaleUpperCase('pt-BR');
  if(a!==null)input.setSelectionRange(a,b);
}
const reference=person=>({id:person.id,stamp:person.stamp});
const label=p=>p.name+(p.rg?' · RG '+p.rg:'');
export function createVehiclePanel({node,div,identity,localTime,civilLabel,command,current,go},view) {
  const fleet=view==='fleet';
  let inside=true, query='', pending=null, modal=null, notice='', dirty=false, generation=0, sending=false, timer;
  const clock=t=>localTime.format(new Date(t));
  const button=(title,css,run)=>{
    const b=node('button','pp-btn '+css,title);
    b.type='button';b.onclick=run;
    return b;
  };
  const msg=(text,style='')=>{
    const el=node('p','pp-message '+style,text);el.setAttribute('role','status');return el;
  };
  const announce=el=>{el.setAttribute('role','status');return el;};
  const dropdown=(items,name)=>{
    const el=node('select','');
    el.name=name;el.required=true;
    for(const value of ['',...items]){
      const opt=node('option','',value||'Selecione o destino');opt.value=value;el.append(opt);
    }
    return el;
  };
  const showValue=(container,title,value)=>{
    if(value)container.append(node('p','vh-text',node('span','vh-key',title+' '),value));
  };
  function feedback(container) {
    if(notice){container.append(msg(notice,'ok'));notice='';}
    if(pending) {
      const alert=msg('Confirmação pendente de '+pending.title+'. Referência '+pending.check.requestId+'.');
      alert.append(button('Consultar resultado','solid',()=>open(null,null,true)));
      container.append(alert);
    }
  }
  function render(container,data,key,direction) {
    if(direction)query='';
    feedback(container);
    const surface=div('pp-surface vh-panel');
    const title=node('h2','',fleet?'Viaturas do quartel':'Veículos externos');
    const count=node('span','pp-count');
    const controls=div('vh-controls'),area=div('vh-list');
    const input=node('input','');
    input.type='search';input.id=view+'-query';input.maxLength=100;input.autocomplete='off';
    input.autocapitalize='characters';input.value=query;
    input.placeholder=fleet?'Prefixo, condutor ou destino':'Placa, procedência ou condutor';
    input.setAttribute('aria-label',input.placeholder);
    const status=announce(node('p','pp-hint'));
    const head=div('pp-head',title,count);
    surface.append(head);
    if(!data.canWrite)surface.append(div('pp-permission',msg('Somente consulta. O registro depende da função de serviço e das permissões do Gestão.')));
    for(const warning of data.warnings)surface.append(div('pp-permission',msg(warning)));
    const tabs=[];
    let add;
    if(fleet && !direction) {
      const group=div('vh-toggle');
      for(const state of [true,false]) {
        const tab=button((state?'Na unidade':'Fora')+' · '+data.rows.filter(x=>x.inside===state).length,'',()=>{
          inside=state;query=input.value='';paint();
        });
        tab.dataset.location=state?'inside':'outside';tabs.push(tab);group.append(tab);
      }
      controls.append(group);
    } else if(!fleet && data.canWrite) {
      add=button('Registrar entrada','solid',()=>open(data,null));
      add.dataset.externalNew='';add.disabled=!!pending;controls.append(add);
    }
    const search=div('pp-search',input);
    controls.append(search);
    surface.append(controls,status,area);
    container.append(surface);
    function paint() {
      if(direction && fleet)inside=direction==='saida';
      if(add) {
        add.hidden=direction==='saida';
        add.disabled=add.hidden || !!pending;
        search.hidden=direction==='entrada';
        if(search.hidden) {
          status.hidden=true;area.replaceChildren();
          return;
        }
      }
      for(const [i,tab] of tabs.entries())tab.setAttribute('aria-pressed',String(inside===(i===0)));
      const all=data.rows.filter(x=>!fleet || x.inside===inside);
      const needle=normal(query).replace(/[\s-]/g,'');
      const matches=all.filter(x=>[x.prefix,x.description,x.plate,x.origin,x.driver,x.destination,...x.crew]
        .some(v=>v && normal(v).replace(/[\s-]/g,'').includes(needle)));
      count.replaceChildren(node('strong','',String(fleet?data.rows.length:all.length)),fleet?'no total':'na unidade');
      status.textContent=matches.length?(query?matches.length+' de '+all.length+' registros':''):
        query?'Nenhum resultado para esta busca.':fleet?(inside?'Não há viaturas na unidade.':'Todas as viaturas estão na unidade.'):'Nenhum veículo externo na unidade.';
      status.hidden=!status.textContent;
      area.replaceChildren();
      for(const row of matches) {
        const name=row.prefix||row.plate,out=fleet?row.inside:true;
        const info=div('vh-info'),top=div('vh-name',node('strong','',name));
        if(fleet)top.append(node('span','vh-type '+row.category,row.category==='administrativa'?'Administrativa':'Operacional'));
        info.append(top);
        if(fleet && row.description && ![normal(name),normal(row.category)].includes(normal(row.description)))
          info.append(node('p','vh-text',row.description));
        if(fleet && row.condition && !['DISPONIVEL','OPERANTE','EM SERVICO','ATIVA','PRONTA','NORMAL','PRONTO'].includes(normal(row.condition)))
          showValue(info,'Condição',row.condition);
        if(!fleet)showValue(info,'Procedência',row.origin);
        if(row.at)showValue(info,fleet?'Saída':'Entrada',clock(row.at));
        showValue(info,'Destino',row.destination);
        showValue(info,'Condutor',row.driver);
        if(row.crew.length || row.notes) {
          const details=node('details','vh-details',node('summary','',row.crew.length?'Guarnição · '+row.crew.length:'Observações'));
          if(row.crew.length)details.append(node('p','vh-text',row.crew.join(' · ')));
          if(row.notes)details.append(node('p','vh-text',row.notes));
          info.append(details);
        }
        const card=node('article','vh-card'+(!out?' away':''),info);
        if(data.canWrite && row.stamp) {
          const text=out?'Registrar saída':'Registrar regresso';
          const start=button(text,out?'out':'solid',()=>open(data,row));
          start.dataset.vehicleAction=out?'saida':'entrada';
          start.setAttribute('aria-label',text+' · '+name);start.disabled=!!pending;
          card.append(start);
        }
        area.append(card);
      }
    }
    input.oninput=()=>{upper(input);query=input.value;paint();};
    if(direction)return next=>{direction=next;paint();};
    paint();
  }
  function close() {
    generation++;clearTimeout(timer);modal?.close();modal?.remove();modal=null;sending=false;dirty=false;
  }
  async function open(data,row,checking=false) {
    if(modal || sending || !current(view) || (!!pending)!==checking)return;
    const ticket=++generation;
    const live=()=>generation===ticket && !!modal && current(view);
    const exit=checking?pending.check.action==='saida':fleet?row.inside:!!row;
    const title=checking?'Consultar resultado':exit?'Registrar saída':fleet?'Registrar regresso':'Registrar entrada';
    const subtitle=checking?pending.title:row?.prefix||row?.plate||'Veículo externo';
    const dialog=node('dialog','duty-dialog pp-dialog vh-dialog');
    const heading=node('h2','',title+' · '+subtitle);
    heading.id='vh-modal-title';dialog.setAttribute('aria-labelledby',heading.id);
    const form=node('form',''),box=div('duty-form'),fields=node('fieldset','vh-fields');
    const response=announce(node('p','duty-response'));
    const back=button('Voltar','secondary',leave),save=button(title,'primary');
    save.type='submit';save.disabled=true;
    box.append(node('p','duty-small','Serviço de '+civilLabel(checking?pending.check.date:data.date)+' · '+identity.label),
      fields,response,div('duty-actions',back,save));
    form.append(heading,box);dialog.append(form);document.body.append(dialog);
    let disabled=false,collect;
    function leave() {
      if(sending || (dirty && !pending && !disabled && !window.confirm('Descartar as alterações desta movimentação?')))return;
      close();
      if(disabled || pending)go(view,true);
    }
    dialog.oncancel=e=>{e.preventDefault();leave();};
    form.oninput=e=>{
      if(e.target.type!=='search' && !pending && !disabled) {
        dirty=true;response.textContent='';
      }
    };
    form.onsubmit=e=>{e.preventDefault();if(!save.disabled)void submit();};
    modal=dialog;dialog.showModal();
    function lock(value) {
      sending=value;save.disabled=back.disabled=value;fields.disabled=value || !!pending;
    }
    function stop(message,refresh=true) {
      pending=null;lock(false);disabled=fields.disabled=refresh;response.textContent=message;
      save.disabled=refresh;save.textContent=title;
      if(refresh)back.textContent='Voltar e atualizar';
    }
    function unknown() {
      lock(false);save.textContent='Consultar resultado';
      response.textContent='Aguardando a confirmação do Gestão. Confira o envio original. Referência '+pending.check.requestId+'.';
    }
    async function submit() {
      if(!live() || disabled || sending)return;
      const read=!!pending;
      let payload;
      if(!read) {
        const extra=collect?.();
        if(!extra)return;
        const check={requestId:crypto.randomUUID(),date:data.date,id:row?.id??null,action:exit?'saida':'entrada'};
        pending={check,title:row?.prefix||row?.plate||extra.plate};
        payload={...check,...extra};
      }
      const {check}=pending;
      lock(true);
      response.textContent=read?'Consultando o registro original…':'Conferindo e registrando no Gestão…';
      try {
        const result=await command(view+(read?'-receipt':'-write'),read?check:payload);
        if(!live())return;
        if(result?.requestId!==check.requestId)return unknown();
        if(result.state==='confirmed') {
          notice=(exit?'Saída registrada':fleet?'Regresso registrado':'Entrada registrada')+' · '+pending.title+
            (result.at?' · '+clock(result.at):'');
          pending=null;query='';inside=!exit;close();go(view,true,{movement:true});
        } else if(result.state==='conflict')stop('A situação mudou ou este veículo já tem um registro. Confira a lista atualizada.');
        else if(result.state==='rejected')stop('O Gestão recusou o registro. Confira a função, o destino e os ocupantes.');
        else unknown();
      } catch(error) {
        if(!live())return;
        if(read)return unknown();
        if(['STALE','MODULE_DENIED'].includes(error.code))
          stop('O serviço, a viatura ou a composição mudou. Atualize e confira antes de registrar.');
        else if(['NOT_SENT','INVALID','BUSY'].includes(error.code))
          stop('O registro não foi enviado. Confira os dados e as outras movimentações pendentes.',false);
        else unknown();
      }
    }
    if(checking)return submit();
    const field=(name,input)=>fields.append(node('label','pp-field',name,input));
    const required=name=>{
      const input=node('input','');
      input.name=name;input.maxLength=240;input.autocomplete='off';input.required=true;input.pattern='.*\\S.*';
      input.oninput=()=>upper(input);return input;
    };
    if(!fleet) {
      if(exit) {
        showValue(fields,'Procedência',row.origin);
        showValue(fields,'Entrada',clock(row.at));showValue(fields,'Condutor',row.driver);
        showValue(fields,'Guarnição',row.crew.join(' · '));
        const target=dropdown(data.destinations,'destination');field('Destino da saída',target);
        collect=()=>({destination:target.value,stamp:row.stamp});
      } else {
        const plate=required('plate'),origin=required('origin'),driver=required('driver');
        const passengers=node('textarea',''),notes=node('textarea',''),target=dropdown(data.arrivals,'destination');
        passengers.rows=notes.rows=2;passengers.maxLength=7230;notes.maxLength=1000;
        passengers.oninput=()=>upper(passengers);passengers.name='crew';notes.name='notes';
        field('Placa ou identificação',plate);field('Procedência',origin);field('Condutor',driver);
        field('Guarnição (opcional, uma pessoa por linha)',passengers);
        field('Destino da entrada',target);field('Observações (opcional)',notes);
        collect=()=>{
          const crew=passengers.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
          if(crew.length>30 || crew.some(x=>x.length>240) ||
             new Set([driver.value,...crew].map(x=>normal(x).replace(/\s+/g,' '))).size!==crew.length+1) {
            response.textContent='Confira os nomes. Inclua até 30 integrantes, sem repetir pessoas ou o condutor.';return;
          }
          return {stamp:data.stamp,plate:plate.value.trim(),origin:origin.value.trim(),driver:driver.value.trim(),
            crew,destination:target.value,notes:notes.value.trim()};
        };
      }
      save.disabled=false;fields.querySelector('input,select')?.focus();return;
    }
    response.textContent='Conferindo guarnição e condutor…';
    let prepared;
    try {
      prepared=await command('fleet-edit',reference(row));
      if(!live())return;
      if(prepared.id!==row.id || prepared.date!==data.date || prepared.action!==(exit?'saida':'entrada'))
        return stop('A situação da viatura mudou. Confira a lista atualizada.');
    } catch {
      if(live())stop('Não foi possível conferir a viatura. Atualize a lista e tente abrir novamente.');
      return;
    }
    response.textContent='';
    for(const warning of prepared.warnings)fields.append(msg(warning));
    const target=dropdown(data.destinations,'destination');
    if(exit)field('Destino da saída',target);
    else fields.append(node('p','duty-prompt','Confirme quem está voltando. Quem ficar no local mantém a situação anterior. A saída original será preservada.'));
    let driver=prepared.driver,crew=[...prepared.crew],sequence=0;
    const driverBox=div('vh-members'),crewBox=div('vh-members'),picker=div('vh-picker');
    fields.append(node('h3','','Condutor'),driverBox,node('h3','','Guarnição'),crewBox,picker);
    function paintCrew(){
      ++sequence;clearTimeout(timer);picker.replaceChildren();picker.hidden=true;
      driverBox.replaceChildren();crewBox.replaceChildren();
      save.disabled=!driver;
      const selectDriver=button(driver?'Trocar':'Selecionar condutor','plain',()=>pick(true));
      selectDriver.dataset.driver='';
      if(driver)driverBox.append(div('vh-member',node('strong','',label(driver)),selectDriver));
      else driverBox.append(selectDriver);
      for(const person of crew) {
        const remove=button('Retirar','plain',()=>{
          dirty=true;crew=crew.filter(p=>p.id!==person.id);paintCrew();
        });
        remove.setAttribute('aria-label','Retirar '+person.name);
        crewBox.append(div('vh-member',node('span','',label(person)),remove));
      }
      const add=button('Adicionar integrante','plain',()=>pick(false));
      add.disabled=crew.length>=30;add.dataset.addMember='';crewBox.append(add);
    }
    function pick(isDriver) {
      ++sequence;clearTimeout(timer);
      picker.replaceChildren();picker.hidden=false;
      (isDriver?driverBox:crewBox).after(picker);
      const field=node('input','');
      field.id='fleet-person';field.type='search';field.autocomplete='off';field.maxLength=100;
      field.placeholder='Nome ou RG';field.autocapitalize='characters';
      const end=button('Fechar busca','plain',paintCrew);
      const results=div('vh-results'),hint=announce(node('p','duty-small','Digite pelo menos dois caracteres.'));
      picker.append(node('label','pp-field',isDriver?'Buscar condutor':'Buscar integrante',field),hint,results,end);
      save.disabled=true;
      function search(){
        upper(field);const term=field.value.trim(),run=++sequence;
        clearTimeout(timer);results.replaceChildren();
        if(term.length<2){hint.textContent='Digite pelo menos dois caracteres.';return;}
        hint.textContent='Consultando militares…';
        timer=setTimeout(async()=>{
          if(!live() || sequence!==run)return;
          try {
            const data=await command('fleet-search',{query:term});
            if(!live() || run!==sequence)return;
            const chosen=[driver,...crew].filter(Boolean);
            const rows=data.rows.filter(x=>!chosen.some(p=>p.id===x.id || (p.rg && p.rg===x.rg) || normal(p.name)===normal(x.name)));
            hint.textContent=data.warnings.join(' ') || (rows.length?'Ordenados por RG.':'Nenhum outro militar disponível nesta busca.');
            for(const person of rows) {
              const add=button(label(person),'plain',()=>{
                if(isDriver)driver=person;else crew.push(person);
                dirty=true;paintCrew();
              });
              add.dataset.fleetPerson='';results.append(add);
            }
          } catch {
            if(live() && run===sequence)hint.textContent='Não foi possível consultar. Tente a busca novamente.';
          }
        },275);
      }
      field.oninput=search;field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search();}};
      field.focus();picker.scrollIntoView({block:'nearest'});
    }
    paintCrew();
    collect=()=>{
      if(!driver || !picker.hidden)return;
      return {stamp:prepared.stamp,destination:exit?target.value:'Quartel',driver:reference(driver),crew:crew.map(reference)};
    };
  }
  function suspend(){generation++;clearTimeout(timer);}
  return {initial:force=>{if(!force)query='';return command(view+'-list',{});},
    render,feedback,suspend,busy:()=>!!modal,pending:()=>!!pending,unsaved:()=>dirty || !!pending,
    dispose(){close();pending=null;query=notice='';}};
}
