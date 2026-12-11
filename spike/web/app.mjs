import { apiUrl, checked, clearEnrollment, createApi, fitSize, loadSpikeSettings, newRunId, parseEnrollment, spikeSetupKey, taipeiDay } from './lib.mjs';
import { measureConcurrency, measurePing, measureRaw } from './measure.mjs';
import { cachedImages, compressImage, fromBase64, numberedPhoto, renderImages, saveImages, toBase64 } from './photos.mjs';

const $ = id => document.getElementById(id);
const prefix = 'work-diary-spike:' + location.pathname + ':';
const setupKey = spikeSetupKey(location.pathname);
const photoKey = prefix + 'photos';
const PHOTOS_PER_REQUEST = 5;
let pendingCode = null;
let settings = loadSpikeSettings(localStorage, location.pathname);
let busy = false;
let reportReady = false;
$('api-url').value = settings.url ?? '';

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function appendRow(table, cells, tag = 'td') {
  const row = table.insertRow();
  for (const cell of cells) row.append(element(tag, cell));
}

function rowsFor(value, path = '') {
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([name, data]) => rowsFor(data, path ? path + '／' + name : name));
  }
  const text = typeof value === 'number' && !Number.isInteger(value) ? value.toFixed(2) : String(value);
  return [[path, text]];
}

function show(sectionId, result) {
  const section = $(sectionId);
  let panel = section.querySelector('.result');
  if (!panel) {
    panel = element('div', '');
    panel.className = 'result';
    panel.setAttribute('aria-live', 'polite');
    section.append(panel);
  }
  const scroll = element('div', '');
  scroll.className = 'result-scroll';
  const table = document.createElement('table');
  appendRow(table, ['項目', '結果'], 'th');
  rowsFor(result).forEach(row => appendRow(table, row));
  scroll.append(table);
  const copy = element('button', '複製為 JSON');
  const feedback = element('span', '');
  copy.onclick = async () => {
    const text = JSON.stringify(result, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      feedback.textContent = ' 已複製';
    } catch {
      const field = element('textarea', text);
      field.readOnly = true;
      feedback.replaceChildren(field);
      field.focus();
      field.select();
    }
  };
  panel.replaceChildren(scroll, copy, feedback);
}

function errorText(error) {
  return error instanceof TypeError ? '連線失敗。請確認 TEST API 網址、部署權限與網路。' : error.message;
}

function bind(button, sectionId, run) {
  $(button).onclick = async () => {
    if (busy) return;
    busy = true;
    $(button).disabled = true;
    show(sectionId, { 狀態: '執行中…' });
    try {
      show(sectionId, await run());
    } catch (error) {
      show(sectionId, { 錯誤: errorText(error) });
    } finally {
      busy = false;
      $(button).disabled = false;
    }
  };
}

function currentStatus() {
  return {
    已設定網址: Boolean(settings.url),
    已註冊: Boolean(settings.token),
    註冊時間: settings.createdAt ? new Date(settings.createdAt).toISOString() : null,
    顯示模式: navigator.standalone ? '主畫面模式' : '瀏覽器模式',
    待註冊: Boolean(pendingCode),
  };
}

function api() {
  if (!settings.token || !settings.url) throw Error('請先完成 TEST 裝置註冊');
  return createApi(settings.url, settings.token);
}

async function saveSettings() {
  const url = apiUrl($('api-url').value.trim());
  if (url !== settings.url) {
    settings = { url };
    localStorage.setItem(setupKey, JSON.stringify(settings));
    clearReport();
  }
  const code = $('enroll-code').value.trim() || pendingCode;
  if (code) {
    const response = await createApi(url)({ action: 'enroll', code, deviceName: $('device-name').value.trim() });
    const { token, createdAt } = checked(response);
    settings = { url, token, createdAt };
    localStorage.setItem(setupKey, JSON.stringify(settings));
    if (pendingCode) clearEnrollment(location, history);
    pendingCode = null;
    $('enroll-code').value = '';
  }
  return currentStatus();
}

bind('save-settings', 'settings', saveSettings);
addEventListener('storage', event => {
  if ((event.key !== null && event.key !== setupKey) || busy || pendingCode) return;
  settings = loadSpikeSettings(localStorage, location.pathname);
  $('api-url').value = settings.url ?? '';
  show('settings', currentStatus());
});
try {
  const enrollment = parseEnrollment(location.hash);
  if (enrollment) {
    pendingCode = enrollment.code;
    if (enrollment.url) $('api-url').value = enrollment.url;
  }
  show('settings', currentStatus());
  if (pendingCode && $('api-url').value) $('save-settings').click();
} catch (error) {
  show('settings', { 錯誤: errorText(error) });
}

bind('run-latency', 'latency', () => measurePing(api(), Number($('ping-count').value)));
bind('run-raw', 'raw', () => measureRaw(api()));
bind('run-concurrency', 'concurrency', () => measureConcurrency(api()));

async function upload(send, date, name, { full, thumb }) {
  const [base64, thumbBase64] = await Promise.all([toBase64(full), toBase64(thumb)]);
  const result = await send({ action: 'uploadPhoto', date, name, base64, thumbBase64 });
  return {
    ...checked(result), roundTripMs: result.roundTripMs,
    folderMs: result.timing.folderMs, uploadMs: result.timing.uploadMs, indexMs: result.timing.indexMs,
  };
}

let selected;
for (const id of ['camera', 'image-file']) {
  $(id).addEventListener('change', event => { selected = event.target.files[0]; });
}
bind('run-photo', 'photo', async () => {
  const file = selected;
  if (!file) throw Error('請先拍照或選擇檔案');
  const send = api();
  const started = performance.now();
  const pair = await compressImage(file);
  const compressMs = performance.now() - started;
  const name = file.name.replace(/\.[^.]*$/, '').slice(0, 190) + '.jpg';
  const result = await upload(send, taipeiDay(), name, pair);
  const totalMs = performance.now() - started;
  await renderImages($('photo-preview'), [{ name: result.name, blob: pair.full }]);
  return {
    ...result, originalBytes: file.size, fullBytes: pair.full.size, thumbBytes: pair.thumb.size,
    pixelWidth: pair.width, pixelHeight: pair.height, compressedSize: fitSize(pair.width, pair.height, 1920),
    compressMs, totalMs, under10Seconds: totalMs < 10000,
  };
});

function galleryItems(kind) {
  const galleries = JSON.parse(localStorage.getItem(photoKey) ?? '{}');
  const latest = galleries[settings.url];
  if (!latest?.length) throw Error('請先產生 20 張測試圖');
  return latest.map(item => ({ ...item, kind }));
}

bind('generate', 'photo', async () => {
  const send = api();
  const date = taipeiDay();
  const run = newRunId().slice(0, 8);
  const uploaded = [];
  for (let i = 1; i <= 20; i++) {
    show('photo', { 已上傳: uploaded.length, 共: 20 });
    const pair = await numberedPhoto(i);
    uploaded.push(await upload(send, date, 'spike-' + run + '-' + i + '.jpg', pair));
  }
  const galleries = JSON.parse(localStorage.getItem(photoKey) ?? '{}');
  galleries[settings.url] = uploaded.map(({ date, name }) => ({ date, name }));
  localStorage.setItem(photoKey, JSON.stringify(galleries));
  clearReport();
  return { count: uploaded.length, uploaded };
});

async function fetchImages(items) {
  const send = api();
  const batches = [];
  for (let start = 0; start < items.length; start += PHOTOS_PER_REQUEST) {
    batches.push(items.slice(start, start + PHOTOS_PER_REQUEST));
  }
  const loaded = await Promise.all(batches.map(async batch => {
    try {
      const response = await send({ action: 'getPhotos', items: batch });
      const photos = checked(response).map(({ base64, ...fields }, i) =>
        fields.error ? { ...batch[i], error: fields.error } : { ...fields, blob: fromBase64(base64) });
      const { roundTripMs, timing: { indexMs, fetchMs } } = response;
      return { photos, timing: { count: batch.length, roundTripMs, indexMs, fetchMs } };
    } catch (error) {
      return { photos: batch.map(item => ({ ...item, error: { message: errorText(error) } })), timing: { count: batch.length } };
    }
  }));
  const results = loaded.flatMap(batch => batch.photos);
  return {
    photos: results.filter(photo => !photo.error), errors: results.filter(photo => photo.error),
    batches: loaded.map(batch => batch.timing),
  };
}

async function readAndRenderCache(items, container) {
  const started = performance.now();
  const images = await cachedImages(settings.url, items);
  if (images.some(image => !image.blob)) throw Error('快取不完整。請先執行一次縮圖下載與快取比較。');
  await renderImages(container, images);
  return performance.now() - started;
}

bind('run-cache', 'cache', async () => {
  const items = galleryItems('thumb');
  const started = performance.now();
  const { photos, errors, batches } = await fetchImages(items);
  await renderImages($('gallery'), photos);
  const networkMs = performance.now() - started;
  if (photos.length) await saveImages(settings.url, photos);
  const cacheMs = errors.length ? null : await readAndRenderCache(items, $('gallery'));
  return {
    count: items.length, loaded: photos.length, networkMs, cacheMs, batches, errors,
    pass: !errors.length && networkMs < 3000 && cacheMs < 300,
  };
});

bind('read-cache', 'cache', async () => {
  const items = galleryItems('thumb');
  const cacheMs = await readAndRenderCache(items, $('gallery'));
  return { count: items.length, cacheMs, pass: cacheMs < 300 };
});

async function withCachedImages(items) {
  const cached = await cachedImages(settings.url, items);
  const missing = cached.filter(photo => !photo.blob).map(({ date, name, kind }) => ({ date, name, kind }));
  if (!missing.length) return cached;
  const { photos, errors } = await fetchImages(missing);
  if (photos.length) await saveImages(settings.url, photos);
  if (errors.length) throw Error('有 ' + errors.length + ' 張照片讀取失敗：' + errors[0].error.message);
  let i = 0;
  return cached.map(item => item.blob ? item : photos[i++]);
}

bind('view-full', 'cache', async () => {
  const items = galleryItems('full').slice(0, 1);
  const started = performance.now();
  const photos = await withCachedImages(items);
  await renderImages($('gallery'), photos);
  return { ...items[0], displayMs: performance.now() - started };
});

function clearReport() {
  reportReady = false;
  $('report').hidden = true;
  $('print-report').disabled = true;
  $('open-report').disabled = true;
  for (const img of $('report-photos').querySelectorAll('img')) URL.revokeObjectURL(img.src);
  $('report-photos').replaceChildren();
}

bind('load-report', 'printing', async () => {
  clearReport();
  const items = galleryItems('full').slice(0, 12);
  if (items.length !== 12) throw Error('需要 12 張測試圖');
  const photos = await withCachedImages(items);
  $('report').hidden = false;
  await renderImages($('report-photos'), photos);
  reportReady = true;
  $('print-report').disabled = false;
  $('open-report').disabled = false;
  return { loaded: photos.length };
});

$('print-report').onclick = async () => {
  if (!reportReady) return;
  try {
    await Promise.all([...$('report-photos').querySelectorAll('img')].map(img => img.decode()));
    window.print();
  } catch (error) {
    show('printing', { 錯誤: errorText(error) });
  }
};

$('open-report').onclick = async () => {
  if (!reportReady) return;
  // Report images already decoded during load. Open directly inside the click for Safari.
  const tab = window.open('', '_blank');
  if (!tab) {
    show('printing', { 錯誤: '瀏覽器阻擋了新視窗，請允許後重試。' });
    return;
  }
  try {
    tab.opener = null;
    tab.document.title = 'TEST 照片報表';
    tab.document.documentElement.lang = 'zh-Hant';
    const viewport = tab.document.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1';
    const sheet = tab.document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = new URL('./style.css', import.meta.url).href;
    tab.document.head.append(viewport, sheet);
    const report = tab.document.importNode($('report'), true);
    report.hidden = true;
    tab.document.body.append(report);
    await Promise.all([...report.querySelectorAll('img')].map(img => img.decode()));
    report.hidden = false;
    show('printing', { 新視窗照片數: report.querySelectorAll('img').length });
  } catch (error) {
    tab.close();
    show('printing', { 錯誤: errorText(error) });
  }
};
