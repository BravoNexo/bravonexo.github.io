import {createRasReportsModel} from './ras-report-model.mjs?v=1.29';
const model=createRasReportsModel();
const hours=n=>String(n).replace('.',',')+'h';

export async function renderReports(root,ui){
  const {node,div,btn,input,field,select,current,table,today,dashboard,who}=ui;
  // A OBM é a do cadastro de hoje. O local do serviço e a cota podem ser outros.
  const source={records:dashboard.records,cycles:dashboard.cycles,queue:dashboard.queue,
    eligibility:dashboard.eligibility,cadastroMilitares:[]};
  if(ui.directory){
    root.append(node('p','caption','Conferindo as unidades do Efetivo…'));
    const roster=await ui.directory();
    if(!current())return;
    source.cadastroMilitares=roster.items.map(({rg,administrativeUnit})=>({rg,administrativeUnit}));
  }
  const opt=model.options(source);
  const period=select([['dates','Período'],['cycles','Ciclos']],'dates');
  const start=input('date',today.slice(0,8)+'01'),end=input('date',today);
  const dates=div('ra-fields',field('De',start),field('Até',end));
  const cycles=div('ra-tools');
  const check=(parent,label,value,checked)=>{
    const el=input('checkbox',value);
    el.checked=checked;
    parent.append(node('label','ra-check',el,label));
    return el;
  };
  const cyclePicks=opt.cycles.map(c=>check(cycles,c.label,c.id,c.id===dashboard.activeCycle?.id));
  const situations=div('ra-tools');
  const statusPicks=[['completed','Realizado'],['scheduled','Agendado'],['canceled','Cancelado']]
    .map(([key,title])=>check(situations,title,key,key!=='canceled'));
  const choice=values=>select([['','Todos'],...values.map(v=>[v,v]),[opt.unknownValue,'Não informado']],'');
  const obm=choice(opt.membershipObms),unit=choice(opt.serviceUnits),location=choice(opt.serviceLocations);
  const sort=select([['hours-desc','Mais horas'],['name','Nome']],'hours-desc');
  const options=div('ra-fields');
  if(ui.directory)options.append(field('OBM atual',obm));
  options.append(field('Unidade do serviço',unit),field('Viatura ou local',location),field('Ordenar por',sort));
  const tools=div('ra-tools');
  const detail=check(tools,'Detalhar os lançamentos','details',false);
  const print=btn('Imprimir ou salvar PDF',()=>window.print(),'primary');
  tools.append(print);
  const form=div('ra-card ra-report-form',field('Consultar por',period),dates,cycles,options,situations,tools);
  if(!ui.directory)form.append(node('p','sub','OBM atual indisponível para este perfil. O filtro de unidade considera o local do serviço.'));
  const preview=div('ra-box ra-report');
  const selected=choices=>choices.filter(v=>v.checked).map(v=>v.value);
  function update(){
    dates.hidden=period.value!=='dates';
    cycles.hidden=!dates.hidden;
    print.disabled=true;
    preview.replaceChildren();
    let report;
    try{
      report=model.build(source,{mode:period.value,from:start.value,to:end.value,cycleIds:selected(cyclePicks),
        statuses:selected(statusPicks),membershipObmAtService:obm.value,serviceUnit:unit.value,
        serviceLocation:location.value,sort:sort.value,includeDetails:detail.checked});
    }catch(e){preview.append(node('p','ra-note',e.message));return;}
    const {totals:t,summary,details}=report;
    const total=(n,singular,plural)=>n+' '+(n===1?singular:plural);
    preview.append(node('h2','','BravoNexo · Relatório de RAS'),
      node('p','',report.periodLabel+' · '+report.statusLabel),
      node('p','sub',report.filterLabels.slice(ui.directory?0:1).join(' · ')),
      node('strong','',[total(t.militaries,'militar','militares'),total(t.completedCount,'realizado','realizados'),
        total(t.scheduledCount,'agendado','agendados'),total(t.canceledCount,'cancelado','cancelados'),hours(t.totalHours)+' no total'].join(' · ')),
      node('p','sub','O total soma as horas realizadas e agendadas selecionadas. Cancelamentos ficam fora da soma.'));
    for(const warning of report.warnings){
      if(!ui.directory&&warning.includes('Cadastro não localizado'))continue;
      preview.append(node('p','ra-note',warning));
    }
    if(!summary.length){preview.append(node('p','empty','Sem lançamentos para os filtros escolhidos.'));return;}
    const membership=value=>ui.directory?[value]:[];
    preview.append(table(['Militar',...membership('OBM atual'),'Realizado','Agendado','Cancelado','Total'],
      summary.map(p=>[who(p),...membership(p.membershipObms.join(', ')),hours(p.completedHours),
        hours(p.scheduledHours),hours(p.canceledHours),hours(p.totalHours)])));
    if(detail.checked)preview.append(node('h3','','Lançamentos'),
      table(['Data','Militar','Ciclo','Serviço','Situação','Horas'],details.map(r=>[r.date,who(r),r.cycleId,
        [r.serviceUnit,r.serviceLocation,r.serviceRole].filter(Boolean).join(' · '),r.statusLabel,hours(r.hours)])));
    print.disabled=false;
  }
  form.addEventListener('change',update);
  root.replaceChildren(form,preview);
  update();
}
