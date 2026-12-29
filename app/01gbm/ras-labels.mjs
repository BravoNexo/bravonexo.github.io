// Mesmos desenhos do Controle de RAS v1.3.2. O SVG é local, sem conteúdo do cadastro.
const ambulance = [
  ['rect',{x:25.5,y:4,width:5.8,height:3.4,rx:1.2,fill:'#ef4534'}],
  ['path',{d:'M2 20V5q0-1.5 1.5-1.5h18Q23 3.5 23 5v2h8l4.5 6.5 2.5 1V20Z',fill:'#fcffff',stroke:'#557389','stroke-width':1.3,'stroke-linejoin':'round'}],
  ['path',{d:'M2 16h36v3H2Z',fill:'#00889c'}],
  ['path',{d:'M25 9h5l3 4.5h-8Z',fill:'#9cdeef',stroke:'#314e67','stroke-width':.9}],
  ['path',{d:'M12.5 5.6v9.4m-4.1-7.1 8.2 4.8m-8.2 0 8.2-4.8',stroke:'#1166ad','stroke-width':2.55}],
  ['rect',{x:35,y:16,width:3.5,height:2.3,rx:.6,fill:'#ffcb6a'}]
];
const fireEngine = [
  ['path',{d:'M5 7V3h17v4M9 3v4m4-4v4m4-4v4',fill:'none',stroke:'#516b81','stroke-width':1.5}],
  ['rect',{x:3,y:1.4,width:21,height:1.7,rx:.8,fill:'#62798c'}],
  ['rect',{x:26,y:2.5,width:6,height:4,rx:1.5,fill:'#f13f32'}],
  ['path',{d:'M2 20V8q0-1 1-1h20v13Zm22 0V6h8q1 0 2 2l4 6v6Z',fill:'#cb342c',stroke:'#9c2821'}],
  ['path',{d:'M26 8h5.5l3.6 5H26Z',fill:'#d6f2ff',stroke:'#203950','stroke-width':.9}],
  ['path',{d:'M4 9h8v8H4zm10 0h7v8h-7z',fill:'#edf2f5'}],
  ['path',{d:'M5 11h6m-6 2h6m-6 2h6m4-4h5m-5 2h5m-5 2h5',stroke:'#9cacba','stroke-width':1}],
  ['path',{d:'M25 15.6h12',stroke:'#ffdc65','stroke-width':2}],
  ['rect',{x:35,y:17.5,width:4.2,height:2.6,rx:.8,fill:'#ffe19a'}]
];

function shape(tag, attributes) {
  const el = document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [name,value] of Object.entries(attributes)) el.setAttribute(name,value);
  return el;
}

export function vehicleIcon(code) {
  const icon = shape('svg',{viewBox:'0 0 40 26','aria-hidden':'true',focusable:'false'});
  const body = code==='ASE' ? ambulance : fireEngine;
  for (const [tag,attrs] of body) icon.append(shape(tag,attrs));
  icon.append(shape('path',{d:'M4 20h32',stroke:'#243649','stroke-width':2.6}));
  for (const cx of [9,31]) {
    icon.append(shape('circle',{cx,cy:21,r:4.25,fill:'#21354a',stroke:'#ecf1f5','stroke-width':.75}),
      shape('circle',{cx,cy:21,r:1.65,fill:'#dce5eb'}));
  }
  return icon;
}

const text = value => String(value ?? '').trim();
const key = value => text(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .toUpperCase().replace(/\s+/g,' ');

function tag(kind, value) {
  const el = document.createElement('span');
  el.className = 'ras-op-tag ras-op-'+kind;
  el.textContent = value;
  return el;
}

export function rasUnit(origin) {
  // A unidade indica o local de serviço, mesmo quando outra unidade cedeu a cota.
  const unit = key(origin).replace(/\s/g,'');
  const unitStyle = /^0?1[º°O]?GBM$/.test(unit) ? 'gbm' : unit==='DBM1/1' ? 'dbm' : 'neutral';
  return tag(unitStyle,text(origin)||'RAS');
}

export function rasLabels({origin,location,role}) {
  const job = key(role);
  const jobStyle = job==='GUARNICAO' ? 'crew' : job==='CONDUTOR' ? 'driver' : 'neutral';
  const jobLabel = jobStyle==='crew' ? 'Guarnição' : jobStyle==='driver' ? 'Condutor' : text(role)||'Função a definir';
  const vehicle = document.createElement('span');
  vehicle.className = 'ras-op-vehicle';
  const code = /^(ABT|ABS|ASE)(?:[\s./–—-]*\d+)?$/.exec(key(location))?.[1];
  if (code) {
    vehicle.className += ' ras-op-with-icon';
    vehicle.append(vehicleIcon(code));
  }
  vehicle.append(text(location)||'Local a definir');
  const line = document.createElement('div');
  line.className = 'ras-op-key';
  line.append(rasUnit(origin),vehicle,tag(jobStyle,jobLabel));
  return line;
}
