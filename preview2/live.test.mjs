import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyHash, liveRoute, parseBootstrap } from './live.mjs';
import { deviceSummary } from './metrics.mjs';
import { loadSpikeSettings, parseEnrollment, spikeSetupKey } from '../spike/web/lib.mjs';

test('註冊 hash 只接受 enroll 前綴，路由查詢不當成註冊', () => {
  const code = 'f'.repeat(64);
  const fragment = '#enroll=' + code;
  assert.deepEqual(classifyHash(fragment), { kind: 'enroll' });
  assert.deepEqual(parseEnrollment(fragment), { code, url: null });
  assert.throws(() => parseEnrollment('#enroll=bad'));
  const route = classifyHash('#/l/records?open=27&enroll=' + code);
  assert.equal(route.kind, 'route');
  assert.equal(route.path, '/l/records');
  assert.equal(route.params.get('open'), '27');
  assert.equal(classifyHash('#api=anything&enroll=' + code).path, '/');
  assert.equal(liveRoute(classifyHash('#/l/new?edit=26')), false);
  assert.equal(liveRoute(classifyHash('#/l/new?copy=26')), true);
});

test('preview 共用 spike 的設定鍵，也讀得到直接由 index.html 註冊的舊設定', () => {
  const path = '/test/';
  const storage = new Map([[spikeSetupKey(path), '{"createdAt":2}'],
    ['work-diary-spike:/test/index.html:setup', '{"createdAt":1}']]);
  const read = { getItem: key => storage.get(key) };
  assert.deepEqual(loadSpikeSettings(read, path + 'index.html'), { createdAt: 2 });
  storage.delete(spikeSetupKey(path));
  assert.deepEqual(loadSpikeSettings(read, path), { createdAt: 1 });
});

test('bootstrap 讀兩份原文、保留 rev，格式不合法會拒絕', () => {
  const personal = { projects: [], todos: [], logs: [] };
  const production = { records: [] };
  const data = { personal: { text: '\uFEFF' + JSON.stringify(personal), rev: 'p' },
    production: { text: JSON.stringify(production), rev: 'l' } };
  assert.deepEqual(parseBootstrap(data), { personal, production, rev: { personal: 'p', production: 'l' } });
  assert.throws(() => parseBootstrap({ ...data, production: { text: '{}' } }));
});

test('裝置摘要只保留類型與 iOS 版本', () => {
  assert.equal(deviceSummary('iPhone; CPU iPhone OS 18_2_1 like Mac OS X; Safari', 'iPhone', 5), 'iPhone iOS 18.2.1');
  assert.equal(deviceSummary('iPad; CPU OS 17_0 like Mac OS X', 'iPad', 5), 'iPad iOS 17.0');
  assert.equal(deviceSummary('Macintosh; Safari', 'MacIntel', 5), 'iPad');
  assert.equal(deviceSummary('Windows; Desktop Build', 'Win32', 0), '其他');
});
