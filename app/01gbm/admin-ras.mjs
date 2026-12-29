// Área administrativa. As escolhas pessoais e os rascunhos de Meu RAS são independentes.
const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const ranks=new Map([['subtenente','SUBTEN'],['cabo','CB'],['soldado','SD'],['capitao','CAP'],['major','MAJ'],
  ['coronel','CEL'],['tenente-coronel','TEN CEL'],['tenente coronel','TEN CEL']]);
function who(p){
  const rank=String(p.rank||'').trim();
  const short=ranks.get(norm(rank))??rank.replace(/sargento/i,'SGT').replace(/tenente/i,'TEN');
  return [[short,p.name].filter(Boolean).join(' '),p.rg?'RG '+p.rg:''].filter(Boolean).join(' · ');
}
function day(value){
  const raw=String(value??'');
  const iso=raw.match(/^(\d{4})-(\d\d)-(\d\d)/);
  return iso?[iso[3],iso[2],iso[1]].join('/'):raw.split(/[T ]/)[0]||'—';
}
function failure(e){
  return ({MODULE_DENIED:'Sem permissão para esta operação. Confira os acessos na Central.',
    INVALID:'Confira os campos do RAS. A operação não foi aceita.',
    BUSY:'O Controle de RAS está ocupado. Aguarde um instante.',
    NOT_SENT:'A conferência parou antes do envio. Seus ajustes foram mantidos.',
    STALE:'Os dados mudaram. Atualize a consulta e confira antes de prosseguir.'})[e?.code]||
    'Não foi possível consultar o Controle de RAS agora.';
}

export function createAdminRas({node,div,pill,command,changed,today}){
  let pending=null,busy=false,edited=false,modal=null,epoch=0,checkTimer;
  const state={};
  const input=(type,value='')=>Object.assign(node('input',''),{type,value});
  function select(options,value){
    const s=node('select','');
    for(const [id,text] of options)s.append(Object.assign(node('option','',text),{value:id}));
    if(value!==undefined)s.value=value;
    return s;
  }
  function field(label,control){return node('label','ra-field',node('span','',label),control);}
  function table(headers,rows){
    const head=node('tr','',...headers.map(t=>node('th','',t)));
    const body=node('tbody','');
    for(const row of rows)body.append(node('tr','',...row.map((v,i)=>{
      const cell=node('td','',v??'—');
      cell.dataset.label=headers[i];
      return cell;
    })));
    return div('ra-table',node('table','',node('thead','',head),body));
  }
  function close(){
    if(!modal)return;
    modal.el.close();
    modal.el.remove();
    modal=null;
  }
  function suspend(){
    ++epoch;
    clearTimeout(checkTimer);
    close();
    edited=busy=false;
  }
  function render(content,screen,success=''){
    suspend();
    const {view,group,groups,rights,open,directory}=screen;
    const {sections}=group;
    const id=view.slice('admin-ras-'.length);
    const ticket=epoch;
    const current=()=>ticket===epoch&&screen.current();
    const can=(area,edit=false)=>rights.some(g=>g.area===area&&(!edit||g.edit===true));
    const box=div('ra-box'),status=div('ra-msg'),receipt=div('ra-receipt');
    const tools=div('ra-tools ra-head',btn('‹ Central',()=>open('central')));
    if(groups.length>1){
      const selector=select(groups.map(g=>[g.id,g.label]),group.id);
      selector.setAttribute('aria-label','Área do Controle de RAS');
      selector.onchange=()=>{const next=selector.value;selector.value=group.id;open(next);};
      tools.append(selector);
    }else tools.append(node('h2','',group.label));
    if(sections.length>1){
      const tabs=div('ra-sections');
      tabs.setAttribute('role','group');
      tabs.setAttribute('aria-label',group.label);
      for(const section of sections){
        const tab=btn(section.id==='admin-ras-history'?'Lançamentos':section.label,
          ()=>{if(section.id!==view)open(section.id);},'ra-section');
        tab.dataset.rasView=section.id;
        tab.setAttribute('aria-pressed',String(section.id===view));
        tabs.append(tab);
      }
      tools.append(tabs);
    }
    const root=div('ra',tools,status,receipt,box);
    content.replaceChildren(root);
    function message(text,tone='error'){
      if(!current())return;
      const el=modal?.status||status;
      el.textContent=text;
      el.dataset.tone=tone;
      el.setAttribute('role',tone==='error'?'alert':'status');
      if(text && el.getBoundingClientRect().top<0)el.scrollIntoView({block:'center'});
    }
    function btn(label,onclick,css='secondary'){
      const b=node('button',css,label);
      b.type='button';
      b.addEventListener('click',async e=>{
        if(!current()||busy||b.disabled)return;
        try{await onclick(e);}catch(err){message(failure(err));}
      });
      return b;
    }
    function dialog(title,{readOnly=false}={}){
      if(modal)close();
      const body=div('ra-box'),notice=div('ra-msg'),check=div('ra-receipt');
      const cancel=()=>{
        if(!busy && (!modal?.edited||pending||window.confirm('Descartar as alterações desta janela?'))){
          close();
          showReceipt();
        }
      };
      const head=div('ra-tools ra-head',node('h2','',title),btn('Voltar',cancel));
      const el=node('dialog','ra ra-dialog',head,notice,check,body);
      el.setAttribute('aria-label',title);
      el.addEventListener('cancel',e=>{e.preventDefault();cancel();});
      modal={el,box:body,status:notice,receipt:check,edited:false};
      if(!readOnly)body.addEventListener('input',()=>{if(modal?.el===el)modal.edited=true;});
      document.body.append(el);
      el.showModal();
      showReceipt();
      return {box:body,close:cancel};
    }
    async function read(action,args=[]){
      const history=id==='history'&&action==='getRasDashboard';
      const data=await command('admin-ras-read',{action,args,...(history?{emailStatuses:true}:{})},current);
      if(!current())throw Error('Área fechada.');
      return data;
    }
    function lock(value){
      busy=value;
      tools.inert=box.inert=value;
      if(modal)modal.box.inert=value;
    }
    function showReceipt(){
      box.inert=!!pending;
      if(modal)modal.box.inert=!!pending;
      for(const el of [receipt,modal?.receipt]){
        if(!el)continue;
        el.replaceChildren();
        if(!pending||(el===receipt&&modal))continue;
        el.append(node('p','','Envio pendente em '+pending.label+'. Referência '+pending.requestId+'.'),
          btn('Consultar resultado',()=>send(true)));
      }
    }
    // Apenas o comprovante é consultado novamente. Um retorno desconhecido
    // nunca transforma o envio anterior em uma nova tentativa de gravação.
    async function send(checkOnly){
      if(!current()||busy||!pending)return false;
      clearTimeout(checkTimer);
      const item=pending;
      const {action,requestId}=item;
      lock(true);receipt.replaceChildren();modal?.receipt.replaceChildren();
      message(checkOnly?'Conferindo a tentativa anterior…':'Salvando e conferindo o registro…','info');
      let result;
      try{
        result=await command(checkOnly?'admin-ras-receipt':'admin-ras-write',
          checkOnly?{action,requestId}:{action,requestId,args:item.args},current);
      }catch(e){
        if(!checkOnly&&['NOT_SENT','MODULE_DENIED','INVALID'].includes(e?.code))
          result={state:'rejected',requestId,reason:failure(e)};
      }
      if(!current()||item!==pending)return false;
      lock(false);
      if(result?.requestId===requestId && result.state==='confirmed'){
        pending=null;edited=false;close();changed();
        const text=Number.isSafeInteger(result.count)?'Operação confirmada na Central · '+result.count+' registro(s).':'Operação confirmada na Central.';
        const notice=action==='correctDirectRasGrantAdmin'?({
          queued:' Aviso ao militar encaminhado para envio por e-mail.',
          skipped:' Sem e-mail para serviço já iniciado ou realizado.',
          failed:' Não foi possível preparar o e-mail. Avise o militar diretamente.',
          unconfirmed:' O envio do e-mail não foi confirmado. Confira com o militar.'
        }[result.notification]||''):'';
        render(root.parentNode,screen,text+notice);
        return true;
      }
      if(result?.requestId===requestId && ['busy','rejected','conflict','refresh'].includes(result.state)){
        pending=null;
        showReceipt();
        message(result.reason || 'A operação não foi aceita. Revise os dados antes de tentar novamente.');
        return false;
      }
      message('Aguardando confirmação. Mantenha a aba aberta. A consulta não repete o lançamento.','warning');
      showReceipt();
      if(++item.checks<=3)checkTimer=setTimeout(()=>{if(current())void send(true);},item.checks*3000);
      return false;
    }
    async function write(action,args,confirmText){
      if(busy||!current())return false;
      if(pending){showReceipt();message('Confira primeiro o envio pendente.');return false;}
      if(!window.confirm(confirmText||'Confirmar esta alteração no Controle de RAS?'))return false;
      pending={view,label:sections.find(s=>s.id===view).label,action,args:structuredClone(args),
        requestId:crypto.randomUUID(),checks:0};
      return send(false);
    }
    showReceipt();
    if(success)message(success,'success');
    const ui={node,div,pill,day,norm,who,input,select,btn,field,table,dialog,message,current,can,read,write,
      today:today(),state,setDirty:value=>{if(current())edited=!!value;},
      directory:directory?()=>command('personnel-list',{},current):null};
    async function load(){
      box.replaceChildren(node('p','caption','Carregando '+sections.find(s=>s.id===view).label.toLowerCase()+'…'));
      try{
        const ownRead=id==='budget'||id==='cancellations';
        const fresh=screen.force||success?[true]:[];
        if(!ownRead)ui.dashboard=await read('getRasDashboard',fresh);
        if(can('ras.administracao')&&['cycle','slots','direct','history'].includes(id)){
          try{ui.admin=await read('getRasAdminDashboard',fresh);}
          catch(err){
            if(id!=='history')throw err;
            message('A lista de candidatos não carregou. Atualize antes de corrigir uma concessão direta.','warning');
          }
        }
        if(!current())return;
        let draw;
        if(id==='slots')draw=(await import('./admin-ras-slots.mjs?v=1.29')).renderSlots;
        else if(id==='history'||id==='direct'){
          const history=await import('./admin-ras-history.mjs?v=1.31.1');
          draw=id==='direct'?history.renderDirect:history.renderHistory;
        }else if(id==='reports')draw=(await import('./admin-ras-reports.mjs?v=1.29')).renderReports;
        else draw=(await import('./admin-ras-management.mjs?v=1.29')).management[id];
        if(!current())return;
        box.replaceChildren();
        await draw(box,ui);
      }catch(err){
        if(current())box.replaceChildren(node('p','ra-note',failure(err)),btn('Consultar novamente',load));
      }
    }
    void load();
  }
  return {render,suspend,reset(){suspend();pending=null;for(const key in state)delete state[key];},
    pendingView:()=>pending?.view,dirty:()=>!!(busy||pending||edited||modal?.edited),
    canLeave:()=>!busy&&!modal&&(!edited||!!pending||window.confirm('Descartar as alterações ainda não enviadas do RAS?'))};
}
