export const icons = {
  journal: 'M5 4h13v16H7a3 3 0 0 1 0-6h11M5 4v13m4-9h5m-5 3h3',
  personal: 'M4 6h7v13H4zm9 0h7v13h-7M7 9h1m-1 3h1m8-3h1m-1 3h1',
  line: 'M4 19V8l6 3V7l6 4V5h4v14zM8 15h1m3 0h1m3 0h1',
  today: 'M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  todos: 'M8 6h12M8 12h12M8 18h12M3 6l1 1 2-2m-3 7h2m-2 6h2',
  logs: 'M6 3h9l4 4v14H6zm9 0v5h4M9 12h7m-7 4h7',
  more: 'M5 12h.01m7 0h.01m7 0h.01',
  dashboard: 'M4 4h6v7H4zm10 0h6v4h-6zM4 15h6v5H4zm10-3h6v8h-6z',
  records: 'M4 5h16v14H4zm0 5h16m-16 4h16M9 5v14',
  calendar: 'M4 6h16v14H4zm0 5h16M8 4v4m8-4v4M8 15h2m4 0h2',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  back: 'M20 12H5m6-6-6 6 6 6',
  close: 'm6 6 12 12M18 6 6 18',
  search: 'm15 15 5 5m-3-10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  print: 'M7 8V4h10v4M7 16H4V9h16v7h-3M7 13h10v7H7zm9-2h1',
  export: 'M12 4v11m-4-4 4 4 4-4M5 16v4h14v-4',
  equipment: 'm6 18 7-7m-3-4 4-4h4l-3 3 1 2 2 1 3-3v4l-4 4-4-1-7 7H4l-1-2 7-7z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v10H5zm7 4v2',
  photo: 'M3 5h18v14H3zm0 12 6-6 4 4 3-3 5 5m-5-8h.01',
  device: 'M7 3h10v18H7zm4 15h2',
  chevron: 'm9 6 6 6-6 6',
  check: 'm4 12 5 5L20 6',
  warning: 'M12 4 3 20h18zm0 6v4m0 3h.01',
};

export function icon(name) {
  return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[name] + '"/></svg>';
}

export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

export const badge = (label, tone = '') => '<span class="badge ' + tone + '">' + escape(label) + '</span>';
export const heading = (title, sub = '', actions = '') => `<header class="page-head"><div>${sub ? `<p class="eyebrow">${sub}</p>` : ''}<h1>${title}</h1></div>${actions}</header>`;
export const panel = (title, body, action = '', classes = '') => `<section class="panel ${classes}"><header class="panel-head"><h2>${title}</h2>${action}</header>${body}</section>`;
export const empty = message => `<p class="empty">${message}</p>`;
export const shortDate = date => date ? date.slice(5).split('-').map(Number).join('/') : '—';
export const fullDate = date => date ? date.replaceAll('-', '/') : '—';
export const period = (start, end) => start || end ? `${start || '—'}–${end || '—'}` : '—';
export const weekday = date => '星期' + '日一二三四五六'[new Date(date + 'T12:00:00').getDay()];

export function url(path, params = {}) {
  const query = new URLSearchParams(params).toString();
  return '#' + path + (query ? '?' + query : '');
}

export function link(href, label, classes = 'button', attributes = '') {
  return `<a class="${classes}" href="${escape(href)}" ${attributes}>${label}</a>`;
}

export function button(label, action, { value = '', tone = '', write = false, attributes = '' } = {}) {
  return `<button type="button" class="button ${tone}" data-action="${action}" data-value="${escape(value)}" ${write ? 'data-write' : ''} ${attributes}>${label}</button>`;
}

export function options(items, value) {
  return items.map(item => `<option${item === value ? ' selected' : ''}>${escape(item)}</option>`).join('');
}

export function field(label, input, classes = '') {
  return `<label class="field ${classes}"><span>${label}</span>${input}</label>`;
}

export function input(label, name, value = '', type = 'text', attrs = '') {
  return field(label, `<input type="${type}" name="${name}" value="${escape(value)}" ${attrs}>`);
}

export function textarea(label, name, value = '', attrs = '') {
  return field(label, `<textarea name="${name}" rows="2" ${attrs}>${escape(value)}</textarea>`);
}

export function select(label, name, items, value, attrs = '') {
  return field(label, `<select name="${name}" ${attrs}>${options(items, value)}</select>`);
}

export function segments(items, selected, label, render) {
  return `<div class="segments" role="group" aria-label="${label}">${items.map(item => render(item, item === selected)).join('')}</div>`;
}

export function readPref(key, fallback = '') {
  try { return localStorage.getItem('preview2.' + key) ?? fallback; } catch { return fallback; }
}

export function writePref(key, value) {
  try { localStorage.setItem('preview2.' + key, value); } catch { /* Storage may be unavailable. */ }
}

export function photo(label) {
  return `<span class="photo-box">${icon('photo')}<span>${escape(label)}</span></span>`;
}
