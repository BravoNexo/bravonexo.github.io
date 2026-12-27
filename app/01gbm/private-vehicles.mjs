import { reasons } from './people.mjs?v=1.25';

const view='private', limit=20;
const clean=value=>value.trim().toUpperCase();
const label=person=>person.name+(person.document?' · '+(person.type==='militar'?'RG ':'Doc. ')+person.document:'');
const proof=({person,query,cursor})=>({id:person.id,stamp:person.stamp,query,cursor});
function key(person) {
  return person.type==='militar' && /^\d{4,9}$/.test(person.document)?'RG'+person.document.replace(/^0+/,''):person.id;
}
function inputCaps(input) {
  const a=input.selectionStart,b=input.selectionEnd,v=input.value.toUpperCase();
  if(input.value!==v) {
    input.value=v;
    if(a!==null && b!==null)input.setSelectionRange(a,b);
  }
}
export function createPrivateVehicles({node,div,pill,identity,localTime,civilLabel,command,current,go}) {
  let generation=0, handoff=null, modal=null, pending=null, notice=null, sending=false, dirty=false;
  const timers=new Set();
  const live=version=>generation===version && current(view);
  const format=at=>localTime.format(new Date(at));
  function button(title,style,click) {
    const b=node('button','pp-btn '+style,title);
    b.type='button';
    if(click)b.onclick=click;
    return b;
  }
  function message(text,good=false) {
    const el=node('p','pp-message'+(good?' ok':''),text);
    el.setAttribute('role','status');
    return el;
  }
  function clearModal() {
    modal?.close();modal?.remove();modal=null;
    dirty=false;
  }
  function select(person,source) {
    // Use the clicked row only as a search hint, never as authority to record a trip.
    // A filtered people page can differ from the all-category vehicle picker.
    // Resolve broad military name searches by RG and verify the same ID below.
    const known=source?.view==='people-search' &&
      !(source.category==='militar' && !person.plate && /^\d{4,9}$/.test(person.document));
    handoff={id:person.id,query:known?source.query:(/^\d{4,9}$/.test(person.document)?person.document:person.name.slice(0,100)),
      cursor:known?source.cursor:null,plate:known?person.plate:null};
  }
  async function initial() {
    const ref=handoff, version=++generation;
    handoff=null;
    if(!ref || pending)return {garage:await command('private-inside',{cursor:null})};
    const result=await command('people-search',{query:ref.query,cursor:ref.cursor});
    if(!live(version))return {};
    const person=result.rows.find(row=>row.id===ref.id && row.type==='militar');
    if(!person || (ref.plate && person.plate!==ref.plate))return {stale:true};
    return {owner:{person,query:ref.query,cursor:ref.cursor},garage:await command('private-owner',{id:person.id})};
  }

  // The current query and cursor travel with each selection, so the server
  // can check that exact record again before writing the vehicle and riders.
  function picker({kind,title,liveHere,changed,choose,blocked}) {
    const input=node('input','');
    input.id='pv-'+kind+'-query';
    input.type='search';input.autocomplete='off';input.maxLength=100;
    input.autocapitalize='characters';input.spellcheck=false;
    input.placeholder=kind==='owner'?'Nome, RG ou placa':'Nome ou RG';
    const status=node('p','pv-status'), results=div('pv-matches');
    status.setAttribute('role','status');
    const element=div('pv-picker',node('label','pp-field',title,input),status,results);
    const seen=new Set();
    let ticket=0,timer;
    function clear() {
      ++ticket;
      clearTimeout(timer);timers.delete(timer);
      seen.clear();results.replaceChildren();status.textContent='';
    }
    function reset() {clear();input.value='';}
    async function find(cursor=null) {
      const query=clean(input.value);
      if(!liveHere() || query.length<2)return;
      if(!cursor)clear();
      const id=++ticket, valid=()=>id===ticket && liveHere();
      status.textContent='Consultando o Gestão…';
      try {
        const page=await command('people-search',{query,cursor});
        if(!valid())return;
        for(const person of page.rows) {
          if(seen.has(person.id) || (kind!=='passenger' && person.type!=='militar'))continue;
          seen.add(person.id);
          const text=div('pv-match-info',node('strong','',label(person)));
          if(kind==='owner' && person.plate)text.append(node('span','pp-plate',person.plate));
          const item=button('', 'pv-match',()=>{
            if(!valid() || blocked?.(person))return;
            reset();choose({person,query,cursor});
          });
          const reason=blocked?.(person);
          if(reason)item.disabled=true;
          else if(kind==='owner')item.dataset.pvOwner=person.id;
          else if(kind==='driver')item.dataset.pvDriver=person.id;
          else item.dataset.pvAdd=person.id;
          item.append(text,node('span','pv-pick-label',reason||(kind==='owner'?'Ver veículos':kind==='driver'?'Selecionar':'Adicionar')));
          results.append(item);
        }
        status.textContent=seen.size?'':page.cursor?'Continue a busca na próxima página.':'Nenhum cadastro encontrado.';
        for(const warning of page.warnings||[])results.append(message(warning));
        if(page.cursor) {
          const more=button('Carregar mais','plain',()=>{more.remove();void find(page.cursor);});
          results.append(more);
        }
      } catch(error) {
        if(!valid())return;
        clear();
        status.textContent=error.code==='MODULE_DENIED'?'Consulta indisponível para sua conta.':'Não foi possível concluir a busca.';
        results.append(button('Tentar novamente','plain',()=>void find()));
      }
    }
    input.oninput=()=>{
      inputCaps(input);clear();
      const query=clean(input.value);
      changed?.(query);
      if(!query)return;
      if(query.length<2){status.textContent='Digite pelo menos 2 caracteres.';return;}
      status.textContent='Buscando…';
      timer=setTimeout(()=>{timers.delete(timer);void find();},300);timers.add(timer);
    };
    input.onkeydown=e=>{
      if(e.key==='Enter' && !e.isComposing) {
        e.preventDefault();
        if(clean(input.value).length>=2) {changed?.(clean(input.value));void find();}
      }
    };
    return {element,input,reset,clear};
  }
  function feedback(container) {
    if(notice) {
      container.append(message(notice.text,notice.good));notice=null;
    }
    if(pending) {
      const box=message('Falta confirmar '+pending.plate+'. Referência '+pending.check.requestId+'.');
      const check=button('Consultar resultado','solid',async()=>{
        if(!pending || sending || modal)return;
        sending=true;check.disabled=true;
        const version=generation;
        try {
          const result=await command('private-receipt',pending.check);
          if(live(version) && finish(result))return;
          if(live(version) && result?.requestId===pending.check.requestId && ['conflict','rejected'].includes(result.state)) {
            notice={text:'O Gestão não registrou a movimentação de '+pending.plate+'. Confira a situação atual.',good:false};
            pending=null;sending=false;go(view,true);return;
          }
        } catch { /* Keep the same reference available. */ }
        if(!live(version))return;
        box.firstChild.textContent='Ainda sem confirmação para '+pending.plate+'. Referência '+pending.check.requestId+'.';
        sending=false;check.disabled=false;
      });
      box.append(check);container.append(box);
    }
  }
  function finish(result) {
    if(!pending || result?.requestId!==pending.check.requestId || result.state!=='confirmed')return false;
    const verb=pending.check.action==='entrada'?'Entrada':'Saída';
    notice={text:verb+' registrada · '+pending.plate+(result.at?' · '+format(result.at):''),good:true};
    sending=false;pending=null;handoff=null;clearModal();
    go(view,true,{movement:true});
    return true;
  }
  function render(container,{garage,owner,stale},key,direction) {
    const version=generation, here=()=>live(version);
    handoff=null;
    feedback(container);
    const metric=node('span','pp-count');
    const surface=div('pp-surface pv-surface',div('pp-head',node('h2','','Veículos particulares'),metric));
    const list=div('pv-list'), subhead=div('pv-subhead'), searchHost=div('pv-search');
    let request=0, selected=owner, showingInside=false;
    const back=button(direction?'Nova busca':'Ver na unidade','plain',()=>go(view,true));
    function updateDirection(next) {
      direction=next;
      // The vehicle may still be parked after its driver has left on foot.
      list.hidden=subhead.hidden=showingInside && direction==='entrada';
      for(const b of list.querySelectorAll('[data-pv-action]')) {
        b.hidden=!!direction && b.dataset.pvAction!==direction;
        b.disabled=b.hidden || !!pending;
        b.closest('.pp-person').querySelector('.pp-direction-warning').hidden=!b.hidden;
      }
    }
    function title(text,canReturn=true) {
      subhead.replaceChildren(node('h3','',text));
      if(canReturn)subhead.append(back);
    }
    function clear() {
      ++request;selected=null;metric.hidden=true;list.replaceChildren();subhead.replaceChildren();
      showingInside=false;list.hidden=subhead.hidden=false;
    }
    const search=picker({kind:'owner',title:'Buscar militar ou veículo',liveHere:here,
      changed:query=>{
        clear();
        if(query)title('Busca');
        else if(!owner && garage)show(garage);
        else go(view,true);
      },
      choose:async item=>{
        clear();selected=item;const token=request;
        title(label(item.person));search.input.value=item.query;
        list.append(node('p','pv-status','Consultando veículos…'));
        try {
          const data=await command('private-owner',{id:item.person.id});
          if(here() && token===request)show(data);
        } catch(error) {
          if(here() && token===request)list.replaceChildren(message(error.code==='MODULE_DENIED'?
            'Consulta indisponível para sua conta.':'Não foi possível consultar os veículos. Faça uma nova busca.'));
        }
      }
    });
    searchHost.append(search.element);
    surface.append(searchHost,subhead,list);container.append(surface);
    if(stale) {
      clear();title('Confira o cadastro');
      list.append(message('A ficha selecionada mudou. Busque o militar novamente.'));
      return updateDirection;
    }
    function show(page,append=false) {
      if(!append) {
        showingInside=!selected;
        list.replaceChildren();
        metric.hidden=!Number.isInteger(page.total) || !!selected;
        metric.replaceChildren(node('strong','',String(page.total??'')),' na unidade');
        title(selected?label(selected.person):'Na unidade',!!selected);
        if(!page.canWrite)list.append(message('Somente consulta. O registro depende da função na Guarda e das permissões do Gestão.'));
      }
      const plates=selected?.person.plate?.split(' · ')||[];
      const match=row=>plates.includes(row.plate);
      const rows=[...page.rows].sort((a,b)=>Number(match(b))-Number(match(a)));
      if(plates.length && !rows.some(match)) {
        list.append(message('A placa da busca não aparece entre os veículos deste militar. Confira o vínculo antes de registrar.'));
        return;
      }
      for(const row of rows) {
        const info=div('pp-info',node('strong','pv-plate',row.plate));
        const details=[row.model,row.color].filter(Boolean).join(' · ');
        if(details)info.append(node('span','',details));
        if(!selected && row.owner)info.append(node('span','','Responsável · '+row.owner));
        if(row.inside && row.driver)info.append(node('span','','Condutor na entrada · '+row.driver));
        info.append(node('span',row.inside?'pv-here':'',row.inside?(row.at?'Entrada · '+format(row.at):'Na unidade'):'Fora da unidade'));
        const card=div('pp-person'+(row.inside?' in':'')+(match(row)?' pv-highlight':''),info);
        if(page.canWrite && row.stamp) {
          const action=row.inside?'saida':'entrada', caption=row.inside?'Registrar saída':'Registrar entrada';
          const choice=selected;
          const b=button(caption,row.inside?'out':'solid',()=>open(row,page.date,choice));
          b.disabled=!!pending;b.dataset.pvAction=action;
          b.setAttribute('aria-label',caption+' · '+row.plate);
          if(direction)info.append(node('span','pp-direction-warning',row.inside?'Selecione Saída para este veículo.':'Selecione Entrada para este veículo.'));
          card.append(b);
        } else if(page.canWrite)card.append(pill('Conferir cadastro','grey'));
        list.append(card);
      }
      if(direction)updateDirection(direction);
      if(!rows.length && !append)list.append(node('p','pv-empty',selected?'Nenhum veículo ativo vinculado a este militar.':'Nenhum veículo particular na unidade.'));
      if(page.cursor && !selected) {
        const token=request;
        const more=button('Carregar mais','plain',async()=>{
          more.disabled=true;
          try {
            const data=await command('private-inside',{cursor:page.cursor});
            if(!here() || request!==token)return;
            if(data.date!==page.date || data.canWrite!==page.canWrite) {
              list.replaceChildren(message('A equipe ou o serviço mudou. Use Atualizar para consultar a lista.'));return;
            }
            more.remove();show(data,true);
          } catch {
            if(!here() || request!==token)return;
            more.textContent='Tentar novamente';more.disabled=false;
          }
        });
        list.append(more);
      }
    }
    if(owner)search.input.value=owner.query;
    show(garage);
    if(direction)return updateDirection;
  }

  function open(row,date,selected) {
    if(pending || modal || sending || !current(view))return;
    const version=generation, exit=row.inside, action=exit?'saida':'entrada', word=exit?'saída':'entrada';
    const dialog=node('dialog','duty-dialog pv-dialog'), form=node('form','');
    modal=dialog;
    const title=node('h2','',(exit?'Saída':'Entrada')+' · '+row.plate);
    title.id='pv-dialog-title';dialog.setAttribute('aria-labelledby',title.id);
    const fields=div('duty-form',node('p','duty-small','Serviço de '+civilLabel(date)+' · '+identity.label));
    const details=[row.model,row.color,row.owner && 'Responsável · '+row.owner].filter(Boolean).join(' · ');
    if(details)fields.append(node('strong','pv-details',details));
    const content=node('fieldset','pv-fields');
    const vehicleReason=node('input','');
    vehicleReason.type='text';vehicleReason.name='reason';vehicleReason.maxLength=240;
    vehicleReason.required=true;vehicleReason.autocomplete='off';
    vehicleReason.placeholder=exit?'Ex. Fim do serviço':'Ex. Prontidão';
    const driverBox=div('pv-driver'), chosen=div('pv-chosen'), summary=node('p','duty-prompt');
    const response=node('p','duty-response');response.setAttribute('role','status');
    const back=button('Voltar','plain',leave), submit=button('Registrar '+word,exit?'out':'solid');
    submit.type='submit';
    const people=new Map();
    let driver=!exit && selected?.person.stamp?selected:null, stale=false, driverSearch, moveDriver;
    const shown=()=>modal===dialog && live(version);
    const available=()=>shown() && !sending && !pending && !stale;
    const eligible=p=>p.inside===exit;
    const isDriver=p=>driver && key(driver.person)===key(p);
    function leave() {
      if(sending || (dirty && !stale && !pending && !window.confirm('Descartar o preenchimento desta movimentação?')))return;
      clearModal();
      if(stale || pending)go(view,true);
    }
    function describe() {
      const count=people.size;
      summary.textContent=count===0?'Só o veículo será movimentado. A presença das pessoas permanece igual.':
        (exit?'Saída':'Entrada')+' do veículo e de '+count+(count===1?' pessoa selecionada.':' pessoas selecionadas.');
      if(moveDriver)moveDriver.disabled=!moveDriver.checked && count>=limit;
      if(!sending && !pending && !stale)submit.disabled=!exit && !driver;
    }
    function reasonFor(person) {
      const select=node('select','');
      select.name='person-reason';select.required=true;
      select.setAttribute('aria-label','Motivo da '+word+' de '+person.name);
      const options=reasons(person.type,exit);
      for(const text of ['',...options]) {
        const option=node('option','',text||'Selecione o motivo');
        option.value=text;select.append(option);
      }
      select.onchange=()=>{select.dataset.chosen='yes';};
      const sync=()=>{
        if(!select.dataset.chosen)select.value=options.find(s=>clean(s)===clean(vehicleReason.value))||'';
      };
      sync();
      return {select,sync};
    }
    function renderPeople() {
      chosen.replaceChildren();
      driverBox.querySelector('.pv-driver-reason')?.remove();
      for(const [k,{item,select}] of people) {
        const who=item.person;
        if(isDriver(who)) {
          moveDriver?.closest('label')?.after(node('label','pp-field pv-driver-reason','Motivo da '+word+' do condutor',select));
          continue;
        }
        const name=node('strong','',label(who));
        const remove=button('Remover','pv-remove',()=>{
          if(!available())return;
          dirty=true;people.delete(k);
          passengers.reset();renderPeople();
        });
        remove.setAttribute('aria-label','Remover '+who.name+' da '+word);
        chosen.append(div('pv-rider',div('pv-line',name,remove),node('label','pp-field','Motivo da '+word,select)));
      }
      describe();
    }
    function add(item) {
      if(!available() || !eligible(item.person) || !item.person.stamp || people.size>=limit || people.has(key(item.person)))return;
      dirty=true;
      people.set(key(item.person),{item,...reasonFor(item.person)});
      renderPeople();
    }
    function renderDriver() {
      driverBox.replaceChildren();moveDriver=null;
      const find=picker({kind:'driver',title:'Buscar condutor',liveHere:available,
        blocked:p=>!p.stamp?'Conferir cadastro':isDriver(p)?'Selecionado':null,
        choose:item=>{
          if(!available())return;
          dirty=true;
          if(driver)people.delete(key(driver.person));
          driver=item;
          // An existing passenger who takes the wheel keeps their movement
          // only if this search returned the same record, still eligible.
          const k=key(driver.person), included=people.get(k);
          if(included) {
            if(driver.person.id===included.item.person.id && eligible(driver.person))included.item=item;
            else people.delete(k);
          }
          passengers.reset();renderDriver();renderPeople();
        }});
      const details=node('details','pv-driver-find',node('summary','',driver?'Trocar condutor':exit?'Informar condutor (opcional)':'Selecionar condutor'),find.element);
      driverSearch=find.input;
      details.ontoggle=()=>{if(!details.open)find.reset();};
      details.open=!driver && !exit;
      if(driver) {
        const person=driver.person;
        driverBox.append(node('h3','','Condutor'),node('strong','pv-driver-name',label(person)));
        if(eligible(person)) {
          const check=node('input','');check.type='checkbox';check.name='move-driver';
          moveDriver=check;
          check.checked=people.has(key(person));check.disabled=!check.checked && people.size>=limit;
          check.onchange=()=>{
            if(!available())return;
            if(check.checked)add(driver);
            else {dirty=true;people.delete(key(person));renderPeople();}
            check.checked=people.has(key(person));
          };
          driverBox.append(node('label','pv-check',check,'Registrar também a '+word+' do condutor'));
        } else driverBox.append(node('p','duty-small',exit?'O condutor já consta fora da unidade.':'O condutor já consta na unidade.'));
        if(exit)driverBox.append(button('Retirar condutor','pv-remove',()=>{
          if(!available())return;
          dirty=true;people.delete(key(driver.person));driver=null;
          passengers.reset();renderDriver();renderPeople();
        }));
      }
      driverBox.append(details);
    }
    const passengers=picker({kind:'passenger',title:exit?'Quem sai junto?' : 'Adicionar caronas',liveHere:available,
      blocked:p=>!p.stamp?'Conferir cadastro':isDriver(p)?'Condutor':people.has(key(p))?'Selecionado':
        !eligible(p)?(exit?'Já está fora':'Já está dentro'):people.size>=limit?'Limite atingido':null,
      choose:item=>{add(item);}});
    vehicleReason.oninput=()=>{
      vehicleReason.setCustomValidity('');
      for(const {sync} of people.values())sync();
    };
    renderDriver();renderPeople();
    content.append(node('label','pp-field','Motivo da '+word+' do veículo',vehicleReason),driverBox,passengers.element,chosen,summary);
    const actions=div('duty-actions',back,submit);
    fields.append(content,response,actions);form.append(title,fields);dialog.append(form);
    dialog.oncancel=e=>{e.preventDefault();leave();};
    form.oninput=event=>{if(event.target.type!=='search')dirty=true;response.textContent='';};
    function lock(locked) {
      sending=locked;
      content.disabled=locked || !!pending || stale;
      submit.disabled=locked || stale;
      back.disabled=locked;
    }
    function unresolved() {
      lock(false);submit.textContent='Consultar resultado';
      response.textContent='Ainda sem confirmação. Consulte o envio original. Referência '+pending.check.requestId+'.';
    }
    function stopped(text,refresh=true) {
      pending=null;stale=refresh;
      lock(false);response.textContent=text;
      submit.textContent='Registrar '+word;
      if(stale)back.textContent='Voltar e atualizar';
    }
    form.onsubmit=async event=>{
      event.preventDefault();
      if(sending || stale || !shown())return;
      const checking=!!pending;
      if(!checking) {
        const unfinished=[driverSearch,passengers.input].find(field=>field.value.trim());
        if(unfinished) {
          response.textContent='Selecione a pessoa na lista ou limpe a busca antes de registrar.';
          unfinished.focus();return;
        }
        if(!exit && !driver)return;
        if(!vehicleReason.value.trim()) {
          vehicleReason.setCustomValidity('Informe o motivo.');vehicleReason.reportValidity();return;
        }
        pending={plate:row.plate,check:{requestId:crypto.randomUUID(),date,id:row.id,action}};
      }
      const {check}=pending;
      const payload=checking?check:{...check,stamp:row.stamp,source:row.source,driver:driver?proof(driver):null,
        reason:vehicleReason.value.trim(),
        people:[...people.values()].map(({item,select})=>({...proof(item),reason:select.value}))};
      lock(true);notice=null;
      response.textContent=checking?'Consultando o envio original…':'Conferindo a situação e registrando no Gestão…';
      try {
        const result=await command(checking?'private-receipt':'private-write',payload);
        if(!shown() || finish(result))return;
        if(result?.requestId!==check.requestId)return unresolved();
        if(result.state==='conflict')stopped('A situação mudou. Atualize a lista antes de registrar.');
        else if(result.state==='rejected')stopped('O Gestão recusou o registro. Confira a função de serviço, a placa e as pessoas selecionadas.');
        else unresolved();
      } catch(error) {
        if(!shown())return;
        if(checking)return unresolved();
        if(['STALE','MODULE_DENIED'].includes(error.code))
          stopped('A função, o veículo ou uma das pessoas mudou. Atualize a lista antes de continuar.');
        else if(['BUSY','NOT_SENT','INVALID'].includes(error.code))
          stopped('A solicitação parou antes do envio. Confira o preenchimento e a conexão.',false);
        else unresolved();
      }
    };
    document.body.append(dialog);
    dialog.showModal();
  }
  function suspend() {
    ++generation;
    for(const timer of timers)clearTimeout(timer);
    timers.clear();
  }
  return {initial,render,select,feedback,suspend,busy:()=>!!modal || sending,
    unsaved:()=>dirty || !!pending,pending:()=>!!pending,
    dispose() {suspend();clearModal();handoff=null;pending=null;notice=null;sending=false;}
  };
}
