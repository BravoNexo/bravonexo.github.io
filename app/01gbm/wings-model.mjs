// The Central returns physical coordinates. Keep them independent from any
// filtering, labels and print order, including across consecutive swaps.
const array=v=>Array.isArray(v)?v:[];
const text=v=>String(v??'').trim();
const fold=v=>text(v).normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/g,' ').toUpperCase();
const canonical=v=>text(v).replace(/^0+(?=\d)/,'');
const isRg=v=>/^\d{3,12}$/.test(v);
const former=p=>p?.isFormer===true||p?.former===true||fold(p?.activity)==='TRANSFERIDO';
const duty=p=>p?.available===true&&p.available24h!==false&&p.currentLeaveAffectsScale!==true;
const office=p=>p?.availableForOffice===true&&p.currentLeaveAffectsOffice!==true;
const ready=p=>!!p&&!former(p)&&(duty(p)||office(p));
const pos=x=>Number(x)||0;
const byRow=(a,b)=>pos(a.sourceRow)-pos(b.sourceRow)||pos(a.sourceColumn)-pos(b.sourceColumn);
const inCell=(r,s)=>pos(r.sourceRow)===s.row&&pos(r.sourceColumn)===s.column;
const byWing=(list,n)=>array(list).find(w=>pos(w.number)===n);
const wings=[1,2,3,4];
const targetKeys=['ala-1','ala-2','ala-3','ala-4','expediente'];
const cededGroup='CEDIDOS/APOIO OPERACIONAL';
const check=(ok,message)=>{if(!ok)throw Error(message);};
const clock=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
const validDate=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d);

// Capabilities come from the live response. A date-only preview is never
// promoted to editable just because the user may edit the current map.
export function wingAccess(map,edit){
  const p=map?.planning;
  const canWrite=!!map&&edit===true&&map.readOnly!==true;
  if(!p)return {planning:false,month:map?.exportMonth||'',date:'',isNew:false,
    canEdit:canWrite,canApprove:false,canUnapprove:false};
  const month=text(p.month),first=month+'-01',date=text(p.referenceDate)||first;
  const valid=canWrite&&typeof p.revision==='string'&&!!p.revision&&validDate(date)&&month===date.slice(0,7);
  const isNew=text(p.revision).startsWith('new:');
  const dated=p.effectiveDateEditing===true;
  const enabled=valid&&(dated?p.previewOnly===false:date===first&&p.previewOnly!==true&&month>clock.format(Date.now()).slice(0,7));
  const canEdit=enabled&&p.canEdit===true&&(['DRAFT','REVIEW_REQUIRED'].includes(p.status)||dated&&p.status==='ACTIVE');
  const manage=enabled&&!isNew&&(!dated||p.canManageTimeline===true);
  return {planning:true,date,month,isNew,canEdit,
    canApprove:manage&&p.status==='DRAFT'&&(dated?p.canApprove===true:canEdit&&p.canApprove!==false),
    canUnapprove:manage&&(dated?p.canUnapprove===true:p.status==='APPROVED'&&p.canUnapprove!==false)};
}

function rankCategory(p){
  if(p.externalHealth||p.officer||['CIVIL','COLABORADOR','VISITANTE'].includes(fold(p.activity)))return '';
  const rank=fold(p.rank||p.rankShort).replace(/[º°ª.]/g,'').replace(/ BM$/,'');
  if(/^SUB\s*TEN(?:ENTE)?$/.test(rank))return 'subten';
  if(/^(?:(?:[123]|PRIMEIRO|SEGUNDO|TERCEIRO)\s*)?(?:SGT|SARGENTO)$/.test(rank))return 'sgt';
  if(/^(CB|CABO)$/.test(rank))return 'cb';
  if(/^(SD|SOLDADO)$/.test(rank))return 'sd';
  return '';
}

function identify(p){
  if(!p||p.isVacant)return null;
  if(former(p))return {rg:'',displayName:'Cadastro histórico oculto',isFormer:true};
  const rg=text(p.rg),label=text(p.displayName||p.mapName||p.warName);
  const suffix=label.match(/\s*-\s*([^/\s]+)\s*\/\s*([0-9]{3,12})$/);
  const displayName=suffix&&suffix[2]===rg?label.slice(0,suffix.index).trim():label;
  const code=fold(p.qbmp).match(/^(?:QBMP[-/]?|Q|TEMP\/)?(\d{1,2})(?:\/|$)/);
  const qbm=text(p.qbm)||(code?String(Number(code[1])):'');
  const registration=text(p.registration)||(qbm&&rg?qbm+'/'+rg:rg);
  const rankShort=text(p.rankShort)||text(p.rank).replace(/SARGENTO/i,'SGT').replace(/SUBTENENTE/i,'SUBTEN')
    .replace(/SOLDADO/i,'SD').replace(/CABO/i,'CB');
  const originWing=pos(p.originWing);
  return {...p,rg,registration,rankShort,warName:text(p.warName)||displayName,displayName:displayName||'Militar',
    dbm:fold(p.currentUnit)==='DBM 1/1',officer:fold(p.activity)==='OFICIAL'||p.isOfficer===true,
    originWing:wings.includes(originWing)?originWing:0};
}

function note(p){
  if(!p||p.isFormer)return '';
  if(!isRg(p.rg)||p.available===null)return 'Cadastro não localizado';
  if(!duty(p)&&office(p))return 'Somente Expediente';
  if(!duty(p))return 'Fora da escala';
  return p.externalHealth?'Saúde externa':'';
}

function makeSlot(kind,group,cell,person,section,role,label){
  const row=pos(cell?.sourceRow),column=pos(cell?.sourceColumn);
  const wing=kind==='wing'?Number(group):kind==='ceded'&&column>=3&&column<=6?column-2:0;
  const p=identify(person);
  const key=kind==='pool'?'pool:'+(p?.rg||'empty'):kind==='away'?'away:'+p.rg:kind+':'+row+':'+column;
  const canExternal=kind==='wing'&&/^ASE(?:\b|[-\s])/.test(fold(section))
    &&/^(?:(?:AUXILIAR|AUX\.?)(?:\s|$)|EMERGENCIA MEDICA(?:\s|$))/.test(fold(role));
  return {key,group,kind,section,role,label,person:p,note:note(p),row,column,wing,
    sector:kind==='office'?section:'',movable:kind!=='away'&&(!p||isRg(p.rg)&&!former(p)&&p.available!==null),
    synthetic:false,canExternal,canRelocate:false,canReturn:false,currentTarget:''};
}
function locationKey(label){
  const s=fold(label),m=s.match(/^ALA\s*([1-4])$/);
  return m?'ala-'+m[1]:s==='EXPEDIENTE'?'expediente':s==='SEM ALA'?'sem-ala':'';
}

function awaySlots(map,operational){
  const slots=new Map(),duplicates=new Set();
  for(const m of array(map.movements)){
    if(!fold(m.group).includes('AFASTAMENTO')||m.restriction24hOnly||m.informational)continue;
    const p=m.person;
    if(!isRg(p?.rg)||former(p)||!p.currentLeaveAffectsScale)continue;
    const rg=canonical(p.rg),location=text(m.location)||'Sem Ala',key=locationKey(location);
    const s=makeSlot('away','away',m,p,location,'Afastado','Afastamentos · '+location);
    s.currentTarget=key;
    const physical=!m.derived&&s.row>=28&&s.row<=34&&targetKeys.includes(key)&&
      ([8,9].includes(s.column)?key==='expediente':key==='ala-'+(s.column-2));
    const unlinked=m.derived===true&&key==='sem-ala'&&!s.row&&!s.column;
    s.canRelocate=!map.planning&&(physical||unlinked);
    if(slots.has(rg))duplicates.add(rg);
    else slots.set(rg,s);
  }
  // A physical away link takes precedence over an old position still occupied
  // on the map. It is the only source accepted for a change of location.
  for(const s of operational){
    const p=s.person;
    if(!p||!p.currentLeaveAffectsScale||!isRg(p.rg)||former(p)||s.kind==='office'&&office(p))continue;
    const id=canonical(p.rg);
    if(slots.has(id))continue;
    const location=s.kind==='office'?'Expediente':'Ala '+s.wing;
    slots.set(id,makeSlot('away','away',null,p,location,'Afastado','Afastamentos · '+location));
  }
  for(const id of duplicates)slots.get(id).canRelocate=false;
  return [...slots.values()].sort((a,b)=>a.section.localeCompare(b.section,'pt-BR'));
}

function cededSlots(map){
  const slots=[],movements=array(map.movements).filter(m=>fold(m.group)===cededGroup);
  const seen=new Set();
  function add(cell,label,number,synthetic=false){
    const section=text(cell.location)||label;
    const role=cell.person?(number>0?'Vaga '+number:'Apoio operacional'):'Adicionar cedido';
    const s=makeSlot('ceded','ceded',cell,cell.person,section,role,'Cedidos · '+section+' · '+role);
    if(seen.has(s.key))return;
    seen.add(s.key);
    s.synthetic=synthetic;
    const m=movements.find(r=>inCell(r,s)&&r.person?.rg===s.person?.rg);
    s.movable&&=!!s.wing&&(s.row>=35&&s.row<=37||s.row>=46&&s.row<=100000);
    if(m&&!m.derived&&s.person?.dbm&&duty(s.person)&&isRg(s.person.rg)&&!map.planning&&map.canReturnCeded===true&&map.readOnly!==true){
      const value=text(m.sourceText||cell.sourceText||m.person.sourceText);
      const matchesRg=/\/\s*(\d{3,12})\s*$/.exec(value)?.[1]===s.person.rg;
      if(matchesRg&&(s.row>=28&&s.row<=42||s.row>=46&&s.row<=100000)&&[3,4,5,6,8,9].includes(s.column)){
        s.canReturn=true;
        s.source={row:s.row,column:s.column,value,location:m.location||label};
      }
    }
    slots.push(s);
  }
  for(const n of wings){
    const rows=array(byWing(map.ceded,n)?.slots).slice().sort(byRow);
    const label='Ala '+n;
    for(const cell of rows)if(cell.person)add(cell,label,cell.slotNumber||cell.sourceRow-34);
    // The next overflow row is virtual until Central commits the draft.
    const blank=rows.find(row=>!row.person);
    const next=rows.reduce((max,r)=>Math.max(max,pos(r.sourceRow)),45)+1;
    if(blank)add(blank,label,blank.slotNumber||blank.sourceRow-34);
    else if(next<=100000)add({sourceRow:next,sourceColumn:n+2},label,next-34,true);
  }
  for(const m of movements)if(m.person&&!m.derived)add(m,m.location,m.sourceRow-34);
  return slots;
}

function group(id,label,slots,counted){
  const totals={subten:0,sgt:0,cb:0,sd:0,total:0,occupied:0,vacant:0};
  for(const s of slots){
    const p=s.person;
    if(!p){
      if(!s.synthetic)totals.vacant++;
      continue;
    }
    if(former(p))continue;
    totals.occupied++;
    if(!counted||!(s.kind==='office'?office(p):duty(p)))continue;
    const type=rankCategory(p),id=canonical(p.rg);
    if(!type||!id||counted.has(id))continue;
    counted.add(id);
    totals[type]++;totals.total++;
  }
  return {id,label,totals,slots};
}

export function wingGroups(map){
  const counted=new Set();
  const groups=wings.map(n=>{
    const label='Ala '+n;
    const slots=array(byWing(map.wings,n)?.assignments).map(item=>{
      const section=text(item.vehicle)||'Prontidão',role=text(item.role)||'Função';
      return makeSlot('wing',String(n),item,item.person,section,role,label+' · '+section+' / '+role);
    });
    const serviceDays=array((map.planning||map).serviceDays?.[n]);
    return {...group(String(n),label,slots,counted),serviceDays};
  });
  const offices=[];
  for(const sector of array(map.office)){
    const people=array(sector.people),name=text(sector.name);
    for(const p of people)if(!p.isVacant)offices.push(makeSlot('office','office',p,p,name,'Expediente','Expediente · '+name));
    const blank=[...array(sector.vacantSlots),...people.filter(p=>p.isVacant)].sort(byRow)
      .find(c=>c.sourceRow&&c.sourceColumn&&!offices.some(s=>inCell(c,s)));
    if(blank)offices.push(makeSlot('office','office',blank,null,name,'Adicionar militar','Expediente · '+name));
  }
  const operational=[...groups.flatMap(g=>g.slots),...offices];
  const ceded=cededSlots(map);
  const assigned=new Set([...operational,...ceded].filter(s=>s.person).map(s=>canonical(s.person.rg)));
  const pool=[],officePool=[];
  for(const p of array(map.unassigned)){
    const id=canonical(p.rg);
    if(!ready(p)||p.externalHealth||!isRg(p.rg)||assigned.has(id))continue;
    assigned.add(id);
    const s=makeSlot('pool','pool',null,p,'Sem função','','Sem função');
    if(s.person.originWing)s.section='Ala '+s.person.originWing;
    else if(locationKey(p.originLocation)==='expediente'&&office(p)&&!s.person.dbm&&!s.person.officer&&fold(p.group)!=='DBM 1/1'){
      s.group='office';
      s.section=s.label='Disponíveis do Expediente';
      officePool.push(s);
      continue;
    }
    pool.push(s);
  }
  // Returnees remain pool sources. Only physical posts count towards staffing.
  groups.push({...group('office','Expediente',offices,counted),slots:[...offices,...officePool]});
  pool.push({...makeSlot('pool','pool',null,null,'Sem função','Retirar da função','Sem função'),synthetic:true});
  return [...groups,group('away','Afastados',awaySlots(map,operational)),
    group('ceded','Cedidos e apoio operacional',ceded),group('pool','Sem função',pool)];
}

export function wingExternal(map){
  const linked=new Set([...array(map.wings).flatMap(w=>array(w.assignments).map(i=>i.person)),
    ...array(map.office).flatMap(s=>array(s.people)),...array(map.ceded).flatMap(w=>array(w.slots).map(i=>i.person)),
    ...array(map.movements).map(i=>i.person)].map(p=>canonical(p?.rg)));
  const candidates=new Set(array(map.externalHealth).filter(p=>p.externalHealth&&p.externalHealthEligible===true&&duty(p)&&!former(p)).map(p=>canonical(p.rg)));
  const result=[];
  for(const p of array(map.unassigned)){
    const id=canonical(p.rg);
    if(!isRg(p.rg)||!p.externalHealth||!p.externalHealthEligible||former(p)||!duty(p)||linked.has(id)||!candidates.has(id))continue;
    linked.add(id);
    const s=makeSlot('pool','pool',null,p,'Saúde externa','','Auxiliares externos');
    result.push({...s,key:'external:'+s.person.rg});
  }
  return result.sort((a,b)=>a.person.displayName.localeCompare(b.person.displayName,'pt-BR'));
}

function pointer(s){
  return {kind:s.kind,row:s.row,column:s.column,rg:s.person?.rg||'',sector:s.sector,wing:s.wing};
}
function validPosition(s){
  if(!Number.isInteger(s?.row)||!Number.isInteger(s.column)||typeof s.sector!=='string'
    ||typeof s.rg!=='string'||s.rg!==''&&!isRg(s.rg))return false;
  if(s.kind==='pool')return !s.row&&!s.column&&s.wing===0&&!s.sector;
  if(s.kind==='office')return s.row>=2&&s.row<=22&&[8,9].includes(s.column)&&s.wing===0&&!!s.sector.trim();
  if(!wings.includes(s.wing)||s.column!==s.wing+2||s.sector)return false;
  return s.kind==='wing'?s.row>=3&&s.row<=22:s.kind==='ceded'&&(s.row>=35&&s.row<=37||s.row>=46&&s.row<=100000);
}
function validatePair(first,second){
  check(validPosition(first)&&validPosition(second),'Posição inválida. Confira o mapa antes de movimentar.');
  check(first.kind!=='pool'||second.kind!=='pool','Escolha uma posição no mapa para o militar sem função.');
  check(first.row!==second.row||first.column!==second.column,'Escolha duas posições diferentes.');
  check(first.rg||second.rg,'Escolha pelo menos um militar.');
  check(canonical(first.rg)!==canonical(second.rg),'O mesmo militar aparece nas duas posições.');
}
function destination(person,slot){
  if(!person)return;
  // Withdrawing an old link never makes an unavailable person assignable.
  if(slot.kind==='pool')return;
  if(person.externalHealth)check(person.externalHealthEligible===true&&slot.canExternal,
    'O profissional externo só pode exercer Auxiliar ou Emergência Médica da ASE.');
  if(slot.kind==='office')check(office(person),'Este militar não está disponível para o Expediente.');
  else check(duty(person),office(person)?'Este militar está disponível apenas para o Expediente.':
    'O militar possui afastamento ou impedimento para essa função.');
}

function returnToPool(p,original){
  // Only a post in the loaded map establishes an origin. Passing through an
  // office post during a draft must not change an unassigned person's group.
  if(p.originWing||text(p.originLocation))return p;
  const fromOffice=array(original.office).some(sector=>array(sector.people).some(record=>
    record&&!record.isVacant&&!pos(record.originWing)&&canonical(record.rg)===canonical(p.rg)));
  return fromOffice?{...p,originLocation:'Expediente'}:p;
}

function replace(map,slot,p,original){
  const sourceRow=slot.row,sourceColumn=slot.column;
  const matches=cell=>inCell(cell,slot);
  switch(slot.kind){
    case 'wing': {
      const cell=byWing(map.wings,slot.wing).assignments.find(matches);
      cell.person=p;
      break;
    }
    case 'office': {
      const section=map.office.find(s=>text(s.name)===slot.sector);
      const pos={sourceRow,sourceColumn,slotKey:'EXP-R'+slot.row+'-C'+slot.column,location:slot.sector};
      const people=array(section.people);
      section.people=people.filter(r=>!r.isVacant&&!matches(r));
      section.vacantSlots=[...array(section.vacantSlots),...people.filter(r=>r.isVacant)].filter(r=>!matches(r));
      if(p)section.people.push({...p,...pos});
      else section.vacantSlots.push(pos);
      section.people.sort(byRow);
      break;
    }
    case 'ceded': {
      map.ceded??=[];
      let col=byWing(map.ceded,slot.wing);
      if(!col){col={number:slot.wing,slots:[]};map.ceded.push(col);}
      let cell=col.slots.find(matches);
      if(!cell){
        cell={sourceRow,sourceColumn,wing:slot.wing,slotNumber:slot.row-34};
        col.slots.push(cell);
      }
      cell.person=p;
      cell.sourceText=p?.sourceText||'';
      // The movements ledger mirrors the dedicated ceded columns. Pending
      // positions have no confirmed source value until the next server read.
      map.movements=array(map.movements).filter(m=>fold(m.group)!==cededGroup||!matches(m));
      break;
    }
    case 'pool': {
      map.unassigned=array(map.unassigned).filter(x=>canonical(x.rg)!==canonical(slot.person?.rg));
      if(ready(p))map.unassigned.push(returnToPool(p,original));
      map.unassigned.sort((a,b)=>text(a.displayName).localeCompare(text(b.displayName),'pt-BR'));
      break;
    }
  }
}

// A draft has its own snapshot. Each operation records the two pre-swap RGs
// in order, so Central can detect stale positions even in a multi-step edit.
export function moveWing(map,firstKey,secondKey,original=map){
  check(wingAccess(map,true).canEdit,'O mapa está disponível somente para consulta.');
  const slots=wingGroups(map).flatMap(g=>g.slots);
  if([firstKey,secondKey].some(k=>String(k).startsWith('external:')))slots.push(...wingExternal(map));
  function selected(k){
    const matches=slots.filter(s=>s.key===k);
    check(matches.length===1&&matches[0].movable,'Esta posição não permite movimentação. Confira o mapa.');
    const slot=matches[0];
    if(slot.person){
      const rg=canonical(slot.person.rg);
      check(slots.filter(s=>s.kind!=='away'&&canonical(s.person?.rg)===rg).length===1,
        'O militar está em mais de uma posição. Confira o vínculo antes de movimentar.');
    }
    return slot;
  }
  const a=selected(firstKey),b=selected(secondKey);
  const first=pointer(a),second=pointer(b);
  validatePair(first,second);
  destination(a.person,b);
  destination(b.person,a);
  const draft=structuredClone(map);
  replace(draft,a,b.person,original);
  replace(draft,b,a.person,original);
  const name=s=>s.person?.displayName||(s.kind==='pool'?'Sem função':'Função vaga');
  return {map:draft,move:{first,second,firstName:name(a),secondName:name(b),
    firstDescription:a.label,secondDescription:b.label}};
}

function operation({first,second}){
  const project=({kind,row,column,rg,sector,wing})=>({kind,row,column,rg,sector,wing});
  validatePair(first,second);
  return {first:project(first),second:project(second)};
}

export function wingPayload(map,action,moves=[],options={}){
  const access=wingAccess(map,true);
  check(Array.isArray(moves)&&moves.length<=250,'Revise a lista de movimentações antes de salvar.');
  if(access.planning){
    const p=map.planning;
    const payload={month:access.month,revision:p.revision,referenceDate:access.date};
    if(action==='save'&&access.canEdit)return {...payload,changes:moves.map(operation)};
    check(!moves.length,'Salve ou descarte as movimentações antes de alterar a aprovação.');
    check(action==='approve'&&access.canApprove||action==='unapprove'&&access.canUnapprove,
      'A operação não está disponível para este planejamento.');
    return payload;
  }
  check(access.canEdit,'O mapa está disponível somente para consulta.');
  if(action==='apply'){
    check(moves.length,'Nenhuma movimentação para aplicar.');
    return {operations:moves.map(operation)};
  }
  check(!moves.length,'Aplique ou descarte as movimentações antes de alterar o vínculo.');
  const s=wingGroups(map).flatMap(g=>g.slots).find(s=>s.key===options.key);
  if(action==='move-away'){
    check(s?.canRelocate,'Confira o vínculo do afastado antes de movimentar.');
    check(targetKeys.includes(options.target)&&s.currentTarget!==options.target,'Escolha uma Ala ou o Expediente diferente do vínculo atual.');
    return {rg:s.person.rg,targetLocationKey:options.target,expectedLocationKey:s.currentTarget,
      sourceRow:s.row,sourceColumn:s.column};
  }
  if(action==='return-ceded'){
    check(s?.canReturn,'Confira o vínculo do cedido antes do retorno.');
    const bolMov=text(options.bolMov);
    check(bolMov&&bolMov.length<=80,'Informe o boletim ou a referência do retorno em até 80 caracteres.');
    check(!/^=|[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/.test(bolMov),'Informe uma referência de boletim válida.');
    return {rg:s.person.rg,bolMov,source:{...s.source}};
  }
  throw Error('Selecione uma operação do mapa vigente.');
}
