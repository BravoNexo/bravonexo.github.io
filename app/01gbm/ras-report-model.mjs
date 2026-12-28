export function createRasReportsModel() {
  var UNKNOWN = '__unknown__';
  function text(value) { return typeof value === 'string' ? value.trim() : ''; }
  function normal(value) { return text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(); }
  function rg(value) { return text(String(value == null ? '' : value)).replace(/\D/g, '').replace(/^0+(?=\d)/, ''); }
  function date(value) {
    var raw = text(value), iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/.exec(raw);
    var br = !iso && /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T].*)?$/.exec(raw);
    if (!iso && !br) return null;
    var y = Number(iso ? iso[1] : br[3]), m = Number(iso ? iso[2] : br[2]), d = Number(iso ? iso[3] : br[1]);
    var leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0), days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (y < 1900 || y > 9999 || m < 1 || m > 12 || d < 1 || d > days[m - 1]) return null;
    var yy = String(y).padStart(4, '0'), mm = String(m).padStart(2, '0'), dd = String(d).padStart(2, '0');
    return { iso: yy + '-' + mm + '-' + dd, label: dd + '/' + mm + '/' + yy };
  }
  function status(record) {
    var value = normal(record && record.situation);
    if (value === 'CANCELADO' || value === 'CANCELADA' || value === 'CANCELADO PELO MILITAR') return 'canceled';
    if (value === 'REALIZADO') return 'completed';
    if (value === 'AGENDADO') return 'scheduled';
    var key = text(record && record.situationKey);
    return ['completed', 'scheduled', 'canceled'].indexOf(key) >= 0 ? key : '';
  }
  function statusLabel(value) { return ({ completed: 'Realizado', scheduled: 'Agendado', canceled: 'Cancelado' })[value] || 'Não informado'; }
  function list(values) { return Array.from(new Set(values.filter(Boolean))).sort(function(a, b) { return a.localeCompare(b, 'pt-BR'); }); }
  function seniorityMap(source) {
    var result = Object.create(null), conflicting = Object.create(null);
    function read(rows, provenance) {
      var candidates = Object.create(null);
      (Array.isArray(rows) ? rows : []).forEach(function(item) {
        var identity = rg(item && item.rg), order = item && item.seniorityOrder;
        if (!identity || result[identity] || typeof order !== 'number' || !Number.isSafeInteger(order) || order <= 0 || order >= 999999) return;
        if (candidates[identity] && candidates[identity] !== order) conflicting[identity] = true;
        candidates[identity] = order;
      });
      Object.keys(candidates).forEach(function(identity) {
        if (!conflicting[identity] && !result[identity]) result[identity] = { order: candidates[identity], provenance: provenance };
      });
    }
    // Both are the same official Usuarios_RAS seniority domain, never queue position.
    read(source.eligibility, 'ras-eligibility'); read(source.queue, 'ras-queue');
    Object.keys(conflicting).forEach(function(identity) { delete result[identity]; });
    return result;
  }
  function cadastroMap(source) {
    var result = Object.create(null);
    (Array.isArray(source.cadastroMilitares) ? source.cadastroMilitares : []).forEach(function(item) {
      var identity = rg(item && item.rg), unit = text(item && item.administrativeUnit); if (!identity) return;
      var entry = result[identity] || (result[identity] = { unit: '', conflict: false });
      if (unit && entry.unit && entry.unit !== unit) entry.conflict = true;
      if (unit && !entry.unit) entry.unit = unit;
    });
    return result;
  }
  function normalizeRecords(source) {
    var input = source && Array.isArray(source.records) ? source.records : [], seen = Object.create(null), invalid = 0, duplicates = 0, cadastro = cadastroMap(source);
    var records = [];
    input.forEach(function(item) {
      if (!item || typeof item !== 'object') { invalid++; return; }
      var id = text(item.id), day = date(item.dateIso) || date(item.date), identity = rg(item.rg), key = status(item);
      var hours = typeof item.hours === 'number' ? item.hours : Number(String(item.hours == null ? '' : item.hours).replace(',', '.'));
      if (!id || !day || !identity || !Number.isFinite(hours) || hours < 0 || hours > Number.MAX_SAFE_INTEGER / 100) { invalid++; return; }
      if (!key) return;
      if (seen[id]) { duplicates++; return; }
      seen[id] = true;
      var entry = cadastro[identity], unit = entry && !entry.conflict ? entry.unit : '';
      var missing = !entry ? 'Cadastro não localizado' : entry.conflict ? 'OBM divergente no Cadastro' : 'OBM não informada no Cadastro';
      records.push({ id: id, rg: identity, rank: text(item.rank), name: text(item.name) || 'Militar não identificado',
        dateIso: day.iso, date: day.label, cycleId: text(item.cycleId), status: key, statusLabel: statusLabel(key),
        hoursUnits: Math.round(hours * 100), hours: Math.round(hours * 100) / 100,
        // Compatibility key for existing filters; the value is now explicitly CURRENT Cadastro.
        membershipObmAtService: unit, membershipObmLabel: unit || missing, postingObmAtService: '', contextStatus: 'cadastro-current',
        serviceUnit: text(item.serviceUnit), serviceLocation: text(item.serviceLocation), serviceRole: text(item.serviceRole) });
    });
    return { records: records, invalid: invalid, duplicates: duplicates };
  }
  function options(source) {
    source = source || {};
    var normalized = normalizeRecords(source), rows = normalized.records, cycles = [], seen = Object.create(null);
    (Array.isArray(source.cycles) ? source.cycles : []).forEach(function(item) {
      var id = text(item && item.id); if (!id || seen[id]) return; seen[id] = true;
      cycles.push({ id: id, label: text(item.name) || id, openDate: text(item.openDate), closeDate: text(item.closeDate) });
    });
    list(rows.map(function(item) { return item.cycleId; })).forEach(function(id) { if (!seen[id]) cycles.push({ id: id, label: id, openDate: '', closeDate: '' }); });
    function field(name) { return list(rows.map(function(item) { return item[name]; })); }
    return { cycles: cycles, membershipObms: field('membershipObmAtService'), postingObms: field('postingObmAtService'),
      serviceUnits: field('serviceUnit'), serviceLocations: field('serviceLocation'), unknownValue: UNKNOWN };
  }
  function cycleSummary(source, reference) {
    function brasiliaDay(value) {
      var instant = value instanceof Date ? value : new Date(value);
      if (!Number.isFinite(instant.getTime())) return null;
      var parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
      function part(type) { return parts.find(function(item) { return item.type === type; }).value; }
      return date(part('year') + '-' + part('month') + '-' + part('day'));
    }
    function day(value) {
      var raw = text(value);
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) return date(raw) && brasiliaDay(raw);
      var civil = /^(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw);
      if (!civil || Number(civil[1] || 0) > 23 || Number(civil[2] || 0) > 59 || Number(civil[3] || 0) > 59) return null;
      return date(raw);
    }
    function ordinal(value) { return Date.UTC(Number(value.iso.slice(0, 4)), Number(value.iso.slice(5, 7)) - 1, Number(value.iso.slice(8, 10))) / 86400000; }
    var today = brasiliaDay(reference === undefined ? new Date() : reference), seen = Object.create(null);
    return (source && Array.isArray(source.cycles) ? source.cycles : []).filter(function(item) {
      var id = text(item && item.id); if (!id || seen[id]) return false; seen[id] = true; return true;
    }).map(function(item, index) {
      var openRaw = text(item.openDate) || text(item.openedAt), closeRaw = text(item.closeDate) || text(item.closedAt);
      var start = day(openRaw), end = day(closeRaw), state = normal(item.status || item.situation);
      var closed = Boolean(closeRaw) || ['ENCERRADO', 'ENCERRADA', 'FECHADO', 'FECHADA', 'CLOSED'].indexOf(state) >= 0;
      var until = closed ? end : today, elapsed = start && until ? ordinal(until) - ordinal(start) : null;
      var duration = elapsed !== null && elapsed >= 0 ? elapsed : null;
      var future = !closed && elapsed !== null && elapsed < 0;
      return { id: text(item.id), name: text(item.name) || text(item.id), startDate: start ? start.label : 'Não informado',
        endDate: closed ? end ? end.label : 'Não informado' : future ? 'Ainda não iniciado' : 'Em andamento',
        durationDays: duration, durationLabel: duration === null ? 'Não disponível' : duration + (duration === 1 ? ' dia' : ' dias'),
        ongoing: !closed && !future && Boolean(start && today), statusLabel: closed ? 'Encerrado' : future ? 'Não iniciado' : start ? 'Em andamento' : 'Datas não informadas',
        startIso: start ? start.iso : '', sourceOrder: index };
    }).sort(function(a, b) { return b.startIso.localeCompare(a.startIso) || a.sourceOrder - b.sourceOrder; });
  }
  function build(source, filters) {
    source = source || {}; filters = filters || {};
    if (source.cadastroReady === false) throw Error('Aguarde o carregamento do Cadastro de Militares para gerar o relatório com a OBM correta.');
    var mode = filters.mode === 'cycles' ? 'cycles' : 'dates', from = date(filters.from), to = date(filters.to);
    var ids = list((Array.isArray(filters.cycleIds) ? filters.cycleIds : []).map(text));
    var selected = list((Array.isArray(filters.statuses) ? filters.statuses : ['completed', 'scheduled']).filter(function(value) { return ['completed', 'scheduled', 'canceled'].indexOf(value) >= 0; }));
    if (!selected.length) throw Error('Selecione pelo menos uma situação de RAS.');
    if (mode === 'dates' && (!from || !to || from.iso > to.iso)) throw Error('Informe um período válido, com início anterior ou igual ao fim.');
    if (mode === 'cycles' && !ids.length) throw Error('Selecione pelo menos um ciclo.');
    var opt = options(source), knownCycles = opt.cycles.map(function(cycle) { return cycle.id; });
    if (mode === 'cycles' && ids.some(function(id) { return knownCycles.indexOf(id) < 0; })) throw Error('Um ciclo selecionado não está mais disponível. Confira a seleção.');
    var filterFields = ['membershipObmAtService', 'serviceUnit', 'serviceLocation'];
    function matches(item, field) { var wanted = text(filters[field]); return !wanted || (wanted === UNKNOWN ? !item[field] : item[field] === wanted); }
    var normalized = normalizeRecords(source), details = normalized.records.filter(function(item) {
      return selected.indexOf(item.status) >= 0 && (mode === 'cycles' ? ids.indexOf(item.cycleId) >= 0 : item.dateIso >= from.iso && item.dateIso <= to.iso) &&
        filterFields.every(function(field) { return matches(item, field); });
    });
    var byRg = Object.create(null), rgSequence = [], officialSeniority = seniorityMap(source), totals = { completedUnits: 0, scheduledUnits: 0, canceledUnits: 0, completedCount: 0, scheduledCount: 0, canceledCount: 0,
      records: details.length, militaries: 0, unknownMembership: 0, unknownPosting: 0, unknownSeniority: 0 };
    details.forEach(function(item) {
      var row = byRg[item.rg];
      if (!row) {
        var order = officialSeniority[item.rg];
        row = byRg[item.rg] = { rg: item.rg, rank: item.rank, name: item.name, completedUnits: 0, scheduledUnits: 0, canceledUnits: 0,
          completedCount: 0, scheduledCount: 0, canceledCount: 0, records: 0, membershipObms: [], postingObms: [], serviceUnits: [], serviceLocations: [],
          seniorityOrder: order ? order.order : null, senioritySource: order ? order.provenance : '', sourceOrder: rgSequence.length };
        rgSequence.push(item.rg); if (!order) totals.unknownSeniority++;
      }
      row[item.status + 'Units'] += item.hoursUnits; totals[item.status + 'Units'] += item.hoursUnits;
      row[item.status + 'Count']++; totals[item.status + 'Count']++; row.records++;
      row.membershipObms.push(item.membershipObmAtService || item.membershipObmLabel); row.postingObms.push(item.postingObmAtService || '');
      row.serviceUnits.push(item.serviceUnit || 'Não informado'); row.serviceLocations.push(item.serviceLocation || 'Não informado');
      if (!item.membershipObmAtService) totals.unknownMembership++;
      if (!item.postingObmAtService) totals.unknownPosting++;
    });
    function finish(target) {
      target.completedHours = target.completedUnits / 100; target.scheduledHours = target.scheduledUnits / 100; target.canceledHours = target.canceledUnits / 100;
      target.totalHours = (target.completedUnits + target.scheduledUnits) / 100; return target;
    }
    var summary = rgSequence.map(function(key) { var row = finish(byRg[key]); ['membershipObms', 'postingObms', 'serviceUnits', 'serviceLocations'].forEach(function(field) { row[field] = list(row[field]); }); return row; });
    var sort = filters.sort === 'name' ? 'name' : 'hours-desc';
    summary.sort(function(a, b) {
      var primary = sort === 'hours-desc' ? b.totalHours - a.totalHours : a.name.localeCompare(b.name, 'pt-BR');
      if (primary) return primary;
      var knownA = a.seniorityOrder !== null, knownB = b.seniorityOrder !== null;
      if (knownA !== knownB) return knownA ? -1 : 1;
      if (knownA && a.seniorityOrder !== b.seniorityOrder) return a.seniorityOrder - b.seniorityOrder;
      return a.sourceOrder - b.sourceOrder;
    });
    var position = Object.create(null); summary.forEach(function(item, index) { position[item.rg] = index; });
    details.sort(function(a, b) { return position[a.rg] - position[b.rg] || a.dateIso.localeCompare(b.dateIso) || a.id.localeCompare(b.id); });
    totals.militaries = summary.length; finish(totals);
    var cycleLabels = ids.map(function(id) { var cycle = opt.cycles.find(function(value) { return value.id === id; }); return cycle ? cycle.label : id; });
    var warnings = [];
    if (totals.unknownMembership) warnings.push(totals.unknownMembership + ' lançamento(s) com Cadastro não localizado ou OBM administrativa não informada/divergente. Confira o Cadastro de Militares; nenhuma OBM foi presumida.');
    if (totals.unknownSeniority) warnings.push(totals.unknownSeniority + ' militar(es) sem antiguidade informada. Em empates de horas, vêm após os de antiguidade informada; entre posições não diferenciadas, mantém-se a ordem dos registros, sem usar nome ou RG como antiguidade.');
    if (normalized.invalid) warnings.push(normalized.invalid + ' registro(s) com identificação, data ou horas inválidas não puderam ser incluídos.');
    if (normalized.duplicates) warnings.push(normalized.duplicates + ' repetição(ões) de identificador foram desconsideradas para evitar contagem duplicada.');
    var labels = { membershipObmAtService: 'OBM', serviceUnit: 'Local do RAS (unidade)', serviceLocation: 'Viatura / local do RAS' };
    var filterLabels = filterFields.map(function(field) { var value = text(filters[field]); return labels[field] + ': ' + (!value ? 'Todos' : value === UNKNOWN ? 'Não registrado' : value); });
    return { kind: 'RAS_PERIOD_REPORT_V1', periodMode: mode, periodLabel: mode === 'cycles' ? 'Ciclos: ' + cycleLabels.join(' / ') : from.label + ' a ' + to.label,
      filters: { mode: mode, from: from && from.iso || '', to: to && to.iso || '', cycleIds: ids, statuses: selected, sort: sort, includeDetails: filters.includeDetails === true },
      filterLabels: filterLabels, statusLabel: selected.map(statusLabel).join(' + '), summary: summary, details: details, totals: totals, warnings: warnings,
      accountingNote: 'OBM: vínculo administrativo atual do Cadastro de Militares. Total do período = horas realizadas + agendadas selecionadas. Cancelados são exibidos separadamente e não somam ao total. Não é o saldo ajustado da fila contínua.' };
  }
  function hours(value) { return Number(value || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + 'h'; }
  return Object.freeze({ build: build, options: options, cycleSummary: cycleSummary, date: date, status: status, hours: hours, UNKNOWN: UNKNOWN });
}
