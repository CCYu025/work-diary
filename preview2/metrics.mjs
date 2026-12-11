import { createApi, newRunId } from '../spike/web/lib.mjs';
import { put, remove, rows } from './storage.mjs';

const timingFields = ['authMs', 'lockMs', 'driveReadMs', 'driveWriteMs', 'actionMs', 'totalMs',
  'folderMs', 'uploadMs', 'indexMs', 'fetchMs'];
const errors = ['AUTH', 'BAD_REQUEST', 'CONFLICT', 'CORRUPT', 'LOCK_TIMEOUT', 'NOT_FOUND', 'PHOTO_UPLOAD', 'PHOTO_FETCH'];
let lastAt = 0;

export function deviceSummary(agent, platform, touchPoints) {
  const type = /iPhone/.test(agent) ? 'iPhone'
    : /iPad/.test(agent) || (platform === 'MacIntel' && touchPoints > 1) ? 'iPad' : '其他';
  if (type === '其他') return type;
  const version = /(?:CPU(?: iPhone)? OS|iPhone OS) (\d{1,3}(?:_\d{1,3}){0,2})\b/.exec(agent)?.[1];
  return version ? type + ' iOS ' + version.replaceAll('_', '.') : type;
}

function metric(action, elapsed, result, upload) {
  const itemError = action === 'getPhotos' && Array.isArray(result?.data) ? result.data.find(item => item.error)?.error : null;
  const code = result?.error?.code ?? itemError?.code;
  const ok = result?.ok === true && !itemError;
  const connection = navigator.connection?.effectiveType;
  lastAt = Math.max(Date.now(), lastAt + 1);
  const entry = {
    at: new Date(lastAt).toISOString(), action, roundTripMs: result?.roundTripMs ?? elapsed,
    serverTiming: result?.timing ? Object.fromEntries(timingFields.filter(key => Number.isFinite(result.timing[key]))
      .map(key => [key, result.timing[key]])) : null,
    ok, errorCode: ok ? null : errors.includes(code) ? code : result ? 'UNKNOWN' : 'NETWORK',
    online: navigator.onLine, connection: ['slow-2g', '2g', '3g', '4g'].includes(connection) ? connection : null,
    standalone: Boolean(navigator.standalone || matchMedia('(display-mode: standalone)').matches),
    ua: deviceSummary(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
  };
  if (upload) {
    const { originalBytes, compressedBytes, compressMs, width, height } = upload;
    Object.assign(entry, { originalBytes, compressedBytes, compressMs, width, height });
  }
  return entry;
}

export function measuredApi(settings) {
  let flushing = false;
  let retryPending = false;
  let buffered = false;
  const memory = new Map();

  async function call(fields, upload, options) {
    const config = settings();
    const started = performance.now();
    let response;
    try {
      response = await createApi(config.url, config.token)({ ...fields, preview: true }, options);
      return response;
    } finally {
      const entry = metric(fields.action, performance.now() - started, response, upload);
      const key = entry.at + '/' + newRunId();
      try {
        await put('metrics', key, entry);
      } catch {
        memory.set(key, entry);
      }
      if (fields.action !== 'logMetrics') {
        if (flushing) buffered = true;
        else void flush(retryPending);
      }
    }
  }

  async function flush(force = true) {
    if (flushing || !navigator.onLine || !settings().token) return;
    flushing = true;
    try {
      const durable = await rows('metrics', 50).catch(() => []);
      const batch = [...durable, ...memory].slice(0, 50);
      if (!batch.length || (!force && batch.length < 10)) return;
      const result = await call({ action: 'logMetrics', requestId: newRunId(), entries: batch.map(([, entry]) => entry) },
        undefined, { keepalive: true });
      if (!result.ok) throw Error();
      await remove('metrics', durable.map(([key]) => key)).catch(error => {
        if (durable.length) throw error;
      });
      for (const [key] of batch) memory.delete(key);
      retryPending = false;
      // A batch call is measured too. It never triggers another batch on its own.
      if (batch.length === 50) buffered = true;
    } catch {
      retryPending = true;
    } finally {
      flushing = false;
      if (buffered && !retryPending) {
        buffered = false;
        void flush(false);
      }
    }
  }

  return { call, flush };
}
