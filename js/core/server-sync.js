(function (global) {
  'use strict';

  const clientId = global.crypto?.randomUUID?.() || `psm-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let client = null;
  let channel = null;
  let config = null;
  let getSnapshot = null;
  let onSnapshot = null;
  let getUser = null;
  let canApplyRemote = () => true;
  let reading = false;
  let refreshNeeded = false;
  let ready = false;
  let started = false;
  let applyingRemote = false;
  let saving = false;
  let saveTimer = 0;
  let retryTimer = 0;
  let pollTimer = 0;
  let reconnectTimer = 0;
  let realtimeConnected = false;
  let pending = null;
  let lastRevision = 0;
  let lastUpdatedAt = '';
  let baseSnapshot = null;
  let localBaseline = null;
  let baselineMatchesServer = false;
  let lastStatus='';

  function emit(state, text, extra = {}) {
    lastStatus=state;
    global.dispatchEvent(new CustomEvent('psm:sync-status', {
      detail: { state, text, ...extra }
    }));
  }

  function clean(value) {
    return String(value ?? '').trim();
  }

  function resolvedConfig() {
    const source = global.PSM_SERVER_CONFIG || {};
    return {
      url: clean(source.url),
      publishableKey: clean(source.publishableKey),
      workspaceId: clean(source.workspaceId) || 'psm-analytics-main',
      table: clean(source.table) || 'psm_shared_state',
      saveDebounceMs: Math.max(150, Number(source.saveDebounceMs) || 900),
      pollIntervalMs: Math.max(5000, Number(source.pollIntervalMs) || 30000)
    };
  }

  function isConfigured() {
    const value = resolvedConfig();
    return /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(value.url)
      && value.publishableKey.length > 20
      && !/COLE_AQUI|YOUR_|EXEMPLO/i.test(value.publishableKey);
  }

  function cloneSnapshot(value) {
    if (value === undefined) return undefined;
    try { return global.structuredClone ? global.structuredClone(value) : JSON.parse(JSON.stringify(value)); }
    catch { return value; }
  }

  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function valuesEqual(left, right) {
    if (left === right) return true;
    if (typeof left !== typeof right || left === null || right === null) return false;
    if (Array.isArray(left) || Array.isArray(right)) {
      return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => valuesEqual(item, right[index]));
    }
    if (isPlainObject(left) && isPlainObject(right)) {
      const leftKeys = Object.keys(left), rightKeys = Object.keys(right);
      return leftKeys.length === rightKeys.length && leftKeys.every(key => Object.prototype.hasOwnProperty.call(right, key) && valuesEqual(left[key], right[key]));
    }
    return false;
  }

  function arrayItemKey(item, path) {
    if (!isPlainObject(item)) return '';
    if (clean(item.dailyArchiveKey)) return `ARCHIVE:${clean(item.dailyArchiveKey)}`;
    if (item.year && item.week !== undefined) return `WEEK:${item.year}:${item.week}`;
    if (clean(item.id)) return `ID:${clean(item.id)}`;
    if (item.week !== undefined && item.week !== null) return `WEEK:${item.week}`;
    if (clean(item.ordem)) return `ORDER:${clean(item.ordem).toUpperCase()}`;
    if (clean(item.area) && clean(item.oficina)) return `CAPACITY:${clean(item.area).toUpperCase()}|${clean(item.oficina).toUpperCase()}`;
    if (path[path.length - 1] === 'materials' && clean(item.material)) return `MATERIAL:${clean(item.material)}`;
    if (clean(item.date) && (clean(item.tag) || clean(item.what) || clean(item.os))) return `ACTION:${clean(item.date)}|${clean(item.tag).toUpperCase()}|${clean(item.what).toUpperCase()}|${clean(item.os).toUpperCase()}`;
    if (path[path.length - 1] === 'days' && clean(item.date)) return `DAY:${clean(item.date)}`;
    return '';
  }

  function keyedArrayMap(items, path) {
    const map = new Map();
    for (const item of items) {
      const key = arrayItemKey(item, path);
      if (!key || map.has(key)) return null;
      map.set(key, item);
    }
    return map;
  }

  function mergeKeyedArrays(base, local, remote, path) {
    const baseMap = keyedArrayMap(base, path), localMap = keyedArrayMap(local, path), remoteMap = keyedArrayMap(remote, path);
    if (!baseMap || !localMap || !remoteMap) {
      if(base.length===local.length&&base.length===remote.length)
        return local.map((item,index)=>mergeSnapshotValue(base[index],item,remote[index],[...path,String(index)]));
      return cloneSnapshot(local);
    }
    const orderedKeys = [...new Set([...remoteMap.keys(), ...localMap.keys()])];
    const merged = [];
    orderedKeys.forEach(key => {
      const hasBase = baseMap.has(key), hasLocal = localMap.has(key), hasRemote = remoteMap.has(key);
      const baseValue = baseMap.get(key), localValue = localMap.get(key), remoteValue = remoteMap.get(key);
      if (!hasLocal && !hasRemote) return;
      if (!hasLocal) {
        // Uma exclusão local só vence quando o outro usuário não alterou o mesmo registro.
        if (!hasBase || !valuesEqual(remoteValue, baseValue)) merged.push(cloneSnapshot(remoteValue));
        return;
      }
      if (!hasRemote) {
        // Preserva uma edição local concorrente em vez de apagá-la silenciosamente.
        if (!hasBase || !valuesEqual(localValue, baseValue)) merged.push(cloneSnapshot(localValue));
        return;
      }
      merged.push(mergeSnapshotValue(baseValue, localValue, remoteValue, [...path, key]));
    });
    return merged;
  }

  function mergeSnapshotValue(base, local, remote, path = []) {
    if (valuesEqual(local, remote)) return cloneSnapshot(local);
    if (valuesEqual(local, base)) return cloneSnapshot(remote);
    if (valuesEqual(remote, base)) return cloneSnapshot(local);
    if (Array.isArray(local) && Array.isArray(remote)) {
      const baseArray = Array.isArray(base) ? base : [];
      const keyed = local.every(isPlainObject) && remote.every(isPlainObject) && baseArray.every(isPlainObject);
      return keyed ? mergeKeyedArrays(baseArray, local, remote, path) : cloneSnapshot(local);
    }
    if (isPlainObject(local) && isPlainObject(remote)) {
      const baseObject = isPlainObject(base) ? base : {};
      const merged = {};
      const keys = [...new Set([...Object.keys(baseObject), ...Object.keys(remote), ...Object.keys(local)])];
      keys.forEach(key => {
        const hasBase = Object.prototype.hasOwnProperty.call(baseObject, key);
        const hasLocal = Object.prototype.hasOwnProperty.call(local, key);
        const hasRemote = Object.prototype.hasOwnProperty.call(remote, key);
        if (!hasLocal && !hasRemote) return;
        if (!hasLocal) {
          if (!hasBase || !valuesEqual(remote[key], baseObject[key])) merged[key] = cloneSnapshot(remote[key]);
          return;
        }
        if (!hasRemote) {
          if (!hasBase || !valuesEqual(local[key], baseObject[key])) merged[key] = cloneSnapshot(local[key]);
          return;
        }
        merged[key] = mergeSnapshotValue(baseObject[key], local[key], remote[key], [...path, key]);
      });
      return merged;
    }
    // Se os dois alteraram exatamente o mesmo campo, prevalece a edição que está sendo enviada.
    return cloneSnapshot(local);
  }

  function mergeSnapshots(base, local, remote) {
    return mergeSnapshotValue(base || {}, local || {}, remote || {}, []);
  }

  function stabilizeMergedSnapshot(snapshot) {
    const plants = snapshot?.proman?.plants;
    if (!isPlainObject(plants)) return snapshot;
    Object.values(plants).forEach(plant => {
      if (!Array.isArray(plant?.records)) return;
      plant.records.forEach(record => {
        const status = clean(record?.status).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
        if (clean(record?.completionDate) || record?.realizado === true || status.includes('CONCLU')) {
          record.status = 'CONCLUÍDA';
          record.realizado = true;
        }
      });
    });
    return snapshot;
  }

  async function readLatestRow(metadataOnly=false) {
    if (!client || !config) return null;
    const { data, error } = await client
      .from(config.table)
      .select(metadataOnly?'revision':'workspace_id,payload,revision,updated_at,updated_by,client_id')
      .eq('workspace_id', config.workspaceId)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  }

  async function fetchLatest(options = {}) {
    if (!client || !config || reading) return null;
    if(!options.initial&&(saving||pending||!canApplyRemote())){refreshNeeded=true;return null;}
    reading=true;
    try{
    if(!options.initial&&!options.force&&!refreshNeeded){
      const metadata=await readLatestRow(true);
      if(!metadata||Number(metadata.revision)<=lastRevision){
        if(metadata&&lastStatus==='error')emit('online',`Servidor conectado · revisão ${lastRevision}`,{revision:lastRevision});
        return metadata;
      }
    }
    const data = await readLatestRow();
    if (!data?.payload) return null;
    if(!options.initial&&(saving||pending||!canApplyRemote())){refreshNeeded=true;return null;}

    const revision = Number(data.revision) || 0;
    if (!options.initial && !options.force && !refreshNeeded && revision && revision <= lastRevision) return data;

    applyingRemote = true;
    try {
      await onSnapshot?.(data.payload, {
        initial: Boolean(options.initial),
        revision,
        updatedAt: data.updated_at,
        updatedBy: data.updated_by || ''
      });
      lastRevision = revision;
      lastUpdatedAt = data.updated_at || lastUpdatedAt;
      baseSnapshot = cloneSnapshot(data.payload);
      localBaseline = cloneSnapshot(getSnapshot?.()||data.payload);
      baselineMatchesServer=true;
      refreshNeeded=false;
    } finally {
      applyingRemote = false;
    }

    const suffix = data.updated_by ? ` por ${data.updated_by}` : '';
    emit('online', options.initial ? `Dados carregados do servidor · revisão ${revision}` : `Atualizado${suffix} · revisão ${revision}`, { revision });
    return data;
    }finally{
      reading=false;
      if(pending&&ready&&!saveTimer&&!saving)saveTimer=global.setTimeout(()=>flush().catch(()=>{}),config.saveDebounceMs);
    }
  }

  async function fetchLatestAfterPending(options = {}) {
    // Nunca substitui uma alteração local que ainda está sendo enviada.
    // Se já houver um envio em andamento, uma próxima notificação/foco fará a leitura.
    if (saving||reading||!canApplyRemote()) {refreshNeeded=true;return null;}
    if (pending) await flush();
    if (saving || pending) return null;
    return fetchLatest(options);
  }

  function waitForSubscription(targetChannel) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timeout = global.setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('Tempo esgotado ao conectar ao servidor em tempo real.'));
      }, 12000);

      targetChannel.subscribe(status => {
        if (settled) {
          if (channel === targetChannel && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED')) {
            channel = null;
            realtimeConnected = false;
            client?.removeChannel?.(targetChannel).catch(() => {});
            emit('online', `Servidor conectado · revisão ${lastRevision} · atualização automática ativa`, {
              revision: lastRevision,
              realtime: false
            });
            scheduleRealtimeReconnect();
          }
          return;
        }
        if (status === 'SUBSCRIBED') {
          settled = true;
          global.clearTimeout(timeout);
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          settled = true;
          global.clearTimeout(timeout);
          reject(new Error('Não foi possível abrir o canal em tempo real.'));
        }
      });
    });
  }

  function createRealtimeChannel() {
    return client
      .channel(`psm-shared-${config.workspaceId}`)
      .on('broadcast', { event: 'data-updated' }, message => {
        const payload = message?.payload || {};
        if (payload.workspaceId !== config.workspaceId || payload.clientId === clientId) return;
        refreshNeeded=true;
        fetchLatestAfterPending().catch(error => {
          console.error('Falha ao receber atualização do servidor.', error);
          emit('error', 'Falha ao receber atualização');
        });
      });
  }

  function scheduleRealtimeReconnect() {
    if (!ready || realtimeConnected || reconnectTimer) return;
    reconnectTimer = global.setTimeout(() => {
      reconnectTimer = 0;
      connectRealtime().catch(() => {});
    }, 30000);
  }

  async function connectRealtime() {
    if (!client || !config || realtimeConnected) return realtimeConnected;
    const nextChannel = createRealtimeChannel();
    channel = nextChannel;
    try {
      await waitForSubscription(nextChannel);
      if (channel !== nextChannel) return false;
      realtimeConnected = true;
      emit('online', `Servidor conectado · revisão ${lastRevision} · tempo real ativo`, { revision: lastRevision, realtime: true });
      return true;
    } catch (error) {
      console.warn('Canal em tempo real indisponível; atualização periódica continuará ativa.', error);
      if (channel === nextChannel) channel = null;
      realtimeConnected = false;
      try { await client.removeChannel?.(nextChannel); } catch {}
      emit('online', `Servidor conectado · revisão ${lastRevision} · atualização automática ativa`, {
        revision: lastRevision,
        realtime: false
      });
      scheduleRealtimeReconnect();
      return false;
    }
  }

  function startPolling() {
    global.clearInterval(pollTimer);
    pollTimer = global.setInterval(() => {
      // Consulta apenas a revisão quando não há uma atualização pendente.
      if (!ready || saving) return;
      fetchLatestAfterPending()
        .catch(error => {
          console.error('Falha na atualização periódica.', error);
          emit('error', 'Sem conexão — cópia local preservada', { error: error?.message || String(error) });
        });
    }, config.pollIntervalMs);
  }

  async function writeSnapshot(snapshot, updatedBy = '', expectedRevision = lastRevision) {
    const row = {
      workspace_id: config.workspaceId,
      payload: snapshot,
      updated_by: clean(updatedBy).slice(0, 160) || null,
      client_id: clientId
    };
    let result;
    if (expectedRevision > 0) {
      result = await client
        .from(config.table)
        .update(row)
        .eq('workspace_id', config.workspaceId)
        .eq('revision', expectedRevision)
        .select('revision,updated_at')
        .maybeSingle();
    } else {
      result = await client
        .from(config.table)
        .insert(row)
        .select('revision,updated_at')
        .single();
    }
    const { data, error } = result;
    if (error?.code==='23505'&&expectedRevision===0)return {conflict:true};
    if (error) throw error;
    if (!data && expectedRevision > 0) return { conflict: true };

    lastRevision = Number(data?.revision) || lastRevision;
    lastUpdatedAt = data?.updated_at || lastUpdatedAt;
    baseSnapshot = cloneSnapshot(snapshot);
    if (channel && realtimeConnected) {
      channel.send({
        type: 'broadcast',
        event: 'data-updated',
        payload: { workspaceId: config.workspaceId, clientId, revision: lastRevision }
      }).catch(() => {});
    }
    return { ...data, conflict: false };
  }

  function scheduleRetry() {
    global.clearTimeout(retryTimer);
    retryTimer = global.setTimeout(() => {
      retryTimer = 0;
      flush().catch(() => {});
    }, 5000);
  }

  async function flush() {
    global.clearTimeout(saveTimer);
    saveTimer = 0;
    if (!ready || saving || reading || !pending) return false;
    global.clearTimeout(retryTimer);
    retryTimer=0;

    const job = pending;
    pending = null;
    // A serialização de bases grandes acontece somente depois do debounce,
    // fora do clique/digitação que solicitou o salvamento.
    const localSnapshot = cloneSnapshot(job.snapshot);
    if (valuesEqual(localSnapshot,localBaseline)) {
      emit('online', `Dados sincronizados · revisão ${lastRevision}`, { revision: lastRevision });
      if(refreshNeeded&&canApplyRemote())global.setTimeout(()=>fetchLatestAfterPending({force:true}).catch(()=>{}),0);
      return false;
    }
    saving = true;
    emit('saving', 'Salvando no servidor…');
    try {
      let mergedSnapshot = localSnapshot;
      let mergeBase = cloneSnapshot(localBaseline||baseSnapshot) || {};
      let saved = false;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const remoteRow = await readLatestRow();
        const remoteSnapshot = cloneSnapshot(remoteRow?.payload) || {};
        const remoteRevision = Number(remoteRow?.revision) || 0;
        const unchangedServer=attempt===0&&baselineMatchesServer&&valuesEqual(remoteSnapshot,baseSnapshot);
        if (!unchangedServer&&!valuesEqual(remoteSnapshot, mergeBase)) mergedSnapshot = mergeSnapshots(mergeBase, mergedSnapshot, remoteSnapshot);
        mergedSnapshot = stabilizeMergedSnapshot(mergedSnapshot);
        mergeBase = remoteSnapshot;
        const result = await writeSnapshot(mergedSnapshot, job.updatedBy, remoteRevision);
        if (result?.conflict) continue;
        saved = true;
        break;
      }
      if (!saved) throw new Error('Outra atualização chegou ao mesmo tempo. Tentando novamente.');
      localBaseline=localSnapshot;
      baselineMatchesServer=valuesEqual(mergedSnapshot,localSnapshot);
      if (!pending && !valuesEqual(mergedSnapshot, localSnapshot) && canApplyRemote()) {
        applyingRemote = true;
        try {
          await onSnapshot?.(cloneSnapshot(mergedSnapshot), {
            initial: false,
            merged: true,
            revision: lastRevision,
            updatedAt: lastUpdatedAt,
            updatedBy: job.updatedBy || ''
          });
          localBaseline=cloneSnapshot(getSnapshot?.()||mergedSnapshot);
          baselineMatchesServer=true;
          refreshNeeded=false;
        } finally {
          applyingRemote = false;
        }
      }
      else if (!valuesEqual(mergedSnapshot,localSnapshot))refreshNeeded=true;
      emit('online', `Dados salvos no servidor · revisão ${lastRevision}`, { revision: lastRevision });
      return true;
    } catch (error) {
      console.error('Falha ao salvar no servidor.', error);
      if (!pending) pending = job;
      emit('error', 'Sem conexão — cópia local preservada', { error: error?.message || String(error) });
      scheduleRetry();
      return false;
    } finally {
      saving = false;
      if (pending && ready && !saveTimer && !retryTimer) {
        saveTimer = global.setTimeout(() => flush().catch(() => {}), config.saveDebounceMs);
      }
      else if(refreshNeeded&&!pending&&canApplyRemote()){
        global.setTimeout(()=>fetchLatestAfterPending({force:true}).catch(()=>{}),0);
      }
    }
  }

  function queueSave(snapshot, updatedBy = '') {
    if (!isConfigured() || applyingRemote || !snapshot) return false;
    pending = { snapshot, updatedBy };
    if (!ready) return true;
    emit('saving', 'Alterações aguardando envio…');
    global.clearTimeout(saveTimer);
    saveTimer = global.setTimeout(() => flush().catch(() => {}), config.saveDebounceMs);
    return true;
  }

  async function refresh() {
    if (!client || !config) throw new Error('Servidor ainda não inicializado.');
    if(saving||reading||!canApplyRemote())throw new Error('Aguarde o fim da edição ou do salvamento e tente novamente.');
    emit('connecting', 'Buscando a revisão mais recente…');
    let data;
    try{data=await fetchLatestAfterPending({ initial: !ready, force: true });}
    catch(error){emit('error','Falha na atualização — cópia local preservada');throw error;}
    if (!data) {
      emit('error','Atualização pendente — tente novamente');
      throw new Error('Atualização pendente. Tente novamente.');
    }
    const wasReady = ready;
    ready = true;
    if (!wasReady) {
      startPolling();
      connectRealtime().catch(() => {});
    }
    emit('online', `Atualizado agora · revisão ${lastRevision}`, {
      revision: lastRevision,
      updatedAt: lastUpdatedAt,
      forced: true
    });
    return { revision: lastRevision, updatedAt: lastUpdatedAt };
  }

  async function start(options = {}) {
    if (started) return { configured: Boolean(client), ready };
    started = true;
    getSnapshot = options.getSnapshot;
    onSnapshot = options.onSnapshot;
    getUser = options.getUser;
    canApplyRemote=options.canApplyRemote||(()=>true);
    config = resolvedConfig();

    if (!isConfigured()) {
      started=false;
      emit('local', 'Servidor ainda não configurado');
      return { configured: false, ready: false };
    }
    if (!global.supabase?.createClient) {
      started=false;
      emit('error', 'Biblioteca do servidor não carregou');
      return { configured: true, ready: false };
    }

    emit('connecting', 'Conectando ao servidor…');
    try {
      client = global.supabase.createClient(config.url, config.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: {
          fetch: (input, init = {}) => global.fetch(input, { ...init, cache: 'no-store' })
        }
      });

      // Primeiro carrega a base via HTTP. Isso funciona mesmo quando uma rede
      // corporativa bloqueia o canal WebSocket usado pelo tempo real.
      const remote = await fetchLatest({ initial: true });
      ready = true;

      if (!remote) {
        const initialSnapshot = getSnapshot?.();
        if (initialSnapshot) {
          pending = null;
          emit('saving', 'Enviando a base inicial…');
          const result=await writeSnapshot(initialSnapshot, getUser?.() || 'Configuração inicial',0);
          if(result.conflict)await fetchLatest({initial:true});
          else {
            localBaseline=cloneSnapshot(initialSnapshot);
            baselineMatchesServer=true;
          }
        }
        emit('online', 'Servidor conectado', { revision: lastRevision });
      }

      startPolling();
      connectRealtime().catch(() => {});
      return { configured: true, ready: true, revision: lastRevision };
    } catch (error) {
      started=false;
      ready=false;
      console.error('Falha ao iniciar sincronização.', error);
      emit('error', 'Servidor indisponível — usando cópia local', { error: error?.message || String(error) });
      return { configured: true, ready: false, error };
    }
  }

  global.addEventListener('online', () => {
    if (!ready) return;
    fetchLatestAfterPending()
      .then(() => {
        if (!realtimeConnected) connectRealtime().catch(() => {});
      })
      .catch(() => scheduleRetry());
  });

  function refreshWhenVisible() {
    if (!ready || global.document?.visibilityState === 'hidden') return;
    fetchLatestAfterPending().catch(() => emit('error','Sem conexão — cópia local preservada'));
  }

  global.addEventListener('focus', refreshWhenVisible);
  global.addEventListener('pageshow', refreshWhenVisible);
  global.document?.addEventListener('visibilitychange', refreshWhenVisible);
  global.document?.addEventListener('focusout',()=>{if(refreshNeeded)global.setTimeout(refreshWhenVisible,700);});

  global.addEventListener('beforeunload', () => {
    if (pending && ready && !saving) flush().catch(() => {});
  });

  global.PSMServerSync = Object.freeze({
    start,
    refresh,
    queueSave,
    flush,
    isConfigured,
    isApplyingRemote: () => applyingRemote,
    isReady: () => ready,
    getStatus: () => ({ ready, revision: lastRevision, updatedAt: lastUpdatedAt, realtime: realtimeConnected })
  });
})(window);
