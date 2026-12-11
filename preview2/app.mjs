import { dateKey, equipmentMap, lineRecords, personalData, trashRecords } from './data.mjs';
import { button, escape, heading, icon, link, readPref, url, writePref } from './ui.mjs';
import { overdueCount, personalAction, personalInput, personalSubmit, personalViews } from './personal.mjs';
import { lineAction, lineInput, lineSubmit, lineViews } from './line.mjs';
import { classifyHash, createLive, errorMessage, liveRoute } from './live.mjs';
import { discardPhotos, loadThumbnails, releasePhotos } from './live-photos.mjs';

const workspaces = {
  p: {
    name: '個人', icon: 'personal', start: '/p/today',
    pages: [['/p/today', '今天', 'today'], ['/p/todos', '待辦', 'todos'], ['/p/logs', '日誌', 'logs']],
    tools: [['/p/report', '報表', 'print'], ['', '匯出 Excel', 'export']],
  },
  l: {
    name: '產線', icon: 'line', start: '/l/dashboard',
    pages: [['/l/dashboard', '儀表板', 'dashboard'], ['/l/records', '紀錄', 'records'],
      ['/l/new', '新增', 'plus'], ['/l/calendar', '日曆', 'calendar']],
    tools: [['/l/print', '列印報表', 'print'], ['', '匯出 Excel', 'export'],
      ['/l/equipment', '設備對照', 'equipment'], ['/l/trash', '回收桶', 'trash']],
  },
};

function marker(ctx) {
  let label = '此頁為預覽，資料不會儲存';
  if (liveRoute(ctx)) {
    label = ctx.live.snapshot && !ctx.live.error && !ctx.live.offline() ? '已連線 TEST' : 'TEST';
  }
  return '<span class="preview-mark">' + label + '</span>';
}

function launch(ctx) {
  const last = readPref('workspace');
  const summaries = {
    p: `<span>逾期待辦 <b>${overdueCount(ctx)}</b></span><span>今日日誌 <b>${ctx.logs.filter(item => item.date === ctx.day).length}</b></span>`,
    l: `<span>待處理 <b>${ctx.records.filter(item => item.status === '待處理').length}</b></span><span>追蹤中 <b>${ctx.records.filter(item => item.status === '追蹤中').length}</b></span>`,
  };
  return `<main id="main" class="launch">
    <header class="launch-head"><div class="brand-glyph">${icon('journal')}</div>
      <h1>工作日誌</h1><p>選擇工作區</p></header>
    ${banner(ctx)}
    <div class="workspace-grid">${Object.entries(workspaces).map(([key, space]) =>
    link(url(space.start), `<span class="workspace-icon">${icon(space.icon)}</span>
      <strong>${space.name}</strong><span class="last-workspace">${last === key ? '上次使用' : ''}</span>
      <span class="workspace-stats">${summaries[key]}</span>${icon('arrow')}`, 'workspace-card theme-' + key)).join('')}</div>
    <footer class="launch-foot">${link('#/enroll', icon('device') + '裝置註冊', 'button text')}</footer>
  </main>`;
}

function enroll(ctx) {
  return `<main id="main" class="launch enroll">
    ${link('#/', icon('back') + '回工作區選擇', 'button text')}
    ${heading('裝置註冊')}${banner(ctx)}
    <section class="panel enroll-panel"><div class="brand-glyph">${icon('device')}</div>
      <h2>第一次使用要在這台裝置註冊</h2>
      <ol class="enroll-steps">
        <li><strong>開啟 TEST 註冊站</strong><span>用這台裝置開啟部署者提供的註冊站，並以部署者的 Google 帳號登入。</span></li>
        <li><strong>按「發註冊碼」</strong><span>註冊碼有效時間為 10 分鐘。</span></li>
        <li><strong>按藍色按鈕「前往測試網頁註冊」</strong><span>完成後會回到工作區選擇頁。</span></li>
      </ol>
      ${ctx.live.enrolling ? '<p role="status">正在註冊…</p>' : ctx.live.registered() ? '<p>這台裝置已有 TEST 註冊設定。</p>' : ''}
    </section></main>`;
}

export const routeTable = Object.freeze({ '/': launch, ...personalViews, ...lineViews, '/enroll': enroll });
export const routePaths = Object.freeze(Object.keys(routeTable));

function banner(ctx) {
  if (liveRoute(ctx)) {
    if (!ctx.live.registered()) return `<div class="notice" role="status">${icon('device')}<div>
      <strong>這台裝置還沒註冊</strong> ${link('#/enroll', '裝置註冊', 'button')}</div></div>`;
    if (ctx.live.offline()) return `<div class="notice" role="status">${icon('lock')}<div><strong>離線唯讀</strong><br>
      ${ctx.live.snapshot ? '目前顯示這台裝置上次讀取的 TEST 資料。' : '這台裝置還沒有 TEST 資料快取。'}連線後才能寫入。</div></div>`;
    if (ctx.live.error) return `<div class="notice danger-notice" role="alert">${icon('warning')}<div>
      ${escape(errorMessage(ctx.live.error))}
      ${button('重試', 'live-refresh', { tone: 'small' })}
      ${ctx.live.error.code === 'AUTH' ? link('#/enroll', '裝置註冊', 'button small') : ''}</div></div>`;
    if (!ctx.live.snapshot) return '<div class="notice" role="status">正在讀取 TEST 資料…</div>';
    return '';
  }
  if (ctx.offline) return `<div class="notice" role="status">${icon('lock')}<div><strong>離線唯讀</strong><br>可以查看示意資料，寫入功能在離線時停用。</div></div>`;
  if (ctx.error) return `<div class="notice danger-notice" role="alert">${icon('warning')}<div>
    <strong>讀不到資料</strong><br>請重新整理，或重新註冊已失效的裝置。
    ${link('#/enroll', '裝置註冊', 'button text')}</div></div>`;
  return '';
}

function navCount(ctx, path) {
  const count = path === '/p/todos' ? overdueCount(ctx) : path === '/l/trash' ? ctx.trash.length : 0;
  const label = path === '/p/todos' ? '筆逾期' : '筆在回收桶';
  return count ? `<span class="nav-count ${path === '/p/todos' ? 'late' : ''}">${count}<span class="sr-only"> ${label}</span></span>` : '';
}

function navItem(ctx, [path, label, symbol]) {
  const active = ctx.path === path;
  const isNew = path === '/l/new';
  const content = icon(symbol) + `<span>${label}</span>` + navCount(ctx, path);
  return path ? link(url(path), content, 'nav-item' + (active ? ' selected' : '') + (isNew ? ' nav-new' : ''),
    active ? 'aria-current="page"' : '') :
    button(content, 'export', { tone: 'nav-item' });
}

function shell(ctx, content) {
  const space = workspaces[ctx.space];
  const isToolPage = space.tools.some(([path]) => path === ctx.path);
  const back = link('#/', icon(space.icon) + `<span>${space.name}</span>`, 'workspace-home', `aria-label="${space.name}，回工作區選擇"`);
  const reports = space.tools.map(item => navItem(ctx, item)).join('');
  if (ctx.standalone) return marker(ctx) + `<main id="main" class="main standalone">${content}</main>`;
  return `${marker(ctx)}
    <a class="skip-link" href="#main">跳到內容</a>
    <header class="mobile-header">${back}</header>
    <div class="shell"><aside class="sidebar">
      <div class="sidebar-head">${back}<span>工作日誌</span></div>
      <nav class="sidebar-nav" aria-label="${space.name}工作區">
        <h2>工作區</h2>${space.pages.map(item => navItem(ctx, item)).join('')}
        <h2>工具</h2>${reports}
      </nav>
      <div class="storage-note"><span>資料位置</span><strong>Google 雲端硬碟／${space.name}</strong>${link('#/enroll', '裝置註冊', 'button text')}</div>
    </aside>
    <main id="main" class="main ${ctx.path === '/l/print' ? 'wide' : ''}" tabindex="-1">
      ${banner(ctx)}<div id="write-state" role="status"></div>${content}
    </main></div>
    <nav class="bottom-nav" aria-label="${space.name}分頁">
      ${space.pages.map(item => navItem(ctx, item)).join('')}
      ${button(icon('more') + '<span>更多</span>', 'more', { tone: 'nav-item' + (isToolPage ? ' selected' : ''),
    attributes: 'aria-haspopup="dialog"' })}
    </nav>`;
}

function locationState() {
  const parsed = classifyHash(location.hash);
  return { path: Object.hasOwn(routeTable, parsed.path) ? parsed.path : '/', params: parsed.params ?? new URLSearchParams() };
}

function start() {
  const app = document.querySelector('#app');
  const toastRoot = document.querySelector('#toast');
  const narrow = matchMedia('(max-width: 1023px)');
  const state = new URLSearchParams(location.search).get('state');
  const day = dateKey();
  const data = personalData(day);
  let renderedHash = location.hash;
  let toastTimer;
  let toastAction;
  let modalTrigger;
  let detailScroll = 0;
  let renderedPath;
  const preview = {
    ...data, records: lineRecords.map(item => ({ ...item })), trash: trashRecords.map(item => ({ ...item })),
  };
  const ctx = {
    ...preview, day, quickProject: '', extraProjects: [], uploads: [],
    previewEquipmentMap: ['F3', 'F4', 'G5', 'G6', 'F7', 'F8'].map(name => [name, ...(equipmentMap[name] ?? ['', ''])]),
    offline: state === 'offline', error: state === 'error', filterOpen: new Set(),
    dirty: false, photos: [], dateDisclosure: false,
    ...locationState(),
    go, render, toast, modal, closeModal, closeDetail, setReadOnly, notice: () => banner(ctx),
  };

  ctx.live = createLive(ctx, app);

  function updateRoute() {
    const oldPath = ctx.path;
    Object.assign(ctx, locationState());
    if (oldPath !== ctx.path && ctx.path === '/p/today') ctx.quickProject = '';
    if (ctx.path !== '/l/new' || !ctx.params.has('edit')) ctx.previewEdit = null;
    ctx.space = workspaces[ctx.path.split('/')[1]] ? ctx.path.split('/')[1] : '';
    ctx.standalone = ['/p/report', '/l/print'].includes(ctx.path) && ctx.params.get('view') === 'print';
    if (ctx.path !== '/l/new' || liveRoute(ctx)) return;
    const existing = ctx.previewEdit ?? preview.records.find(item => item.id === Number(ctx.params.get('edit')));
    ctx.photos = (existing?.photos ?? []).map(name => ({
      state: 'existing', caption: existing.photoCaptions?.[name] ?? (ctx.previewEdit ? '' : name),
    }));
    ctx.dateDisclosure = false;
  }

  function setReadOnly() {
    const connected = liveRoute(ctx);
    const writable = connected ? ctx.live.canWrite() : !ctx.offline;
    app.querySelectorAll('[data-write]').forEach(control => {
      if (control instanceof HTMLAnchorElement) {
        if (!writable) {
          control.dataset.writeHref ??= control.getAttribute('href') ?? '';
          control.removeAttribute('href');
          control.setAttribute('aria-disabled', 'true');
        } else if (control.dataset.writeHref) {
          control.setAttribute('href', control.dataset.writeHref);
          control.removeAttribute('aria-disabled');
        }
      } else control.disabled = !writable;
      control.title = (connected ? ctx.live.offline() : ctx.offline) ? '離線唯讀，寫入功能已停用' : '';
    });
    const save = app.querySelector('[data-form="record"] button[type="submit"]');
    if (connected && save) {
      save.disabled = !writable || ctx.uploads.some(photo => photo.state !== 'ready');
      const uploading = ctx.uploads.some(photo => photo.state === 'pending');
      for (const input of save.form.querySelectorAll('input[type="file"]')) input.disabled = !writable || uploading;
    }
    ctx.live.updateBusy();
  }

  function syncDetail() {
    const detail = document.querySelector('#record-detail');
    const fullScreen = Boolean(detail && narrow.matches);
    document.body.classList.toggle('detail-open', fullScreen);
    for (const selector of ['.mobile-header', '.sidebar', '.bottom-nav', '.main > .notice', '#record-header', '.record-list-column', '.skip-link']) {
      const part = app.querySelector(selector);
      if (part) part.inert = fullScreen;
    }
    if (detail) {
      if (fullScreen) {
        detail.setAttribute('role', 'dialog');
        detail.setAttribute('aria-modal', 'true');
      } else {
        detail.removeAttribute('role');
        detail.removeAttribute('aria-modal');
      }
    }
  }

  function render({ top = false, focus = '', keepDetailScroll = true, resetForm = false } = {}) {
    const currentDetail = app.querySelector('#record-detail-body');
    if (currentDetail && keepDetailScroll) detailScroll = currentDetail.scrollTop;
    const form = app.querySelector('[data-form="quick"], [data-form="record"]');
    const saveDraft = !resetForm && renderedPath === ctx.path && !top && form;
    const draft = saveDraft ? [...form.elements].filter(field => field.name && field.type !== 'file' &&
      field.name !== 'project').map(field => [field.name, field.value]) : [];
    closeModal(false);
    releasePhotos(app);
    Object.assign(ctx, preview, liveRoute(ctx) ? ctx.live.view() : { projects: undefined, equipmentMap: undefined });
    if (ctx.path === '/p/today' && !ctx.quickProject) {
      ctx.quickProject = ctx.projects[0] ?? ctx.logs[0]?.project ?? ctx.todos[0]?.project ?? '';
    }
    app.className = ctx.space ? 'theme-' + ctx.space : '';
    const content = liveRoute(ctx) && !ctx.live.snapshot ? heading({
      '/p/today': '今天', '/l/new': '新增紀錄', '/l/records': '紀錄',
    }[ctx.path]) : routeTable[ctx.path](ctx);
    app.innerHTML = (ctx.space ? shell(ctx, content) : marker(ctx) + content) + '<dialog id="modal" aria-labelledby="modal-title"></dialog>';
    renderedPath = ctx.path;
    const nextForm = app.querySelector('[data-form="quick"], [data-form="record"]');
    for (const [name, value] of draft) {
      if (nextForm?.elements[name]) nextForm.elements[name].value = value;
    }
    if (draft.length && nextForm?.dataset.form === 'record') {
      lineInput(ctx, nextForm.elements.date, 'change');
      lineInput(ctx, nextForm.elements.equipment, 'change');
      lineInput(ctx, nextForm.elements.category, 'change');
    }
    setReadOnly();
    syncDetail();
    ctx.live.afterRender();
    const gallery = app.querySelector('#live-gallery');
    if (gallery) void loadThumbnails(ctx, gallery);
    const detail = app.querySelector('#record-detail-body');
    if (detail) detail.scrollTop = detailScroll;
    if (top) scrollTo(0, 0);
    if (focus) app.querySelector(focus)?.focus({ preventScroll: true });
    document.title = (app.querySelector('h1')?.textContent || '工作日誌') + (liveRoute(ctx) ? '｜TEST' : '｜預覽');
  }

  function closeModal(restoreFocus = true) {
    const dialog = app.querySelector('#modal');
    if (!dialog?.open) return;
    dialog.close();
    releasePhotos(dialog);
    if (restoreFocus && modalTrigger?.isConnected) modalTrigger.focus({ preventScroll: true });
  }

  function modal(title, content) {
    const dialog = app.querySelector('#modal');
    modalTrigger = document.activeElement;
    dialog.innerHTML = `<header class="panel-head"><h2 id="modal-title">${title}</h2>
      ${button(icon('close') + '<span class="sr-only">關閉</span>', 'modal-close', { tone: 'icon-button' })}</header>${content}`;
    setReadOnly();
    dialog.showModal();
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastAction = undefined;
    toastRoot.hidden = true;
    toastRoot.textContent = '';
  }

  function toast(message, label, run) {
    clearTimeout(toastTimer);
    toastAction = run;
    toastRoot.innerHTML = icon('check') + `<span>${escape(message)}</span>` +
      (label ? button(escape(label), 'toast-action', { tone: 'small' }) : '');
    toastRoot.hidden = false;
    if (!label) toastTimer = setTimeout(hideToast, 4200);
  }

  function mayLeave() {
    if (liveRoute(ctx) && ctx.live.busy) return false;
    return !ctx.dirty || window.confirm(ctx.path === '/l/new' ?
      (liveRoute(ctx) ? '有未儲存的內容。離開時會清除本次上傳的照片，確定離開？'
        : '有未儲存的內容，確定離開？') : '設備對照有未儲存的修改，確定離開？');
  }

  function leaveForm(nextHash) {
    if (ctx.path === '/l/equipment') ctx.equipmentDraft = null;
    if (ctx.path === '/l/new' && liveRoute(ctx)) {
      const items = ctx.uploads;
      ctx.uploads = [];
      ctx.dateDisclosure = false;
      discardPhotos(ctx, items);
    }
    const edit = classifyHash(nextHash).params?.get('edit');
    if (edit && ctx.path === '/l/records') ctx.previewEdit = ctx.records.find(record => record.id === Number(edit));
  }

  function routeChanged(oldPath, oldOpen, focus = '') {
    if (ctx.space) writePref('workspace', ctx.space);
    const sameDetail = ctx.path === oldPath && ctx.params.get('open') === oldOpen;
    if (!sameDetail) detailScroll = 0;
    const target = focus || (ctx.params.has('open') ? '#record-detail' : ctx.path !== oldPath ? '#main' : '');
    render({ top: ctx.path !== oldPath, focus: target, keepDetailScroll: sameDetail, resetForm: ctx.path === '/l/new' });
  }

  function go(hash, { replace = false, redraw = true, detail = false, focus = '' } = {}) {
    if (hash === location.hash) {
      closeModal();
      return;
    }
    if (!mayLeave()) return;
    leaveForm(hash);
    const oldPath = ctx.path;
    const oldOpen = ctx.params.get('open');
    ctx.dirty = false;
    if (redraw && !detail && !replace) hideToast();
    const opensRecord = new URLSearchParams(hash.split('?', 2)[1]).has('open');
    const historyState = { detail: opensRecord && (detail || Boolean(replace && history.state?.detail)) };
    if (replace) history.replaceState(historyState, '', hash);
    else history.pushState(historyState, '', hash);
    renderedHash = location.hash;
    updateRoute();
    if (redraw) routeChanged(oldPath, oldOpen, focus);
  }

  function closeDetail() {
    if (history.state?.detail) {
      history.back();
      return;
    }
    const params = new URLSearchParams(ctx.params);
    params.delete('open');
    go(url('/l/records', params), { replace: true, focus: '#record-results .record-hit' });
  }

  function routeFromBrowser() {
    if (location.hash === renderedHash) return;
    if (!mayLeave()) {
      history.pushState({}, '', renderedHash);
      return;
    }
    if (classifyHash(location.hash).kind === 'enroll') {
      void ctx.live.enroll(location.hash);
      return;
    }
    leaveForm(location.hash);
    const oldPath = ctx.path;
    const oldOpen = ctx.params.get('open');
    ctx.dirty = false;
    renderedHash = location.hash;
    updateRoute();
    routeChanged(oldPath, oldOpen, oldOpen && !ctx.params.has('open') ? '#record-results .record-hit' : '');
  }

  function refreshDay() {
    const next = dateKey();
    if (next === ctx.day) return;
    ctx.day = next;
    if (!ctx.dirty && !app.querySelector('dialog[open]') && !app.querySelector('[data-form="quick"] textarea[name="title"]')?.value) render();
  }

  function actionFrom(buttonNode) {
    const { action, value } = buttonNode.dataset;
    if (action === 'modal-close') closeModal();
    else if (action === 'more') {
      const space = workspaces[ctx.space];
      modal('更多', `<nav class="more-nav" aria-label="${space.name}工具">${space.tools.map(item => navItem(ctx, item)).join('')}</nav>
        <div class="storage-note"><span>資料位置</span><strong>Google 雲端硬碟／${space.name}</strong>
        ${link('#/enroll', '裝置註冊', 'button text')}</div>`);
    } else if (action === 'print') window.print();
    else if (action === 'export') {
      const isPersonal = ctx.space === 'p';
      const columns = isPersonal ? '精簡版欄位與條件格式' : '8 欄與條件格式';
      closeModal();
      toast('匯出 Excel · ' + columns + '示意');
    } else if (action === 'live-refresh') void ctx.live.refresh();
    else if (ctx.space === 'p') personalAction(ctx, action, value);
    else if (ctx.space === 'l') lineAction(ctx, action, value);
  }

  app.addEventListener('click', event => {
    const buttonNode = event.target.closest('[data-action]');
    if (buttonNode && !buttonNode.disabled) {
      actionFrom(buttonNode);
      return;
    }
    const anchor = event.target.closest('a');
    if (!anchor || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
      anchor.target === '_blank' || anchor.getAttribute('aria-disabled') === 'true') return;
    const hash = anchor.getAttribute('href');
    if (hash === '#main') {
      event.preventDefault();
      app.querySelector('#main')?.focus();
    } else if (hash?.startsWith('#/')) {
      event.preventDefault();
      const step = anchor.hasAttribute('data-detail-step');
      go(hash, { replace: step, detail: anchor.hasAttribute('data-open'), focus: step ? '#record-detail' : '' });
    }
  });

  for (const kind of ['input', 'change', 'compositionend']) {
    app.addEventListener(kind, event => {
      if (event.isComposing) return;
      const target = event.target;
      if (target.form?.hasAttribute('data-dirty-form')) ctx.dirty = true;
      const inputKind = kind === 'compositionend' ? 'input' : kind;
      if (ctx.space === 'p') personalInput(ctx, target, inputKind);
      if (ctx.space === 'l') lineInput(ctx, target, inputKind);
    });
  }
  app.addEventListener('toggle', event => {
    const key = event.target.dataset.multi;
    if (key) {
      if (event.target.open) ctx.filterOpen.add(key);
      else ctx.filterOpen.delete(key);
    } else if (event.target.id === 'date-disclosure') ctx.dateDisclosure = event.target.open;
  }, true);
  app.addEventListener('submit', event => {
    event.preventDefault();
    if (liveRoute(ctx) ? !ctx.live.canWrite() : ctx.offline) return;
    if (ctx.space === 'p') personalSubmit(ctx, event.target);
    if (ctx.space === 'l') lineSubmit(ctx, event.target);
  });
  app.addEventListener('keydown', event => {
    if (event.key === ' ' && event.target.matches('a[role="button"]')) {
      event.preventDefault();
      event.target.click();
      return;
    }
    if (event.key === 'Escape' && !app.querySelector('dialog[open]') && ctx.params.has('open')) closeDetail();
    const detail = event.target.closest('#record-detail[aria-modal="true"]');
    if (event.key === 'Tab' && detail) {
      const active = [...detail.querySelectorAll('a[href], button:not(:disabled), textarea:not(:disabled)')];
      const boundary = event.shiftKey ? active[0] : active.at(-1);
      if (boundary === event.target || (event.shiftKey && detail === event.target)) {
        event.preventDefault();
        (event.shiftKey ? active.at(-1) : active[0])?.focus();
      }
    }
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229 ||
      !event.target.matches('[data-form="quick"] textarea')) return;
    event.preventDefault();
    event.target.form.requestSubmit();
  });
  toastRoot.addEventListener('click', event => {
    if (!event.target.closest('[data-action="toast-action"]') || !toastAction) return;
    const run = toastAction;
    hideToast();
    run();
  });
  addEventListener('popstate', routeFromBrowser);
  addEventListener('hashchange', routeFromBrowser);
  addEventListener('beforeunload', event => {
    if (!ctx.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
  addEventListener('focus', refreshDay);
  addEventListener('storage', ctx.live.syncRegistration);
  addEventListener('online', () => { render(); ctx.live.connect({ refreshNow: true }); });
  addEventListener('offline', () => render());
  addEventListener('pagehide', () => {
    if (ctx.path === '/l/new' && liveRoute(ctx) && !ctx.live.busy) {
      const items = ctx.uploads;
      ctx.uploads = [];
      ctx.dirty = false;
      discardPhotos(ctx, items, true);
    }
  });
  addEventListener('pageshow', event => {
    if (event.persisted && liveRoute(ctx) && ctx.path === '/l/new' && !ctx.uploads.length) render({ resetForm: true });
  });
  app.addEventListener('close', event => releasePhotos(event.target), true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void ctx.live.flush();
    else {
      refreshDay();
      ctx.live.connect();
    }
  });
  narrow.addEventListener('change', syncDetail);
  ctx.live.recoverUploads();
  updateRoute();
  if (ctx.space) writePref('workspace', ctx.space);
  render({ focus: ctx.params.has('open') ? '#record-detail' : '' });
  if (classifyHash(location.hash).kind === 'enroll') void ctx.live.enroll(location.hash);
  ctx.live.connect();
}

if (typeof document !== 'undefined') start();
