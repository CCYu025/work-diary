function properties_() {
  return PropertiesService.getScriptProperties();
}

function owner_() {
  const active = Session.getActiveUser().getEmail();
  return Boolean(active && active === Session.getEffectiveUser().getEmail());
}

function digest_(value) {
  return hashHex_(value, input => typeof input === 'string'
    ? Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8)
    : Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input));
}

function randomSecret_() {
  return digest_(Array.from({ length: 3 }, () => Utilities.getUuid()).join(':'));
}

function withLock_(timing, run) {
  const lock = LockService.getScriptLock();
  const started = Date.now();
  const acquired = lock.tryLock(20000);
  timing.lockMs = Date.now() - started;
  if (!acquired) fail_('LOCK_TIMEOUT', '等待寫入鎖超過 20 秒');
  try {
    return run();
  } finally {
    lock.releaseLock();
  }
}

function collect_(iterator) {
  const items = [];
  while (iterator.hasNext()) items.push(iterator.next());
  return items;
}

function store_(props, timing) {
  const rootId = props.getProperty('ROOT_FOLDER_ID');
  if (!rootId) fail_('BAD_REQUEST', '尚未設定 TEST 根資料夾');
  return { props, timing, rootId, nodes: new Map() };
}

function drive_(store, phase, run) {
  const key = phase === 'write' ? 'driveWriteMs' : 'driveReadMs';
  const start = Date.now();
  try {
    return run();
  } finally {
    store.timing[key] = (store.timing[key] ?? 0) + Date.now() - start;
  }
}

function inside_(store, node) {
  const inside = drive_(store, 'read', () =>
    insideRoot_(node, store.rootId, value => value.getId(), value => collect_(value.getParents())));
  if (!inside) fail_('BAD_REQUEST', '檔案或資料夾不在 TEST 根資料夾內');
  return node;
}

function one_(iterator) {
  const node = iterator.hasNext() ? iterator.next() : null;
  if (iterator.hasNext()) fail_('CORRUPT', '雲端硬碟存在重複的檔案或資料夾名稱');
  return node;
}

function root_(store) {
  if (!store.root) {
    store.root = drive_(store, 'read', () => {
      const root = DriveApp.getFolderById(store.rootId);
      if (root.isTrashed()) fail_('NOT_FOUND', 'TEST 根資料夾在垃圾桶');
      return root;
    });
  }
  return store.root;
}

function cachedNode_(store, path, kind) {
  if (store.nodes.has(path)) return store.nodes.get(path);
  const key = 'ID_' + path;
  const value = store.props.getProperty(key);
  const prefix = store.rootId + ':';
  if (!value?.startsWith(prefix)) return null;
  const id = value.slice(prefix.length);
  let node;
  try {
    node = drive_(store, 'read', () => {
      const found = kind === 'folder' ? DriveApp.getFolderById(id) : DriveApp.getFileById(id);
      return found.isTrashed() ? null : found;
    });
  } catch {
    node = null;
  }
  if (!node) {
    // Leave alone an ID published by another request while this one was resolving.
    if (store.props.getProperty(key) === value) store.props.deleteProperty(key);
    return null;
  }
  store.nodes.set(path, node);
  return node;
}

function rememberNode_(store, path, node) {
  store.props.setProperty('ID_' + path, store.rootId + ':' + drive_(store, 'read', () => node.getId()));
  store.nodes.set(path, node);
  return node;
}

function folder_(store, parts, create = false, refresh = false) {
  if (!parts.length) return root_(store);
  const path = parts.join('/');
  const cached = refresh ? null : cachedNode_(store, path, 'folder');
  if (cached) return cached;
  const parent = folder_(store, parts.slice(0, -1), create, refresh);
  if (!parent) return null;
  const name = parts[parts.length - 1];
  let node = drive_(store, 'read', () => one_(parent.getFoldersByName(name)));
  if (!node && create) node = drive_(store, 'write', () => parent.createFolder(name));
  return node ? rememberNode_(store, path, inside_(store, node)) : null;
}

function fileIn_(store, folder, name) {
  if (!folder) return null;
  const file = drive_(store, 'read', () => one_(folder.getFilesByName(name)));
  if (!file) return null;
  inside_(store, file);
  if (drive_(store, 'read', () => file.getMimeType()) === 'application/vnd.google-apps.shortcut') {
    fail_('BAD_REQUEST', '無法在 TEST 中使用捷徑');
  }
  return file;
}

function required_(file) {
  if (!file) fail_('NOT_FOUND', '找不到 TEST 檔案');
  return file;
}

function raw_(store, file) {
  const { text, bytes } = drive_(store, 'read', () => {
    const blob = required_(file).getBlob();
    return { text: blob.getDataAsString('UTF-8'), bytes: blob.getBytes() };
  });
  const rev = digest_(bytes);
  if (digest_(text) !== rev) fail_('CORRUPT', '檔案無法以 UTF-8 原樣讀取');
  return { text, rev };
}

function json_(text, code, allowBom = false) {
  if (typeof text !== 'string' || /[\uD800-\uDFFF]/u.test(text)) fail_(code, '需要有效的 UTF-8 JSON');
  let data;
  try {
    data = JSON.parse(allowBom ? text.replace(/^\uFEFF/, '') : text);
  } catch {
    fail_(code, '需要有效的 JSON，寫入時請移除 BOM');
  }
  return data;
}

function workspaceFile_(store, workspace, create = false) {
  if (!['system', 'personal', 'production'].includes(workspace)) fail_('BAD_REQUEST', '工作區不合法');
  const name = workspace === 'system' ? 'raw-test.json' : 'data.json';
  const path = workspace + '/' + name;
  const cached = cachedNode_(store, path, 'file');
  if (cached) return { file: cached };

  const dir = folder_(store, [workspace], create);
  const file = fileIn_(store, dir, name);
  if (file) rememberNode_(store, path, file);
  return { dir, name, path, file };
}

function writeText_(store, { dir, name, path, file }, text) {
  if (file) {
    drive_(store, 'write', () => file.setContent(text));
    return;
  }
  const created = drive_(store, 'write', () => dir.createFile(name, text, 'application/json'));
  if (path) rememberNode_(store, path, inside_(store, created));
}

function production_(store) {
  return diaryWorkspace_(store, 'production');
}

function diaryWorkspace_(store, workspace) {
  const target = workspaceFile_(store, workspace);
  const { text, rev } = raw_(store, target.file);
  return { target, rev, data: workspaceData_(text, workspace, 'CORRUPT', true) };
}


function workspaceData_(text, workspace, code, allowBom = false) {
  const data = json_(text, code, allowBom);
  const keys = workspace === 'production' ? ['records'] : ['projects', 'todos', 'logs'];
  if (!isObject_(data) || !keys.every(key => Array.isArray(data[key]))
    || (workspace === 'production' && data.equipmentMap !== undefined && !Array.isArray(data.equipmentMap))) {
    fail_(code, '資料結構不合法');
  }
  if (workspace === 'personal' && ![...data.todos, ...data.logs].every(item =>
    isObject_(item) && Number.isSafeInteger(item.id) && item.id > 0)) fail_(code, '個人資料結構不合法');
  if (workspace === 'production' && !data.records.every(record => isObject_(record)
    && Number.isSafeInteger(record.id) && record.id > 0 && photoDate_(record.date)
    && (record.photos == null || (Array.isArray(record.photos)
      && record.photos.every(name => typeof name === 'string'))))) {
    fail_(code, '產線紀錄結構不合法');
  }
  return data;
}

const DEVICE_TOUCH_MS = 12 * 60 * 60 * 1000;

function deviceKey_(hash) {
  return 'DEV_' + hash.slice(0, 16);
}

function readPropertyJson_(value) {
  return value === null || value === undefined ? null : json_(value, 'CORRUPT');
}

function validDevice_(device) {
  return isObject_(device) && typeof device.deviceId === 'string' && typeof device.deviceName === 'string'
    && typeof device.hash === 'string' && Number.isFinite(device.lastUsedAt) && Number.isFinite(device.createdAt);
}

function seenTime_(seen, device) {
  return seen?.deviceId === device.deviceId && Number.isFinite(seen.at) ? seen.at : 0;
}

function touchKey_(key) {
  return 'SEEN_' + key.slice(4);
}

function deviceActivity_(props, key, device, now) {
  if (now - device.lastUsedAt <= DEVICE_TOUCH_MS) return device.lastUsedAt;

  // The cache is a timestamp hint. DEV_ remains authoritative on every request.
  const seenKey = touchKey_(key);
  const cache = CacheService.getScriptCache();
  let seen = seenTime_(readPropertyJson_(cache.get(seenKey)), device);
  if (now - seen > DEVICE_TOUCH_MS) {
    const stored = props.getProperty(seenKey);
    seen = seenTime_(readPropertyJson_(stored), device);
    if (now - seen <= DEVICE_TOUCH_MS) cache.put(seenKey, stored, 300);
  }
  const lastUsedAt = Math.max(device.lastUsedAt, seen);
  if (now - lastUsedAt >= DEVICE_MS) fail_('AUTH', '裝置權杖無效或已過期');
  if (now - lastUsedAt <= DEVICE_TOUCH_MS) return lastUsedAt;

  // A lock-free read may refresh this separate key without recreating a revoked DEV_.
  const logged = JSON.stringify({ deviceId: device.deviceId, at: now });
  props.setProperty(seenKey, logged);
  cache.put(seenKey, logged, 300);
  return now;
}

function checkpointDevice_(props, auth) {
  if (auth.activity <= auth.device.lastUsedAt) return;
  const current = readPropertyJson_(props.getProperty(auth.key));
  if (current && current.deviceId === auth.device.deviceId && current.lastUsedAt < auth.activity) {
    props.setProperty(auth.key, JSON.stringify({ ...current, lastUsedAt: auth.activity }));
  }
}

function listDevices_(props) {
  const snapshot = props.getProperties();
  return Object.entries(snapshot).filter(([key]) => key.startsWith('DEV_')).map(([key, value]) => {
    const device = readPropertyJson_(value);
    if (!validDevice_(device)) fail_('CORRUPT', '裝置資料結構不合法');
    const seen = seenTime_(readPropertyJson_(snapshot[touchKey_(key)]), device);
    return { key, device: { ...device, lastUsedAt: Math.max(device.lastUsedAt, seen) } };
  });
}


function publicDevice_(device) {
  const { deviceId, deviceName, createdAt, lastUsedAt } = device;
  return { deviceId, deviceName, createdAt, lastUsedAt };
}

function registrationPage_() {
  return '<!doctype html><html lang="zh-Hant"><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>註冊 TEST 裝置</title><h1>註冊 TEST 裝置</h1>'
    + '<style>body{font:1rem system-ui,sans-serif;max-width:32rem;margin:2rem auto;padding:0 1rem}'
    + '#status{overflow-wrap:anywhere}#enroll:not([hidden]){display:flex;align-items:center;justify-content:center;'
    + 'box-sizing:border-box;min-height:48px;padding:.75rem 1rem;border-radius:.5rem;background:#1556a1;'
    + 'color:#fff;font-weight:700;text-align:center;text-decoration:none}</style>'
    + '<p>取得註冊碼後，請在十分鐘內按下方按鈕完成註冊。</p>'
    + '<button id="issue" type="button">發註冊碼</button><p id="status" role="status"></p>'
    + '<a id="enroll" target="_top" hidden>前往測試網頁註冊</a>'
    + '<script>const button = document.querySelector("#issue");'
    + 'const status = document.querySelector("#status"); const link = document.querySelector("#enroll");'
    + 'button.onclick = () => { button.disabled = true; link.hidden = true; status.textContent = "發碼中…";'
    + 'google.script.run.withSuccessHandler(({code, url}) => {'
    + 'status.textContent = "註冊碼（十分鐘內有效）：" + code; link.href = url; link.hidden = false;'
    + 'button.disabled = false; }).withFailureHandler(() => {'
    + 'status.textContent = "無法發碼。請確認登入的 Google 帳號與 TEST 設定。";'
    + 'button.disabled = false; }).issueEnrollmentCode(); };</script></html>';
}

function doGet() {
  return HtmlService.createHtmlOutput(owner_() ? registrationPage_() : '此頁限 TEST 部署者本人使用。');
}

function issueEnrollmentCode() {
  if (!owner_()) fail_('AUTH', '只有 TEST 部署者可以發碼');
  return withLock_({}, () => {
    const props = properties_();
    const origin = props.getProperty('PAGES_ORIGIN') ?? '';
    const path = props.getProperty('PAGES_PATH') ?? '';
    if (!/^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin) || !/^\/(?:[a-z0-9_.-]+\/)*[a-z0-9_.-]*$/i.test(path)
      || path.split('/').some(part => part === '.' || part === '..')) {
      fail_('BAD_REQUEST', '請設定 Pages origin 和路徑');
    }
    const code = randomSecret_();
    props.setProperty('ENROLL_CODES', JSON.stringify([{ hash: digest_(code), expiresAt: Date.now() + ENROLL_MS }]));
    const apiUrl = props.getProperty('API_URL')?.trim();
    const fragment = '#enroll=' + encodeURIComponent(code) + (apiUrl ? '&api=' + encodeURIComponent(apiUrl) : '');
    return { code, url: origin + path + fragment };
  });
}

function initializeTest() {
  if (!owner_()) fail_('AUTH', '只有 TEST 部署者可以初始化');
  return withLock_({}, () => {
    const props = properties_();
    const store = store_(props, {});
    for (const path of [['personal'], ['production', '照片'], ['production', '縮圖'], ['system', 'logs']]) {
      folder_(store, path, true);
    }
    importLegacyState_(store);
    return { ready: true };
  });
}

function enroll_(props, request, now) {
  if (typeof request.code !== 'string' || !/^[a-f0-9]{64}$/.test(request.code)) {
    fail_('AUTH', '註冊碼無效或已過期');
  }
  const deviceName = typeof request.deviceName === 'string' ? request.deviceName.trim() : '';
  if (!deviceName || deviceName.length > 80) fail_('BAD_REQUEST', '需要 1 至 80 字的裝置名稱');
  const codes = readPropertyJson_(props.getProperty('ENROLL_CODES')) ?? [];
  if (!Array.isArray(codes) || !consumeCode_(codes, digest_(request.code), now)) {
    fail_('AUTH', '註冊碼無效或已過期');
  }
  const token = randomSecret_();
  const device = { deviceId: Utilities.getUuid(), deviceName, hash: digest_(token), createdAt: now, lastUsedAt: now };
  const key = deviceKey_(device.hash);
  if (props.getProperty(key) !== null) fail_('CONFLICT', '請重新發註冊碼');
  props.setProperty('ENROLL_CODES', JSON.stringify(codes));
  props.setProperty(key, JSON.stringify(device));
  return { token, ...publicDevice_(device) };
}

function authenticate_(props, request, now) {
  if (typeof request.token !== 'string' || !/^[a-f0-9]{64}$/.test(request.token)) {
    fail_('AUTH', '裝置權杖無效或已過期');
  }
  const hash = digest_(request.token);
  const key = deviceKey_(hash);
  const device = readPropertyJson_(props.getProperty(key));
  if (!validDevice_(device) || !sameHash_(device.hash, hash)) fail_('AUTH', '裝置權杖無效或已過期');
  return { key, device, activity: deviceActivity_(props, key, device, now) };
}

function prepareWrite_(request) {
  switch (request.action) {
    case 'writeRaw':
      if (request.workspace !== 'system') fail_('BAD_REQUEST', 'S4 只寫入 system/raw-test.json');
      json_(request.text, 'BAD_REQUEST');
      if (request.text.length > 2500000) fail_('BAD_REQUEST', 'S4 測試文字太長');
      return digest_(request.text);
    case 'seed':
      if (!['personal', 'production'].includes(request.workspace)) fail_('BAD_REQUEST', '需要個人或產線工作區');
      workspaceData_(request.text, request.workspace, 'BAD_REQUEST');
      return digest_(request.text);
    case 'uploadPhoto': {
      const name = uploadName_(request.name);
      return {
        name, date: checkedPhoto_(request.date, name),
        full: jpegBytes_(request.base64), thumb: jpegBytes_(request.thumbBase64),
      };
    }
  }
}

function doPost(event) {
  const started = Date.now();
  const timing = { authMs: 0, lockMs: 0, driveReadMs: 0, driveWriteMs: 0 };
  let response;
  try {
    if (!/^text\/plain(?:\s*;|$)/i.test(event?.postData?.type ?? '')) fail_('BAD_REQUEST', '請用 text/plain 送出 JSON');
    const request = json_(event.postData.contents, 'BAD_REQUEST');
    if (!isObject_(request) || typeof request.action !== 'string') fail_('BAD_REQUEST', '需要 action');
    const props = properties_();
    let data;
    if (request.action === 'enroll') {
      if (request.preview === true) requireTest_(props);
      data = withLock_(timing, () => enroll_(props, request, Date.now()));
    } else {
      const authStarted = Date.now();
      let auth;
      try {
        auth = authenticate_(props, request, authStarted);
      } finally {
        timing.authMs = Date.now() - authStarted;
      }
      const actionStarted = Date.now();
      try {
        data = dispatch_(props, timing, request, auth);
      } finally {
        timing.actionMs = Date.now() - actionStarted - (timing.lockMs ?? 0);
      }
    }
    response = { ok: true, data };
  } catch (error) {
    response = { ok: false, error: {
      code: error.apiCode ?? 'CORRUPT',
      message: error.apiCode ? error.message : 'TEST 雲端操作失敗，請檢查檔案與權限',
    } };
  }
  timing.totalMs = Date.now() - started;
  return ContentService.createTextOutput(JSON.stringify({ ...response, timing })).setMimeType(ContentService.MimeType.JSON);
}

function requireTest_(props) {
  if (props.getProperty('ENV') !== 'TEST') fail_('BAD_REQUEST', '驗證用 API 限 TEST 使用');
}

function dispatch_(props, timing, request, auth) {
  if (request.preview === true || ['addLog', 'setTodoStatus', 'addRecord', 'setRecordStatus',
    'logMetrics', 'readMetrics'].includes(request.action)) requireTest_(props);
  switch (request.action) {
    case 'ping': return {};
    case 'listDevices': return listDevices_(props).map(({ device }) => publicDevice_(device));
    case 'revoke': return withLock_(timing, () => {
      const entry = listDevices_(props).find(({ device }) => device.deviceId === request.deviceId);
      if (!entry) fail_('NOT_FOUND', '找不到裝置');
      const seen = touchKey_(entry.key);
      props.deleteProperty(entry.key);
      props.deleteProperty(seen);
      CacheService.getScriptCache().remove(seen);
      return { revoked: true };
    });
    case 'bootstrap':
    case 'readRaw':
    case 'getPhotos':
    case 'readMetrics':
      return driveAction_(store_(props, timing), request, auth);
    case 'logMetrics': return logMetrics_(store_(props, timing), request);
    case 'orphanScan':
      if (typeof request.dryRun !== 'boolean') fail_('BAD_REQUEST', '請指定 dryRun');
      if (request.dryRun) return orphanScan_(store_(props, timing), true);
      break;
    case 'writeRaw':
    case 'seed':
    case 'appendTestRecord':
    case 'addLog':
    case 'setTodoStatus':
    case 'addRecord':
    case 'setRecordStatus':
    case 'uploadPhoto':
    case 'deletePhoto':
    case 'moveDate':
    case 'rebuildPhotoIndex':
      break;
    default: fail_('BAD_REQUEST', '不支援的 action');
  }
  const prepared = prepareWrite_(request);
  const store = store_(props, timing);
  return withLock_(timing, () => {
    checkpointDevice_(props, auth);
    const run = () => driveAction_(store, request, auth, prepared);
    if (['writeRaw', 'seed', 'appendTestRecord'].includes(request.action) && props.getProperty(PHOTO_REPAIR_PENDING)) {
      return withPhotoIndexWrite_(store, run);
    }
    return run();
  });
}

function driveAction_(store, request, auth, prepared) {
  switch (request.action) {
    case 'bootstrap':
      return {
        personal: raw_(store, workspaceFile_(store, 'personal').file),
        production: raw_(store, workspaceFile_(store, 'production').file),
      };
    case 'readRaw': {
      const target = workspaceFile_(store, request.workspace);
      if (!target.file && request.workspace === 'system') return { text: null, rev: null };
      return raw_(store, target.file);
    }
    case 'writeRaw': {
      const target = workspaceFile_(store, 'system', true);
      const current = target.file ? raw_(store, target.file) : { rev: null };
      if (current.rev !== request.baseRev) fail_('CONFLICT', '版本已變更，請重新讀取');
      if (target.file) json_(current.text, 'CORRUPT');
      writeText_(store, target, request.text);
      return { rev: prepared };
    }
    case 'seed': {
      const target = workspaceFile_(store, request.workspace, true);
      if (target.file) fail_('CONFLICT', '範例資料已存在');
      writeText_(store, target, request.text);
      return { rev: prepared };
    }
    case 'appendTestRecord': return appendRecord_(store, request, auth.device.deviceId);
    case 'addLog':
    case 'setTodoStatus':
    case 'addRecord':
    case 'setRecordStatus':
      return mutateDiary_(store, request, auth.device.deviceId);
    case 'readMetrics': return readMetrics_(store, request.date);
    case 'uploadPhoto': return uploadPhoto_(store, prepared, request.requestId, auth.device.deviceId);
    case 'getPhotos':
      if (Object.prototype.hasOwnProperty.call(request, 'fileId')) fail_('BAD_REQUEST', '請以日期與檔名讀取照片');
      return getPhotos_(store, request.items);
    case 'rebuildPhotoIndex': return rebuildPhotoIndex_(store);
    case 'deletePhoto': return withPhotoIndexWrite_(store, (indexForDate, invalidate) => deletePhoto_(store, request, indexForDate, invalidate, auth.device.deviceId));
    case 'orphanScan': return orphanScan_(store, request.dryRun, request.expectedCandidates);
    case 'moveDate': return withPhotoIndexWrite_(store, (indexForDate, invalidate) => moveDate_(store, request, indexForDate, invalidate));
    default: fail_('BAD_REQUEST', '不支援的 action');
  }
}

const APPEND_PENDING = 'APPEND_PENDING';

function requestKey_(deviceId, requestId) {
  return 'REQ_' + digest_(JSON.stringify([deviceId, requestId]));
}

function validRequestResult_(entry) {
  return isObject_(entry) && Number.isFinite(entry.at) && Number.isSafeInteger(entry.result?.id);
}

function requestResults_(snapshot) {
  return Object.entries(snapshot).filter(([key]) => /^REQ_[a-f0-9]{64}$/.test(key)).map(([key, value]) => {
    const entry = readPropertyJson_(value);
    if (!validRequestResult_(entry)) fail_('CORRUPT', '去重資料結構不合法');
    return { key, ...entry };
  });
}

function saveRequestResult_(props, key, entry) {
  const entries = requestResults_(props.getProperties()).filter(saved => saved.key !== key);
  entries.sort((a, b) => a.at - b.at);
  const expired = entries.filter(saved => Date.now() - saved.at >= REQUEST_MS).length;
  const toRemove = Math.min(50, Math.max(expired, entries.length - REQUEST_LIMIT + 1));
  if (entries.length - toRemove >= REQUEST_LIMIT) fail_('CORRUPT', '去重資料已超過上限');
  for (const entry of entries.slice(0, toRemove)) props.deleteProperty(entry.key);
  props.setProperty(key, JSON.stringify(entry));
}

function finishAppend_(props, pending) {
  saveRequestResult_(props, pending.key, { at: pending.at, result: pending.result });
  props.deleteProperty(APPEND_PENDING);
}

function recoverAppend_(store) {
  const props = store.props;
  const pending = readPropertyJson_(props.getProperty(APPEND_PENDING));
  if (!pending) return;
  if (!validRequestResult_(pending) || !/^REQ_[a-f0-9]{64}$/.test(pending.key)
    || typeof pending.baseRev !== 'string' || typeof pending.rev !== 'string') {
    fail_('CORRUPT', '待完成寫入的結構不合法');
  }
  const workspace = pending.workspace ?? 'production';
  if (!['personal', 'production'].includes(workspace)) fail_('CORRUPT', '待完成寫入的工作區不合法');
  const { rev } = diaryWorkspace_(store, workspace);
  if (rev === pending.rev) {
    finishAppend_(props, pending);
  } else if (rev === pending.baseRev) {
    // Drive never committed this write. A retry can submit the original payload again.
    props.deleteProperty(APPEND_PENDING);
  } else {
    fail_('CORRUPT', '資料已被外部修改，無法恢復待完成的寫入');
  }
}

function importLegacyState_(store) {
  const props = store.props;
  if (props.getProperty('LEGACY_STATE_IMPORTED') === '1') return;
  const dir = folder_(store, ['system']);
  const devices = fileIn_(store, dir, 'devices.json');
  if (devices) {
    const values = json_(raw_(store, devices).text, 'CORRUPT');
    if (!Array.isArray(values) || !values.every(validDevice_)) fail_('CORRUPT', '舊裝置資料不合法');
    for (const device of values) {
      const key = deviceKey_(device.hash);
      if (props.getProperty(key) === null) props.setProperty(key, JSON.stringify(device));
    }
  }
  const requests = fileIn_(store, dir, 'requests.json');
  if (requests) {
    const table = json_(raw_(store, requests).text, 'CORRUPT');
    const valid = entry => validRequestResult_(entry) && typeof entry.deviceId === 'string'
      && typeof entry.requestId === 'string';
    if (!isObject_(table) || !Array.isArray(table.entries) || !table.entries.every(valid)
      || (table.pending && (!valid(table.pending.entry) || !isObject_(table.pending.record)))) {
      fail_('CORRUPT', '舊去重資料不合法');
    }
    if (table.pending) {
      const { entry, record, baseRev, rev } = table.pending;
      const current = production_(store);
      if (current.rev === baseRev) {
        current.data.records.push(record);
        const text = formatProduction(current.data, { now: new Date(entry.at).toISOString() });
        if (digest_(text) !== rev) fail_('CORRUPT', '無法重建舊待完成寫入');
        writeText_(store, current.target, text);
      } else if (current.rev !== rev) {
        fail_('CORRUPT', '產線資料已被外部修改，無法搬移舊的待完成寫入');
      }
      table.entries.push(entry);
    }
    const imported = {};
    for (const { deviceId, requestId, at, result } of recentRequests_(table.entries, Date.now())) {
      const key = requestKey_(deviceId, requestId);
      if (props.getProperty(key) === null) imported[key] = JSON.stringify({ at, result });
    }
    if (Object.keys(imported).length) props.setProperties(imported);
  }
  props.setProperty('LEGACY_STATE_IMPORTED', '1');
}


function checkedPhoto_(date, name) {
  const compact = photoDate_(date);
  if (!compact || !photoName_(name)) fail_('BAD_REQUEST', '日期或照片檔名不合法');
  return compact;
}

function referencesOnRecord_(store, record) {
  for (const name of record.photos) {
    const date = checkedPhoto_(record.date, name);
    required_(photoFile_(store, date, name, 'full'));
  }
}

function appendRecord_(store, request, deviceId) {
  if (request.workspace !== 'production' || typeof request.requestId !== 'string'
    || !/^[\w-]{1,100}$/.test(request.requestId) || !isObject_(request.payload)) {
    fail_('BAD_REQUEST', '需要產線工作區、requestId 與測試紀錄');
  }
  const props = store.props;
  recoverAppend_(store);
  const now = Date.now();
  const key = requestKey_(deviceId, request.requestId);
  const previous = readPropertyJson_(props.getProperty(key));
  if (previous) {
    if (!validRequestResult_(previous)) fail_('CORRUPT', '去重資料結構不合法');
    if (now - previous.at < REQUEST_MS) return previous.result;
  }

  const date = photoDate_(request.payload.date);
  const photos = request.payload.photos ?? [];
  if (!date || !Array.isArray(photos)) fail_('BAD_REQUEST', '測試紀錄需要合法日期與照片清單');
  const { target, rev, data } = production_(store);
  const id = data.records.reduce((max, record) => Math.max(max, record.id), 0) + 1;
  if (!Number.isSafeInteger(id)) fail_('CORRUPT', '紀錄編號已超出範圍');
  const updatedAt = new Date(now).toISOString();
  const isoDate = date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6);
  const record = {
    shift: '早', time: null, duration: null, equipment: '測試機台', category: '其他',
    problem: '並發測試', severity: '一般', action: null, rootCause: null, status: '追蹤中',
    productCode: null, materialCategory: null, deleted: false, deletedAt: null,
    ...request.payload, id, date: isoDate, photos: [...new Set(photos)], updatedAt,
  };
  referencesOnRecord_(store, record);
  const result = { id };
  data.records.push(record);
  const text = formatProduction(data, { now: updatedAt });

  // Persist intent first. A retry can tell which Drive write already happened by its revision.
  const pending = { key, at: now, result, baseRev: rev, rev: digest_(text) };
  props.setProperty(APPEND_PENDING, JSON.stringify(pending));
  writeText_(store, target, text);
  finishAppend_(props, pending);
  return result;
}

function photoFolderParts_(date, kind) {
  const path = ['production', kind === 'thumb' ? '縮圖' : '照片'];
  if (date) path.push(date);
  return path;
}

function photoFolder_(store, date, kind, create = false) {
  return folder_(store, photoFolderParts_(date, kind), create);
}

function photoFile_(store, date, name, kind) {
  return fileIn_(store, photoFolder_(store, date, kind), name);
}

const PHOTO_INDEX_REV = 'PHOTO_INDEX_REV_';
const PHOTO_REPAIR_PREFIX = 'PHOTO_REPAIR_ITEM_';
const PHOTO_REPAIR_PENDING = 'PHOTO_REPAIR_PENDING';
const PHOTO_INDEX_CACHE_BYTES = 100 * 1024;

function photoKey_(date, name) {
  return date + '/' + name;
}

function photoMonth_(date) {
  return date.slice(0, 6);
}

function indexWork_(store, run) {
  const start = Date.now();
  try {
    return run({ ...store, timing: {} });
  } finally {
    store.timing.indexMs = (store.timing.indexMs ?? 0) + Date.now() - start;
  }
}

function photoIndexTarget_(store, month, create = false) {
  const name = month + '.json';
  const path = 'system/photo-index/' + name;
  const cached = cachedNode_(store, path, 'file');
  if (cached) return { file: cached };
  const dir = folder_(store, ['system', 'photo-index'], create);
  const file = fileIn_(store, dir, name);
  if (file) rememberNode_(store, path, file);
  return { dir, name, path, file };
}

function cachePhotoIndex_(month, revision, text) {
  if (text.length > PHOTO_INDEX_CACHE_BYTES || Utilities.newBlob(text).getBytes().length > PHOTO_INDEX_CACHE_BYTES) return;
  try {
    CacheService.getScriptCache().put('PHOTO:' + month + ':' + revision, text, 300);
  } catch {
    // Drive remains authoritative when the optional cache is unavailable.
  }
}

function readPhotoIndex_(store, month, revision) {
  const digest = revision?.startsWith(store.rootId + ':') ? revision.split(':')[1] : '';
  if (!/^[a-f0-9]{64}$/.test(digest)) return null;
  try {
    const cached = CacheService.getScriptCache().get('PHOTO:' + month + ':' + revision);
    if (cached !== null) return JSON.parse(cached);
  } catch {
    // Read the authoritative shard if ScriptCache is unavailable.
  }
  const { file } = photoIndexTarget_(store, month);
  if (!file) return null;
  const text = drive_(store, 'read', () => file.getBlob().getDataAsString('UTF-8'));
  // Only use shards published by this script for this root.
  if (digest_(text) !== digest) return null;
  cachePhotoIndex_(month, revision, text);
  return JSON.parse(text);
}

function savePhotoIndex_(store, month, index) {
  const text = JSON.stringify(index);
  const revision = store.rootId + ':' + digest_(text);
  writeText_(store, photoIndexTarget_(store, month, true), text);
  store.props.setProperty(PHOTO_INDEX_REV + month, revision);
  cachePhotoIndex_(month, revision, text);
}

function photoEntry_(store, full, thumb) {
  return drive_(store, 'read', () => ({
    full: full.getId(),
    thumb: thumb?.getId() ?? null,
    createdAt: full.getDateCreated().getTime(),
  }));
}

function scanPhotoFiles_(store, dir, date, kind, index) {
  if (!dir) return;
  for (const file of drive_(store, 'read', () => collect_(dir.getFiles()))) {
    const name = drive_(store, 'read', () => file.getName());
    if (!photoName_(name)) continue;
    inside_(store, file);
    if (drive_(store, 'read', () => file.getMimeType()) === 'application/vnd.google-apps.shortcut') continue;
    const key = photoKey_(date, name);
    const entry = index[key] ?? (index[key] = { full: null, thumb: null, createdAt: null });
    if (entry[kind]) fail_('CORRUPT', '雲端硬碟存在重複的照片檔名');
    entry[kind] = drive_(store, 'read', () => file.getId());
    if (entry.createdAt === null) entry.createdAt = drive_(store, 'read', () => file.getDateCreated().getTime());
  }
}

function scanPhotoDate_(store, date, index, fullDir, thumbDir) {
  const previous = new Map();
  for (const key of Object.keys(index)) {
    if (!key.startsWith(date + '/')) continue;
    if (index[key].uploadKey) previous.set(key, index[key]);
    delete index[key];
  }
  scanPhotoFiles_(store, fullDir, date, 'full', index);
  scanPhotoFiles_(store, thumbDir, date, 'thumb', index);
  for (const [key, entry] of previous) {
    if (index[key]?.full === entry.full) index[key].uploadKey = entry.uploadKey;
  }
}

function scanPhotoIndex_(store, onlyMonth) {
  const shards = new Map();
  for (const kind of ['full', 'thumb']) {
    const root = folder_(store, photoFolderParts_(null, kind), false, true);
    const dates = new Set();
    for (const dir of root ? drive_(store, 'read', () => collect_(root.getFolders())) : []) {
      const date = drive_(store, 'read', () => dir.getName());
      if (photoDate_(date) !== date) continue;
      const month = photoMonth_(date);
      if (onlyMonth && month !== onlyMonth) continue;
      if (dates.has(date)) fail_('CORRUPT', '雲端硬碟存在重複的照片日期資料夾');
      dates.add(date);
      rememberNode_(store, photoFolderParts_(date, kind).join('/'), inside_(store, dir));
      if (!shards.has(month)) shards.set(month, {});
      scanPhotoFiles_(store, dir, date, kind, shards.get(month));
    }
  }
  return shards;
}

function queuePhotoRepair_(store, date, name) {
  const value = JSON.stringify([store.rootId, date, name]);
  try {
    store.props.setProperties({ [PHOTO_REPAIR_PREFIX + digest_(value)]: value, [PHOTO_REPAIR_PENDING]: '1' });
  } catch {
    // A full property store must not prevent reads. Rebuild can still repair the index.
  }
}

function withPhotoIndexWrite_(store, run, onlyMonth) {
  const shards = new Map();
  const get = date => {
    const month = photoMonth_(date);
    if (!shards.has(month)) {
      shards.set(month, indexWork_(store, work => {
        const revision = work.props.getProperty(PHOTO_INDEX_REV + month);
        const published = readPhotoIndex_(work, month, revision);
        const recover = Boolean(revision && !published);
        const index = published ?? (recover ? scanPhotoIndex_(work, month).get(month) ?? {} : {});
        return { index, changed: recover, invalidated: false };
      }));
    }
    return shards.get(month);
  };
  const invalidate = month => {
    const shard = shards.get(month);
    if (shard.invalidated) return;
    indexWork_(store, work => work.props.setProperty(PHOTO_INDEX_REV + month, work.rootId + ':dirty'));
    shard.invalidated = true;
    shard.changed = true;
  };
  const pending = indexWork_(store, work => work.props.getProperty(PHOTO_REPAIR_PENDING));
  const repairs = [];
  let skipped = false;
  try {
    if (pending) {
      const dates = indexWork_(store, work => {
        // Clear the gate before taking the snapshot so later readers can signal new repairs.
        work.props.deleteProperty(PHOTO_REPAIR_PENDING);
        const dates = new Set();
        for (const [key, value] of Object.entries(work.props.getProperties())) {
          if (!key.startsWith(PHOTO_REPAIR_PREFIX)) continue;
          const [root, date] = JSON.parse(value);
          if (root !== work.rootId) continue;
          if (onlyMonth && photoMonth_(date) !== onlyMonth) {
            skipped = true;
            continue;
          }
          repairs.push(key);
          dates.add(date);
        }
        return dates;
      });
      for (const date of dates) {
        const shard = get(date);
        indexWork_(store, work => scanPhotoDate_(work, date, shard.index,
          photoFolder_(work, date, 'full'), photoFolder_(work, date, 'thumb')));
        shard.changed = true;
      }
    }
    const result = run(date => get(date).index, date => invalidate(photoMonth_(date)));
    for (const [month, shard] of shards) {
      if (!shard.changed) continue;
      invalidate(month);
      indexWork_(store, work => savePhotoIndex_(work, month, shard.index));
    }
    indexWork_(store, work => {
      for (const key of repairs) work.props.deleteProperty(key);
      if (skipped) work.props.setProperty(PHOTO_REPAIR_PENDING, '1');
    });
    return result;
  } catch (error) {
    if (pending) store.props.setProperty(PHOTO_REPAIR_PENDING, '1');
    throw error;
  }
}

function rebuildPhotoIndex_(store) {
  return indexWork_(store, work => {
    const shards = scanPhotoIndex_(work);
    const count = [...shards.values()].reduce((sum, shard) => sum + Object.keys(shard).length, 0);
    const revisionKeys = Object.keys(work.props.getProperties());
    for (const key of revisionKeys) {
      if (!key.startsWith(PHOTO_INDEX_REV)) continue;
      const month = key.slice(PHOTO_INDEX_REV.length);
      if (/^\d{6}$/.test(month) && !shards.has(month)) shards.set(month, {});
    }
    for (const [month, index] of shards) {
      const previous = readPhotoIndex_(work, month, work.props.getProperty(PHOTO_INDEX_REV + month)) ?? {};
      for (const [key, entry] of Object.entries(index)) {
        if (previous[key]?.uploadKey && previous[key].full === entry.full) entry.uploadKey = previous[key].uploadKey;
      }
      work.props.setProperty(PHOTO_INDEX_REV + month, work.rootId + ':dirty');
      savePhotoIndex_(work, month, index);
    }
    const legacy = fileIn_(work, folder_(work, ['system']), 'photo-index.json');
    if (legacy) drive_(work, 'write', () => legacy.setTrashed(true));
    work.props.deleteProperty('PHOTO_INDEX_REV');
    work.props.deleteProperty('ID_system/photo-index.json');
    return { count };
  });
}

function jpegBytes_(value) {
  if (typeof value !== 'string' || value.length > 16 * 1024 * 1024 || value.length % 4
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) fail_('BAD_REQUEST', '需要 JPEG 的 base64 資料');
  const bytes = Utilities.base64Decode(value);
  if (bytes.length < 4 || (bytes[0] & 255) !== 255 || (bytes[1] & 255) !== 216
    || (bytes[bytes.length - 2] & 255) !== 255 || (bytes[bytes.length - 1] & 255) !== 217) {
    fail_('BAD_REQUEST', '照片不是 JPEG');
  }
  return bytes;
}

function indexedPhotoDay_(index, date) {
  return Object.keys(index).some(key => key.startsWith(date + '/'));
}

function photoUploadFolders_(store, date, scanDate) {
  const started = Date.now();
  const work = { ...store, timing: {} };
  try {
    return ['full', 'thumb'].map(kind => {
      const key = 'ID_' + photoFolderParts_(date, kind).join('/');
      const prefix = store.rootId + ':';
      let value = store.props.getProperty(key);
      let folder;
      if (scanDate || !value?.startsWith(prefix)) {
        folder = photoFolder_(work, date, kind, true);
        value = store.props.getProperty(key);
      }
      return { key, kind, folder, id: value.slice(prefix.length) };
    });
  } finally {
    store.timing.folderMs = Date.now() - started;
  }
}

function driveRequest_(url, token, options = {}) {
  return {
    url: 'https://www.googleapis.com' + url,
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true,
    followRedirects: false,
    ...options,
  };
}

function photoUploadRequest_(token, parent, name, bytes, uploadId) {
  const boundary = 'spike-' + uploadId;
  const metadata = JSON.stringify({ name, parents: [parent], mimeType: 'image/jpeg', appProperties: { spikeUpload: uploadId } });
  const start = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'
    + metadata + '\r\n--' + boundary + '\r\nContent-Type: image/jpeg\r\n\r\n';
  const end = '\r\n--' + boundary + '--\r\n';
  return driveRequest_('/upload/drive/v3/files?uploadType=multipart&fields=id', token, {
    method: 'post',
    contentType: 'multipart/related; boundary=' + boundary,
    payload: Utilities.newBlob(start).getBytes().concat(bytes, Utilities.newBlob(end).getBytes()),
  });
}

function uploadedPhotoId_(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) throw Error('Drive upload did not return an ID');
  return id;
}

function recoverUploadIds_(token, uploadId, folders) {
  const parents = folders.map(({ id }) => "'" + id + "' in parents").join(' or ');
  const query = "trashed = false and (" + parents + ") and appProperties has { key='spikeUpload' and value='" + uploadId + "' }";
  const [response] = UrlFetchApp.fetchAll([driveRequest_(
    '/drive/v3/files?fields=files(id)&q=' + encodeURIComponent(query), token,
  )]);
  if (response.getResponseCode() !== 200) throw Error('Unable to check failed Drive upload');
  return JSON.parse(response.getContentText()).files.map(({ id }) => uploadedPhotoId_(id));
}

function uploadPhoto_(store, { name, date, full, thumb }, requestId, deviceId) {
  const key = requestId === undefined ? null : requestKey_(deviceId, checkedRequestId_(requestId));
  const uploaded = new Set();
  let indexMayContainUpload = false;
  try {
    return withPhotoIndexWrite_(store, (indexForDate, invalidate) => {
      const index = indexForDate(date);
      if (key) {
        const receipt = readPropertyJson_(store.props.getProperty(key));
        if (receipt?.result?.cancelled) fail_('CONFLICT', '這張照片已放棄');
        const previous = indexedUpload_(index, date, key);
        if (previous) return { date, name: previous };
      }
      const scanDate = !indexedPhotoDay_(index, date);
      const folders = photoUploadFolders_(store, date, scanDate);
      if (scanDate) indexWork_(store, work => scanPhotoDate_(work, date, index, folders[0].folder, folders[1].folder));
      const finalName = uniquePhotoName_(name, candidate => Boolean(index[photoKey_(date, candidate)]));
      const token = ScriptApp.getOAuthToken();
      const uploadId = Utilities.getUuid();
      const requests = folders.map(({ id, kind }) =>
        photoUploadRequest_(token, id, finalName, kind === 'full' ? full : thumb, uploadId));
      const started = Date.now();
      let responses;
      try {
        responses = UrlFetchApp.fetchAll(requests);
      } catch {
        // A lost response can hide a completed POST. Look up this pair without retrying the upload.
      } finally {
        store.timing.uploadMs = Date.now() - started;
      }
      const ids = [];
      let uncertain = false;
      for (const [i, folder] of folders.entries()) {
        try {
          const response = responses?.[i];
          const status = response?.getResponseCode();
          if (status >= 200 && status < 300) {
            const id = uploadedPhotoId_(JSON.parse(response.getContentText()).id);
            uploaded.add(id);
            ids[i] = id;
          } else if (status === 404 || status === 410) {
            store.props.deleteProperty(folder.key);
          } else if (!status || status >= 500) {
            uncertain = true;
          }
        } catch {
          uncertain = true;
        }
      }
      if (!ids[0] || !ids[1] || ids[0] === ids[1]) {
        if (uncertain || (ids[0] && ids[0] === ids[1])) {
          try {
            for (const id of recoverUploadIds_(token, uploadId, folders)) uploaded.add(id);
          } catch {
            // Any unresolved uploads can be reconciled against Drive on the next write.
          }
          invalidate(date);
        }
        fail_('PHOTO_UPLOAD', '原圖或縮圖上傳失敗');
      }
      invalidate(date);
      indexMayContainUpload = true;
      index[photoKey_(date, finalName)] = { full: ids[0], thumb: ids[1], createdAt: Date.now() };
      if (key) index[photoKey_(date, finalName)].uploadKey = key;
      return { date, name: finalName };
    }, photoMonth_(date));
  } catch (error) {
    let rollbackFailed = false;
    for (const id of uploaded) {
      try {
        drive_(store, 'write', () => DriveApp.getFileById(id).setTrashed(true));
      } catch {
        rollbackFailed = true;
      }
    }
    if (indexMayContainUpload || rollbackFailed) {
      indexWork_(store, work => work.props.setProperty(PHOTO_INDEX_REV + photoMonth_(date), work.rootId + ':dirty'));
    }
    if (rollbackFailed) fail_('CORRUPT', '照片上傳回復失敗，請檢查 TEST 照片並重建索引');
    throw error;
  }
}

function photoError_(code, message) {
  return { error: { code, message } };
}

function lookupPhoto_(store, result, previousId) {
  const { date, name, kind } = result;
  const file = photoFile_(store, date, name, kind);
  if (!file) {
    if (previousId) queuePhotoRepair_(store, date, name);
    return null;
  }
  const id = drive_(store, 'read', () => file.getId());
  if (id !== previousId) queuePhotoRepair_(store, date, name);
  return id;
}

function photoRequests_(store, targets) {
  if (!targets.length) return [];
  const start = Date.now();
  try {
    const token = ScriptApp.getOAuthToken();
    const requests = targets.map(({ id }) => driveRequest_('/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', token));
    try {
      return UrlFetchApp.fetchAll(requests);
    } catch {
      // Transport errors can abort fetchAll. Retry each request to isolate the failed photo.
      return requests.map(request => {
        try {
          return UrlFetchApp.fetchAll([request])[0];
        } catch {
          return null;
        }
      });
    }
  } finally {
    store.timing.fetchMs = (store.timing.fetchMs ?? 0) + Date.now() - start;
  }
}

function getPhotos_(store, items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 20) fail_('BAD_REQUEST', '一次可讀取 1 至 20 張照片');
  store.timing.fetchMs = 0;
  store.timing.indexMs = 0;
  const shards = new Map();
  const indexForDate = date => {
    const month = photoMonth_(date);
    if (!shards.has(month)) {
      shards.set(month, indexWork_(store, work => {
        try {
          return readPhotoIndex_(work, month, work.props.getProperty(PHOTO_INDEX_REV + month)) ?? {};
        } catch {
          // The legacy lookup still independently validates every file it resolves.
          return {};
        }
      }));
    }
    return shards.get(month);
  };
  const targets = [];
  const results = items.map(item => {
    if (!isObject_(item) || Object.prototype.hasOwnProperty.call(item, 'fileId') || !['thumb', 'full'].includes(item.kind)) {
      return photoError_('BAD_REQUEST', '請以日期、檔名及縮圖或原圖類別讀取照片');
    }
    const { name, kind } = item;
    const date = photoDate_(item.date);
    const result = { date, name, kind };
    if (!date || !photoName_(name)) return photoError_('BAD_REQUEST', '日期或照片檔名不合法');
    const indexedId = indexForDate(date)[photoKey_(date, name)]?.[kind];
    try {
      const id = indexedId || lookupPhoto_(store, result);
      if (!id) return { ...result, ...photoError_('NOT_FOUND', '找不到 TEST 檔案') };
      targets.push({ id, indexed: Boolean(indexedId), result });
      return result;
    } catch (error) {
      return { ...result, ...photoError_(error.apiCode ?? 'PHOTO_FETCH', '無法解析 TEST 照片') };
    }
  });

  function download(batch, retry) {
    const responses = photoRequests_(store, batch);
    const stale = [];
    for (const [i, { id, indexed, result }] of batch.entries()) {
      try {
        const response = responses[i];
        const status = response?.getResponseCode();
        if (status === 200) {
          result.base64 = Utilities.base64Encode(response.getContent());
          continue;
        }
        if (status === 404 || status === 410) {
          if (indexed && retry) {
            const replacement = lookupPhoto_(store, result, id);
            if (replacement && replacement !== id) {
              stale.push({ id: replacement, result });
              continue;
            }
          }
          Object.assign(result, photoError_('NOT_FOUND', '找不到 TEST 檔案'));
        } else {
          Object.assign(result, photoError_('PHOTO_FETCH', '無法從雲端硬碟取得 TEST 照片'));
        }
      } catch (error) {
        Object.assign(result, photoError_(error.apiCode ?? 'PHOTO_FETCH', '無法取得 TEST 照片'));
      }
    }
    return stale;
  }

  download(download(targets, true), false);
  return results;
}

function trashPair_(store, full, thumb) {
  drive_(store, 'write', () => full.setTrashed(true));
  try {
    if (thumb) drive_(store, 'write', () => thumb.setTrashed(true));
  } catch (error) {
    drive_(store, 'write', () => full.setTrashed(false));
    throw error;
  }
}

function indexedUpload_(index, date, key) {
  const previous = Object.entries(index).find(([path, entry]) => path.startsWith(date + '/') && entry.uploadKey === key);
  return previous?.[0].slice(9);
}

function deletePhoto_(store, request, indexForDate, invalidate, deviceId) {
  const date = checkedPhoto_(request.date, request.name);
  recoverAppend_(store);
  const { data } = production_(store);
  const references = photoReferences_(data.records);
  const index = indexForDate(date);
  let name = request.name;
  if (request.uploadRequestId !== undefined) {
    checkedRequestId_(request.requestId);
    const key = requestKey_(deviceId, checkedRequestId_(request.uploadRequestId));
    name = indexedUpload_(index, date, key);
    if (name && references.has(photoKey_(date, name))) fail_('CONFLICT', '紀錄仍參照這張照片');
    // A cancellation can reach the server before the in-flight upload.
    saveRequestResult_(store.props, key, { at: Date.now(), result: { id: 0, cancelled: true } });
    if (!name) return { deleted: true };
  }
  if (references.has(photoKey_(date, name))) fail_('CONFLICT', '紀錄仍參照這張照片');
  const full = required_(photoFile_(store, date, name, 'full'));
  const thumb = photoFile_(store, date, name, 'thumb');
  invalidate(date);
  trashPair_(store, full, thumb);
  delete index[photoKey_(date, name)];
  return { deleted: true };
}

function orphanScan_(store, dryRun, expectedCandidates) {
  if (typeof dryRun !== 'boolean') fail_('BAD_REQUEST', '請指定 dryRun');
  const now = Date.now();
  const maintenance = store.props.getProperty('MAINTENANCE') === '1';
  const result = { dryRun, maintenance, candidates: [], trashed: [] };
  let successful = false;
  try {
    if (!maintenance) {
      if (!dryRun) recoverAppend_(store);
      const { data } = production_(store);
      const references = photoReferences_(data.records);
      const minAgeMs = orphanMinAgeMs_(store.props);
      const root = folder_(store, ['production', '照片']);
      const folders = root ? drive_(store, 'read', () => collect_(root.getFolders())) : [];
      const candidates = [];
      for (const dir of folders) {
        inside_(store, dir);
        const date = drive_(store, 'read', () => dir.getName());
        if (!/^\d{8}$/.test(date) || !photoDate_(date)) continue;
        for (const file of drive_(store, 'read', () => collect_(dir.getFiles()))) {
          inside_(store, file);
          const name = drive_(store, 'read', () => file.getName());
          if (!photoName_(name)) continue;
          const createdAt = drive_(store, 'read', () => file.getDateCreated().getTime());
          if (isOrphan_({ date, name, createdAt }, references, now, maintenance, minAgeMs)) {
            const found = fileIn_(store, dir, name);
            if (!found || drive_(store, 'read', () => found.getId() !== file.getId())) fail_('CORRUPT', '照片檔案有衝突');
            result.candidates.push({ date, name });
            candidates.push({ date, name, full: file, thumb: dryRun ? null : photoFile_(store, date, name, 'thumb') });
          }
        }
      }
      // S11 confirms its preview again under the write lock before trashing any file.
      if (!dryRun && expectedCandidates !== undefined) {
        if (!Array.isArray(expectedCandidates) || !expectedCandidates.every(photo =>
          isObject_(photo) && checkedPhoto_(photo.date, photo.name))) {
          fail_('BAD_REQUEST', '清理預覽清單不合法');
        }
        const expected = new Set(expectedCandidates.map(({ date, name }) => photoDate_(date) + '/' + name));
        if (expected.size !== candidates.length || candidates.some(({ date, name }) => !expected.has(date + '/' + name))) {
          fail_('CONFLICT', '清理候選已變更，請重新預覽');
        }
      }
      if (!dryRun) withPhotoIndexWrite_(store, (indexForDate, invalidate) => {
        for (const { date, name, full, thumb } of candidates) {
          const index = indexForDate(date);
          invalidate(date);
          trashPair_(store, full, thumb);
          delete index[photoKey_(date, name)];
          result.trashed.push({ date, name });
        }
      });
    }
    successful = true;
    return result;
  } finally {
    if (dryRun) {
      console.info(JSON.stringify({ at: now, successful, dryRun, maintenance, candidates: result.candidates.length }));
    } else {
      const dir = folder_(store, ['system', 'logs'], true);
      const name = 'orphans-' + now + '-' + Utilities.getUuid() + '.json';
      writeText_(store, { dir, name }, JSON.stringify({ at: now, successful, ...result }));
    }
  }
}

function moveDate_(store, request, indexForDate, invalidate) {
  const from = checkedPhoto_(request.fromDate, request.name);
  const to = checkedPhoto_(request.toDate, request.name);
  if (from === to) fail_('BAD_REQUEST', '新日期與原日期相同');
  recoverAppend_(store);
  const { target, data } = production_(store);
  const full = required_(photoFile_(store, from, request.name, 'full'));
  const thumb = photoFile_(store, from, request.name, 'thumb');
  const fullTo = photoFolder_(store, to, 'full', true);
  const thumbTo = photoFolder_(store, to, 'thumb', Boolean(thumb));
  if (fileIn_(store, fullTo, request.name) || fileIn_(store, thumbTo, request.name)) {
    fail_('CONFLICT', '新日期已有同名照片或縮圖');
  }
  const isoDate = to.slice(0, 4) + '-' + to.slice(4, 6) + '-' + to.slice(6);
  const updatedAt = new Date().toISOString();
  let updatedRecords = 0;
  for (const record of data.records) {
    if (photoDate_(record.date) !== from || !record.photos?.includes(request.name)) continue;
    if (record.photos.some(name => name !== request.name)) {
      fail_('CONFLICT', '同一紀錄另有照片，無法只移動一張並維持日期一致');
    }
    record.date = isoDate;
    record.updatedAt = updatedAt;
    updatedRecords++;
  }
  const moves = [[full, photoFolder_(store, from, 'full'), fullTo]];
  if (thumb) moves.push([thumb, photoFolder_(store, from, 'thumb'), thumbTo]);
  const fromIndex = indexForDate(from);
  const toIndex = indexForDate(to);
  const entry = indexWork_(store, work => {
    if (!indexedPhotoDay_(toIndex, to)) scanPhotoDate_(work, to, toIndex, fullTo, thumbTo);
    return photoEntry_(work, full, thumb);
  });
  const completed = [];
  invalidate(from);
  invalidate(to);
  try {
    for (const move of moves) {
      const [file, , destination] = move;
      drive_(store, 'write', () => file.moveTo(destination));
      completed.push(move);
    }
    writeText_(store, target, formatProduction(data, { now: updatedAt }));
  } catch (error) {
    for (const [file, original] of completed.reverse()) {
      try {
        drive_(store, 'write', () => file.moveTo(original));
      } catch {
        // Continue attempting to roll back the other member of the pair.
        error = Object.assign(new Error('TEST 照片回復失敗，請檢查兩個日期資料夾'), { apiCode: 'CORRUPT' });
      }
    }
    throw error;
  }
  delete fromIndex[photoKey_(from, request.name)];
  toIndex[photoKey_(to, request.name)] = entry;
  return { date: to, name: request.name, updatedRecords };
}
