import { fitSize, newRunId } from '../spike/web/lib.mjs';
import { cachedImages, compressImage, fromBase64, saveImages, toBase64 } from '../spike/web/photos.mjs';
import { errorMessage } from './live.mjs';
import { hasNewPhotos } from './line-rules.mjs';
import { button, escape, field, input, photo } from './ui.mjs';

export function uploadedPhotoFields(ctx) {
  if (!ctx.uploads.length) return '<p class="muted">尚未加入照片。</p>';
  return '<div class="photo-grid form-photos">' + ctx.uploads.map((item, index) => {
    const state = { pending: '壓縮或上傳中…', failed: '上傳失敗', ready: '已上傳' }[item.state];
    const image = item.url ? `<img class="uploaded-thumbnail" src="${escape(item.url)}" alt="${escape(item.name)}">` : photo(state);
    return `<div class="form-photo">${image}<span class="muted">${escape(item.error ?? state)}</span>
      ${input('圖片說明 ' + (index + 1), 'caption-' + index, item.caption, 'text', 'maxlength="100"')}
      <div class="actions">${item.state === 'failed' ? button('重試', 'live-photo-retry', { value: index, tone: 'small', write: true }) : ''}
      ${button('移除照片', 'photo-remove', { value: index, tone: 'small', write: true })}</div></div>`;
  }).join('') + '</div>';
}

export function photoPickers() {
  return `<div class="form-grid">${field('選擇照片', '<input type="file" name="photos" accept="image/*" multiple>')}
    ${field('拍攝照片', '<input type="file" name="camera" accept="image/*" capture="environment">')}</div>`;
}

function jpegName(name) {
  const stem = name.replace(/\.[^.]+$/, '').replace(/[^\w.一-鿿-]+/g, '_')
    .replace(/\.{2,}/g, '.').slice(0, 210);
  return (stem && stem !== '.' ? stem : 'photo') + '.jpg';
}

export async function pickPhotos(ctx, form, files) {
  if (!ctx.live.canWrite() || !form.elements.date.checkValidity()) {
    form.elements.date.reportValidity();
    return;
  }
  const session = ctx.uploads;
  const date = form.elements.date.value;
  for (const file of files) {
    if (session !== ctx.uploads || !ctx.live.canWrite()) break;
    const item = { file, date, name: jpegName(file.name), requestId: newRunId(), state: 'pending', caption: '' };
    session.push(item);
    ctx.dirty = true;
    await uploadPhoto(ctx, item);
    if (!session.includes(item)) break;
  }
}

export function updateUploadFields(ctx) {
  if (ctx.path !== '/l/new' || ctx.params.has('edit')) return;
  const form = document.querySelector('[data-form="record"]');
  if (!form) return;
  form.querySelector('#form-photos').innerHTML = uploadedPhotoFields(ctx);
  const locked = hasNewPhotos(ctx.uploads);
  form.elements.date.readOnly = locked;
  form.querySelector('#date-lock').hidden = !locked;
  ctx.setReadOnly();
}

export function retryPhoto(ctx, item, date) {
  if (!item || item.state !== 'failed') return;
  if (item.date !== date) {
    void ctx.live.discard([{ ...item }]);
    Object.assign(item, { date, requestId: newRunId(), sent: false });
    if (item.payload) Object.assign(item.payload, { date, requestId: item.requestId });
  }
  return uploadPhoto(ctx, item);
}

export async function uploadPhoto(ctx, item) {
  if (!item || !ctx.uploads.includes(item) || !ctx.live.canWrite()) return;
  item.state = 'pending';
  delete item.error;
  updateUploadFields(ctx);
  try {
    if (!item.payload) {
      const start = performance.now();
      const { full, thumb, width, height } = await compressImage(item.file);
      item.measure = { originalBytes: item.file.size, compressedBytes: full.size,
        compressMs: performance.now() - start, ...fitSize(width, height, 1920) };
      if (!ctx.uploads.includes(item)) return;
      const [base64, thumbBase64] = await Promise.all([toBase64(full), toBase64(thumb)]);
      if (!ctx.uploads.includes(item)) return;
      item.url = URL.createObjectURL(thumb);
      item.payload = { action: 'uploadPhoto', requestId: item.requestId, date: item.date, name: item.name, base64, thumbBase64 };
    }
    item.sent = true;
    ctx.live.trackUpload(item);
    const result = await ctx.live.call(item.payload, item.measure);
    if (!ctx.uploads.includes(item)) return;
    item.name = result.name;
    item.state = 'ready';
    delete item.file;
    delete item.payload;
  } catch (error) {
    if (!ctx.uploads.includes(item)) return;
    item.state = 'failed';
    item.error = error.code ? errorMessage(error) : '無法讀取或壓縮照片，請試另一張。';
  } finally {
    if (ctx.uploads.includes(item)) updateUploadFields(ctx);
  }
}

export function discardPhotos(ctx, items, hidden = false) {
  for (const item of items) if (item.url) URL.revokeObjectURL(item.url);
  void ctx.live.discard(items, hidden);
}

export function releasePhotos(container) {
  for (const img of container.querySelectorAll('[data-photo-url]')) URL.revokeObjectURL(img.src);
}

function displayImage(target, blob, name) {
  if (!target.isConnected) return;
  releasePhotos(target);
  const img = new Image();
  img.alt = name;
  img.dataset.photoUrl = '';
  img.src = URL.createObjectURL(blob);
  target.replaceChildren(img);
}

async function readImages(ctx, items) {
  const scope = ctx.live.scope();
  const cached = await cachedImages(scope, items).catch(() => items);
  const missing = cached.filter(item => !item.blob);
  if (!missing.length || ctx.live.offline()) return cached;
  const fetched = [];
  for (let i = 0; i < missing.length; i += 5) {
    const batch = missing.slice(i, i + 5);
    const parts = await ctx.live.call({ action: 'getPhotos', items: batch.map(({ date, name, kind }) => ({ date, name, kind })) });
    for (const [index, part] of parts.entries()) {
      fetched.push({ ...batch[index], blob: part.base64 ? fromBase64(part.base64) : undefined, error: part.error });
    }
  }
  await saveImages(scope, fetched.filter(item => item.blob)).catch(() => {});
  const found = new Map(fetched.map(item => [item.name, item]));
  return cached.map(item => item.blob ? item : found.get(item.name) ?? item);
}

export async function loadThumbnails(ctx, container) {
  const record = ctx.records.find(item => item.id === Number(ctx.params.get('open')));
  const targets = [...container.querySelectorAll('[data-live-thumb]')];
  if (!record || !targets.length) return;
  const ordinals = targets.map(target => Number(target.dataset.liveThumb));
  const items = ordinals.map(index => ({ date: record.date, name: record.photos[index], kind: 'thumb' }));
  try {
    const photos = await readImages(ctx, items);
    let missing = false;
    for (const [index, item] of photos.entries()) {
      const target = targets[index];
      if (!target.isConnected) continue;
      if (item.blob) displayImage(target, item.blob, item.name);
      else {
        missing = true;
        target.textContent = ctx.live.offline() ? '離線無縮圖快取' : '縮圖無法載入';
      }
    }
    if (missing && !ctx.live.offline() && targets[0].isConnected) {
      const retry = container.querySelector('[data-action="thumb-retry"]');
      if (retry) retry.hidden = false;
    }
  } catch (error) {
    if (!targets[0].isConnected) return;
    for (const target of targets) target.textContent = '縮圖無法載入';
    ctx.toast(errorMessage(error), '重試', () => loadThumbnails(ctx, container));
  }
}

export async function openOriginal(ctx, index, target) {
  const record = ctx.records.find(item => item.id === Number(ctx.params.get('open')));
  if (!record) return;
  const name = record.photos[index];
  target.textContent = '載入原圖…';
  try {
    const [image] = await readImages(ctx, [{ date: record.date, name, kind: 'full' }]);
    if (!target.isConnected || !target.closest('dialog')?.open) return;
    if (!image?.blob) throw Object.assign(Error(ctx.live.offline() ? '離線時只能查看已快取的原圖。' : '找不到原圖。'),
      { code: 'NOT_FOUND' });
    displayImage(target, image.blob, name);
  } catch (error) {
    if (target.isConnected && target.closest('dialog')?.open) {
      target.innerHTML = `<p>${escape(errorMessage(error))}</p>${button('重試', 'original-retry', { value: index })}`;
    }
  }
}
