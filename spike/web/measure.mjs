import { checked, equalUtf8, newRunId, percentile, taipeiDay, testJson } from './lib.mjs';

export async function measurePing(api, count = 20, { warmLimitMs = 3000, coldLimitMs = 8000 } = {}) {
  if (!Number.isInteger(count) || count < 2 || count > 100) throw new Error('請選擇 2 至 100 次');
  const runs = [];
  for (let i = 0; i < count; i++) {
    const result = await api({ action: 'ping' });
    checked(result);
    runs.push({
      attempt: i + 1,
      coldCandidate: i === 0,
      roundTripMs: result.roundTripMs,
      authMs: result.timing.authMs,
      lockMs: result.timing.lockMs ?? 0,
      driveReadMs: result.timing.driveReadMs,
      driveWriteMs: result.timing.driveWriteMs,
      serverMs: result.timing.totalMs,
    });
  }
  const warm = runs.slice(1).map(run => run.roundTripMs);
  const warmP95Ms = percentile(warm, 0.95);
  const authMaxMs = Math.max(...runs.map(run => run.authMs));
  return {
    s1: { runs, warmP50Ms: percentile(warm, 0.50), warmP95Ms,
      coldCandidateMs: runs[0].roundTripMs, pass: warmP95Ms < warmLimitMs && (coldLimitMs === null || runs[0].roundTripMs < coldLimitMs) },
    s3: { authMaxMs, pass: authMaxMs < 100 },
  };
}

export async function measureRaw(api, { limitMs = 2000 } = {}) {
  const workspace = 'system';
  const read = () => api({ action: 'readRaw', workspace });
  const { rev: baseRev } = checked(await read());
  const text = testJson(1024 * 1024, newRunId());
  const written = await api({ action: 'writeRaw', workspace, text, baseRev });
  const { rev } = checked(written);
  const response = await read();
  const returned = checked(response);
  const sameBytes = equalUtf8(text, returned.text) && rev === returned.rev;

  const bom = await api({ action: 'writeRaw', workspace, text: '\uFEFF' + text, baseRev: rev });
  const afterBom = checked(await read());
  const bomRejected = !bom.ok && bom.error.code === 'BAD_REQUEST';
  const sameAfterBom = equalUtf8(afterBom.text, text) && afterBom.rev === rev;
  return {
    bytes: new TextEncoder().encode(text).length,
    sameBytes,
    bomRejected,
    bomError: bom.error?.code ?? null,
    sameAfterBom,
    writeMs: written.roundTripMs,
    readMs: response.roundTripMs,
    writeTiming: written.timing,
    readTiming: response.timing,
    pass: sameBytes && bomRejected && sameAfterBom && written.roundTripMs < limitMs && response.roundTripMs < limitMs,
  };
}

export async function measureConcurrency(api) {
  const workspace = 'production';
  const read = async () => JSON.parse(checked(await api({ action: 'readRaw', workspace })).text.replace(/^\uFEFF/, ''));
  const before = await read();
  const run = newRunId();
  const date = taipeiDay();
  const slots = [0, 1, 2, 3, 3];
  const runs = await Promise.all(slots.map(async (slot, i) => {
    try {
      const response = await api({
        action: 'appendTestRecord', workspace, requestId: run + '-' + slot,
        payload: { date, spikeRun: run },
      });
      return {
        attempt: i + 1, slot, ok: response.ok, id: response.data?.id, code: response.error?.code,
        roundTripMs: response.roundTripMs, timing: response.timing,
      };
    } catch {
      return { attempt: i + 1, slot, ok: false, code: 'NETWORK' };
    }
  }));
  const after = await read();
  const ids = new Set(runs.filter(run => run.ok).map(run => run.id));
  const stored = after.records.filter(record => record.spikeRun === run);
  const matchingIds = stored.length === 4 && stored.every(record => ids.has(record.id));
  const deduplicated = runs[3].ok && runs[4].ok && runs[3].id === runs[4].id && ids.size === 4;
  return {
    runs, before: before.records.length, after: after.records.length, added: stored.length, matchingIds, deduplicated,
    pass: runs.every(run => run.ok) && matchingIds && deduplicated && after.records.length - before.records.length === 4,
  };
}
