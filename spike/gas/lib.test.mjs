import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { loadGas } from './fakes.mjs';

const lib = loadGas();
const plain = value => JSON.parse(JSON.stringify(value));
const day = 86400000;
const now = day * 100;
const fixed = '2026-01-01T00:00:00.000Z';

test('雜湊為 SHA-256，比對完整的雜湊值', () => {
  const digest = text => createHash('sha256').update(text).digest();
  const hash = lib.hashHex_('sample', digest);
  assert.equal(hash, digest('sample').toString('hex'));
  assert.equal(hash.length, 64);
  assert.ok(lib.sameHash_(hash, hash));
  assert.equal(lib.sameHash_(lib.hashHex_('other', digest), hash), false);
});

test('註冊碼到期即拒絕，使用後立即失效', () => {
  const codes = [{ hash: 'sample', expiresAt: 100 }];
  assert.equal(lib.consumeCode_(codes, 'sample', 100), false);
  assert.equal(lib.consumeCode_(codes, 'other', 99), false);
  assert.equal(lib.consumeCode_(codes, 'sample', 99), true);
  assert.equal(lib.consumeCode_(codes, 'sample', 99), false);
});

test('舊去重表搬移時保留最多 500 筆、最久 7 天', () => {
  const entries = Array.from({ length: 502 }, (_, at) => ({ at: now - 502 + at, deviceId: 'a', requestId: String(at), result: at }));
  entries.unshift({ at: now - day * 7, deviceId: 'a', requestId: 'old' });
  const trimmed = lib.recentRequests_(entries, now);
  assert.equal(trimmed.length, 500);
  assert.equal(trimmed[0].requestId, '2');
  assert.equal(lib.recentRequests_([entries[0]], now).length, 0);
});

for (const [name, format] of [['personal', lib.formatPersonal], ['production', lib.formatProduction]]) {
  test(name + ' 原始範例 parse → format 逐位元組相同', () => {
    const fixture = readFileSync(new URL('fixtures/' + name + '.json', import.meta.url));
    const parsed = JSON.parse(fixture.toString('utf8'));
    assert.deepEqual(Buffer.from(format(parsed, { example: true, now: fixed }), 'utf8'), fixture);
  });
}

test('預設使用兩套舊 saveStore 實際的 JSON 格式與時間戳', () => {
  const personal = { projects: ['專案'], todos: [{ id: 1 }], logs: [], _meta: { custom: true, savedAt: 'old' } };
  assert.equal(lib.formatPersonal(personal, { now: fixed }), JSON.stringify({
    _meta: { schemaVersion: '1.0', app: '個人工作日誌', custom: true, savedAt: fixed },
    projects: ['專案'], todos: [{ id: 1 }], logs: [],
  }, null, 2));
  const prod = { _meta: { schemaVersion: '1.1', exportedAt: 'old' }, records: [{ id: 1, extra: 42 }], unknown: '保留' };
  assert.equal(lib.formatProduction(prod, { now: fixed }), JSON.stringify({
    _meta: { schemaVersion: '1.2', app: '產線日誌', exportedAt: fixed },
    records: [{ id: 1, extra: 42 }], equipmentMap: [], unknown: '保留',
  }, null, 2));
});

test('照片依相同 stem 加流水號，拒絕不合法日期與跳脫路徑', () => {
  assert.equal(lib.uniquePhotoName_('測試.jpg', () => false), '測試.jpg');
  assert.equal(lib.uniquePhotoName_('測試.jpg', name => name === '測試.jpg'), '測試-1.jpg');
  assert.equal(lib.uniquePhotoName_('測試.jpg', name => ['測試.jpg', '測試-1.jpg'].includes(name)), '測試-2.jpg');
  assert.equal(lib.photoDate_('20240229'), '20240229');
  assert.equal(lib.photoDate_('2026-02-29'), null);
  assert.equal(lib.photoName_('../test.jpg'), false);
});

test('孤兒判斷保留刪除紀錄的參照、未滿 24 小時的檔案與維護中的檔案', () => {
  const references = lib.photoReferences_([{ date: '2026-01-01', photos: ['sample.jpg'], deleted: true }]);
  const photo = { date: '20260101', name: 'sample.jpg', createdAt: now - day - 1 };
  assert.equal(lib.isOrphan_(photo, references, now, false), false);
  photo.date = '20260102';
  assert.equal(lib.isOrphan_(photo, references, now, false), true);
  assert.equal(lib.isOrphan_(photo, references, now, true), false);
  photo.createdAt = now - day + 1;
  assert.equal(lib.isOrphan_(photo, references, now, false), false);
});

test('以父層逐級追到 TEST 根，拒絕外部父層與循環', () => {
  const root = { id: 'root', parents: [] };
  const outside = { id: 'outside', parents: [] };
  const nested = { id: 'nested', parents: [root] };
  const file = { id: 'file', parents: [nested] };
  const check = node => lib.insideRoot_(node, root.id, node => node.id, node => node.parents);
  assert.equal(check(file), true);
  file.parents.push(outside);
  assert.equal(check(file), false);
  file.parents = [file];
  assert.equal(check(file), false);
  assert.deepEqual(plain(lib.orderedPayload_({}, { schemaVersion: '1' }, ['records'])), {
    _meta: { schemaVersion: '1' }, records: [],
  });
});
