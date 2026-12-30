// Only flags for the menus live here. Each administrative screen still reads
// a new catalogue. A previous account or slower home check cannot restore access.
export function createCentralGate(read,changed){
  let revision=0,allowed=false,manager=false;
  function update(data,retry=false){
    allowed=Array.isArray(data?.permissions) && data.permissions.length>0;
    manager=allowed && data.manageAccess===true;
    changed(allowed,retry);
  }
  async function load(){
    const ticket=++revision;
    try{
      const data=await read();
      if(ticket!==revision)return null;
      if(!Array.isArray(data?.permissions) || data.permissions.some(p=>
        typeof p?.group!=='string' || !p.group.trim() || typeof p.title!=='string' || !p.title.trim() ||
        typeof p.edit!=='boolean'))throw Error('Catálogo inválido.');
      update(data);
      return allowed?data:null;
    }catch(error){
      if(ticket===revision)update(null,!['MODULE_DENIED','DENIED','EXPIRED'].includes(error.code));
      throw error;
    }
  }
  return {load,allowed:()=>allowed,manager:()=>manager,reset(){++revision;update(null);}};
}

// History contains opaque positions only. The screens belong to a single
// signed-in document, never to an address, a credential or a cached response.
export function createNavigation(win,{open,backWithin}){
  const history=win.history;
  let key=null,steps=[],position=0,restoring=false;
  const state=index=>({bnx:key,index});
  const matches=({area,view,review},step)=>area===step.area && view===step.view && review===step.review;

  function start(){
    position=0;
    steps=[{area:'home',view:'home',review:null}];
    try{
      key=win.crypto.randomUUID();
      history.replaceState(state(0),'');
      history.scrollRestoration='manual';
    }catch{
      // A restricted webview must still be able to log in and use the menus.
      key=null;
    }
  }
  function reset(rewind=true){
    const rewindBy=position;
    key=null;steps=[];position=0;
    if(rewind && rewindBy>0)history.go(-rewindBy);
  }
  function visit(area,view,review=null){
    if(!key || restoring)return;
    const next={area,view,review};
    const previous=steps[position];
    if(matches(previous,next))return;

    // In-app parent links consume their outgoing steps too. Back from Início
    // is left to Android/the browser, with no extra sentinel at the root.
    let parent=-1;
    if(view==='home')parent=0;
    if(area==='central' && previous.area==='central' && view==='central'){
      // Returning explicitly to the Central closes the RAS tabs opened in this visit.
      let index=position-1;
      while(index>0 && steps[index].area==='central' && steps[index].view.startsWith('admin-ras-'))index--;
      if(steps[index]?.view===view)parent=index;
    }
    if(view==='service' && previous.view==='review'){
      // A review can also be resumed directly from Início, with no team
      // screen underneath it. Exiting must not reopen the same review.
      parent=position;
      while(steps[parent-1]?.view==='review')parent--;
      if(steps[parent-1]?.view==='service')parent--;
      else steps[parent]=next;
    }
    if(parent>=0){
      const delta=parent-position;
      position=parent;
      if(delta)history.go(delta);
      return;
    }
    try{history.pushState(state(position+1),'');}
    catch{
      // Keep the document operational if history is unavailable or rate limited.
      reset(false);
      return;
    }
    steps.length=position+1;
    steps.push(next);
    position++;
  }
  win.addEventListener('popstate',event=>{
    const target=event.state;
    if(!key || target?.bnx!==key || !Number.isSafeInteger(target.index) ||
       !steps[target.index] || target.index===position)return;
    const delta=target.index-position;
    // popstate has already moved the browser. A local Back, a veto or a
    // pending operation must keep the current page and its live draft.
    if(delta<0 && backWithin()){
      history.go(-delta);
      return;
    }
    restoring=true;
    try{
      if(open(steps[target.index]))position=target.index;
      else history.go(-delta);
    }finally{restoring=false;}
  });
  return {start,visit,reset};
}

// Android normally dispatches cancel directly to a modal. If the browser
// traverses history instead, honor that same close policy, including vetoes.
export function cancelDialog(doc){
  const dialog=Array.from(doc.querySelectorAll('dialog[open]')).at(-1);
  if(!dialog)return false;
  if(typeof dialog.requestClose==='function')dialog.requestClose();
  else if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})) && dialog.open)dialog.close();
  return true;
}
