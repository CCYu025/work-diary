import assert from 'node:assert/strict';
import test from 'node:test';
import { apiUrl, equalUtf8, fitSize, parseEnrollment, percentile, takeEnrollment, testJson } from './lib.mjs';

test('百分位以 nearest-rank 計算且保留輸入順序', () => {
  const samples = [4, 2, 1, 3];
  assert.equal(percentile(samples, 0.5), 2);
  assert.equal(percentile(samples, 0.95), 4);
  assert.equal(percentile([], 0.5), null);
  assert.deepEqual(samples, [4, 2, 1, 3]);
});

test('讀取 URL fragment 並同步移除它，保留路徑、搜尋參數與歷史狀態', () => {
  const code = 'a0'.repeat(32);
  const location = { hash: '#enroll=' + code, pathname: '/work/spike/', search: '?mode=test' };
  let replaced;
  const history = { state: { test: true }, replaceState: (...args) => { replaced = args; } };
  assert.equal(parseEnrollment('#enroll=%61' + code.slice(1)), code);
  assert.equal(takeEnrollment(location, history), code);
  assert.deepEqual(replaced, [history.state, '', '/work/spike/?mode=test']);
  assert.equal(takeEnrollment({ ...location, hash: '#enroll=invalid' }, history), null);
  assert.equal(parseEnrollment('#other=' + code), null);
});

test('長邊等比縮小、保留方向、不放大小照片', () => {
  assert.deepEqual(fitSize(8000, 6000, 1920), { width: 1920, height: 1440 });
  assert.deepEqual(fitSize(6000, 8000, 400), { width: 300, height: 400 });
  assert.deepEqual(fitSize(120, 90, 400), { width: 120, height: 90 });
  assert.throws(() => fitSize(0, 100, 400), RangeError);
});

test('量測 JSON 約 1 MiB，包含中文、emoji、CRLF 與 LF', () => {
  const text = testJson();
  assert.ok(Math.abs(Buffer.byteLength(text) - 1024 ** 2) < 50000);
  assert.ok(JSON.parse(text).length > 10000);
  assert.match(text, /\r\n/);
  assert.match(text, /[^\r]\n/);
  assert.match(text, /中文 😀/);
  assert.equal(equalUtf8(text, Buffer.from(text).toString('utf8')), true);
  assert.equal(equalUtf8(text, text.replaceAll('\r\n', '\n')), false);
  assert.equal(equalUtf8(text, '\uFEFF' + text), false);
});

test('限制 API URL 為 Apps Script HTTPS 執行端點', () => {
  const url = 'https://' + 'script.google.com' + '/macros/s/placeholder/exec';
  assert.equal(apiUrl(url), url);
  for (const invalid of [url + '#fragment', url + '?token=x', url.replace('https:', 'http:'), 'https://example.com']) {
    assert.throws(() => apiUrl(invalid));
  }
});
