import { asDate, dateKey, shiftDay, weekStart } from './data.mjs';
import { isOverdue, isTodoOpen, sortLogs, sortTodos } from './personal-rules.mjs';
import { button, escape, fullDate, heading, icon, input, link, period, readPref, segments, shortDate, url } from './ui.mjs';

const ranges = ['今天', '本週', '上週', '本月', '自訂'];
const labels = { red: '▲ 落後', amber: '◆ 注意', green: '● 正常' };
const priority = { red: 0, amber: 1, green: 2 };

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && dateKey(asDate(value)) === value;
}

export function reportBounds(day, range, params = new URLSearchParams()) {
  const monday = weekStart(day);
  switch (range) {
    case '本週': return [monday, shiftDay(monday, 6)];
    case '上週': return [shiftDay(monday, -7), shiftDay(monday, -1)];
    case '本月': {
      const first = day.slice(0, 8) + '01';
      const month = asDate(first);
      return [first, dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0, 12))];
    }
    case '自訂': return ['from', 'to'].map(key => validDate(params.get(key)) ? params.get(key) : day);
    default: return [day, day];
  }
}

export function reportKind(from, to) {
  if (from === to) return '日報';
  if (asDate(from).getDay() === 1 && shiftDay(from, 6) === to) return '週報';
  if (from.endsWith('-01') && from.slice(0, 7) === to.slice(0, 7) && shiftDay(to, 1).endsWith('-01')) return '月報';
  return '報告';
}

export function buildReport(ctx, from, to) {
  const inside = day => day && day >= from && day <= to;
  const logs = sortLogs(ctx.logs.filter(item => inside(item.date))).sort((a, b) => a.date.localeCompare(b.date));
  const completed = ctx.todos.filter(item => item.status === '完成' && inside(item.completed))
    .sort((a, b) => a.completed.localeCompare(b.completed) || a.id - b.id);
  const open = sortTodos(ctx.todos.filter(item => isTodoOpen(item) && item.created <= to), ctx.day);
  const overdue = open.filter(item => isOverdue(item, ctx.day));
  const waiting = open.filter(item => item.status === '等待中' && !isOverdue(item, ctx.day));
  const notes = logs.filter(item => item.note);
  const names = new Set([...logs, ...completed, ...open].map(item => item.project));
  const projects = [...names].map(name => {
    const mine = open.filter(item => item.project === name);
    const work = logs.filter(item => item.project === name);
    const late = mine.filter(item => isOverdue(item, ctx.day)).length;
    const wait = mine.filter(item => item.status === '等待中').length;
    return { name, rag: late ? 'red' : wait ? 'amber' : 'green', late, wait, open: mine.length,
      done: completed.filter(item => item.project === name).length, logs: work.length,
      days: new Set(work.map(item => item.date)).size };
  }).sort((a, b) => priority[a.rag] - priority[b.rag] || b.days - a.days || b.logs - a.logs);
  const days = new Map();
  for (const item of logs) {
    if (!days.has(item.date)) days.set(item.date, []);
    days.get(item.date).push(item);
  }
  const logProjects = new Set(logs.map(item => item.project));
  return { usesTodos: Boolean(completed.length || open.length), logs, logProjects, completed, open,
    overdue, waiting, notes, days, projects };
}

function row(items, cell = 'td') {
  return '<tr>' + items.map(item =>
    `<${cell}${cell === 'th' ? ' scope="col"' : ''}>${escape(item || item === 0 ? item : '—')}</${cell}>`).join('') + '</tr>';
}

function table(headers, items) {
  return `<table class="report-table"><thead>${row(headers, 'th')}</thead><tbody>${items.map(item => row(item)).join('')}</tbody></table>`;
}

function reportSections(report) {
  const { usesTodos, projects, open, completed, notes, waiting, overdue, days, logProjects } = report;
  const sections = [];
  const list = items => '<ul class="report-issues">' + items.map(issue => '<li>' + escape(issue) + '</li>').join('') + '</ul>';
  const noteText = notes.map(item => `${shortDate(item.date)} 日誌 · ${item.project} · ${item.note}`);
  if (usesTodos) {
    sections.push(['工作項目進度總覽', table(['工作項目', '狀態', '本期完成', '未完成', '本期投入（工作天數）'],
      projects.map(p => [p.name, labels[p.rag] + (p.late ? ` · ${p.late} 件逾期` : p.wait ? ` · ${p.wait} 件等待中` : ''),
        p.done, p.open, p.days + ' 天']))]);
    const issues = [
      ...overdue.map(item => `▲ 逾期 · ${item.project} · ${item.title} · 期限 ${shortDate(item.due)}`),
      ...waiting.map(item => `◆ 等待中 · ${item.project} · ${item.title}`), ...noteText,
    ];
    sections.push(['需要協助與風險事項', issues.length ? list(issues) : '<p>本期沒有逾期、等待中或記錄下來的問題。</p>']);
    sections.push(['本期完成', completed.length ? table(['完成日', '項目', '專案', '備註'],
      completed.map(item => [shortDate(item.completed), item.title, item.project, item.note])) : '<p>本期沒有完成的待辦。</p>']);
    sections.push(['進行中與下期計畫', open.length ? table(['項目', '專案', '狀態', '期限', '下一步／備註'],
      open.map(item => [item.title, item.project, item.status, shortDate(item.due), item.note])) : '<p>沒有未完成的待辦。</p>']);
  } else {
    if (projects.length) sections.push(['各工作項目投入', table(['工作項目', '工作紀錄', '本期投入（工作天數）'],
      projects.map(p => [p.name, p.logs + ' 筆', p.days + ' 天']))]);
    if (notes.length) sections.push(['問題與後續計畫', list(noteText)]);
  }
  const singleProject = logProjects.size === 1 ? [...logProjects][0] : '';
  const columns = ['時段', ...(singleProject ? [] : ['專案']), '工作內容', ...(notes.length ? ['問題／明日計畫'] : [])];
  const daily = days.size ? `<table class="report-table"><thead>${row(columns, 'th')}</thead>${[...days].map(([date, items]) =>
    `<tbody><tr class="report-day"><th scope="rowgroup" colspan="${columns.length}">${fullDate(date)} <small>${items.length} 筆</small></th></tr>
      ${items.map(item => row([period(item.start, item.end), ...(singleProject ? [] : [item.project]), item.title,
    ...(notes.length ? [item.note] : [])])).join('')}</tbody>`).join('')}</table>` : '<p>這段期間沒有日誌。</p>';
  sections.push(['每日工作紀錄', (singleProject ? `<p>本期紀錄皆為「${escape(singleProject)}」</p>` : '') + daily]);
  return sections.map(([title, body], index) => `<section><h3>${'一二三四五'[index]}、${title}</h3>${body}</section>`).join('');
}

export function reportPage(ctx) {
  const range = ranges.includes(ctx.params.get('range')) ? ctx.params.get('range') : '本週';
  const [from, to] = reportBounds(ctx.day, range, ctx.params);
  const title = '個人工作' + reportKind(from, to);
  const signed = readPref('report-sign') === 'yes';
  const validPeriod = from <= to;
  const controls = ctx.standalone ? '' : `<section class="panel control-body report-controls">
    ${segments(ranges, range, '報表期間', (label, active) =>
    link(url('/p/report', { range: label }), label, 'button', `role="button" aria-pressed="${active}"`))}
    ${range === '自訂' ? `<div class="form-grid">${input('起日', 'from', from, 'date', 'data-personal-filter')}
      ${input('迄日', 'to', to, 'date', 'data-personal-filter')}</div>` : ''}
    ${validPeriod ? `<div class="actions">${button(icon('print') + '列印／另存 PDF', 'print')}
      ${link(url('/p/report', { ...Object.fromEntries(ctx.params), view: 'print' }), '開新視窗', 'button', 'target="_blank" rel="noopener"')}
      <label class="check-label"><input type="checkbox" id="sign-report" ${signed ? 'checked' : ''}> 顯示簽核欄</label>
    </div>` : ''}
  </section>`;
  if (!validPeriod) return `${heading('個人工作報告')}${controls}<p class="notice" role="alert">迄日不能早於起日。</p>`;
  const report = buildReport(ctx, from, to);
  const metrics = [['工作天數', report.days.size, '天'], ['工作紀錄', report.logs.length, '筆']];
  if (report.usesTodos) metrics.push(['本期完成', report.completed.length, '件'], ['未完成', report.open.length, '件'],
    ['等待中', report.open.filter(item => item.status === '等待中').length, '件'], ['逾期', report.overdue.length, '件']);
  else metrics.push(['工作項目', report.logProjects.size, '個'], ['記下的問題', report.notes.length, '則']);
  return `${heading(title)}${controls}
    <article class="report-paper panel">
      <header><p class="eyebrow">PERSONAL WORK REPORT</p><h2>${title}</h2>
        <p>期間 ${fullDate(from)}${from === to ? '' : ' ～ ' + fullDate(to)}　產出 ${fullDate(ctx.day)}</p></header>
      <div class="report-kpis">${metrics.map(([label, value, unit]) => `<div><span>${label}</span>
        <strong>${value} <small>${unit}</small></strong></div>`).join('')}</div>
      ${reportSections(report)}
      <div id="signature" class="signature" ${signed ? '' : 'hidden'}><span>報告人</span><span>主管審閱</span><span>日期</span></div>
      <footer>個人工作日誌・${fullDate(ctx.day)} 產出${report.usesTodos ? '　待辦狀態以產出當下為準' : ''}</footer>
    </article>`;
}
