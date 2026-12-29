// One workspace per service date, owned by the authenticated page. Nothing
// is serialized into the URL or the browser's storage. The calendar can be
// unmounted without invalidating a daily editor or its outstanding receipt.
const civil=date=>date.split('-').reverse().join('/');
function sameDocument(frame){
  try{return !frame.popup.closed && frame.popup.document===frame.doc;}
  catch{return false;}
}

function openWindow(date,identity){
  let popup;
  try{
    const width=Math.min(1560,window.screen.availWidth),height=Math.min(1080,window.screen.availHeight);
    popup=window.open('','_blank','popup=yes,resizable=yes,scrollbars=yes,width='+width+',height='+height);
    if(!popup||popup.closed)return null;
    popup.opener=null;
    const doc=popup.document;
    // Start in standards mode even when the browser creates a quirks-mode
    // blank document. Never interpolate account or roster data into markup.
    doc.open();
    doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"></head><body></body></html>');
    doc.close();
    doc.title='Escala de '+civil(date)+' · BravoNexo';
    for(const tag of document.head.querySelectorAll('meta[name=viewport],meta[name=referrer],link[rel=icon]')){
      const copy=doc.importNode(tag,false);
      if(tag.href)copy.href=tag.href;
      doc.head.append(copy);
    }
    // Reuse the loaded, same-origin CSS in the new document. It has no
    // dependency on a second network request or on a blank page's base URL.
    const sheets=[];
    for(const link of document.head.querySelectorAll('link[rel=stylesheet]')){
      const url=new URL(link.href);
      if(url.origin!==location.origin||!/(?:^|\/)(app|extra-month|daily|daily-notes|admin-swaps)\.css$/.test(url.pathname))continue;
      if('adoptedStyleSheets' in doc&&popup.CSSStyleSheet?.prototype.replaceSync&&link.sheet){
        const sheet=new popup.CSSStyleSheet();
        sheet.replaceSync(Array.from(link.sheet.cssRules,r=>r.cssText).join('\n'));
        sheets.push(sheet);
      }else{
        const copy=doc.createElement('link');
        copy.rel='stylesheet';
        copy.href=url.href;
        doc.head.append(copy);
      }
    }
    if(sheets.length)doc.adoptedStyleSheets=sheets;
    doc.body.id='inside';
    doc.body.className='bd-window';
    const header=doc.createElement('header'),line=doc.createElement('div');
    line.className='wrap bd-window-head';
    const brand=doc.createElement('strong'),account=doc.createElement('span');
    brand.textContent='BravoNexo · Montar Escala';
    account.textContent=identity;
    line.append(brand,account);
    header.append(line);
    const main=doc.createElement('main'),holder=doc.createElement('div');
    main.className='wrap bn-extra-month';
    holder.className='bn-extra-editor-host';
    main.append(holder);
    doc.body.replaceChildren(header,main);
    return {popup,doc,holder};
  }catch{
    popup?.close();
    return null;
  }
}

export function createDailyWindows({current,identity,command,changed,confirmed,notify,render,createSwaps,node,div,pill}){
  // Keep only the archive request reference within this session, even if
  // the calendar releases the popup while the monthly copy is being made.
  const days=new Map(),archives=new Map();
  let disposed=false;
  const awaiting=day=>day.pending.has('daily')||day.pending.has('notes')||!!day.swaps?.pending();
  const dirty=day=>awaiting(day)||day.frame?.editor?.dirty()||day.swaps?.dirty();
  function scope(date,review){
    let day=days.get(date);
    if(!day){
      day={pending:new Map()};
      days.set(date,day);
    }
    if(review)day.swaps??=createSwaps();
    // A recurrence edited on one date can affect another open date. Only
    // invalidate the other editors. Each one reads its own day with its session.
    const notesChanged=()=>{
      if(!disposed&&current())for(const other of days.values())if(other!==day)other.refreshNotes?.();
    };
    const listenNotes=fn=>{day.refreshNotes=fn;};
    return {day,pending:day.pending,swapReview:review?day.swaps:null,notesChanged,listenNotes};
  }
  function release(date,day){
    day.refreshNotes=null;
    day.swaps?.suspend();
    if(!awaiting(day)){
      day.swaps?.reset();
      days.delete(date);
    }
    if(!disposed)notify();
  }
  function detach(date,frame,close){
    const day=days.get(date);
    if(!day||day.frame!==frame)return;
    day.frame=null;
    frame.editor?.dispose();
    const owned=sameDocument(frame);
    if(owned){
      frame.popup.removeEventListener('beforeunload',frame.warn);
      frame.popup.removeEventListener('pagehide',frame.hide);
    }
    release(date,day);
    frame.doc.body?.replaceChildren();
    if(close&&owned)frame.popup.close();
  }
  function open(date,{review,editSwaps}){
    if(disposed||!current())return false;
    const previous=days.get(date)?.frame;
    if(previous){
      if(sameDocument(previous)){
        previous.popup.focus();
        return true;
      }
      detach(date,previous,false);
    }
    // Run synchronously in the user's click, before any remote read.
    const frame=openWindow(date,identity);
    if(!frame)return false;
    const {day,pending,swapReview,notesChanged,listenNotes}=scope(date,review);
    day.frame=frame;
    const live=()=>!disposed&&current()&&day.frame===frame&&sameDocument(frame);
    const back=()=>{
      if(!live())return;
      detach(date,frame,true);
      window.focus();
    };
    frame.warn=event=>{
      if(live()&&dirty(day)){event.preventDefault();event.returnValue=true;}
    };
    frame.hide=()=>detach(date,frame,false);
    frame.popup.addEventListener('beforeunload',frame.warn);
    frame.popup.addEventListener('pagehide',frame.hide);
    frame.editor=render(frame.holder,{
      node,div,pill,date,current:live,back,pending,archives,swapReview,editSwaps,notesChanged,listenNotes,
      command:(action,body)=>live()&&(action==='vacancy'?body?.candidate:body)?.dateIso===date?command(action,body):
        Promise.reject(Object.assign(Error('Janela de escala encerrada.'),{code:'NOT_SENT'})),
      changed,settled:status=>{if(live()){notify();if(status)confirmed(date,status);}},
      denied:()=>{
        if(!live())return;
        const exit=node('button','bn-extra-home','Fechar janela');
        exit.onclick=back;
        frame.holder.replaceChildren(exit,node('p','bn-extra-alert','Seu acesso à montagem de escalas mudou. Confira suas permissões no painel.'));
      }
    });
    notify();
    return true;
  }
  // The same receipt must be available if a browser blocks a subsequent popup.
  function inline(date,review){
    const {day,pending,swapReview,notesChanged,listenNotes}=scope(date,review);
    return {pending,archives,swapReview,notesChanged,listenNotes,settled:()=>notify(),release:()=>release(date,day)};
  }
  function reset(){
    disposed=true;
    for(const [date,day] of days){
      if(day.frame)detach(date,day.frame,true);
      day.swaps?.reset();
      day.pending.clear();
    }
    days.clear();
    archives.clear();
  }
  return {open,inline,reset,dirty:()=>[...days.values()].some(dirty),
    swapPending:date=>!!days.get(date)?.swaps?.pending(),
    list:()=>[...days].map(([date,day])=>({date,open:!!day.frame&&sameDocument(day.frame),pending:awaiting(day)}))};
}
