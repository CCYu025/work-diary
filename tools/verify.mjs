import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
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
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'spike/**/*.test.mjs', 'tools/**/*.test.mjs', 'preview2/**/*.test.mjs'], {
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


check('preview2', () => {
  const dir = new URL('../preview2/', import.meta.url);
  const modules = readdirSync(dir, { recursive: true }).filter(name => name.endsWith('.mjs'));
  const errors = [];
  const routeReferences = new Set([
    '/', '/p/today', '/p/todos', '/p/logs', '/p/report', '/l/dashboard', '/l/records',
    '/l/new', '/l/calendar', '/l/print', '/l/equipment', '/l/trash', '/enroll',
  ]);
  for (const file of modules) {
    const source = readFileSync(new URL(file.replaceAll('\\', '/'), dir), 'utf8');
    const compiled = spawnSync(process.execPath, ['--check', file], { cwd: dir, encoding: 'utf8' });
    if (compiled.error) throw compiled.error;
    if (compiled.status !== 0) errors.push({ file, message: compiled.stderr });
    for (const [, path] of source.matchAll(/#(\/(?:[\w-]+(?:\/[\w-]+)*)?)(?=[?"'\x60\s])/g)) routeReferences.add(path);
  }

  const html = readFileSync(new URL('index.html', dir), 'utf8');
  const references = [...html.matchAll(/\s(?:src|href|poster|action)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    .map(([, double, single, bare]) => double ?? single ?? bare);
  for (const reference of references) {
    if (reference.startsWith('#')) {
      const path = /^#(\/[^?]*)/.exec(reference)?.[1];
      if (path) routeReferences.add(path);
      continue;
    }
    const target = new URL(reference, dir);
    if (!reference || /^[a-z][a-z0-9+.-]*:|^[\\/]/i.test(reference) ||
        target.protocol !== 'file:' || !target.pathname.startsWith(dir.pathname)) {
      errors.push({ file: 'index.html', message: 'Resource must be relative and local: ' + reference });
    } else if (!statSync(target, { throwIfNoEntry: false })?.isFile()) {
      errors.push({ file: 'index.html', message: 'Missing resource: ' + reference });
    }
  }
  const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/i.exec(html)?.[1];
  const connections = csp?.split(';').map(value => value.trim()).find(value => value.startsWith('connect-src '));
  const spike = readFileSync(new URL('../spike/web/index.html', import.meta.url), 'utf8');
  if (!connections || !spike.includes(connections + ';') || /https?:\/\//i.test(html.replace(connections, ''))) {
    errors.push({ file: 'index.html', message: 'Unexpected external URL or CSP' });
  }

  const data = readFileSync(new URL('data.mjs', dir), 'utf8');
  if (/[^\s"'<>@]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.test(data)) {
    errors.push({ file: 'data.mjs', message: 'Email-like value' });
  }
  if (/[a-z]:[\\/]+Users\b/i.test(data)) errors.push({ file: 'data.mjs', message: 'Windows user path' });

  const routeCheck = spawnSync(process.execPath, ['--input-type=module', '-e', [
    'import { routePaths, routeTable } from "./app.mjs";',
    'console.log(JSON.stringify(routePaths.filter(path => Object.hasOwn(routeTable, path) && typeof routeTable[path] === "function")));',
  ].join('\n')], { cwd: dir, encoding: 'utf8' });
  if (routeCheck.error) throw routeCheck.error;
  const routes = routeCheck.status === 0 ? JSON.parse(routeCheck.stdout) : [];
  if (routeCheck.status !== 0) errors.push({ file: 'app.mjs', message: routeCheck.stderr });
  for (const path of new Set([...routes, ...routeReferences])) {
    if (!routes.includes(path) || !routeReferences.has(path)) errors.push({ file: 'app.mjs', message: 'Route mismatch: ' + path });
  }
  return { ok: modules.length > 0 && errors.length === 0, details: { modules: modules.length, resources: references.length, routes: routes.length, errors } };
});

const ok = checks.every(check => check.ok);
console.log(JSON.stringify({ ok, checks }));
process.exitCode = Number(!ok);
