import { isDeepStrictEqual } from 'node:util';
import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadGas } from '../gas/fakes.mjs';

const results = new URL('../results/', import.meta.url);
const { formatPersonal, formatProduction } = loadGas();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const workspaces = {
  personal: {
    env: 'OLD_PERSONAL_REPO', fields: ['projects', 'todos', 'logs'],
    timestamp: 'savedAt', format: formatPersonal,
    async validate(repo, store) {
      const { normalizeTodo, normalizeLog, todayString } = await import(backendModule(repo, 'rules.js'));
      const todos = store.todos.map(todo => normalizeTodo(todo, todayString(), { fillDoneDate: false }).errors);
      const logs = store.logs.map(log => normalizeLog(log).errors);
      return [...todos, ...logs].flat().length;
    },
  },
  production: {
    env: 'OLD_PRODUCTION_REPO', fields: ['records', 'equipmentMap'],
    timestamp: 'exportedAt', format: formatProduction,
    async validate(repo, store) {
      const { RECORD_FIELDS, validateRecord } = await import(backendModule(repo, 'validate.js'));
      const errors = store.records.flatMap(record => {
        // Use the old app's partial validation: historical stores can have null time or duration.
        const supplied = RECORD_FIELDS.filter(key => Object.hasOwn(record, key)
          && (!(key === 'time' || key === 'duration') || record[key] != null));
        return validateRecord(record, supplied);
      });
      return errors.length;
    },
  },
};

function backendModule(repo, filename) {
  return pathToFileURL(resolve(repo, 'backend', 'lib', filename)).href;
}

async function loadWithOldApp(repo, bytes) {
  const { loadStore } = await import(backendModule(repo, 'store.js'));
  await mkdir(results, { recursive: true });
  const directory = await mkdtemp(fileURLToPath(new URL('s10-', results)));
  const file = join(directory, 'data.json');
  try {
    await writeFile(file, bytes, { flag: 'wx' });
    return await loadStore(directory);
  } finally {
    await unlink(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    await rmdir(directory);
  }
}

async function formatMatch(workspace, bytes, parsed) {
  const { format, timestamp } = workspaces[workspace];
  const value = parsed._meta?.[timestamp];
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (Number.isFinite(time) && value === new Date(time).toISOString()
    && bytes.equals(Buffer.from(format(parsed, { now: value })))) return 'saved';
  const example = await readFile(new URL('../gas/fixtures/' + workspace + '.json', import.meta.url));
  if (bytes.equals(example) && bytes.equals(Buffer.from(format(parsed, { example: true })))) return 'fixture';
  return null;
}

async function check(workspace, filename) {
  const { env, fields, validate } = workspaces[workspace];
  const repo = process.env[env];
  const result = { loaded: false, formatMatch: false, validated: false };
  if (!repo) return { ...result, error: '請設定 ' + env };

  let bytes;
  try {
    bytes = await readFile(filename);
  } catch (error) {
    return { ...result, error: '輸入檔案讀取失敗 (' + (error.code ?? error.name) + ')' };
  }
  result.bytes = bytes.length;

  let parsed;
  try {
    const text = decoder.decode(bytes);
    result.utf8 = true;
    result.bom = text.startsWith('\uFEFF');
    parsed = JSON.parse(result.bom ? text.slice(1) : text);
    result.format = !result.bom && parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? await formatMatch(workspace, bytes, parsed) : null;
    result.formatMatch = result.format !== null;
  } catch (error) {
    result.formatError = error.code ?? error.name;
  }

  try {
    const store = await loadWithOldApp(repo, bytes);
    result.loaded = true;
    result.counts = Object.fromEntries(fields.map(key => [key, store[key].length]));
    result.dataMatch = fields.every(key => {
      // The old production loader defaults a missing equipment map to an empty array.
      const value = key === 'equipmentMap' && parsed?.[key] === undefined ? [] : parsed?.[key];
      return Array.isArray(value) && isDeepStrictEqual(store[key], value);
    });
    result.validationErrors = await validate(repo, store);
    result.validated = result.validationErrors === 0;
  } catch (error) {
    result.error = '舊 App 載入或驗證失敗 (' + (error.code ?? error.name) + ')';
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2) throw Error('用法 node spike/tools/s10-old-app.mjs <personal 檔> <production 檔>');
  const [personal, production] = await Promise.all([check('personal', args[0]), check('production', args[1])]);
  const pass = [personal, production].every(item => item.loaded && item.formatMatch && item.dataMatch && item.validated);
  console.log(JSON.stringify({ personal, production, pass }));
  process.exitCode = Number(!pass);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
