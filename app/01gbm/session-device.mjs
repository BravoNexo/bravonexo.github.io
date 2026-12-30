// Session credentials only. The UI must obtain identity and grants from the
// pilot again. Never persist passwords, profile data, grants or form contents.
// A non-exportable browser key protects the stored bytes at rest, not against
// scripts executing in this origin. Do not enable persistence on a shared PC.
const encode = value => new TextEncoder().encode(value);
const pack = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unpack = value => Uint8Array.from(atob(value), ch => ch.charCodeAt(0));

async function deviceKey(env,name) {
  const db=await new Promise((resolve,reject)=>{
    const req=env.indexedDB.open(name,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('keys');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  });
  try {
    const load=()=>new Promise((resolve,reject)=>{
      const request=db.transaction('keys').objectStore('keys').get('device');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    const stored=await load();
    if(stored)return stored;
    const key=await env.crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    // The read/write transaction serializes first use across tabs.
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('keys','readwrite');
      const keys=tx.objectStore('keys'),request=keys.get('device');
      request.onsuccess=()=>{if(!request.result)keys.add(key,'device');};
      tx.oncomplete=()=>resolve(request.result||key);
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

export function sessionDevice(origin,env=globalThis){
  const name='bravonexo:01gbm:unificado:v1:'+origin;
  const storage=handle=>handle.remember?env.localStorage:env.sessionStorage;
  const prefix=handle=>handle.id+'.';
  const aad=handle=>encode(name+'|'+(handle.remember?'device':'tab')+'|'+handle.id);
  const raw=handle=>storage(handle).getItem(name);
  let cached;
  const key=()=>cached??=deviceKey(env,name).catch(e=>{cached=null;throw e;});
  function peek(){
    for(const remember of [false,true]){
      try{
        const value=raw({remember});
        if(!value)continue;
        const id=value.split('.',1)[0];
        if(/^[a-f0-9-]{36}$/.test(id)&&value.length<30000)return {id,remember};
        storage({remember}).removeItem(name);
      }catch{ /* Some private browsers disable storage entirely. */ }
    }
    return null;
  }
  function matches(handle){
    try{return !!raw(handle)?.startsWith(prefix(handle));}
    catch{return false;}
  }
  function remove(handle){
    try{if(handle&&matches(handle))storage(handle).removeItem(name);}catch{ /* Storage can be disabled mid-session. */ }
  }
  async function read(handle){
    const value=raw(handle);
    if(!value?.startsWith(prefix(handle)))return null;
    const secret=await key();
    try{
      const [,iv,body,...extra]=value.split('.');
      if(extra.length)return null;
      const clear=await env.crypto.subtle.decrypt({name:'AES-GCM',iv:unpack(iv),additionalData:aad(handle)},secret,unpack(body));
      return JSON.parse(new TextDecoder().decode(clear));
    }catch{return null;}
  }
  async function put(handle,data,live,initial=false){
    const iv=env.crypto.getRandomValues(new Uint8Array(12));
    const sealed=await env.crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(handle)},await key(),
      encode(JSON.stringify({rg:data.rg,access:data.access,refresh:data.refresh,renewAt:data.renewAt})));
    if(!live()||(!initial&&!matches(handle)))return false;
    storage(handle).setItem(name,prefix(handle)+pack(iv)+'.'+pack(sealed));
    return true;
  }
  async function start(data,remember,live){
    const handle={id:env.crypto.randomUUID(),remember};
    // A shared rotating credential needs a browser-wide lock. Otherwise keep
    // the fallback local to this tab, never two independent persistent writers.
    if(!env.navigator?.locks?.request)handle.remember=false;
    if(!await put(handle,data,live,true))return null;
    try{storage({remember:!handle.remember}).removeItem(name);}catch{}
    return handle;
  }
  function exclusive(handle,fn){
    if(!env.navigator?.locks?.request)return handle.remember?Promise.reject(Error()):fn();
    return env.navigator.locks.request(name+':renew:'+handle.id,{signal:globalThis.AbortSignal?.timeout?.(50000)},fn);
  }
  return {peek,read,matches,remove,start,put,exclusive,
    watch(fn){env.addEventListener?.('storage',event=>{if(event.key===name||event.key===null)fn();});}};
}
