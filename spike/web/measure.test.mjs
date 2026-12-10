import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createFakes, loadGas } from '../gas/fakes.mjs';
import { measureConcurrency, measurePing, measureRaw } from './measure.mjs';

function testApi() {
  const { services } = createFakes();
  const gas = loadGas(services, true);
  function post(request) {
    return JSON.parse(gas.doPost({
      postData: { type: 'text/plain', contents: JSON.stringify(request) },
    }).text);
  }
  const { code } = gas.issueEnrollmentCode();
  const { token } = post({ action: 'enroll', code, deviceName: '量測測試' }).data;
  const data = new URL('../gas/fixtures/production.json', import.meta.url);
  assert.ok(post({ action: 'seed', workspace: 'production', text: readFileSync(data, 'utf8'), token }).ok);
  return async request => ({ ...post({ ...request, token }), roundTripMs: 10 });
}

test('網頁與桌機的共用量測可跑完 S1、S3、S4、S5', async () => {
  const api = testApi();
  const { s1, s3 } = await measurePing(api, 3);
  assert.equal(s1.pass, true);
  assert.equal(s3.pass, true);
  assert.deepEqual(s1.runs.map(run => run.coldCandidate), [true, false, false]);
  const s4 = await measureRaw(api);
  assert.ok(s4.pass && s4.sameAfterBom && s4.sameBytes);
  assert.equal(s4.bomError, 'BAD_REQUEST');
  const s5 = await measureConcurrency(api);
  assert.ok(s5.pass && s5.matchingIds && s5.deduplicated);
  assert.equal(s5.added, 4);
});

test('S5 量測保留鎖逾時錯誤並判定此次未通過', async () => {
  const api = testApi();
  const injectTimeout = async request => {
    if (request.action === 'appendTestRecord' && request.requestId.endsWith('-0')) {
      return { ok: false, error: { code: 'LOCK_TIMEOUT' }, timing: { lockMs: 20000 }, roundTripMs: 20001 };
    }
    return api(request);
  };
  const result = await measureConcurrency(injectTimeout);
  assert.equal(result.pass, false);
  assert.equal(result.added, 3);
  assert.equal(result.runs[0].code, 'LOCK_TIMEOUT');
});

test('桌機 S1 與 S4 使用自己的門檻，保留網頁預設門檻', async () => {
  const fake = testApi();
  const slow = async request => ({ ...await fake(request), roundTripMs: 2500 });
  const browserPing = await measurePing(slow, 2);
  const desktopPing = await measurePing(slow, 2, { warmLimitMs: 2000, coldLimitMs: null });
  assert.equal(browserPing.s1.pass, true);
  assert.equal(desktopPing.s1.pass, false);
  assert.equal((await measureRaw(slow)).pass, false);
  assert.equal((await measureRaw(slow, { limitMs: 4000 })).pass, true);
});
