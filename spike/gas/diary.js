const TODO_STATUSES = ['未開始', '進行中', '等待中', '完成', '取消'];

function checkedRequestId_(id) {
  if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id)) fail_('BAD_REQUEST', '需要合法的 requestId');
  return id;
}

function taipeiDate_(now) {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function diaryNextId_(items) {
  const id = items.reduce((max, item) => Math.max(max, item.id || 0), 0) + 1;
  if (!Number.isSafeInteger(id)) fail_('CORRUPT', '編號已超出範圍');
  return id;
}

function normalizedLog_(log) {
  if (!isObject_(log)) fail_('BAD_REQUEST', '需要日誌內容');
  const text = value => String(value ?? '').trim();
  const value = {
    date: text(log.date) || null, project: text(log.project), content: text(log.content),
    start: text(log.start) || null, end: text(log.end) || null, note: text(log.issue),
  };
  const errors = [];
  const date = value.date;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number(date.slice(0, 4)) < 100 || !photoDate_(date)) {
    errors.push('日期格式須為 YYYY-MM-DD');
  }
  if (!value.project) errors.push('專案為必填');
  if (!value.content) errors.push('工作內容為必填');
  if (value.start && !isValidTime(value.start)) errors.push('開始時間格式須為 HH:MM');
  if (value.end && !isValidTime(value.end)) errors.push('結束時間格式須為 HH:MM');
  if (!errors.length && value.start && value.end && value.end < value.start) errors.push('結束時間不能早於開始時間');
  if (errors.length) fail_('BAD_REQUEST', errors.join('、'));
  return value;
}

function updatedDiaryItem_(items, request) {
  if (!Number.isSafeInteger(request.id) || request.id <= 0 || !Object.hasOwn(request, 'baseUpdatedAt')
    || !(request.baseUpdatedAt === null || typeof request.baseUpdatedAt === 'string')) {
    fail_('BAD_REQUEST', '需要編號與原始更新時間');
  }
  const item = items.find(entry => entry.id === request.id);
  if (!item || item.deleted) fail_('NOT_FOUND', '找不到這一筆');
  if ((item.updatedAt ?? null) !== request.baseUpdatedAt) fail_('CONFLICT', '這筆資料已變更，請重新讀取後再操作');
  return item;
}

function nextUpdatedAt_(item, now) {
  const previous = Date.parse(item.updatedAt);
  return new Date(Number.isFinite(previous) ? Math.max(previous + 1, now) : now).toISOString();
}

function recordForDiary_(store, data, input) {
  const fields = pickRecordFields(input);
  for (const key of ['shift', 'severity', 'status']) {
    if (fields[key] === null) delete fields[key];
  }
  const errors = validateRecord(fields, Object.keys(fields), { full: true });
  if (errors.length) fail_('BAD_REQUEST', errors.join('、'));
  const norm = normalizeRecordFields(fields);
  const photos = norm.photos ?? [];
  if (photos.length) {
    const date = photoDate_(norm.date);
    const month = photoMonth_(date);
    const index = indexWork_(store, work => readPhotoIndex_(work, month, work.props.getProperty(PHOTO_INDEX_REV + month))) ?? {};
    for (const name of photos) {
      checkedPhoto_(date, name);
      const indexed = index[photoKey_(date, name)];
      const file = indexed?.full && photoFile_(store, date, name, 'full');
      if (!file || file.getId() !== indexed.full) fail_('BAD_REQUEST', '照片不在紀錄日期的索引內，請使用同一天上傳的照片');
    }
  }
  const severity = SEVERITY_ORDER[[10, 15, 20, Infinity].findIndex(limit => norm.duration <= limit)];
  const photoCaptions = Object.fromEntries(Object.entries(norm.photoCaptions ?? {})
    .filter(([name, caption]) => photos.includes(name) && typeof caption === 'string' && caption.trim())
    .map(([name, caption]) => [name, caption.trim().slice(0, 100)]));
  return {
    id: diaryNextId_(data.records), date: norm.date, shift: norm.shift ?? '早', time: norm.time,
    duration: norm.duration, equipment: norm.equipment, category: norm.category ?? '其他', problem: norm.problem,
    severity: norm.severity ?? severity, action: norm.action ?? '', rootCause: norm.rootCause ?? null,
    status: norm.status ?? '待處理', productCode: norm.productCode ?? null, materialCategory: norm.materialCategory ?? null,
    photos, updatedAt: null, deleted: false, deletedAt: null, photoCaptions,
  };
}

function applyDiaryChange_(store, data, request, now) {
  switch (request.action) {
    case 'addLog': {
      const item = { id: diaryNextId_(data.logs), ...normalizedLog_(request.log), updatedAt: null };
      data.logs.push(item);
      return item;
    }
    case 'setTodoStatus': {
      const item = updatedDiaryItem_(data.todos, request);
      const status = typeof request.status === 'string' ? request.status.trim() : '';
      if (!TODO_STATUSES.includes(status)) fail_('BAD_REQUEST', '待辦狀態不合法');
      Object.assign(item, {
        status, done: status === '完成' ? String(item.done ?? '').trim() || taipeiDate_(now) : null,
        updatedAt: nextUpdatedAt_(item, now),
      });
      return item;
    }
    case 'addRecord': {
      const item = recordForDiary_(store, data, request.record);
      data.records.push(item);
      return item;
    }
    case 'setRecordStatus': {
      const item = updatedDiaryItem_(data.records, request);
      const errors = validateRecord({ status: request.status }, ['status']);
      if (errors.length) fail_('BAD_REQUEST', errors.join('、'));
      Object.assign(item, { status: request.status, updatedAt: nextUpdatedAt_(item, now) });
      return item;
    }
  }
}

function mutateDiary_(store, request, deviceId) {
  const key = requestKey_(deviceId, checkedRequestId_(request.requestId));
  const props = store.props;
  recoverAppend_(store);
  const now = Date.now();
  const previous = readPropertyJson_(props.getProperty(key));
  if (previous && !validRequestResult_(previous)) fail_('CORRUPT', '去重資料結構不合法');
  if (previous && now - previous.at < REQUEST_MS) {
    if (previous.result.action !== request.action) fail_('BAD_REQUEST', '這個 requestId 已用於其他操作');
    return previous.result;
  }
  const personal = ['addLog', 'setTodoStatus'].includes(request.action);
  const workspace = personal ? 'personal' : 'production';
  const { target, rev, data } = diaryWorkspace_(store, workspace);
  const item = applyDiaryChange_(store, data, request, now);
  const format = personal ? formatPersonal : formatProduction;
  const text = format(data, { now: new Date(now).toISOString() });
  const result = { action: request.action, id: item.id, updatedAt: item.updatedAt };
  if (request.action === 'setTodoStatus') result.done = item.done;
  const pending = { key, at: now, result, workspace, baseRev: rev, rev: digest_(text) };
  props.setProperty(APPEND_PENDING, JSON.stringify(pending));
  writeText_(store, target, text);
  finishAppend_(props, pending);
  return result;
}
