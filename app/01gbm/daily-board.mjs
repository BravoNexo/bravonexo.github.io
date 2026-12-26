// Presentation only. Preserve the original destinations, even for historical
// consultations with no guard configuration or optional secondary functions.
const icons={
  undo:'M9 5 3 11l6 6M3 11h10a7 7 0 0 1 7 7v1',
  redo:'m15 5 6 6-6 6m6-6H11a7 7 0 0 0-7 7v1',
  people:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M8.5 3a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7M16 4a3.4 3.4 0 0 1 0 6.4M17 14a5 5 0 0 1 5 5v2',
  refresh:'M20 10a8 8 0 1 0-.7 6M20 4v6h-6',
  swaps:'M3 8h17l-4-4M21 16H4l4 4',
  notes:'M14 3H5v18h14V8zM14 3v5h5M8 9h2M8 13h8M8 17h6',
  apply:'M3 7h17l-4-4M12 16H4l4 4m6-5 3 3 5-6',
  guard:'M12 2 3.5 6v5c0 5.5 4 9 8.5 11 4.5-2 8.5-5.5 8.5-11V6zM8.5 12l2.5 2.5 4.5-5',
  advanced:'M12 2 3.5 6v5c0 5.5 4 9 8.5 11 4.5-2 8.5-5.5 8.5-11V6zM9 12h6m-3-3v6',
  save:'M5 3h12l4 4v14H3V3zm2 0v6h9V3M7 21v-8h10v8',
  finish:'M3 13l6 6L21 5',
  vehicle:'M2 16V6h12v10M14 9h4l4 4v3h-2M8 16h8M6 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4M18 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4M2 16h2'
};
export function dailyIcon(key){
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',icons[key]);
  svg.append(path);
  return svg;
}

// The official model pairs columns on the same worksheet line. Use the
// destination, not the position in the array (officers can be appended).
function sheetOrder(slot){
  const match=/^([A-Z]+)(\d+)$/.exec(slot.destino);
  if(!match)return Number.MAX_SAFE_INTEGER;
  const column=[...match[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
  return Number(match[2])*1000+column;
}
const orderedRows=slots=>[...slots].sort((a,b)=>sheetOrder(a)-sheetOrder(b));
const vehicleOrder=['AR','ASE','ABS','ABT','AT','AEM'];
function vehicleIndex(label){
  const index=vehicleOrder.indexOf(label.toUpperCase().split(/[-\s\d]/)[0]);
  return index<0?vehicleOrder.length:index;
}
const compactRoles={
  I3:'OF. DE DIA / CMT DE SOS',I4:'OFICIAL MÉDICO',I5:'ADJUNTO',
  Z3:'Sobreaviso',Z4:'Sobreaviso',Z5:'Sobreaviso',
  AE19:'COND.',AE21:'CHEFE',AE22:'AUX.',AE23:'COND.'
};
function sheetLabel(s){
  const role=s.role||s.funcao;
  return compactRoles[s.destino]||role.replace(/^CHEFE DA GUARNIÇÃO$/i,'CH. GUARN.')
    .replace(/^EMERGÊNCIA MÉDICA/i,'EMERG. MÉD.').replace(/^AUXILIAR (\d+)$/i,'AUX. Nº $1')
    .replace(/^CHEFE LINHA/i,'CH. LINHA').replace(/^AJUDANTE LINHA/i,'AJ. LINHA')
    .replace(/^OPERADOR DE HIDRANTE$/i,'OP. HIDRANTE').replace(/^OPERADOR DE CESTO$/i,'OP. CESTO');
}

export function dailyBoard(groups,periods,{node,div,section,slotRow,desktop=false,away=null}){
  const main=div('bd-posts');
  function sheetSlot(s){
    const row=slotRow(s);
    const label=row.querySelector('.bd-description > span');
    label.textContent=sheetLabel(s);
    row.title=[s.vehicle,s.role||s.funcao].filter(Boolean).join(' · ');
    return row;
  }
  function vehicles(rows){
    const byVehicle=new Map();
    // Automatic companion roles can be appended after the last vehicle.
    for(const slot of rows){
      const key=slot.vehicle||slot.role;
      if(!byVehicle.has(key))byVehicle.set(key,[]);
      byVehicle.get(key).push(slot);
    }
    const cards=div('bd-vehicles');
    const entries=[...byVehicle];
    if(desktop)entries.sort(([a],[b])=>vehicleIndex(a)-vehicleIndex(b)||a.localeCompare(b,'pt-BR',{numeric:true}));
    for(const [vehicle,crew] of entries){
      const missing=crew.filter(s=>s.required).length;
      const label=node('span','bd-vehicle-title',dailyIcon('vehicle'),node('strong','',vehicle));
      if(missing)label.append(node('span','bd-shortage',missing+(missing===1?' vaga obrigatória':' vagas obrigatórias')));
      const cells=desktop?orderedRows(crew).map(sheetSlot):crew.map(s=>slotRow(s));
      const card=section('vehicle:'+vehicle,label,div('bd-crew',...cells));
      card.classList.add('bd-vehicle');
      cards.append(card);
    }
    return cards;
  }
  function guard(rows){
    const offsets=new Map(periods.map(p=>[p.destinoMilitar,p.inicioMin]));
    // Offsets are relative to the service, not to midnight. When the
    // historical copy lacks offsets, keep its native slot order intact.
    const ordered=rows.every(s=>Number.isInteger(offsets.get(s.destino)))?
      [...rows].sort((a,b)=>offsets.get(a.destino)-offsets.get(b.destino)):rows;
    const body=node('tbody','');
    const titles=desktop?['1º QT.','2º QT.','3º QT.','4º QT.']:['Quarto','Horário','Militar'];
    const table=node('table','bd-guard',node('thead','',node('tr','',
      ...titles.map(label=>{
        const th=node('th','',label);
        th.scope='col';
        return th;
      }))),body);
    table.setAttribute('aria-label','Guarda por horário');
    const lines=[0,0,0,0];
    for(const s of ordered){
      const time=s.inicio?[s.inicio,s.fim].filter(Boolean).join(' – '):s.role||s.funcao;
      const row=node('tr','',node('td','bd-quarter',s.vehicle||'—'),
        node('td','bd-time',time),node('td','',slotRow(s,time)));
      if(desktop){
        const prefix=s.destino.match(/^([A-Z]+)\d+$/)?.[1];
        const index=s.vehicle?.match(/^([1-4])\s*[º°o]?\s*QT/i)?.[1];
        const col=index?Number(index)-1:['C','L','U','AD'].indexOf(prefix);
        if(col>=0){
          row.style.gridColumn=String(col+1);
          row.style.gridRow=String(++lines[col]);
          row.classList.add('bd-quarter-row');
        }else row.classList.add('bd-other-period');
        row.title=time;
        if(s.inicio)row.children[1].textContent=s.inicio;
      }
      body.append(row);
    }
    return table;
  }
  function regular(rows){
    const wrap=div('bd-slots');
    let prior='';
    for(const slot of rows){
      if(slot.vehicle&&slot.vehicle!==prior)wrap.append(node('h4','',slot.vehicle));
      prior=slot.vehicle;
      wrap.append(slotRow(slot));
    }
    return wrap;
  }
  if(desktop){
    main.classList.add('bd-sheet');
    const byKey=new Map(groups.map(g=>[g.key,g]));
    const rows=key=>byKey.get(key)?.slots||[];
    const cells=items=>div('bd-cells',...orderedRows(items).map(sheetSlot));
    function add(parent,key,contents,title=byKey.get(key)?.title){
      const block=section(key,title,contents);
      block.dataset.group=key;
      parent.append(block);
      return block;
    }
    const standby=rows('oncall');
    const command=rows('command').concat(standby.filter(s=>/^Z[345]$/.test(s.destino)));
    const remaining=standby.filter(s=>!/^Z[345]$/.test(s.destino));
    if(command.length){
      const block=add(main,'command',cells(command),'Comando do serviço');
      // A historical copy can lack a command post or its counterpart.
      // Never place a standby alongside a different officer in that case.
      for(const cell of block.querySelectorAll('[data-dest]')){
        const line=/^[IZ]([345])$/.exec(cell.dataset.dest);
        if(line)cell.style.gridRow=String(Number(line[1])-2);
      }
      if(!remaining.length&&standby.length)block.dataset.link='oncall';
    }
    if(rows('guardCommand').length||rows('security').length){
      const safety=div('bd-security');
      if(rows('guardCommand').length)add(safety,'guardCommand',cells(rows('guardCommand')),'Segurança do quartel');
      if(rows('security').length)add(safety,'security',guard(rows('security')),'Quartos de hora');
      main.append(safety);
    }
    const body=div('bd-sheet-body'),fleet=div('bd-sheet-fleet'),side=div('bd-sheet-side');
    if(rows('operational').length)add(fleet,'operational',vehicles(rows('operational')));
    if(rows('control').length)add(fleet,'control',cells(rows('control')));
    if(rows('grd').length)add(side,'grd',cells(rows('grd')));
    if(remaining.length)add(side,'oncall',cells(remaining),'Sobreaviso GRD');
    if(away){
      const list=away.length?away:['Nenhum afastamento informado.'];
      add(side,'away',div('bd-away',...list.map(text=>node('p','',text))),'Afastamentos ('+away.length+')');
    }
    if(fleet.childElementCount)body.append(fleet);
    if(side.childElementCount)body.append(side);
    if(body.childElementCount)main.append(body);
    if(rows('internal').length)add(main,'internal',cells(rows('internal')));
    if(rows('other').length)add(main,'other',regular(rows('other')));
    return main;
  }
  // Keep the vehicle cards together near the top without reordering the
  // source assignments or changing the order of the candidate lists.
  const priority=['command','guardCommand','operational','security'];
  const order=g=>priority.includes(g.key)?priority.indexOf(g.key):priority.length;
  for(const {key,title,slots} of [...groups].sort((a,b)=>order(a)-order(b))){
    const content=key==='operational'?vehicles(slots):key==='security'?guard(slots):regular(slots);
    const block=section(key,title,content);
    block.dataset.group=key;
    main.append(block);
  }
  return main;
}
