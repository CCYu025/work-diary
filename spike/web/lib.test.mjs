import assert from 'node:assert/strict';
import test from 'node:test';
import { apiUrl, clearEnrollment, equalUtf8, fitSize, parseEnrollment, percentile, testJson } from './lib.mjs';

const endpoint = 'https://script.google.com/macros/s/sample_test-1/exec';
const code = 'a0'.repeat(32);
const fragment = '#enroll=' + code + '&api=' + encodeURIComponent(endpoint);

test('百分位以 nearest-rank 計算且保留輸入順序', () => {
  const samples = [4, 2, 1, 3];
  assert.equal(percentile(samples, 0.5), 2);
  assert.equal(percentile(samples, 0.95), 4);
  assert.equal(percentile([], 0.5), null);
  assert.deepEqual(samples, [4, 2, 1, 3]);
});

test('註冊 fragment 解碼與驗證 API 網址，並支援舊的純註冊碼連結', () => {
  assert.deepEqual(parseEnrollment(fragment), { code, url: endpoint });
  assert.deepEqual(parseEnrollment('#enroll=%61' + code.slice(1)), { code, url: null });
  assert.equal(parseEnrollment('#other=' + code), null);
  assert.throws(() => parseEnrollment('#enroll=invalid'), /註冊碼無效/);
  assert.throws(() => parseEnrollment(fragment.replace('enroll=', 'other=')), /註冊碼無效/);
  assert.throws(() => parseEnrollment(fragment + '&enroll=' + code), /註冊碼無效/);
  assert.throws(() => parseEnrollment(fragment + '&api='), /只能指定一個 API/);
});

test('清除整個註冊 fragment，保留路徑、查詢參數與歷史狀態', () => {
  const location = { hash: fragment + '&other=1', pathname: '/work-diary/', search: '?mode=test' };
  let replaced;
  const history = { state: { test: true }, replaceState: (...args) => { replaced = args; } };
  clearEnrollment(location, history);
  assert.deepEqual(replaced, [history.state, '', '/work-diary/?mode=test']);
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

test('設定和註冊 fragment 都只接受 Apps Script HTTPS /exec 網址', () => {
  assert.equal(apiUrl(endpoint), endpoint);
  for (const invalid of [
    '', endpoint + '#fragment', endpoint + '?token=x', endpoint + '#', endpoint + '?',
    endpoint + '/', endpoint.replace('/exec', '/dev'), endpoint.replace('https:', 'http:'),
    endpoint.replace('script.google.com', 'script.google.com.example.com'),
    endpoint.replace('script.google.com', 'script.googleusercontent.com'),
    endpoint.replace('script.google.com', 'script.google.com:443'),
    endpoint.replace('script.google.com', 'someone' + '@' + 'script.google.com'),
    endpoint.replace('/macros/', '/other/../macros/'),
    endpoint.replace('sample_test-1', 'sample%5Ftest-1'),
    '\t' + endpoint, 'javascript:alert(1)',
  ]) {
    assert.throws(() => apiUrl(invalid), /API 站的 HTTPS/);
    assert.throws(() => parseEnrollment('#enroll=' + code + '&api=' + encodeURIComponent(invalid)), /API 站的 HTTPS/);
  }
});
