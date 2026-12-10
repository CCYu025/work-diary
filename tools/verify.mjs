import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { scanRepository } from './repo-scan.mjs';

const checks = [];

function check(name, run) {
  try {
    const result = run();
    checks.push({ name, ...result });
    console.error((result.ok ? 'PASS ' : 'FAIL ') + name);
  } catch (error) {
    checks.push({ name, ok: false, details: { error: error.message } });
    console.error('FAIL ' + name + ' ' + error.message);
  }
}

check('repo-scan', () => {
  const { files, findings } = scanRepository();
  return { ok: findings.length === 0, details: { files, findings } };
});

check('unit-tests', () => {
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'spike/**/*.test.mjs', 'tools/**/*.test.mjs'], {
    cwd: new URL('../', import.meta.url),
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  process.stderr.write(result.stdout);
  process.stderr.write(result.stderr);
  const count = name => Number(new RegExp('^# ' + name + ' (\\d+)$', 'm').exec(result.stdout)?.[1] ?? 0);
  return {
    ok: result.status === 0 && count('tests') > 0 && count('skipped') === 0,
    details: { tests: count('tests'), passed: count('pass'), failed: count('fail'), skipped: count('skipped') },
  };
});

check('gas-syntax', () => {
  const dir = new URL('../spike/gas/', import.meta.url);
  const files = readdirSync(dir).filter(name => name.endsWith('.js'));
  const errors = [];
  for (const file of files) {
    try {
      new vm.Script(readFileSync(new URL(file, dir), 'utf8'), { filename: file });
    } catch (error) {
      errors.push({ file, message: error.message });
    }
  }
  return { ok: files.length > 0 && errors.length === 0, details: { files: files.length, errors } };
});

const ok = checks.every(check => check.ok);
console.log(JSON.stringify({ ok, checks }));
process.exitCode = Number(!ok);
