// Daily workspace v1. The browser and the pilot service serialize the same
// Central assignments. This module has no session, storage or network access.
// Authority, freshness and write permissions are checked separately on the server.
const clone = value => JSON.parse(JSON.stringify(value));
const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const records = source => Array.isArray(source) ? source : source?.records || [];
const occupied = item => Boolean(item?.militar && item.situacao === 'DISPONÍVEL');
const assert = (valid, message) => { if (!valid) throw new Error(message); };
const activeRas = row => ['scheduled','completed'].includes(row.situationKey);
const fromDbm = row => /^DBM0?1\/0?1$/.test(String(row.serviceUnit).toUpperCase().replace(/[\s.]/g,''));

function rgOf(value) {
  const digits = String(value === null || value === undefined ? '' : value).replace(/\D/g, '');
  return digits.replace(/^0+(?=\d)/, '');
}

export function personRg(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const direct = rgOf(value.rg || value.RG || value.militaryRg || value.militarRg);
    if (/^\d{3,12}$/.test(direct)) return direct;
  }
  if (typeof value !== 'string') return '';
  const labelled = value.match(/\bRG\b\s*[:.-]?\s*([0-9.\-]{3,15})/i);
  if (labelled) return rgOf(labelled[1]);
  const registration = value.match(/\s-\s*[^/\s]*\/([0-9]{3,12})\s*$/);
  if (registration) return rgOf(registration[1]);
  const suffixed = value.match(/\s-\s*([0-9]{3,12})\s*$/);
  if (suffixed) return rgOf(suffixed[1]);
  const plain = value.match(/^\s*([0-9.\-]{3,15})\s*$/);
  return plain ? rgOf(plain[1]) : '';
}

function requestKeyOf(record) {
  return String(record && (record.requestKey || ('row-' + (record.sourceRow || 'unknown'))) || '');
}

const SCALE_OCCUPANT_FIELDS = ['militar', 'rg', 'situacao', 'motivo', 'permutaTag', 'permutaRequestKey', 'isRas', 'rasInjected', 'rasRecordId', 'rasSituationKey', 'rasStatus', 'rasHours', 'rasChance', 'isExpediente24h', 'expediente24hInjected', 'expediente24hSector', 'expediente24hSelected', 'expediente24hDate', 'expediente24hReason', 'isExtraService', 'extraServiceDate', 'extraServiceIds', 'extraServiceReason', 'extraServiceOriginObm', 'origem', 'vacancyEntry', 'manualExternal', 'manualExtra', 'manualOverride', 'manualWarnings'];

function readOccupant(item) {
  const occupant = {};
  SCALE_OCCUPANT_FIELDS.forEach(function(field) {
    occupant[field] = item ? item[field] : undefined;
    if (['manualWarnings','extraServiceIds'].includes(field) && Array.isArray(occupant[field])) occupant[field] = occupant[field].slice();
  });
  return occupant;
}

function writeOccupant(slot, occupant) {
  if (!slot) return;
  SCALE_OCCUPANT_FIELDS.forEach(function(field) {
    const value = occupant ? occupant[field] : undefined;
    if (value === undefined || value === null) delete slot[field];
    else slot[field] = ['manualWarnings','extraServiceIds'].includes(field) && Array.isArray(value) ? value.slice() : value;
  });
}

function vacate(slot) {
  writeOccupant(slot, {
    militar: '',
    rg: '',
    situacao: 'VAGO',
    motivo: ''
  });
}

function secondary(item) {
  return Boolean(item && item.secundaria);
}

const guardDestinations = ['C9','C10','C11','C12','C13','L9','L10','L11','L12','L13','U9','U10','U11','U12','U13','AD9','AD10','AD11','AD12','AD13'];
const driverDestinations = ['I15','I18','I21','I25','I29','I31'];
function guardSlot(item) {
  return Boolean(item && guardDestinations.indexOf(item.destino) !== -1);
}

function visible(item) {
  return !guardSlot(item) || item.guardaAtiva === true;
}

function scaleInlinePermutaSuffix_(person, tag) {
  const name = String(person || '');
  const match = name.match(/(?:\s*\(P\d+\))+\s*$/i);
  if (!match) return name;
  const labels = Array.from(match[0].matchAll(/\((P\d+)\)/gi), function(label) { return label[1]; });
  const expected = String(tag || labels[0]).toUpperCase();
  if (labels.some(function(label) { return label.toUpperCase() !== expected; })) return name;
  if (tag) return name.slice(0, match.index).trimEnd();
  return labels.length > 1 ? name.slice(0, match.index).trimEnd() + ' (' + labels[0] + ')' : name;
}

function scaleAssignmentMilitary_(item, rg) {
  const marker = item.permutaTag ? String(item.permutaTag).replace(/[()]/g, '') : '';
  const current = item.militar || '';
  const knownSupport = (item.manualOverride === true || item.vacancyEntry === true) && /^\d{3,12}$/.test(rg) && !item.manualExternal;
  const name = knownSupport ? scaleInlinePermutaSuffix_(current, marker) : current;
  return name + (marker ? ' (' + marker + ')' : '');
}

function vacancyPriority(item) {
  if (!item || !/^[A-Z]{1,3}[1-9][0-9]{0,2}$/.test(String(item.destino || '').trim().toUpperCase())) return '';
  const status = String(item.situacao || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
  const person = String(item.militar || '').trim();
  if (item.state === 'not_required' || status === 'SEM PREVISAO' || status === 'NAO PREVISTO' || status === 'AFASTADO' || /^SEM PREVIS[ÃA]O$/i.test(person)) return '';
  if (person && status !== 'VAGO' && !/^VAGO$/i.test(person)) return '';
  const optional = ['U19', 'I23', 'U23', 'I27', 'U27', 'I16', 'U16', 'U29', 'U31'];
  return optional.indexOf(String(item.destino).trim().toUpperCase()) === -1 ? 'required' : 'optional';
}

function parseScaleFunction(functionName) {
  const text = String(functionName || 'FUNÇÃO NÃO INFORMADA').trim();
  const parts = text.split(/\s*\/\s*/);
  const group = parts.shift() || text;
  const role = parts.join(' / ') || group;
  const normalized = normalize(group).trim();
  if (normalized === 'adjunto' || normalized.indexOf('comando') === 0 || /^(of\.?\s*de\s*dia|oficial\s+medico)/.test(normalized)) {
    return { section: 'command', vehicle: group, role: role };
  }
  if (/cmt.*guarda/.test(normalized)) {
    return { section: 'guardCommand', vehicle: 'CMT DA GUARDA', role: role };
  }
  if (normalized.indexOf('seguranca') >= 0) {
    const quarter = parts.length && /([1-4])\s*(?:º|°|o)?\s*qt/i.test(parts[0]) ? parts[0] : '';
    return {
      section: 'security',
      vehicle: quarter || 'Postos de segurança',
      role: quarter ? (parts.slice(1).join(' / ') || 'Militar') : role
    };
  }
  if (/^(ar|ase|abs|abt|at|aem)(?:\s*-?\s*\d+|$)/i.test(group)) {
    return { section: 'operational', vehicle: group, role: role };
  }
  if (normalized === 'grd' || normalized.indexOf('grd ') === 0) {
    return { section: 'grd', vehicle: 'Guarnição de Reforço Diário', role: role };
  }
  if (normalized.indexOf('comunicacao') === 0 || normalized.indexOf('controle operacional') >= 0 || normalized.indexOf('subsecao') >= 0 || normalized === 'ssco') {
    return { section: 'control', vehicle: 'Operadores', role: role };
  }
  if (normalized.indexOf('servico interno') >= 0 || normalized.indexOf('permanencia') >= 0 || normalized.indexOf('toque fogo') >= 0 || normalized.indexOf('conservacao') >= 0 || normalized.indexOf('motoristas') >= 0 || normalized.indexOf('serv. gerais') >= 0) {
    return { section: 'internal', vehicle: group, role: role };
  }
  return { section: 'other', vehicle: group, role: role };
}

function officerRg(value) {
  const match = String(value || '').match(/(?:RG\s*)?([0-9]{4,12})\s*$/i);
  return match ? match[1] : '';
}

function onCallDestination(item) {
  const destination=String(item && item.destino || '').toUpperCase();
  if(['Z3','Z4','Z5','AE21','AE22','AE23'].indexOf(destination)!==-1)return destination;
  const label=normalize(item && (item.funcao||item.role)).replace(/\s+/g,' ').trim();
  if(!/sobre[\s-]*aviso/.test(label))return '';
  if(/grd/.test(label))return /chefe/.test(label)?'AE21':/aux/.test(label)?'AE22':/cond/.test(label)?'AE23':'';
  if(/oficial medico|of\.? medico/.test(label))return 'Z4';
  if(/oficial de dia|of\.? de dia/.test(label))return 'Z3';
  if(/adjunto/.test(label))return 'Z5';
  return '';
}


function authorizedPermutas({dateIso, sources}) {
  return sources.permutas.filter(row => row?.statusKey === 'authorized' &&
    row.participantsEligible === true && !row.hasFormerParticipant &&
    (!row.serviceIso || row.serviceIso === dateIso))
    .sort((a,b) => Number(a.sourceRow || 999999) - Number(b.sourceRow || 999999)
      || Number(a.createdSort || 0) - Number(b.createdSort || 0)
      || requestKeyOf(a).localeCompare(requestKeyOf(b)));
}

// A decision belongs to Central, not to the local undo stack. Update the
// operational rows only, without applying an authorized swap or rebuilding
// the draft. The administrative review contains additional private fields.
const swapFields = ['requestId','requestKey','sourceRow','serviceDate','serviceIso','militaryIn','rgIn','qbmpIn',
  'militaryOut','rgOut','qbmpOut','status','statusKey','statusLabel','hasFormerParticipant','participantsEligible',
  'hasExternalParticipant','eligibilityReason','scaleMilitaryIn','decisionRevision'];
export function syncDailyPermutas(state, response) {
  const day = state?.dateIso;
  assert(state?.version === 1 && state.preview?.data === day && Array.isArray(state.sources?.permutas) &&
    /^\d{4}-\d{2}-\d{2}$/.test(day) && response?.dateIso === day && response.period === 'day' &&
    response.ok !== false && Array.isArray(response.records), 'A consulta de permutas não corresponde ao dia da escala.');
  const seen = new Set();
  const permutas = response.records.map(row => {
    const invalid = 'A lista de permutas do dia está incompleta ou divergente.';
    assert(row?.serviceIso === day && row.hasFormerParticipant === false && typeof row.participantsEligible === 'boolean' &&
      [row.rgIn,row.rgOut].every(rg => typeof rg === 'string' && /^[1-9]\d{2,11}$/.test(rg)) &&
      typeof row.requestKey === 'string' && /^[a-f0-9]{24}$/.test(row.requestKey) &&
      Number.isSafeInteger(row.sourceRow) && row.sourceRow >= 2 && !seen.has(row.sourceRow) &&
      (!Object.hasOwn(row,'decisionRevision') || typeof row.decisionRevision === 'string' && /^[a-f0-9]{64}$/.test(row.decisionRevision)) &&
      typeof row.statusKey === 'string' && row.statusKey,invalid);
    seen.add(row.sourceRow);
    const result = {};
    for (const field of swapFields) {
      if (!Object.hasOwn(row,field)) continue;
      assert(['string','boolean','number'].includes(typeof row[field]),invalid);
      result[field] = row[field];
    }
    return result;
  });
  return {...state,sources:{...state.sources,permutas}};
}

// The editor in Central checks rules, applicable and revision together on
// reopening a draft. Keep only the day's rows, in official order. The complete
// schedule and any operation receipts belong to the notes dialog alone.
export function syncDailyNotes(state, snapshot) {
  const {dateIso,preview}=state;
  const error='As observações não correspondem à data e à ala desta escala. Confira a programação.';
  assert(state.version===1 && preview?.data===dateIso && snapshot?.ok===true && snapshot.dateIso===dateIso &&
    [1,2,3,4].includes(Number(preview.ala)) && Number(preview.ala)===snapshot.wing &&
    typeof snapshot.revision==='string' && snapshot.revision && /^[a-f0-9]{64}$/.test(snapshot.fingerprint) &&
    Array.isArray(snapshot.rules) && Array.isArray(snapshot.applicable),error);
  const ids=new Set();
  const applicable=snapshot.applicable.map(row=>{
    assert(typeof row?.id==='string' && row.id && !ids.has(row.id) && row.active===true &&
      typeof row.text==='string' && row.text.trim() && (row.mode!=='date'||row.date===dateIso),error);
    ids.add(row.id);
    const {id,text,active,mode,wings,weekdays,date,startDate,endDate}=row;
    return {id,text,active,mode,wings:[...wings],weekdays:[...weekdays],date,startDate,endDate,
      ...(row.automatic===true?{automatic:true,editable:false,origin:'expediente24h'}:{})};
  });
  const {wing,revision,fingerprint,maxRules,legacy,manualLegacy}=snapshot;
  const observations=clone({ok:true,dateIso,wing,revision,fingerprint,maxRules,legacy,manualLegacy,applicable,
    rules:applicable.filter(row=>!row.automatic),automatic:applicable.filter(row=>row.automatic)});
  return {...state,preview:{...preview,observations}};
}

function dayPreview(dateIso, source) {
  const preview=clone(source);
  return preview.observations?.rules ?
    syncDailyNotes({version:1,dateIso,preview},preview.observations).preview : preview;
}

function sourceBundle(dateIso,{preview,ras,permutas,officers}) {
  assert(/^\d{4}-\d{2}-\d{2}$/.test(dateIso) && preview?.data === dateIso &&
    Array.isArray(preview.funcoes) && preview.funcoes.length && Array.isArray(preview.disponiveis),
    'A prévia não corresponde à data da escala. Atualize antes de continuar.');
  const targets = preview.funcoes.map(slot=>slot.destino).filter(Boolean);
  assert(new Set(targets).size === targets.length, 'A prévia contém funções repetidas. Atualize a escala.');
  for (const item of [preview.expediente24h,preview.extraServices,preview.observations,ras,permutas,officers]) {
    assert(item?.ok !== false && (!item?.dateIso || item.dateIso === dateIso), 'A consulta não corresponde ao dia da escala.');
  }
  assert(!preview.guarda?.data || preview.guarda.data === dateIso,'A configuração da Guarda é de outra data.');
  assert(records(ras).every(row=>row && (!row.dateIso || row.dateIso === dateIso)) &&
    records(permutas).every(row=>row && (!row.serviceIso || row.serviceIso === dateIso)),
    'Confira as datas dos RAS e das permutas antes de continuar.');
  return clone({ras:records(ras),permutas:records(permutas),serviceOfficers:officers || null});
}

export function makeDailyState(dateIso, data) {
  const sources = sourceBundle(dateIso,data);
  const preview = dayPreview(dateIso,data.preview);
  const draft = {funcoes:preview.funcoes,disponiveis:preview.disponiveis,
    guardSuggestion:preview.guarda ? clone(preview.guarda) : null,appliedPermutaKeys:{},orderDirty:false};
  const state = {version:1,dateIso,preview,draft,initialDraft:null,sources,ui:{availableSearch:''}};
  const transaction = editor(state);
  transaction.syncSources();
  const ready = transaction.finish();
  ready.initialDraft = clone(ready.draft);
  return ready;
}

// Reconcile same-day sources without replacing manual placements with a new
// automatic distribution. Fresh conflicts remain visible until explicitly fixed.
export function refreshDaily(state, data) {
  const sources = sourceBundle(state.dateIso,data);
  const preview = dayPreview(state.dateIso,data.preview);
  assert(String(preview.ala) === String(state.preview.ala), 'A ala do dia mudou. Confira o rascunho antes de continuar.');
  const draft = clone(state.draft);
  const assigned = new Set(draft.funcoes.filter(occupied).map(row=>rgOf(row.rg)));
  const outgoing = new Set(authorizedPermutas({dateIso:state.dateIso,sources})
    .filter(row=>draft.appliedPermutaKeys[requestKeyOf(row)]).map(row=>rgOf(row.rgOut)));
  const available = new Map();
  for (const row of [...preview.disponiveis,...preview.funcoes.filter(s=>!s.secundaria && !s.automatico)]) {
    const rg = rgOf(row.rg);
    if (!rg || !occupied(row) || assigned.has(rg) || outgoing.has(rg)) continue;
    available.set(rg,{...readOccupant(row),ordem:row.ordem ?? 9999});
  }
  for (const row of draft.disponiveis) {
    const rg = rgOf(row.rg);
    if (rg && !assigned.has(rg) && !outgoing.has(rg) && (row.manualExtra || row.manualOverride ||
      row.permutaRequestKey || row.manualExternal && !row.isExtraService)) available.set(rg,row);
  }
  draft.disponiveis = [...available.values()];
  const transaction = editor({...state,sources,preview,draft});
  transaction.syncSources();
  return transaction.finish();
}

function scaleManualSyncAutomaticSlots_(payload,officers) {
  const previous=payload.funcoes||[],oncall=associateScaleOfficerOnCalls(payload.sobreaviso||[],officers);
  const definitions=[{destino:'Z3',funcao:'SOBREAVISO • OFICIAL DE DIA'},
    {destino:'Z4',funcao:'SOBREAVISO • OFICIAL MÉDICO'},{destino:'Z5',funcao:'SOBREAVISO • ADJUNTO'},
    {destino:'AE21',funcao:'SOBREAVISO GRD / CHEFE'},{destino:'AE22',funcao:'SOBREAVISO GRD / AUXILIAR'},
    {destino:'AE23',funcao:'SOBREAVISO GRD / CONDUTOR'}];
  const main=associateScaleServiceOfficers(previous.filter(item=>!onCallDestination(item)),officers);
  [{destino:'U15',source:'I3',prefix:'AR',role:'OF. DE DIA'},{destino:'U18',source:'I4',prefix:'ASE',role:'OF. MÉDICO'}].forEach(function(alias){
    const existing=previous.find(item=>item && item.destino===alias.destino);
    if(existing && existing.manualOverride===true)return;
    const source=main.find(item=>item && item.destino===alias.source),vehicleSlot=main.find(item=>new RegExp('^'+alias.prefix+'(?:\\s*-|\\s*/|$)','i').test(String(item && item.funcao || '')));
    const vehicle=vehicleSlot?String(vehicleSlot.funcao).split('/')[0].trim():alias.prefix;
    const item=Object.assign({},source?readOccupant(source):{militar:'',rg:'',situacao:'VAGO',motivo:''},{destino:alias.destino,funcao:vehicle+' / '+alias.role,role:alias.role,secundaria:true,opcional:true,automatico:true,oficialAssociado:true,manualDailySlot:true});
    delete item.manualOverride;
    const index=main.findIndex(entry=>entry && entry.destino===alias.destino);
    if(index<0)main.push(item);else main[index]=item;
  });
  definitions.forEach(function(definition){
    const existing=previous.find(item=>item && item.destino===definition.destino);
    if(existing && existing.manualOverride===true){main.push(existing);return;}
    const source=oncall.find(item=>onCallDestination(item)===definition.destino),militar=source && source.militar || '';
    main.push(Object.assign({},definition,{role:definition.funcao,militar:militar,rg:source && source.rg || officerRg(militar),situacao:militar?'DISPONÍVEL':'VAGO',motivo:'',opcional:true,secundaria:true,automatico:true,manualDailySlot:true}));
  });
  payload.funcoes=main;
  return main.filter(item=>!onCallDestination(item));
}

function associateScaleGrdAutomatic(functions) {
  const items = Array.isArray(functions) ? functions : [];
  const occupantFields = [
    'militar', 'rg', 'situacao', 'motivo', 'permutaTag', 'permutaRequestKey',
    'isRas', 'rasInjected', 'rasRecordId', 'rasSituationKey', 'rasStatus', 'rasHours', 'rasChance',
    'isExpediente24h', 'expediente24hInjected', 'expediente24hSector', 'expediente24hSelected',
    'expediente24hDate', 'expediente24hReason', 'isExtraService', 'extraServiceDate', 'extraServiceIds', 'extraServiceReason', 'extraServiceOriginObm', 'origem'
  ];
  function normalized(value) {
    return String(value === undefined || value === null ? '' : value).normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  }
  function aliasKind(item) {
    const name = normalized(item && item.funcao);
    const match = name.match(/^GRD\s*\/\s*(LIDER|CONDUTOR)$/);
    const role = match ? match[1] : (name === 'GRD' ? normalized(item && item.role) : '');
    return role === 'LIDER' ? 'leader' : (role === 'CONDUTOR' ? 'driver' : '');
  }
  const officer = items.find(function(item) {
    return item && !item.grdAutomatico && /^(?:OF\.?\s+DE\s+DIA|OFICIAL\s+DE\s+DIA)(?:$|\s|\/)/.test(normalized(item.funcao));
  });
  const driver = items.find(function(item) {
    return item && !item.grdAutomatico && normalized(item.destino).replace(/\$/g, '') === 'I15';
  });
  function makeAlias(source, role, label) {
    const result = {
      destino: role === 'LÍDER' ? 'AE15' : 'AE19',
      manualDailySlot: true,
      funcao: 'GRD / ' + role,
      role: role,
      militar: '',
      rg: '',
      situacao: 'VAGO',
      motivo: '',
      secundaria: true,
      grdAutomatico: true,
      automatico: true,
      grdAutomaticoFonte: 'Automático • ' + label
    };
    const status = normalized(source && source.situacao);
    if (source && status === 'AFASTADO') {
      result.motivo = label + ' afastado' + (source.motivo ? ': ' + String(source.motivo) : '') + '. Defina um substituto na função de origem.';
      return result;
    }
    if (!source) {
      result.motivo = 'Função de origem não localizada: ' + label + '.';
      return result;
    }
    if (!normalized(source.militar) || status === 'VAGO' || normalized(source.militar) === 'VAGO') {
      result.motivo = label + ' ainda não definido. Preencha a função de origem.';
      return result;
    }
    occupantFields.forEach(function(field) {
      if (Object.prototype.hasOwnProperty.call(source, field) && source[field] !== undefined && source[field] !== null) {
        result[field] = source[field];
      }
    });
    if (!normalized(source.situacao)) result.situacao = 'DISPONÍVEL';
    return result;
  }
  const aliases = {
    leader: makeAlias(officer, 'LÍDER', 'Oficial de Dia'),
    driver: makeAlias(driver, 'CONDUTOR', 'Condutor do AR')
  };
  const inserted = { leader: false, driver: false };
  const result = [];
  items.forEach(function(item) {
    const kind = aliasKind(item);
    if (!kind) { result.push(item); return; }
    if (!inserted[kind]) { result.push(item.manualOverride === true ? item : aliases[kind]); inserted[kind] = true; }
  });
  ['leader', 'driver'].forEach(function(kind) {
    if (!inserted[kind]) result.push(aliases[kind]);
  });
  return result;
}

function associateScaleServiceOfficers(functions, serviceOfficers) {
  const official = serviceOfficers && serviceOfficers.officialDay;
  const medical = serviceOfficers && serviceOfficers.medical;
  const associated = (functions || []).map(function(item) {
    if (item && item.manualOverride === true) return item;
    const functionName = normalize(item && item.funcao).replace(/\s+/g, ' ').trim();
    let assigned = '';
    if (/^(?:of\.?\s*de\s*dia|oficial\s+de\s+dia)\b/.test(functionName)) {
      assigned = official && official.scheduled;
    } else if (/^(?:of\.?\s*medico|oficial\s+medico)\b/.test(functionName)) {
      assigned = medical && medical.medical;
    }
    if (!assigned) return item;
    return Object.assign({}, item, {
      militar: assigned,
      rg: officerRg(assigned),
      situacao: 'DISPONÍVEL',
      motivo: '',
      oficialAssociado: true
    });
  });
  const hasOfficialDay = associated.some(function(item) {
    return /^(?:of\.?\s*de\s*dia|oficial\s+de\s+dia)\b/.test(normalize(item && item.funcao).replace(/\s+/g, ' ').trim());
  });
  const hasMedicalOfficer = associated.some(function(item) {
    return /^(?:of\.?\s*medico|oficial\s+medico)\b/.test(normalize(item && item.funcao).replace(/\s+/g, ' ').trim());
  });
  const commandRows = [];
  if (!hasOfficialDay) {
    commandRows.push({
      destino: 'I3',
      automatico: true,
      manualDailySlot: true,
      funcao: 'OF. DE DIA',
      militar: official && official.scheduled || '',
      rg: officerRg(official && official.scheduled),
      situacao: official && official.scheduled ? 'DISPONÍVEL' : 'VAGO',
      motivo: '',
      oficialAssociado: true
    });
  }
  if (!hasMedicalOfficer) {
    commandRows.push({
      destino: 'I4',
      automatico: true,
      manualDailySlot: true,
      funcao: 'OFICIAL MÉDICO',
      militar: medical && medical.medical || '',
      rg: officerRg(medical && medical.medical),
      situacao: medical && medical.medical ? 'DISPONÍVEL' : 'VAGO',
      motivo: '',
      oficialAssociado: true
    });
  }
  return associateScaleGrdAutomatic(commandRows.concat(associated));
}

function associateScaleOfficerOnCalls(oncall, serviceOfficers) {
  const result = [];
  const regularOnCalls = (oncall || []).slice();
  const official = serviceOfficers && serviceOfficers.officialDay;
  const medical = serviceOfficers && serviceOfficers.medical;
  [
    { funcao: 'SOBREAVISO • OFICIAL DE DIA', militar: official && official.onCall },
    { funcao: 'SOBREAVISO • OFICIAL MÉDICO', militar: medical && medical.onCall }
  ].forEach(function(item) {
    if (!item.militar) return;
    result.push(item);
  });
  regularOnCalls.forEach(function(item) {
    const duplicate = result.some(function(current) {
      return normalize(current && current.funcao) === normalize(item && item.funcao) && normalize(current && current.militar) === normalize(item && item.militar);
    });
    if (!duplicate) result.push(item);
  });
  return result;
}

function scaleTargetsOnlyManualGrd(functions, targetIndexes) {
  return Array.isArray(targetIndexes) && targetIndexes.length > 0 && targetIndexes.every(function(index) {
    return ['AE16', 'AE17', 'AE18'].indexOf(String(functions[index] && functions[index].destino || '').toUpperCase()) !== -1;
  });
}

function reconcileScalePermutaCopies_(functions, plan) {
  const label = String(plan && plan.label || '').replace(/[()]/g, '').trim().toUpperCase();
  const canonicalMilitary = String(
    plan && plan.record && (plan.record.scaleMilitaryIn || plan.record.militaryIn) ||
    (plan && plan.record && plan.record.rgIn ? 'RG ' + plan.record.rgIn : '')
  ).replace(/(?:\s*\(P\d+\)\s*)+$/i, '').trim();
  if (!label || !canonicalMilitary || !plan || !plan.inKey) return;

  function baseName(value) {
    return String(value || '')
      .replace(/(?:\s*\(P\d+\)\s*)+$/i, '')
      .replace(/\s+-\s+(?:\d+\s*\/\s*)?\d+\s*$/, '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase().replace(/\s+/g, ' ').trim();
  }
  const incomingBaseName = baseName(
    plan.record.militaryIn || plan.record.scaleMilitaryIn || canonicalMilitary
  );

  (functions || []).forEach(function(target) {
    if (!target || !target.militar || target.situacao === 'AFASTADO') return;
    const targetRg = rgOf(target.rg);
    const explicitLabel = String(target.permutaTag || '').replace(/[()]/g, '').trim().toUpperCase();
    const legacyMatch = String(target.militar || '').match(/\((P\d+)\)\s*$/i);
    const legacyLabel = legacyMatch ? legacyMatch[1].toUpperCase() : '';
    const targetRequestKey = String(target.permutaRequestKey || '').trim();
    const sameRequest = Boolean(targetRequestKey) && targetRequestKey === String(plan.requestKey || '').trim();
    const sameIncoming = targetRg === plan.inKey && (!targetRequestKey || sameRequest);
    const sameLegacyPerson = !targetRequestKey &&
      (explicitLabel === label || legacyLabel === label) &&
      Boolean(incomingBaseName) && baseName(target.militar) === incomingBaseName;
    const legacyCopy = !targetRg && (sameRequest || sameLegacyPerson);
    if (!sameIncoming && !legacyCopy) return;

    target.militar = canonicalMilitary;
    target.rg = plan.record.rgIn;
    target.permutaTag = plan.label;
    target.permutaRequestKey = plan.requestKey;
  });
}

function scaleCededPermutaRecordCurrent_(record, dateIso) {
  return record.statusKey === 'authorized' && record.serviceIso === dateIso && record.participantsEligible === true &&
    record.hasFormerParticipant !== true && record.hasExternalParticipant !== true &&
    typeof record.requestKey === 'string' && Boolean(record.requestKey.trim()) && /^[a-f0-9]{64}$/.test(record.decisionRevision || '');
}

// One private copy per action. A rejected move, invalid guard proposal or
// incomplete batch of swaps cannot mutate the open draft or the undo history.
function editor(raw) {
  const state = clone(raw);
  const {dateIso, preview, draft, initialDraft, sources} = state;
  assert(state.version === 1 && preview?.data === dateIso && Array.isArray(draft.funcoes)
    && Array.isArray(draft.disponiveis), 'A escala não corresponde ao rascunho selecionado.');
  preview.funcoes = draft.funcoes;
  preview.disponiveis = draft.disponiveis;
  const slotAt = destino => preview.funcoes.find(slot => slot.destino === destino);
  const away = new Set((preview.afastados || []).map(personRg).filter(Boolean));
  const isAssigned = rg => preview.funcoes.some(slot => occupied(slot) && rgOf(slot.rg) === rg);
  const rasFor = rg => sources.ras.filter(row=>activeRas(row) && rgOf(row.rg) === rg);
  const atDbm = rg => rasFor(rg).some(fromDbm);
  const syncOnCalls = () => {
    for (const row of preview.sobreaviso || []) {
      if (row && !row.destino && !row.manualOverride && normalize(row.funcao || row.role).trim() === 'adjunto da ala cega') row.destino = 'Z5';
    }
    scaleManualSyncAutomaticSlots_(preview,sources.serviceOfficers || {});
  };

  // A just-vacated position can still be referenced by its GRD or driver
  // alias. Resolve returns only after all automatic assignments have settled.
  const displaced = new Map();
  function returnIfFree(person) {
    const rg = rgOf(person?.rg);
    if (rg && occupied(person) && !displaced.has(rg)) {
      displaced.set(rg,{...readOccupant(person),ordem:person.ordem ?? 9999});
    }
  }

  function syncSources() {
    const extra = new Map(), regular = new Map(), ras = new Map();
    const enable = (row,name,flags) => {
      const rg = rgOf(row.rg);
      if (!rg || !name || isAssigned(rg) || away.has(rg) || atDbm(rg)) return;
      if (!preview.disponiveis.some(person=>rgOf(person.rg) === rg)) preview.disponiveis.push({
        militar:name,rg:row.rg,situacao:'DISPONÍVEL',ordem:row.order ?? row.ordem ?? 9999,...flags
      });
    };
    for (const row of records(preview.expediente24h)) {
      if (row.available === false || row.selected === false || row.dateIso && row.dateIso !== dateIso) continue;
      regular.set(rgOf(row.rg), row);
      enable(row,row.militar || row.displayName || row.name,{expediente24hInjected:true});
    }
    for (const row of records(preview.extraServices)) {
      if (row.available === false || row.serviceDate !== dateIso) continue;
      const rg = rgOf(row.rg);
      if (!extra.has(rg)) extra.set(rg,[]);
      extra.get(rg).push(row);
      // The server owns names and support identities. Only expose extra
      // personnel actually supplied in the preview of the selected day.
    }
    for (const row of sources.ras) {
      if (!row.scaleEligible || !activeRas(row) || !row.scaleMilitary?.trim() || row.serviceIso && row.serviceIso !== dateIso) continue;
      const rg = rgOf(row.rg);
      if (!ras.has(rg) || row.situationKey === 'completed') ras.set(rg,row);
      enable(row,row.scaleMilitary,{rasInjected:true});
    }
    for (const item of [...preview.funcoes,...preview.disponiveis]) {
      const rg = rgOf(item.rg);
      const exp = regular.get(rg), hours = ras.get(rg), extras = extra.get(rg);
      if (exp) Object.assign(item,{
        isExpediente24h:true,expediente24hDate:dateIso,expediente24hSelected:true,
        expediente24hSector:exp.sector || 'Expediente',expediente24hReason:exp.reason || '',
        origem:item.origem || 'EXPEDIENTE_24H'
      });
      else if (item.isExpediente24h) {
        for (const key of Object.keys(item)) if (key === 'isExpediente24h' || key.startsWith('expediente24h')) delete item[key];
        if (item.origem === 'EXPEDIENTE_24H') delete item.origem;
      }
      if (extras) Object.assign(item,{
        isExtraService:true,extraServiceDate:dateIso,extraServiceIds:extras.map(row=>row.id),
        extraServiceReason:[...new Set(extras.map(row=>row.reason).filter(Boolean))].join(' • '),
        extraServiceOriginObm:extras[0].originObm || extras[0].external?.originObm || '',
        origem:item.origem || 'SERVICO_EXTRA'
      });
      if (hours) {
        if ((item.isRas || item.rasInjected) && !item.permutaRequestKey && !item.permutaTag) item.militar = hours.scaleMilitary;
        Object.assign(item,{isRas:true,rasRecordId:hours.id || '',rasSituationKey:hours.situationKey,
          rasStatus:hours.situation || (hours.situationKey==='scheduled'?'Agendado':'Realizado'),
          rasHours:Number(hours.hours || 0),rasChance:hours.chance || ''});
      } else if (item.isRas) {
        for (const key of ['isRas','rasInjected','rasRecordId','rasSituationKey','rasStatus','rasHours','rasChance']) delete item[key];
      }
    }
  }

  function autoDuty(destination, fire) {
    const target = slotAt(destination);
    if (!target) return;
    const mode = fire ? 'toqueFogoDiaMode' : 'encMotoristasMode';
    if (target.manualOverride) target[mode] = 'manual';
    if (!['auto','manual'].includes(target[mode])) {
      target[mode] = !target.militar || !fire && preview.servicoInterno?.encMotoristasFormula ? 'auto' : 'manual';
    }
    if (target[mode] === 'auto') {
      const previous = readOccupant(target);
      const order = (preview.encMotoristasSeniority || []).map(rgOf);
      const candidates = (fire ? ['I29','I31'] : driverDestinations).map(slotAt).filter(occupied);
      const unknown = candidates.some(slot=>!rgOf(slot.rg) || !order.includes(rgOf(slot.rg)) || fire && slot.manualExternal)
        || fire && (new Set(order).size !== order.length || order.includes(''));
      candidates.sort((a,b)=>order.indexOf(rgOf(a.rg))-order.indexOf(rgOf(b.rg)));
      const choice = !unknown && (fire ? candidates.at(-1) : candidates[0]);
      if (choice) {
        const occupant = readOccupant(choice);
        delete occupant.manualOverride;
        if (fire) occupant.vacancyEntry = true;
        writeOccupant(target,occupant);
      } else vacate(target);
      if (fire) {
        if (choice) target.toqueFogoDiaSourceDestination = choice.destino;
        else delete target.toqueFogoDiaSourceDestination;
        preview.toqueFogoDiaWarning = unknown ? 'Confira a antiguidade dos condutores do AT e da AEM e escolha o Toque de Fogo manualmente.' : '';
        target.toqueFogoDiaReason = preview.toqueFogoDiaWarning || (choice
          ? 'Mais moderno entre os condutores do AT e da AEM.' : 'Preencha os condutores do AT ou da AEM.');
      } else {
        target.encMotoristasReason = unknown ? 'Confira a antiguidade dos condutores e escolha o encarregado manualmente.' :
          choice ? 'Condutor mais antigo entre os alocados nesta escala.' : 'Preencha os condutores para a escolha automática.';
      }
      returnIfFree(previous);
    }
    if (fire) preview.toqueFogo = {...preview.toqueFogo,dia:occupied(target) ? target.militar : ''};
  }

  function finish(changed=false) {
    if (changed) draft.orderDirty = true;
    syncOnCalls();
    autoDuty('AA36',false);
    autoDuty('I37',true);
    const night = slotAt('AA37');
    if (night?.manualOverride) preview.toqueFogo = {...preview.toqueFogo,noite:occupied(night) ? night.militar : ''};
    syncGuard();
    bindPermutas();
    preview.disponiveis.push(...displaced.values());
    const present = new Set(preview.funcoes.filter(occupied).map(item=>rgOf(item.rg)));
    preview.disponiveis = preview.disponiveis.filter(person=>{
      const rg = rgOf(person.rg);
      if (!rg || !occupied(person) || present.has(rg) || away.has(rg) || atDbm(rg)) return false;
      present.add(rg);
      return true;
    });
    if (displaced.size) preview.disponiveis.sort((a,b)=>Number(a.ordem??9999) - Number(b.ordem??9999)
      || normalize(a.militar).localeCompare(normalize(b.militar),'pt-BR'));
    draft.funcoes = preview.funcoes;
    draft.disponiveis = preview.disponiveis;
    return clone(state);
  }

  function changed() {
    if (draft.guardSuggestion) {
      Object.assign(draft.guardSuggestion,{edicaoManual:true,avisos:[],bloqueios:[],pendencias:[]});
    }
    return finish(true);
  }

  function checkedPeriods(configuration) {
    const periods = configuration && Array.isArray(configuration.periodos) ? configuration.periodos : [];
    const seen = {};
    if (periods.length < 12 || periods.length > 20) throw new Error('A configuração da Guarda não contém os períodos esperados. Carregue novamente a escala.');
    periods.forEach(function(period) {
      const destination = String(period && period.destinoMilitar || '');
      if (guardDestinations.indexOf(destination) < 0 || seen[destination] || !slotAt(destination)) {
        throw new Error('A Guarda contém uma função inválida ou repetida. Carregue novamente a escala.');
      }
      seen[destination] = true;
    });
    return periods;
  }

  function syncGuard() {
    const configuration = draft.guardSuggestion;
    if (!configuration) return null;
    const periods = checkedPeriods(configuration);
    const active = {};
    periods.forEach(function(period) { active[period.destinoMilitar] = true; });
    guardDestinations.forEach(function(destination) {
      const slot = slotAt(destination);
      if (!slot) return;
      slot.guardaAtiva = Boolean(active[destination]);
      delete slot.guardaSugerida;
    });
    const synchronized = periods.map(function(period) {
      const slot = slotAt(period.destinoMilitar);
      return Object.assign({}, period, readOccupant(slot), {
        destinoMilitar: period.destinoMilitar,
        militar: slot.situacao === 'DISPONÍVEL' ? (slot.militar || '') : '',
        rg: slot.situacao === 'DISPONÍVEL' ? (slot.rg || '') : ''
      });
    });
    configuration.periodos = synchronized;
    configuration.funcoes = synchronized.map(function(period) {
      return Object.assign({}, slotAt(period.destinoMilitar), {
        destino: period.destinoMilitar, militar: period.militar, rg: period.rg
      });
    });
    return configuration;
  }

  function stripTag(label, tag) {
    const text = String(label || '');
    const suffix = tag ? ' (' + String(tag).replace(/[()]/g, '') + ')' : '';
    return suffix && text.endsWith(suffix) ? text.slice(0, -suffix.length) : text;
  }

  function applySuggestion(suggestion) {
    const configuration = JSON.parse(JSON.stringify(suggestion));
    const periods = checkedPeriods(configuration);
    const functions = (preview && preview.funcoes) || [];
    const pool = (preview && preview.disponiveis) || [];
    const sources = functions.concat(pool);
    const standard = String(configuration.modo || 'padrao').toLowerCase() !== 'avancada';
    const candidates = periods.map(function(period) {
      const raw = standard ? (configuration.funcoes || []).find(function(item) {
        return (item.destino || item.destinoMilitar) === period.destinoMilitar;
      }) : period;
      if (!raw) throw new Error('A sugestão da Guarda não identifica uma das funções. Nada foi alterado.');
      const rg = rgOf(raw.rg);
      const source = sources.find(function(item) { return !item.secundaria && item.militar && rgOf(item.rg) === rg; }) ||
        sources.find(function(item) { return item.militar && rgOf(item.rg) === rg; });
      const occupant = source ? readOccupant(source) : {};
      SCALE_OCCUPANT_FIELDS.forEach(function(field) { if (raw[field] !== undefined) occupant[field] = raw[field]; });
      // The engine sees serialized assignments, whose label already ends
      // in its own Permuta tag. Cards hold the raw label; serialize it once.
      occupant.militar = stripTag(raw.militar, occupant.permutaTag);
      occupant.rg = raw.rg || '';
      occupant.situacao = occupant.militar ? 'DISPONÍVEL' : 'VAGO';
      occupant.motivo = '';
      if (occupant.manualExternal) occupant.manualExternal = Object.assign({}, occupant.manualExternal);
      return { destination: period.destinoMilitar, occupant: occupant };
    });
    const removed = guardDestinations.map(function(destination) { return readOccupant(slotAt(destination)); });
    guardDestinations.forEach(function(destination) { vacate(slotAt(destination)); });
    candidates.forEach(function(candidate) { writeOccupant(slotAt(candidate.destination), candidate.occupant); });
    configuration.edicaoManual = false;
    delete configuration.clientDraftSignature;
    draft.guardSuggestion = configuration;
    syncGuard();
    const assigned = {};
    functions.forEach(function(item) { if (item.militar && item.rg) assigned[rgOf(item.rg)] = true; });
    preview.disponiveis = pool.filter(function(item) { return !assigned[rgOf(item.rg)]; });
    removed.forEach(returnIfFree);
  }

  function manual(slot) {
    if (slot && slot.destino === 'I37') slot.toqueFogoDiaMode = 'manual';
    if (slot && slot.destino === 'AA36') slot.encMotoristasMode = 'manual';
    if (slot && slot.destino === 'I35' && draft.guardSuggestion) {
      draft.guardSuggestion.cafeEditadoManualmente = true;
      syncCafe(draft.guardSuggestion, slot);
    }
  }

  function syncCafe(configuration, occupant) {
    const military = occupant && occupant.situacao !== 'AFASTADO' ? (occupant.militar || '') : '';
    const rg = military ? (occupant.rg || '') : '';
    configuration.cafe = String(configuration.modo || '').toLowerCase() === 'avancada'
      ? Object.assign({}, configuration.cafe && typeof configuration.cafe === 'object' ? configuration.cafe : {}, { militar: military, rg: rg, manualOverride: Boolean(occupant && occupant.manualOverride === true) })
      : military;
    configuration.cafeRg = rg;
  }

  function guardPayload(assignments) {
    if (!draft.guardSuggestion) return null;
    const wire = assignments;
    const byDestination = {};
    wire.forEach(function(item) { if (item && guardDestinations.indexOf(item.destino) !== -1) byDestination[item.destino] = item; });
    const configuration = JSON.parse(JSON.stringify(draft.guardSuggestion));
    const cafe = wire.find(function(item) { return item && item.destino === 'I35'; });
    if (configuration.cafeEditadoManualmente || cafe && cafe.manualOverride === true) {
      if (!cafe) throw new Error('A função do café não consta da distribuição serializada. Carregue a escala novamente.');
      if (cafe.manualOverride === true) {
        configuration.cafeEditadoManualmente = true;
        configuration.edicaoManual = true;
      }
      syncCafe(configuration, cafe);
    }
    configuration.periodos = configuration.periodos.map(function(period) {
      const occupant = byDestination[period.destinoMilitar];
      if (!occupant) throw new Error('A Guarda não foi incluída na distribuição serializada. Carregue a escala novamente.');
      return Object.assign({}, period, occupant, { destinoMilitar: period.destinoMilitar });
    });
    configuration.funcoes = configuration.periodos.map(function(period) { return Object.assign({}, byDestination[period.destinoMilitar]); });
    return configuration;
  }
  function assignments() {
    bindPermutas();
    const scaleFunctions = preview && preview.funcoes || [];
    function fireCallRg(value) {
      const text = String(value || '');
      const explicit = text.match(/\bRG\s*[:.\-]?\s*([0-9]{4,12})/i);
      const corneteer = text.match(/\b7\s*\/\s*([0-9]{4,12})/i);
      const trailing = text.match(/([0-9]{4,12})\s*$/);
      return rgOf(explicit && explicit[1] || corneteer && corneteer[1] || trailing && trailing[1] || '');
    }
    const dayFireSlot = scaleFunctions.find(function(item) {
      return item && item.situacao === 'DISPONÍVEL' && item.militar &&
        /toque fogo.*(?:08|8).*22/.test(normalize(item.funcao || '').replace(/\s+/g, ' ').trim());
    });
    const nightFireSlot = scaleFunctions.find(function(item) {
      return item && item.situacao === 'DISPONÍVEL' && item.militar &&
        /toque fogo.*22.*(?:08|8)/.test(normalize(item.funcao || '').replace(/\s+/g, ' ').trim());
    });
    const previewFireCalls = preview && preview.toqueFogo || {};
    const dayFireRg = fireCallRg(previewFireCalls.dia) || rgOf(dayFireSlot && dayFireSlot.rg);
    const nightFireRg = fireCallRg(previewFireCalls.noite) || rgOf(nightFireSlot && nightFireSlot.rg);
    const fireCallsChecked = Boolean(previewFireCalls.conferidos) || Boolean(dayFireSlot && nightFireSlot);
    return scaleFunctions.filter(function(item) {
      return Boolean(item.destino) && (!item.manualDailySlot || item.manualOverride === true);
    }).map(function(item) {
      const available = item.situacao === 'DISPONÍVEL' && visible(item);
      const itemRg = rgOf(item.rg);
      const functionKey = normalize(item.funcao || '').replace(/\s+/g, ' ').trim();
      const permutaRecord = item.permutaRequestKey
        ? (sources.permutas || []).find(function(record) {
            return requestKeyOf(record) === item.permutaRequestKey || record.requestKey === item.permutaRequestKey;
          })
        : null;
      const incomingIsCorneteer = /\b7\s*\//i.test(String(item.militar || ''));
      const outgoingIsCorneteer = permutaRecord && /\b7\s*\//i.test([permutaRecord.militaryOut, permutaRecord.qbmpOut].filter(Boolean).join(' '));
      return {
        destino: item.destino,
        encMotoristasMode: item.destino === 'AA36' ? item.encMotoristasMode : undefined,
        toqueFogoDiaMode: item.destino === 'I37' ? item.toqueFogoDiaMode : undefined,
        manualOverride: item.manualOverride === true,
        funcao: item.funcao || '',
        militar: available
          ? scaleAssignmentMilitary_(item, itemRg)
          : '',
        rg: available ? (item.rg || '') : '',
        ...(available && item.isExtraService === true ? { isExtraService: true, extraServiceDate: item.extraServiceDate, extraServiceIds: Array.isArray(item.extraServiceIds) ? item.extraServiceIds.slice() : [], extraServiceReason: item.extraServiceReason || '', extraServiceOriginObm: item.extraServiceOriginObm || '' } : {}),
        isRas: Boolean(available && item.isRas),
        isExpediente24h: Boolean(available && item.isExpediente24h),
        expediente24hInjected: Boolean(available && item.expediente24hInjected),
        expediente24hSector: available ? (item.expediente24hSector || '') : '',
        expediente24hDate: available ? (item.expediente24hDate || '') : '',
        origem: available ? (item.origem || '') : '',
        vacancyEntry: Boolean(available && (item.vacancyEntry || item.manualOverride === true && /^\d{3,12}$/.test(itemRg) && String(item.militar || '').trim())),
        manualExternal: available && item.manualExternal ? Object.assign({}, item.manualExternal) : null,
        permutaTag: available ? (item.permutaTag || '') : '',
        permutaRequestKey: available ? (item.permutaRequestKey || '') : '',
        permutadoDeNaoCorneteiro: Boolean(available && incomingIsCorneteer && permutaRecord && !outgoingIsCorneteer),
        toqueFogoDia: Boolean(available && ((itemRg && itemRg === dayFireRg) || /toque fogo.*(?:08|8).*22/.test(functionKey))),
        toqueFogoNoite: Boolean(available && ((itemRg && itemRg === nightFireRg) || /toque fogo.*22.*(?:08|8)/.test(functionKey))),
        toquesConferidos: fireCallsChecked
      };
    });
  }

  function bindPermutas() {
    const payload = preview;
    const authorized = authorizedPermutas(state);
    const applied = Object.assign({}, draft.appliedPermutaKeys || {});
    const oldApplied = Object.assign({}, applied);
    const records = {};
    const labels = {};
    authorized.forEach(function(record, index) {
      const key = requestKeyOf(record);
      if (key) { records[key] = record; labels[key] = 'P' + (index + 1); }
    });
    const groups = [payload.funcoes || [], payload.disponiveis || []];
    if (draft.guardSuggestion) groups.push(draft.guardSuggestion.funcoes || [], draft.guardSuggestion.periodos || []);
    const cards = [];
    groups.forEach(function(group) { group.forEach(function(card) { if (card && cards.indexOf(card) < 0) cards.push(card); }); });
    function label(value) { return String(value || '').replace(/[()]/g, '').trim().toUpperCase(); }
    function cardKey(card) {
      const bound = String(card.permutaRequestKey || '').trim();
      if (bound) return bound;
      const tag = label(card.permutaTag) || ((String(card.militar || '').match(/\((P\d+)\)\s*$/i) || [])[1] || '').toUpperCase();
      if (!tag) return '';
      const rg = rgOf(card.rg) || personRg(card.militar);
      const candidates = authorized.filter(function(record) {
        const key = requestKeyOf(record);
        return oldApplied[key] && label(oldApplied[key]) === tag && rg && rgOf(record.rgIn) === rg;
      });
      return candidates.length === 1 ? requestKeyOf(candidates[0]) : '';
    }
    // A restored card carrying this exact request key proves that application
    // already happened. Never infer it from a P number or the incoming RG alone.
    authorized.forEach(function(record) {
      const key = requestKeyOf(record), incoming = rgOf(record.rgIn);
      const bound = cards.filter(function(card) { return String(card.permutaRequestKey || '').trim() === key; });
      const primaries = (payload.funcoes || []).filter(function(card) { return rgOf(card.rg) === incoming && !secondary(card); });
      const outgoing = rgOf(record.rgOut);
      const outgoingPresent = (payload.funcoes || []).concat(payload.disponiveis || []).some(function(card) { return rgOf(card.rg) === outgoing; });
      const primaryBound = primaries.length === 1 && bound.indexOf(primaries[0]) !== -1;
      if (!applied[key] && incoming && bound.length && primaries.length <= 1 && (primaryBound || !outgoingPresent) && bound.every(function(card) {
        return (rgOf(card.rg) || personRg(card.militar)) === incoming;
      })) applied[key] = labels[key];
    });
    let changed = false;
    Object.keys(labels).forEach(function(key) { if (applied[key] && applied[key] !== labels[key]) { applied[key] = labels[key]; changed = true; } });
    cards.forEach(function(card) {
      const key = cardKey(card), record = records[key];
      if (!record || !applied[key] || (rgOf(card.rg) || personRg(card.militar)) !== rgOf(record.rgIn)) return;
      const next = labels[key];
      if (card.permutaTag !== next) { card.permutaTag = next; changed = true; }
      if (!card.permutaRequestKey) { card.permutaRequestKey = key; changed = true; }
      // Keep the person's text intact, apart from its existing presentation tag.
      if (typeof card.militar === 'string' && /\(P\d+\)\s*$/i.test(card.militar)) {
        const text = card.militar.replace(/\(P\d+\)\s*$/i, '(' + next + ')');
        if (text !== card.militar) { card.militar = text; changed = true; }
      }
    });
    if (JSON.stringify(applied) !== JSON.stringify(draft.appliedPermutaKeys || {})) changed = true;
    draft.appliedPermutaKeys = applied;
    return changed;
  }

  function scaleCededPermutaCanReplace_(basic, payload, dateIso) {
    const record = basic.record;
    if (!scaleCededPermutaRecordCurrent_(record, dateIso) || record.requestKey !== basic.requestKey) return false;

    if ((payload.cedidosApoio || []).some(function(item) { return personRg(item) === basic.outKey; })) return false;

    const daySource = initialDraft;
    // Escalas-only sessions may have no Cadastro list. The day's source
    // identifies the outgoing assignment; the server checks its exact OBM.
    return Boolean(daySource && (daySource.funcoes || []).concat(daySource.disponiveis || []).some(function(item) {
      return item && rgOf(item.rg) === basic.outKey && item.situacao === 'DISPONÍVEL' &&
        !item.manualExternal && !item.manualExtra && !item.manualOverride && !item.isRas && !item.permutaRequestKey;
    }));
  }

  function applyPermutas() {
    bindPermutas();
    const authorized = authorizedPermutas(state);
    assert(authorized.length <= 18,'O quadro da escala comporta até 18 permutas autorizadas.');
    const pendingApply = authorized.filter(function(record) {
      return !draft.appliedPermutaKeys[requestKeyOf(record)];
    });
    assert(pendingApply.length, authorized.length ? 'As permutas autorizadas já foram aplicadas.' : 'Não há permutas autorizadas para esta data.');
    const payload = preview;
    const functions = payload.funcoes || [];
    const available = payload.disponiveis || [];
    const seenRequest = {};
    const seenOut = {};
    const seenIn = {};
    const basics = [];
    const errors = [];

    pendingApply.forEach(function(record) {
      const requestKey = requestKeyOf(record);
      const outKey = rgOf(record.rgOut);
      const inKey = rgOf(record.rgIn);
      const label = 'P' + (authorized.indexOf(record) + 1);
      if (!requestKey || seenRequest[requestKey]) {
        errors.push(label + ': solicitação duplicada.');
        return;
      }
      seenRequest[requestKey] = true;
      if (!outKey || !inKey) {
        errors.push(label + ': RG de entrada ou saída incompleto.');
        return;
      }
      if (outKey === inKey) {
        errors.push(label + ': o militar de entrada e saída é o mesmo.');
        return;
      }
      if (seenOut[outKey]) {
        errors.push(label + ': o militar que sai aparece em outra permuta.');
        return;
      }
      if (seenIn[inKey]) {
        errors.push(label + ': o militar que entra aparece em outra permuta.');
        return;
      }
      seenOut[outKey] = label;
      seenIn[inKey] = label;
      basics.push({ record: record, requestKey: requestKey, label: label, outKey: outKey, inKey: inKey });
    });

    Object.keys(seenIn).forEach(function(rgKey) {
      if (seenOut[rgKey]) {
        errors.push(seenIn[rgKey] + ': foi detectada uma cadeia entre permutas; revise antes de aplicar.');
      }
    });

    const plans = basics.map(function(basic) {
      const targetIndexes = [];
      functions.forEach(function(item, index) {
        if (rgOf(item.rg) === basic.outKey) targetIndexes.push(index);
      });
      const poolIndexes = [];
      available.forEach(function(item, index) {
        if (rgOf(item.rg) === basic.outKey) poolIndexes.push(index);
      });
      if (!targetIndexes.length && !poolIndexes.length) {
        errors.push(basic.label + ': ' + (basic.record.militaryOut || ('RG ' + basic.record.rgOut)) + ' não foi localizado na escala nem entre os disponíveis.');
        return null;
      }
      const incomingInFunction = functions.some(function(item, index) {
        return targetIndexes.indexOf(index) === -1 && rgOf(item.rg) === basic.inKey;
      });
      if (incomingInFunction) {
        errors.push(basic.label + ': ' + (basic.record.militaryIn || ('RG ' + basic.record.rgIn)) + ' já aparece em outra função.');
      }
      const incomingAway = (payload.afastados || []).some(function(item) {
        return personRg(item) === basic.inKey;
      });
      if (incomingAway) errors.push(basic.label + ': o militar que entra está afastado nesta data.');
      const incomingRas = (sources.ras || []).some(function(item) {
        return rgOf(item && (item.rg || item.militar || item.nome || item.name || item)) === basic.inKey;
      });
      if (incomingRas) errors.push(basic.label + ': o militar que entra possui RAS nesta data.');
      const incomingOnCall = functions.filter(row=>onCallDestination(row) && occupied(row)).some(function(item) {
        return personRg(item) === basic.inKey;
      });
      if (incomingOnCall) errors.push(basic.label + ': o militar que entra está de sobreaviso.');
      const incomingCeded = (payload.cedidosApoio || []).some(function(item) {
        return personRg(item) === basic.inKey;
      });
      if (incomingCeded && (!targetIndexes.length || !scaleTargetsOnlyManualGrd(functions, targetIndexes)) &&
          !scaleCededPermutaCanReplace_(basic, payload, dateIso)) {
        errors.push(basic.label + ': o militar que entra está cedido ou em apoio operacional.');
      }
      const incomingAvailable = available.find(function(item) {
        return rgOf(item.rg) === basic.inKey;
      });
      return Object.assign({}, basic, { targetIndexes: targetIndexes, incomingAvailable: incomingAvailable || null });
    }).filter(Boolean);

    assert(!errors.length,'Nada foi alterado. ' + errors.slice(0,4).join(' '));
    const nextFunctions = functions.map(function(item) { return Object.assign({}, item); });
    let nextAvailable = available.map(function(item) { return Object.assign({}, item); });
    const nextAppliedKeys = Object.assign({}, draft.appliedPermutaKeys || {});
    const removedKeys = {};
    const incomingPool = [];

    plans.forEach(function(plan) {
      const occupant = {
        militar: plan.record.scaleMilitaryIn || plan.record.militaryIn || ('RG ' + plan.record.rgIn),
        rg: plan.record.rgIn,
        situacao: 'DISPONÍVEL',
        motivo: '',
        permutaTag: plan.label,
        permutaRequestKey: plan.requestKey
      };
      if (plan.targetIndexes.length) {
        plan.targetIndexes.forEach(function(index) {
          writeOccupant(nextFunctions[index], occupant);
        });
        reconcileScalePermutaCopies_(nextFunctions, plan);
      } else {
        // O substituto entra no pool pela permuta, não como escolha própria do Expediente.
        // Só reutiliza a antiguidade do entrante, nunca a do militar que está saindo.
        const incoming = { ordem: plan.incomingAvailable && Number.isFinite(Number(plan.incomingAvailable.ordem)) ? Number(plan.incomingAvailable.ordem) : 9999 };
        writeOccupant(incoming, occupant);
        incomingPool.push(incoming);
      }
      removedKeys[plan.inKey] = true;
      removedKeys[plan.outKey] = true;
      nextAppliedKeys[plan.requestKey] = plan.label;
    });
    nextAvailable = nextAvailable.filter(function(item) {
      return !removedKeys[rgOf(item.rg)];
    }).concat(incomingPool);

    preview.funcoes = nextFunctions;
    preview.disponiveis = nextAvailable;
    draft.appliedPermutaKeys = nextAppliedKeys;
  }

  function editable(destination) {
    const slot = slotAt(destination);
    assert(slot && visible(slot) && slot.state !== 'not_required' && !/^(sem previsao|nao previsto)$/.test(normalize(slot.situacao)),
      'Esta função não está disponível nesta escala.');
    return slot;
  }

  function replace(target, person, source=null) {
    const displaced = {...readOccupant(target),ordem:target.ordem};
    writeOccupant(target,{...readOccupant(person),situacao:'DISPONÍVEL',motivo:'',manualOverride:true});
    manual(target);
    if (source) {
      if (occupied(displaced)) writeOccupant(source,{...displaced,manualOverride:true});
      else { vacate(source); source.manualOverride = true; }
      manual(source);
    } else returnIfFree(displaced);
  }

  function move(from,to) {
    const pool = typeof from === 'string' && from.startsWith('rg:');
    const person = pool ? preview.disponiveis.find(item=>rgOf(item.rg)===rgOf(from.slice(3))) : editable(from);
    assert(occupied(person),'Selecione um militar disponível para movimentar.');
    if (!to) {
      assert(!pool,'O militar já está entre os disponíveis.');
      const removed = {...readOccupant(person),ordem:person.ordem};
      vacate(person);
      person.manualOverride = true;
      manual(person);
      returnIfFree(removed);
      return changed();
    }
    const target = editable(to);
    assert(!away.has(rgOf(person.rg)),'Este militar está afastado na data da escala.');
    assert(person !== target && !(rgOf(person.rg) && occupied(target) && rgOf(person.rg)===rgOf(target.rg)),
      'Esse militar já está nesta função.');
    // Extra duties copy from a primary assignment. Two equivalent assignments
    // trade occupants. An unavailable target is never reassigned to the source.
    replace(target,person,!pool && secondary(person)===secondary(target) ? person : null);
    return changed();
  }

  function change({action,destination,result,rg}) {
    if (action === 'permutas') {
      const priorCafe = slotAt('I35')?.rg;
      applyPermutas();
      if (priorCafe !== slotAt('I35')?.rg) manual(slotAt('I35'));
    } else if (action === 'auto-motoristas' || action === 'auto-fogo') {
      const fire = action === 'auto-fogo';
      const target = editable(fire?'I37':'AA36');
      delete target.manualOverride;
      target[fire?'toqueFogoDiaMode':'encMotoristasMode'] = 'auto';
    } else if (action === 'vacancy') {
      const target = editable(destination);
      const person = result?.occupant;
      const key = rgOf(person?.rg);
      assert(result?.ok === true && /^\d{3,12}$/.test(key) && key===rgOf(rg) && occupied(person) &&
        (!result.dateIso || result.dateIso===dateIso) && (!result.destination || result.destination===destination),
        'A identificação retornada não corresponde ao RG, à data ou à função informada.');
      const people = preview.disponiveis.concat(preview.funcoes.filter(occupied)).filter(row=>rgOf(row.rg)===key);
      const source = people.find(row=>!secondary(row)) || people[0];
      const verified = {...readOccupant(source),...clone(person),manualOverride:true};
      verified.manualExtra = source ? !!source.manualExtra : !verified.isRas && !verified.isExpediente24h &&
        !verified.isExtraService && !verified.permutaRequestKey && !rasFor(key).length;
      verified.manualWarnings = (Array.isArray(person.manualWarnings)?person.manualWarnings:[])
        .filter(text=>typeof text === 'string' && text.trim() && text.length<=500).slice(0,20);
      if (verified.manualExternal?.pendingIdentification && source?.manualExternal && !source.manualExternal.pendingIdentification) {
        verified.manualExternal = source.manualExternal;
        verified.militar = source.militar;
      }
      if (target.manualExternal && rgOf(target.rg) === key) {
        for (const row of people.filter(row=>row.manualExternal)) {
          writeOccupant(row,{...readOccupant(row),...verified});
          manual(row);
        }
      } else replace(target,verified);
    } else throw new Error('A ação não está disponível para a escala.');
    return changed();
  }

  function suggest(response) {
    assert(response?.ok === true && (!response.dateIso || response.dateIso===dateIso) && (!response.data || response.data===dateIso),
      response?.mensagem || response?.bloqueios?.[0] || 'Não foi possível formar uma Guarda para esta data.');
    applySuggestion(response);
    return finish(true);
  }

  function build() {
    finish();
    const rows = assignments();
    return clone({assignments:rows,guard:guardPayload(rows),notes:preview.observations?.fingerprint || ''});
  }
  return {syncSources,finish,move,change,suggest,build};
}

export const dailyAssignments = state => dailyBuild(state).assignments;
export const dailyBuild = state => editor(state).build();
export const moveDaily = (state,from,to) => editor(state).move(from,to);
export const suggestDaily = (state,response) => editor(state).suggest(response);
export const changeDaily = (state,action) => editor(state).change(action);

const sections = {
  command:'Comando do serviço',security:'Segurança do quartel',guardCommand:'Comando da guarda',
  operational:'Viaturas operacionais',grd:'GRD',control:'Subseção de Controle Operacional',
  internal:'Serviço interno',oncall:'Sobreavisos',other:'Outras funções'
};

// Guard intervals are native offsets from 08:00, including periods after
// midnight. A short rest is an advisory and never blocks a manual change.
function guardRest(periods) {
  const slots = new Map(), warnings = new Map(), incomplete = new Set();
  for (const period of periods || []) {
    const rg = rgOf(period.rg);
    if (!rg || !period.militar || ['AFASTADO','VAGO'].includes(period.situacao)) continue;
    const {inicioMin:start,fimMin:end,duracaoMinutos:length} = period;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start<0 || end<=start || end>1440 ||
      length!==undefined && length!==end-start) { incomplete.add(rg); continue; }
    if (!slots.has(rg)) slots.set(rg,[]);
    slots.get(rg).push(period);
  }
  const time = n => Math.floor(n/60)+'h'+String(n%60).padStart(2,'0');
  for (const [rg,rows] of slots) {
    if (incomplete.has(rg)) continue;
    rows.sort((a,b)=>a.inicioMin-b.inicioMin);
    for (let i=1;i<rows.length;i++) {
      const previous = rows[i-1], current = rows[i];
      const minimum = (previous.fimMin-previous.inicioMin)*3;
      const actual = Math.max(0,current.inicioMin-previous.fimMin);
      if (actual < minimum) warnings.set(current.destinoMilitar,
        'Descanso de '+time(actual)+' • recomendado '+time(minimum));
    }
  }
  return warnings;
}

export function dailyGroups(state) {
  const guard = new Map((state.draft.guardSuggestion?.periodos || []).map(period=>[period.destinoMilitar,period]));
  const rest = guardRest(guard.values());
  const groups = new Map(Object.entries(sections).map(([key,title])=>[key,{key,title,slots:[]}]));
  for (const item of state.draft.funcoes) {
    // Read-only summaries contain just the displayed slots, without guard metadata.
    const period = guard.get(item.destino);
    if (!item.destino || !period && !visible(item) && (guard.size || item.guardaAtiva === false)) continue;
    const {section,vehicle,role} = parseScaleFunction(item.funcao);
    const key = onCallDestination(item) ? 'oncall' : period ? 'security' : section;
    groups.get(key).slots.push({...item,role:period ? period.inicio : item.destino==='I35' ? 'Café da manhã' : role,
      vehicle:period?.quarto || (vehicle===role?'':vehicle),inicio:period?.inicio || '',fim:period?.fim || '',
      restWarning:rest.get(item.destino) || '',
      required:vacancyPriority(item)==='required'});
  }
  return [...groups.values()].filter(group=>group.slots.length);
}

export function dailyReview(state) {
  const {sources,draft,preview} = state;
  const warnings = new Set(), blockers = new Set(), primary = new Map();
  const rest = guardRest(draft.guardSuggestion?.periodos);
  for (const message of preview.alertas || []) if (typeof message === 'string' && message.trim()) warnings.add(message);
  const leave = new Set((preview.afastados || []).map(personRg).filter(Boolean));
  const extra = new Set(records(preview.extraServices).filter(row=>row.available!==false).map(personRg));
  const original = [...(state.initialDraft?.funcoes || []),...(state.initialDraft?.disponiveis || [])];
  const oldRas = new Set(original.filter(person=>person.isRas).map(personRg));
  const oldOffice = new Set(original.filter(person=>person.isExpediente24h).map(personRg));
  const office = new Set(records(preview.expediente24h)
    .filter(row=>row.selected!==false && row.available!==false).map(personRg));
  const swaps = authorizedPermutas(state);
  if (swaps.length > 18) blockers.add('O quadro da escala comporta até 18 permutas autorizadas.');
  const missing = swaps.filter(row=>!draft.appliedPermutaKeys[requestKeyOf(row)]);
  const pending = sources.permutas.filter(row=>row.statusKey==='pending').length;
  if (missing.length) warnings.add(`${missing.length} permuta(s) autorizada(s) ainda não aplicada(s).`);
  if (pending) warnings.add(`${pending} permuta(s) pendente(s) de análise.`);
  // Revocation never moves a person automatically, even when the substitute
  // is currently in the available pool rather than in an assigned position.
  const unbound = new Set(Object.keys(draft.appliedPermutaKeys));
  for (const card of [...draft.funcoes,...draft.disponiveis]) {
    if (!card.permutaRequestKey) continue;
    unbound.delete(card.permutaRequestKey);
    if (!swaps.some(row=>requestKeyOf(row)===card.permutaRequestKey && rgOf(row.rgIn)===rgOf(card.rg)))
      warnings.add(`Confira a autorização da permuta de ${card.militar}.`);
  }
  for (const key of unbound) {
    if (!swaps.some(row=>requestKeyOf(row)===key))
      warnings.add(`Confira a autorização da permuta ${draft.appliedPermutaKeys[key]} aplicada na escala.`);
  }
  if (!sources.serviceOfficers?.officialDay?.scheduled) warnings.add('Oficial de Dia não localizado.');
  if (!sources.serviceOfficers?.medical?.medical) warnings.add('Oficial Médico não localizado.');
  for (const slot of draft.funcoes.filter(visible)) {
    const rg = rgOf(slot.rg);
    if (slot.situacao === 'AFASTADO' || leave.has(rg)) warnings.add(`${slot.funcao} tem vínculo com militar afastado.`);
    if (!occupied(slot)) continue;
    if (rest.has(slot.destino)) warnings.add(slot.militar+' • '+rest.get(slot.destino));
    for (const warning of slot.manualWarnings || []) warnings.add(warning);
    if (slot.manualExternal?.pendingIdentification) warnings.add(`RG ${rg} com identificação pendente.`);
    if (slot.isExtraService && !extra.has(rg)) warnings.add(`Confira o serviço extra do RG ${rg}.`);
    if (rg && !slot.secundaria) {
      if (primary.has(rg)) {
        (slot.manualOverride || primary.get(rg).manualOverride ? warnings : blockers).add(`RG ${rg} em mais de uma função principal.`);
      }
      primary.set(rg,slot);
    }
    const ras = sources.ras.filter(row=>activeRas(row) && rgOf(row.rg)===rg);
    if (rg && oldOffice.has(rg) && !office.has(rg)) warnings.add(`Confira o RG ${rg}. O Expediente deixou de indicar disponibilidade nesta data.`);
    if (rg && oldRas.has(rg) && !ras.length) warnings.add(`Confira o RG ${rg}. O RAS deixou de constar nesta data.`);
    if (ras.some(fromDbm) && !['AE16','AE17','AE18'].includes(slot.destino))
      warnings.add(`RG ${rg} com RAS no DBM 1/1 fora do GRD.`);
    else if (ras.length && !slot.secundaria) warnings.add(`RG ${rg} também consta no RAS do dia.`);
  }
  const required = draft.funcoes.filter(item=>visible(item) && vacancyPriority(item)==='required').length;
  if (required) warnings.add(`${required} função(ões) obrigatória(s) ainda vaga(s).`);
  for (const message of draft.guardSuggestion?.bloqueios || []) blockers.add('Guarda • '+message);
  for (const message of [...(draft.guardSuggestion?.avisos || []),...(draft.guardSuggestion?.pendencias || [])]) warnings.add('Guarda • '+message);
  if (preview.toqueFogoDiaWarning && draft.funcoes.some(item=>item.destino==='I37' && item.toqueFogoDiaMode==='auto')) warnings.add(preview.toqueFogoDiaWarning);
  return {blockers:[...blockers], warnings:[...warnings]};
}
export function dailyWarnings(state) {
  const {blockers,warnings} = dailyReview(state);
  return [...blockers,...warnings];
}
