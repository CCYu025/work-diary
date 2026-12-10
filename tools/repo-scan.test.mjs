import assert from 'node:assert/strict';
import test from 'node:test';
import { scanContent, validateAllowlist } from './repo-scan.mjs';

const scan = (path, value, allow, binary) => scanContent(path, Buffer.from(value), allow, binary).map(item => item.rule);
const fakeEmail = ['sample', '@', 'fictional.invalid'].join('');
const long = 'aB_0-'.repeat(7);

for (const [rule, value] of [
  ['windows-user-path', ['C:', 'Users', '虛構帳號', 'work'].join('\\')],
  ['windows-user-path', ['', 'c', 'Users', 'Imaginary', 'work'].join('/')],
  ['email', fakeEmail],
  ['google-id', 'https://' + 'drive.google.com' + '/drive/folders/' + long],
  ['google-id', 'https://' + 'script.google.com' + '/' + long],
  ['google-id', 'https://' + 'example.com' + '/d/' + long],
  ['google-id', '"scriptId": "' + long + '"'],
  ['google-id', 'id=' + long],
  ['google-deployment', ['AKfy', 'cb', long].join('')],
  ['github-pat', 'ghp_' + long.replaceAll('-', '')],
  ['github-pat', 'github_pat_' + long.replaceAll('-', '')],
  ['private-key', '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----'],
]) {
  test(rule + ' 擋下虛構樣本 ' + String(value).length, () => assert.deepEqual(scan('fixture.txt', value), [rule]));
}

test('放行文件佔位符、公開信箱網域及無脈絡的長字串', () => {
  const allowed = ['C:\\Users\\<使用者>', '/c/Users/<使用者>', 'noreply@anthropic.com',
    'author@users.noreply.github.com', 'demo@example.com', long, 'scriptId: "<SCRIPT_ID>"'];
  assert.deepEqual(scan('fixture.txt', allowed.join('\n')), []);
});

test('擋下指定二進位格式，包括歷史差異中的二進位標示', () => {
  for (const ext of ['jpg', 'jpeg', 'png', 'pdf', 'xlsx']) {
    assert.deepEqual(scan('fixture.' + ext, [0xff, 0, 0x80]), ['binary-media']);
    assert.deepEqual(scan('fixture.' + ext, '', [], true), ['binary-media']);
  }
  assert.deepEqual(scan('fixture.pdf', '%PDF-1.7'), ['binary-media']);
  assert.deepEqual(scan('fixture.jpg', 'text'), []);
});

test('允許清單必須有理由，且只放行完全相符的路徑與規則', () => {
  const allowlist = validateAllowlist([
    { path: 'fixture.txt', rule: 'email', match: fakeEmail, reason: '故意放行的虛構樣本' },
    { path: 'fixture.png', rule: 'binary-media', reason: '故意放行的合成影像' },
  ]);
  assert.deepEqual(scan('fixture.txt', fakeEmail, allowlist), []);
  assert.deepEqual(scan('fixture.txt', 'other-' + fakeEmail, allowlist), ['email']);
  assert.deepEqual(scan('other.txt', fakeEmail, allowlist), ['email']);
  assert.deepEqual(scan('fixture.png', [0, 1], allowlist), []);
  assert.deepEqual(scan('other.png', [0, 1], allowlist), ['binary-media']);
  assert.throws(() => validateAllowlist([{ path: 'fixture.txt', rule: 'email', match: fakeEmail }]));
});
