import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, rmdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { download, parseBenchArgs } from './bench.mjs';

test('bench 的獨立模式接受 --s11 與 --download，拒絕混用、重複及未知選項', () => {
  assert.equal(parseBenchArgs([]), 'desktop');
  assert.equal(parseBenchArgs(['--seed']), 'seed');
  assert.equal(parseBenchArgs(['--s11']), 's11');
  assert.equal(parseBenchArgs(['--download']), 'download');
  for (const args of [['--s11', '--download'], ['--s11', '--s11'], ['--seed', '--download'], ['--unknown']]) {
    assert.throws(() => parseBenchArgs(args), /用法/);
  }
});

test('下載兩份 readRaw 回應，保留原位元組及 SHA-256', async () => {
  const files = {
    personal: Buffer.from('\uFEFF{\r\n  "個人": "😀"\r\n}\r\n'),
    production: Buffer.from('{\n  "產線": "🧪"\n}'),
  };
  const seen = [];
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const result = await download(async ({ action, workspace }) => {
    seen.push([action, workspace]);
    const bytes = files[workspace];
    return { ok: true, data: { text: bytes.toString('utf8'), rev: hash(bytes) } };
  });
  const paths = Object.keys(files).map(workspace => fileURLToPath(new URL('../../' + result[workspace].file, import.meta.url)));
  try {
    assert.equal(result.pass, true);
    assert.deepEqual(seen, [['readRaw', 'personal'], ['readRaw', 'production']]);
    for (const [i, [workspace, expected]] of Object.entries(files).entries()) {
      assert.deepEqual(await readFile(paths[i]), expected);
      assert.equal(result[workspace].bytes, expected.length);
      assert.equal(result[workspace].sha256, hash(expected));
    }
  } finally {
    await Promise.all(paths.map(path => unlink(path)));
    await rmdir(dirname(paths[0]));
  }
});
