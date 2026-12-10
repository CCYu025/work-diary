import { fitSize } from './lib.mjs';

function canvas(width, height) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

function jpeg(source, width, height, limit) {
  const size = fitSize(width, height, limit);
  const target = canvas(size.width, size.height);
  const context = target.getContext('2d', { alpha: false });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(source, 0, 0, size.width, size.height);
  return new Promise((resolve, reject) => {
    target.toBlob(blob => blob ? resolve(blob) : reject(Error('無法產生 JPEG')), 'image/jpeg', 0.8);
  }).finally(() => { target.width = target.height = 0; });
}

async function encodePair(source, width, height) {
  const full = await jpeg(source, width, height, 1920);
  const thumb = await jpeg(source, width, height, 400);
  return { full, thumb, width, height };
}

export async function compressImage(file) {
  let bitmap;
  if (typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Safari may decode the file via an image element even when ImageBitmap cannot.
    }
  }
  if (bitmap) {
    try {
      return await encodePair(bitmap, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const source = new Image();
    source.src = url;
    await source.decode();
    return await encodePair(source, source.naturalWidth, source.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function numberedPhoto(number) {
  const target = canvas(960, 640);
  const context = target.getContext('2d');
  context.fillStyle = 'hsl(' + number * 31 % 360 + ' 35% 29%)';
  context.fillRect(0, 0, target.width, target.height);
  context.fillStyle = '#fff';
  context.font = 'bold 180px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(number), target.width / 2, target.height / 2);
  try {
    return await encodePair(target, target.width, target.height);
  } finally {
    target.width = target.height = 0;
  }
}

export async function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('無法讀取 JPEG'));
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(blob);
  });
}

export function fromBase64(text) {
  const bytes = Uint8Array.from(atob(text), char => char.charCodeAt(0));
  return new Blob([bytes], { type: 'image/jpeg' });
}

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('work-diary-spike-photos', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(Error('無法開啟照片快取'));
    request.onblocked = () => reject(Error('照片快取被其他分頁鎖住'));
  });
}

const key = (scope, { date, name, kind }) => [scope, date, name, kind].join('/');

async function cacheTransaction(mode, run) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('photos', mode);
      const result = run(tx.objectStore('photos'));
      tx.oncomplete = () => resolve(result.map(request => request.result));
      tx.onabort = () => reject(Error('照片快取操作失敗'));
      tx.onerror = () => reject(Error('照片快取操作失敗'));
    });
  } finally {
    db.close();
  }
}

export function saveImages(scope, photos) {
  return cacheTransaction('readwrite', store => photos.map(photo => store.put(photo.blob, key(scope, photo))));
}

export async function cachedImages(scope, items) {
  const blobs = await cacheTransaction('readonly', store => items.map(item => store.get(key(scope, item))));
  return items.map((item, i) => ({ ...item, blob: blobs[i] }));
}

export async function renderImages(container, photos) {
  const old = [...container.querySelectorAll('img')].map(img => img.src);
  const images = photos.map(({ name, blob }) => {
    const figure = document.createElement('figure');
    const img = new Image();
    img.alt = name;
    img.src = URL.createObjectURL(blob);
    const label = document.createElement('figcaption');
    label.textContent = name;
    figure.append(img, label);
    return { img, figure };
  });
  container.replaceChildren(...images.map(({ figure }) => figure));
  old.forEach(url => URL.revokeObjectURL(url));
  await Promise.all(images.map(({ img }) => img.decode()));
}
