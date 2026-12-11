export function percentile(samples, fraction) {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

export function spikeSetupKey(pathname) {
  return 'work-diary-spike:' + pathname.replace(/index\.html$/, '') + ':setup';
}

export function loadSpikeSettings(storage, pathname) {
  const key = spikeSetupKey(pathname);
  const legacy = 'work-diary-spike:' + pathname.replace(/index\.html$/, '') + 'index.html:setup';
  try {
    return JSON.parse(storage.getItem(key) ?? storage.getItem(legacy) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export function parseEnrollment(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (!params.has('enroll') && !params.has('api')) return null;
  const codes = params.getAll('enroll');
  const urls = params.getAll('api');
  if (urls.length > 1) throw Error('註冊連結只能指定一個 API 站網址');
  const url = urls.length ? apiUrl(urls[0]) : null;
  if (codes.length !== 1 || !/^[a-f0-9]{64}$/.test(codes[0])) throw Error('註冊連結的註冊碼無效');
  return { code: codes[0], url };
}

export function clearEnrollment(location, history) {
  history.replaceState(history.state, '', location.pathname + location.search);
}

export function fitSize(width, height, limit) {
  if (![width, height, limit].every(value => Number.isFinite(value) && value > 0)) {
    throw new RangeError('照片尺寸不合法');
  }
  const scale = Math.min(1, limit / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function apiUrl(value) {
  if (typeof value !== 'string' || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(value)) {
    throw Error('請使用 API 站的 HTTPS /exec 網址');
  }
  return value;
}

export function createApi(url, token) {
  const endpoint = apiUrl(typeof url === 'string' ? url.trim() : url);
  return async (fields, options = {}) => {
    const start = performance.now();
    // Apps Script ContentService uses a redirect to googleusercontent. Fetch follows it by default.
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ ...fields, token }),
      credentials: 'omit',
      keepalive: options.keepalive ?? false,
      signal: options.signal,
    });
    if (!response.ok) throw new Error('API HTTP ' + response.status);
    const result = await response.json();
    return { ...result, roundTripMs: performance.now() - start };
  };
}

export function checked(result) {
  if (!result.ok) {
    throw Error((result.error?.code ?? 'API') + '：' + (result.error?.message ?? '測試請求失敗'));
  }
  return result.data;
}

export function equalUtf8(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

export function testJson(approxBytes = 1024 * 1024, marker = '') {
  const row = '  "測試中文 😀\\r\\n與\\n換行",';
  const count = Math.max(1, Math.floor(approxBytes / (new TextEncoder().encode(row).length + 2)));
  const pair = row + '\r\n' + row + '\n';
  const rows = pair.repeat(Math.ceil(count / 2));
  return '[\r\n' + JSON.stringify(marker) + ',\n' + rows + '  "結尾 🧪"\r\n]\n';
}

export function taipeiDay() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
}

export function newRunId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}
