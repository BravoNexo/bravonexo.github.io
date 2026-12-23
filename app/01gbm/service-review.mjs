import { createDriverBook } from './driver-book.mjs?v=1.8.1';

const titles={encarregado_motoristas:'Encarregado de Motoristas',comandante_guarda:'Comandante da Guarda',
  adjunto:'Adjunto',guarda:'Guarda de Serviço',toque_diurno:'Toque de Fogo · dia',toque_noturno:'Toque de Fogo · noite'};
const roles={drivers:'encarregado_motoristas',commander:'comandante_guarda',assistant:'adjunto'};
const time=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
const denied=()=>Object.assign(Error('Consulta indisponível.'),{code:'MODULE_DENIED'});

export function createServiceReview({node,div,civilLabel,localTime,section,current,read,refresh}) {
  function stamp(value) {
    return value && Number.isFinite(Date.parse(value))?localTime.format(new Date(value)):'';
  }
  async function load(key,cursor=null) {
    if(!current() || key!==section())throw denied();
    const data=await read(key,cursor);
    if(!current() || key!==section() || data?.review!==true ||
      (key==='team' ? !Array.isArray(data.roles) : data.role!==roles[key] || !data.holder))throw denied();
    if(key==='drivers' && (data.canWrite!==false || data.canCorrect!==false || data.canNotes!==false ||
       data.stamp!==null || data.vehicles.some(v=>v.stamp) || data.rows.some(e=>e.stamp)))throw denied();
    return data;
  }
  // Separate reader instance. The ordinary book, its forms, drafts and
  // confirmations never share data or callbacks with the review panel.
  const book=createDriverBook({node,div,civilLabel,localTime,
    current:()=>current() && section()==='drivers',canStart:()=>false,
    command:(view,body)=>{
      if(view!=='book-list')throw denied();
      return load('drivers',body.cursor);
    },
    go:refresh
  });
  function header(data) {
    const {holder:h}=data;
    const label=h.confirmedAt?'Encerramento confirmado':h.name?'Em serviço':'Sem responsável';
    const at=h.name?stamp(h.since):null;
    const line=div('sr-title',node('h2','',titles[data.role]),node('span','sr-tag',label));
    const card=div('sr-holder '+data.role,line);
    if(h.name)card.append(node('strong','sr-name',h.name));
    card.append(node('p','','Serviço de '+civilLabel(data.date)+(at?' · Assumiu em '+at:'')));
    if(h.confirmedAt)card.append(node('p','','Confirmação em '+stamp(h.confirmedAt)+(h.until?' · Vigente até '+stamp(h.until):'')));
    return card;
  }
  const message=value=>node('p','sr-message',value);
  function notes(data) {
    const title=data.role==='adjunto'?'Observações do encerramento':'Observações do serviço';
    return div('sr-block',node('h3','',title),
      data.notes?node('p','sr-text',data.notes):message('Nenhuma observação registrada.'));
  }
  function assistant(box,data){
    const grid=div('sr-meals');
    for(const [key,label] of [['cafe','Café da manhã'],['almoco','Almoço'],['jantar','Jantar']]){
      const meal=data.meals[key],item=div('sr-meal',node('span','',label),
        node('strong',meal.count==null?'sr-blank':'',meal.count==null?'Pendente':String(meal.count)));
      if(meal.notes)item.append(node('p','sr-text',meal.notes));
      grid.append(item);
    }
    const list=div('sr-block',node('h3','','Alterações e ocorrências'));
    box.append(div('sr-block',node('h3','','Rancho'),grid),list);
    if(!data.entries.length)list.append(message('Nenhum registro neste serviço.'));
    for(const item of data.entries){
      const key=item.type.toLowerCase();
      const label=key==='alteracao'?'Alteração':key==='ocorrencia'?'Ocorrência':'Registro';
      const at=/[zZ]$|[+-]\d\d:\d\d$/.test(item.at) && Number.isFinite(Date.parse(item.at))?
        time.format(new Date(item.at)):item.at;
      const entry=div('sr-entry',div('sr-title',node('strong','',label+(item.corrigida?' · Corrigida':'')),
        node('span','',at)),node('p','sr-text',item.text));
      list.append(entry);
    }
    if(data.truncated)list.append(message('Apenas os registros mais recentes estão visíveis.'));
  }
  function team(box,data) {
    const roster=div('sr-grid');
    for(const warning of data.warnings||[])box.append(message(warning));
    for(const item of data.roles){
      const row=div('sr-fact',node('span','',titles[item.role]||'Função'),node('strong','',item.name||'Sem designação'));
      if(item.since)row.append(node('small','','Desde '+stamp(item.since)));
      if(item.coverage)row.append(node('small','','Cobertura de '+(item.coverage.name||'Toque de Fogo')));
      roster.append(row);
    }
    const {crews}=data;
    if(crews.official)roster.prepend(div('sr-fact',node('span','','Oficial de Dia'),node('strong','',crews.official)));
    const cars=div('sr-block',node('h3','','Guarnições de serviço'));
    box.append(div('sr-block',node('h3','','Equipe de '+civilLabel(data.date)),roster),cars);
    if(crews.status!=='ready'){
      const issues={denied:'Consulta das guarnições não autorizada.',absent:'Escala ainda indisponível.',
        pending:'Guarnições pendentes de conferência.'};
      cars.append(message(issues[crews.status]||'Não foi possível conferir as guarnições. Use Atualizar.'));
    }else if(!crews.vehicles.length)cars.append(message('Sem viaturas nesta consulta.'));
    const grid=div('sr-grid');
    for(const v of crews.vehicles){
      const row=div('sr-fact',node('strong','',v.prefix),node('span','','Condutor · '+(v.driver||'Não informado')));
      if(v.crew.length)row.append(node('p','sr-text',v.crew.join(' · ')));
      grid.append(row);
    }
    if(grid.childElementCount)cars.append(grid);
  }
  return {
    initial(force){return section()==='drivers'?book.initial(force):load(section());},
    render(container,data) {
      const box=div('sr-sheet');
      container.append(box);
      if(section()==='team')return team(box,data);
      box.append(header(data));
      if(section()==='drivers')return book.render(box,data);
      if(section()==='assistant')assistant(box,data);
      box.append(notes(data));
    },
    feedback(){},busy:()=>false,unsaved:()=>false,pending:()=>false,
    suspend:book.suspend,dispose:book.dispose
  };
}
