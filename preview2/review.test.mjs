import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { routeTable } from './app.mjs';
import { personalData, lineRecords } from './data.mjs';
import { applyRecordCopy, datePresets, formatEditedAt, hasNewPhotos, newRecordValues, recordNeighbours,
  sortRecordsByDate } from './line-rules.mjs';
import { isTodoOpen, todoStatusCounts } from './personal-rules.mjs';
import { personalAction } from './personal.mjs';
import { buildReport, reportBounds, reportKind } from './personal-report.mjs';

const day = '2026-12-11';
const ctxFor = (path, query = '') => ({
  ...personalData(day), path, day, params: new URLSearchParams(query), uploads: [], photos: [],
  records: lineRecords, filterOpen: new Set(), equipmentMap: {}, previewEquipmentMap: [],
  extraProjects: [], quickProject: '', notice: () => '',
});

test('只有本次上傳中或已上傳的照片鎖日期，空表單、既有或失敗的照片不鎖', () => {
  const form = routeTable['/l/new'];
  const ctx = ctxFor('/l/new');
  const date = /type="date" name="date"[^>]* readonly/;
  assert.equal(hasNewPhotos([]), false);
  assert.equal(hasNewPhotos([{ state: 'existing' }, { state: 'failed' }]), false);
  assert.equal(hasNewPhotos([{ state: 'failed' }, { state: 'pending' }]), true);
  assert.match(form(ctx), /尚未加入照片/);
  assert.doesNotMatch(form(ctx), date);
  assert.doesNotMatch(form({ ...ctx, uploads: [{ state: 'failed' }] }), date);
  assert.match(form({ ...ctx, uploads: [{ state: 'pending' }] }), date);
  assert.match(form({ ...ctx, uploads: [{ state: 'ready' }] }), date);
  const edit = { ...ctx, params: new URLSearchParams('edit=12'), photos: [{ state: 'existing', caption: '範例' }] };
  assert.doesNotMatch(form(edit), date);
  assert.match(form({ ...edit, photos: [...edit.photos, { state: 'ready' }] }), date);
});

test('待辦只能把未結束項目標成完成，已完成或取消的項目沒有勾選操作', () => {
  const calls = [];
  const ctx = { ...ctxFor('/p/today'), live: { write: fields => calls.push(fields) } };
  const table = routeTable['/p/todos'](ctxFor('/p/todos', 'view=全部'));
  assert.match(table, /data-todo-check="1"/);
  assert.doesNotMatch(table, /data-todo-check="[56]"/);
  assert.match(table, /已完成/);
  assert.match(table, /已取消/);
  assert.equal(isTodoOpen(ctx.todos[4]), false);
  personalAction(ctx, 'todo-complete', 5);
  personalAction(ctx, 'todo-complete', 6);
  personalAction(ctx, 'todo-complete', 1);
  assert.deepEqual(calls, [{ action: 'setTodoStatus', id: 1, status: '完成', baseUpdatedAt: null }]);
});

test('今天頁依序顯示記一筆、紀錄、待辦，狀態摘要含逾期且省略零件狀態', () => {
  const ctx = ctxFor('/p/today');
  const todos = ctx.todos.filter(item => item.status !== '等待中');
  assert.deepEqual(todoStatusCounts(todos, day), [['逾期', 2], ['進行中', 1], ['未開始', 2]]);
  assert.deepEqual(todoStatusCounts(todos.filter(item => !isTodoOpen(item)), day), []);
  const html = routeTable['/p/today']({ ...ctx, todos });
  assert.ok(html.indexOf('快速記一筆') < html.indexOf('今天的紀錄'));
  assert.ok(html.indexOf('今天的紀錄') < html.indexOf('未完成待辦'));
  assert.match(html, /逾期 2/);
  assert.doesNotMatch(html, /等待中 0/);
});

test('詳情前後筆使用完整有效紀錄，由舊到新，同日時以 ID 排序', () => {
  const records = [
    { id: 7, date: day, time: '10:00' }, { id: 4, date: day, time: '09:00' },
    { id: 2, date: day, time: '09:00', deleted: true }, { id: 1, date: day, time: '09:00' },
    { id: 9, date: '2026-12-10', time: '10:00' },
  ];
  const adjacent = recordNeighbours(records, 4);
  assert.deepEqual([adjacent.previous.id, adjacent.next.id, adjacent.index, adjacent.total], [1, 7, 2, 4]);
  assert.deepEqual(sortRecordsByDate(records, true).map(record => record.id), [7, 4, 2, 1, 9]);
  const html = routeTable['/l/records'](ctxFor('/l/records', 'open=12&status=已解決&dir=asc&sort=equipment&cause=missing&photos=yes'));
  assert.match(html, /12 \/ 13/);
  assert.equal((html.match(/data-detail-step/g) ?? []).length, 2);
  assert.equal((html.match(/sort-link/g) ?? []).length, 1);
  assert.doesNotMatch(html, /sort=equipment|cause=missing|photos=yes/);
});

test('日期快捷提供舊版六組，已編輯時間用本地月／日與時分', () => {
  assert.deepEqual(datePresets(day).map(({ label, from, to }) => [label, from, to]), [
    ['今天', day, day], ['本週', '2026-12-07', day], ['近 7 天', '2026-12-05', day],
    ['本月', '2026-12-01', day], ['近 30 天', '2026-11-12', day], ['全部', '', ''],
  ]);
  assert.equal(formatEditedAt(new Date(2026, 11, 11, 8, 28, 53, 261).toISOString()), '12/11 08:28');
});

test('複製只帶指定欄位，清空設備和對照，有本次上傳時保留日期、時間、班別', () => {
  const now = new Date(2026, 11, 11, 9, 5);
  const defaults = newRecordValues(now);
  const current = { ...defaults, date: '2026-12-09', time: '17:00', shift: '中', photos: ['current.jpg'] };
  const source = { ...lineRecords[0], status: '已解決', equipment: 'F3' };
  const unlocked = applyRecordCopy(current, source, false, now);
  const locked = applyRecordCopy(current, source, true, now);
  assert.equal(defaults.severity, '輕微');
  assert.deepEqual([unlocked.date, unlocked.time, unlocked.shift], [day, '09:05', '早']);
  assert.deepEqual([locked.date, locked.time, locked.shift], [current.date, current.time, current.shift]);
  assert.deepEqual([unlocked.equipment, unlocked.status, unlocked.productCode, unlocked.materialCategory], ['', '待處理', '', '']);
  assert.equal(unlocked.cause, source.cause);
  assert.equal(Object.hasOwn(unlocked, 'photos'), false);
});

test('個人報表依期間內完成或期末未完成待辦決定版面，本月涵蓋整月', () => {
  const ctx = ctxFor('/p/report');
  assert.deepEqual(reportBounds('2024-02-10', '本月'), ['2024-02-01', '2024-02-29']);
  assert.equal(reportKind('2024-02-01', '2024-02-29'), '月報');
  assert.equal(reportKind('2026-12-07', '2026-12-13'), '週報');
  assert.equal(reportKind('2026-12-07', '2026-12-11'), '報告');
  assert.equal(buildReport(ctx, '2026-11-01', '2026-11-30').usesTodos, false);
  assert.equal(buildReport(ctx, '2026-12-01', '2026-12-31').usesTodos, true);
  const simple = routeTable['/p/report']({ ...ctx, todos: [] });
  assert.match(simple, /各工作項目投入/);
  assert.doesNotMatch(simple, /工作項目進度總覽|待辦狀態以產出當下為準/);
});

test('產線青綠在淺色與深色的底色、按鈕文字均達 4.5:1', () => {
  const css = readFileSync(new URL('./app.css', import.meta.url), 'utf8');
  const get = name => [...css.matchAll(new RegExp('--' + name + ': (#(?:[a-f0-9]{6}|[a-f0-9]{3})(?=;))', 'g'))].map(match => match[1]);
  function lightness(color) {
    const hex = color.length === 4 ? [...color.slice(1)].map(c => c.repeat(2)).join('') : color.slice(1);
    return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const value = parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255;
      return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    }, 0);
  }
  const contrast = (a, b) => (Math.max(lightness(a), lightness(b)) + 0.05) /
    (Math.min(lightness(a), lightness(b)) + 0.05);
  for (const index of [0, 1]) {
    for (const name of ['l-bg', 'l-on', 'surface', 'page']) {
      assert.ok(contrast(get('l')[index], get(name)[index]) >= 4.5, name + ', theme ' + index);
    }
  }
});
