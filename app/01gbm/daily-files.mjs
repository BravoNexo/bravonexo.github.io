import {dailyPdf} from './daily-pdf.mjs?v=1.35';

// Only the queue in the Central writes the monthly copy. After dispatch we
// follow its receipt, even when the first response never reached the browser.
export function dailyArchive({date,item,command,archives=new Map(),current,denied,stale,show,
  uuid=()=>crypto.randomUUID(),schedule=setTimeout,cancel=clearTimeout,now=Date.now}){
  const ref={dateIso:date,workspaceRevision:item.revision,stateHash:item.stateHash};
  const same=data=>data?.dateIso===date&&data.workspaceRevision===ref.workspaceRevision&&data.stateHash===ref.stateHash;
  const previous=archives.get(date);
  let job=same(previous)?previous:null, timer, stopped=false, working=false, state='checking';
  let since=now(),delay=4000;
  const live=()=>!stopped&&current();
  function paint(status,label,text='',url){
    state=status;
    show({status,label,text,url,disabled:['checking','sending','ready'].includes(status)});
  }
  function checkLater(){
    const left=90000-(now()-since);
    if(left<=0){
      paint('review','Conferir arquivamento','A cópia continua na fila. Você pode fechar esta janela e conferir o resultado depois.');
      return;
    }
    timer=schedule(()=>{void query(false,true);},Math.min(delay,left));
    delay=Math.min(delay+4000,18000);
  }
  function accept(reply,request){
    if(!same(reply)||request&&reply.requestId!==request.requestId)throw Error();
    if(reply.status==='stale'){stale();return;}
    if(reply.status==='ready'){
      const link=reply.urlArquivoMensal;
      const safe=typeof link==='string'&&/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]+\/edit#gid=\d+$/.test(link);
      if(archives.get(date)===request)archives.delete(date);
      paint('ready','Arquivada no Drive','Cópia confirmada no arquivo mensal.',safe?link:null);
    }else if(reply.status==='pending'){
      paint('pending','Arquivando…','Pedido recebido. Você já pode fechar esta janela.');
      checkLater();
    }else if(reply.status==='missing'){
      if(archives.get(date)===request)archives.delete(date);
      job=null;
      paint('missing','Arquivar cópia no Drive',request?'A tentativa foi encerrada sem criar a cópia. Você pode solicitar novamente.':'');
    }else if(reply.status==='review'){
      paint('review','Conferir arquivamento','A cópia precisa de conferência na Central. Nenhum pedido será repetido.');
    }else throw Error();
  }
  async function query(send=false,automatic=false){
    if(!live()||working||state==='ready'||send&&(job||state!=='missing'))return;
    cancel(timer);
    if(!automatic){since=now();delay=4000;}
    working=true;
    const wasPending=state==='pending';
    try{
      if(send){
        const requestId=uuid();
        if(!requestId)throw Error();
        job={...ref,requestId};
        archives.set(date,job);
      }
      if(!automatic)paint(send?'sending':'checking',send?'Solicitando cópia…':'Conferindo Drive…');
      const request=job;
      const body=request?{...ref,requestId:request.requestId}:ref;
      // Reopening the editor must not check and close an ID still in transit.
      if(send)request.dispatch=command('archive',body);
      const reply=request?.dispatch ? await request.dispatch :
        await command(request?'archive-receipt':'archive-status',body);
      if(live())accept(reply,request);
    }catch(e){
      if(!live())return;
      if(['DENIED','MODULE_DENIED','EXPIRED'].includes(e?.code))denied();
      else if(e?.code==='STALE')stale();
      else if(automatic&&wasPending)checkLater();
      else paint('review','Conferir arquivamento',job?
        'A confirmação ainda não chegou. Confira o mesmo pedido antes de continuar.':
        'Não foi possível consultar o arquivo mensal. Tente conferir novamente.');
    }finally{
      if(send&&job)delete job.dispatch;
      working=false;
    }
  }
  return {check:()=>query(),click:()=>query(state==='missing'),busy:()=>state==='sending',
    dispose(){stopped=true;cancel(timer);}};
}

const paths={
  generate:'M14 2H5v20h14V7l-5-5v5h5M9 12h6m-6 4h5',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6',
  archive:'M3 4h18v5H3zM5 9v11h14V9m-9 4h4',
  edit:'m14 5 5 5M4 20l5-1L21 7l-4-4L5 15z'
};
export function dailyFiles({document,item,date,wing,current,command,archives,denied,stale,edit,changed}){
  const make=(tag,style,text='')=>{
    const el=document.createElement(tag);
    el.className=style;
    if(text)el.textContent=text;
    return el;
  };
  const root=make('section','bd-files');
  root.setAttribute('aria-label','Arquivos da escala finalizada');
  const actions=make('div','bd-file-actions');
  const message=make('p','bd-message');
  message.setAttribute('role','status');
  const archive=make('button','bd-action bd-archive'),revise=make('button','bd-action','Editar escala finalizada');
  archive.type=revise.type='button';
  let closed=false,hasPdf=false,hasCopy=false;
  const live=()=>!closed&&current();
  const published=()=>changed(hasPdf&&hasCopy);
  const options={date,item,wing,document,current:live,command,denied,stale};
  const pdf=dailyPdf({...options,ready(){if(live()&&!hasPdf){hasPdf=true;published();}}});
  const drive=dailyArchive({...options,archives,show({label,status,text,url,disabled}){
    archive.disabled=disabled;
    archive.textContent=label;
    archive.dataset.stage=status;
    message.textContent=text;
    message.hidden=!text;
    message.className='bd-message'+(status==='review'?' bd-warning':status==='ready'?' bd-success':'');
    if(url){
      const link=make('a','bd-month-link','Abrir arquivo mensal');
      link.href=url;
      link.target='_blank';
      link.rel='noopener noreferrer';
      message.append(' ',link);
    }
    if(status==='ready'&&!hasCopy){
      hasCopy=true;
      published();
      if(!hasPdf)void checkPdf();
    }
  }});
  async function checkPdf(){
    // A monthly sheet can already exist, even without a PDF. The calendar
    // turns green only when both correspond to this exact final revision.
    const ref={dateIso:date,workspaceRevision:item.revision,stateHash:item.stateHash};
    try{
      const result=await command('pdf-status',ref);
      if(live()&&result?.status==='ready'&&result.dateIso===date&&
        result.workspaceRevision===ref.workspaceRevision&&result.stateHash===ref.stateHash)pdf.syncReady();
    }catch(e){
      if(!live())return;
      if(['DENIED','MODULE_DENIED','EXPIRED'].includes(e?.code))denied();
      else if(e?.code==='STALE')stale();
    }
  }
  function action(kind,button){
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('viewBox','0 0 24 24');
    path.setAttribute('d',paths[kind]);
    svg.append(path);
    const box=make('div','bd-file bd-file-'+kind);
    box.append(button,svg);
    actions.append(box);
  }
  action('generate',pdf.generate);
  action('download',pdf.download);
  action('archive',archive);
  action('edit',revise);
  root.append(actions,pdf.message,message);
  archive.onclick=()=>void drive.click();
  revise.onclick=()=>{
    if(!live())return;
    if(drive.busy()||pdf.busy()){
      hint.hidden=false;
      clearTimeout(hideHint);
      hideHint=setTimeout(()=>{hint.hidden=true;},3500);
      return;
    }
    edit();
  };
  let hideHint;
  const hint=make('p','bd-message','Aguarde a resposta da solicitação antes de editar a escala.');
  hint.hidden=true;
  root.append(hint);
  void drive.check();
  return {root,busy:()=>drive.busy()||pdf.busy(),dispose(){closed=true;clearTimeout(hideHint);drive.dispose();pdf.dispose();}};
}
