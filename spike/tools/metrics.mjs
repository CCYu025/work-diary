import { checked, createApi, percentile, taipeiDay } from '../web/lib.mjs';

async function main() {
  const { SPIKE_API_URL, SPIKE_TOKEN } = process.env;
  if (!SPIKE_API_URL || !SPIKE_TOKEN) throw Error('請設定 SPIKE_API_URL 與 SPIKE_TOKEN');
  const date = process.argv[2] ?? taipeiDay();
  const { entries } = checked(await createApi(SPIKE_API_URL, SPIKE_TOKEN)({ action: 'readMetrics', date }));
  const byAction = new Map();
  for (const { action, roundTripMs } of entries) {
    if (!byAction.has(action)) byAction.set(action, []);
    byAction.get(action).push(roundTripMs);
  }
  const ms = value => value.toFixed(1);
  console.table([...byAction].map(([action, times]) => ({
    action, 筆數: times.length, 'p50 (ms)': ms(percentile(times, 0.5)), 'p95 (ms)': ms(percentile(times, 0.95)),
    '最大值 (ms)': ms(Math.max(...times)),
  })));
  const uploads = entries.filter(entry => entry.action === 'uploadPhoto');
  if (uploads.length) console.table(uploads.map(({ at, ok, originalBytes, compressedBytes, compressMs, roundTripMs }) => ({
    at, ok, originalBytes, compressedBytes, '壓縮 (ms)': ms(compressMs), '上傳 (ms)': ms(roundTripMs),
    '壓縮＋上傳 (ms)': ms(compressMs + roundTripMs),
  })));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
