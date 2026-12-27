(function (global) {
  'use strict';
  const text = value => String(value ?? '').trim();
  const header = value => text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function code(value) {
    const result = text(value).replace(/\.0+$/, '');
    return /^\d+$/.test(result) ? result.replace(/^0+(?=\d)/, '') : result.toUpperCase();
  }
  function number(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    let result = text(value).replace(/\s/g, '');
    if (result.includes(',') && result.includes('.')) {
      result = result.lastIndexOf(',') > result.lastIndexOf('.') ? result.replace(/\./g, '').replace(',', '.') : result.replace(/,/g, '');
    } else if (result.includes(',')) result = result.replace(',', '.');
    if (result.endsWith('-')) result = '-' + result.slice(0, -1);
    const parsed = Number(result);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  function dateISO(value) {
    if (value == null || value === '') return '';
    function format(year, month, day) {
      const date = new Date(Date.UTC(year, month - 1, day));
      if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return '';
      return [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
    }
    if (value instanceof Date) return isNaN(value) ? '' : format(value.getFullYear(), value.getMonth() + 1, value.getDate());
    if (typeof value === 'number') {
      if (value < 1 || value > 2958465) return '';
      const parsed = global.XLSX?.SSF?.parse_date_code(value);
      if (parsed) return format(parsed.y, parsed.m, parsed.d);
      const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
      return format(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    }
    let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\D.*)?$/.exec(text(value));
    if (match) return format(Number(match[1]), Number(match[2]), Number(match[3]));
    match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\D.*)?$/.exec(text(value));
    if (match) return format(Number(match[3]), Number(match[2]), Number(match[1]));
    return '';
  }
  const fields = {
    ordem: ['Ordem', 'Ordem de manutenção', 'Nº da ordem', 'Nº ordem', 'Ordem manut.', 'Order'],
    nota: ['Nota', 'Nota de manutenção', 'Nº da nota', 'Nº nota', 'Notificação', 'Notification'],
    criado: ['Criado em', 'Data de criação', 'Data da nota', 'Created on'],
    descricao: ['Texto breve', 'Descrição da ordem', 'Descrição', 'Short text'],
    area: ['Localização', 'Location'],
    oficina: ['CenTrabPrinc', 'Cen. Trab. Princ.', 'Centro de trabalho principal', 'Centro trab.respons.', 'Centro trabalho responsável', 'Main work center'],
    equipamento: ['Loc.instalação', 'Local de instalação', 'Loc. de instalação', 'Loc.instal.', 'Functional location'],
    grupo: ['Grp.plnj.PM', 'Grupo planej.', 'Grupo planejamento PM', 'Grp.planejamento', 'Grupo de planejamento'],
    tipo: ['Tp.atvd.manut.', 'Tipo ativid.PM', 'Tipo de atividade de manutenção', 'Tp. atividade manut.'],
    prioridade: ['Prioridade', 'Priority'],
    criticidade: ['Criticidade', 'Crit.', 'Código ABC', 'Indicador ABC'],
    abc: ['Código ABC', 'Indicador ABC'],
    statusUsuario: ['Status usuário', 'Status do usuário', 'Status de usuário'],
    statusSistema: ['Status do sistema', 'Status sistema'],
    solicitante: ['Solicitante', 'Requerente'],
    pessoas: ['Número', 'Número de pessoas', 'Número de trabalhadores', 'Pessoas', 'Nº pessoas', 'Number'],
    duracao: ['Duração normal', 'Dur. normal', 'Dur. norm', 'Duração', 'Normal duration'],
    operacao: ['Operação', 'Nº operação', 'Nº da operação', 'Operation', 'Atividade'],
    suboperacao: ['Suboperação', 'Sub-operation'],
    material: ['Material', 'Nº material', 'Código material'],
    descricaoMaterial: ['Descrição do Material', 'Descr. material', 'Descrição material', 'Texto breve de material', 'Texto breve material', 'Texto breve'],
    situacao: ['Status da Necessidade', 'Status necessidade', 'Situação da necessidade'],
    quantidade: ['Qtd.necessária', 'Qtd necessária', 'Quantidade necessária', 'Qtd.necess.', 'Qtd. solicitada', 'Quantidade da necessidade', 'Quantidade em necessidade', 'Requirement quantity'],
    estoque: ['Utilização livre', 'Utiliz. livre', 'Estoque livre', 'Unrestricted use'],
    valorEstoque: ['Val.utiliz.livre', 'Valor utilização livre', 'Valor util. livre', 'Val. utiliz. livre', 'Value unrestricted use'],
    deposito: ['Depósito', 'Dep.', 'Depósito de estoque', 'Storage location', 'SLoc']
  };
  const orders = { required: ['ordem', 'descricao', 'area', 'oficina', 'equipamento'], columns: ['ordem', 'descricao', 'area', 'oficina', 'equipamento', 'nota', 'grupo', 'tipo', 'prioridade', 'criticidade', 'abc', 'statusUsuario', 'statusSistema', 'solicitante'] };
  const operations = { required: ['ordem', 'pessoas', 'duracao'], columns: ['ordem', 'pessoas', 'duracao', 'operacao', 'suboperacao'] };
  const specs = {
    notes: { label: 'NOTAS IW29', required: ['criado'], oneOf: ['ordem', 'nota'], columns: ['ordem', 'nota', 'criado'] },
    qppOrders: { label: 'ORDENS QPP IW39', ...orders },
    qppOperations: { label: 'OPER QPP IW39', ...operations },
    planningReservations: { label: 'RESERVAS PLANEJAMENTO ZVCPM0037', required: ['ordem', 'material', 'situacao'], columns: ['ordem', 'material', 'descricaoMaterial', 'situacao', 'quantidade'] },
    qppReservations: { label: 'RESERVA QPP MB25', required: ['material', 'quantidade'], columns: ['ordem', 'material', 'quantidade', 'descricaoMaterial'] },
    stock: { label: 'ESTOQUE MB52', required: ['material', 'estoque', 'valorEstoque'], columns: ['material', 'estoque', 'valorEstoque', 'descricaoMaterial', 'deposito'] },
    systematicOrders: { label: 'ORDEM SISTEMATICA IW38', ...orders },
    systematicOperations: { label: 'OPER SISTEMATICA IW38', ...operations }
  };
  const groups = {
    complementares: ['stock', 'planningReservations', 'qppReservations', 'qppOperations', 'qppOrders', 'notes'],
    systematic: ['systematicOperations', 'systematicOrders']
  };
  const aliases = Object.fromEntries(Object.entries(fields).map(([key, labels]) => [key, labels.map(header)]));

  function findHeader(row, spec) {
    const normalized = row.map(header);
    const indexes = {};
    spec.columns.forEach(key => { indexes[key] = normalized.findIndex(value => aliases[key].includes(value)); });
    if (!spec.required.every(key => indexes[key] >= 0)) return null;
    if (spec.oneOf && !spec.oneOf.some(key => indexes[key] >= 0)) return null;
    return indexes;
  }
  function detectSheet(rows, group, requestedKey) {
    const keys = requestedKey ? [requestedKey] : groups[group];
    if (!keys) return null;
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      const row = rows[rowIndex];
      if (!Array.isArray(row) || !row.length) continue;
      for (const key of keys) {
        const indexes = findHeader(row, specs[key]);
        if (indexes) return { key, rowIndex, indexes };
      }
    }
    return null;
  }
  function toRecords(rows, detected) {
    const spec = specs[detected.key];
    return rows.slice(detected.rowIndex + 1).map(row => {
      const result = {};
      spec.columns.forEach(key => { result[key] = detected.indexes[key] < 0 ? undefined : row[detected.indexes[key]]; });
      if (spec.columns.includes('ordem')) result.ordem = code(result.ordem);
      if (spec.columns.includes('nota')) result.nota = code(result.nota);
      if (spec.columns.includes('material')) result.material = code(result.material);
      return result;
    }).filter(record => {
      if (detected.key === 'notes') return /^\d+$/.test(record.ordem) || /^\d+$/.test(record.nota);
      if (detected.key === 'stock' || detected.key === 'qppReservations') return Boolean(record.material) && !/^(TOTAL|SUBTOTAL|MATERIAL|SOMA)$/.test(record.material);
      if (detected.key === 'planningReservations') return /^\d+$/.test(record.ordem) && Boolean(record.material);
      return /^\d+$/.test(record.ordem);
    });
  }
  // Save only fields used by the application, with compact arrays and pre-summed operation/stock rows.
  function compactRows(key, rows) {
    if (key === 'qppOperations' || key === 'systematicOperations') {
      const seen = new Set(), totals = new Map();
      for (const row of rows) {
        if (text(row.operacao)) {
          const identity = [row.ordem, code(row.operacao), code(row.suboperacao)].join('|');
          if (seen.has(identity)) continue;
          seen.add(identity);
        }
        let entry = totals.get(row.ordem);
        if (!entry) totals.set(row.ordem, entry = [row.ordem, 0, 0, 0]);
        const duration = number(row.duracao), people = number(row.pessoas);
        entry[1] += duration;
        entry[2] += duration * people;
        entry[3] = Math.max(entry[3], people);
      }
      return [...totals.values()];
    }
    if (key === 'stock') {
      const totals = new Map();
      for (const row of rows) {
        let entry = totals.get(row.material);
        if (!entry) totals.set(row.material, entry = [row.material, 0, 0, '', new Map()]);
        entry[1] += number(row.estoque);
        entry[2] += number(row.valorEstoque);
        entry[3] ||= text(row.descricaoMaterial);
        const location = text(row.deposito);
        if (location) entry[4].set(location, (entry[4].get(location) || 0) + number(row.estoque));
      }
      return [...totals.values()].map(entry => [...entry.slice(0, 4), [...entry[4]].filter(([,quantity]) => quantity > 0).map(([location]) => location).sort()]);
    }
    if (key === 'qppReservations') {
      const totals = new Map();
      for (const row of rows) {
        const identity = [row.ordem, row.material].join('|');
        let entry = totals.get(identity);
        if (!entry) totals.set(identity, entry = [row.ordem, row.material, 0, '']);
        entry[2] += number(row.quantidade);
        entry[3] ||= text(row.descricaoMaterial);
      }
      return [...totals.values()];
    }
    if (key === 'planningReservations') return rows.map(row => [row.ordem, row.material, text(row.descricaoMaterial), text(row.situacao), row.quantidade == null || text(row.quantidade) === '' ? null : number(row.quantidade)]);
    if (key === 'notes') return rows.map(row => [row.ordem, row.nota, dateISO(row.criado)]).filter(row => row[2]);
    const unique = new Map();
    for (const row of rows) {
      if (!unique.has(row.ordem)) unique.set(row.ordem, specs[key].columns.map(field => text(row[field])));
    }
    return [...unique.values()];
  }
  async function readFiles(files, group, requestedKey) {
    if (!global.XLSX) throw new Error('Biblioteca de leitura de planilhas não carregada.');
    if (!groups[group] || (requestedKey && !groups[group].includes(requestedKey))) throw new Error('Tipo de importação inválido.');
    const records = {}, metadata = {}, skipped = [];
    for (const file of files) {
      let workbook;
      try { workbook = global.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true }); }
      catch (error) { skipped.push(file.name + ': não foi possível ler o arquivo'); continue; }
      let matched = false;
      for (const sheetName of workbook.SheetNames) {
        const rows = global.XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, raw: true, defval: null, blankrows: false });
        const detected = detectSheet(rows, group, requestedKey);
        if (!detected) continue;
        matched = true;
        if (!records[detected.key]) records[detected.key] = [];
        for (const record of toRecords(rows, detected)) records[detected.key].push(record);
        (metadata[detected.key] ||= []).push(file.name + ' / ' + sheetName);
      }
      if (!matched) skipped.push(file.name + ': cabeçalhos não identificados');
    }
    const sources = {};
    for (const key of Object.keys(records)) {
      sources[key] = { files: metadata[key], importedAt: new Date().toISOString(), rows: compactRows(key, records[key]) };
    }
    if (!Object.keys(sources).length) throw new Error('Nenhuma planilha identificada' + (requestedKey ? ' para ' + specs[requestedKey].label : '') + '. ' + skipped.join('; '));
    return { sources, skipped };
  }
  function normalizeSources(value) {
    const result = {};
    for (const key of Object.keys(specs)) {
      const source = value?.[key];
      if (Array.isArray(source?.rows)) result[key] = { rows: source.rows.filter(Array.isArray), files: Array.isArray(source.files) ? source.files.map(text) : [], importedAt: text(source.importedAt) };
    }
    return result;
  }
  function noteDates(rows) {
    const byOrder = new Map(), byNote = new Map();
    function add(map, key, value) {
      if (key && value && (!map.has(key) || map.get(key) > value)) map.set(key, value);
    }
    for (const [order, note, date] of rows) {
      add(byOrder, order, date);
      add(byNote, note, date);
    }
    return { byOrder, byNote };
  }
  function unitCosts(sources) {
    return new Map((sources.stock?.rows || []).map(([material, quantity, value]) => [material, quantity > 0 ? value / quantity : 0]));
  }
  function stockQuantities(sources) {
    return new Map((sources.stock?.rows || []).map(([material, quantity]) => [material, number(quantity)]));
  }
  function stockDeposits(sources) {
    return new Map((sources.stock?.rows || []).map(row => [code(row[0]), Array.isArray(row[4]) ? row[4].map(text).filter(Boolean).join(' · ') : '']));
  }
  function classifyMaterialStatus(status, stockQuantity, requiredQuantity = 0) {
    const normalized = header(status);
    const available = number(stockQuantity);
    const required = Math.max(0, number(requiredQuantity));
    if (stockQuantity !== undefined && available > 0 && available + 1e-9 >= required) return 'EM ESTOQUE';
    if (/(COMPRAEMANDAMENTO|EMCOMPRA|EMPROCESSODECOMPRA|EMCOMPRAS)/.test(normalized)) return 'EM COMPRA';
    if (stockQuantity !== undefined) return 'SEM ESTOQUE';
    return '—';
  }
  function lookupMaterial(sources, orderNumber, materialCode) {
    const material = code(materialCode);
    const order = code(orderNumber);
    if (!material) return { material: '', descricao: '', situacaoOrigem: '', situacao: '—', quantidade: 0, valorUnitario: 0 };
    const planning = (sources.planningReservations?.rows || []).filter(row => code(row[1]) === material);
    const reservations = (sources.qppReservations?.rows || []).filter(row => code(row[1]) === material);
    const stock = (sources.stock?.rows || []).find(row => code(row[0]) === material);
    const exactPlanning = planning.filter(row => code(row[0]) === order);
    const exactReservations = reservations.filter(row => code(row[0]) === order);
    const description = exactPlanning.find(row => text(row[2]))?.[2]
      || planning.find(row => text(row[2]))?.[2]
      || stock?.[3]
      || reservations.find(row => text(row[3]))?.[3]
      || '';
    const original = exactPlanning.map(row => text(row[3])).filter(Boolean).join(' · ');
    let quantity = 1;
    if (exactPlanning.some(row => row[4] != null)) {
      quantity = exactPlanning.reduce((sum, row) => sum + number(row[4]), 0);
    } else if (exactReservations.length) {
      quantity = exactReservations.reduce((sum, row) => sum + number(row[2]), 0);
    }
    const stockQuantity = stock ? number(stock[1]) : 0;
    const status = classifyMaterialStatus(original, sources.stock ? stockQuantity : undefined, quantity);
    return {
      material: text(materialCode),
      descricao: text(description),
      situacaoOrigem: original,
      situacao: status,
      deposito: status === 'EM ESTOQUE' && Array.isArray(stock?.[4]) ? stock[4].join(' · ') : '',
      estoqueDisponivel: sources.stock ? stockQuantity : null,
      quantidade: Math.max(0, quantity),
      valorUnitario: stockQuantity > 0 ? Math.max(0, number(stock[2]) / stockQuantity) : 0
    };
  }
  function refreshMaterialStatuses(orders, sources) {
    const stock = stockQuantities(sources);
    const deposits = stockDeposits(sources);
    const hasStock = Boolean(sources.stock);
    const reservations = new Map();
    for (const [order, material, , status] of sources.planningReservations?.rows || []) {
      const key = [order, material].join('|');
      reservations.set(key, [reservations.get(key), status].filter(Boolean).join(' · '));
    }
    for (const order of orders) {
      for (const item of order.materials || []) {
        const material = code(item.material);
        const original = sources.planningReservations
          ? (reservations.get([code(order.ordem), material].join('|')) || '')
          : (item.situacaoOrigem || (!item.situacaoManual ? item.situacao : '') || '');
        delete item.situacaoManual;
        item.situacaoOrigem = original || '';
        item.estoqueDisponivel = material && hasStock ? (stock.get(material) || 0) : null;
        item.situacao = material ? classifyMaterialStatus(original, item.estoqueDisponivel ?? undefined, item.quantidade) : '—';
        item.deposito = item.situacao === 'EM ESTOQUE' ? (deposits.get(material) || '') : '';
      }
    }
  }
  function materialsByOrder(sources) {
    const stock = unitCosts(sources);
    const stockQuantity = stockQuantities(sources);
    const reserved = new Map((sources.qppReservations?.rows || []).map(([order, material, quantity]) => [[order, material].join('|'), quantity]));
    const ordersByMaterial = new Map(), items = new Map();
    for (const [order, material, description, status, quantity] of sources.planningReservations?.rows || []) {
      const identity = [order, material].join('|');
      let item = items.get(identity);
      if (!item) items.set(identity, item = { order, material, description: '', statuses: new Set(), quantity: 0, hasQuantity: false });
      item.description ||= description;
      if (status) item.statuses.add(status);
      if (quantity != null) { item.quantity += number(quantity); item.hasQuantity = true; }
      if (!ordersByMaterial.has(material)) ordersByMaterial.set(material, new Set());
      ordersByMaterial.get(material).add(order);
    }
    const result = new Map();
    for (const item of items.values()) {
      let quantity = item.quantity;
      if (!item.hasQuantity) {
        quantity = reserved.get([item.order, item.material].join('|'));
        if (quantity == null && ordersByMaterial.get(item.material).size === 1) quantity = reserved.get('|' + item.material);
        quantity = number(quantity);
      }
      if (!result.has(item.order)) result.set(item.order, []);
      const originalStatus = [...item.statuses].join(' · ');
      const available = sources.stock ? (stockQuantity.get(item.material) || 0) : null;
      result.get(item.order).push({ material: item.material, descricao: item.description, situacaoOrigem: originalStatus, situacao: classifyMaterialStatus(originalStatus, available ?? undefined, quantity), estoqueDisponivel: available, quantidade: quantity, valorUnitario: stock.get(item.material) || 0 });
    }
    return result;
  }
  function buildOrders(sources, group, previousOrders = [], changedKeys = []) {
    const systematic = group === 'systematic';
    const masterKey = systematic ? 'systematicOrders' : 'qppOrders';
    const operationKey = systematic ? 'systematicOperations' : 'qppOperations';
    if (!sources[masterKey]) return null;
    const changed = new Set(changedKeys);
    const previous = new Map(previousOrders.map(order => [code(order.ordem), order]));
    const operationsByOrder = new Map((sources[operationKey]?.rows || []).map(row => [row[0], row]));
    const notes = noteDates(sources.notes?.rows || []);
    const materials = systematic ? new Map() : materialsByOrder(sources);
    const costs = unitCosts(sources);
    const result = sources[masterKey].rows.map(row => {
      const record = Object.fromEntries(specs[masterKey].columns.map((field, index) => [field, row[index] || '']));
      const old = previous.get(record.ordem);
      const masterChanged = changed.has(masterKey) || !old;
      const order = { ...old, ordem: record.ordem };
      if (masterChanged) {
        Object.assign(order, {
          ordem: record.ordem, descricao: record.descricao, area: record.area, oficina: record.oficina, equipamento: record.equipamento,
          grupo: record.grupo, tipo: record.tipo, prioridade: record.prioridade, abc: record.abc,
          criticidade: old?.criticidade || record.criticidade, solicitante: record.solicitante,
          statusUsuario: record.statusUsuario, statusSistema: record.statusSistema,
          status: [record.statusUsuario, record.statusSistema].filter(Boolean).join(' · ')
        });
      }
      if ((changed.has(operationKey) || masterChanged) && (sources[operationKey] || !old)) {
        const operation = operationsByOrder.get(record.ordem);
        const duration = operation?.[1] || 0, hours = operation?.[2] || 0;
        order.duracao = duration;
        order.maoObra = duration > 0 ? hours / duration : operation?.[3] || 0;
        order.hh = hours;
      }
      if (!systematic && (changed.has('notes') || masterChanged) && (sources.notes || !old)) order.dataNota = notes.byOrder.get(record.ordem) || notes.byNote.get(record.nota) || '';
      const reservationChanged = changed.has('planningReservations') || changed.has('qppReservations');
      const stockChanged = changed.has('stock');
      if (!systematic && (reservationChanged || stockChanged || !old || !Array.isArray(old.materials))) {
        let entries = materials.get(record.ordem) || [];
        if (old && Array.isArray(old.materials) && stockChanged && !reservationChanged) {
          entries = old.materials.map(item => ({ ...item, valorUnitario: costs.get(code(item.material)) || 0 }));
        }
        order.materials = entries;
        order.custo = entries.reduce((sum, item) => sum + number(item.quantidade) * number(item.valorUnitario), 0);
      } else if (systematic && !old) {
        order.materials = [];
        order.custo = 0;
      }
      if (Array.isArray(order.materials)) {
        order.custo = order.custoManual != null ? number(order.custoManual) : order.materials.reduce((sum, item) => sum + number(item.quantidade) * number(item.valorUnitario), 0);
      }
      order.tipoOrdem = systematic ? 'SISTEMÁTICA' : 'NÃO SISTEMÁTICA';
      order.source = systematic ? 'sistematica' : 'complementares';
      if (!old) Object.assign(order, { qpp: systematic ? 'Rotina' : 'Não', observacoes: '', realizado: false });
      return order;
    });
    if (!systematic) refreshMaterialStatuses(result, sources);
    return result;
  }
  function clearGroup(sources, group) {
    const result = { ...sources };
    for (const key of groups[group] || []) delete result[key];
    return result;
  }
  global.PSMSapImport = Object.freeze({ specs, groups, readFiles, normalizeSources, buildOrders, clearGroup, code, dateISO, detectSheet, compactRows, toRecords, classifyMaterialStatus, refreshMaterialStatuses, lookupMaterial });
})(typeof window !== 'undefined' ? window : globalThis);
