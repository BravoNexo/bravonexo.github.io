const zone=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',
  day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function localMinute(ms) {
  const {year,month,day,hour,minute}=Object.fromEntries(zone.formatToParts(ms).map(p=>[p.type,p.value]));
  return year+'-'+month+'-'+day+'T'+hour+':'+minute;
}
const serviceDay=minute=>{
  if(minute.slice(11)>='08:00')return minute.slice(0,10);
  return new Date(Date.parse(minute.slice(0,10)+'T00:00Z')-86400000).toISOString().slice(0,10);
};
// Convert the Brasília wall clock independently of the browser's own zone.
// Round-trip the result, including historical daylight-saving boundaries.
function utc(minute) {
  const wall=Date.parse(minute+'Z');
  if(!Number.isFinite(wall))return null;
  let ms=wall+3*3600000;
  ms+=wall-Date.parse(localMinute(ms)+'Z');
  return localMinute(ms)===minute?new Date(ms).toISOString():null;
}
const titles={CONDICAO:'Condição da viatura',ABASTECIMENTO:'Abastecimento',ALTERACAO:'Alteração',
  MANUTENCAO:'Manutenção',SISGEO:'SISGEO',COLISAO:'Colisão',OBSERVACAO_GERAL:'Observação geral'};
const results={CONDICAO:['Operante','Inoperante'],MANUTENCAO:['Em andamento','Concluída'],SISGEO:['Pendente','Regularizado']};
const placeLabel={COLISAO:'Local da colisão',ABASTECIMENTO:'Posto ou fornecedor',MANUTENCAO:'Oficina ou fornecedor'};
const personLabel=person=>person.name+(person.rg?' · RG '+person.rg:'');
const decimal=(value,pattern)=>pattern.test(value.trim())?value.trim().replace(',','.'):null;
function cents(text) {
  const value=decimal(text,/^\d{1,14}([,.]\d{1,2})?$/);
  if(!value)return null;
  const [reais,fraction='']=value.split('.');
  const total=Number(reais+fraction.padEnd(2,'0'));
  return Number.isSafeInteger(total) && total>0?total:null;
}
function amountText(amount) {
  if(amount==null)return '';
  const digits=String(amount).padStart(3,'0');
  return digits.slice(0,-2)+','+digits.slice(-2);
}
const volume=text=>decimal(text,/^\d{1,9}([,.]\d{1,3})?$/);
const mileage=text=>decimal(text,/^\d{1,13}([,.]\d)?$/);

export function createDriverForms({node,div,identity,localTime,civilLabel,command,current,send,refresh}) {
  let active;
  function close() {
    const prev=active;
    active=null;
    if(!prev)return;
    clearTimeout(prev.timer);
    prev.dialog.close();prev.dialog.remove();
  }
  async function open(data,options,startClock=performance.now()) {
    const {action,row,vehicleId}=options;
    const edit=action==='correct',notesOnly=action==='notes',kind=edit?row?.kind:options.kind;
    if(active || !current() || (edit?!data.canCorrect || !row?.stamp:notesOnly?!data.canNotes:action!=='event'||!data.canWrite) ||
       (!notesOnly && !Object.hasOwn(titles,kind)))return;
    const fuel=kind==='ABASTECIMENTO',collision=kind==='COLISAO',general=kind==='OBSERVACAO_GERAL';
    const dialog=node('dialog','duty-dialog df-dialog');
    const session={dialog,dirty:false,sending:false,stale:false};
    active=session;
    const live=()=>session===active && current();
    const writable=()=>live() && !session.stale && !session.sending;
    const title=notesOnly?'Observações do serviço':edit?'Editar · '+titles[kind]+(row.prefix?' · '+row.prefix:''):titles[kind];
    const heading=node('h2','',title);
    heading.id='df-title';heading.tabIndex=-1;dialog.setAttribute('aria-labelledby',heading.id);
    const form=node('form',''),fields=node('fieldset','df-fields'),response=node('p','duty-response');
    form.noValidate=true;response.setAttribute('role','status');
    const button=(text,style,run)=>{
      const b=node('button','pp-btn '+style,text);
      b.type='button';b.onclick=run;return b;
    };
    const back=button('Voltar','plain',cancel);
    const saveLabel=notesOnly?'Salvar observações':edit?'Salvar correção':'Registrar';
    const save=node('button','pp-btn solid',saveLabel);
    save.type='submit';save.disabled=true;
    const footer=div('df-footer',response,div('duty-actions',back,save));
    const body=div('df-body',node('p','duty-small','Serviço de '+civilLabel(data.date)+' · '+identity.label),fields);
    form.append(heading,body,footer);
    dialog.append(form);document.body.append(dialog);
    function cancel() {
      if(!live() || session.sending)return;
      if(session.dirty && !window.confirm('Descartar os dados preenchidos nesta janela?'))return;
      close();
      if(session.stale)refresh();
    }
    function message(text,element) {
      response.textContent=text;
      if(element) {
        element.setAttribute('aria-invalid','true');
        element.focus({preventScroll:true});
        element.scrollIntoView({block:'center'});
      }
    }
    function stop(error) {
      if(!live())return;
      const code=error?.code;
      const stale=['STALE','MODULE_DENIED'].includes(code);
      session.stale=stale;session.sending=false;
      fields.disabled=stale;save.disabled=stale;back.disabled=false;
      save.textContent=saveLabel;
      if(stale)back.textContent='Voltar e atualizar';
      const messages={
        STALE:'O serviço ou o registro mudou. Confira os dados antes de atualizar o livro.',
        MODULE_DENIED:edit?'O Gestão não autoriza editar este lançamento com sua função atual.':'Sua função atual não permite este lançamento.',
        NOT_SENT:'O envio não foi iniciado. Confira a conexão e as confirmações pendentes.',
        INVALID:'Verifique os campos preenchidos, o horário e os motivos informados.',
        BUSY:'O serviço está ocupado. Aguarde e confira as pendências.',
        REJECTED:'O Gestão recusou o lançamento. Confira a viatura, o horário, o condutor e os dados informados.'
      };
      message(messages[code]||'Não foi possível confirmar. Confira o resultado antes de enviar novamente.');
    }
    dialog.oncancel=e=>{e.preventDefault();cancel();};
    form.oninput=e=>{
      if(!writable())return;
      if(e.target.type!=='search')session.dirty=true;
      e.target.removeAttribute('aria-invalid');response.textContent='';
    };
    form.onsubmit=e=>e.preventDefault();
    dialog.showModal();heading.focus();
    let prepared;
    if(edit) {
      const immutable=[localTime.format(new Date(row.at)),row.driver,row.km!=null?String(row.km).replace('.',',')+' km':null,row.result].filter(Boolean);
      body.insertBefore(node('p','df-summary',immutable.join(' · ')),fields);
      message('Conferindo os campos editáveis no Gestão…');
      try {
        prepared=await command('book-edit',{id:row.id,stamp:row.stamp});
        if(!live())return;
        if(!prepared || prepared.id!==row.id || prepared.date!==data.date || !prepared.changes || !prepared.stamp)
          return stop({code:'STALE'});
      } catch(error) {
        stop(error);save.disabled=true;
        if(live() && !session.stale)message('Não foi possível conferir este registro. Volte ao livro e abra a edição novamente.');
        return;
      }
      message('');
    }
    const original=prepared?.changes, controls={};
    function field(name,label,required=false,type='text',max=1000) {
      const input=node(type==='textarea'?'textarea':type==='select'?'select':'input','');
      if(input.tagName==='INPUT')input.type=type;
      input.name=name;input.required=required;input.autocomplete='off';input.id='df-'+name;
      if(type==='textarea'||type==='text'||type==='search')input.maxLength=max;
      const caption=node('label','df-label',label+(required?' *':''));
      caption.htmlFor=input.id;
      const wrapper=div('pp-field',caption,input);
      controls[name]=input;
      return wrapper;
    }
    function option(select,value,label=value) {
      const item=node('option','',label);item.value=value;select.append(item);
    }
    const duo=(left,right)=>div('df-duo',left,right);
    const entries=!notesOnly&&!edit;
    const vehicle=()=>data.vehicles.find(v=>v.id===controls.vehicleId?.value);
    if(!notesOnly)fields.append(node('p','df-hint','* Campo obrigatório'));
    if(entries && !general) {
      const picker=field('vehicleId','Viatura',true,'select');
      option(controls.vehicleId,'','Selecione a viatura');
      for(const v of data.vehicles)if(v.stamp)option(controls.vehicleId,v.id,v.prefix);
      controls.vehicleId.value=vehicleId||'';
      if(Object.hasOwn(results,kind)) {
        const result=field('result',kind==='CONDICAO'?'Condição':'Situação',true,'select');
        option(controls.result,'','Selecione');
        for(const value of results[kind])option(controls.result,value);
        fields.append(duo(picker,result));
      } else fields.append(picker);
    }
    const timed=entries && (fuel || collision);
    const backdate=fuel && data.role==='encarregado_motoristas';
    const currentMinute=()=>localMinute(Date.parse(data.now)+performance.now()-startClock);
    const selectedMinute=()=>controls.day.value+'T'+controls.time.value;
    const retroactive=()=>backdate && (controls.day.value<currentMinute().slice(0,10) ||
      selectedMinute()<data.date+'T08:00');
    let checkTime=()=>{},checkMileage=()=>{};
    if(timed) {
      const now=currentMinute();
      const date=field('day','Data',true,'date'),time=field('time','Hora de Brasília',true,'time');
      controls.day.value=now.slice(0,10);controls.day.max=controls.day.value;
      controls.day.min=backdate?'0001-01-01':data.date;
      controls.time.value=now.slice(11);
      const reason=field('reason','Motivo do lançamento retroativo',false,'text',500);
      const explanation=node('p','df-hint');
      explanation.setAttribute('role','status');
      fields.append(duo(date,time),explanation,reason);
      checkTime=()=>{
        const {day,time}=controls;
        const valid=day.value && time.value && /^\d{4}-/.test(day.value);
        day.max=currentMinute().slice(0,10);
        reason.hidden=!(valid && retroactive());
        controls.reason.required=!reason.hidden;
        reason.firstChild.textContent='Motivo do lançamento retroativo *';
        controls.reason.placeholder='Descreva o motivo com 10 a 500 caracteres';
        explanation.textContent=!reason.hidden?'Retroativo · Serviço de '+civilLabel(serviceDay(selectedMinute())):
          backdate?'Para data ou serviço anterior, informe o motivo.':'Informe um horário do serviço atual, iniciado às 8h.';
        explanation.classList.toggle('df-alert',!reason.hidden);
      };
      controls.day.oninput=controls.time.oninput=()=>{checkTime();checkMileage();};
      checkTime();
    }

    let driver=null;
    if(entries && !general) {
      const wrap=field('driver','Condutor',fuel,'search',100);
      const input=controls.driver, chosen=div('df-selected'), matches=div('df-results');
      const info=node('p','df-hint');
      input.placeholder='Buscar por nome ou RG';input.autocapitalize='characters';
      input.spellcheck=false;input.setAttribute('aria-controls','df-matches');
      info.setAttribute('role','status');matches.id='df-matches';
      fields.append(wrap,chosen,info,matches);
      let run=0;
      function selectDriver(person) {
        if(!writable())return;
        ++run;clearTimeout(session.timer);
        session.dirty=true;driver=person;
        input.value='';input.required=fuel && !driver;
        input.removeAttribute('aria-invalid');
        wrap.hidden=!!driver;matches.replaceChildren();info.textContent='';message('');
        chosen.replaceChildren();
        if(driver) {
          const swap=button('Trocar','plain',()=>selectDriver(null));
          chosen.append(div('df-who',node('span','','Condutor'),node('strong','',personLabel(driver))),swap);
          swap.focus({preventScroll:true});
        } else input.focus();
      }
      function search() {
        const a=input.selectionStart,b=input.selectionEnd;
        input.value=input.value.toLocaleUpperCase('pt-BR');
        if(a!==null && b!==null)input.setSelectionRange(a,b);
        const term=input.value.trim(),ticket=++run,seen=new Set();
        clearTimeout(session.timer);
        matches.replaceChildren();
        if(term.length<2) {
          info.textContent=term?'Digite pelo menos dois caracteres.':'';
          return;
        }
        async function page(cursor=null) {
          if(!live() || ticket!==run)return;
          info.textContent='Consultando condutores…';
          try {
            const result=await command('book-drivers',{query:term,cursor});
            if(!live() || ticket!==run)return;
            for(const person of result.rows) {
              const key=person.rg||person.id;
              if(seen.has(key))continue;
              seen.add(key);
              const pick=button(personLabel(person),'plain',()=>selectDriver(person));
              pick.dataset.driverId=person.id;matches.append(pick);
            }
            info.textContent=result.warnings?.join(' ') || (seen.size?'Selecione o condutor.':'Nenhum condutor encontrado.');
            if(result.cursor) {
              const more=button('Mostrar mais','plain',()=>{more.remove();void page(result.cursor);});
              matches.append(more);
            }
          } catch {
            if(!live() || ticket!==run)return;
            info.textContent='A busca não foi concluída.';
            const retry=button('Tentar novamente','plain',()=>{retry.remove();void page(cursor);});
            matches.append(retry);
          }
        }
        info.textContent='Consultando condutores…';
        session.timer=setTimeout(()=>page(),270);
      }
      input.oninput=search;
      input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search();}};
    }
    if(fuel && !notesOnly) {
      const liters=field('liters','Litros',!edit || original.liters!=null,'text',13);
      const amount=field('amount','Valor total (R$)',!edit || original.amount!=null,'text',17);
      controls.liters.inputMode=controls.amount.inputMode='decimal';
      controls.liters.placeholder=controls.liters.required?'0,000':'Sem registro';
      controls.amount.placeholder=controls.amount.required?'0,00':'Sem registro';
      controls.liters.value=String(original?.liters??'').replace('.',',');
      controls.amount.value=amountText(original?.amount);
      fields.append(duo(liters,amount));
    }
    if(!notesOnly && !general) {
      const showPlace=!edit || Object.hasOwn(original,'place');
      const place=showPlace?field('place',placeLabel[kind]||'Destino ou fornecedor',collision,'text',
        edit?Math.max(300,original.place?.length||0):1000):null;
      if(place)controls.place.value=original?.place??'';
      if(!edit && !collision) {
        const km=field('km','Hodômetro (km)',false,'text',15);
        controls.km.inputMode='decimal';
        const last=node('p','df-hint'),reason=field('kmReason','Justificativa do hodômetro',false);
        controls.kmReason.placeholder='Mínimo de 10 caracteres';
        km.append(last);
        fields.append(duo(km,place),reason);
        checkMileage=()=>{
          const value=mileage(controls.km.value),base=vehicle()?.km;
          last.textContent=base!=null?'Atual · '+String(base).replace('.',',')+' km':'';
          reason.hidden=!(value && base!=null && Number(value)<Number(base));
          controls.kmReason.required=!reason.hidden && !(timed && retroactive());
          reason.firstChild.textContent='Justificativa do hodômetro'+(controls.kmReason.required?' *':' (se exigida)');
        };
        controls.km.oninput=checkMileage;
        controls.vehicleId.onchange=checkMileage;
        checkMileage();
      } else if(place)fields.append(place);
    }
    const notesField=field('notes',notesOnly?'Texto para a passagem de serviço':collision?'Relato da colisão':'Observações',
      !notesOnly && (general || collision),'textarea',20000);
    controls.notes.value=notesOnly?data.notes||'':original?.notes||'';
    controls.notes.rows=notesOnly?7:general||collision?4:2;
    fields.append(notesField);
    if(edit) {
      const reason=field('reason','Motivo da correção',true,'text',500);
      controls.reason.placeholder='Explique a alteração';
      fields.append(reason,node('p','df-hint','A correção ficará registrada com seu nome e o motivo informado.'));
    }
    if(notesOnly)fields.append(node('p','df-hint','O texto será usado no encerramento do livro. Salvar aqui mantém o serviço aberto.'));
    function collect() {
      const c=controls;
      const notes=c.notes.value;
      if(notesOnly) {
        if(notes===(data.notes||''))return message('Altere as observações antes de salvar.',c.notes);
        return {action,kind:null,id:null,notes};
      }
      const v=vehicle();
      if(!edit && !general && !v?.stamp)return message('Escolha a viatura.',c.vehicleId);
      let at=null,reason=null;
      if(timed) {
        checkTime();
        if(!c.day.value || !/^\d{4}-\d\d-\d\d$/.test(c.day.value))return message('Informe uma data válida.',c.day);
        if(!c.time.value)return message('Informe a hora do ocorrido.',c.time);
        const selected=selectedMinute();
        at=utc(selected);
        if(!at)return message('Confira a data e a hora de Brasília.',c.time);
        if(selected>currentMinute())return message('O horário não pode ser futuro.',c.time);
        if(!backdate && selected<data.date+'T08:00')return message('Informe um horário a partir das 8h do dia de serviço.',c.time);
        const standard=fuel?'Horário do abastecimento informado no lançamento.':'Horário da colisão informado no lançamento.';
        if(retroactive()) {
          reason=c.reason.value.trim();
          if(reason.length<10 || reason.toLowerCase()===standard.toLowerCase())
            return message('Explique por que o abastecimento foi lançado depois, usando de 10 a 500 caracteres.',c.reason);
        } else reason=standard;
      }
      if(c.driver && !driver && (fuel || c.driver.value.trim()))
        return message(fuel?'Busque e selecione o condutor na lista.':'Selecione o condutor na lista ou limpe a busca.',c.driver);
      if(c.result && !c.result.value)return message('Selecione a situação da viatura.',c.result);
      let liters=null,amount=null;
      if(fuel) {
        if(c.liters.required || c.liters.value.trim()) {
          liters=volume(c.liters.value);
          if(!liters || Number(liters)<=0)return message('Informe os litros acima de zero, com até três casas decimais.',c.liters);
        }
        if(c.amount.required || c.amount.value.trim()) {
          amount=cents(c.amount.value);
          if(!amount)return message('Informe o valor total acima de zero, em reais e centavos.',c.amount);
        }
      }
      let km=null,kmReason=null;
      if(c.km?.value.trim()) {
        km=mileage(c.km.value);
        if(!km)return message('Informe o hodômetro com no máximo uma casa decimal.',c.km);
        checkMileage();
        if(!c.kmReason.closest('.pp-field').hidden) {
          kmReason=c.kmReason.value.trim()||null;
          if((kmReason||c.kmReason.required) && (kmReason||'').length<10)
            return message('Justifique a quilometragem menor com pelo menos 10 caracteres.',c.kmReason);
        }
      }
      const place=c.place?.value.trim()||null;
      if(collision && !place)return message('Informe o local da colisão.',c.place);
      if(c.notes.required && !notes.trim())return message(collision?'Descreva a colisão.':'Preencha as observações.',c.notes);
      if(edit) {
        const changes={};
        if(notes!==original.notes)changes.notes=notes;
        if(c.place && place!==(original.place?.trim()||null)) {
          if(place?.length>300)return message('Na edição, use até 300 caracteres neste campo.',c.place);
          changes.place=place;
        }
        if(liters!=null && Number(liters)!==Number(original.liters))changes.liters=liters;
        if(amount!=null && amount!==original.amount)changes.amount=amount;
        if(!Object.keys(changes).length)return message('Altere pelo menos um campo do lançamento antes de salvar.');
        reason=c.reason.value.trim();
        if(!reason)return message('Informe o motivo da correção.',c.reason);
        return {action,id:row.id,kind,editStamp:prepared.stamp,version:prepared.version,changes,reason};
      }
      return {action,kind,id:v?.id??null,vehicleStamp:v?.stamp??null,driver:driver?{id:driver.id,stamp:driver.stamp}:null,
        liters,amount,km,kmReason,place,result:c.result?.value||null,notes,at,reason};
    }
    save.disabled=false;
    form.onsubmit=async e=>{
      e.preventDefault();
      if(!writable())return;
      const payload=collect();
      if(!payload)return;
      session.sending=true;
      fields.disabled=back.disabled=save.disabled=true;
      save.textContent='Salvando…';
      message('Conferindo o lançamento no Gestão…');
      try {await send(payload);}
      catch(error) {stop(error);}
    };
  }
  return {open,close,busy:()=>!!active,unsaved:()=>!!(active?.dirty || active?.sending)};
}
