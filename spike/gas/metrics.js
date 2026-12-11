const METRIC_ACTIONS = ['enroll', 'bootstrap', 'addLog', 'setTodoStatus', 'addRecord', 'setRecordStatus',
  'uploadPhoto', 'deletePhoto', 'getPhotos', 'logMetrics'];
const METRIC_ERRORS = ['AUTH', 'BAD_REQUEST', 'CONFLICT', 'CORRUPT', 'LOCK_TIMEOUT', 'NOT_FOUND',
  'PHOTO_UPLOAD', 'PHOTO_FETCH', 'NETWORK', 'UNKNOWN'];
const METRIC_TIMINGS = ['authMs', 'lockMs', 'driveReadMs', 'driveWriteMs', 'actionMs', 'totalMs',
  'folderMs', 'uploadMs', 'indexMs', 'fetchMs'];
const METRIC_PHOTO_FIELDS = ['originalBytes', 'compressedBytes', 'compressMs', 'width', 'height'];

function metricNumber_(value) {
  return Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}

function metricEntry_(entry) {
  const fields = ['at', 'action', 'roundTripMs', 'serverTiming', 'ok', 'errorCode', 'online', 'connection', 'standalone', 'ua'];
  if (!isObject_(entry) || !METRIC_ACTIONS.includes(entry.action)) fail_('BAD_REQUEST', '量測操作不合法');
  if (entry.action === 'uploadPhoto') fields.push(...METRIC_PHOTO_FIELDS);
  if (Object.keys(entry).length !== fields.length || !fields.every(key => Object.hasOwn(entry, key))
    || typeof entry.at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(entry.at)
    || !Number.isFinite(Date.parse(entry.at)) || new Date(entry.at).toISOString() !== entry.at
    || !metricNumber_(entry.roundTripMs) || !['ok', 'online', 'standalone'].every(key => typeof entry[key] === 'boolean')
    || (entry.ok ? entry.errorCode !== null : !METRIC_ERRORS.includes(entry.errorCode))
    || ![null, 'slow-2g', '2g', '3g', '4g'].includes(entry.connection)
    || typeof entry.ua !== 'string' || !/^(?:(?:iPhone|iPad)(?: iOS \d{1,3}(?:\.\d{1,3}){0,2})?|其他)$/.test(entry.ua)
    || !(entry.serverTiming === null || (isObject_(entry.serverTiming)
      && Object.entries(entry.serverTiming).every(([key, value]) => METRIC_TIMINGS.includes(key) && metricNumber_(value))))
    || (entry.action === 'uploadPhoto' && !METRIC_PHOTO_FIELDS.every(key => metricNumber_(entry[key])))) {
    fail_('BAD_REQUEST', '量測欄位或內容不合法');
  }
  return Object.fromEntries(fields.map(key => [key, entry[key]]));
}

function metricsTarget_(store, date, create = false) {
  const dir = folder_(store, ['system', 'logs'], create);
  const name = 'metrics-' + date + '.jsonl';
  return { dir, name, file: fileIn_(store, dir, name) };
}

function metricsText_(store, file) {
  return file ? raw_(store, file).text : '';
}

function logMetrics_(store, request) {
  checkedRequestId_(request.requestId);
  if (!Array.isArray(request.entries) || !request.entries.length || request.entries.length > 50) {
    fail_('BAD_REQUEST', '每批量測需有 1 至 50 筆');
  }
  const days = new Map();
  for (const input of request.entries) {
    const entry = metricEntry_(input);
    const date = taipeiDate_(Date.parse(entry.at)).replace(/-/g, '');
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(JSON.stringify(entry));
  }

  // All web app executions run as the deployer. A separate user lock serializes only the metrics file writes.
  const lock = LockService.getUserLock();
  if (!lock.tryLock(5000)) fail_('LOCK_TIMEOUT', '量測暫時無法寫入');
  try {
    let appended = 0;
    for (const [date, lines] of days) {
      const target = metricsTarget_(store, date, true);
      const text = metricsText_(store, target.file);
      const existing = new Set(text.split('\n'));
      const fresh = [...new Set(lines)].filter(line => !existing.has(line));
      if (!fresh.length) continue;
      writeText_(store, target, text + fresh.join('\n') + '\n');
      appended += fresh.length;
    }
    return { appended };
  } finally {
    lock.releaseLock();
  }
}

function readMetrics_(store, date) {
  const compact = photoDate_(date);
  if (!compact) fail_('BAD_REQUEST', '請提供 YYYY-MM-DD 或 YYYYMMDD 日期');
  const text = metricsText_(store, metricsTarget_(store, compact).file);
  return { date: compact, entries: text.split('\n').filter(Boolean).map(line => metricEntry_(json_(line, 'CORRUPT'))) };
}
