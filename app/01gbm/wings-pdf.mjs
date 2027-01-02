import { palette, makeBrandedPdf } from './report-pdf.mjs?v=1.50';
export { downloadPdf } from './report-pdf.mjs?v=1.50';

const months=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
const columns=['ALA I','ALA II','ALA III','ALA IV','EXPEDIENTE'];
const shades=[...palette,['146459','eef7f4','d4ebe5']];
const planStatus=new Set(['Rascunho','Revisão necessária','Aprovado','Em ativação','Em vigor','Ativado','Arquivado','Encerrado']);
const key=p=>String(p?.rg||'').replace(/^0+(?=\d)/,'');
const clean=s=>String(s||'').normalize('NFC').replace(/\s+/gu,' ').trim();
const label=s=>clean(s).toUpperCase();
const civil=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d);
const format=d=>d.split('-').reverse().join('/');
function check(ok){if(!ok)throw Error('Confira os dados do mapa antes de exportar.');}

// Work from the authorized board, including local changes. Resolve exclusions
// by person before building any rows, even when a link also occurs in a post.
export function wingReport(groups,{date,planning=false,status='',dirty=false,
  includeDbm=true,includeAway=true,includeCeded=true,includeUnassigned=true,hideEmptyRows=false}={}){
  check(civil(date)&&Array.isArray(groups));
  const byId=new Map(groups.map(g=>[g.id,g]));
  const slots=id=>byId.get(id).slots;
  const ids=['1','2','3','4','office','away','ceded','pool'];
  check(ids.every(id=>Array.isArray(byId.get(id)?.slots)));
  // A posting at the DBM does not override a 1º GBM assignment. Classify
  // across all occurrences first, including old posts and mirrored links.
  const excluded=new Set(),dbmIds=new Set(),keepOnDbmFilter=new Set();
  for(const id of ids)for(const {person:p} of slots(id)){
    const rg=key(p);
    if(!rg||p.isFormer)continue;
    if((!includeAway&&id==='away')||(!includeCeded&&id==='ceded'))excluded.add(rg);
    if(!includeDbm){
      if(id==='ceded'||/^1[º°O]?\s*GBM\b/.test(label(p.administrativeUnit)))keepOnDbmFilter.add(rg);
      if(p.dbm||/^DBM\s*1\s*\/\s*1\b/.test(label(p.currentUnit||p.group||p.administrativeUnit)))dbmIds.add(rg);
    }
  }
  for(const rg of dbmIds)if(!keepOnDbmFilter.has(rg))excluded.add(rg);
  // Only this short allow-list reaches the renderer. No RG, raw movements,
  // medical reasons, warnings, free notes or off-board candidates.
  function entry(p){
    if(!p||p.isFormer)return null;
    if(excluded.has(key(p)))return {filtered:true};
    const name=label(p.displayName).replace(/\s*[-–—]?\s*(?:RG\s*|[^\s/]+\/)?\b\d{3,12}$/,'').trim();
    return {name:name||'Militar',precarious:p.isPrecariousDriver===true};
  }
  const [year,month]=date.split('-').map(Number);
  const last=new Date(Date.UTC(year,month,0)).getUTCDate();
  const posts=new Map();
  const headings=ids.slice(0,4).map((id,i)=>{
    const days=[...new Set(byId.get(id).serviceDays||[])].filter(n=>Number.isInteger(n)&&n>0&&n<=last).sort((a,b)=>a-b);
    let count=0;
    for(const [j,s] of slots(id).entries()){
      const order=s.row||10000+j;
      const vehicle=label(s.section),role=clean(s.role);
      const token=JSON.stringify([order,vehicle,role]);
      if(!posts.has(token))posts.set(token,{order,vehicle,role,cells:Array(4).fill(undefined),vacancies:0});
      const row=posts.get(token);
      check(row.cells[i]===undefined);
      if(!s.person)row.vacancies++;
      row.cells[i]=entry(s.person);
      if(row.cells[i]?.name)count++;
    }
    return {title:columns[i],count,days:days.map(n=>String(n).padStart(2,'0')).join(' · ')};
  });
  const office=[];
  let sector='',staff=0;
  for(const s of slots('office')){
    const person=entry(s.person);
    if(!person?.name)continue;
    if(s.section!==sector){
      sector=s.section;
      office.push({heading:label(sector)});
    }
    office.push(person);
    if(s.kind==='office')staff++;
  }
  headings.push({title:columns[4],count:staff,days:''});
  const extras=[];
  for(const [id,title] of [['away','Afastados'],['ceded','Cedidos / Apoio'],['pool','Sem função']]){
    if((id==='away'&&!includeAway)||(id==='ceded'&&!includeCeded)||(id==='pool'&&!includeUnassigned))continue;
    const lists=columns.map(()=>[]),other=[],seen=new Set();
    for(const s of slots(id)){
      const p=s.person,person=entry(p);
      if(!person?.name||seen.has(key(p)))continue;
      seen.add(key(p));
      const location=label(s.section);
      const wing=Number(/^ALA\s*([1-4])$/.exec(location)?.[1]||s.wing||p.originWing);
      const idx=location==='EXPEDIENTE'?4:wing>=1&&wing<=4?wing-1:-1;
      if(id==='away'){
        const d=clean(p.returnDate);
        const iso=d.includes('/')?d.split('/').reverse().join('-'):d;
        if(civil(iso))person.returnDate=format(iso);
      }
      (idx===-1?other:lists[idx]).push(person);
    }
    if(!seen.size)continue;
    const rows=[];
    for(let r=0;r<Math.max(...lists.map(l=>l.length));r++)rows.push({cells:lists.map(l=>l[r])});
    for(let k=0;k<other.length;k+=5)rows.push({unlinked:true,cells:other.slice(k,k+5)});
    extras.push({title,count:seen.size,unlinked:other.length,rows});
  }
  const draft=dirty||(planning&&['Rascunho','Revisão necessária'].includes(status));
  const state=planning&&planStatus.has(status)?label(status):'';
  const mode=planning?'PLANEJAMENTO MENSAL':'MAPA VIGENTE';
  const hidden=[!includeDbm&&'Militares do DBM',!includeAway&&'Afastados',!includeCeded&&'Cedidos',
    !includeUnassigned&&'Sem função'].filter(Boolean);
  // Filter only physical vacancies. A missing column or a name hidden by a
  // different filter is never evidence that the position is unoccupied.
  const visible=[...posts.values()].filter(row=>!hideEmptyRows||row.vacancies!==4).sort((a,b)=>a.order-b.order);
  const omitted=posts.size-visible.length;
  if(omitted)hidden.push(omitted+(omitted===1?' linha vazia':' linhas vazias'));
  const filename='mapa-das-alas-1gbm-'+date+(planning?'-planejamento':'')+(draft?'-rascunho':'')+'.pdf';
  return {date:format(date),month:months[month-1]+' / '+year,draft,hidden,filename,mode,
    status:dirty?'RASCUNHO  •  ALTERAÇÕES NÃO SALVAS':state,
    headings,posts:visible,omitted,office,extras};
}

export const makePdf=(report,paper,layout)=>makeBrandedPdf((...args)=>renderPdf(...args,layout),report,paper);

// Load the same font metrics once per dialog. No PDF is saved on filter changes.
async function fonts(doc,lib){
  return Promise.all([lib.StandardFonts.Helvetica,lib.StandardFonts.HelveticaBold].map(name=>doc.embedFont(name)));
}
export async function prepareWingLayout(lib){
  if(!lib){
    await import('./vendor/pdf-lib-1.17.1.min.js');
    lib=globalThis.PDFLib;
  }
  const [normal,bold]=await fonts(await lib.PDFDocument.create(),lib);
  return report=>layoutMap(report,lib.PageSizes.A4,normal,bold);
}

// Both the preview and the downloaded document use this exact list of
// shapes and text positions. Coordinates are in landscape A4 points.
function layoutMap(report,[h,w],normal,bold){
  const m=15,inner=w-2*m,side=149,vehicleW=69,col=(inner-side)/5;
  const top=121,limit=h-39,ink='18394e',muted='506979',line='c7d6df',gold='bc9b58',red='aa3336';
  const supported=new Set(normal.getCharacterSet());
  function cell(value,width,bg,tone=ink,font=bold,center=false,max=8.1){
    const s=Array.from(value||'',c=>supported.has(c.codePointAt(0))?c:'-').join('');
    const room=width-9;
    const size=Math.min(max,Math.max(6.9,room/font.widthOfTextAtSize(s||' ',1)));
    const lines=[];
    let part='';
    for(const word of s.split(' ')){
      const next=part?part+' '+word:word;
      if(font.widthOfTextAtSize(next,size)<=room){part=next;continue;}
      if(part)lines.push(part);
      part='';
      for(const c of word){
        if(font.widthOfTextAtSize(part+c,size)>room){lines.push(part);part='';}
        part+=c;
      }
    }
    if(part)lines.push(part);
    return {width,bg,tone,font,center,lines,size,block:lines.length*(size+1)};
  }
  function personCell(p,i,neutral=false){
    const [tone,pale,head]=shades[i];
    if(p===null)return cell('VAGO',col,'edf1f4','657786',normal,true,7);
    if(!p)return cell('',col,'fafcfd');
    if(p.filtered)return cell('FILTRADO',col,'f3f5f7','687982',normal,true,6.9);
    if(p.heading)return cell(p.heading,col,head,tone,bold,true,7.3);
    const v=cell(p.name,col,neutral?'f4f7fa':pale,p.precarious?red:neutral?ink:tone);
    if(p.returnDate){v.detail='Retorno em '+p.returnDate;v.block+=8;}
    return v;
  }
  const rows=[];
  function add(cells,section='',group='',keepNext=false){
    const height=Math.max(10,...cells.map(c=>c.block+2.5));
    check(height<=limit-top);
    rows.push({cells,height,section,group,keepNext});
  }
  for(let j=0;j<Math.max(report.posts.length,report.office.length);j++){
    const post=report.posts[j];
    const cells=post?[cell(post.vehicle,vehicleW,'dfeaf1',ink,bold,true,7.6),
      cell(post.role,side-vehicleW,'f2f6f9',ink,normal),
      ...post.cells.map((v,i)=>personCell(v,i))]:[cell('',side+4*col,'fafcfd')];
    cells.push(personCell(report.office[j],4));
    add(cells,post?.vehicle,'',!!report.office[j]?.heading);
  }
  for(const block of report.extras){
    for(const row of block.rows){
      const title=label(block.title);
      const caption=row.unlinked?title+' SEM ALA  ·  '+block.unlinked:title+'  ·  '+(block.count-block.unlinked);
      add([cell(caption,side,row.unlinked?'edf2f6':'dfeaf1',ink,bold,true,7.5),
        ...columns.map((_,i)=>personCell(row.cells[i],i,row.unlinked))],caption,title);
    }
  }
  if(!rows.length)add([cell('Nenhuma posição para os filtros selecionados.',inner,'f2f6f9',muted,normal,true)]);
  const natural=rows.reduce((sum,r)=>sum+r.height+(r.group?1:0),0);
  const pad=Math.max(0,Math.min(5.4,(limit-top-natural)/rows.length));
  const pages=[[]];
  let used=0;
  for(const [i,row] of rows.entries()){
    row.height+=pad;
    // Keep the sector heading with the first member in the next row.
    const next=row.keepNext?rows[i+1]:null;
    const need=row.height+(next?next.height+pad:0);
    if(used&&used+need>limit-top+.01){pages.push([]);used=0;}
    pages.at(-1).push(row);used+=row.height;
  }
  const sheets=[];
  let page;
  function rect(x,y,width,height,bg,stroke){
    page.push({kind:'rect',x,y,width,height,bg,stroke});
  }
  function text(s,x,y,size,tone,font=normal,align='left'){
    const width=font.widthOfTextAtSize(s,size);
    const shift=align==='left'?0:width*(align==='right'?1:.5);
    page.push({kind:'text',s,x:x-shift,y:y+size*.81,size,width,tone,bold:font===bold});
  }
  function drawCell(c,x,y,height){
    rect(x,y,c.width,height,c.bg,line);
    let cursor=y+(height-c.block)/2+.45;
    for(const s of c.lines){
      text(s,x+(c.center?c.width/2:4.5),cursor,c.size,c.tone,c.font,c.center?'center':'left');
      cursor+=c.size+1;
    }
    if(c.detail)text(c.detail,x+4.5,cursor,6.7,muted);
  }
  for(const [idx,chunk] of pages.entries()){
    page=[];
    sheets.push(page);
    rect(m,13,inner,47,ink);
    rect(m,60,inner,2,gold);
    page.push({kind:'image',x:m+9,y:19,width:35,height:35});
    text('1º GBM  /  MAPA DAS ALAS',m+53,22,13,'ffffff',bold);
    text(report.month,m+53,40,10.5,'e9d6ad',bold);
    text(report.mode,w-m-12,22,8.3,'c7dde8',bold,'right');
    text(report.date,w-m-12,35,13.6,'ffffff',bold,'right');
    rect(m,66,inner,16,report.draft?'fff1d1':'ebf3f7');
    const left=report.status||'DISTRIBUIÇÃO DO EFETIVO';
    text(left,m+6,71,7.4,report.draft?'7f5312':muted,bold);
    text(report.hidden.length?'Fora deste PDF  •  '+report.hidden.join('  /  '):'Todos os grupos incluídos',
      w-m-6,71,7.5,muted,normal,'right');
    rect(m,86,side,35,'284c62',line);
    text('VIATURA   /   FUNÇÃO',m+side/2,95,8.6,'ffffff',bold,'center');
    text('Dias de serviço por ala',m+side/2,108,6.9,'d7e6ee',normal,'center');
    report.headings.forEach(({title,count,days},i)=>{
      const [tone,,bg]=shades[i],x=m+side+i*col;
      rect(x,86,col,35,bg,line);
      rect(x,86,col,2,tone);
      text(title,x+6,93,9.1,tone,bold);
      text(count+(count===1?' militar':' militares'),x+col-6,94,7.3,tone,bold,'right');
      const legend=i===4?'Por setor':days||'—';
      text(legend,x+col/2,108,Math.min(7.3,(col-7)/normal.widthOfTextAtSize(legend,1)),tone,normal,'center');
    });
    let y=top;
    for(let j=0;j<chunk.length;j++){
      const row=chunk[j];
      let x=m;
      for(const [k,c] of row.cells.entries()){
        // Span repeated vehicle names only within the current page.
        if(k===0&&row.section){
          const matches=r=>r&&r.section===row.section&&r.group===row.group;
          if(!matches(chunk[j-1])){
            let total=row.height;
            for(let n=j+1;matches(chunk[n]);n++)total+=chunk[n].height;
            drawCell(c,x,y,total);
          }
        }else drawCell(c,x,y,row.height);
        x+=c.width;
      }
      // The office column follows its own sectors, independent of vehicles.
      if(j>0&&!row.group&&row.section&&chunk[j-1].section!==row.section)
        rect(m,y-.68,side+4*col,1.36,'45687f');
      if(row.group&&chunk[j-1]?.group!==row.group)rect(m,y-.35,inner,.9,'7998ac');
      y+=row.height;
    }
    const foot=y+6;
    rect(m,foot,inner,17,'edf3f6');
    text('Nomes em vermelho indicam condutores precários.',m+6,foot+5,7,red,bold);
    text(report.hidden.length?'Filtrado indica posto ocupado. A contagem inclui apenas os nomes exibidos.':
      'Os totais consideram os militares distribuídos nas funções.',m+210,foot+5,7,muted);
    text((idx+1)+' / '+pages.length,w-m-6,foot+5,7.3,ink,bold,'right');
  }
  return {w,h,sheets};
}

export function wingPreview({w,h,sheets},index){
  const el=(name,attrs)=>{
    const item=document.createElementNS('http://www.w3.org/2000/svg',name);
    for(const [key,value] of Object.entries(attrs))item.setAttribute(key,String(value));
    return item;
  };
  const svg=el('svg',{viewBox:'0 0 '+w+' '+h,role:'img','aria-label':'Mapa das Alas, página '+(index+1)+' de '+sheets.length,
    'font-family':'Helvetica, Arial, sans-serif'});
  for(const item of sheets[index]){
    const {kind,x,y,width,height}=item;
    if(kind==='text'){
      const t=el('text',{x,y,fill:'#'+item.tone,'font-size':item.size,'font-weight':item.bold?700:400,
        textLength:width,lengthAdjust:'spacingAndGlyphs','xml:space':'preserve'});
      t.textContent=item.s;
      svg.append(t);
    }else if(kind==='image'){
      svg.append(el('image',{x,y,width,height,href:new URL('./icons/bravonexo-192-v1.png',import.meta.url).href}));
    }else{
      svg.append(el('rect',{x,y,width,height,fill:'#'+item.bg,stroke:item.stroke?'#'+item.stroke:'none','stroke-width':.35}));
    }
  }
  return svg;
}

export async function renderPdf(report,paper,lib,crestBytes,layout){
  check(paper==='A3'||paper==='A4');
  const {PDFDocument,PageSizes,rgb}=lib;
  const doc=await PDFDocument.create();
  const [normal,bold]=await fonts(doc,lib);
  const crest=await doc.embedPng(crestBytes);
  doc.setTitle('1º GBM - Mapa das Alas - '+report.date+(report.draft?' - Rascunho':''));
  doc.setCreator('BravoNexo');
  const {w,h,sheets}=layout||layoutMap(report,PageSizes.A4,normal,bold);
  const colors=new Map();
  function color(hex){
    if(!colors.has(hex))colors.set(hex,rgb(...hex.match(/../g).map(v=>parseInt(v,16)/255)));
    return colors.get(hex);
  }
  for(const sheet of sheets){
    const page=doc.addPage([...PageSizes[paper]].reverse());
    for(const item of sheet){
      const {kind,x,y,width,height}=item;
      if(kind==='text')page.drawText(item.s,{x,y:h-y,size:item.size,font:item.bold?bold:normal,color:color(item.tone)});
      else if(kind==='image')page.drawImage(crest,{x,y:h-y-height,width,height});
      else page.drawRectangle({x,y:h-y-height,width,height,color:color(item.bg),
        ...(item.stroke?{borderColor:color(item.stroke),borderWidth:.35}:{})});
    }
    if(paper==='A3')page.scaleContent(page.getWidth()/w,page.getHeight()/h);
  }
  return doc.save();
}
