import { asDate, projects, shiftDay, todoStatuses } from './data.mjs';
import { badge, button, empty, escape, field, fullDate, heading, icon, input, link, panel, period,
  readPref, segments, select, shortDate, textarea, url, weekday, writePref } from './ui.mjs';

const closed = item => ['完成', '取消'].includes(item.status);
export const overdueCount = ctx => ctx.todos.filter(item => !closed(item) && item.due && item.due < ctx.day).length;
const tone = status => ({ '進行中': 'accent', '等待中': 'warning', '完成': 'quiet', '取消': 'quiet' })[status] ?? '';
const taskViews = ['未完成', '已結束', '全部'];
const reportRanges = ['今天', '本週', '上週', '本月', '自訂'];
const reportNames = { '今天': '日報', '本週': '週報', '上週': '週報', '本月': '月報', '自訂': '報表' };
const projectNames = ctx => [...new Set([...(ctx.projects ?? projects), ...ctx.extraProjects, ...ctx.logs.map(item => item.project), ...ctx.todos.map(item => item.project)])];
const pressed = value => 'role="button" aria-pressed="' + value + '"';

function dueLabel(item, today) {
  if (!item.due) return '';
  const date = item.due.slice(5).replace('-', '/');
  if (closed(item)) return date;
  const utc = value => Date.parse(value + 'T00:00:00Z');
  const days = (utc(item.due) - utc(today)) / 86400000;
  if (days < 0) return `逾期 ${-days} 天 · ${date}`;
  return days === 0 ? '今天到期' : `${date} · 剩 ${days} 天`;
}

function taskRow(ctx, item, quick) {
  const late = !closed(item) && item.due && item.due < ctx.day;
  const mark = field('<span class="sr-only">' + (item.status === '完成' ? '取消完成 ' : '勾完成 ') + escape(item.title) + '</span>',
    `<input type="checkbox" data-todo-check="${item.id}" data-write ${item.status === '完成' ? 'checked' : ''}>`, 'task-check');
  const details = `<span class="row-meta">${badge(item.project, 'accent')}${badge(item.status, tone(item.status))}</span>
    <strong class="task-title">${escape(item.title)}</strong>
    ${item.due ? `<span class="due ${late ? 'late' : ''}">${dueLabel(item, ctx.day)}</span>` : ''}
    ${item.note ? `<span class="muted">${escape(item.note)}</span>` : ''}
    ${item.completed ? `<span class="muted">完成日 ${fullDate(item.completed)}</span>` : ''}`;
  return `<article class="task-row ${late ? 'is-late' : ''} ${item.status === '等待中' ? 'is-waiting' : ''}
    ${closed(item) ? 'is-closed' : ''} ${item.status === '取消' ? 'cancelled' : ''}">
    ${mark}${button(details, 'todo-edit', { value: item.id, tone: 'row-hit', attributes: `aria-label="編輯待辦 ${escape(item.title)}"` })}
    ${quick ? button('記一筆', 'todo-to-log', { value: item.id, tone: 'small', write: true }) : ''}
  </article>`;
}

function logRows(items) {
  return items.length ? items.map(item => button(`
    <span class="row-meta"><span class="tabular muted">${period(item.start, item.end)}</span>${badge(item.project, 'accent')}</span>
    <strong>${escape(item.title)}</strong>${item.note ? `<span class="muted">${escape(item.note)}</span>` : ''}`,
  'log-edit', { value: item.id, tone: 'log-row row-hit', attributes: `aria-label="編輯日誌 ${escape(item.title)}"` })).join('') : empty('沒有符合條件的日誌。');
}

function quickForm(ctx) {
  const list = projectNames(ctx);
  return `<form data-form="quick" class="form-body">
    <fieldset data-write class="form-body bare">
      <legend class="sr-only">快速記一筆</legend>
      <div class="field"><span id="project-label">專案</span><div id="quick-projects" class="segments" role="group" aria-labelledby="project-label">
        ${list.map(project => button(escape(project), 'quick-project', {
    value: project, attributes: pressed(project === ctx.quickProject),
  })).join('')}${button(icon('plus') + '新專案', 'project-new', { tone: 'dashed' })}</div></div>
      <input type="hidden" name="project" value="${escape(ctx.quickProject)}">
      ${textarea('內容', 'title', '', 'required placeholder="記下今天做了什麼" enterkeyhint="send"')}
      <div class="form-grid three">
        ${input('日期', 'date', ctx.day, 'date', 'required')}
        ${input('開始', 'start', '', 'time')}
        ${input('結束', 'end', '', 'time')}
      </div>
      ${textarea('問題／明日計畫', 'note', '', 'placeholder="選填"')}
      <div class="actions end"><button class="button primary" type="submit">${icon('check')}記下</button></div>
    </fieldset>
  </form>`;
}

function today(ctx) {
  const pending = ctx.todos.filter(item => !closed(item)).sort((a, b) =>
    Number(Boolean(b.due && b.due < ctx.day)) - Number(Boolean(a.due && a.due < ctx.day)) ||
    (a.due || '9999').localeCompare(b.due || '9999') || (a.created || '').localeCompare(b.created || '') || a.id - b.id);
  return `${heading('今天', `${fullDate(ctx.day)} · ${weekday(ctx.day)}`)}
    <div class="today-grid">
      ${panel('快速記一筆', quickForm(ctx), '', 'quick-panel')}
      ${panel('未完成待辦', `<div class="status-summary">${todoStatuses.slice(0, 3).map(status =>
    badge(status + ' ' + pending.filter(item => item.status === status).length, tone(status))).join('')}</div>
        <div class="row-list">${pending.length ? pending.map(item => taskRow(ctx, item, true)).join('') : empty('沒有未完成待辦。')}</div>
        <div class="panel-foot">${link('#/p/todos', '看全部待辦 ' + icon('arrow'), 'button text')}</div>`,
  button(icon('plus') + '新增', 'todo-edit', { write: true, tone: 'small' }), 'pending-panel')}
      ${panel('今天的紀錄', `<div class="row-list">${logRows(ctx.logs.filter(item => item.date === ctx.day).sort((a, b) =>
    (a.start || '99:99').localeCompare(b.start || '99:99') || a.id - b.id))}</div>`, '', 'daily-panel')}
    </div>`;
}

function todoPage(ctx) {
  const view = ctx.params.get('view') || '未完成';
  const project = ctx.params.get('project') || '';
  const items = ctx.todos.filter(item => (!project || item.project === project) &&
    (view === '全部' || (view === '已結束' ? closed(item) : !closed(item))));
  return `${heading('待辦', '', button(icon('plus') + '新增待辦', 'todo-edit', { write: true, tone: 'primary' }))}
    <section class="panel">
      <div class="control-body">
        ${segments(taskViews, view, '待辦狀態', (label, active) => link(
    url('/p/todos', { view: label, ...(project && { project }) }), label, 'button', pressed(active)))}
        ${select('專案', 'project', ['所有專案', ...new Set(ctx.todos.map(item => item.project))],
    project || '所有專案', 'data-personal-filter')}
        <div class="legend" aria-label="顏色圖例">${badge('逾期', 'danger')}${badge('等待中', 'warning')}${badge('完成／取消', 'quiet')}</div>
      </div>
      <div class="row-list">${items.length ? items.map(item => taskRow(ctx, item, false)).join('') : empty('沒有符合條件的待辦。')}</div>
    </section>`;
}

function logGroups(ctx) {
  const project = ctx.params.get('project') || '';
  const query = (ctx.params.get('q') || '').trim().toLowerCase();
  const groups = new Map();
  for (const item of ctx.logs) {
    if (project && project !== item.project) continue;
    if (query && ![item.title, item.note, item.project].join(' ').toLowerCase().includes(query)) continue;
    if (!groups.has(item.date)) groups.set(item.date, []);
    groups.get(item.date).push(item);
  }
  return [...groups].sort(([a], [b]) => b.localeCompare(a)).map(([day, items]) =>
    panel(`${fullDate(day)} <span class="group-weekday">${weekday(day)}</span> ${day === ctx.day ? badge('今天', 'accent') : ''}`,
      `<div class="row-list">${logRows(items)}</div>`)).join('') || `<div class="panel">${empty('沒有符合條件的日誌。')}</div>`;
}

function logPage(ctx) {
  return `${heading('日誌')}<section class="panel control-body filter-grid">
    ${input('搜尋', 'q', ctx.params.get('q'), 'search', 'placeholder="搜尋日誌內容" data-personal-filter')}
    ${select('專案', 'project', ['所有專案', ...new Set(ctx.logs.map(item => item.project))],
    ctx.params.get('project') || '所有專案', 'data-personal-filter')}
    </section><div class="stack" id="log-groups">${logGroups(ctx)}</div>`;
}

export function weekStart(day) {
  return shiftDay(day, -((asDate(day).getDay() + 6) % 7));
}

function reportBounds(ctx, range) {
  const monday = weekStart(ctx.day);
  if (range === '本週') return [monday, shiftDay(monday, 6)];
  if (range === '上週') return [shiftDay(monday, -7), shiftDay(monday, -1)];
  if (range === '本月') return [ctx.day.slice(0, 8) + '01', ctx.day];
  if (range === '自訂') return [ctx.params.get('from') || ctx.day, ctx.params.get('to') || ctx.day];
  return [ctx.day, ctx.day];
}

function report(ctx) {
  const range = reportRanges.includes(ctx.params.get('range')) ? ctx.params.get('range') : '本週';
  const title = '個人工作' + reportNames[range];
  const [from, to] = reportBounds(ctx, range);
  const items = ctx.logs.filter(item => item.date >= from && item.date <= to);
  const simple = ['本月', '自訂'].includes(range);
  const signed = readPref('report-sign') === 'yes';
  const controls = ctx.standalone ? '' : `<section class="panel control-body report-controls">
    ${segments(reportRanges, range, '報表期間', (label, active) => link(url('/p/report', { range: label }), label, 'button', pressed(active)))}
    ${range === '自訂' ? `<div class="form-grid">${input('起日', 'from', from, 'date', 'data-personal-filter')}${input('迄日', 'to', to, 'date', 'data-personal-filter')}</div>` : ''}
    <div class="actions">${button(icon('print') + '列印／另存 PDF', 'print')}
      ${link(url('/p/report', { ...Object.fromEntries(ctx.params), view: 'print' }), '開新視窗', 'button', 'target="_blank" rel="noopener"')}
      <label class="check-label"><input type="checkbox" id="sign-report" ${signed ? 'checked' : ''}> 顯示簽核欄</label>
    </div></section>`;
  return `${heading(title)}${controls}
    <article class="report-paper panel">
      <header><p class="eyebrow">報表本體沿用舊版版面</p><h2>${title}</h2>
        <p>${escape(fullDate(from))} – ${escape(fullDate(to))} · ${simple ? '只看日誌' : '五區塊版'}示意</p></header>
      ${simple ? '' : '<section><h3>一、專案摘要</h3><p>依專案整理期間內的工作紀錄。</p></section>'}
      <section><h3>${simple ? '工作日誌' : '二、工作日誌'}</h3>
        ${items.length ? items.map(item => `<p><span class="tabular">${shortDate(item.date)} · ${period(item.start, item.end)}</span>　${escape(item.title)}</p>`).join('') : '<p>這段期間沒有日誌。</p>'}
      </section>
      ${simple ? '' : '<section><h3>三、待辦狀態</h3><p>依產出當下的狀態彙整。</p></section><section><h3>四、問題與後續</h3><p>確認首件量測的尺寸公差。</p></section><section><h3>五、下一步</h3><p>更新交班注意事項。</p></section>'}
      <div id="signature" class="signature" ${signed ? '' : 'hidden'}>製表＿＿＿＿　覆核＿＿＿＿</div>
      <footer>待辦狀態以產出當下為準</footer>
    </article>`;
}

export const personalViews = { '/p/today': today, '/p/todos': todoPage, '/p/logs': logPage, '/p/report': report };

function todoEditor(ctx, item = {}) {
  ctx.modal(item.id ? '編輯待辦' : '新增待辦', `<form data-form="todo" class="form-body">
    <fieldset class="form-body bare" data-write><legend class="sr-only">待辦欄位</legend>
      ${input('內容', 'title', item.title, 'text', 'required')}
      ${select('專案', 'project', projectNames(ctx), item.project || ctx.quickProject)}
      ${select('狀態', 'status', todoStatuses, item.status || todoStatuses[0])}
      <div class="form-grid">${input('期限', 'due', item.due, 'date')}${input('完成日', 'completed', item.completed, 'date', 'readonly')}</div>
      ${textarea('備註', 'note', item.note)}
      <div class="actions end"><button class="button primary" type="submit">儲存</button></div>
    </fieldset></form>`);
}

function logEditor(ctx, item) {
  ctx.modal('編輯日誌', `<form data-form="log" class="form-body">
    <fieldset class="form-body bare" data-write><legend class="sr-only">日誌欄位</legend>
      ${textarea('內容', 'title', item.title, 'required')}
      ${select('專案', 'project', projectNames(ctx), item.project)}
      <div class="form-grid three">${input('日期', 'date', item.date, 'date', 'required')}
        ${input('開始', 'start', item.start, 'time')}${input('結束', 'end', item.end, 'time')}</div>
      ${textarea('問題／明日計畫', 'note', item.note)}
      <div class="actions spread">${button('刪除日誌', 'log-delete', { value: item.id, tone: 'danger-outline' })}
        <button type="submit" class="button primary">儲存</button></div>
      <div class="notice" id="delete-log-confirm" hidden>確定永久刪除這則日誌？
        ${button('確認刪除', 'log-confirm-delete', { value: item.id, tone: 'danger-outline' })}</div>
    </fieldset></form>`);
}

function setQuickProject(ctx, project) {
  ctx.quickProject = project;
  const form = document.querySelector('[data-form="quick"]');
  form.elements.project.value = project;
  form.querySelectorAll('[data-action="quick-project"]').forEach(chip =>
    chip.setAttribute('aria-pressed', String(chip.dataset.value === project)));
}

export function personalAction(ctx, action, value) {
  const todo = () => ctx.todos.find(item => item.id === Number(value));
  const log = () => ctx.logs.find(item => item.id === Number(value));
  if (action === 'todo-edit') todoEditor(ctx, todo());
  else if (action === 'log-edit') logEditor(ctx, log());
  else if (action === 'log-delete') {
    const confirmation = document.querySelector('#delete-log-confirm');
    confirmation.hidden = false;
    confirmation.querySelector('button').focus();
  } else if (action === 'log-confirm-delete') {
    ctx.closeModal();
    ctx.toast('已示意刪除日誌');
  } else if (action === 'quick-project') setQuickProject(ctx, value);
  else if (action === 'project-new') {
    ctx.modal('新增專案', `<form data-form="project" class="form-body">
      ${input('專案名稱', 'project', '', 'text', 'required maxlength="30"')}
      <div class="actions end"><button type="submit" class="button primary">使用專案</button></div>
    </form>`);
  } else if (action === 'todo-to-log') {
    const item = todo();
    setQuickProject(ctx, item.project);
    const box = document.querySelector('[data-form="quick"] textarea[name="title"]');
    box.value = item.title + '－';
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  } else return false;
  return true;
}

export function personalInput(ctx, target, kind) {
  if (kind === 'change' && target.matches('[data-todo-check]')) {
    const item = ctx.todos.find(todo => todo.id === Number(target.dataset.todoCheck));
    if (ctx.path === '/p/today') {
      const status = target.checked ? '完成' : '未開始';
      target.checked = item.status === '完成';
      const change = (baseUpdatedAt, nextStatus, undo = false) =>
        ctx.live.write({ action: 'setTodoStatus', id: item.id, status: nextStatus, baseUpdatedAt },
          (snapshot, result) => Object.assign(snapshot.personal.todos.find(todo => todo.id === item.id),
            { status: nextStatus, done: result.done, updatedAt: result.updatedAt }),
          result => {
            ctx.render();
            if (undo) ctx.toast('已復原');
            else ctx.toast('已勾完成', '復原', () => change(result.updatedAt, item.status, true));
          });
      void change(item.updatedAt ?? null, status);
      return;
    }
    const previous = { status: item.status, completed: item.completed };
    Object.assign(item, { status: target.checked ? '完成' : '未開始', completed: target.checked ? ctx.day : '' });
    ctx.render();
    ctx.toast(target.checked ? '已勾完成' : '已取消完成', '復原', () => {
      Object.assign(item, previous);
      ctx.render();
      ctx.toast('已復原');
    });
  } else if (kind === 'change' && target.form?.dataset.form === 'todo' && target.name === 'status') {
    target.form.elements.completed.value = target.value === '完成' ? ctx.day : '';
  } else if (kind === 'change' && target.id === 'sign-report') {
    writePref('report-sign', target.checked ? 'yes' : 'no');
    document.querySelector('#signature').hidden = !target.checked;
  } else if (target.matches('[data-personal-filter]') && (target.type === 'search' ? kind === 'input' : kind === 'change')) {
    const params = new URLSearchParams(ctx.params);
    if (target.value && target.value !== '所有專案') params.set(target.name, target.value);
    else params.delete(target.name);
    if (target.type === 'search') {
      ctx.go(url(ctx.path, params), { replace: true, redraw: false });
      document.querySelector('#log-groups').innerHTML = logGroups(ctx);
    } else ctx.go(url(ctx.path, params));
  }
}

export function personalSubmit(ctx, form) {
  const values = new FormData(form);
  switch (form.dataset.form) {
    case 'quick': {
      const day = values.get('date');
      const project = values.get('project');
      const log = { date: day, project, content: values.get('title'), start: values.get('start'),
        end: values.get('end'), issue: values.get('note') };
      void ctx.live.write({ action: 'addLog', log }, (snapshot, result) => {
        if (!snapshot.personal.logs.some(item => item.id === result.id)) {
          snapshot.personal.logs.push({ date: day, project: project.trim(), content: log.content.trim(),
            start: log.start || null, end: log.end || null, note: log.issue.trim(),
            id: result.id, updatedAt: result.updatedAt });
        }
      }, () => {
        ctx.render({ resetForm: true });
        ctx.toast('已記到 ' + shortDate(day));
      });
      break;
    }
    case 'project': {
      const project = values.get('project').trim();
      if (!project) return;
      if (!projectNames(ctx).includes(project)) ctx.extraProjects.push(project);
      ctx.closeModal();
      const chips = document.querySelector('#quick-projects');
      if (![...chips.querySelectorAll('[data-action="quick-project"]')].some(chip => chip.dataset.value === project)) {
        chips.lastElementChild.insertAdjacentHTML('beforebegin', button(escape(project), 'quick-project', { value: project }));
      }
      setQuickProject(ctx, project);
      break;
    }
    case 'todo':
    case 'log':
      ctx.closeModal();
      ctx.toast('此操作為預覽，資料不會儲存');
      break;
    default: return false;
  }
  return true;
}

