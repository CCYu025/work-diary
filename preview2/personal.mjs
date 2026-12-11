import { projects, todoStatuses } from './data.mjs';
import { badge, button, empty, escape, field, fullDate, heading, icon, input, link, panel, period,
  segments, select, shortDate, textarea, url, weekday, writePref } from './ui.mjs';
import { isOverdue, isTodoOpen, sortLogs, sortTodos, todoStatusCounts } from './personal-rules.mjs';
import { reportPage } from './personal-report.mjs';

export const overdueCount = ctx => ctx.todos.filter(item => isOverdue(item, ctx.day)).length;
const tone = status => ({ '進行中': 'accent', '等待中': 'warning', '完成': 'quiet', '取消': 'quiet' })[status] ?? '';
const taskViews = ['未完成', '已結束', '全部'];
const projectNames = ctx => [...new Set([...(ctx.projects ?? projects), ...ctx.extraProjects, ...ctx.logs.map(item => item.project), ...ctx.todos.map(item => item.project)])];
const pressed = value => 'role="button" aria-pressed="' + value + '"';

function dueLabel(item, today) {
  if (!item.due) return '';
  const date = item.due.slice(5).replace('-', '/');
  if (!isTodoOpen(item)) return date;
  const utc = value => Date.parse(value + 'T00:00:00Z');
  const days = (utc(item.due) - utc(today)) / 86400000;
  if (days < 0) return `逾期 ${-days} 天 · ${date}`;
  return days === 0 ? '今天到期' : `${date} · 剩 ${days} 天`;
}

function taskCheck(item) {
  return isTodoOpen(item) ? button(icon('check'), 'todo-complete', {
    value: item.id, tone: 'task-check', write: true,
    attributes: `data-todo-check="${item.id}" aria-label="把「${escape(item.title)}」標成完成"`,
  }) : `<span class="task-check closed-check" aria-label="${item.status === '完成' ? '已完成' : '已取消'}">
      ${item.status === '完成' ? icon('check') : '—'}</span>`;
}

function taskRow(ctx, item) {
  const late = isOverdue(item, ctx.day);
  const details = `<span class="row-meta">${badge(item.project, 'accent')}${item.status === '未開始' ? '' : badge(item.status, tone(item.status))}</span>
    <strong class="task-title">${escape(item.title)}</strong>
    ${item.due ? `<span class="due ${late ? 'late' : ''}">${escape(dueLabel(item, ctx.day))}</span>` : ''}
    ${item.note ? `<span class="muted">${escape(item.note)}</span>` : ''}
    ${item.completed ? `<span class="muted">完成日 ${escape(fullDate(item.completed))}</span>` : ''}`;
  return `<article class="task-row ${late ? 'is-late' : ''} ${item.status === '等待中' ? 'is-waiting' : ''}
    ${isTodoOpen(item) ? '' : 'is-closed'} ${item.status === '取消' ? 'cancelled' : ''}">
    ${taskCheck(item)}${button(details, 'todo-edit', { value: item.id, tone: 'row-hit', attributes: `aria-label="編輯待辦 ${escape(item.title)}"` })}
    ${button('記一筆', 'todo-to-log', { value: item.id, tone: 'small', write: true })}
  </article>`;
}

function logRows(items) {
  return items.length ? items.map(item => button(`
    <span class="row-meta"><span class="tabular muted">${escape(period(item.start, item.end))}</span>${badge(item.project, 'accent')}</span>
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
  const pending = sortTodos(ctx.todos.filter(isTodoOpen), ctx.day);
  const logs = sortLogs(ctx.logs.filter(item => item.date === ctx.day));
  return `${heading('今天', `${fullDate(ctx.day)} · ${weekday(ctx.day)}`)}
    <div class="today-grid">
      ${panel('快速記一筆', quickForm(ctx), '', 'quick-panel')}
      ${panel('今天的紀錄', `<div class="row-list">${logRows(logs)}</div>`, '', 'daily-panel')}
      ${panel('未完成待辦', `<div class="status-summary">${todoStatusCounts(ctx.todos, ctx.day).map(([status, count]) =>
    badge(status + ' ' + count, status === '逾期' ? 'danger' : tone(status))).join('')}</div>
        <div class="row-list">${pending.length ? pending.map(item => taskRow(ctx, item)).join('') : empty('沒有未完成待辦。')}</div>
        <div class="panel-foot">${link('#/p/todos', '看全部待辦 ' + icon('arrow'), 'button text')}</div>`,
  button(icon('plus') + '新增', 'todo-edit', { write: true, tone: 'small' }), 'pending-panel')}
    </div>`;
}

function todoPage(ctx) {
  const view = ctx.params.get('view') || '未完成';
  const project = ctx.params.get('project') || '';
  const open = ctx.todos.filter(isTodoOpen).length;
  const counts = [open, ctx.todos.length - open, ctx.todos.length];
  const items = sortTodos(ctx.todos.filter(item => (!project || item.project === project) &&
    (view === '全部' || (view === '已結束' ? !isTodoOpen(item) : isTodoOpen(item)))), ctx.day);
  return `${heading('待辦', '', button(icon('plus') + '新增待辦', 'todo-edit', { write: true, tone: 'primary' }))}
    <section class="panel">
      <div class="control-body">
        ${segments(taskViews, view, '待辦狀態', (label, active) => link(
    url('/p/todos', { view: label, ...(project && { project }) }), label + ' <small>' + counts[taskViews.indexOf(label)] + '</small>', 'button', pressed(active)))}
        ${select('專案', 'project', ['所有專案', ...new Set(ctx.todos.map(item => item.project))],
    project || '所有專案', 'data-personal-filter')}
        <div class="legend" aria-label="顏色圖例">${badge('逾期', 'danger')}${badge('等待中', 'warning')}${badge('完成／取消', 'quiet')}</div>
      </div>
      <table class="todo-table">
        <thead><tr>${['完成', '內容', '專案', '狀態', '期限', '建立日', '完成日'].map(label => '<th scope="col">' + label + '</th>').join('')}</tr></thead>
        <tbody>${items.length ? items.map(item => `<tr class="${isTodoOpen(item) ? '' : 'is-closed'}">
          <td>${taskCheck(item)}</td><td>${button(`<strong>${escape(item.title)}</strong>
            ${item.note ? '<small>' + escape(item.note) + '</small>' : ''}`, 'todo-edit', { value: item.id, tone: 'row-hit' })}</td>
          <td data-label="專案">${badge(item.project, 'accent')}</td>
          <td data-label="狀態">${item.status === '未開始' ? '未開始' : badge(item.status, tone(item.status))}</td>
          <td data-label="期限"><span class="due ${isOverdue(item, ctx.day) ? 'late' : ''}">${item.due ? dueLabel(item, ctx.day) : '—'}</span></td>
          <td data-label="建立日">${shortDate(item.created)}</td><td data-label="完成日">${shortDate(item.completed)}</td>
        </tr>`).join('') : '<tr><td class="empty" colspan="7">沒有符合條件的待辦。</td></tr>'}</tbody>
      </table>
    </section>`;
}

function logGroups(ctx) {
  const project = ctx.params.get('project') || '';
  const query = (ctx.params.get('q') || '').trim().toLowerCase();
  const groups = new Map();
  for (const item of sortLogs(ctx.logs)) {
    if (project && project !== item.project) continue;
    if (query && ![item.title, item.note, item.project].join(' ').toLowerCase().includes(query)) continue;
    if (!groups.has(item.date)) groups.set(item.date, []);
    groups.get(item.date).push(item);
  }
  const count = [...groups.values()].reduce((total, items) => total + items.length, 0);
  const summary = query || project ? `找到 ${count} 筆，分布在 ${groups.size} 天` :
    `共 ${count} 筆，${groups.size} 個工作天。每天做了什麼就記一筆。`;
  const days = [...groups].map(([day, items]) =>
    panel(`${fullDate(day)} <span class="group-weekday">${weekday(day)}</span> ${day === ctx.day ? badge('今天', 'accent') : ''}`,
      `<div class="row-list">${logRows(items)}</div>`, `<small>${items.length} 筆</small>`)).join('');
  return `<p class="muted" role="status">${summary}</p>` + (days || `<div class="panel">${empty('沒有符合條件的日誌。')}</div>`);
}

function logPage(ctx) {
  return `${heading('日誌')}<section class="panel control-body filter-grid">
    ${input('搜尋', 'q', ctx.params.get('q'), 'search', 'placeholder="搜尋日誌內容" data-personal-filter')}
    ${select('專案', 'project', ['所有專案', ...new Set(ctx.logs.map(item => item.project))],
    ctx.params.get('project') || '所有專案', 'data-personal-filter')}
    </section><div class="stack" id="log-groups">${logGroups(ctx)}</div>`;
}

export const personalViews = { '/p/today': today, '/p/todos': todoPage, '/p/logs': logPage, '/p/report': reportPage };

function todoEditor(ctx, item = {}) {
  ctx.modal((item.id ? '編輯待辦' : '新增待辦') + (ctx.path === '/p/today' ? '（預覽）' : ''),
    `<form data-form="todo" data-id="${item.id ?? ''}" class="form-body">
    <fieldset class="form-body bare" data-write><legend class="sr-only">待辦欄位</legend>
      ${input('內容', 'title', item.title, 'text', 'required')}
      ${field('專案', `<input name="project" list="todo-project-options" value="${escape(item.project ?? ctx.quickProject)}">
        <datalist id="todo-project-options">${projectNames(ctx).map(project => `<option value="${escape(project)}"></option>`).join('')}</datalist>`)}
      ${select('狀態', 'status', todoStatuses, item.status || todoStatuses[0])}
      <div class="form-grid three">${input('建立日', 'created', item.created ?? ctx.day, 'date')}
        ${input('期限', 'due', item.due, 'date')}${input('完成日', 'completed', item.completed, 'date')}</div>
      ${textarea('備註', 'note', item.note)}
      <div class="actions spread">${item.id ? button('刪除待辦', 'todo-delete', { value: item.id, tone: 'danger-outline' }) : '<span></span>'}
        <button class="button primary" type="submit">儲存</button></div>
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

function completeTodo(ctx, item) {
  if (!isTodoOpen(item)) return;
  if (ctx.path === '/p/today') {
    const change = (baseUpdatedAt, status, undo = false) =>
      ctx.live.write({ action: 'setTodoStatus', id: item.id, status, baseUpdatedAt },
        (snapshot, result) => Object.assign(snapshot.personal.todos.find(todo => todo.id === item.id),
          { status, done: result.done, updatedAt: result.updatedAt }),
        result => {
          ctx.render();
          if (undo) ctx.toast('已復原');
          else ctx.toast('已勾完成', '復原', () => change(result.updatedAt, item.status, true));
        });
    void change(item.updatedAt ?? null, '完成');
    return;
  }
  const previous = { status: item.status, completed: item.completed };
  Object.assign(item, { status: '完成', completed: ctx.day });
  ctx.render();
  ctx.toast('已勾完成 · 預覽', '復原', () => {
    Object.assign(item, previous);
    ctx.render();
    ctx.toast('已復原');
  });
}

export function personalAction(ctx, action, value) {
  const todo = () => ctx.todos.find(item => item.id === Number(value));
  const log = () => ctx.logs.find(item => item.id === Number(value));
  if (action === 'todo-edit') todoEditor(ctx, todo());
  else if (action === 'todo-complete') completeTodo(ctx, todo());
  else if (action === 'todo-delete') {
    const control = document.querySelector('[data-action="todo-delete"]');
    if (control.dataset.armed !== 'true') {
      control.dataset.armed = 'true';
      control.textContent = '再按一次確定刪除';
      return true;
    }
    if (ctx.path === '/p/todos') {
      const index = ctx.todos.findIndex(item => item.id === Number(value));
      if (index >= 0) ctx.todos.splice(index, 1);
    }
    ctx.closeModal();
    if (ctx.path === '/p/todos') ctx.render();
    ctx.toast('已示意刪除待辦');
  }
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
  if (kind === 'change' && target.form?.dataset.form === 'todo' && target.name === 'status') {
    const completed = target.form.elements.completed;
    if (target.value === '完成') completed.value ||= ctx.day;
    else completed.value = '';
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
    case 'todo': {
      const title = values.get('title').trim();
      if (!title) return true;
      if (ctx.path === '/p/todos') {
        const existing = ctx.todos.find(item => item.id === Number(form.dataset.id));
        const status = values.get('status');
        const item = {
          title, status, project: values.get('project').trim() || '其他', created: values.get('created') || ctx.day,
          due: values.get('due') || '', completed: status === '完成' ? values.get('completed') || ctx.day : '',
          note: values.get('note').trim(),
        };
        if (existing) Object.assign(existing, item);
        else ctx.todos.push({ ...item, id: Math.max(0, ...ctx.todos.map(todo => todo.id)) + 1 });
        ctx.render();
      } else ctx.closeModal();
      ctx.toast('已示意儲存待辦');
      break;
    }
    case 'log':
      ctx.closeModal();
      ctx.toast('此操作為預覽，資料不會儲存');
      break;
    default: return false;
  }
  return true;
}

