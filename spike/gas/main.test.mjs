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
  const upload = (name = 'camera.jpg') => ok('uploadPhoto', { date, name, base64, thumbBase64: base64 });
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
  b.error('BAD_REQUEST', 'getPhotos', { items: [photo('../camera.jpg')] });
  b.append('deleted', { photos: [first.name], deleted: true });
  b.error('CONFLICT', 'deletePhoto', first);
  assert.deepEqual(b.ok('orphanScan', { dryRun: true }).candidates, []);
  b.state.now += day + 1;
  b.properties.set('MAINTENANCE', '1');
  assert.deepEqual(b.ok('orphanScan', { dryRun: false }), { dryRun: false, maintenance: true, candidates: [], trashed: [] });
  b.properties.delete('MAINTENANCE');
  assert.deepEqual(b.ok('orphanScan', { dryRun: true }).candidates, [second, third]);
  assert.deepEqual(b.ok('orphanScan', { dryRun: false }).trashed, [second, third]);
  b.error('NOT_FOUND', 'getPhotos', { items: [photo(second.name)] });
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
    assert.equal(b.ok('getPhotos', { items: [{ date, name, kind }] }).length, 1);
    b.error('NOT_FOUND', 'getPhotos', { items: [{ date: fields.toDate, name, kind }] });
  }
  assert.equal(b.production().records.at(-1).date, date);
  b.state.failWrite = () => false;
  assert.equal(b.ok('moveDate', fields).updatedRecords, 1);
  assert.equal(b.production().records.at(-1).date, fields.toDate);
  assert.equal(b.ok('getPhotos', { items: [{ date: fields.toDate, name, kind: 'thumb' }] }).length, 1);
});

test('圖片超出 TEST 父層或捷徑時拒絕讀取，壞產線檔拒絕清理', () => {
  const b = backend();
  b.seed('production');
  const { name } = b.upload();
  const dir = b.folder('production', '照片', '20260110');
  const file = dir.getFilesByName(name).next();
  file.parents.push(b.outside);
  b.error('BAD_REQUEST', 'getPhotos', { items: [{ date, name, kind: 'full' }] });
  file.parents.pop();
  file.blob.mimeType = 'application/vnd.google-apps.shortcut';
  b.error('BAD_REQUEST', 'getPhotos', { items: [{ date, name, kind: 'full' }] });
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
      { getProperty: 3 }, 1],
    ['appendTestRecord', record, { getFileById: 1, isTrashed: 1, getBlob: 1, setContent: 1 },
      { getProperty: 5, setProperty: 2, getProperties: 1, deleteProperty: 1 }, 1],
    ['appendTestRecord', record, {}, { getProperty: 4 }, 1],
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
