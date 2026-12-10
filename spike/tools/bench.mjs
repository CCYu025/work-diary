import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { checked, createApi, newRunId } from '../web/lib.mjs';
import { measureConcurrency, measurePing, measureRaw } from '../web/measure.mjs';

async function step(run) {
  try {
    return await run();
  } catch (error) {
    return { pass: false, error: error instanceof TypeError ? 'API 連線失敗' : error.message };
  }
}

async function main() {
  const { SPIKE_API_URL: url, SPIKE_TOKEN: token } = process.env;
  if (!url || !token) throw Error('請先設定 SPIKE_API_URL 與 SPIKE_TOKEN');
  const api = createApi(url, token);
  const flags = process.argv.slice(2);
  if (flags.some(flag => flag !== '--seed')) throw Error('用法 node spike/tools/bench.mjs [--seed]');
  if (flags.includes('--seed')) {
    const seeded = {};
    for (const workspace of ['personal', 'production']) {
      const text = await readFile(new URL('../gas/fixtures/' + workspace + '.json', import.meta.url), 'utf8');
      const response = await api({ action: 'seed', workspace, text });
      if (!response.ok && response.error?.code !== 'CONFLICT') checked(response);
      seeded[workspace] = response.ok ? 'created' : 'exists';
    }
    console.log(JSON.stringify({ seeded }));
    return;
  }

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
  const results = new URL('../results/', import.meta.url);
  await mkdir(results, { recursive: true });
  const filename = 'bench-' + time.replaceAll(':', '-') + '-' + newRunId().slice(0, 8) + '.json';
  await writeFile(new URL(filename, results), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
  console.error('已儲存 spike/results/' + filename);
  process.exitCode = Number(![result.s1, result.s3, result.s4, result.s5].every(metric => metric.pass));
}

main().catch(error => {
  console.error(error instanceof TypeError ? 'API 連線失敗' : error.message);
  process.exitCode = 1;
});
