// The complete catalogue is already authorized and ordered by the server.
// Keep filtering inside this screen, without saving searches or reading other accounts.
const issues={
  ready:'Em dia',
  pending_first_access:'Primeiro acesso pendente',
  email_mismatch:'E-mail divergente',
  missing_email:'Sem e-mail cadastrado',
  missing_binding:'Sem vínculo',
  blocked:'Conta bloqueada',
  outside_unit:'Fora da unidade',
  protected:'Conta protegida'
};
const problems=new Set(['email_mismatch','missing_email','missing_binding','blocked']);
const cards=[
  ['enabled','Liberados','green'],
  ['eligible','Prontos para liberar','blue'],
  ['pending_first_access','Primeiro acesso pendente','amber'],
  ['issues','Pendências cadastrais','red']
];
const clock=new Intl.DateTimeFormat('pt-BR',{
  timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
});
const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function element(tag,css,...children){
  const item=document.createElement(tag);
  if(css)item.className=css;
  item.append(...children);
  return item;
}
const div=(css,...children)=>element('div',css,...children);
function field(label,input){
  input.setAttribute('aria-label',label);
  return element('label','bn-ac-field',element('span','',label),input);
}
function dropdown(entries){
  const select=element('select');
  for(const [value,label] of entries)select.add(new Option(label,value));
  return select;
}
function stamp(label,iso,primary=false){
  const date=iso?new Date(iso):null;
  const value=date && Number.isFinite(date.getTime())?element('time','',clock.format(date)):element('span','bn-monitor-unknown','Sem registro');
  if(value.tagName==='TIME')value.dateTime=iso;
  return div(primary?'bn-monitor-date bn-monitor-primary':'bn-monitor-date',element('span','bn-monitor-label',label),value);
}
function profile(item){
  const issue=item.protected && item.issue==='ready'?'protected':item.issue;
  const pending=problems.has(issue);
  const groups=new Set([issue,item.appEnabled?'enabled':'disabled']);
  if(pending)groups.add('issues');
  if(item.canGrant && !item.protected && !item.appEnabled && issue==='ready')groups.add('eligible');
  if(!item.lastUnifiedLoginAt)groups.add('no_unified');
  if(!item.lastSharedLoginAt)groups.add('no_login');
  const unit=['1º GBM','DBM 1/1'].includes(item.unit)?item.unit:'other';
  const identity=div('bn-ac-person',element('strong','',item.name),
    element('small','',[item.rg?'RG '+item.rg:'',item.unit==='01gbm'?'Conta administrativa':item.unit].filter(Boolean).join(' · ')));
  const access=element('span','pill'+(item.appEnabled?'':' bn-ac-muted'),item.appEnabled?'Liberado':'Não liberado');
  const status=element('span','bn-monitor-issue'+(pending?' red':issue==='pending_first_access'?' amber':''),
    issues[issue]||'A conferir');
  const row=element('li','bn-monitor-row',identity,access,status,
    stamp('Último login no Unificado',item.lastUnifiedLoginAt,true),stamp('Último login da conta',item.lastSharedLoginAt));
  return {row,unit,groups,name:normalize(item.name),rg:normalize(item.rg||'')};
}

export function renderAccessMonitor(root,data,initial={}){
  const profiles=data.items.map(profile);
  const search=element('input');
  search.type='search';
  search.placeholder='Nome ou RG';
  search.autocomplete='off';
  search.maxLength=120;
  const unit=dropdown([['all','Todas'],['1º GBM','1º GBM'],['DBM 1/1','DBM 1/1'],['other','Outros registros']]);
  const status=dropdown([['all','Todas'],...cards,['disabled','Não liberados'],['no_unified','Sem login registrado no Unificado'],
    ['no_login','Sem login registrado na conta'],
    ...Object.entries(issues).filter(([key])=>!['ready','pending_first_access'].includes(key))]);
  if(typeof initial?.search==='string')search.value=initial.search.slice(0,120);
  if(initial?.unit)unit.value=initial.unit;
  if(initial?.status)status.value=initial.status;
  if(!unit.value)unit.value='all';
  if(!status.value)status.value='all';
  const filters=div('bn-monitor-filters',field('Buscar militar',search),field('Unidade',unit),field('Situação',status));
  const totals=div('bn-monitor-totals');
  totals.setAttribute('role','group');
  totals.setAttribute('aria-label','Filtrar pelos indicadores de acesso');
  for(const [key,label,tone] of cards){
    const button=element('button','bn-monitor-tile '+tone,element('strong',''),element('span','',label));
    button.type='button';
    button.value=key;
    button.addEventListener('click',()=>{
      status.value=status.value===key?'all':key;
      filter();
    });
    totals.append(button);
  }
  const count=element('strong');
  count.setAttribute('role','status');
  const clear=element('button','bn-ac-btn','Limpar filtros');
  clear.type='button';
  const summary=div('bn-ac-summary',count,clear);
  const list=element('ul','bn-monitor-list',...profiles.map(p=>p.row));
  list.setAttribute('aria-label','Militares por antiguidade');
  const columns=['Militar','Unificado','Cadastro','Último login no Unificado','Último login da conta'];
  const head=div('bn-monitor-head',...columns.map(label=>element('span','',label)));
  head.setAttribute('aria-hidden','true');
  const empty=element('p','bn-ac-msg','Nenhum militar encontrado.');
  const explanation=element('small','bn-monitor-note',
    'O login da conta inclui outros apps. O Unificado registra o início das sessões reconhecidas a partir da v1.42. Horários de Brasília.');
  const panel=div('bn-monitor',totals,
    div('bn-ac-card',filters,summary,explanation,head,list,empty));
  function filter(){
    const term=normalize(search.value);
    const counts=new Map(cards.map(([key])=>[key,0]));
    let n=0;
    for(const p of profiles){
      const matches=(unit.value==='all'||unit.value===p.unit) &&
        (!term||p.name.includes(term)||p.rg.includes(term));
      // Changing the status should not hide the counts of the other groups.
      if(matches)for(const key of p.groups)if(counts.has(key))counts.set(key,counts.get(key)+1);
      const hidden=!matches || (status.value!=='all' && !p.groups.has(status.value));
      if(!hidden)n++;
      if(p.row.hidden!==hidden)p.row.hidden=hidden;
    }
    for(const tile of totals.children){
      tile.firstElementChild.textContent=String(counts.get(tile.value));
      tile.setAttribute('aria-pressed',String(tile.value===status.value));
    }
    clear.disabled=!search.value && unit.value==='all' && status.value==='all';
    count.textContent=n+' de '+profiles.length+(profiles.length===1?' militar':' militares');
    list.hidden=head.hidden=!n;
    empty.hidden=n>0;
  }
  clear.addEventListener('click',()=>{
    search.value='';
    unit.value=status.value='all';
    filter();
    search.focus();
  });
  search.addEventListener('input',filter);
  unit.addEventListener('change',filter);
  status.addEventListener('change',filter);
  filter();
  root.replaceChildren(panel);
  return ()=>({search:search.value,unit:unit.value,status:status.value});
}
