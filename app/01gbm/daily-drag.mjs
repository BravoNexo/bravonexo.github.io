// Gesture state belongs to one rendered roster. Only an opaque gesture ID
// travels through the browser. The model receives the same keys as a click.
const format='application/x-bravonexo-daily';

export function dailyDrag(frame,move){
  const desktop=frame.ownerDocument.defaultView.matchMedia('(min-width:1024px) and (any-pointer:fine)');
  let pressed=null,gesture=null,hover=null,afterDrag=false;
  const ready=el=>desktop.matches&&frame.isConnected&&frame.contains(el)&&!el.disabled;
  function highlight(el){
    if(hover===el)return;
    hover?.classList.remove('bd-drop-target');
    hover=el;
    hover?.classList.add('bd-drop-target');
  }
  function clear(){
    if(pressed)pressed.draggable=false;
    pressed=null;
    gesture?.origin.classList.remove('bd-dragging');
    gesture=null;
    frame.classList.remove('bd-drag-active');
    highlight(null);
  }
  // A new press, including touch, is always a new interaction. Keyboard
  // activation has detail 0 and must still open the normal selection dialog.
  frame.addEventListener('pointerdown',()=>{clear();afterDrag=false;},true);
  frame.addEventListener('click',e=>{
    if(afterDrag&&e.detail>0){e.preventDefault();e.stopPropagation();}
  },true);
  function source(el,from){
    el.classList.add('bd-drag-source');
    el.addEventListener('pointerdown',e=>{
      if(e.pointerType!=='mouse'||e.button!==0||!ready(el))return;
      pressed=el;
      el.draggable=true;
    });
    const release=()=>{if(pressed===el&&!gesture)clear();};
    el.addEventListener('pointerup',release);
    // Native dragging itself generates pointercancel after dragstart.
    el.addEventListener('pointercancel',release);
    el.addEventListener('dragstart',e=>{
      if(pressed!==el||!ready(el)||!e.dataTransfer){e.preventDefault();clear();return;}
      const id=crypto.randomUUID();
      e.dataTransfer.setData(format,id);
      e.dataTransfer.effectAllowed='move';
      gesture={origin:el,from,id};
      afterDrag=true;
      frame.classList.add('bd-drag-active');
      el.classList.add('bd-dragging');
    });
    el.addEventListener('dragend',()=>{if(pressed===el)clear();});
  }
  function target(el,to){
    const accepts=e=>gesture&&ready(gesture.origin)&&ready(el)&&gesture.from!==to&&
      (to!==''||!gesture.from.startsWith('rg:'))&&e.dataTransfer?.types.includes(format);
    el.addEventListener('dragover',e=>{
      if(!accepts(e)){highlight(null);return;}
      e.preventDefault();
      e.dataTransfer.dropEffect='move';
      highlight(el);
    });
    el.addEventListener('dragleave',e=>{
      if(hover===el&&!el.contains(e.relatedTarget))highlight(null);
    });
    el.addEventListener('drop',e=>{
      if(!accepts(e)||e.dataTransfer.getData(format)!==gesture.id){clear();return;}
      e.preventDefault();
      const {from}=gesture;
      clear();
      move(from,to);
    });
  }
  return {source,target};
}
