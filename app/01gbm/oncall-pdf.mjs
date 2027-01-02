// Escala mensal do 1º GBM. A única fonte é o mês já autorizado e aberto.
const roles={chefe:'Chefe',auxiliar:'Auxiliar',condutor:'Condutor'};
const palette=[
  ['28566e','edf5f9','d3e7f1'],['446246','f1f6ee','dfead8'],
  ['705727','faf6ec','f0e5cb'],['605076','f5f0f9','e7dcf0']
];
const wings=['ALA I','ALA II','ALA III','ALA IV'];
const weekdays=['DOM','SEG','TER','QUA','QUI','SEX','SÁB'];
const monthNames=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
function check(valid){if(!valid)throw Error('Dados insuficientes para gerar a escala.');}
function cleanName(value){
  check(typeof value==='string' && value.trim());
  return value.normalize('NFC').replace(/\s+/g,' ').trim().toUpperCase();
}

export function oncallReport({month,rows,editor,draft,warnings=[]}){
  check(/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && !draft?.error());
  const [year,number]=month.split('-').map(Number);
  check(rows.length===new Date(Date.UTC(year,number,0)).getUTCDate());
  const dirty=!!draft?.dirty();
  const projection=warnings.some(w=>/projeção do mapa das alas em rascunho/i.test(w));
  const totals={assigned:0,vacant:0,omitted:0,review:0};
  const days=rows.map((row,i)=>{
    const day=String(i+1).padStart(2,'0');
    const edit=editor?.days[i];
    check(row.date===month+'-'+day && wings[row.wing-1] && (!editor ||
      (edit?.date===row.date && edit.wing===row.wing && edit.slots.length===3)));
    const used=new Set();
    const cells=Object.entries(roles).map(([key,role])=>{
      const saved=row.people.filter(p=>p.role===role);
      let omitted=row.notRequired?.includes(role);
      check(saved.length<=1 && !(saved.length && omitted));
      let name=saved[0]?.name,review=!!saved[0]?.status,rg='';
      if(edit){
        const slot=edit.slots.find(s=>s.role===key);
        check(slot);
        const value=draft?draft.slots(edit,slot):slot.status==='not_required'?'not_required':slot.rg;
        omitted=value==='not_required';
        if(!value || omitted)name='';
        else{
          check(/^\d{3,12}$/.test(value) && !used.has(value));
          used.add(value);
          const candidate=edit.candidates.find(p=>p.rg===value);
          check(candidate || slot.rg===value);
          rg=value;
          name=candidate?.name||slot.name;
          review=!candidate || (value===slot.rg && review);
          check(name);
        }
      }
      if(omitted){totals.omitted++;return {state:'omitted'};}
      if(!name){totals.vacant++;return {state:'vacant'};}
      totals.assigned++;
      if(review)totals.review++;
      return {state:'assigned',name:cleanName(name),rg,review};
    });
    return {day,weekday:new Date(Date.UTC(year,number-1,i+1)).getUTCDay(),wing:row.wing,cells};
  });
  return {days,totals,dirty,projection,label:monthNames[number-1]+' / '+year,
    notice:warnings.some(w=>!w.includes('Projeção do Mapa das Alas em rascunho')),
    filename:'sobreavisos-1gbm-'+month+(dirty||projection?'-rascunho':'')+'.pdf'};
}

// Load only when exporting. The crest is the same PNG used by the Central.
// Decoding the same-origin image does not require new network permissions.
async function crestPng(){
  const image=new Image();
  image.src=new URL('./icons/bravonexo-192-v1.png',import.meta.url).href;
  await image.decode();
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=192;
  canvas.getContext('2d').drawImage(image,0,0,192,192);
  return canvas.toDataURL('image/png');
}

export async function makePdf(report,paper){
  const [,crest]=await Promise.all([import('./vendor/pdf-lib-1.17.1.min.js'),crestPng()]);
  return renderPdf(report,paper,globalThis.PDFLib,crest);
}

function nameLayout(font,value,width){
  const size=8.4;
  const fit=width/font.widthOfTextAtSize(value,1);
  if(fit>=7.1)return {lines:[value],size:Math.min(fit,size)};
  // Do not truncate long names or let them run into another position.
  const lines=[];
  let line='';
  for(const word of value.split(' ')){
    if(font.widthOfTextAtSize((line+' '+word).trim(),7)>width && line){
      lines.push(line);line='';
    }
    if(line)line+=' ';
    for(const char of word){
      if(font.widthOfTextAtSize(line+char,7)>width){lines.push(line);line='';}
      line+=char;
    }
  }
  if(line)lines.push(line);
  return {lines,size:7};
}

export async function renderPdf(report,paper,lib,crestBytes){
  check(paper==='A3'||paper==='A4');
  const {PDFDocument,StandardFonts,PageSizes,rgb}=lib;
  const doc=await PDFDocument.create();
  const normal=await doc.embedFont(StandardFonts.Helvetica);
  const bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const crest=await doc.embedPng(crestBytes);
  const {days,totals:t,dirty,projection,label,notice}=report;
  const draft=dirty||projection;
  const warning=t.review>0||notice;
  doc.setTitle('1º GBM - Escala de Sobreavisos - '+label+(draft?' - Rascunho':''));
  doc.setCreator('BravoNexo');
  const [width,height]=PageSizes.A4;
  const margin=16,inner=width-2*margin,dayW=34,wingW=46,cellW=(inner-dayW-wingW)/3;
  const columns=[dayW,wingW,cellW,cellW,cellW];
  const ink='18394e',muted='506979',line='c6d6de',gold='bc9b58';
  const colors=new Map();
  function color(hex){
    if(!colors.has(hex))colors.set(hex,rgb(...hex.match(/../g).map(c=>parseInt(c,16)/255)));
    return colors.get(hex);
  }
  let page;
  const rect=(x,top,w,h,bg,stroke)=>page.drawRectangle({x,y:height-top-h,width:w,height:h,
    color:color(bg),...(stroke?{borderWidth:.35,borderColor:color(stroke)}:{})});
  function text(value,x,top,size,tone=ink,font=normal,align='left'){
    const start=align==='left'?x:x-font.widthOfTextAtSize(value,size)*(align==='right'?1:.5);
    page.drawText(value,{x:start,y:height-top-size*.82,size,font,color:color(tone)});
  }
  const center=(v,x,y,size,c,font=bold)=>text(v,x,y,size,c,font,'center');
  const top=warning?137:122,bottom=height-55;
  const planned=days.map(day=>{
    let minHeight=18;
    const cells=day.cells.map(c=>{
      if(c.state!=='assigned')return c;
      const layout=nameLayout(bold,c.name,cellW-12);
      const nameHeight=layout.lines.length*(layout.size+1);
      const withLine=!!c.rg||c.review;
      const block=nameHeight+(withLine?7.7:0);
      minHeight=Math.max(minHeight,block+3.4);
      return {...c,...layout,nameHeight,block};
    });
    return {...day,cells,minHeight};
  });
  // A normal month fits on one sheet, including 31 days with all roles.
  // Exceptionally long names keep the same font on continuation sheets.
  const pages=[[]];
  let used=0;
  for(const day of planned){
    if(used+day.minHeight>bottom-top){pages.push([]);used=0;}
    pages.at(-1).push(day);used+=day.minHeight;
  }
  for(const [index,group] of pages.entries()){
    page=doc.addPage(PageSizes[paper]);
    rect(margin,14,inner,49,ink);
    rect(margin,63,inner,2,gold);
    page.drawImage(crest,{x:margin+9,y:height-56,width:35,height:35});
    text('1º GBM  /  ESCALA DE SOBREAVISOS',margin+53,24,12.3,'ffffff',bold);
    text(label,margin+53,42,10.3,'e9d6ad',bold);
    text('GRD',width-margin-12,33,11.5,'ffffff',bold,'right');
    rect(margin,70,inner,14,draft?'fff0ce':'eaf2f5');
    const status=dirty?'RASCUNHO • ALTERAÇÕES NÃO SALVAS'+(projection?' • PROJEÇÃO DO MAPA DAS ALAS':''):
      projection?'RASCUNHO • PROJEÇÃO DO MAPA DAS ALAS':'REGISTROS SALVOS';
    text(status,margin+6,74,7.4,draft?'795514':'426372',bold);
    text('2ª FOLGA',width-margin-6,74,7.3,muted,bold,'right');
    const totals=t.assigned+(t.assigned===1?' preenchida':' preenchidas')+'   •   '+
      t.vacant+(t.vacant===1?' vaga pendente':' vagas pendentes')+'   •   '+t.omitted+' sem previsão';
    text(totals,margin+1,89,8,ink,bold);
    if(warning){
      rect(margin,100,inner,13,'fff1e6');
      text(t.review?'Confira a disponibilidade dos militares sinalizados na escala.':'Há avisos de Sobreavisos para conferir na Central.',margin+5,103,7.4,'8a4b24',bold);
    }
    let x=margin;
    for(const [i,title] of ['DIA','ALA','CHEFE','AUXILIAR','CONDUTOR'].entries()){
      const w=columns[i];
      rect(x,top-21,w,21,'294d63','5c7786');
      center(title,x+w/2,top-(i===1?18:14.3),7.7,'ffffff');
      if(i===1)center('2ª FOLGA',x+w/2,top-9,6.1,'d9e6eb');
      x+=w;
    }
    const free=bottom-top-group.reduce((sum,d)=>sum+d.minHeight,0);
    const extra=Math.min(8,free/group.length);
    let y=top;
    for(const day of group){
      const [tone,pale,head]=palette[day.wing-1],h=day.minHeight+extra;
      const mid=y+h/2;
      rect(margin,y,dayW,h,[0,6].includes(day.weekday)?'e5edf3':'f3f6f8',line);
      center(day.day,margin+dayW/2,mid-8.2,9,ink);
      center(weekdays[day.weekday],margin+dayW/2,mid+2,6.1,muted,normal);
      rect(margin+dayW,y,wingW,h,head,line);
      center(wings[day.wing-1],margin+dayW+wingW/2,mid-3.4,7.9,tone);
      x=margin+dayW+wingW;
      for(const cell of day.cells){
        if(cell.state==='assigned'){
          rect(x,y,cellW,h,pale,line);
          rect(x+.2,y+.2,1.65,h-.4,tone);
          const start=mid-cell.block/2+.4;
          cell.lines.forEach((v,i)=>text(v,x+6,start+i*(cell.size+1),cell.size,tone,bold));
          if(cell.rg)text('RG '+cell.rg,x+6,start+cell.nameHeight+.6,6.6,muted);
          if(cell.review)text('CONFERIR',x+cellW-6,start+cell.nameHeight+.6,6.5,'935014',bold,'right');
        }else{
          const skip=cell.state==='omitted';
          rect(x,y,cellW,h,skip?'edf0f3':'fff8e6',line);
          center(skip?'SEM PREVISÃO':'VAGO',x+cellW/2,mid-3.3,7.7,skip?'617382':'8b6a22');
        }
        x+=cellW;
      }
      y+=h;
    }
    const foot=y+6;
    text('VAGO aguarda definição. SEM PREVISÃO indica função dispensada na data.',margin,foot+2,6.8,muted);
    palette.forEach(([tone,,bg],i)=>{
      const left=width-margin-42*(4-i);
      rect(left,foot,40,11,bg);
      center(wings[i],left+20,foot+2.8,6.4,tone);
    });
    rect(margin,foot+16,inner,18,draft?'fff0ce':'e8eef2');
    text(dirty?'RASCUNHO  •  Salve a distribuição antes de utilizá-la como escala definitiva.':
      projection?'RASCUNHO  •  A projeção mensal ainda depende de aprovação.':
      'ESCALA MENSAL  •  Confirme eventuais alterações com a administração.',margin+6,foot+22,7,ink);
    text((index+1)+' / '+pages.length,width-margin-6,foot+22,7,muted,bold,'right');
    if(paper==='A3')page.scaleContent(page.getWidth()/width,page.getHeight()/height);
  }
  return doc.save();
}

export function downloadPdf(bytes,filename){
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const link=document.createElement('a');
  link.href=url;link.download=filename;
  document.body.append(link);
  try{link.click();}
  finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
}
