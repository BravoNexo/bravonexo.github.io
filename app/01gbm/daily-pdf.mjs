// A Central gera o arquivo oficial. A janela só recebe os bytes conferidos
// para a revisão finalizada, sem compartilhar links entre escalas ou sessões.
const deniedCodes=new Set(['DENIED','MODULE_DENIED','EXPIRED']);
const states=new Set(['ready','missing','failed','rendering','uncertain']);

export function dailyPdf({date,item,wing,command,document,current,denied,stale,ready=()=>{}}){
  const win=document.defaultView;
  const target={dateIso:date,workspaceRevision:item?.revision,stateHash:item?.stateHash};
  const valid=item?.status==='finalized' && !item.legacy && (!item.dateIso||item.dateIso===date) &&
    (!item.buildReference?.dateIso||item.buildReference.dateIso===date) &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isSafeInteger(target.workspaceRevision) &&
    target.workspaceRevision>0 && /^[a-f0-9]{64}$/.test(target.stateHash);
  let disposed=false,running=false,request=null,status='',viewer=null,release=null;
  const live=()=>!disposed && current();
  const generate=document.createElement('button'),download=document.createElement('button');
  const message=document.createElement('p');
  generate.type=download.type='button';
  generate.className='bd-action bd-pdf-generate';
  download.className='bd-action bd-pdf-download';
  message.setAttribute('role','status');
  function tell(text,tone=''){
    message.className='bd-message'+(tone?' '+tone:'');
    message.textContent=text;
    message.hidden=!text;
  }
  function paint(){
    generate.disabled=download.disabled=!valid||running||disposed;
    generate.textContent=status==='ready'?'Abrir PDF':request||status==='rendering'||status==='uncertain'?'Conferir PDF':'Gerar PDF';
    download.textContent='Baixar PDF';
  }
  function waiting(){
    try{return viewer && !viewer.tab.closed && viewer.tab.document===viewer.page;}
    catch{return false;}
  }
  function closeWaiting(){
    if(waiting())viewer.tab.close();
    viewer=null;
  }
  function startViewer(){
    // Reserve uma aba durante o clique. Se o navegador bloquear, ofereça
    // um link para abrir o PDF sem sair do editor.
    try{
      const tab=win.open('about:blank','_blank');
      if(!tab)return;
      tab.opener=null;
      viewer={tab,page:tab.document};
      viewer.page.title='Escala de '+date.split('-').reverse().join('/');
      viewer.page.body.textContent='Preparando o PDF da escala…';
    }catch{closeWaiting();}
  }
  function deliver(pdf,save){
    const url=win.URL.createObjectURL(pdf);
    const link=document.createElement('a');
    link.href=url;
    link.target='_blank';
    link.rel='noopener noreferrer';
    link.textContent=save?'Baixar arquivo':'Abrir PDF em nova aba';
    link.onclick=event=>{if(!live())event.preventDefault();};
    const timer=win.setTimeout(()=>{
      release();
      if(live())tell('Use os botões para consultar o PDF novamente.');
    },120000);
    release=()=>{
      win.clearTimeout(timer);
      link.removeAttribute('href');
      win.URL.revokeObjectURL(url);
      release=null;
    };
    if(!save && waiting()){
      try{
        viewer.tab.location.replace(url);
        viewer=null;
        tell('PDF da escala finalizada aberto em nova aba.','bd-success');
        return;
      }catch{closeWaiting();}
    }
    tell(save?'PDF pronto. Se o download não iniciar, use o link. ':'PDF pronto. ','bd-success');
    message.append(link);
    if(save){
      link.download='Escala - '+date+(/^[1-4]$/.test(wing)?' - Ala '+wing:'')+'.pdf';
      link.click();
    }
  }
  async function check(action,body){
    const result=await command(action,body);
    if(!live())return;
    if(!states.has(result?.status) || result.dateIso!==date ||
      result.workspaceRevision!==target.workspaceRevision || result.stateHash!==target.stateHash ||
      body.requestId && result.requestId!==body.requestId)throw Object.assign(Error(),{code:'STALE'});
    return result.status;
  }
  async function prepare(){
    // Uma solicitação pendente só pode ser consultada. Jamais reenvie a
    // geração ao perder a conexão ou durante a recuperação do comprovante.
    if(status==='ready')return;
    if(!request){
      const checking=status==='rendering'||status==='uncertain';
      status=await check('pdf-status',target);
      if(!live())return;
      if(!checking && (status==='missing'||status==='failed')){
        request={...target,requestId:crypto.randomUUID()};
        tell('Gerando o PDF da escala finalizada…');
        try{status=await check('pdf-generate',request);}
        catch(error){
          if(deniedCodes.has(error?.code)||error?.code==='STALE')throw error;
          if(error?.code==='NOT_SENT'){request=null;throw error;}
          status='uncertain';
        }
        if(!live())return;
      }
    }
    if(request && (status==='uncertain'||status==='rendering'||!status)){
      tell('Conferindo o pedido de PDF…');
      status=await check('pdf-receipt',request);
      if(!live())return;
    }
    if(status==='ready'){
      request=null;
      ready();
    }else if(status==='missing'||status==='failed'){
      request=null;
      tell('O PDF não foi gerado. Use Gerar PDF para tentar outra vez.','bd-warning');
    }else{
      tell('O PDF ainda não foi confirmado. Use Conferir PDF para consultar o pedido.','bd-warning');
    }
  }
  // Também aceite a confirmação da mesma revisão ao reabrir a escala.
  // A leitura dos bytes confere a versão atual mesmo nesse caso.
  function syncReady(){
    if(!valid||running||request||status==='ready'||!live())return;
    status='ready';
    tell('');
    ready();
    paint();
  }
  async function run(save){
    if(!valid||running||!live())return;
    running=true;
    release?.();
    paint();
    const button=save?download:generate;
    button.textContent='Conferindo PDF…';
    tell('Conferindo o PDF da escala finalizada…');
    if(!save)startViewer();
    try{
      await prepare();
      if(!live()||status!=='ready')return;
      button.textContent=save?'Baixando PDF…':'Abrindo PDF…';
      const {pdf}=await command('pdf-file',target);
      if(!live())return;
      if(!pdf || !/^application\/pdf(?:;|$)/i.test(pdf.type)||pdf.size<5||pdf.size>4194304||await pdf.slice(0,5).text()!=='%PDF-')throw Error();
      if(live())deliver(pdf,save);
    }catch(error){
      if(!live())return;
      if(deniedCodes.has(error?.code)||error?.code==='STALE'){
        dispose();
        if(error.code==='STALE')stale();
        else denied();
        return;
      }
      tell(request?'Não foi possível confirmar o PDF. Use Conferir PDF para consultar a mesma solicitação.':
        'Não foi possível obter o PDF agora. Confira a conexão e tente novamente.','bd-warning');
    }finally{
      closeWaiting();
      running=false;
      paint();
    }
  }
  function dispose(){
    disposed=true;
    closeWaiting();
    release?.();
    request=null;
    paint();
  }
  generate.onclick=()=>run(false);
  download.onclick=()=>run(true);
  tell(valid?'':'Confira a versão finalizada da escala antes de gerar o PDF.','bd-warning');
  paint();
  return {generate,download,message,busy:()=>running,syncReady,dispose};
}
