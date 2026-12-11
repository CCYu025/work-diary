import { measureS11 } from '../tools/bench.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createFakes, loadGas } from './fakes.mjs';

const day = 86400000;
const date = '2026-01-10';
const base64 = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');
const fixture = workspace => readFileSync(new URL('fixtures/' + workspace + '.json', import.meta.url), 'utf8');

function backend() {
  const fakes = createFakes();
  const gas = loadGas(fakes.services, true);
  const send = request => JSON.parse(gas.doPost({
    postData: { type: 'text/plain;charset=UTF-8', contents: JSON.stringify(request) },
  }).text);
  const code = gas.issueEnrollmentCode().code;
  const result = send({ action: 'enroll', code, deviceName: 'TEST 裝置' });
  assert.equal(result.ok, true);
  const { token, deviceId } = result.data;
  const call = (action, fields = {}) => send({ action, token, ...fields });
  const ok = (action, fields) => {
    const response = call(action, fields);
    assert.equal(response.ok, true, JSON.stringify(response.error));
    return response.data;
  };
  const error = (errorCode, action, fields) => assert.equal(call(action, fields).error?.code, errorCode);
  const seed = workspace => ok('seed', { workspace, text: fixture(workspace) });
  const append = (requestId, payload = {}) => ok('appendTestRecord', { workspace: 'production', requestId, payload: { date, ...payload } });
  const upload = (name = 'camera.jpg', day = date) => ok('uploadPhoto', { date: day, name, base64, thumbBase64: base64 });
  const folder = (...parts) => parts.reduce((current, name) => current.getFoldersByName(name).next(), fakes.root);
  const production = () => JSON.parse(ok('readRaw', { workspace: 'production' }).text);
  return { ...fakes, gas, send, call, ok, error, seed, append, upload, folder, production, code, token, deviceId };
}

test('註冊 → ping → 原樣 seed/bootstrap → 並發樣式去重 → 同名照片 → 孤兒掃描', () => {
  const b = backend();
  assert.match(b.token, /^[a-f0-9]{64}$/);
  assert.equal(b.send({ action: 'enroll', code: b.code, deviceName: 'TEST 裝置' }).error.code, 'AUTH');
  const ping = b.call('ping');
  assert.equal(ping.ok, true);
  assert.ok(Number.isFinite(ping.timing.authMs));
  assert.equal(b.send({ action: 'ping' }).error.code, 'AUTH');
  assert.equal(b.send({ action: 'bootstrap' }).error.code, 'AUTH');
  const stored = b.properties.get(deviceProperty(b));
  assert.ok(stored && !stored.includes(b.token));
  b.seed('personal');
  b.seed('production');
  assert.equal(b.ok('bootstrap').personal.text, fixture('personal'));
  b.error('CONFLICT', 'seed', { workspace: 'production', text: fixture('production') });
  const ids = ['a', 'b', 'c', 'd', 'd'].map(key => b.append(key).id);
  assert.deepEqual(ids, [6, 7, 8, 9, 9]);
  assert.equal(b.production().records.length, 9);
  const first = b.upload();
  const second = b.upload();
  const third = b.upload();
  assert.deepEqual([first.name, second.name, third.name], ['camera.jpg', 'camera-1.jpg', 'camera-2.jpg']);
  const photo = name => ({ date, name, kind: 'thumb' });
  assert.equal(b.ok('getPhotos', { items: [photo(second.name)] })[0].base64, base64);
  b.error('BAD_REQUEST', 'getPhotos', { items: Array.from({ length: 21 }, () => photo(second.name)) });
  assert.equal(b.ok('getPhotos', { items: [photo('../camera.jpg')] })[0].error.code, 'BAD_REQUEST');
  b.append('deleted', { photos: [first.name], deleted: true });
  b.error('CONFLICT', 'deletePhoto', first);
  assert.deepEqual(b.ok('orphanScan', { dryRun: true }).candidates, []);
  b.state.now += day + 1;
  b.properties.set('MAINTENANCE', '1');
  assert.deepEqual(b.ok('orphanScan', { dryRun: false }), { dryRun: false, maintenance: true, candidates: [], trashed: [] });
  b.properties.delete('MAINTENANCE');
  assert.deepEqual(b.ok('orphanScan', { dryRun: true }).candidates, [second, third]);
  assert.deepEqual(b.ok('orphanScan', { dryRun: false }).trashed, [second, third]);
  assert.equal(b.ok('getPhotos', { items: [photo(second.name)] })[0].error.code, 'NOT_FOUND');
  assert.equal(b.ok('getPhotos', { items: [photo(first.name)] }).length, 1);
  assert.equal(b.folder('system', 'logs').files().length, 2);
  assert.equal(b.state.calls.filter(call => call.service === 'log').length, 2);
});

test('孤兒最短存放時間只在 ENV 為 TEST 時接受覆寫', () => {
  const b = backend();
  b.seed('production');
  const photo = b.upload();
  const scan = () => b.ok('orphanScan', { dryRun: true }).candidates;
  b.properties.set('ORPHAN_MIN_AGE_MINUTES', '0');
  assert.deepEqual(scan(), []);
  b.properties.set('ENV', 'PROD');
  assert.deepEqual(scan(), []);
  b.properties.set('ENV', 'TEST');
  assert.deepEqual(scan(), [photo]);
  b.properties.set('ORPHAN_MIN_AGE_MINUTES', '1');
  assert.deepEqual(scan(), []);
  b.state.now += 60000;
  assert.deepEqual(scan(), [photo]);
  for (const value of ['', ' ', '-1', 'NaN', 'Infinity']) {
    b.properties.set('ORPHAN_MIN_AGE_MINUTES', value);
    assert.deepEqual(scan(), []);
  }
  b.properties.delete('ORPHAN_MIN_AGE_MINUTES');
  assert.deepEqual(scan(), []);
  b.state.now += day - 60000;
  assert.deepEqual(scan(), [photo]);
});

test('appendTestRecord 保存日期、去重照片與 deleted，且依舊版格式寫入', () => {
  const b = backend();
  b.seed('production');
  const { name, date: compact } = b.upload();
  const { id } = b.append('with-deleted-photo', { date: compact, photos: [name, name], deleted: true });
  const { text } = b.ok('readRaw', { workspace: 'production' });
  const data = JSON.parse(text);
  const { date: savedDate, photos, deleted } = data.records.find(record => record.id === id);
  assert.deepEqual({ date: savedDate, photos, deleted }, { date, photos: [name], deleted: true });
  assert.equal(text, b.gas.formatProduction(data, { now: data._meta.exportedAt }));
});

test('清理候選在預覽後有變動時，寫入掃描不會丟棄任何照片', () => {
  const b = backend();
  b.seed('production');
  b.properties.set('ENV', 'TEST');
  b.properties.set('ORPHAN_MIN_AGE_MINUTES', '0');
  const first = b.upload();
  const { candidates } = b.ok('orphanScan', { dryRun: true });
  const second = b.upload();
  b.error('CONFLICT', 'orphanScan', { dryRun: false, expectedCandidates: candidates });
  assert.equal(b.ok('getPhotos', { items: [first, second].map(photo => ({ ...photo, kind: 'full' })) }).length, 2);
});

test('addLog 沿用個人欄位和 ID，requestId 可安全重送，S10 格式與未知欄位保留', () => {
  const b = backend();
  b.properties.set('ENV', 'TEST');
  const seed = JSON.parse(fixture('personal'));
  seed.extra = { value: '保留' };
  b.ok('seed', { workspace: 'personal', text: JSON.stringify(seed) });
  const log = { date, project: ' 新專案 ', content: ' 範例工作 ', start: ' 08:00 ', end: '09:00', issue: ' 計畫 ' };
  const details = { requestId: 'log-1', log };
  const created = b.ok('addLog', details);
  assert.deepEqual(b.ok('addLog', details), created);
  b.error('BAD_REQUEST', 'addLog', { ...details, requestId: 'bad-log', log: { ...log, end: '07:00' } });
  b.error('BAD_REQUEST', 'addLog', { ...details, requestId: 'bad-date', log: { ...log, date: '2026-02-30' } });
  const { text } = b.ok('readRaw', { workspace: 'personal' });
  const data = JSON.parse(text);
  assert.equal(data.logs.length, seed.logs.length + 1);
  assert.deepEqual(data.extra, seed.extra);
  assert.deepEqual(data.logs.at(-1), { id: Math.max(...seed.logs.map(item => item.id)) + 1, date,
    project: '新專案', content: '範例工作', start: '08:00', end: '09:00', note: '計畫', updatedAt: null });
  assert.equal(text, b.gas.formatPersonal(data, { now: data._meta.savedAt }));
  assert.equal(text.charCodeAt(0), 123);
});

test('setTodoStatus 自動填台北完成日、清空完成日、檢查 CONFLICT 並去重', () => {
  const b = backend();
  b.properties.set('ENV', 'TEST');
  b.seed('personal');
  b.state.now = Date.parse('2026-01-10T19:00:00Z');
  const initial = JSON.parse(fixture('personal')).todos.find(item => item.status !== '完成');
  const fields = { requestId: 'todo-1', id: initial.id, baseUpdatedAt: initial.updatedAt ?? null, status: '完成' };
  const first = b.ok('setTodoStatus', fields);
  assert.deepEqual(b.ok('setTodoStatus', fields), first);
  assert.equal(first.done, '2026-01-11');
  b.error('CONFLICT', 'setTodoStatus', { ...fields, requestId: 'outdated' });
  b.error('BAD_REQUEST', 'setTodoStatus', { ...fields, requestId: 'bad-status', baseUpdatedAt: first.updatedAt, status: '錯誤' });
  const second = b.ok('setTodoStatus', { ...fields, requestId: 'todo-2', baseUpdatedAt: first.updatedAt, status: '等待中' });
  assert.equal(second.done, null);
  assert.ok(second.updatedAt > first.updatedAt);
  const { text } = b.ok('readRaw', { workspace: 'personal' });
  const data = JSON.parse(text);
  assert.deepEqual(data.todos.find(item => item.id === initial.id),
    { ...initial, status: '等待中', done: null, updatedAt: second.updatedAt });
  assert.equal(text, b.gas.formatPersonal(data, { now: data._meta.savedAt }));
});

test('addRecord 依舊驗證規則拒絕錯誤值與錯日期／未索引照片，S10 格式不變', () => {
  const b = backend();
  b.properties.set('ENV', 'TEST');
  b.seed('production');
  const { name } = b.upload();
  const record = { date, time: '08:00', duration: '16', equipment: ' 開放新設備 ', problem: ' 模擬問題 ',
    photos: [name, name], shift: null, severity: null, status: null,
    photoCaptions: { [name]: ' 說明 ', 'unused.jpg': '移除' }, id: 9000, deleted: true };
  b.error('BAD_REQUEST', 'addRecord', { requestId: 'missing-photo', record: { ...record, photos: ['absent.jpg'] } });
  b.error('BAD_REQUEST', 'addRecord', { requestId: 'wrong-date', record: { ...record, date: '2026-01-11' } });
  b.error('BAD_REQUEST', 'addRecord', { requestId: 'time', record: { ...record, time: '8:00' } });
  b.error('BAD_REQUEST', 'addRecord', { requestId: 'duration', record: { ...record, duration: '7.5' } });
  const revisionName = 'PHOTO_INDEX_REV_202601';
  const revision = b.properties.get(revisionName);
  b.properties.delete(revisionName);
  b.error('BAD_REQUEST', 'addRecord', { requestId: 'unindexed-photo', record });
  b.properties.set(revisionName, revision);
  const first = b.ok('addRecord', { requestId: 'record-1', record });
  assert.deepEqual(b.ok('addRecord', { requestId: 'record-1', record }), first);
  const { text } = b.ok('readRaw', { workspace: 'production' });
  const data = JSON.parse(text);
  assert.equal(data.records.length, 6);
  assert.deepEqual(data.records.at(-1), { id: 6, date, shift: '早', time: '08:00', duration: 16,
    equipment: '開放新設備', category: '其他', problem: '模擬問題', severity: '嚴重', action: '', rootCause: null,
    status: '待處理', productCode: null, materialCategory: null, photos: [name], updatedAt: null, deleted: false,
    deletedAt: null, photoCaptions: { [name]: '說明' } });
  assert.equal(text, b.gas.formatProduction(data, { now: data._meta.exportedAt }));
});

test('setRecordStatus 只驗證狀態，接受舊欄位、檢查 CONFLICT 並去重', () => {
  const b = backend();
  b.properties.set('ENV', 'TEST');
  const seed = JSON.parse(fixture('production'));
  const row = seed.records[0];
  Object.assign(row, { time: '9:30', duration: 0, futureField: '保留' });
  b.ok('seed', { workspace: 'production', text: JSON.stringify(seed) });
  const fields = { requestId: 'status-1', id: row.id, status: '已解決', baseUpdatedAt: row.updatedAt ?? null };
  const first = b.ok('setRecordStatus', fields);
  assert.deepEqual(b.ok('setRecordStatus', fields), first);
  b.error('CONFLICT', 'setRecordStatus', { ...fields, requestId: 'outdated' });
  b.error('BAD_REQUEST', 'setRecordStatus', { ...fields, requestId: 'bad', status: '錯誤', baseUpdatedAt: first.updatedAt });
  assert.deepEqual(b.production().records[0], { ...row, status: '已解決', updatedAt: first.updatedAt });
});

test('新寫入在 Drive 已儲存但去重結果未寫完時會復原', () => {
  const b = backend();
  b.properties.set('ENV', 'TEST');
  b.seed('personal');
  const fields = { requestId: 'lost-response', log: { date, project: '範例', content: '復原測試' } };
  b.state.failPropertyWrite = key => key.startsWith('REQ_');
  b.error('CORRUPT', 'addLog', fields);
  b.state.failPropertyWrite = () => false;
  b.ok('addLog', fields);
  const { text } = b.ok('readRaw', { workspace: 'personal' });
  assert.equal(JSON.parse(text).logs.filter(item => item.content === '復原測試').length, 1);
});

test('有 requestId 的照片上傳可去重，放棄可先到且不能刪除已參照的照片', () => {
  const b = backend();
  b.seed('production');
  b.properties.set('ENV', 'TEST');
  const fields = { date, name: 'retry.jpg', base64, thumbBase64: base64, requestId: 'photo-1' };
  const discard = requestId => b.ok('deletePhoto', { date, name: fields.name, requestId: 'remove-' + requestId, uploadRequestId: requestId });
  const first = b.ok('uploadPhoto', fields);
  assert.deepEqual(b.ok('uploadPhoto', fields), first);
  discard(fields.requestId);
  assert.equal(b.ok('getPhotos', { items: [{ ...first, kind: 'thumb' }] })[0].error.code, 'NOT_FOUND');
  discard('not-uploaded');
  b.error('CONFLICT', 'uploadPhoto', { ...fields, requestId: 'not-uploaded' });
  const attached = b.ok('uploadPhoto', { ...fields, requestId: 'attached' });
  b.append('attachment', { photos: [attached.name], deleted: true });
  b.error('CONFLICT', 'deletePhoto', { ...attached, requestId: 'remove-attached', uploadRequestId: 'attached' });
});

test('驗證前端與新增 action 限 TEST，仍先驗證裝置權杖', () => {
  const b = backend();
  b.seed('personal');
  b.seed('production');
  b.properties.set('ENV', 'PROD');
  assert.equal(b.send({ action: 'bootstrap', preview: true }).error.code, 'AUTH');
  b.error('BAD_REQUEST', 'bootstrap', { preview: true });
  b.error('BAD_REQUEST', 'addLog', { requestId: 'prod', log: { date, project: '範例', content: '範例' } });
  b.error('BAD_REQUEST', 'readMetrics', { date });
  assert.equal(b.ok('readRaw', { workspace: 'personal' }).text, fixture('personal'));
});

test('metrics 獨立於資料鎖，依台北日追加和去重，拒絕禁用欄位與任意字串', () => {
  const b = backend();
  b.properties.set('ENV', 'TEST');
  const at = '2026-01-10T16:00:00.000Z';
  const entry = { at, action: 'uploadPhoto', roundTripMs: 1100, serverTiming: { authMs: 10, uploadMs: 700 },
    ok: true, errorCode: null, online: true, connection: '4g', standalone: true, ua: 'iPhone iOS 18.2.1',
    originalBytes: 1000, compressedBytes: 500, compressMs: 30, width: 120, height: 200 };
  const log = (requestId, ...entries) => b.ok('logMetrics', { requestId, entries });
  b.state.timeout = true;
  assert.deepEqual(log('metrics-1', entry), { appended: 1 });
  assert.deepEqual(log('metrics-1', entry), { appended: 0 });
  const other = { ...entry, at: '2026-01-10T15:59:59.000Z' };
  assert.deepEqual(log('metrics-2', other, entry), { appended: 1 });
  assert.deepEqual(b.ok('readMetrics', { date: '2026-01-11' }).entries, [entry]);
  assert.deepEqual(b.ok('readMetrics', { date }).entries, [other]);
  for (const [key, value] of Object.entries({ token: 'forbidden', content: 'forbidden', photo: 'forbidden',
    ua: 'iPhone Safari', errorCode: 'forbidden', serverTiming: { extra: 2 } })) {
    b.error('BAD_REQUEST', 'logMetrics', { requestId: 'invalid', entries: [{ ...entry, [key]: value }] });
  }
  const file = b.folder('system', 'logs').getFilesByName('metrics-20260111.jsonl').next();
  assert.equal(file.getBlob().getDataAsString(), JSON.stringify(entry) + '\n');
  assert.equal(b.send({ action: 'readMetrics', date }).error.code, 'AUTH');
  assert.equal(b.send({ action: 'logMetrics', requestId: 'test', entries: [entry] }).error.code, 'AUTH');
});

test('S11 bench 用假 Google 服務跑完清理與換日期', async () => {
  const b = backend();
  b.seed('production');
  b.properties.set('ENV', 'TEST');
  b.properties.set('ORPHAN_MIN_AGE_MINUTES', '0');
  const result = await measureS11(async ({ action, ...fields }) => b.call(action, fields));
  assert.equal(result.pass, true, result.error);
  assert.deepEqual(Object.values(result.checks), Array(6).fill(true));
  assert.equal(result.cleanup.trashed.length, 2);
  assert.equal(result.move.updatedRecords, 1);
});

test('拒絕非本人發碼，註冊碼十分鐘後到期，權杖可列出與撤銷', () => {
  const b = backend();
  b.state.owner = false;
  assert.doesNotMatch(b.gas.doGet().text, /發註冊碼/);
  assert.throws(() => b.gas.issueEnrollmentCode(), { apiCode: 'AUTH' });
  b.state.owner = true;
  assert.ok(!b.gas.doGet().text.includes(b.state.activeEmail));
  const { code, url } = b.gas.issueEnrollmentCode();
  assert.equal(new URL(url).search, '');
  assert.equal(new URL(url).hash, '#enroll=' + code);
  b.state.now += 600000;
  b.error('AUTH', 'enroll', { code, deviceName: '逾期' });
  assert.equal(b.ok('listDevices')[0].hash, undefined);
  b.ok('revoke', { deviceId: b.deviceId });
  b.error('AUTH', 'ping');
});

test('註冊站發出的連結將 API_URL 編碼到 fragment，空值沿用純註冊碼', () => {
  const b = backend();
  const endpoint = 'https://script.google.com/macros/s/sample_test-1/exec';
  b.properties.set('API_URL', endpoint);
  const { code, url } = b.gas.issueEnrollmentCode();
  const page = new URL(url);
  assert.equal(page.search, '');
  assert.equal(page.hash, '#enroll=' + code + '&api=' + encodeURIComponent(endpoint));
  assert.equal(new URLSearchParams(page.hash.slice(1)).get('api'), endpoint);
  b.properties.set('API_URL', ' ');
  const fallback = b.gas.issueEnrollmentCode();
  assert.equal(new URL(fallback.url).hash, '#enroll=' + fallback.code);
});

test('原樣 UTF-8、BOM 拒寫、版本衝突、壞 JSON 保護與鎖逾時', () => {
  const b = backend();
  const workspace = 'system';
  const text = '{\r\n"測試": "😀",\n"值": 2\r\n}\n';
  const fields = { workspace, text, baseRev: null };
  assert.deepEqual(b.ok('readRaw', { workspace }), { text: null, rev: null });
  const { rev } = b.ok('writeRaw', fields);
  assert.deepEqual(b.ok('readRaw', { workspace }), { text, rev });
  b.error('BAD_REQUEST', 'writeRaw', { workspace, text: '\uFEFF' + text, baseRev: rev });
  b.error('CONFLICT', 'writeRaw', fields);
  b.error('BAD_REQUEST', 'writeRaw', { ...fields, workspace: 'production' });
  b.state.timeout = true;
  b.error('LOCK_TIMEOUT', 'writeRaw', fields);
  assert.equal(b.state.waitedFor, 20000);
  b.state.timeout = false;
  const file = b.folder('system').getFilesByName('raw-test.json').next();
  file.setContent('invalid');
  const badRev = b.ok('readRaw', { workspace }).rev;
  b.error('CORRUPT', 'writeRaw', { ...fields, baseRev: badRev });
  assert.equal(file.getBlob().getDataAsString(), 'invalid');
});

test('待完成的寫入在資料已寫、去重表尚未完成時可安全重試', () => {
  const b = backend();
  b.seed('production');
  b.state.failPropertyWrite = key => key.startsWith('REQ_');
  const request = { workspace: 'production', requestId: 'retry', payload: { date } };
  b.error('CORRUPT', 'appendTestRecord', request);
  assert.equal(b.production().records.length, 6);
  assert.ok(b.properties.get('APPEND_PENDING'));
  b.state.failPropertyWrite = () => false;
  assert.deepEqual(b.ok('appendTestRecord', request), { id: 6 });
  assert.equal(b.properties.has('APPEND_PENDING'), false);
  assert.equal(b.production().records.length, 6);
});

test('照片換日期的資料寫入失敗時，原圖與縮圖都搬回', () => {
  const b = backend();
  b.seed('production');
  const { name } = b.upload();
  b.append('with-photo', { photos: [name] });
  const fields = { fromDate: date, toDate: '2026-01-11', name };
  b.state.failWrite = fileName => fileName === 'data.json';
  b.error('CORRUPT', 'moveDate', fields);
  for (const kind of ['full', 'thumb']) {
    assert.equal(b.ok('getPhotos', { items: [{ date, name, kind }] })[0].base64, base64);
    assert.equal(b.ok('getPhotos', { items: [{ date: fields.toDate, name, kind }] })[0].error.code, 'NOT_FOUND');
  }
  assert.equal(b.production().records.at(-1).date, date);
  b.state.failWrite = () => false;
  assert.equal(b.ok('moveDate', fields).updatedRecords, 1);
  assert.equal(b.production().records.at(-1).date, fields.toDate);
  assert.equal(b.ok('getPhotos', { items: [{ date: fields.toDate, name, kind: 'thumb' }] })[0].base64, base64);
});

test('圖片超出 TEST 父層或捷徑時拒絕讀取，壞產線檔拒絕清理', () => {
  const b = backend();
  b.seed('production');
  const { name } = b.upload();
  const dir = b.folder('production', '照片', '20260110');
  const file = dir.getFilesByName(name).next();
  b.properties.delete('PHOTO_INDEX_REV_202601');
  file.parents.push(b.outside);
  assert.equal(b.ok('getPhotos', { items: [{ date, name, kind: 'full' }] })[0].error.code, 'BAD_REQUEST');
  file.parents.pop();
  file.blob.mimeType = 'application/vnd.google-apps.shortcut';
  assert.equal(b.ok('getPhotos', { items: [{ date, name, kind: 'full' }] })[0].error.code, 'BAD_REQUEST');
  b.folder('production').getFilesByName('data.json').next().setContent('{}');
  b.error('CORRUPT', 'orphanScan', { dryRun: false });
  assert.equal(file.isTrashed(), false);
  assert.equal(b.folder('system', 'logs').files().length, 1);
});

const digest = value => createHash('sha256').update(value).digest('hex');
const deviceProperty = b => 'DEV_' + digest(b.token).slice(0, 16);
const reqKey = (deviceId, requestId) => 'REQ_' + digest(JSON.stringify([deviceId, requestId]));
const hour = 60 * 60 * 1000;

function counts(b, service) {
  const keys = b.state.calls.filter(call => call.service === service).map(call => call.method);
  return Object.fromEntries([...new Set(keys)].map(key => [key, keys.filter(item => item === key).length]));
}

function measured(b, action, request) {
  b.state.calls.length = 0;
  const response = b.call(action, request);
  assert.equal(response.ok, true, JSON.stringify(response.error));
  return {
    response, drive: counts(b, 'drive'), properties: counts(b, 'properties'),
    locks: counts(b, 'lock').tryLock ?? 0,
  };
}

const shardFile = (b, month) => b.folder('system', 'photo-index').getFilesByName(month + '.json').next();
const photoIndex = (b, month = '202601') => JSON.parse(shardFile(b, month).getBlob().getDataAsString());
const photoItem = (photo, kind = 'full') => ({ ...photo, kind });

test('照片索引在上傳、換日期、刪除及真正清理後與 Drive 同步', () => {
  const b = backend();
  b.seed('production');
  const photo = b.upload();
  const key = photo.date + '/' + photo.name;
  const entry = {
    full: b.folder('production', '照片', photo.date).getFilesByName(photo.name).next().id,
    thumb: b.folder('production', '縮圖', photo.date).getFilesByName(photo.name).next().id,
    createdAt: b.state.now,
  };
  assert.deepEqual(photoIndex(b), { [key]: entry });
  const duplicate = measured(b, 'uploadPhoto', { date, name: photo.name, base64, thumbBase64: base64 });
  assert.equal(duplicate.response.data.name, 'camera-1.jpg');
  assert.equal(duplicate.drive.getFilesByName, undefined);
  assert.equal(duplicate.drive.getParents, undefined);
  assert.equal(duplicate.locks, 1);
  const toDate = '2026-02-01';
  const moved = b.ok('moveDate', { fromDate: date, toDate, name: photo.name });
  const newKey = moved.date + '/' + photo.name;
  assert.equal(photoIndex(b)[key], undefined);
  assert.deepEqual(photoIndex(b, '202602')[newKey], entry);
  b.ok('deletePhoto', moved);
  assert.deepEqual(photoIndex(b, '202602'), {});

  b.state.now += day;
  const orphan = duplicate.response.data;
  const orphanKey = orphan.date + '/' + orphan.name;
  assert.deepEqual(b.ok('orphanScan', { dryRun: true }).candidates, [orphan]);
  assert.ok(photoIndex(b)[orphanKey]);
  assert.deepEqual(b.ok('orphanScan', { dryRun: false }).trashed, [orphan]);
  assert.deepEqual(photoIndex(b), {});
});

test('索引缺項時依路徑解析，下一次 Drive 寫入時補齊兩種檔案', () => {
  const b = backend();
  const existing = b.upload();
  const name = 'legacy.jpg';
  const photo = { date: existing.date, name };
  const full = b.folder('production', '照片', photo.date).createFile(name, 'legacy full', 'image/jpeg');
  const thumb = b.folder('production', '縮圖', photo.date).createFile(name, 'legacy thumb', 'image/jpeg');
  const key = photo.date + '/' + name;
  assert.equal(photoIndex(b)[key], undefined);
  const miss = measured(b, 'getPhotos', { items: [photoItem(photo, 'thumb')] });
  assert.ok(miss.drive.getFilesByName && miss.drive.getParents);
  assert.equal(miss.locks, 0);
  assert.equal(miss.response.data[0].base64, Buffer.from('legacy thumb').toString('base64'));
  assert.equal(photoIndex(b)[key], undefined);
  b.ok('writeRaw', { workspace: 'system', text: '{}', baseRev: null });
  assert.deepEqual(photoIndex(b)[key], { full: full.id, thumb: thumb.id, createdAt: full.createdAt });
  assert.deepEqual(measured(b, 'getPhotos', { items: [photoItem(photo, 'thumb')] }).drive, {});
});

test('getPhotos 隔離 HTTP 錯誤與無效的用戶端 fileId', () => {
  const b = backend();
  const first = b.upload();
  const second = b.upload('good.jpg');
  const outside = b.outside.createFile('outside.jpg', 'outside contents', 'image/jpeg');
  const failed = photoIndex(b)[first.date + '/' + first.name].full;
  b.state.fetchStatus = id => id === failed ? 503 : null;
  b.error('BAD_REQUEST', 'getPhotos', { fileId: outside.id, items: [photoItem(second)] });
  const result = measured(b, 'getPhotos', {
    items: [photoItem(first), { ...photoItem(second), fileId: outside.id }, photoItem(second)],
  });
  assert.equal(result.response.data[0].error.code, 'PHOTO_FETCH');
  assert.equal(result.response.data[1].error.code, 'BAD_REQUEST');
  assert.equal(result.response.data[2].base64, base64);
  assert.deepEqual(counts(b, 'fetch'), { fetchAll: 1 });
  assert.equal(b.state.calls.find(call => call.service === 'fetch').key, 2);

  const tampered = photoIndex(b);
  tampered[second.date + '/' + second.name].full = outside.id;
  shardFile(b, '202601').setContent(JSON.stringify(tampered));
  b.cache.clear();
  assert.equal(b.ok('getPhotos', { items: [photoItem(second)] })[0].base64, base64);
});

test('getPhotos 在 fetchAll 傳輸層擲錯時隔離單張故障', () => {
  const b = backend();
  const first = b.upload();
  const good = b.upload('good.jpg');
  const failed = photoIndex(b)[first.date + '/' + first.name].full;
  b.state.fetchStatus = id => {
    if (id === failed) throw Error('fake transport error');
    return null;
  };
  const result = b.ok('getPhotos', { items: [photoItem(first), photoItem(good)] });
  assert.equal(result[0].error.code, 'PHOTO_FETCH');
  assert.equal(result[1].base64, base64);
});

test('rebuildPhotoIndex 鎖內重建實際照片路徑並保留只有其中一種檔案的項目', () => {
  const b = backend();
  const original = b.upload();
  const fullDir = b.folder('production', '照片', original.date);
  const thumbDir = b.folder('production', '縮圖', original.date);
  const removed = fullDir.getFilesByName(original.name).next();
  const remaining = thumbDir.getFilesByName(original.name).next();
  removed.setTrashed(true);
  b.state.now += 100;
  const onlyFull = fullDir.createFile('new.jpg', 'legacy', 'image/jpeg');
  thumbDir.createFile('shortcut.jpg', 'shortcut', 'application/vnd.google-apps.shortcut');
  const probe = measured(b, 'rebuildPhotoIndex');
  assert.equal(probe.locks, 1);
  assert.deepEqual(probe.response.data, { count: 2 });
  assert.deepEqual(photoIndex(b), {
    [original.date + '/' + original.name]: { full: null, thumb: remaining.id, createdAt: remaining.createdAt },
    [original.date + '/' + onlyFull.name]: { full: onlyFull.id, thumb: null, createdAt: onlyFull.createdAt },
  });
  assert.equal(b.ok('getPhotos', { items: [photoItem(original)] })[0].error.code, 'NOT_FOUND');
});

test('索引寫入失敗後停用舊索引，下一次照片寫入按 Drive 重建', () => {
  const b = backend();
  b.seed('production');
  const photo = b.upload();
  b.state.failWrite = name => name === '202601.json';
  b.error('CORRUPT', 'deletePhoto', photo);
  assert.equal(b.ok('getPhotos', { items: [photoItem(photo)] })[0].error.code, 'NOT_FOUND');
  b.state.failWrite = () => false;
  const newPhoto = b.upload('new.jpg');
  assert.deepEqual(Object.keys(photoIndex(b)), [newPhoto.date + '/' + newPhoto.name]);
});

test('分片超過 100 KB 時直接讀 Drive 且不把分片放入 ScriptCache', () => {
  const b = backend();
  const start = b.upload();
  const dir = b.folder('production', '照片', start.date);
  for (let i = 0; i < 160; i++) dir.createFile('相'.repeat(220) + i + '.jpg', 'legacy', 'image/jpeg');
  assert.equal(b.ok('rebuildPhotoIndex').count, 161);
  const revision = b.properties.get('PHOTO_INDEX_REV_202601');
  assert.ok(revision);
  assert.equal(b.cache.has('PHOTO:202601:' + revision), false);
  const probe = measured(b, 'getPhotos', { items: [photoItem(start, 'thumb')] });
  assert.deepEqual(probe.drive, { getFileById: 1, isTrashed: 1, getBlob: 1 });
  assert.deepEqual(counts(b, 'fetch'), { fetchAll: 1 });
  assert.equal(probe.response.data[0].base64, base64);
});

test('S6 上傳命中同月索引和日期資料夾 ID，兩份 JPEG 只送一次 fetchAll', t => {
  const b = backend();
  const original = b.upload('測試.jpg');
  const fullBytes = Buffer.from([0xff, 0xd8, 0x80, 0xfe, 0xff, 0xd9]);
  const thumbBytes = Buffer.from([0xff, 0xd8, 0x90, 0xf0, 0xff, 0xd9]);
  Object.assign(b.state.costs, { getProperty: 2, fetchAll: 42, getFileById: 14, isTrashed: 2, setContent: 18 });
  const probe = measured(b, 'uploadPhoto', {
    date, name: original.name, base64: fullBytes.toString('base64'), thumbBase64: thumbBytes.toString('base64'),
  });
  const { data, timing } = probe.response;
  assert.equal(data.name, '測試-1.jpg');
  assert.deepEqual(probe.drive, { getFileById: 1, isTrashed: 1, setContent: 1 });
  assert.deepEqual(counts(b, 'fetch'), { fetchAll: 1 });
  assert.equal(b.state.calls.find(call => call.service === 'fetch').key, 2);
  assert.ok(b.state.calls.filter(call => call.service === 'fetch').every(call => call.locked));
  assert.equal(timing.folderMs, 4);
  assert.equal(timing.uploadMs, 42);
  assert.ok(timing.indexMs >= 34);
  assert.equal(timing.driveWriteMs, 0);
  const [full, thumb] = b.ok('getPhotos', { items: [photoItem(data), photoItem(data, 'thumb')] });
  assert.equal(full.base64, fullBytes.toString('base64'));
  assert.equal(thumb.base64, thumbBytes.toString('base64'));
  t.diagnostic('1 warm photo upload: DriveApp=3 (getFileById, isTrashed, setContent), fetchAll=1 (2 multipart POSTs)');
});

test('原圖或縮圖哪一份失敗都會回收另一份，且維持原分片', () => {
  for (const failedKind of ['full', 'thumb']) {
    const b = backend();
    const { date: compact } = b.upload();
    const before = photoIndex(b);
    const originalRevision = b.properties.get('PHOTO_INDEX_REV_202601');
    b.state.uploadStatus = kind => kind === failedKind ? 403 : 200;
    b.state.calls.length = 0;
    b.error('PHOTO_UPLOAD', 'uploadPhoto', { date, name: 'partial.jpg', base64, thumbBase64: base64 });
    assert.deepEqual(counts(b, 'fetch'), { fetchAll: 1 });
    assert.equal(counts(b, 'drive').setTrashed, 1);
    assert.equal(counts(b, 'drive').setContent, undefined);
    const succeeded = b.folder('production', failedKind === 'full' ? '縮圖' : '照片', compact);
    const failed = b.folder('production', failedKind === 'full' ? '照片' : '縮圖', compact);
    assert.equal(succeeded.children.find(file => file.name === 'partial.jpg').trashed, true);
    assert.equal(failed.children.find(file => file.name === 'partial.jpg'), undefined);
    assert.deepEqual(photoIndex(b), before);
    assert.equal(b.properties.get('PHOTO_INDEX_REV_202601'), originalRevision);
  }
});

test('上傳回應遺失時只回收該批，且索引寫入失敗時也會回收新檔', () => {
  const b = backend();
  const existing = b.upload();
  const before = photoIndex(b);
  const upload = name => ({ date, name, base64, thumbBase64: base64 });
  b.state.loseUploadResponse = true;
  b.state.calls.length = 0;
  b.error('PHOTO_UPLOAD', 'uploadPhoto', upload('lost.jpg'));
  assert.deepEqual(b.state.calls.filter(call => call.service === 'fetch').map(call => call.key), [2, 1]);
  assert.equal(counts(b, 'drive').setTrashed, 2);
  b.state.loseUploadResponse = false;
  b.state.failWrite = name => name === '202601.json';
  b.error('CORRUPT', 'uploadPhoto', upload('index-failed.jpg'));
  assert.deepEqual(photoIndex(b), before);
  for (const kind of ['照片', '縮圖']) {
    const dir = b.folder('production', kind, existing.date);
    assert.deepEqual(dir.files().map(file => file.name), [existing.name]);
    assert.deepEqual(dir.children.filter(file => file.trashed).map(file => file.name), ['lost.jpg', 'index-failed.jpg']);
  }
});

test('不同月份各自快取，下載可跨月，上傳只寫當月分片', () => {
  const b = backend();
  const jan = b.upload('jan.jpg');
  const feb = b.upload('feb.jpg', '2026-02-10');
  const january = shardFile(b, '202601');
  const february = shardFile(b, '202602');
  const originalFeb = photoIndex(b, '202602');
  const febRevision = b.properties.get('PHOTO_INDEX_REV_202602');
  b.cache.clear();
  const items = [photoItem(feb, 'thumb'), photoItem(jan), photoItem(feb)];
  const cold = measured(b, 'getPhotos', { items });
  assert.equal(cold.drive.getBlob, 2);
  assert.deepEqual(b.state.calls.filter(call => call.method === 'getFileById').map(call => call.key),
    [february.id, january.id]);
  assert.deepEqual(cold.response.data, items.map(photo => ({ ...photo, base64 })));
  assert.deepEqual(counts(b, 'fetch'), { fetchAll: 1 });
  assert.deepEqual(measured(b, 'getPhotos', { items }).drive, {});

  const write = measured(b, 'uploadPhoto', { date, name: 'later.jpg', base64, thumbBase64: base64 });
  assert.equal(write.response.data.date, jan.date);
  assert.deepEqual(b.state.calls.filter(call => call.method === 'getFileById').map(call => call.key), [january.id]);
  assert.deepEqual(photoIndex(b, '202602'), originalFeb);
  assert.equal(b.properties.get('PHOTO_INDEX_REV_202602'), febRevision);
});

test('月份分片已有其他日期時，仍掃描未建索引日期的舊照片並避開同名', () => {
  const b = backend();
  b.upload();
  const day = '20260112';
  const fullDir = b.folder('production', '照片').createFolder(day);
  const thumbDir = b.folder('production', '縮圖').createFolder(day);
  const full = fullDir.createFile('legacy.jpg', 'legacy full', 'image/jpeg');
  const thumb = thumbDir.createFile('legacy.jpg', 'legacy thumb', 'image/jpeg');
  const fresh = b.upload('legacy.jpg', day);
  assert.deepEqual(fresh, { date: day, name: 'legacy-1.jpg' });
  assert.deepEqual(photoIndex(b)[day + '/legacy.jpg'], { full: full.id, thumb: thumb.id, createdAt: full.createdAt });
  assert.equal(b.properties.get('ID_production/照片/' + day), b.root.id + ':' + fullDir.id);
  assert.equal(b.properties.get('ID_production/縮圖/' + day), b.root.id + ':' + thumbDir.id);
});

test('重建會由 Drive 照片遷移舊索引，所有分片寫好後才回收舊檔', () => {
  const b = backend();
  b.upload('jan.jpg');
  b.upload('feb.jpg', '2026-02-10');
  const originals = ['202601', '202602'].map(month => photoIndex(b, month));
  for (const month of ['202601', '202602']) {
    shardFile(b, month).setTrashed(true);
    b.properties.delete('PHOTO_INDEX_REV_' + month);
  }
  const old = b.folder('system').createFile('photo-index.json',
    JSON.stringify(Object.assign({}, ...originals)), 'application/json');
  b.properties.set('PHOTO_INDEX_REV', 'legacy');
  b.properties.set('ID_system/photo-index.json', b.root.id + ':' + old.id);
  b.state.failWrite = name => name === '202602.json';
  b.error('CORRUPT', 'rebuildPhotoIndex');
  assert.equal(old.isTrashed(), false);
  b.state.failWrite = () => false;
  assert.deepEqual(b.ok('rebuildPhotoIndex'), { count: 2 });
  assert.deepEqual(['202601', '202602'].map(month => photoIndex(b, month)), originals);
  assert.equal(old.isTrashed(), true);
  assert.equal(b.properties.has('PHOTO_INDEX_REV'), false);
  assert.equal(b.properties.has('ID_system/photo-index.json'), false);
});

test('20 張命中索引的縮圖只用一次 fetchAll，不呼叫 DriveApp', t => {
  const b = backend();
  const items = Array.from({ length: 20 }, (_, i) => photoItem(b.upload('thumb-' + i + '.jpg'), 'thumb'));
  b.state.costs.fetchAll = 42;
  const probe = measured(b, 'getPhotos', { items });
  assert.deepEqual(probe.drive, {});
  assert.deepEqual(counts(b, 'fetch'), { fetchAll: 1 });
  assert.equal(b.state.calls.find(call => call.service === 'fetch').key, 20);
  assert.equal(probe.locks, 0);
  assert.equal(probe.response.timing.fetchMs, 42);
  assert.equal(probe.response.timing.indexMs, 0);
  assert.equal(probe.response.data.filter(photo => photo.base64 === base64).length, 20);
  t.diagnostic('20 thumbnails: DriveApp=0, fetchAll=1');
});

test('12 小時內不寫裝置時間，超過後讀取仍不取鎖且撤銷會清除快取', () => {
  const b = backend();
  const id = deviceProperty(b);
  const seen = 'SEEN_' + id.slice(4);
  const enrolledAt = b.state.now;
  for (const elapsed of [1, 12 * hour]) {
    b.state.now = enrolledAt + elapsed;
    const probe = measured(b, 'ping');
    assert.deepEqual(probe.drive, {});
    assert.deepEqual(probe.properties, { getProperty: 1 });
    assert.equal(probe.locks, 0);
  }
  b.state.now++;
  b.state.timeout = true;
  const probe = measured(b, 'ping');
  assert.deepEqual(probe.properties, { getProperty: 2, setProperty: 1 });
  assert.equal(probe.locks, 0);
  assert.ok(b.cache.has(seen));
  assert.equal(b.ok('listDevices')[0].lastUsedAt, b.state.now);
  assert.deepEqual(measured(b, 'ping').properties, { getProperty: 1 });
  b.state.now += 301000; // Cache expiry should not force another timestamp write.
  assert.deepEqual(measured(b, 'ping').properties, { getProperty: 2 });
  assert.deepEqual(measured(b, 'ping').properties, { getProperty: 1 });
  b.state.timeout = false;
  b.ok('revoke', { deviceId: b.deviceId });
  assert.equal(b.cache.has(seen), false);
  assert.equal(b.properties.has(seen), false);
  assert.equal(b.properties.has(id), false);
  b.cache.set(seen, { value: JSON.stringify({ deviceId: b.deviceId, at: b.state.now }), expiresAt: b.state.now + 300000 });
  b.error('AUTH', 'ping');
});

test('90 天依最新實際使用時間過期，撤銷與驗證比較使用完整雜湊', () => {
  const b = backend();
  const id = deviceProperty(b);
  const device = JSON.parse(b.properties.get(id));
  b.properties.set(id, JSON.stringify({ ...device, hash: device.hash.slice(0, 16) + '0'.repeat(48) }));
  b.error('AUTH', 'ping');
  b.properties.set(id, JSON.stringify(device));
  b.state.now += 89 * day;
  b.ok('ping');
  b.state.now += 90 * day;
  b.error('AUTH', 'ping');
});

test('熱路徑以 fakes 量出 Drive、Properties 和鎖的呼叫次數', () => {
  const b = backend();
  const workspace = 'system';
  const text = '{"中文":"😀"}';
  const rev = b.ok('writeRaw', { workspace, text, baseRev: null }).rev;
  b.seed('personal');
  b.seed('production');
  const photo = { ...b.upload(), kind: 'thumb' };
  b.state.costs.getBlob = 7;
  b.state.costs.setContent = 11;
  const record = { workspace: 'production', requestId: 'measured', payload: { date } };
  const expected = [
    ['ping', undefined, {}, { getProperty: 1 }, 0],
    ['listDevices', undefined, {}, { getProperty: 1, getProperties: 1 }, 0],
    ['bootstrap', undefined, { getFileById: 2, isTrashed: 2, getBlob: 2 }, { getProperty: 4 }, 0],
    ['readRaw', { workspace }, { getFileById: 1, isTrashed: 1, getBlob: 1 }, { getProperty: 3 }, 0],
    ['writeRaw', { workspace, text, baseRev: rev }, { getFileById: 1, isTrashed: 1, getBlob: 1, setContent: 1 },
      { getProperty: 4 }, 1],
    ['appendTestRecord', record, { getFileById: 1, isTrashed: 1, getBlob: 1, setContent: 1 },
      { getProperty: 6, setProperty: 2, getProperties: 1, deleteProperty: 1 }, 1],
    ['appendTestRecord', record, {}, { getProperty: 5 }, 1],
  ];
  for (const [action, input, drive, properties, locks] of expected) {
    const result = measured(b, action, input);
    assert.deepEqual(result.drive, drive, action);
    assert.deepEqual(result.properties, properties, action);
    assert.equal(result.locks, locks, action);
    assert.equal(b.state.calls[0].locked, false);
    assert.equal(result.response.timing.driveReadMs, 7 * (drive.getBlob ?? 0));
    assert.equal(result.response.timing.driveWriteMs, 11 * (drive.setContent ?? 0));
  }
  b.state.timeout = true;
  assert.equal(measured(b, 'getPhotos', { items: [photo] }).locks, 0);
  assert.equal(measured(b, 'orphanScan', { dryRun: true }).locks, 0);
});

test('固定檔或照片資料夾失效時重新解析並驗證新的父層', () => {
  const b = backend();
  const workspace = 'system';
  b.ok('writeRaw', { workspace, text: '{"before":true}', baseRev: null });
  const dir = b.folder('system');
  const first = dir.getFilesByName('raw-test.json').next();
  first.setTrashed(true);
  const newer = dir.createFile('raw-test.json', '{"after":true}', 'application/json');
  const retry = measured(b, 'readRaw', { workspace });
  assert.equal(retry.response.data.text, '{"after":true}');
  assert.ok(retry.drive.getParents > 0);
  assert.equal(retry.properties.deleteProperty, 1);
  assert.ok(b.properties.get('ID_system/raw-test.json').endsWith(':' + newer.id));
  assert.equal(measured(b, 'readRaw', { workspace }).drive.getParents, undefined);

  const photo = b.upload();
  const name = photo.name;
  const child = b.folder('production', '照片', photo.date);
  child.setTrashed(true);
  const newDir = b.folder('production', '照片').createFolder(photo.date);
  newDir.createFile(name, 'synthetic', 'image/jpeg');
  const get = measured(b, 'getPhotos', { items: [{ ...photo, kind: 'full' }] });
  assert.equal(get.response.data[0].base64, Buffer.from('synthetic').toString('base64'));
  assert.equal(get.properties.deleteProperty, 1);
  assert.ok(b.properties.get('ID_production/照片/' + photo.date).endsWith(':' + newDir.id));

  const rootId = b.properties.get('ROOT_FOLDER_ID');
  b.properties.set('ID_system/raw-test.json', rootId + ':unavailable');
  assert.equal(measured(b, 'readRaw', { workspace }).response.data.text, '{"after":true}');
  b.properties.set('ID_system/raw-test.json', 'another-root:' + newer.id);
  assert.ok(measured(b, 'readRaw', { workspace }).drive.getParents > 0);
});

test('REQ_ 清理每次最多 50 筆、上限 500 筆，過期 requestId 可重新使用', () => {
  const b = backend();
  b.seed('production');
  for (let i = 0; i < 500; i++) {
    const at = b.state.now - (i < 60 ? 7 * day : 1);
    b.properties.set(reqKey(b.deviceId, 'row-' + i), JSON.stringify({ at, result: { id: 1 } }));
  }
  b.state.calls.length = 0;
  assert.equal(b.append('row-0').id, 6);
  const requestRemovals = b.state.calls.filter(call => call.method === 'deleteProperty' && call.key.startsWith('REQ_'));
  assert.equal(requestRemovals.length, 50);
  assert.equal(requestRemovals.every(call => call.locked), true);
  const entries = () => [...b.properties.keys()].filter(key => key.startsWith('REQ_'));
  assert.equal(entries().length, 450);
  assert.equal(b.append('row-0').id, 6);
  b.append('cleanup');
  assert.equal(entries().length, 442);
  for (let i = 0; i < 58; i++) {
    b.properties.set(reqKey(b.deviceId, 'capacity-' + i), JSON.stringify({ at: b.state.now - day, result: { id: 1 } }));
  }
  assert.equal(entries().length, 500);
  b.append('capacity-new');
  assert.equal(entries().length, 500);
});

test('孤兒預覽保留待復原 append，寫入版才在鎖內修復', () => {
  const b = backend();
  b.seed('production');
  b.state.failPropertyWrite = key => key.startsWith('REQ_');
  const request = { workspace: 'production', requestId: 'preview-recovery', payload: { date } };
  b.error('CORRUPT', 'appendTestRecord', request);
  const pending = b.properties.get('APPEND_PENDING');
  assert.ok(pending);
  b.state.failPropertyWrite = () => false;
  b.state.timeout = true;
  const preview = measured(b, 'orphanScan', { dryRun: true });
  assert.equal(preview.locks, 0);
  assert.equal(preview.response.timing.driveWriteMs, 0);
  assert.equal(b.properties.get('APPEND_PENDING'), pending);
  assert.equal(b.properties.has(reqKey(b.deviceId, request.requestId)), false);
  b.state.timeout = false;
  b.ok('orphanScan', { dryRun: false });
  assert.equal(b.properties.has('APPEND_PENDING'), false);
  assert.deepEqual(b.ok('appendTestRecord', request), { id: 6 });
  assert.equal(b.production().records.length, 6);
});

test('TEST 初始化搬移舊裝置與去重結果，重跑初始化不會恢復已撤銷裝置', () => {
  const b = backend();
  b.seed('production');
  const id = deviceProperty(b);
  const stored = b.properties.get(id);
  b.properties.delete(id);
  const system = b.root.createFolder('system');
  system.createFile('devices.json', '[' + stored + ']', 'application/json');
  system.createFile('requests.json', JSON.stringify({ entries: [
    { deviceId: b.deviceId, requestId: 'legacy', at: b.state.now, result: { id: 5 } },
  ], pending: null }), 'application/json');
  b.error('AUTH', 'ping');
  b.gas.initializeTest();
  b.ok('ping');
  assert.deepEqual(b.ok('appendTestRecord', { workspace: 'production', requestId: 'legacy', payload: { date } }), { id: 5 });
  assert.equal(b.production().records.length, 5);
  b.ok('revoke', { deviceId: b.deviceId });
  b.gas.initializeTest();
  b.error('AUTH', 'ping');
});

test('唯讀裝置活動更新與撤銷交錯時，舊權杖仍然失效', () => {
  const b = backend();
  const key = deviceProperty(b);
  b.state.now += 12 * hour + 1;
  const admin = b.send({ action: 'enroll', code: b.gas.issueEnrollmentCode().code, deviceName: 'TEST 管理裝置' });
  assert.equal(admin.ok, true);
  const seen = 'SEEN_' + key.slice(4);
  b.state.failPropertyWrite = written => {
    if (written === seen) {
      b.ok('revoke', { token: admin.data.token, deviceId: b.deviceId });
    }
    return false;
  };
  b.ok('ping');
  assert.equal(b.properties.has(key), false);
  b.error('AUTH', 'ping');
});

test('不同裝置共用 requestId 時，各自只新增一次', () => {
  const b = backend();
  b.seed('production');
  const second = b.send({ action: 'enroll', code: b.gas.issueEnrollmentCode().code, deviceName: 'TEST 第二台' });
  assert.equal(second.ok, true);
  const payload = { date };
  const request = { workspace: 'production', requestId: 'shared', payload, token: second.data.token };
  assert.equal(b.append('shared', payload).id, 6);
  assert.equal(b.ok('appendTestRecord', request).id, 7);
  assert.equal(b.append('shared', payload).id, 6);
  assert.equal(b.ok('appendTestRecord', request).id, 7);
});
