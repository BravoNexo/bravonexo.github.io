// Navigation and drafts stay in this authenticated session. Do not persist the directory.
const pageSize=40;
const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const bySeniority=person=>Number.isSafeInteger(person.seniorityOrder)&&person.seniorityOrder>=0?person.seniorityOrder:Number.MAX_SAFE_INTEGER;
const availability=person=>person.isFormer?'former':person.available?'available':'away';
const unitOf=person=>person.unit||'Sem lotação informada';

// Keep the search index only for the currently authorized directory. Normalize
// each row lazily so opening the list does not process fields nobody searched.
function directoryFilter(items){
  const ordered=items.slice().sort((a,b)=>bySeniority(a)-bySeniority(b));
  const names=[];
  return ({search='',unit='',status=''}={})=>{
    const term=normalize(search);
    return ordered.filter((p,i)=>{
      if(unit && unitOf(p)!==unit)return false;
      if(status?availability(p)!==status:p.isFormer)return false;
      if(!term)return true;
      names[i]??=[p.displayName,p.rg,p.fullName,p.warName].map(normalize).join(' ');
      return names[i].includes(term);
    });
  };
}

export function filterPersonnel(items,criteria){
  return directoryFilter(items)(criteria);
}


// Same fields and choices as the Central's military editor.
const fields=[
  ['rg','RG',12,true],
  ['rank','Posto ou graduação',['TENENTE CORONEL','MAJOR','CAPITÃO','1º TENENTE','2º TENENTE','SUBTENENTE','1º SARGENTO','2º SARGENTO','3º SARGENTO','CABO','SOLDADO'],true],
  ['fullName','Nome completo',120,true],
  ['warName','Nome de guerra',50,true],
  ['qbmp','Quadro / QBMP',40],
  ['functionalId','ID funcional',30],
  ['lastPromotion','Última promoção','date'],
  ['activity','Atividade',['OFICIAL','FIM','MEIO','TRANSFERIDO'],true],
  ['situation','Situação cadastral',['ATIVO','FÉRIAS','LICENÇA','DISPENSADO'],true],
  ['administrativeUnit','Vínculo administrativo',80,true],
  ['currentUnit','Lotação atual',['1º GBM','DBM 1/1','Outra'],true],
  ['bolMov','Boletim de movimentação / OBM',80],
  ['phone','Celular',30],
  ['email','E-mail',120],
  ['isPrecariousDriver','Condutor precário','checkbox']
];
const defaults={rank:'SOLDADO',activity:'FIM',situation:'ATIVO',administrativeUnit:'1º GBM',currentUnit:'1º GBM'};
function display(value,key){
  if(key==='isPrecariousDriver')return value?'Sim':'Não';
  if(!value)return 'Sem informação';
  return key==='lastPromotion'?value.split('-').reverse().join('/'):value;
}

export function createPersonnel({node,div,pill,query,command,current,back,changed,leaves}){
  let ui,dialog,draft,queue=[],disposed=false,ticket=0,busy=false,selected='';
  let search='',unit='',status='',limit=pageSize;
  const active=()=>!disposed && ui && current();
  const blocked=()=>busy || Boolean(leaves.blocked());
  const pendingRg=()=>queue[0]?.mode==='CREATE'?'':queue[0]?.changes.rg||leaves.pendingRg()||'';
  const dirty=()=>Boolean(queue.length || draft?.modified() || leaves.pending() || leaves.dirty());
  const showStatus=p=>p.isFormer?pill('Transferido','grey'):p.available?pill('Disponível'):pill('Indisponível','amber');

  function button(label,css,key,fn,value=''){
    const el=node('button','per-btn '+css,label);
    el.type='button';
    el.dataset[key]=value;
    el.addEventListener('click',()=>{if(active()&&!blocked())fn();});
    return el;
  }
  function note(text,tone=''){
    const el=node('p','per-note '+tone,text);
    el.setAttribute('role',tone==='error'?'alert':'status');
    return el;
  }
  function field(title,input,wide=false){
    return node('label','per-label'+(wide?' per-wide':''),title,input);
  }
  function select(name,choices,value){
    const input=node('select','');
    input.name=name;
    for(const [k,label] of choices){
      const option=node('option','',label);option.value=k;input.append(option);
    }
    input.value=value;
    return input;
  }
  function moveFocus(el){
    el.tabIndex=-1;
    el.focus({preventScroll:true});
    el.scrollIntoView({block:'nearest'});
  }
  function setScreen(rg){
    const run=++ticket;
    leaves.suspend();
    ui.feedback.replaceChildren();
    selected=rg;
    const parent=button(rg?'← Efetivo':'← Painel da Central','per-link',rg?'personnelList':'personnelBack',()=>{
      if(!rg)return back();
      if(leaves.dirty()&&!leaves.pending()&&!window.confirm('Descartar as alterações ainda não salvas?'))return;
      void directory(rg);
    });
    ui.header.replaceChildren(parent);
    ui.body.replaceChildren(note(rg?'Consultando a ficha…':'Consultando o efetivo…'));
    ui.body.setAttribute('aria-busy','true');
    showProgress();
    return run;
  }
  function showError(error,again){
    const denied=error?.code==='MODULE_DENIED';
    if(denied)ui.list=null;
    ui.body.replaceChildren(note(denied?'Esta consulta não está liberada para a sua conta.':
      'A consulta não pôde ser concluída. Tente novamente em instantes.','error'));
    if(!denied)ui.body.append(button('Tentar novamente','per-outline','personnelRetry',again));
    ui.body.removeAttribute('aria-busy');
  }
  async function directory(returnRg=''){
    const run=setScreen('');
    try{
      const data=ui.list||await query('personnel-list',{});
      if(run!==ticket||!active())return;
      const {items,edit}=data;
      if(!Array.isArray(items))throw Error();
      ui.list??={items,edit,filter:directoryFilter(items)};
      const filter=ui.list.filter;
      const editable=ui.edit && edit===true;
      const add=div('per-add');
      if(editable)ui.header.append(add);
      ui.header.append(pill(editable?'Consulta e edição':'Somente consulta',editable?'':'blue'));
      const choices=[...new Set(items.map(unitOf))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
      if(!choices.includes(unit))unit='';
      const q=node('input','');q.name='personnelSearch';q.type='search';q.autocomplete='off';
      q.placeholder='Nome de guerra ou RG';q.value=search;q.maxLength=120;
      const u=select('personnelUnit',[['','Todas'],...choices.map(v=>[v,v])],unit);
      const s=select('personnelStatus',[['','Efetivo atual'],['available','Disponível'],['away','Indisponível'],['former','Transferido']],status);
      const clear=button('Limpar','per-link','personnelClear',()=>{
        q.value=u.value=s.value='';update();q.focus();
      });
      const tools=div('per-filters',field('Nome ou RG',q),field('Lotação',u),field('Situação',s),clear);
      const summary=node('p','per-summary');summary.setAttribute('role','status');
      const list=node('ul','per-list');list.setAttribute('aria-label','Militares por antiguidade');
      let rows;
      const more=button('Mostrar mais','per-outline per-more','personnelMore',()=>{
        const start=limit;
        limit+=pageSize;
        appendPage(start);
        list.children[start]?.querySelector('button')?.focus();
      });
      function appendPage(start){
        more.hidden=rows.length<=limit;
        list.append(...rows.slice(start,limit).map(p=>{
          const title=node('strong','',p.displayName);
          const id=node('span','per-id','RG '+p.rg+' · '+unitOf(p));
          const info=node('span','per-person',title,id);
          const open=button(info,'per-open','personnelOpen',()=>void profile(p.rg),p.rg);
          open.setAttribute('aria-label','Abrir ficha de '+p.displayName+', RG '+p.rg+', '+unitOf(p)+', '+(p.isFormer?'transferido':p.available?'disponível':'indisponível'));
          const arrow=node('span','per-arrow','›');arrow.setAttribute('aria-hidden','true');
          open.append(showStatus(p),arrow);
          return node('li','',open);
        }));
      }
      function paint(){
        rows=filter({search,unit,status});
        const n=rows.length;
        summary.textContent=n===0?'Nenhum militar encontrado.':(n===1?'1 militar':n+' militares')+' · Por antiguidade';
        list.hidden=n===0;
        list.replaceChildren();
        appendPage(0);
      }
      function update(){
        search=q.value;unit=u.value;status=s.value;limit=pageSize;paint();
      }
      q.oninput=u.onchange=s.onchange=update;
      paint();
      ui.body.replaceChildren(tools,summary,list,more);
      ui.body.removeAttribute('aria-busy');
      if(editable)void enableEdit(run,add,'');
      if(returnRg){
        const prior=[...list.querySelectorAll('[data-personnel-open]')].find(el=>el.dataset.personnelOpen===returnRg);
        if(prior)prior.focus();
        else q.focus();
      }
    }catch(error){
      if(run!==ticket||!active())return;
      ui.list=null;showError(error,()=>void directory(returnRg));
    }
  }

  async function profile(rg,focusLeaves=false){
    const run=setScreen(rg);
    try{
      const data=await query('personnel-detail',{rg});
      if(run!==ticket||!active())return;
      const p=data?.person;
      if(!p || p.rg!==rg)throw Error();
      const editable=ui.edit && data.edit===true;
      const edit=div('per-add');
      if(editable)ui.header.append(edit);
      const title=node('h2','',p.displayName);
      const titleBar=div('per-heading',div('per-name',node('span','eyebrow','Ficha do militar'),title),showStatus(p));
      const details=node('dl','per-facts');
      function fact(label,value){
        if(typeof value!=='string' || !value.trim())return;
        details.append(div('',node('dt','',label),node('dd','',value)));
      }
      fact('RG',p.rg);
      fact('Quadro / QBMP',p.qbmp);
      fact('ID funcional',p.functionalId);
      fact('Lotação',p.currentUnit||p.unit);
      fact('Vínculo administrativo',p.administrativeUnit);
      fact('Última promoção',p.lastPromotion?.split('-').reverse().join('/'));
      fact('Atividade',p.activity);
      fact('Situação cadastral',p.situation);
      fact('Boletim de movimentação',p.bolMov);
      if(p.isPrecariousDriver)fact('Habilitação','Condutor precário');
      const card=node('article','per-card',titleBar);
      if(p.fullName)card.append(node('p','per-full',p.fullName));
      card.append(details);
      if(p.phone||p.email){
        const contact=node('details','per-contact',node('summary','','Contato'));
        if(p.phone)contact.append(node('p','',p.phone));
        if(p.email)contact.append(node('p','',p.email));
        card.append(contact);
      }
      const host=div('per-leaves');host.dataset.personnelLeaves='';
      ui.body.replaceChildren(card,host);
      ui.body.removeAttribute('aria-busy');
      if(!focusLeaves)moveFocus(title);
      const live=()=>run===ticket&&active();
      const refresh=(confirmation)=>{
        if(!live())return;
        ui.list=null;changed();
        const next=profile(rg,true);
        if(confirmation)ui.feedback.replaceChildren(note(confirmation,'success'));
        return next;
      };
      function showLeaves(readOnly){
        const initial=readOnly && data.leaves?{...data.leaves,editableTypes:[]}:data.leaves;
        const expanded=host.querySelector('.pl-history')?.open;
        leaves.render(host,{rg,name:p.displayName,permissions:ui.permissions,refresh,initial,
          profilePending:queue.length>0,
          profileBusy:()=>readOnly||!live()||busy||!!dialog||queue.length>0});
        if(expanded){
          const history=host.querySelector('.pl-history');
          if(history)history.open=true;
        }
      }
      if(editable && ui.recoveryReady===undefined)edit.append(node('span','per-hint','Conferindo pendências…'));
      const check=editable?enableEdit(run,edit,rg):ui.recovery;
      if(leaves.pendingRg()&&leaves.pendingRg()!==rg)return;
      // Render the authorized snapshot immediately. Pending forms gate writes,
      // not reads. An existing leave receipt must never be mounted twice.
      const preview=check && ui.recoveryReady===undefined && data.leaves && !leaves.pending();
      if(preview)showLeaves(true);
      if(focusLeaves && preview)moveFocus(host);
      if(check)await check;
      if(!live())return;
      if(queue.length && !data.leaves)return;
      const readOnly=(!!check&&ui.recoveryReady!==true)||queue.length>0;
      if(!preview||(!readOnly && data.leaves.editableTypes?.length))showLeaves(readOnly);
      if(focusLeaves && !preview)moveFocus(host);
    }catch(error){
      if(run===ticket&&active())showError(error,()=>void profile(rg));
    }
  }

  function showProgress(){
    ui.progress.replaceChildren();
    if(queue.length && ui.edit){
      const body=queue[0];
      const status=note('Confirmação pendente para o RG '+body.changes.rg+'. Confira o resultado antes de fazer outra alteração.','warn');
      const check=button(busy?'Consultando…':'Consultar resultado','per-outline','personnelReceipt',()=>void transmit(body,true));
      check.disabled=busy;
      status.append(node('small','per-ref','Referência '+body.operationId),check);
      ui.progress.append(status);
    }
    const rg=leaves.pendingRg();
    if(rg && rg!==selected){
      const status=note('Há uma confirmação de afastamento pendente para o RG '+rg+'.','warn');
      status.append(button('Abrir ficha','per-outline','personnelResume',()=>void profile(rg)));
      ui.progress.append(status);
    }
  }
  async function enableEdit(run,holder,rg){
    const view=ui;
    // Recover only requests already sent by this account. Never replay a write.
    view.recovery??=command('personnel-recover',{}).then(result=>{
      if(ui!==view || !active())return false;
      if(!Array.isArray(result.forms))return false;
      for(const form of result.forms){
        if(!queue.some(x=>x.operationId===form.operationId))queue.push(form);
      }
      return result.blocked===false;
    }).catch(()=>false);
    const ready=await view.recovery;
    if(ui===view)view.recoveryReady=ready;
    if(run!==ticket||!active())return;
    holder.replaceChildren();
    showProgress();
    if(!ready){
      ui.feedback.append(note('Não foi possível liberar a edição. Atualize a consulta para conferir as pendências.','warn'));
      return;
    }
    if(queue.length||leaves.pending())return;
    holder.append(button(rg?'Editar cadastro':'+ Novo militar','per-primary',rg?'personnelEdit':'personnelCreate',()=>{
      if(leaves.dirty()){
        ui.feedback.replaceChildren(note('Conclua ou descarte a edição do afastamento antes de alterar a ficha.','warn'));
        return;
      }
      void prepare(rg);
    }));
  }
  function dismiss(){
    const id=draft?.operationId;
    if(id && !draft.sent)void command('personnel-release',{operationId:id}).catch(()=>{});
    draft=null;
    if(!dialog)return;
    dialog.close();dialog.remove();dialog=null;
  }
  function closeEditor(){
    if(busy || (draft?.modified()&&!window.confirm('Descartar as alterações do cadastro?')))return;
    dismiss();
  }
  async function prepare(rg){
    if(!ui.edit||busy||queue.length||dialog||leaves.pending())return;
    const run=ticket;
    busy=true;
    ui.feedback.replaceChildren(note('Preparando o cadastro…'));
    try{
      const {operationId,person}=await command('personnel-prepare',{rg});
      if(!operationId)throw Error();
      if(run!==ticket||!active()||(rg?person?.rg!==rg:person!==null)){
        void command('personnel-release',{operationId}).catch(()=>{});
        if(run===ticket&&active())throw Error();
        return;
      }
      ui.feedback.replaceChildren();
      editor(operationId,person);
    }catch{
      if(run!==ticket||!active())return;
      dismiss();
      ui.feedback.replaceChildren(note('Não foi possível preparar o cadastro. Atualize a consulta antes de editar.','error'));
    }finally{
      if(run===ticket)busy=false;
    }
  }

  function editor(operationId,person){
    const mode=person?'UPDATE':'CREATE';
    const source=person||defaults;
    const form=node('form','per-form');
    form.autocomplete='off';
    const controls={};
    const before={};
    for(const [key,title,type,required] of fields){
      const value=type==='checkbox'?source[key]===true:String(source[key]??'').trim();
      before[key]=value;
      let input;
      if(Array.isArray(type)){
        const choices=type.map(option=>[option,option]);
        if(!type.includes(value))choices.unshift(['',value?'Atualize o valor anterior ('+value+')':'Selecione']);
        input=select(key,choices,type.includes(value)?value:'');
      }else{
        input=node('input','');input.name=key;
        input.type=type==='checkbox'||type==='date'?type:key==='email'?'email':key==='phone'?'tel':'text';
        if(typeof type==='number')input.maxLength=type;
        if(type==='checkbox')input.checked=value;
        else input.value=value;
        if(key==='rg'){
          input.inputMode='numeric';input.pattern='[0-9]{3,12}';input.title='Use de 3 a 12 dígitos.';
          input.readOnly=Boolean(person);
        }else if(key==='administrativeUnit'){
          input.pattern='.*[A-Za-zÀ-ÿ].*';input.title='Informe a sigla ou o nome da unidade.';
        }else if(key==='email'){
          input.pattern='.+@.+\\..+';input.title='Informe um endereço de e-mail completo.';
        }else if(type==='date'){
          input.min='1000-01-01';input.max='9999-12-31';
        }else if(required)input.pattern='.*\\S.*';
      }
      controls[key]=input;
      input.required=Boolean(required);
      if(type==='checkbox')form.append(node('label','per-check per-wide',input,title));
      else form.append(field(title+(required?' *':''),input,['fullName','bolMov'].includes(key)));
    }
    const get=key=>key==='isPrecariousDriver'?controls[key].checked:controls[key].value.trim();
    const modified=()=>fields.some(([key])=>get(key)!==before[key]);
    const heading=node('h2','',person?'Editar cadastro':'Novo militar');
    heading.id='personnel-editor-title';
    const subtitle=person?person.displayName+' · RG '+source.rg:'Preencha os dados do militar.';
    const header=div('per-title',heading,node('p','',subtitle));
    const requiredInfo=node('p','per-hint','* Campos obrigatórios');
    const scroll=div('per-scroll',requiredInfo,form);
    const error=div('per-message');
    const actions=div('per-actions');
    const close=button('Cancelar','per-outline','personnelClose',closeEditor);
    const review=button('Revisar cadastro','per-primary','personnelReview',()=>form.requestSubmit());
    draft={modified,operationId,sent:false,error,actions};
    dialog=node('dialog','per-editor',header,scroll,error,actions);
    dialog.setAttribute('aria-labelledby',heading.id);
    dialog.oncancel=event=>{event.preventDefault();closeEditor();};
    actions.append(close,review);
    form.onsubmit=event=>{
      event.preventDefault();
      if(!active()||blocked()||!dialog||form.parentNode!==scroll||!form.reportValidity())return;
      if(!modified()){
        error.replaceChildren(note('Nenhum dado foi alterado.','warn'));
        return;
      }
      const changes=Object.fromEntries(fields.map(([key])=>[key,get(key)]));
      if(person)changes.rg=source.rg;
      else if(ui.list?.items.some(row=>row.rg===changes.rg)){
        error.replaceChildren(note('Já existe uma ficha para este RG. Confira o efetivo atual e os transferidos.','error'));
        controls.rg.focus();
        return;
      }
      const summary=node('dl','per-review');
      for(const [key,title] of fields){
        if(person && before[key]===changes[key])continue;
        if(!person && !changes[key])continue;
        const entry=node('dd','');
        if(person)entry.append(node('span','per-was',display(before[key],key)+' → '));
        entry.append(node('strong','',display(changes[key],key)));
        summary.append(div('',node('dt','',title),entry));
      }
      const undo=button('Voltar','per-outline','personnelUndo',()=>{
        heading.textContent=person?'Editar cadastro':'Novo militar';
        scroll.replaceChildren(requiredInfo,form);scroll.scrollTop=0;
        error.replaceChildren();actions.replaceChildren(close,review);review.focus();
      });
      const confirm=button('Salvar cadastro','per-primary','personnelConfirm',()=>void transmit({operationId,mode,changes}));
      heading.textContent='Confirmar cadastro';
      scroll.replaceChildren(summary);scroll.scrollTop=0;
      error.replaceChildren();actions.replaceChildren(undo,confirm);
      moveFocus(heading);
    };
    document.body.append(dialog);
    dialog.showModal();
  }
  async function transmit(body,receipt=false){
    if(busy || (receipt?queue[0]!==body:draft?.operationId!==body.operationId))return;
    const run=ticket;
    busy=true;
    if(!receipt){
      queue.unshift(body);
      draft.sent=true;
      draft.error.replaceChildren(note('Aguardando confirmação…'));
      for(const action of draft.actions.children)action.disabled=true;
    }else showProgress();
    let result;
    try{
      result=await command(receipt?'personnel-receipt':'personnel-write',body);
    }catch(error){
      if(!receipt && ['NOT_SENT','INVALID'].includes(error?.code))result={operationId:body.operationId,rg:body.changes.rg,state:'invalid'};
    }
    if(run!==ticket||!active())return;
    busy=false;
    const {rg}=body.changes;
    const state=result?.operationId===body.operationId && result.rg===rg?result.state:'pending';
    if(!['confirmed','abandoned','conflict','invalid'].includes(state)){
      dismiss();
      ui.header.querySelector('.per-add')?.replaceChildren();
      showProgress();
      moveFocus(ui.progress);
      return;
    }
    queue.shift();
    if(!receipt && state==='invalid'){
      draft.sent=false;
      for(const action of draft.actions.children)action.disabled=false;
      draft.error.replaceChildren(note('Cadastro não enviado. Volte e revise os campos antes de confirmar.','error'));
      return;
    }
    dismiss();
    ui.list=null;
    if(state==='confirmed')changed();
    if(state==='confirmed'||selected===rg)void profile(rg);
    else void directory();
    const message={
      confirmed:'Cadastro salvo e confirmado para o RG '+rg+'.',
      abandoned:'A tentativa foi encerrada sem gravação. Confira a ficha antes de editar novamente.',
      invalid:'O cadastro não foi confirmado. Confira os dados da ficha.',
      conflict:'A ficha mudou desde a abertura. Confira os dados atuais antes de editar novamente.'
    }[state];
    ui.feedback.replaceChildren(note(message,state==='confirmed'?'success':'warn'));
  }
  function render(content,data){
    if(disposed||busy)return;
    dismiss();
    ui={header:div('per-header'),feedback:div('per-feedback'),progress:div('per-progress'),body:div('per-body'),
      edit:data.edit===true,permissions:data.permissions||[]};
    content.append(div('per-panel',ui.header,ui.feedback,ui.progress,ui.body));
    const rg=data.openRg||leaves.pendingRg()||selected;
    if(rg)void profile(rg);
    else void directory();
  }
  function suspend(keepFilters=false){
    ticket++;dismiss();ui=null;busy=false;
    leaves.suspend(keepFilters);
    if(!keepFilters){selected=search=unit=status='';limit=pageSize;}
  }
  function reset(){
    disposed=true;suspend();queue=[];leaves.reset();
  }
  return {render,reset,suspend,blocked,dirty,pending:()=>Boolean(queue.length||leaves.pending()),pendingRg};
}
