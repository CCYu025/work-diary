import { loadSpikeSettings, newRunId, parseEnrollment, spikeSetupKey } from '../spike/web/lib.mjs';
import { measuredApi } from './metrics.mjs';
import { put, remove, rows, stored } from './storage.mjs';

export const livePaths = new Set(['/p/today', '/l/new', '/l/records']);

export function classifyHash(hash) {
  if (hash.startsWith('#enroll=')) return { kind: 'enroll' };
  const [path, ...query] = hash.startsWith('#/') ? hash.slice(1).split('?') : ['/'];
  return { kind: 'route', path, params: new URLSearchParams(query.join('?')) };
}

export function liveRoute(ctx) {
  return livePaths.has(ctx.path) && !(ctx.path === '/l/new' && ctx.params.has('edit'));
}

export function errorMessage(error) {
  if (error?.code === 'AUTH') return '裝置註冊已失效，請重新註冊。';
  if (error?.code === 'NETWORK' || error instanceof TypeError) return '連線失敗，請確認網路與 TEST API 部署。';
  if (error?.code === 'CONFLICT') return error.message;
  if (['BAD_REQUEST', 'NOT_FOUND', 'LOCK_TIMEOUT', 'PHOTO_UPLOAD', 'PHOTO_FETCH'].includes(error?.code)) return error.message;
  return 'TEST 暫時無法完成操作，請稍後重試。';
}

export function parseBootstrap(data) {
  const parse = part => JSON.parse(part.text.replace(/^\uFEFF/, ''));
  const personal = parse(data.personal);
  const production = parse(data.production);
  if (![personal.projects, personal.todos, personal.logs, production.records].every(Array.isArray)) {
    throw Error('TEST 資料結構不合法');
  }
  return { personal, production, rev: { personal: data.personal.rev, production: data.production.rev } };
}

function parseRecord(record) {
  return {
    ...record, time: record.time ?? '', minutes: record.duration, handling: record.action ?? '',
    cause: record.rootCause ?? '', photos: record.photos ?? [], updated: record.updatedAt ?? '',
  };
}

export function createLive(ctx, app) {
  const spikePath = new URL('../', location.href).pathname;
  const setupKey = spikeSetupKey(spikePath);
  let config = loadSpikeSettings(localStorage, spikePath);
  let snapshot;
  let loading;
  let attempted = false;
  let error;
  let busy = false;
  let cleaning = false;
  let cleanupRerun = false;
  let enrolling;
  const cleanup = new Map();
  const writeRequests = new Map();
  const measure = measuredApi(() => config);
  const scope = () => [config.url, config.createdAt ?? 'registered'].join('|');
  const registered = () => Boolean(config.url && config.token);
  const offline = () => !navigator.onLine || ctx.offline;
  const canWrite = () => registered() && snapshot && !offline() && !busy && !loading && error?.code !== 'AUTH';

  async function call(fields, upload, options) {
    let response;
    try {
      response = await measure.call(fields, upload, options);
    } catch {
      throw Object.assign(Error('連線失敗'), { code: 'NETWORK' });
    }
    if (!response.ok) throw Object.assign(Error(response.error?.message || 'TEST 請求失敗'), { code: response.error?.code });
    return response.data;
  }

  function redraw() {
    if (liveRoute(ctx) || ctx.path === '/enroll') ctx.render();
  }

  async function refresh() {
    if (!registered() || loading || busy) return loading;
    attempted = true;
    const cacheScope = scope();
    loading = (async () => {
      if (!snapshot) {
        const cached = await stored('snapshots', cacheScope).catch(() => undefined);
        if (cacheScope !== scope() || !registered()) return false;
        snapshot = cached;
        if (snapshot) redraw();
      }
      if (offline()) return false;
      try {
        const next = parseBootstrap(await call({ action: 'bootstrap' }));
        if (cacheScope !== scope() || !registered()) return false;
        snapshot = next;
        error = null;
        await put('snapshots', cacheScope, snapshot).catch(() => {});
        return true;
      } catch (failure) {
        if (cacheScope === scope()) error = failure;
        return false;
      }
    })();
    ctx.setReadOnly();
    try {
      return await loading;
    } finally {
      loading = null;
      redraw();
    }
  }

  function view() {
    const personal = snapshot?.personal;
    const production = snapshot?.production;
    const records = (production?.records ?? []).filter(record => !record.deleted).map(parseRecord);
    return {
      projects: personal?.projects ?? [],
      logs: (personal?.logs ?? []).map(item => ({ ...item, title: item.content })),
      todos: (personal?.todos ?? []).map(item => ({ ...item, title: item.content, completed: item.done })),
      records,
      equipmentMap: Object.fromEntries((production?.equipmentMap ?? []).map(row =>
        [row.equipment, [row.productCode, row.materialCategory]])),
    };
  }

  async function write(fields, apply, success) {
    if (!canWrite()) return false;
    const signature = JSON.stringify(fields);
    if (!writeRequests.has(signature)) writeRequests.set(signature, newRunId());
    busy = true;
    ctx.setReadOnly();
    let result;
    try {
      result = await call({ ...fields, requestId: writeRequests.get(signature) });
      writeRequests.delete(signature);
      apply?.(snapshot, result);
      await put('snapshots', scope(), snapshot).catch(() => {});
    } catch (failure) {
      if (failure.code !== 'NETWORK' && failure.code !== 'CORRUPT') writeRequests.delete(signature);
      if (failure.code === 'AUTH') {
        error = failure;
        redraw();
      }
      const retry = failure.code === 'CONFLICT' ? async () => {
        const updated = await refresh();
        ctx.toast(updated ? '已重新讀取，請確認後再操作。' : '重新讀取失敗', updated ? undefined : '重試', updated ? undefined : refresh);
      } : () => write(fields, apply, success);
      ctx.toast(errorMessage(failure), '重試', retry);
      return false;
    } finally {
      busy = false;
      ctx.setReadOnly();
    }
    success?.(result);
    return true;
  }

  function enroll(hash) {
    if (enrolling) return enrolling;
    enrolling = (async () => {
      ctx.go('#/enroll', { replace: true });
      try {
        const { code, url } = parseEnrollment(hash);
        const endpoint = url ?? config.url;
        if (!endpoint) throw Object.assign(Error('註冊連結缺少 API 站網址，請重新發碼。'), { code: 'BAD_REQUEST' });
        if (endpoint !== config.url) {
          config = { url: endpoint };
          snapshot = undefined;
          attempted = false;
          localStorage.setItem(setupKey, JSON.stringify(config));
        }
        const { token, createdAt } = await call({ action: 'enroll', code, deviceName: 'TEST 裝置' });
        config = { url: endpoint, token, createdAt };
        localStorage.setItem(setupKey, JSON.stringify(config));
        snapshot = undefined;
        attempted = false;
        error = null;
        ctx.go('#/', { replace: true });
        ctx.toast('這台裝置已完成 TEST 註冊');
      } catch (failure) {
        ctx.toast(failure.code === 'AUTH' ? '註冊碼無效或過期，請回到註冊站重新發碼。'
          : failure.code ? errorMessage(failure) : failure.message, '重試', () => enroll(hash));
      }
    })().finally(() => {
      enrolling = null;
      redraw();
    });
    redraw();
    return enrolling;
  }

  async function drainCleanup(hidden = false) {
    if (!registered() || offline()) return;
    if (cleaning) {
      cleanupRerun = true;
      return;
    }
    cleaning = true;
    try {
      const durable = await rows('cleanup').catch(() => []);
      const jobs = new Map([...durable, ...cleanup]);
      // Send sequentially so several cleanups do not contend for the data lock.
      for (const [key, job] of jobs) {
        if (job.scope !== scope()) continue;
        try {
          await call(job.fields, undefined, { keepalive: hidden });
        } catch (failure) {
          if (!['CONFLICT', 'NOT_FOUND'].includes(failure.code)) {
            if (!hidden) ctx.toast('暫時無法清除放棄的照片', '重試', () => drainCleanup());
            break;
          }
        }
        cleanup.delete(key);
        forgetUploads([key]);
        await remove('cleanup', [key]).catch(() => {});
      }
    } finally {
      cleaning = false;
      if (cleanupRerun) {
        cleanupRerun = false;
        void drainCleanup(hidden);
      }
    }
  }

  const activeKey = 'work-diary-preview-active-uploads';
  function activeUploads() {
    try { return JSON.parse(sessionStorage.getItem(activeKey) ?? '{}'); }
    catch { return {}; }
  }

  function saveActiveUploads(active) {
    try { sessionStorage.setItem(activeKey, JSON.stringify(active)); }
    catch { /* Cleanup still uses IndexedDB and the server's orphan scan. */ }
  }

  function trackUpload(photo) {
    const jobs = activeUploads();
    if (Object.hasOwn(jobs, photo.requestId)) return jobs[photo.requestId];
    const job = {
      scope: scope(),
      fields: { action: 'deletePhoto', date: photo.date, name: photo.name,
        uploadRequestId: photo.requestId, requestId: newRunId() },
    };
    jobs[photo.requestId] = job;
    saveActiveUploads(jobs);
    return job;
  }

  function forgetUploads(keys) {
    const jobs = activeUploads();
    for (const key of keys) delete jobs[key];
    saveActiveUploads(jobs);
  }

  function recoverUploads() {
    for (const [key, job] of Object.entries(activeUploads())) cleanup.set(key, job);
  }

  async function discard(photos, hidden = false) {
    await Promise.all(photos.filter(photo => photo.sent).map(photo => {
      const key = photo.requestId;
      const job = trackUpload(photo);
      cleanup.set(key, job);
      const saved = put('cleanup', key, job).catch(() => {});
      if (!hidden || offline()) return saved;
      // Schedule keepalive before the browser suspends this page.
      return Promise.all([saved, call(job.fields, undefined, { keepalive: true }).catch(() => null)])
        .then(async ([, result]) => {
          if (!result) return;
          cleanup.delete(key);
          forgetUploads([key]);
          await remove('cleanup', [key]).catch(() => {});
        });
    }));
    if (!hidden) await drainCleanup();
  }

  function afterRender() {
    if (liveRoute(ctx) && !attempted && registered()) void refresh();
  }

  function syncRegistration(event) {
    if ((event.key !== null && event.key !== setupKey) || busy || enrolling || ctx.uploads.length) return;
    const next = loadSpikeSettings(localStorage, spikePath);
    if (next.url === config.url && next.token === config.token) return;
    config = next;
    snapshot = undefined;
    error = null;
    attempted = false;
    redraw();
    connect();
  }

  function connect({ refreshNow = false } = {}) {
    void drainCleanup();
    void measure.flush();
    if (liveRoute(ctx) && (refreshNow || !attempted)) void refresh();
  }

  return {
    afterRender, call, canWrite, connect, discard, enroll, forgetUploads, offline, recoverUploads, refresh, registered,
    scope, syncRegistration, trackUpload, view, write,
    flush: () => measure.flush(),
    get snapshot() { return snapshot; },
    get loading() { return Boolean(loading); },
    get busy() { return busy; },
    get error() { return error; },
    get enrolling() { return Boolean(enrolling); },
    updateBusy() {
      const status = app.querySelector('#write-state');
      if (status) status.textContent = busy ? '正在儲存…' : '';
    },
  };
}
