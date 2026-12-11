import { asDate, categories, dateKey, equipmentMap, severities, shiftDay, statuses, weekStart } from './data.mjs';
import { badge, button, empty, escape, field, fullDate, heading, icon, input, link, options, panel, photo, segments,
  shortDate, textarea, url, weekday } from './ui.mjs';
import { liveRoute } from './live.mjs';
import { discardPhotos, loadThumbnails, openOriginal, photoPickers, pickPhotos,
  retryPhoto, updateUploadFields, uploadedPhotoFields } from './live-photos.mjs';
import { applyRecordCopy, datePresets, formatEditedAt, hasNewPhotos, newRecordValues, recordNeighbours,
  sortRecordsByDate } from './line-rules.mjs';

const recordsPath = '/l/records';
const sampleDay = '2026-12-11';
const scopes = ['全部', '本月', '本週'];
const equipment = Object.keys(equipmentMap);
const statusGlyphs = ['○', '◐', '●'];
const severityTones = ['success', 'warning', 'orange', 'danger'];
const pressed = value => 'role="button" aria-pressed="' + value + '"';
const statusLabel = status => `<span class="status-label"><span aria-hidden="true">${statusGlyphs[statuses.indexOf(status)] ?? ''}</span> ${escape(status)}</span>`;
const statusBadge = status => '<span class="badge quiet">' + statusLabel(status) + '</span>';
const severityBadge = severity => badge(severity, severityTones[severities.indexOf(severity)]);
const recordDate = record => record.date + ' ' + record.time;
const choices = (ctx, key) => {
  const map = liveRoute(ctx) ? ctx.equipmentMap : ctx.previewEquipmentMap;
  const base = key === 'equipment' ? (Array.isArray(map) ? map.map(([name]) => name) : Object.keys(map ?? equipmentMap)) : liveRoute(ctx) ? ['其他'] : categories;
  return [...new Set([...base, ...ctx.records.map(record => record[key]).filter(Boolean)])];
};
const filterNames = ['status', 'severity', 'equipment', 'category', 'from', 'to', 'q'];
const listParams = ctx => new URLSearchParams([...ctx.params].filter(([key]) =>
  filterNames.includes(key) || key === 'dir' || key === 'open'));

function getScope(params) {
  return scopes.includes(params.get('range')) ? params.get('range') : '全部';
}

function scopeDates(scope, day = sampleDay) {
  if (scope === '本週') return { from: weekStart(day), to: day };
  if (scope === '本月') return { from: day.slice(0, 8) + '01', to: day };
  return {};
}

function inRange(record, from, to) {
  return (!from || record.date >= from) && (!to || record.date <= to);
}

function scoped(ctx, scope) {
  const { from, to } = scopeDates(scope);
  return ctx.records.filter(record => inRange(record, from, to));
}

function scopeButtons(ctx) {
  return segments(scopes, getScope(ctx.params), '時間範圍', (label, active) =>
    link(url(ctx.path, { range: label }), label, 'button', pressed(active)));
}

const causeMissing = record => record.status !== '已解決' && !record.cause;
const series = (items, values, key) => values.map(label => [label, items.filter(item => item[key] === label).length]);
const ranked = (items, values, key) => series(items, values, key).filter(([, count]) => count).sort((a, b) => b[1] - a[1]);

function meter(value, high) {
  return `<span class="meter"><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
    <rect width="${Math.round(100 * value / (high || 1))}" height="8" rx="2"/></svg></span>`;
}

function chartRows(title, items, key, bounds) {
  const max = Math.max(1, ...items.map(([, count]) => count));
  return panel(title, items.length ? `<div class="chart-rows">${items.map(([label, count]) =>
    link(url(recordsPath, { ...bounds, [key]: label }), `${key === 'status' ? statusLabel(label) : '<span>' + escape(label) + '</span>'}${meter(count, max)}<b>${count}</b>`,
      key === 'status' ? 'chart-row status-chart' : 'chart-row', `aria-label="${escape(label)} ${count} 筆"`)).join('')}</div>` : empty('這段期間沒有紀錄。'));
}

function donut(items, bounds) {
  const groups = series(items, severities, 'severity');
  let offset = 0;
  const arcs = groups.map(([, value], index) => {
    const length = items.length ? value * 100 / items.length : 0;
    const arc = `<circle class="arc arc-${index}" cx="50" cy="50" r="40" pathLength="100"
      stroke-dasharray="${length} ${100 - length}" stroke-dashoffset="${-offset}"/>`;
    offset += length;
    return length ? arc : '';
  }).join('');
  return panel('嚴重度', `<div class="donut-layout"><div class="donut">
    <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="arc track" cx="50" cy="50" r="40"/>${arcs}</svg>
    <div class="donut-total"><b>${items.length}</b><span>總筆數</span></div></div>
    <div class="donut-legend">${groups.map(([label, count], index) => {
    const labelHtml = `<span class="legend-dot arc-${index}"></span><span>${label}</span><b>${count}</b>`;
    return count ? link(url(recordsPath, { ...bounds, severity: label }), labelHtml, 'donut-item') :
      `<span class="donut-item muted">${labelHtml}</span>`;
  }).join('')}</div></div>`);
}

function trend(items) {
  const days = [...new Set(items.map(item => item.date))].sort();
  if (!days.length) return panel('每日趨勢', empty('這段期間沒有紀錄。'));
  const counts = new Map();
  for (const item of items) counts.set(item.date, (counts.get(item.date) ?? 0) + 1);
  const data = [];
  for (let day = days[0]; day <= days.at(-1); day = shiftDay(day, 1)) data.push([day, counts.get(day) ?? 0]);
  const high = Math.max(1, ...data.map(([, count]) => count));
  return panel('每日趨勢', `<div class="trend-body"><p class="muted">點一天查看當天紀錄</p>
    <div class="trend-grid" tabindex="0" role="region" aria-label="每日趨勢，左右捲動">${data.map(([date, count]) => link(url(recordsPath, { from: date, to: date }),
    `<span class="trend-value">${count}</span><svg viewBox="0 0 18 26" aria-hidden="true"><rect x="1" y="${25 - 23 * count / high}"
      width="16" height="${Math.max(1, 23 * count / high)}" rx="2"/></svg><span>${shortDate(date)}</span>`,
    'trend-day', `aria-label="${fullDate(date)}，${count} 筆"`)).join('')}</div></div>`, '', 'span-full');
}

function dashboard(ctx) {
  const scope = getScope(ctx.params);
  const bounds = scopeDates(scope);
  const items = scoped(ctx, scope);
  const minutes = items.reduce((sum, item) => sum + item.minutes, 0);
  const photoCount = items.filter(item => item.photos.length).length;
  const priority = [
    ['待處理', items.filter(item => item.status === '待處理').length, '尚未開始處理的事件'],
    ['追蹤中', items.filter(item => item.status === '追蹤中').length, `${items.filter(causeMissing).length} 筆待補根本原因`],
  ];
  const metrics = [
    ['累計事件數', items.length.toLocaleString(), '筆', '所有已記錄之異常事件'],
    ['累計時間', minutes.toLocaleString(), '分', `約 ${(minutes / 60).toFixed(1)} 小時`],
    ['平均處理耗時', (items.length ? minutes / items.length : 0).toFixed(1), '分/件', '單次事件平均處理時間'],
    ['照片建檔率', items.length ? Math.round(100 * photoCount / items.length) : 0, '%', `${photoCount} / ${items.length} 筆附有照片`],
  ];
  return `${heading('儀表板', '產線異常紀錄', scopeButtons(ctx))}
    <div class="priority-grid">${priority.map(([label, count, note]) =>
    link(url(recordsPath, { ...bounds, status: label }), `<span class="kpi-title">${statusBadge(label)}</span>
      <span class="kpi-number">${count}<small>筆</small></span><span class="muted">${note}</span>${icon('chevron')}`,
    'panel kpi')).join('')}</div>
    <section class="panel metric-grid" aria-label="異常紀錄統計">${metrics.map(([label, value, unit, note]) =>
    `<div class="metric"><strong>${label}</strong><span class="kpi-number">${value}<small>${unit}</small></span>
      <span class="muted">${note}</span></div>`).join('')}</section>
    <div class="chart-grid">
      ${chartRows('設備發生次數', ranked(items, equipment, 'equipment'), 'equipment', bounds)}
      ${chartRows('問題分類發生次數', ranked(items, categories, 'category'), 'category', bounds)}
      ${donut(items, bounds)}
      ${chartRows('處理狀態', ranked(items, statuses, 'status'), 'status', bounds)}
      ${trend(items)}
    </div>`;
}

function filterRecords(ctx, except = '') {
  const p = ctx.params;
  return ctx.records.filter(item => {
    if (!inRange(item, p.get('from'), p.get('to'))) return false;
    const q = (p.get('q') || '').trim().toLowerCase();
    if (q && ![item.problem, item.equipment, item.category, item.handling, item.cause].join(' ').toLowerCase().includes(q)) return false;
    return ['status', 'severity', 'equipment', 'category'].every(key => {
      const values = p.getAll(key);
      return key === except || !values.length || values.includes(item[key]);
    });
  });
}

function filterUrl(ctx, key, value, multi = false) {
  const p = listParams(ctx);
  p.delete('open');
  const values = p.getAll(key);
  p.delete(key);
  if (multi) {
    for (const existing of values) if (existing !== value) p.append(key, existing);
    if (!values.includes(value)) p.append(key, value);
  } else if (value) p.set(key, value);
  return url(recordsPath, p);
}

function recordSegments(ctx, key, values, label) {
  const data = filterRecords(ctx, key);
  return segments(['', ...values], ctx.params.get(key) || '', label, (value, active) => {
    const count = value ? data.filter(item => item[key] === value).length : data.length;
    const text = key === 'status' && value ? statusLabel(value) : escape(value || '全部');
    return link(filterUrl(ctx, key, value), `${text} <small>${count}</small>`, key === 'status' ? 'button status-choice' : 'button', pressed(active));
  });
}

function multiFilter(ctx, key, values, label) {
  const data = filterRecords(ctx, key);
  const active = ctx.params.getAll(key);
  return `<details class="multi-filter" ${ctx.filterOpen.has(key) ? 'open' : ''} data-multi="${key}">
    <summary>${label}${active.length ? ' · ' + active.length : ''}</summary>
    <div class="segments">${values.map(value => link(filterUrl(ctx, key, value, true),
    `${escape(value)} <small>${data.filter(item => item[key] === value).length}</small>`, 'button', pressed(active.includes(value)))).join('')}</div>
  </details>`;
}

function sortParams(ctx) {
  const p = listParams(ctx);
  p.delete('open');
  p.set('dir', p.get('dir') === 'asc' ? 'desc' : 'asc');
  return p;
}

function filterTags(ctx) {
  const name = { status: '狀態', severity: '嚴重度', equipment: '設備', category: '分類', from: '起日',
    to: '迄日', q: '關鍵字' };
  const applied = [...ctx.params].filter(([key]) => filterNames.includes(key));
  return applied.map(([key, value]) => {
    const p = listParams(ctx);
    p.delete(key);
    for (const other of ctx.params.getAll(key)) if (other !== value) p.append(key, other);
    p.delete('open');
    const text = key === 'status' ? statusLabel(value) : escape(value);
    return link(url(recordsPath, p), escape(name[key]) + ' · ' + text + icon('close'),
      key === 'status' ? 'button filter-tag status-choice' : 'button filter-tag',
      `aria-label="移除 ${escape(name[key] + ' ' + value)}"`);
  }).join('') + (applied.length ? link('#/l/records', '清除全部', 'button text') : '');
}

function filters(ctx) {
  const p = ctx.params;
  const quick = datePresets(ctx.day).map(({ label, from, to }) => {
    const next = listParams(ctx);
    next.delete('open');
    if (from) next.set('from', from);
    else next.delete('from');
    if (to) next.set('to', to);
    else next.delete('to');
    return link(url(recordsPath, next), label, 'button', pressed((p.get('from') ?? '') === from && (p.get('to') ?? '') === to));
  }).join('');
  return `<section class="panel filters control-body" aria-label="紀錄篩選">
    ${input('關鍵字', 'q', p.get('q'), 'search', 'data-line-filter placeholder="搜尋設備、異常、處理方式"')}
    <div id="record-facets" class="stack">
      <div class="filter-group"><strong>處理狀態</strong>${recordSegments(ctx, 'status', statuses, '處理狀態')}</div>
      <div class="filter-group"><strong>嚴重度</strong>${recordSegments(ctx, 'severity', severities, '嚴重度')}</div>
      <div class="form-grid filter-disclosures">
        ${multiFilter(ctx, 'equipment', choices(ctx, 'equipment'), '設備')}${multiFilter(ctx, 'category', choices(ctx, 'category'), '分類')}
        <details class="multi-filter" data-multi="dates" ${ctx.filterOpen.has('dates') || p.has('from') || p.has('to') ? 'open' : ''}>
          <summary>日期區間</summary>
          <div class="filter-group date-filter"><div class="form-grid">
            ${input('起日', 'from', p.get('from'), 'date', 'data-line-filter')}
            ${input('迄日', 'to', p.get('to'), 'date', 'data-line-filter')}
          </div><div class="segments">${quick}</div></div>
        </details>
      </div>
      <div class="segments applied" id="record-tags">${filterTags(ctx)}</div>
    </div>
  </section>`;
}

function sortedRecords(ctx) {
  return sortRecordsByDate(filterRecords(ctx), ctx.params.get('dir') !== 'asc');
}

function recordUrl(ctx, id) {
  const p = listParams(ctx);
  p.set('open', id);
  return url(recordsPath, p);
}

function recordResults(ctx, items = sortedRecords(ctx)) {
  const ascending = ctx.params.get('dir') === 'asc';
  const sort = link(url(recordsPath, sortParams(ctx)), ascending ? '日期 ↑' : '日期 ↓', 'button text sort-link',
    `aria-label="日期排序，目前${ascending ? '升冪' : '降冪'}"`);
  const columns = ['設備', '異常內容', '嚴重度', '狀態', '照片'];
  return `<div class="results-head"><h2>紀錄列表</h2><span class="muted">${items.length} 筆</span></div>
    <div class="record-columns">${sort}${columns.map(label => '<span class="record-column-label">' + label + '</span>').join('')}<span class="desktop-only"></span></div>
    <div class="row-list">${items.length ? items.map(record => `<article class="record-row">
      ${link(recordUrl(ctx, record.id), `<span class="record-date tabular">${shortDate(record.date)} <small>${escape(record.time)}</small></span>
        <strong class="record-equipment">${escape(record.equipment)}</strong>
        <span class="record-problem"><strong>${escape(record.problem)}</strong><small>${escape(record.category)}</small>${record.minutes == null ? '' : `<small class="mobile-duration">耗時 ${escape(record.minutes)} 分</small>`}</span>
        <span class="record-severity">${severityBadge(record.severity)}</span>
        <span class="record-status">${statusBadge(record.status)}</span>
        <span class="record-photos">${icon('photo')}${record.photos.length}<span class="sr-only"> 張照片</span></span>`,
    'record-hit', 'data-open')}
      ${link(url('/l/new', { copy: record.id }), '複製', 'button small copy-link', 'data-write')}
    </article>`).join('') : empty('沒有符合條件的紀錄。')}</div>`;
}

function recordDetail(ctx, record) {
  const connected = liveRoute(ctx);
  const { productCode: code, materialCategory: material } = record;
  const { previous, next, index, total } = recordNeighbours(ctx.records, record.id);
  const edited = formatEditedAt(record.updatedAt ?? record.updated);
  const step = (item, label) => item ? link(recordUrl(ctx, item.id), label, 'button small', 'data-detail-step') :
    `<button type="button" class="button small" disabled>${label}</button>`;
  return `<aside class="panel detail-panel" id="record-detail" aria-labelledby="detail-title" tabindex="-1">
    <header class="panel-head detail-head"><div><p class="eyebrow">紀錄詳情 · #${record.id}</p><h2 id="detail-title">${escape(record.equipment)} · ${escape(record.category)}</h2></div>
      ${button(icon('close') + '<span class="sr-only">關閉詳情</span>', 'detail-close', { tone: 'icon-button' })}</header>
    <div class="detail-body" id="record-detail-body">
      ${connected || ctx.offline || ctx.error ? `<div class="detail-mobile-notice">${ctx.notice()}</div>` : ''}
      <div class="actions spread"><div class="segments">${step(previous, '上一筆')}${step(next, '下一筆')}</div>
        <span class="muted tabular">${index + 1} / ${total}</span></div>
      <h3 class="detail-problem">${escape(record.problem)}</h3>
      <div class="row-meta">${severityBadge(record.severity)}${record.repeats > 1 ? badge('重複發生 ×' + record.repeats, 'warning') : ''}</div>
      ${edited ? `<p class="muted tabular">已編輯 · ${escape(edited)}</p>` : ''}
      <dl class="facts">
        <div><dt>發生時間</dt><dd>${escape(fullDate(record.date))} ${escape(record.time)} · ${escape(record.shift)}班</dd></div>
        <div><dt>耗時</dt><dd>${escape(record.minutes ?? '—')} 分鐘</dd></div>
        <div><dt>品號</dt><dd>${escape(code || '—')}</dd></div><div><dt>原料類別</dt><dd>${escape(material || '—')}</dd></div>
      </dl>
      <section class="detail-group"><h3>處理狀態</h3>${segments(statuses, record.status, '快速切換處理狀態', (label, active) =>
    button(statusLabel(label), 'detail-status', { value: label, tone: 'status-choice', write: true, attributes: pressed(active) }))}</section>
      <section class="detail-group"><h3>處理</h3><p>${escape(record.handling || '—')}</p></section>
      ${record.cause ? `<section class="detail-group"><h3>根本原因</h3><p>${escape(record.cause)}</p></section>` :
    `<form data-form="cause"><fieldset class="detail-group bare" data-write><legend class="sr-only">根本原因</legend>
      ${textarea('根本原因', 'cause', '', 'required placeholder="輸入根本原因"')}
      <button type="submit" class="button">儲存根本原因（預覽）</button>
    </fieldset></form>`}
      <section class="detail-group"><h3>照片 <small>${record.photos.length} 張</small></h3>
        ${record.photos.length && connected ? `<div id="live-gallery"><div class="photo-grid">${record.photos.map((name, index) => {
          const caption = record.photoCaptions?.[name] ?? '';
          return `<figure>${button(`<span class="live-thumb" data-live-thumb="${index}">載入縮圖…</span>`, 'photo-lightbox',
            { value: index, tone: 'photo-hit', attributes: `aria-label="查看原圖 ${escape(caption || name)}"` })}
            ${caption ? '<figcaption>' + escape(caption) + '</figcaption>' : ''}</figure>`;
        }).join('')}</div>${button('重試縮圖', 'thumb-retry', { tone: 'small', attributes: 'hidden' })}</div>` :
          record.photos.length ? `<div class="photo-grid">${record.photos.map((caption, i) =>
    button(photo(caption), 'photo-lightbox', { value: i, tone: 'photo-hit', attributes: `aria-label="放大 ${escape(caption)}"` })).join('')}</div>` : '<p class="muted">無照片</p>'}
      </section>
    </div>
    <footer class="detail-actions actions">${link(url('/l/new', { edit: record.id }), '編輯（預覽）', 'button primary', 'data-write')}
        ${link(url('/l/new', { copy: record.id }), '複製為新紀錄', 'button', 'data-write')}
        ${button('刪除到回收桶（預覽）', 'record-trash', { value: record.id, write: true, tone: 'danger-outline' })}</footer>
    </aside>`;
}

function recordsPage(ctx) {
  const items = sortedRecords(ctx);
  const open = ctx.records.find(item => item.id === Number(ctx.params.get('open')));
  return `<div id="record-header">${heading('紀錄', '', link('#/l/new', icon('plus') + '新增紀錄',
    'button primary desktop-only', 'data-write'))}</div>
    <div class="record-layout ${open ? 'has-detail' : ''}">
      <div class="record-list-column stack">${filters(ctx)}<section class="panel" id="record-results">${recordResults(ctx, items)}</section></div>
      ${open ? recordDetail(ctx, open) : ''}
    </div>`;
}

function severityHint(minutes) {
  const text = String(minutes ?? '').trim();
  const value = Number(text);
  return /^\d+$/.test(text) && Number.isSafeInteger(value) && value > 0 ? severities[[10, 15, 20, Infinity].findIndex(high => value <= high)] : '';
}

function formPhotos(ctx) {
  if (liveRoute(ctx)) return uploadedPhotoFields(ctx);
  return ctx.photos.length ? `<div class="photo-grid form-photos">${ctx.photos.map((item, index) =>
    `<div class="form-photo">${photo(item.state === 'existing' ? '既有照片 · 預覽' : '已上傳 · 預覽')}
      ${input('圖片說明 ' + (index + 1), 'caption-' + index, item.caption)}
      ${button('移除照片', 'photo-remove', { value: index, tone: 'small', write: true })}</div>`).join('')}</div>` :
    '<p class="muted">尚未加入照片。</p>';
}

function dateField(ctx, record) {
  const connected = liveRoute(ctx);
  const locked = hasNewPhotos(connected ? ctx.uploads : ctx.photos);
  const date = record.date || (connected ? ctx.day : sampleDay);
  return `<details class="date-disclosure" ${ctx.dateDisclosure ? 'open' : ''} id="date-disclosure">
    <summary><span id="date-summary">${escape(fullDate(date))}${record.time ? ' · ' + escape(record.time) : ''}</span>
      <span id="date-lock" class="muted" ${locked ? '' : 'hidden'}>${icon('lock')}照片已鎖定日期</span></summary>
    <div class="form-grid">
      ${input('日期', 'date', date, 'date', locked ? 'readonly required' : 'required')}
      ${input('時間', 'time', record.time, 'time', 'required')}
    </div>
  </details>`;
}

function mapping(ctx, name) {
  const map = ctx.equipmentMap ?? {};
  const [code, material] = Object.hasOwn(map, name) ? map[name] : [];
  if (!code && !material) return '';
  return `<div class="mapping-values">
    ${code ? '<span>品號 ' + escape(code) + '</span>' : ''}
    ${material ? '<span>原料 ' + escape(material) + '</span>' : ''}
    </div><p class="form-hint">依設備對照設定自動帶入。</p>`;
}

function recordForm(ctx) {
  const connected = liveRoute(ctx);
  const edit = ctx.previewEdit ?? ctx.records.find(record => record.id === Number(ctx.params.get('edit')));
  const copy = ctx.records.find(record => record.id === Number(ctx.params.get('copy')));
  const starting = newRecordValues();
  const record = edit ?? (copy ? applyRecordCopy(starting, copy) : starting);
  const title = edit ? '編輯紀錄' : '新增紀錄';
  const suggestion = severityHint(record.minutes);
  const back = edit ? url(recordsPath, { open: edit.id }) : '#/l/records';
  const equipmentField = field('設備', `<input name="equipment" list="equipment-options" value="${escape(record.equipment)}" required>
    <datalist id="equipment-options">${options(choices(ctx, 'equipment'), record.equipment)}</datalist>`);
  const categoryField = field('問題分類', `<input name="category" list="category-options" value="${escape(record.category)}">
    <datalist id="category-options">${options(choices(ctx, 'category'), record.category)}</datalist>`);
  const mappingFields = edit ? `<div class="form-grid">${input('品號', 'productCode', record.productCode)}
    ${input('原料類別', 'materialCategory', record.materialCategory)}</div>`
    : `<div id="mapping-preview">${mapping(ctx, record.equipment)}</div>`;
  return `${heading(title, copy && !edit ? '複製自紀錄 #' + copy.id : '')}
    ${copy && !edit ? `<p class="notice">請確認日期、時間、班別與設備。${copy.cause ? '請確認沿用的根本原因是否適用。' : ''}</p>` : ''}
    ${ctx.offline ? '<div class="notice" role="status">表單草稿已保存 · 示意</div>' : ''}
    <form class="stack" data-form="record" data-dirty-form>
      <fieldset class="stack bare" data-write><legend class="sr-only">${title}欄位</legend>
        ${panel('基本資料', `<div class="form-body">${dateField(ctx, record)}
          <div class="form-grid">${field('班別', `<select name="shift">${['早', '中', '晚'].map(shift =>
    `<option value="${shift}" ${shift === record.shift ? 'selected' : ''}>${shift}班</option>`).join('')}</select>`)}
          ${equipmentField}</div>
          ${mappingFields}</div>`, edit ? '' : button('從過去紀錄帶入', 'past-records', { tone: 'small', write: true }))}
        ${panel('異常內容', `<div class="form-body">${categoryField}
          <p class="form-hint" id="category-hint" ${record.category ? 'hidden' : ''}>沒填會存成「其他」</p>
          ${textarea('問題描述', 'problem', record.problem, 'required placeholder="描述發生的狀況"')}
          <div class="form-grid">${input('耗時（分鐘）', 'minutes', record.minutes, 'number', 'min="1" step="1" inputmode="numeric" required')}
          ${field('嚴重度', `<select name="severity">${options(severities, record.severity || '輕微')}</select>`)}</div>
          <p class="form-hint" id="severity-hint">${suggestion ? `依耗時建議為「${suggestion}」，可自行調整。` : '輸入耗時後顯示嚴重度建議。'}</p>
        </div>`)}
        ${panel('處理情形', `<div class="form-body">${textarea('處理', 'handling', record.handling)}
          ${textarea('根本原因（選填）', 'cause', record.cause)}
          ${field('處理狀態', `<select name="status">${options(statuses, record.status || '待處理')}</select>`)}</div>`)}
        ${panel('照片', `<div class="form-body">
          <p class="muted">${connected ? '選擇或拍攝後立即壓縮上傳，照片會鎖定日期。' : '選檔可預覽本次新增的照片。本次新增照片時會鎖定日期。'}</p>
          <div id="form-photos">${formPhotos(ctx)}</div>
          ${connected ? photoPickers() : field('選擇照片', '<input type="file" name="photos" accept="image/*" multiple>')}
        </div>`)}
        <div class="actions end">${link(back, '取消', 'button')}${connected ? button('清除', 'live-clear', { write: true }) : ''}<button type="submit" class="button primary">${edit ? '儲存修改' : '儲存紀錄'}</button></div>
      </fieldset>
      ${ctx.offline ? link(back, '返回紀錄', 'button') : ''}
    </form>`;
}

function monthOf(ctx) {
  const month = ctx.params.get('month') || '';
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month > '1900-01' && month < '2100-12' ? month : sampleDay.slice(0, 7);
}

function calendarPage(ctx) {
  const month = monthOf(ctx);
  const first = asDate(month + '-01');
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12);
  const start = (first.getDay() + 6) % 7;
  const counts = new Map();
  for (const item of ctx.records) counts.set(item.date, (counts.get(item.date) || 0) + 1);
  const days = Array.from({ length: last.getDate() }, (_, i) => {
    const day = dateKey(new Date(first.getFullYear(), first.getMonth(), i + 1, 12));
    const count = counts.get(day) || 0;
    return link(url(recordsPath, { from: day, to: day }), `<b>${i + 1}</b><small>${count ? count + ' 筆' : '—'}</small>`,
      'calendar-day heat-' + Math.min(4, count), `aria-label="${fullDate(day)} ${weekday(day)}，${count} 筆"`);
  });
  const move = amount => dateKey(new Date(first.getFullYear(), first.getMonth() + amount, 1, 12)).slice(0, 7);
  const title = first.getFullYear() + ' 年 ' + (first.getMonth() + 1) + ' 月';
  return `${heading('日曆')}<section class="panel calendar-panel">
    <header class="panel-head"><h2>${title}</h2><div class="segments">
      ${link(url('/l/calendar', { month: move(-1) }), '上個月', 'button small')}
      ${link(url('/l/calendar', { month: move(1) }), '下個月', 'button small')}</div></header>
    <div class="calendar-body">
      <div class="calendar-grid">${[...'一二三四五六日'].map(day => `<span class="calendar-weekday">${day}</span>`).join('')}
      ${'<span aria-hidden="true"></span>'.repeat(start)}${days.join('')}</div>
      <div class="legend heat-legend" aria-label="熱度圖例">${['0', '1', '2', '3', '4+'].map((label, i) =>
    `<span class="badge heat-${i}">${label} 筆</span>`).join('')}</div>
    </div></section>`;
}

function printPage(ctx) {
  const scope = getScope(ctx.params);
  const items = scoped(ctx, scope);
  const cover = items.find(item => item.photos.length) || items[0];
  const controls = ctx.standalone ? '' : `<section class="panel control-body report-controls">
      ${scopeButtons(ctx)}<div class="actions">${button(icon('print') + '列印／另存 PDF', 'print')}
        ${link(url('/l/print', { range: scope, view: 'print' }), '開新視窗', 'button', 'target="_blank" rel="noopener"')}</div>
    </section>`;
  return `${heading('列印報表')}${controls}
    <article class="report-paper press panel">
      <header><h2>設備紀錄表</h2><p>${scope} · ${items.length} 筆</p></header>
      <div class="press-columns"><section><h3>紀錄明細</h3>${cover ? `<h4>${escape(cover.problem)}</h4>
        <p>${fullDate(cover.date)} · ${escape(cover.equipment)} · ${escape(cover.severity)}</p>
        <p>${escape(cover.handling || '—')}</p>` : '<p>這段期間沒有紀錄。</p>'}</section>
      <section><h3>設備</h3><table class="report-table"><thead><tr><th scope="col">設備</th><th scope="col">筆數</th></tr></thead>
        <tbody>${ranked(items, equipment, 'equipment').map(([name, count]) => `<tr><td>${escape(name)}</td><td>${count}</td></tr>`).join('')}</tbody></table></section></div>
      <section><h3>現場照片</h3><div class="photo-grid">${items.flatMap(item => item.photos).map(photo).join('')}</div></section>
    </article>`;
}

function equipmentRows(rows) {
  return rows.length ? rows.map(([name, code, material], index) => `<div class="equipment-row" data-equipment-row="${index}"
    role="group" aria-label="第 ${index + 1} 列">
      ${input('設備代號', 'equipment', name, 'text', 'placeholder="例：F3"')}
      ${input('品號', 'code', code)}${input('原料類別', 'material', material)}
      ${button(icon('close'), 'equipment-remove', { value: index, tone: 'icon-button', write: true,
    attributes: `aria-label="刪除第 ${index + 1} 列"` })}
    </div>`).join('') : '<p class="muted">目前沒有任何一列。按「新增一列」開始設定。</p>';
}

function equipmentPage(ctx) {
  return `${heading('設備對照')}<form class="panel stack" data-form="equipment" data-dirty-form>
    <fieldset class="form-body bare" data-write><legend class="sr-only">設備與品號、原料類別</legend>
      <div class="stack" id="equipment-rows">${equipmentRows(ctx.equipmentDraft ?? ctx.previewEquipmentMap)}</div>
      <div class="actions spread">${button(icon('plus') + '新增一列', 'equipment-add', { write: true })}
        <div class="actions">${link('#/l/dashboard', '取消', 'button')}<button type="submit" class="button primary">儲存設備對照</button></div>
      </div>
    </fieldset></form>`;
}

function readEquipmentDraft(container) {
  return Array.from(container.querySelectorAll('[data-equipment-row]'), row =>
    ['equipment', 'code', 'material'].map(name => row.querySelector(`[name="${name}"]`).value));
}

function trashPage(ctx) {
  return `${heading('回收桶')}<section class="panel">
    <header class="panel-head"><h2>已刪除紀錄</h2>${badge(ctx.trash.length + ' 筆', 'accent')}</header>
    <div class="row-list">${ctx.trash.length ? ctx.trash.map(item => `<article class="trash-row"><div>
      <span class="muted">${fullDate(item.date)} · ${escape(item.equipment)} · ${item.photos.length} 張照片</span>
      <h3>${escape(item.problem)}</h3></div><div class="actions">
      ${button('復原', 'trash-restore', { value: item.id, write: true })}
      ${button('永久刪除', 'trash-confirm', { value: item.id, write: true, tone: 'danger-outline' })}
    </div></article>`).join('') : empty('回收桶是空的。')}</div></section>`;
}

export const lineViews = { '/l/dashboard': dashboard, '/l/records': recordsPage, '/l/new': recordForm, '/l/calendar': calendarPage,
  '/l/print': printPage, '/l/equipment': equipmentPage, '/l/trash': trashPage };

function commonProblems(records) {
  const groups = new Map();
  for (const record of records) {
    const key = JSON.stringify([record.category, record.problem]);
    const group = groups.get(key);
    if (!group) groups.set(key, { record, count: 1 });
    else {
      group.count++;
      if (recordDate(record) > recordDate(group.record)) group.record = record;
    }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || recordDate(b.record).localeCompare(recordDate(a.record)))
    .map(group => group.record);
}

function pastList(ctx, mode) {
  const items = mode === '常見問題' ? (liveRoute(ctx) ? commonProblems(ctx.records) : ctx.records.filter(item => item.repeats > 1)) :
    [...ctx.records].sort((a, b) => recordDate(b).localeCompare(recordDate(a))).slice(0, 5);
  return `<div class="segments" role="group" aria-label="帶入來源">${['最近紀錄', '常見問題'].map(label =>
    button(label, 'past-mode', { value: label, attributes: pressed(label === mode) })).join('')}</div>
    <div class="row-list">${items.length ? items.map(item => button(
    `<span class="muted">${shortDate(item.date)} · ${escape(item.equipment)} · ${escape(item.category)}</span><strong>${escape(item.problem)}</strong>`,
    'past-use', { value: item.id, tone: 'row-hit log-row', write: true })).join('') : empty('沒有可帶入的紀錄。')}</div>`;
}

function renderPhotoFields(ctx, form) {
  document.querySelector('#form-photos').innerHTML = formPhotos(ctx);
  const locked = hasNewPhotos(ctx.photos);
  form.elements.date.readOnly = locked;
  document.querySelector('#date-lock').hidden = !locked;
  ctx.setReadOnly();
}

function showHint(form, autoSelect) {
  const suggestion = severityHint(form.elements.minutes.value);
  document.querySelector('#severity-hint').textContent = suggestion
    ? `依耗時建議為「${suggestion}」，可自行調整。` : '輸入耗時後顯示嚴重度建議。';
  if (suggestion && autoSelect) form.elements.severity.value = suggestion;
}

export function lineAction(ctx, action, value) {
  const current = () => ctx.records.find(item => item.id === Number(ctx.params.get('open')));
  const form = () => document.querySelector('[data-form="record"]');
  switch (action) {
    case 'detail-close':
      ctx.closeDetail();
      break;
    case 'detail-status':
      if (liveRoute(ctx)) {
        const record = current();
        if (record.status === value) break;
        void ctx.live.write({ action: 'setRecordStatus', id: record.id, status: value, baseUpdatedAt: record.updatedAt ?? null },
          (snapshot, result) => Object.assign(snapshot.production.records.find(item => item.id === record.id),
            { status: value, updatedAt: result.updatedAt }),
          () => {
            ctx.render({ focus: '[data-action="detail-status"][aria-pressed="true"]' });
            ctx.toast('已更新處理狀態');
          });
        break;
      }
      current().status = value;
      ctx.render({ focus: '[data-action="detail-status"][aria-pressed="true"]' });
      break;
    case 'photo-lightbox': {
      if (liveRoute(ctx)) {
        ctx.modal('原圖', '<div class="lightbox" id="live-original"></div>');
        void openOriginal(ctx, Number(value), document.querySelector('#live-original'));
        break;
      }
      const caption = current().photos[Number(value)];
      ctx.modal('照片', '<div class="lightbox">' + photo(caption) + '</div>');
      break;
    }
    case 'original-retry':
      void openOriginal(ctx, Number(value), document.querySelector('#live-original'));
      break;
    case 'thumb-retry': {
      const gallery = document.querySelector('#live-gallery');
      gallery.querySelector('[data-action="thumb-retry"]').hidden = true;
      void loadThumbnails(ctx, gallery);
      break;
    }
    case 'record-trash': {
      if (liveRoute(ctx)) {
        ctx.toast('此操作為預覽，資料不會儲存');
        break;
      }
      const item = current();
      const index = ctx.records.indexOf(item);
      ctx.records.splice(index, 1);
      ctx.trash.unshift(item);
      ctx.closeDetail();
      ctx.toast('已移到回收桶', '復原', () => {
        ctx.trash.splice(ctx.trash.indexOf(item), 1);
        ctx.records.splice(index, 0, item);
        ctx.render();
        ctx.toast('已復原紀錄');
      });
      break;
    }
    case 'past-records':
      ctx.modal('從過去紀錄帶入', `<div id="past-list" class="control-body">${pastList(ctx, '最近紀錄')}</div>`);
      break;
    case 'past-mode':
      document.querySelector('#past-list').innerHTML = pastList(ctx, value);
      document.querySelector('#past-list [aria-pressed="true"]').focus();
      break;
    case 'past-use': {
      const item = ctx.records.find(record => record.id === Number(value));
      const formNode = form();
      const fields = formNode.elements;
      const current = Object.fromEntries(new FormData(formNode));
      const values = applyRecordCopy(current, item, hasNewPhotos(liveRoute(ctx) ? ctx.uploads : ctx.photos));
      for (const [key, value] of Object.entries(values)) {
        if (fields[key]) fields[key].value = value;
      }
      lineInput(ctx, fields.date, 'change');
      lineInput(ctx, fields.equipment, 'input');
      document.querySelector('#category-hint').hidden = Boolean(item.category);
      showHint(form(), false);
      ctx.dirty = true;
      ctx.closeModal();
      ctx.toast(item.cause ? '已帶入。請確認沿用的根本原因是否適用。' : '已帶入。請確認日期、時間、班別與設備。');
      break;
    }
    case 'live-clear': {
      if (!ctx.live.canWrite() || !window.confirm('確定清除表單和本次上傳的照片？')) break;
      const previous = ctx.uploads;
      ctx.uploads = [];
      discardPhotos(ctx, previous);
      ctx.dirty = false;
      ctx.dateDisclosure = false;
      if (ctx.params.has('copy')) ctx.go('#/l/new', { replace: true });
      else ctx.render({ resetForm: true });
      break;
    }
    case 'live-photo-retry': {
      const date = form().elements.date;
      if (date.reportValidity()) void retryPhoto(ctx, ctx.uploads[Number(value)], date.value);
      break;
    }
    case 'photo-remove':
      if (liveRoute(ctx)) {
        discardPhotos(ctx, ctx.uploads.splice(Number(value), 1));
        updateUploadFields(ctx);
        form().elements.photos.focus();
        break;
      }
      ctx.photos.splice(Number(value), 1);
      ctx.dirty = true;
      renderPhotoFields(ctx, form());
      form().elements.photos.focus();
      break;
    case 'equipment-add':
    case 'equipment-remove': {
      const container = document.querySelector('#equipment-rows');
      const rows = readEquipmentDraft(container);
      const add = action === 'equipment-add';
      if (add) rows.push(['', '', '']);
      else rows.splice(Number(value), 1);
      ctx.equipmentDraft = rows;
      ctx.dirty = true;
      container.innerHTML = equipmentRows(rows);
      const index = add ? rows.length - 1 : Math.min(Number(value), rows.length - 1);
      (container.querySelector(`[data-equipment-row="${index}"] input`) ??
        document.querySelector('[data-action="equipment-add"]')).focus();
      break;
    }
    case 'trash-restore': {
      const index = ctx.trash.findIndex(item => item.id === Number(value));
      ctx.records.push(...ctx.trash.splice(index, 1));
      ctx.render();
      ctx.toast('已復原紀錄');
      break;
    }
    case 'trash-confirm': {
      const item = ctx.trash.find(record => record.id === Number(value));
      ctx.modal('永久刪除紀錄？', `<div class="control-body"><p>這筆紀錄與附帶的 ${item.photos.length} 張照片會一起永久刪除。</p>
        <div class="actions end">${button('取消', 'modal-close')}${button('永久刪除', 'trash-delete', { value, write: true, tone: 'danger-outline' })}</div></div>`);
      break;
    }
    case 'trash-delete':
      ctx.trash.splice(ctx.trash.findIndex(item => item.id === Number(value)), 1);
      ctx.closeModal();
      ctx.render();
      ctx.toast('已示意永久刪除紀錄與照片');
      break;
    default:
      return false;
  }
  return true;
}

export function lineInput(ctx, target, kind) {
  if (target.matches('[data-line-filter]') && (target.type === 'search' ? kind === 'input' : kind === 'change')) {
    const p = listParams(ctx);
    if (target.value) p.set(target.name, target.value);
    else p.delete(target.name);
    p.delete('open');
    if (target.type === 'search') {
      ctx.go(url(recordsPath, p), { replace: true, redraw: false });
      const detail = document.querySelector('#record-detail');
      if (detail) {
        for (const image of detail.querySelectorAll('[data-photo-url]')) URL.revokeObjectURL(image.src);
        detail.remove();
        document.querySelector('.record-layout').classList.remove('has-detail');
      }
      const replacement = document.createElement('template');
      replacement.innerHTML = filters(ctx);
      document.querySelector('#record-facets').replaceWith(replacement.content.querySelector('#record-facets'));
      document.querySelector('#record-results').innerHTML = recordResults(ctx);
      ctx.setReadOnly();
    } else ctx.go(url(recordsPath, p));
  }
  const form = target.form;
  if (form?.dataset.form === 'equipment') {
    ctx.equipmentDraft = readEquipmentDraft(form);
    return;
  }
  if (form?.dataset.form !== 'record') return;
  const name = target.name;
  if (kind === 'input' && name === 'minutes') showHint(form, true);
  if ((kind === 'input' || kind === 'change') && name === 'equipment') {
    const preview = form.querySelector('#mapping-preview');
    if (preview) preview.innerHTML = mapping(ctx, target.value.trim());
  }
  if (kind === 'change' && name === 'category') document.querySelector('#category-hint').hidden = Boolean(target.value);
  if (kind === 'change' && ['date', 'time'].includes(name)) {
    const date = form.elements.date.value;
    const time = form.elements.time.value;
    document.querySelector('#date-summary').textContent = fullDate(date) + (time ? ' · ' + time : '');
  }
  if (kind === 'input' && name.startsWith('caption-')) {
    const index = Number(name.slice(8));
    if (liveRoute(ctx)) ctx.uploads[index].caption = target.value;
    else ctx.photos[index].caption = target.value;
  }
  if (liveRoute(ctx) && kind === 'change' && ['photos', 'camera'].includes(name)) {
    const files = Array.from(target.files);
    target.value = '';
    void pickPhotos(ctx, form, files);
    return;
  }
  if (kind === 'change' && name === 'photos' && target.files.length) {
    ctx.photos.push(...Array.from(target.files, () => ({ state: 'ready', caption: '' })));
    target.value = '';
    renderPhotoFields(ctx, form);
  }
}

export function lineSubmit(ctx, form) {
  switch (form.dataset.form) {
    case 'cause': {
      const cause = new FormData(form).get('cause').trim();
      if (!cause) return true;
      if (liveRoute(ctx)) {
        ctx.toast('此操作為預覽，資料不會儲存');
        return true;
      }
      ctx.records.find(item => item.id === Number(ctx.params.get('open'))).cause = cause;
      ctx.render({ focus: '#record-detail' });
      ctx.toast('已示意儲存根本原因');
      return true;
    }
    case 'record': {
      if (liveRoute(ctx)) {
        if (ctx.uploads.some(photo => photo.state !== 'ready')) return true;
        const values = Object.fromEntries(new FormData(form));
        const { date, shift, time, severity, status } = values;
        if (ctx.uploads.some(photo => photo.date !== date)) {
          ctx.toast('照片日期與紀錄日期不同，請移除後重新上傳。');
          return true;
        }
        const equipment = values.equipment.trim();
        const [productCode, materialCategory] = Object.hasOwn(ctx.equipmentMap, equipment) ? ctx.equipmentMap[equipment] : [];
        const record = { date, shift, time, severity, status, equipment, category: values.category, problem: values.problem,
          duration: values.minutes, action: values.handling, rootCause: values.cause, productCode: productCode ?? null,
          materialCategory: materialCategory ?? null, photos: ctx.uploads.map(item => item.name),
          photoCaptions: Object.fromEntries(ctx.uploads.map(item => [item.name, item.caption])),
        };
        void ctx.live.write({ action: 'addRecord', record }, (snapshot, result) => {
          if (snapshot.production.records.some(item => item.id === result.id)) return;
          snapshot.production.records.push({ ...record, id: result.id, duration: Number(record.duration),
            category: record.category.trim() || '其他', problem: record.problem.trim(), action: record.action.trim(),
            rootCause: record.rootCause.trim() || null, updatedAt: result.updatedAt });
        }, result => {
          ctx.live.forgetUploads(ctx.uploads.map(item => item.requestId));
          for (const item of ctx.uploads) if (item.url) URL.revokeObjectURL(item.url);
          ctx.uploads = [];
          ctx.dirty = false;
          ctx.go(url(recordsPath, { open: result.id }), { replace: true });
          ctx.toast('已儲存紀錄');
        });
        return true;
      }
      const id = ctx.params.get('edit');
      ctx.dirty = false;
      if (id) ctx.toast('已示意儲存修改');
      else ctx.toast('新增成功 · 示意', '查看', () =>
        ctx.go(url(recordsPath, { open: ctx.records.some(record => record.id === 12) ? 12 : ctx.records[0]?.id || '' })));
      return true;
    }
    case 'equipment':
      ctx.previewEquipmentMap = readEquipmentDraft(form).map(row => row.map(value => value.trim())).filter(([name]) => name);
      ctx.equipmentDraft = null;
      ctx.dirty = false;
      ctx.render();
      ctx.toast('已更新預覽中的設備對照');
      return true;
    default:
      return false;
  }
}

