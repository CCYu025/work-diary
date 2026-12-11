import { dateKey, shiftDay } from './data.mjs';

export function hasNewPhotos(photos) {
  return photos.some(photo => photo.state === 'pending' || photo.state === 'ready');
}

export function sortRecordsByDate(records, descending = false) {
  const direction = descending ? -1 : 1;
  return records.slice().sort((a, b) => (
    (a.date + ' ' + (a.time ?? '')).localeCompare(b.date + ' ' + (b.time ?? '')) || a.id - b.id
  ) * direction);
}

export function recordNeighbours(records, id) {
  const active = sortRecordsByDate(records.filter(record => !record.deleted));
  const index = active.findIndex(record => record.id === id);
  return { previous: active[index - 1], next: index < 0 ? undefined : active[index + 1], index, total: active.length };
}

export function datePresets(day) {
  const weekday = new Date(day + 'T12:00:00').getDay();
  return [
    { label: '今天', from: day, to: day },
    { label: '本週', from: shiftDay(day, -((weekday + 6) % 7)), to: day },
    { label: '近 7 天', from: shiftDay(day, -6), to: day },
    { label: '本月', from: day.slice(0, 8) + '01', to: day },
    { label: '近 30 天', from: shiftDay(day, -29), to: day },
    { label: '全部', from: '', to: '' },
  ];
}

export function newRecordValues(now = new Date()) {
  return { date: dateKey(now), time: now.toTimeString().slice(0, 5), shift: '早', equipment: '',
    status: '待處理', severity: '輕微', productCode: '', materialCategory: '' };
}

export function applyRecordCopy(current, record, locked = false, now = new Date()) {
  const start = newRecordValues(now);
  return {
    category: record.category ?? '', minutes: record.minutes ?? '', problem: record.problem ?? '',
    handling: record.handling ?? '', cause: record.cause ?? '', severity: record.severity ?? current.severity ?? start.severity,
    equipment: '', status: start.status, productCode: '', materialCategory: '',
    ...(locked ? { date: current.date, time: current.time, shift: current.shift }
      : { date: start.date, time: start.time, shift: start.shift }),
  };
}

export function formatEditedAt(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
