import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checked, createApi, newRunId, taipeiDay } from '../web/lib.mjs';
import { measureConcurrency, measurePing, measureRaw } from '../web/measure.mjs';

const results = new URL('../results/', import.meta.url);
const workspaces = ['personal', 'production'];
const modes = { '--seed': 'seed', '--download': 'download', '--s11': 's11' };
const usage = '用法 node spike/tools/bench.mjs [--seed | --download | --s11]';

// A 1 × 1 JPEG used for both the original and thumbnail.
const jpeg = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/'
  + '2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/'
  + '8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAk'
  + 'M2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKz'
  + 'tLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREA'
  + 'AgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RV'
  + 'VldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8'
  + 'vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==';

export function parseBenchArgs(args) {
  if (args.length === 0) return 'desktop';
  if (args.length === 1 && Object.hasOwn(modes, args[0])) return modes[args[0]];
  throw Error(usage);
}

const errorMessage = error => error instanceof TypeError ? 'API 連線失敗' : error.message;

async function step(run) {
  try {
    return await run();
  } catch (error) {
    return { pass: false, error: errorMessage(error) };
  }
}

async function seed(api) {
  const seeded = {};
  for (const workspace of workspaces) {
    const text = await readFile(new URL('../gas/fixtures/' + workspace + '.json', import.meta.url), 'utf8');
    const response = await api({ action: 'seed', workspace, text });
    if (!response.ok && response.error?.code !== 'CONFLICT') checked(response);
    seeded[workspace] = response.ok ? 'created' : 'exists';
  }
  return { seeded };
}

export async function download(api) {
  const files = await Promise.all(workspaces.map(async workspace => {
    const { text, rev } = checked(await api({ action: 'readRaw', workspace }));
    if (typeof text !== 'string') throw Error(workspace + ' 缺少 data.json');
    const bytes = Buffer.from(text, 'utf8');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== rev) throw Error(workspace + ' 的 SHA-256 與 TEST 讀取版本不符');
    return { workspace, bytes, sha256 };
  }));
  await mkdir(results, { recursive: true });
  const directory = await mkdtemp(fileURLToPath(new URL('download-', results)));
  const saved = await Promise.all(files.map(async ({ workspace, bytes, sha256 }) => {
    const name = workspace + '.json';
    await writeFile(join(directory, name), bytes, { flag: 'wx' });
    return [workspace, { file: 'spike/results/' + basename(directory) + '/' + name, bytes: bytes.length, sha256 }];
  }));
  return { ...Object.fromEntries(saved), pass: true };
}

const photoKey = ({ date, name }) => date + '/' + name;
function samePhotos(actual, expected) {
  if (actual.length !== expected.length) return false;
  const keys = new Set(actual.map(photoKey));
  return expected.every(photo => keys.has(photoKey(photo)));
}

export async function measureS11(api) {
  const date = taipeiDay();
  const nextDay = new Date(date + 'T00:00:00Z');
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const toDate = nextDay.toISOString().slice(0, 10);
  const run = 's11-' + newRunId().slice(0, 12);
  const result = {
    date, toDate, uploads: {}, checks: {
      upload: false, references: false, duplicate: false, dryRun: false, cleanup: false, moveDate: false,
    },
  };
  const { uploads, checks } = result;
  const call = async fields => checked(await api(fields));
  const upload = name => call({ action: 'uploadPhoto', date, name, base64: jpeg, thumbBase64: jpeg });
  const append = (photo, deleted) => call({
    action: 'appendTestRecord', workspace: 'production', requestId: run + (deleted ? '-b' : '-a'),
    payload: { date, photos: [photo.name], deleted, problem: 'S11 測試照片' },
  });
  const records = async () => {
    const { text } = await call({ action: 'readRaw', workspace: 'production' });
    return JSON.parse(text.replace(/^\uFEFF/, '')).records;
  };
  const hasReference = (rows, id, day, photo, deleted) => rows.some(record =>
    record.id === id && record.date === day && record.deleted === deleted && record.photos?.includes(photo.name));
  const photoItems = photos => photos.flatMap(photo => ['full', 'thumb'].map(kind => ({ ...photo, kind })));
  const readable = async photos => {
    const items = photoItems(photos);
    const loaded = await call({ action: 'getPhotos', items });
    return loaded.length === items.length && items.every(item => loaded.some(photo =>
      photoKey(photo) === photoKey(item) && photo.kind === item.kind && photo.base64 === jpeg));
  };
  const missing = async photos => {
    const responses = await Promise.all(photoItems(photos).map(item => api({ action: 'getPhotos', items: [item] })));
    return responses.every(response => (response.ok ? response.data[0]?.error : response.error)?.code === 'NOT_FOUND');
  };

  try {
    const compact = date.replaceAll('-', '');
    for (const key of ['a', 'b', 'c']) {
      const name = run + '-' + key + '.jpg';
      uploads[key] = await upload(name);
      if (uploads[key].date !== compact || uploads[key].name !== name) throw Error('照片上傳回應不符');
    }
    checks.upload = true;
    const { a, b, c } = uploads;
    const { id: aId } = await append(a, false);
    const { id: bId } = await append(b, true);
    const before = await records();
    checks.references = aId !== bId && hasReference(before, aId, date, a, false)
      && hasReference(before, bId, date, b, true);
    if (!checks.references) throw Error('一般紀錄或已刪除紀錄的照片參照未寫入');

    uploads.duplicate = await upload(a.name);
    checks.duplicate = uploads.duplicate.date === compact && uploads.duplicate.name === a.name.replace(/\.jpg$/, '-1.jpg');
    if (!checks.duplicate) throw Error('同名照片未加上 -1 後綴');

    const expectedCandidates = [c, uploads.duplicate];
    result.preview = await call({ action: 'orphanScan', dryRun: true });
    checks.dryRun = !result.preview.maintenance && result.preview.trashed.length === 0
      && samePhotos(result.preview.candidates, expectedCandidates);
    if (!checks.dryRun) throw Error('清理預覽與本次的兩張孤兒照片不符');

    result.cleanup = await call({ action: 'orphanScan', dryRun: false, expectedCandidates });
    checks.cleanup = !result.cleanup.maintenance && samePhotos(result.cleanup.trashed, expectedCandidates)
      && await missing(expectedCandidates) && await readable([a, b]);
    if (!checks.cleanup) throw Error('清理後的照片位置不符');

    result.move = await call({ action: 'moveDate', fromDate: date, toDate, name: a.name });
    const moved = { ...a, date: toDate.replaceAll('-', '') };
    const after = await records();
    checks.moveDate = result.move.updatedRecords === 1 && photoKey(result.move) === photoKey(moved)
      && hasReference(after, aId, toDate, a, false) && hasReference(after, bId, date, b, true)
      && await missing([a]) && await readable([moved]);
    if (!checks.moveDate) throw Error('換日期後的紀錄或照片位置不符');
  } catch (error) {
    result.error = errorMessage(error);
  }
  return { ...result, pass: Object.values(checks).every(Boolean) };
}

async function desktop(api) {
  const time = new Date().toISOString();
  const ping = await step(() => measurePing(api, 20, { warmLimitMs: 2000, coldLimitMs: null }));
  const result = {
    time,
    environment: 'desktop',
    s1: ping.s1 ?? ping,
    s3: ping.s3 ?? ping,
    s4: await step(() => measureRaw(api, { limitMs: 4000 })),
    s5: await step(() => measureConcurrency(api)),
  };
  await mkdir(results, { recursive: true });
  const filename = 'bench-' + time.replaceAll(':', '-') + '-' + newRunId().slice(0, 8) + '.json';
  await writeFile(new URL(filename, results), JSON.stringify(result, null, 2) + '\n');
  console.error('已儲存 spike/results/' + filename);
  return { ...result, pass: [result.s1, result.s3, result.s4, result.s5].every(metric => metric.pass) };
}

async function main() {
  const mode = parseBenchArgs(process.argv.slice(2));
  const { SPIKE_API_URL: url, SPIKE_TOKEN: token } = process.env;
  if (!url || !token) throw Error('請先設定 SPIKE_API_URL 與 SPIKE_TOKEN');
  const api = createApi(url, token);
  const run = { desktop, seed, download, s11: measureS11 }[mode];
  const result = await run(api);
  console.log(JSON.stringify(result));
  process.exitCode = Number(result.pass === false);
}

if (import.meta.main) {
  main().catch(error => {
    console.error(errorMessage(error));
    process.exitCode = 1;
  });
}
