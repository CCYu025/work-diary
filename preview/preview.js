"use strict";

const app = document.querySelector("#app");
const stage = document.querySelector("#stage");
const controls = document.querySelector(".preview-controls");
const today = "2026-12-10";
const workspaces = { personal: "個人", production: "產線" };

const paths = {
  book: "M5 4.5h14v15H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2ZM3 16a2 2 0 0 1 2-2h14M8 8h7m-7 3h5",
  personal: "M16 21H4v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5Zm-2-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  production: "M3 21V10l6-3v5l6-3v4h6v8ZM6 17h2m3 0h2m3 0h2M17 13l1-9h2l1 9",
  today: "M4 7h16v13H4ZM8 4v6m8-6v6M4 12h16m-12 4h3",
  todos: "M5 4h14v16H5ZM8 9l1 1 2-2m2 1h3m-8 6 1 1 2-2m2 1h3",
  logs: "M5 4h14v16H5ZM8 8h8m-8 4h8m-8 4h5",
  dashboard: "M4 20h16M6 17v-5m6 5V5m6 12V9",
  records: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  add: "M12 5v14M5 12h14",
  calendar: "M4 7h16v13H4ZM8 4v6m8-6v6M4 12h16m-12 4h.01m4 0h.01m4 0h.01",
  download: "M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4",
  print: "M7 8V4h10v4M7 16H4V9h16v7h-3M7 13h10v7H7Zm10-2h.01",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5",
  settings: "M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4",
  more: "M5 12h.01m7 0h.01m7 0h.01",
  search: "M15 10a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-1.5 4L19 19",
  left: "m14 6-6 6 6 6",
  right: "m10 6 6 6-6 6",
  down: "m6 9 6 6 6-6",
  close: "m6 6 12 12M6 18 18 6",
  photo: "M4 5h16v14H4Zm0 10 5-5 4 4 3-3 4 4m-5-7h.01",
  copy: "M8 8h12v12H8ZM4 16V4h12",
  edit: "m5 15-1 5 5-1 11-11-4-4Zm9-9 4 4",
};

const screens = {
  "personal-today": ["今天", "today", renderToday],
  "personal-todos": ["待辦", "todos", renderTodos],
  "personal-logs": ["日誌", "logs", renderLogs],
  "production-dashboard": ["儀表板", "dashboard", renderDashboard],
  "production-records": ["紀錄列表", "records", renderRecords],
  "production-new": ["新增紀錄", "add", renderNew],
  "production-calendar": ["日曆", "calendar", renderCalendar],
};
const starts = { personal: "personal-today", production: "production-dashboard" };
const projects = ["模具保養", "製程改善", "教育訓練", "例行巡檢"];
const todos = [
  ["2026-12-04", "模具保養", "更新 F4 模具保養點檢表", "進行中", "2026-12-08", "", "補上冷卻水路檢查項目"],
  ["2026-12-07", "製程改善", "彙整 G5 試模的首件量測結果", "等待中", "2026-12-11", "", "等品保回傳尺寸報告"],
  ["2026-12-08", "教育訓練", "確認換模作業指導書版次", "未開始", "2026-12-09", "", ""],
  ["2026-12-09", "例行巡檢", "整理本週交班注意事項", "未開始", "2026-12-11", "", ""],
  ["2026-12-07", "模具保養", "完成 F3 模具保養與復歸確認", "完成", "2026-12-10", "2026-12-10", "已更新點檢表"],
  ["2026-12-02", "製程改善", "安排舊版治具試作", "取消", "2026-12-07", "", "改用現行治具"],
];
const logs = [
  [today, "下午", "製程改善", "完成 G5 試模，記錄三組首件量測值。", "明天與品保確認尺寸公差。"],
  [today, "上午", "模具保養", "檢查 F3 冷卻水路，清潔接頭並確認流量。", ""],
  [today, "上午", "例行巡檢", "巡查成型區設備，確認點檢表與交班紀錄。", ""],
  ["2026-12-09", "下午", "教育訓練", "整理新版換模作業指導書。", "向班長確認停機掛牌順序。"],
  ["2026-12-09", "上午", "製程改善", "比對 G5 試模條件，完成首件量測表。", ""],
  ["2026-12-08", "上午", "模具保養", "清潔 F4 模具排氣槽，記錄保養前後狀況。", ""],
];
const statuses = ["待處理", "追蹤中", "已解決"];
const severityNames = ["輕微", "一般", "嚴重", "重大"];
const severityClasses = ["minor", "normal", "serious", "critical"];
const categories = ["設備異常", "品質異常", "模具異常", "原料異常", "其他"];
const equipmentMap = {
  F3: ["PX-318A", "耐衝擊膠料"], F4: ["PX-420B", "通用膠料"], G5: ["GX-512C", "耐熱膠料"],
  G6: ["GX-612A", "耐熱膠料"], F7: ["PX-718A", "通用膠料"], F8: ["PX-808A", "耐衝擊膠料"],
  RB2: ["—", "—"], 原材區: ["—", "—"],
};
const sampleEvents = [
  [10, "14:20", "G5", 0, "冷卻水流量偏低，成型週期延長", 36, 2, 1, "切換備用水路，清理濾網後復機。", "回水端濾網堵塞，流量下降。", ["回水端濾網", "清理後流量"]],
  [10, "10:45", "F4", 1, "首件外觀出現短射", 18, 1, 0, "隔離首件，待確認射出條件。", "", []],
  [10, "08:15", "F3", 2, "頂針回位不完全", 12, 1, 2, "清潔頂針並重新潤滑。", "頂針座殘留油垢。", ["頂針位置"]],
  [9, "16:25", "G6", 0, "油壓泵浦出現異音", 52, 3, 1, "更換泵浦並試車。", "", ["泵浦接頭"]],
  [9, "11:10", "F7", 1, "成品邊緣有毛邊", 8, 0, 2, "調整鎖模壓力。", "鎖模參數偏低。", []],
  [9, "09:05", "F4", 2, "分模面有殘料", 9, 0, 2, "清潔分模面。", "換線時未清潔完全。", []],
  [9, "02:45", "G5", 0, "輸送帶感測器未復歸", 25, 1, 2, "重新校正感測器。", "支架偏移。", ["感測器"]],
  [8, "13:30", "原材區", 3, "料桶標籤與批號不符", 22, 1, 0, "暫停領料並通知物料人員。", "", ["料桶標籤"]],
  [8, "07:45", "F3", 1, "射出件色澤偏淡", 14, 1, 2, "核對配料比例。", "", []],
  [7, "15:35", "F4", 0, "安全門訊號間歇中斷", 40, 2, 1, "檢查接頭後復機。", "", ["安全門接頭"]],
  [7, "06:20", "RB2", 4, "取件位置偏移", 7, 0, 2, "微調取件位置。", "", []],
  [6, "17:10", "F7", 2, "模具排氣槽阻塞", 30, 2, 2, "清理排氣槽並試模。", "排氣槽有積碳。", ["排氣槽"]],
  [4, "11:35", "G5", 0, "溫控器警報", 45, 2, 2, "更換溫度感測器。", "", ["溫控器"]],
  [4, "09:30", "F4", 1, "試模尺寸超出公差", 20, 1, 2, "調整保壓時間。", "", []],
  [4, "08:05", "F3", 0, "供料機未啟動", 19, 1, 2, "復歸供料機。", "", ["供料機"]],
  [3, "14:20", "F4", 0, "冷卻水壓不穩", 55, 3, 2, "更換壓力調節器。", "", ["調節器"]],
  [3, "08:50", "G5", 2, "模板定位偏移", 27, 1, 2, "重新定位。", "", []],
  [2, "12:10", "G5", 3, "原料含水率偏高", 34, 2, 2, "增加乾燥時間並抽驗。", "", ["抽驗記錄"]],
  [2, "09:25", "F3", 0, "冷卻水路接頭滲漏", 32, 2, 2, "更換接頭密封件。", "", ["水路接頭"]],
  [2, "06:45", "G6", 4, "交班時未復歸計數", 5, 0, 2, "重新設定計數器。", "", []],
  [1, "16:10", "F8", 1, "成品有輕微銀紋", 13, 1, 2, "確認乾燥溫度並調整。", "", []],
  [1, "09:40", "F3", 0, "入料感測器反應延遲", 17, 1, 2, "清除光電感測器積塵。", "", []],
  [30, "15:40", "G5", 2, "模具定位銷磨損", 60, 3, 2, "換上備品後確認定位。", "", ["定位銷"]],
  [28, "08:25", "G6", 1, "首件有氣泡", 25, 1, 2, "調整射出速度。", "", []],
];
const records = sampleEvents.map(([day, time, equipment, category, problem, minutes, severity, status, handling, cause, photos], id) => ({
  id, date: `2026-${day > 10 ? "11" : "12"}-${String(day).padStart(2, "0")}`, time, equipment,
  category: categories[category], problem, minutes, severity, status, handling, cause, photos,
  shift: time < "08:00" ? "夜班" : time < "16:00" ? "早班" : "中班",
}));

const state = { layout: "A", screen: "personal-today", width: "desktop", theme: "light" };
const filters = { status: -1, severity: -1, equipment: [], category: [], from: "", to: "", query: "", reverse: false };
let range = "本月";
let todoView = "未完成";
let todoProject = "";
let selectedRecord = 0;
let calendarMonth = 11;

const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const escapeText = text => String(text).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const workspace = () => state.screen.split("-")[0];
const route = (screen = state.screen) => `#${state.layout}/${screen}/${state.width}/${state.theme}`;
const shortDate = date => date ? date.slice(5).replace("-", "/") : "—";
const fullDate = date => date.replaceAll("-", "/");
const isClosed = todo => ["完成", "取消"].includes(todo[3]);
const isLate = todo => !isClosed(todo) && todo[4] && todo[4] < today;
const overdue = todos.filter(isLate).length;
const count = (items, predicate) => items.filter(predicate).length;
const glyph = status => `<span class="status-glyph" aria-hidden="true">${["○", "◐", "●"][status]}</span>`;
const statusLabel = status => `<span class="status-label">${glyph(status)}${statuses[status]}</span>`;
const severityLabel = severity => `<span class="severity-label"><i class="sev-${severityClasses[severity]}"></i>${severityNames[severity]}</span>`;
const projectLabel = project => `<span class="project-label">${project}</span>`;
const badge = (label, style = "") => `<span class="badge ${style}">${label}</span>`;
const action = (name, label, options = "") => `<button type="button" class="button ${options}" data-preview>${icon(name)}${label}</button>`;
const iconButton = (name, label, attributes = "") => `<button type="button" class="button icon-button" aria-label="${label}" title="${label}" ${attributes}>${icon(name)}</button>`;

function shell(content) {
  const key = workspace();
  const brand = `<div class="app-brand"><span class="app-mark">${icon("book")}</span><strong>工作日誌</strong></div>`;
  const workspaceSwitch = `<nav class="workspace-switch" aria-label="切換工作區">${Object.entries(workspaces).map(([id, label]) =>
    `<a href="${route(starts[id])}" ${id === key ? 'aria-current="true"' : ""}>${icon(id)}${label}</a>`).join("")}</nav>`;
  const utilities = `<div class="utilities" aria-label="工作區工具">
    <button type="button" class="tool-button" data-preview title="匯出${workspaces[key]}工作區 Excel" aria-label="匯出${workspaces[key]}工作區 Excel">${icon("download")}<span class="tool-text">匯出 Excel</span></button>
    <button type="button" class="tool-button" data-preview title="列印${workspaces[key]}報表" aria-label="列印${workspaces[key]}報表">${icon("print")}<span class="tool-text">列印報表</span></button>
    <a class="tool-button" href="${route("personal-todos")}" title="逾期待辦" aria-label="逾期待辦 ${overdue} 件">${icon("todos")}<span class="counter overdue">${overdue}</span></a>
    <button type="button" class="tool-button" data-preview title="回收桶" aria-label="回收桶 3 筆">${icon("trash")}<span class="counter">3</span></button>
  </div>`;
  const top = `<header class="app-top">${brand}${state.layout === "A" ? "" : workspaceSwitch}${utilities}</header>`;
  const rail = state.layout === "C" ? `<nav class="rail" aria-label="切換工作區">${Object.entries(workspaces).map(([id, label]) =>
    `<a href="${route(starts[id])}" title="${label}" aria-label="${label}" ${id === key ? 'aria-current="true"' : ""}>${icon(id)}</a>`).join("")}</nav>` : "";
  const groups = state.layout === "A" ? Object.keys(workspaces) : [key];
  const linksFor = id => Object.keys(screens).filter(screen => screen.startsWith(id)).map(screen => navLink(screen)).join("");
  const extras = id => id === "personal"
    ? action("print", "週報", "nav-item")
    : action("print", "列印報表", "nav-item") + action("settings", "設備對照", "nav-item") + action("trash", "回收桶", "nav-item");
  const sidebar = `<aside class="sidebar"><nav aria-label="頁面導覽">${groups.map(id => `
    <div class="nav-group">
      <div class="nav-heading ${id}"><i></i>${workspaces[id]}</div>
      ${linksFor(id)}${extras(id)}
    </div>`).join("")}</nav></aside>`;
  const mobileScreens = state.layout === "A"
    ? [["personal-today"], ["personal-todos"], ["production-records", "產線紀錄"], ["production-new", "新增"]]
    : (key === "personal" ? [["personal-today"], ["personal-todos"], ["personal-logs"]]
      : [["production-dashboard"], ["production-records", "紀錄"], ["production-new", "新增"], ["production-calendar"]]);
  const bottom = `<nav class="bottom-nav" aria-label="手機分頁">
    ${mobileScreens.map(([id, label]) => navLink(id, label)).join("")}
    <button type="button" class="nav-item" data-open="more-dialog" ${mobileScreens.some(([id]) => id === state.screen) ? "" : 'aria-current="true"'}>${icon("more")}<span>更多</span></button>
  </nav>`;
  return `${top}<div class="app-grid">${rail}${sidebar}<main id="screen-content">${content}</main></div>${bottom}
    ${dialog("more-dialog", "更多", groups.map(id => `<div class="nav-group"><div class="nav-heading ${id}"><i></i>${workspaces[id]}</div>${linksFor(id)}${extras(id)}</div>`).join(""))}
    <div class="preview-note" role="status" hidden>此操作僅供畫面預覽。</div>`;
}

function navLink(screen, label = screens[screen][0]) {
  return `<a class="nav-item" href="${route(screen)}" ${screen === state.screen ? 'aria-current="page"' : ""}>${icon(screens[screen][1])}<span>${label}</span>${screen === "personal-todos" ? `<span class="counter overdue">${overdue}</span>` : ""}</a>`;
}

function pageHeader(title, subtitle = "", actions = "") {
  return `<header class="page-header">
    <div><div class="workspace-label"><i></i>${workspaces[workspace()]}</div><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ""}</div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ""}
  </header>`;
}

function panel(title, content, meta = "", classes = "") {
  return `<section class="panel ${classes}"><header class="panel-header"><h2>${title}</h2>${meta ? `<span class="muted">${meta}</span>` : ""}</header>${content}</section>`;
}

function dialog(id, title, content) {
  return `<dialog id="${id}" aria-labelledby="${id}-title"><header class="panel-header"><h2 id="${id}-title">${title}</h2>
    <form method="dialog">${iconButton("close", "關閉", 'data-close')}</form></header><div class="dialog-body">${content}</div></dialog>`;
}

function segments(name, options, selected, label) {
  return `<div class="segments" role="group" aria-label="${label}">${options.map(([value, text, amount, mark = ""]) => `
    <button type="button" aria-pressed="${value === selected}" data-segment="${name}" data-value="${value}">${mark}<span>${text}</span>${amount === undefined ? "" : `<span class="segment-count">${amount}</span>`}</button>`).join("")}</div>`;
}

function searchField(label, placeholder, attributes = "", value = "") {
  return `<label class="search-field">${icon("search")}<input type="search" aria-label="${label}" placeholder="${placeholder}" value="${escapeText(value)}" ${attributes}></label>`;
}

function selectOptions(items, selected) {
  return items.map(item => `<option${item === selected ? " selected" : ""}>${item}</option>`).join("");
}

function todoBadge(todo) {
  if (isLate(todo)) return badge("逾期", "overdue");
  if (todo[3] === "等待中") return badge("等待中", "waiting");
  if (isClosed(todo)) return badge(todo[3], "closed");
  return badge(todo[3], todo[3] === "進行中" ? "in-progress" : "");
}

function logRows(items, editable = false) {
  return `<ul class="log-list">${items.map(([date, time, project, content, note]) => {
    const body = `<span class="log-period">${time}</span><div class="log-body">${projectLabel(project)}<p>${content}</p>${note ? `<span class="muted">問題／明日計畫 · ${note}</span>` : ""}</div>`;
    const id = logs.findIndex(log => log[0] === date && log[3] === content);
    return `<li>${editable ? `<button class="log-row" type="button" data-edit-log="${id}">${body}${icon("right")}</button>` : `<div class="log-row">${body}</div>`}</li>`;
  }).join("")}</ul>`;
}

function renderToday() {
  const todayLogs = logs.filter(log => log[0] === today);
  const open = todos.filter(todo => !isClosed(todo));
  const quick = `<form class="quick-form" data-static-form>
    <div class="chips" role="group" aria-label="選擇專案">${projects.map((project, index) =>
      `<button type="button" class="chip" aria-pressed="${index === 0}" data-project="${project}">${project}</button>`).join("")}</div>
    <label class="field"><span>工作內容</span><input id="quick-content" placeholder="做了什麼？" required></label>
    <label class="field"><span>問題／明日計畫 <small>選填</small></span><input placeholder="留待追蹤的問題或安排"></label>
    <div class="quick-actions"><span class="muted">按 <kbd>Enter</kbd> 記錄</span><button type="submit" class="button primary">${icon("add")}記一筆</button></div>
  </form>`;
  const tasks = `<ul class="today-todos">${open.map(todo => `<li>
    <label class="check-target"><input type="checkbox" aria-label="完成：${todo[2]}" data-preview-check></label>
    <div><div class="task-title">${todo[2]}</div><div class="task-meta">${projectLabel(todo[1])}${isLate(todo) || todo[3] === "等待中" ? todoBadge(todo) : ""}<span class="muted">期限 ${shortDate(todo[4])}</span></div></div>
    <button type="button" class="button log-from" data-log-from="${todos.indexOf(todo)}">記一筆</button>
  </li>`).join("")}</ul>`;
  return `${pageHeader("今天", "2026 年 12 月 10 日（四）")}
    <div class="today-grid"><div class="stack">${panel("快速記一筆", quick)}${panel("今天已記的日誌", logRows(todayLogs), `${todayLogs.length} 筆`)}</div>
    ${panel("未完成待辦", tasks, `${open.length} 件`)}</div>`;
}

function renderTodos() {
  const openCount = count(todos, todo => !isClosed(todo));
  const add = `<button type="button" class="button primary" data-edit-todo="-1">${icon("add")}新增待辦</button>`;
  return `${pageHeader("待辦", "", add)}
    <section class="panel">
      <div class="list-tools">${segments("todo", [["未完成", "未完成", openCount], ["已結束", "已結束", todos.length - openCount], ["全部", "全部", todos.length]], todoView, "待辦範圍")}
        <label class="field inline-field"><span>專案</span><select id="todo-project"><option value="">全部專案</option>${selectOptions(projects, todoProject)}</select></label>
      </div><div id="todo-rows">${todoRows()}</div>
    </section>${dialog("todo-dialog", "待辦", '<form id="todo-editor" class="stack" data-static-form></form>')}`;
}

function todoRows() {
  const items = todos.filter(todo => (todoView === "全部" || (todoView === "已結束") === isClosed(todo)) && (!todoProject || todo[1] === todoProject));
  if (!items.length) return '<p class="empty">沒有符合條件的待辦。</p>';
  return `<table class="todo-table"><thead><tr><th scope="col">建立日</th><th scope="col">專案</th><th scope="col">內容</th><th scope="col">狀態</th><th scope="col">期限</th><th scope="col">完成日</th><th scope="col">備註</th></tr></thead><tbody>
    ${items.map(todo => `<tr>
      <td data-label="建立日">${shortDate(todo[0])}</td><td data-label="專案">${projectLabel(todo[1])}</td>
      <td data-label="內容"><button class="text-button" type="button" data-edit-todo="${todos.indexOf(todo)}">${todo[2]}</button></td>
      <td data-label="狀態">${todoBadge(todo)}${isLate(todo) ? ` <small class="todo-actual">${todo[3]}</small>` : ""}</td>
      <td data-label="期限" class="${isLate(todo) ? "late-date" : ""}">${shortDate(todo[4])}</td>
      <td data-label="完成日">${shortDate(todo[5])}</td><td data-label="備註" class="muted">${todo[6] || "—"}</td>
    </tr>`).join("")}</tbody></table>`;
}

function renderLogs() {
  const search = searchField("搜尋日誌", "搜尋工作內容、專案或問題", 'id="log-search"');
  return `${pageHeader("日誌", `${logs.length} 筆日誌 · ${new Set(logs.map(log => log[0])).size} 個工作天`, search)}
    <div id="log-groups" class="stack">${logGroups("")}</div>
    ${dialog("log-dialog", "編輯日誌", '<form id="log-editor" class="stack" data-static-form></form>')}`;
}

function logGroups(query) {
  const matches = logs.filter(log => log.slice(1).join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  if (!matches.length) return '<p class="panel empty">沒有符合搜尋條件的日誌。</p>';
  return Array.from(new Set(matches.map(log => log[0])), date => {
    const items = matches.filter(log => log[0] === date);
    return panel(fullDate(date), logRows(items, true), `${items.length} 筆`);
  }).join("");
}


function ranking(title, values, name) {
  const largest = Math.max(...values.map(([, total]) => total), 1);
  return panel(title, `<div class="bars">${values.map(([label, total]) => `
    <a class="bar-row" href="${route("production-records")}" data-chart-filter="${name}" data-value="${label}" aria-label="${label} ${total} 筆">
      <span>${label}</span><span class="bar-track"><i style="width:${total / largest * 100}%"></i></span><b>${total}</b>
    </a>`).join("")}</div>`);
}

function ranked(items, key) {
  return Object.entries(Object.groupBy(items, item => item[key]))
    .map(([label, values]) => [label, values.length]).sort((a, b) => b[1] - a[1]);
}

function daySeries(from, to, items) {
  const dates = [];
  const current = new Date(`${from}T00:00:00Z`);
  while (current.toISOString().slice(0, 10) <= to) {
    const date = current.toISOString().slice(0, 10);
    dates.push([date, count(items, record => record.date === date)]);
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return dates;
}

function trend(items, from) {
  const series = daySeries(from, today, items);
  const max = Math.max(...series.map(([, total]) => total), 1);
  const points = series.map(([, total], index) => [100 * index / (series.length - 1), 100 - 95 * total / max]);
  const line = points.map(point => point.join(",")).join(" ");
  return `<div class="trend">
    <div class="trend-axis"><span>${max}</span><span>0</span></div>
    <div class="trend-graph">
      <svg class="trend-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="0,100 ${line} 100,100" fill="var(--accent-bg)"/>
        <polyline points="${line}" fill="none" stroke="var(--chart)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
      </svg>
      <div class="trend-targets">${series.map(([date, total]) => `<a href="${route("production-records")}" data-chart-filter="date" data-value="${date}" aria-label="${date}，${total} 筆" title="${shortDate(date)} · ${total} 筆"></a>`).join("")}</div>
    </div>
    <div class="trend-labels">${[0, Math.floor((series.length - 1) / 2), series.length - 1].map(i => `<span>${shortDate(series[i][0])}</span>`).join("")}</div>
  </div>`;
}

function renderDashboard() {
  const from = { 本月: "2026-12-01", 本週: "2026-12-07", 全部: "2026-11-28" }[range];
  const items = records.filter(record => record.date >= from);
  const minutes = items.reduce((sum, record) => sum + record.minutes, 0);
  const totals = statuses.map((_, index) => count(items, record => record.status === index));
  const severity = severityNames.map((_, index) => count(items, record => record.severity === index));
  let degrees = 0;
  const slices = severity.map((total, index) => {
    const start = degrees;
    degrees += total / items.length * 360;
    return `var(--${severityClasses[index]}) ${start}deg ${degrees}deg`;
  }).join(", ");
  const priority = `<div class="priority-grid">${[0, 1].map(index => `
    <a href="${route("production-records")}" class="panel priority-card" data-chart-filter="status" data-value="${index}">
      <div><h2>${statusLabel(index)}</h2><div class="metric">${totals[index]} <small>筆</small></div></div>
      ${index === 1 ? `<span class="muted">${count(items, record => record.status === 1 && !record.cause)} 筆待補根本原因</span>` : ""}
      ${icon("right")}
    </a>`).join("")}</div>`;
  const miniKpis = [["累計事件數", items.length, "筆"], ["累計時間", minutes, "分鐘"], ["平均處理耗時", (minutes / items.length).toFixed(1), "分／件"], ["照片建檔率", Math.round(count(items, record => record.photos.length) / items.length * 100), "%"]];
  return `${pageHeader("儀表板", `${fullDate(from)} – ${fullDate(today)}`, segments("range", ["本月","本週","全部"].map(label => [label, label]), range, "儀表板範圍"))}
    <div class="dashboard stack">
      ${priority}
      <section class="panel metric-grid" aria-label="異常紀錄統計">${miniKpis.map(([label, value, unit]) => `<div><h2>${label}</h2><div class="metric">${value} <small>${unit}</small></div></div>`).join("")}</section>
      <div class="chart-grid">
        ${ranking("設備發生次數", ranked(items, "equipment"), "equipment")}
        ${ranking("問題分類發生次數", ranked(items, "category"), "category")}
        ${panel("嚴重度", `<div class="severity-chart"><div class="donut" style="--slices:${slices}" aria-hidden="true"><div><b>${items.length}</b><span>總筆數</span></div></div>
          <div class="chart-legend">${severity.map((total, index) => `<a href="${route("production-records")}" data-chart-filter="severity" data-value="${index}">${severityLabel(index)}<b>${total}</b></a>`).join("")}</div></div>`)}
        ${panel("處理狀態", `<div class="status-chart" aria-hidden="true">${totals.map((total, index) => `<i style="width:${total / items.length * 100}%;background:var(--status-${index})"></i>`).join("")}</div>
          <div class="chart-legend status-legend">${totals.map((total, index) => `<a href="${route("production-records")}" data-chart-filter="status" data-value="${index}">${statusLabel(index)}<b>${total} 筆</b></a>`).join("")}</div>`)}
      </div>
      ${panel("每日異常次數趨勢", trend(items, from))}
    </div>`;
}

function filteredRecords(except = "") {
  return records.filter(record =>
    (except === "status" || filters.status < 0 || record.status === filters.status) &&
    (except === "severity" || filters.severity < 0 || record.severity === filters.severity) &&
    (except === "equipment" || !filters.equipment.length || filters.equipment.includes(record.equipment)) &&
    (except === "category" || !filters.category.length || filters.category.includes(record.category)) &&
    (!filters.from || record.date >= filters.from) &&
    (!filters.to || record.date <= filters.to) &&
    [record.equipment, record.problem, record.handling, record.cause].join(" ").toLowerCase().includes(filters.query.trim().toLowerCase()));
}

function recordSegments(name, labels, mark) {
  const options = filteredRecords(name);
  return segments(name, [[-1, "全部", options.length], ...labels.map((label, index) =>
    [index, label, count(options, record => record[name] === index), mark(index)])], filters[name], name === "status" ? "處理狀態" : "嚴重度");
}

function multiFilter(name, label, values, open) {
  const options = filteredRecords(name);
  const selected = filters[name];
  return `<details class="multi-filter" id="filter-${name}" ${open ? "open" : ""}>
    <summary>${label} <span class="counter">${selected.length || values.length}</span>${icon("down")}</summary>
    <div class="multi-menu">${values.map(value => `<label><input type="checkbox" data-multi="${name}" value="${value}" ${selected.includes(value) ? "checked" : ""}>${value}<span class="counter">${count(options, record => record[name] === value)}</span></label>`).join("")}</div>
  </details>`;
}

function recordFilters(open = {}) {
  return `<div class="filter-body">
    <div class="filter-segments"><span class="filter-label">處理狀態</span><div id="record-status">${recordSegments("status", statuses, glyph)}</div></div>
    <div class="filter-segments"><span class="filter-label">嚴重度</span><div id="record-severity">${recordSegments("severity", severityNames, index => `<i class="sev-marker sev-${severityClasses[index]}"></i>`)}</div></div>
    <div class="filter-controls">
      <div class="filter-multis">${multiFilter("equipment", "設備", Object.keys(equipmentMap), open.equipment)}
        ${multiFilter("category", "分類", categories, open.category)}</div>
      <div class="date-range" role="group" aria-label="日期區間">
        <label><span class="sr-only">開始日期</span><input type="date" aria-label="開始日期" data-date-filter="from" value="${filters.from}"></label>
        <span aria-hidden="true">–</span>
        <label><span class="sr-only">結束日期</span><input type="date" aria-label="結束日期" data-date-filter="to" value="${filters.to}"></label>
      </div>
      ${searchField("搜尋紀錄", "關鍵字", 'id="record-search"', filters.query)}
      <button type="button" id="record-sort" class="button">日期 ${filters.reverse ? "舊 → 新" : "新 → 舊"}</button>
    </div></div>`;
}

function renderRecords() {
  const add = `<a href="${route("production-new")}" class="button primary">${icon("add")}新增紀錄</a>`;
  return `${pageHeader("紀錄列表", "", add)}
    <section class="panel filter-card" aria-label="紀錄篩選">
      <button type="button" class="filter-toggle" aria-expanded="false">${icon("settings")}<span>篩選紀錄</span>${icon("down")}</button>
      ${recordFilters()}
    </section>
    <div id="record-results" class="record-split">${recordResults()}</div>`;
}

function recordResults() {
  const items = filteredRecords();
  if (filters.reverse) items.reverse();
  const index = items.findIndex(record => record.id === selectedRecord);
  const record = items[index];
  const list = items.length ? `<ul class="record-list">${items.map(record => `
    <li><button type="button" class="record-row" data-record="${record.id}" aria-pressed="${record.id === selectedRecord}">
      <span class="record-problem">${record.problem}</span><span class="record-arrow">${icon("right")}</span>
      <span class="record-meta"><b>${record.equipment}</b><span>${shortDate(record.date)} ${record.time}</span><span>${record.category}</span><span>${record.minutes} 分鐘</span></span>
      <span class="record-labels">${severityLabel(record.severity)}${statusLabel(record.status)}</span>
    </button></li>`).join("")}</ul>` : '<p class="empty">沒有符合篩選條件的紀錄。</p>';
  return `${panel("異常紀錄", list, `共 ${items.length} 筆`, "record-list-panel")}${record ? recordDetail(record, items, index) : ""}`;
}

function recordDetail(record, items, index) {
  const [code, material] = equipmentMap[record.equipment];
  const statusButtons = segments("detail-status", statuses.map((label, value) => [value, label, undefined, glyph(value)]), record.status, "快速切換處理狀態");
  const photos = record.photos.length ? `<div class="photo-grid">
    ${record.photos.map(caption => `<figure><div class="photo-placeholder" role="img" aria-label="照片預留位置">${icon("photo")}</div><figcaption>${caption}</figcaption></figure>`).join("")}
  </div>` : '<p class="muted">無照片</p>';
  return `<aside class="panel detail-panel" aria-label="紀錄詳情">
    <header class="panel-header detail-header"><h2>紀錄詳情</h2>
      <div class="detail-nav">${iconButton("left", "上一筆", index > 0 ? `data-record="${items[index - 1].id}"` : "disabled")}
        <span class="muted">${index + 1}／${items.length}</span>${iconButton("right", "下一筆", index < items.length - 1 ? `data-record="${items[index + 1].id}"` : "disabled")}
        ${iconButton("close", "關閉詳情", 'data-record="-1"')}</div>
    </header>
    <div class="detail-body">
      <div class="detail-ident"><span class="equipment">${record.equipment}</span>${severityLabel(record.severity)}<span class="muted">${record.category}</span></div>
      <h3>${record.problem}</h3>
      <dl class="facts"><div><dt>發生時間</dt><dd>${fullDate(record.date)} ${record.time} · ${record.shift}</dd></div><div><dt>耗時</dt><dd>${record.minutes} 分鐘</dd></div>
        <div><dt>品號</dt><dd>${code}</dd></div><div><dt>原料類別</dt><dd>${material}</dd></div></dl>
      <section><h4>處理狀態</h4>${statusButtons}</section>
      <section><h4>處理</h4><p>${record.handling}</p></section>
      <section><label class="field"><span>根本原因</span><textarea rows="2" placeholder="輸入根本原因">${record.cause}</textarea></label><button type="button" class="button cause-button" data-preview>儲存根本原因</button></section>
      <section><h4>照片 <span class="muted">${record.photos.length} 張</span></h4>${photos}</section>
      <footer class="detail-actions"><a class="button" href="${route("production-new")}" data-copy-record="${record.id}">${icon("copy")}複製</a>${action("trash", "刪除", "danger-button")}</footer>
    </div></aside>`;
}

function renderNew() {
  return `${pageHeader("新增紀錄")}
    <div class="new-layout stack">
      <details class="panel copy-picker">
        <summary>${icon("copy")}<strong>從過去紀錄帶入</strong>${icon("down")}</summary>
        <div class="copy-body">${searchField("搜尋過去紀錄", "搜尋問題、設備、處理內容", 'id="copy-search"')}
          ${segments("copy", [["recent", "最近紀錄"], ["common", "常見問題"]], "recent", "過去紀錄")}
          <div id="copy-results">${copyResults("", "recent")}</div>
        </div>
      </details>
      <form id="new-record" class="stack" data-static-form>
        ${panel("發生時間", `<div class="form-body field-grid time-fields">
          <label class="field"><span>日期</span><input name="date" type="date" value="${today}"></label>
          <label class="field"><span>時間</span><input name="time" type="time" value="14:30"></label>
          <label class="field"><span>班別</span><select name="shift">${selectOptions(["早班", "中班", "夜班"], "早班")}</select></label>
        </div>`)}
        ${panel("異常資訊", `<div class="form-body stack">
          <div class="field-grid equipment-fields">
            <label class="field"><span>設備</span><input name="equipment" list="equipment-options" value="G5" placeholder="選擇或輸入設備代號" required></label>
            <datalist id="equipment-options">${selectOptions(Object.keys(equipmentMap))}</datalist>
            <dl class="mapping"><div><dt>品號</dt><dd id="product-code">GX-512C</dd></div><div><dt>原料類別</dt><dd id="material">耐熱膠料</dd></div></dl>
          </div>
          <label class="field"><span>問題</span><textarea name="problem" rows="2" placeholder="描述發生的問題…" required></textarea></label>
          <div class="field-grid form-columns">
            <label class="field"><span>問題分類</span><input name="category" list="category-options" placeholder="選擇或輸入分類"></label>
            <datalist id="category-options">${selectOptions(categories)}</datalist>
            <label class="field"><span>耗時 <small>分鐘</small></span><input name="minutes" type="number" min="0" value="14"></label>
            <label class="field"><span>嚴重度</span><select name="severity">${selectOptions(severityNames, "一般")}</select></label>
          </div>
          <p class="form-hint" id="severity-hint">依耗時建議為「一般」，可自行調整。</p>
        </div>`)}
        ${panel("處理情形", `<div class="form-body stack">
          <label class="field"><span>處理</span><textarea name="handling" rows="2" placeholder="描述現場處理方式…"></textarea></label>
          <label class="field"><span>根本原因 <small>選填</small></span><textarea name="cause" rows="2" placeholder="例如：回水端濾網堵塞"></textarea></label>
          <div class="field"><span>處理狀態</span>${segments("new-status", statuses.map((label, value) => [value, label, undefined, glyph(value)]), 0, "處理狀態")}</div>
        </div>`)}
        ${panel("照片", `<div class="form-body stack">
          <div class="photo-entry"><div class="photo-placeholder" role="img" aria-label="照片預留位置">${icon("photo")}</div><label class="field"><span>圖片說明 <small>選填</small></span><input placeholder="輸入一句話說明" value="設備異常位置"></label></div>
          <div>${action("photo", "加入照片")}</div></div>`)}
        <div class="form-actions"><button type="reset" class="button">清除</button><button type="submit" class="button primary">送出</button></div>
      </form>
    </div>`;
}

function copyResults(query, mode) {
  const matches = records.filter(record => [record.problem, record.equipment, record.handling, record.cause].join(" ").includes(query.trim()));
  if (mode === "common") {
    const ranks = ranked(records, "category").map(([category]) => category);
    matches.sort((a, b) => ranks.indexOf(a.category) - ranks.indexOf(b.category));
  }
  if (!matches.length) return '<p class="empty">沒有符合條件的舊紀錄。</p>';
  return `<ul class="copy-results">${matches.slice(0, 4).map(record => `
    <li><button class="text-button" type="button" data-fill-record="${record.id}"><span>${record.problem}</span><small>${record.equipment} · ${shortDate(record.date)} · ${record.category}</small>${icon("right")}</button></li>`).join("")}</ul>`;
}

function renderCalendar() {
  const monthStart = new Date(Date.UTC(2026, calendarMonth, 1));
  const year = monthStart.getUTCFullYear();
  const month = monthStart.getUTCMonth() + 1;
  const offset = monthStart.getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const length = Math.ceil((offset + days) / 7) * 7;
  const navigation = `<div class="month-controls">
    ${iconButton("left", "上個月", 'data-month="-1"')}<button type="button" class="button" data-month="0">本月</button>${iconButton("right", "下個月", 'data-month="1"')}</div>`;
  const cells = Array.from({length}, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1, index - offset + 1));
    const iso = date.toISOString().slice(0, 10);
    const label = date.getUTCDate();
    const amount = count(records, record => record.date === iso);
    if (date.getUTCMonth() !== month - 1) return `<span class="day other-day" aria-hidden="true">${label}</span>`;
    return `<a class="day heat-${Math.min(amount, 4)}" href="${route("production-records")}" data-chart-filter="date" data-value="${iso}" aria-label="${iso}，${amount} 筆" ${iso === today ? 'aria-current="date"' : ""}>
      <span>${label}</span>${amount ? `<b>${amount}<span> 筆</span></b>` : ""}</a>`;
  }).join("");
  const calendar = `<section class="panel calendar-panel">
    <div class="calendar-heading"><h2>${year} 年 ${month} 月</h2>${navigation}</div>
    <div class="calendar-grid">${["日","一","二","三","四","五","六"].map(day => `<div class="weekday">${day}</div>`).join("")}${cells}</div>
    <div class="calendar-legend"><span>較少</span>${[0, 1, 2, 3, 4].map(level => `<i class="heat-${level}"></i>`).join("")}<span>較多</span></div></section>`;
  return `${pageHeader("日曆")}${calendar}`;
}


function updateLayout() {
  const [layout, screen, width, theme] = location.hash.slice(1).split("/");
  const next = {
    layout: ["A", "B", "C"].includes(layout) ? layout : "A",
    screen: Object.hasOwn(screens, screen) ? screen : "personal-today",
    width: width === "mobile" ? "mobile" : "desktop",
    theme: theme === "dark" ? "dark" : "light",
  };
  const screenChanged = next.screen !== state.screen;
  Object.assign(state, next);
  if (location.hash !== route()) history.replaceState(null, "", route());
  for (const [key, value] of Object.entries(state)) controls.elements[key].value = value;
  stage.dataset.width = state.width;
  stage.dataset.theme = state.theme;
  app.dataset.layout = state.layout;
  app.dataset.workspace = workspace();
  renderApp();
  if (screenChanged) window.scrollTo(0, 0);
}

function renderApp() {
  app.innerHTML = shell(screens[state.screen][2]());
}

function openEditor(kind, index) {
  const isTodo = kind === "todo";
  const inputs = isTodo ? renderTodoEditor(todos[index]) : renderLogEditor(logs[index]);
  app.querySelector(`#${kind}-editor`).innerHTML = inputs;
  app.querySelector(`#${kind}-dialog-title`).textContent = isTodo ? (index < 0 ? "新增待辦" : "編輯待辦") : "編輯日誌";
  app.querySelector(`#${kind}-dialog`).showModal();
}

function renderTodoEditor(todo = [today, projects[0], "", "未開始", "", "", ""]) {
  const [created, project, content, status, due, done, note] = todo;
  return `<label class="field"><span>內容</span><input value="${escapeText(content)}" required></label>
    <div class="field-grid"><label class="field"><span>專案</span><input list="task-projects" value="${project}"></label>
      <datalist id="task-projects">${selectOptions(projects)}</datalist>
      <label class="field"><span>狀態</span><select>${selectOptions(["未開始", "進行中", "等待中", "完成", "取消"], status)}</select></label>
      ${[["建立日", created], ["期限", due], ["完成日", done]].map(([label, date]) => `<label class="field"><span>${label}</span><input type="date" value="${date}"></label>`).join("")}</div>
    <label class="field"><span>備註</span><textarea rows="2">${escapeText(note)}</textarea></label>
    <div class="form-actions"><button class="button primary" type="submit">儲存</button></div>`;
}

function renderLogEditor([date, period, project, content, note]) {
  return `<div class="field-grid"><label class="field"><span>日期</span><input type="date" value="${date}"></label>
    <label class="field"><span>時段</span><select>${selectOptions(["上午", "下午", "晚上"], period)}</select></label></div>
    <label class="field"><span>專案</span><input value="${project}"></label>
    <label class="field"><span>內容</span><textarea rows="2" required>${escapeText(content)}</textarea></label>
    <label class="field"><span>問題／明日計畫</span><textarea rows="2">${escapeText(note)}</textarea></label>
    <div class="form-actions">${action("trash", "刪除", "danger-button")}<button class="button primary" type="submit">儲存</button></div>`;
}

let noteTimer;
function showNote() {
  const note = app.querySelector(".preview-note");
  note.hidden = false;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { note.hidden = true; }, 2200);
}

function chooseButton(button) {
  const group = button.closest('[role="group"]');
  for (const item of group.querySelectorAll("button")) item.setAttribute("aria-pressed", item === button);
}

function updateResults() {
  if (selectedRecord !== -1 && !filteredRecords().some(record => record.id === selectedRecord)) {
    selectedRecord = filteredRecords()[0]?.id ?? -1;
  }
  app.querySelector("#record-results").innerHTML = recordResults();
}

function updateFilters(keepInput = false) {
  if (keepInput) {
    app.querySelector("#record-status").innerHTML = recordSegments("status", statuses, glyph);
    app.querySelector("#record-severity").innerHTML = recordSegments("severity", severityNames, index => `<i class="sev-marker sev-${severityClasses[index]}"></i>`);
    for (const [key, label, values] of [["equipment", "設備", Object.keys(equipmentMap)], ["category", "分類", categories]]) {
      const filter = app.querySelector(`#filter-${key}`);
      filter.outerHTML = multiFilter(key, label, values, filter.open);
    }
  } else {
    const open = Object.fromEntries(["equipment", "category"].map(name => [name, app.querySelector(`#filter-${name}`).open]));
    app.querySelector(".filter-body").outerHTML = recordFilters(open);
  }
  updateResults();
}

function applyChartFilter(name, value) {
  Object.assign(filters, { status: -1, severity: -1, equipment: [], category: [], from: "", to: "", query: "", reverse: false });
  if (name === "status" || name === "severity") filters[name] = Number(value);
  if (name === "equipment" || name === "category") filters[name] = [value];
  if (name === "date") filters.from = filters.to = value;
  selectedRecord = filteredRecords()[0]?.id ?? -1;
}

function updateMapping(equipment) {
  const key = equipment.trim().toUpperCase();
  const [code, material] = Object.hasOwn(equipmentMap, key) ? equipmentMap[key] : ["—", "—"];
  app.querySelector("#product-code").textContent = code;
  app.querySelector("#material").textContent = material;
}

function updateSuggestion(form, autoSelect) {
  const value = form.elements.minutes.value;
  const minutes = Number(value);
  const suggestion = value && Number.isInteger(minutes) && minutes >= 0
    ? severityNames.find((_, index) => minutes <= [10, 15, 20, Infinity][index]) : "";
  app.querySelector("#severity-hint").textContent = suggestion
    ? `依耗時建議為「${suggestion}」，可自行調整。` : "輸入耗時後顯示嚴重度建議。";
  if (suggestion && autoSelect) form.elements.severity.value = suggestion;
}

function fillRecord(index) {
  const record = records[index];
  const form = app.querySelector("#new-record");
  const values = { ...record, severity: severityNames[record.severity] };
  for (const key of ["equipment", "category", "problem", "minutes", "severity", "handling", "cause"]) form.elements[key].value = values[key];
  updateMapping(record.equipment);
  updateSuggestion(form, false);
}

function handleSegment(button) {
  const { segment, value } = button.dataset;
  chooseButton(button);
  switch (segment) {
    case "todo":
      todoView = value;
      app.querySelector("#todo-rows").innerHTML = todoRows();
      break;
    case "range":
      range = value;
      app.querySelector("#screen-content").innerHTML = renderDashboard();
      app.querySelector(`[data-segment="range"][data-value="${value}"]`).focus();
      break;
    case "status":
    case "severity":
      filters[segment] = Number(value);
      updateFilters();
      app.querySelector(`[data-segment="${segment}"][data-value="${value}"]`).focus();
      break;
    case "copy":
      updateCopyResults();
      break;
  }
}

function updateCopyResults() {
  const mode = app.querySelector('[data-segment="copy"][aria-pressed="true"]').dataset.value;
  app.querySelector("#copy-results").innerHTML = copyResults(app.querySelector("#copy-search").value, mode);
}

controls.addEventListener("change", () => {
  const values = Array.from(controls.querySelectorAll("select"), control => control.value);
  location.hash = values.join("/");
});

app.addEventListener("click", event => {
  const button = event.target.closest("button, a");
  if (!button) return;
  const data = button.dataset;
  if (button.hasAttribute("data-preview")) showNote();
  if (data.open) app.querySelector(`#${data.open}`).showModal();
  if (button.hasAttribute("data-close")) button.closest("dialog").close();
  if (button.matches("dialog a[href]")) button.closest("dialog").close();
  if (data.project) {
    chooseButton(button);
    app.querySelector("#quick-content").focus();
  }
  if (data.logFrom) {
    const todo = todos[Number(data.logFrom)];
    const input = app.querySelector("#quick-content");
    input.value = todo[2];
    chooseButton(app.querySelector(`[data-project="${todo[1]}"]`));
    input.focus();
  }
  if (data.editTodo) openEditor("todo", Number(data.editTodo));
  if (data.editLog) openEditor("log", Number(data.editLog));
  if (data.segment) handleSegment(button);
  if (data.chartFilter) applyChartFilter(data.chartFilter, data.value);
  if (data.record) {
    selectedRecord = Number(data.record);
    updateResults();
    const focusTarget = button.matches(".record-row")
      ? app.querySelector(`.record-row[data-record="${data.record}"]`)
      : Array.from(app.querySelectorAll(".detail-nav button")).find(item => item.ariaLabel === button.ariaLabel && !item.disabled);
    (focusTarget ?? app.querySelector(".record-row"))?.focus({ preventScroll: true });
  }
  if (button.matches(".filter-toggle")) {
    button.setAttribute("aria-expanded", button.closest(".filter-card").classList.toggle("expanded"));
  }
  if (button.id === "record-sort") {
    filters.reverse = !filters.reverse;
    button.textContent = `日期 ${filters.reverse ? "舊 → 新" : "新 → 舊"}`;
    updateResults();
  }
  if (data.month) {
    calendarMonth = data.month === "0" ? 11 : calendarMonth + Number(data.month);
    app.querySelector("#screen-content").innerHTML = renderCalendar();
    app.querySelector(`[data-month="${data.month}"]`).focus();
  }
  if (data.fillRecord) {
    fillRecord(Number(data.fillRecord));
    app.querySelector(".copy-picker").open = false;
    app.querySelector('#new-record [name="equipment"]').focus();
  }
  if (data.copyRecord) {
    window.addEventListener("hashchange", () => fillRecord(Number(data.copyRecord)), { once: true });
  }
});

app.addEventListener("change", event => {
  const input = event.target;
  if (input.id === "todo-project") {
    todoProject = input.value;
    app.querySelector("#todo-rows").innerHTML = todoRows();
  }
  if (input.dataset.multi) {
    const name = input.dataset.multi;
    const value = input.value;
    filters[name] = input.checked ? [...filters[name], value] : filters[name].filter(item => item !== value);
    updateFilters(true);
    app.querySelector(`[data-multi="${name}"][value="${value}"]`).focus();
  }
  if (input.dataset.dateFilter) {
    filters[input.dataset.dateFilter] = input.value;
    updateFilters(true);
  }
  if (input.hasAttribute("data-preview-check")) showNote();
});

app.addEventListener("input", event => {
  const input = event.target;
  if (input.id === "log-search") app.querySelector("#log-groups").innerHTML = logGroups(input.value);
  if (input.id === "copy-search") updateCopyResults();
  if (input.id === "record-search") {
    filters.query = input.value;
    updateFilters(true);
  }
  if (input.form?.id === "new-record") {
    if (input.name === "equipment") updateMapping(input.value);
    if (input.name === "minutes") updateSuggestion(input.form, true);
  }
});

app.addEventListener("submit", event => {
  if (!event.target.matches("[data-static-form]")) return;
  event.preventDefault();
  event.target.closest("dialog")?.close();
  showNote();
});

app.addEventListener("reset", event => {
  if (event.target.id !== "new-record") return;
  event.preventDefault();
  for (const name of ["equipment", "category", "problem", "minutes", "handling", "cause"]) event.target.elements[name].value = "";
  for (const name of ["date", "time"]) event.target.elements[name].value = event.target.elements[name].defaultValue;
  event.target.elements.shift.selectedIndex = 0;
  event.target.elements.severity.selectedIndex = 0;
  event.target.querySelector(".photo-entry input").value = "";
  chooseButton(event.target.querySelector('[data-segment="new-status"]'));
  updateMapping("");
  updateSuggestion(event.target, false);
});

window.addEventListener("hashchange", updateLayout);
updateLayout();



