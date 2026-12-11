export const projects = ['模具保養', '製程改善', '教育訓練', '例行巡檢'];
export const todoStatuses = ['未開始', '進行中', '等待中', '完成', '取消'];
export const statuses = ['待處理', '追蹤中', '已解決'];
export const severities = ['輕微', '一般', '嚴重', '重大'];
export const categories = ['設備異常', '品質異常', '模具異常', '原料異常', '其他'];

export const equipmentMap = {
  F3: ['PX-318A', '耐衝擊膠料'],
  F4: ['PX-420B', '通用膠料'],
  G5: ['GX-512C', '耐熱膠料'],
  G6: ['GX-612A', '耐熱膠料'],
  RB2: ['', ''],
  原材區: ['', ''],
};

export function dateKey(value = new Date()) {
  const pad = part => String(part).padStart(2, '0');
  return [value.getFullYear(), pad(value.getMonth() + 1), pad(value.getDate())].join('-');
}

export function asDate(date) {
  return new Date(date + 'T12:00:00');
}

export function shiftDay(date, days) {
  const value = asDate(date);
  value.setDate(value.getDate() + days);
  return dateKey(value);
}

export function weekStart(day) {
  return shiftDay(day, -((asDate(day).getDay() + 6) % 7));
}

export function personalData(day) {
  const offset = days => shiftDay(day, days);
  const todos = [
    [1, projects[0], '更新 F4 模具保養點檢表', '進行中', offset(-2), '', '補上冷卻水路檢查項目'],
    [2, projects[1], '彙整 G5 試模的首件量測結果', '等待中', offset(1), '', '等品保回傳尺寸報告'],
    [3, projects[2], '確認換模作業指導書版次', '未開始', offset(-1), '', ''],
    [4, projects[3], '整理本週交班注意事項', '未開始', day, '', ''],
    [5, projects[0], '完成 F3 模具保養與復歸確認', '完成', day, day, '已更新點檢表'],
    [6, projects[1], '安排舊版治具試作', '取消', offset(-3), '', '改用現行治具'],
  ].map(([id, project, title, status, due, completed, note]) => (
    { id, project, title, status, due, completed, note, created: offset(-7 + id) }
  ));
  const logs = [
    [1, day, '14:00', '16:30', projects[1], '完成 G5 試模，記錄三組首件量測值。', '明天確認尺寸公差。'],
    [2, day, '08:00', '09:15', projects[0], '檢查 F3 冷卻水路，清潔接頭並確認流量。', ''],
    [3, day, '', '', projects[3], '巡查成型區設備，確認點檢表與交班紀錄。', ''],
    [4, offset(-1), '15:00', '16:00', projects[2], '整理新版換模作業指導書。', '確認停機掛牌順序。'],
    [5, offset(-1), '09:00', '10:20', projects[1], '比對 G5 試模條件，完成首件量測表。', ''],
    [6, offset(-2), '09:30', '10:00', '工治具盤點', '核對治具編號與存放位置。', ''],
  ].map(([id, date, start, end, project, title, note]) => ({ id, date, start, end, project, title, note }));
  return { todos, logs };
}

const events = [
  [12, '2026-12-10', '14:20', '中', 'G5', 0, '冷卻水流量偏低，成型週期延長', 36, 2, 0, '切換備用水路，清理濾網後復機。', '', ['回水端濾網', '清理後流量'], 2],
  [11, '2026-12-10', '10:45', '早', 'F4', 1, '首件外觀出現短射', 18, 1, 0, '隔離首件，待確認射出條件。', '', [], 1],
  [10, '2026-12-10', '08:15', '早', 'F3', 2, '頂針回位不完全', 12, 1, 2, '清潔頂針並重新潤滑。', '頂針座殘留油垢。', ['頂針位置'], 1],
  [9, '2026-12-05', '16:25', '中', 'G6', 0, '油壓泵浦出現異音', 52, 3, 1, '更換泵浦並試車。', '', ['泵浦接頭'], 1],
  [8, '2026-12-09', '11:10', '早', 'F4', 1, '成品邊緣有毛邊', 8, 0, 2, '調整鎖模壓力。', '鎖模參數偏低。', [], 1],
  [7, '2026-12-09', '09:05', '早', 'F4', 2, '分模面有殘料', 9, 0, 2, '清潔分模面。', '換線時未清潔完全。', [], 1],
  [6, '2026-12-09', '02:45', '晚', 'G5', 0, '輸送帶感測器未復歸', 25, 1, 2, '重新校正感測器。', '支架偏移。', ['感測器'], 1],
  [5, '2026-12-08', '13:30', '中', '原材區', 3, '料桶標籤與批號不符', 22, 1, 0, '暫停領料並核對批號。', '', ['料桶標籤'], 1],
  [4, '2026-12-08', '07:45', '早', 'F3', 1, '射出件色澤偏淡', 14, 1, 2, '核對配料比例。', '', [], 1],
  [3, '2026-12-07', '06:20', '晚', 'RB2', 4, '取件位置偏移', 7, 0, 2, '微調取件位置。', '', [], 1],
  [2, '2026-12-04', '09:30', '早', 'G5', 0, '冷卻水流量偏低，成型週期延長', 30, 2, 2, '清理過濾器並確認出水。', '過濾器積垢。', ['過濾器'], 2],
  [1, '2026-11-30', '15:40', '中', 'G6', 2, '模具定位銷磨損', 60, 2, 2, '換上備品後確認定位。', '', ['定位銷'], 1],
  [13, '2026-12-03', '08:30', '早', 'RB2', 4, '重複登錄取件位置偏移', 7, 0, 2, '', '', ['取件位置'], 1],
  [14, '2026-12-02', '16:30', '晚', 'F3', 0, '感測器暫態警報', 5, 0, 2, '', '', [], 1],
  [15, '2026-12-11', '08:10', '早', 'F3', 0, '輸送帶啟動後短暫停頓', 9, 0, 2, '確認感測器位置後復機。', '', [], 1],
];

const records = events.map(([id, date, time, shift, equipment, category, problem, minutes, severity, status, handling, cause, photos, repeats]) => ({
  id, date, time, shift, equipment, category: categories[category], problem, minutes,
  severity: severities[severity], status: statuses[status], handling, cause, photos, repeats,
  productCode: equipmentMap[equipment]?.[0] || null,
  materialCategory: equipmentMap[equipment]?.[1] || null,
  updatedAt: id === 12 ? '2026-12-11T00:40:00.000Z' : null,
}));

const deletedIds = new Set([13, 14]);
export const lineRecords = records.filter(record => !deletedIds.has(record.id));
export const trashRecords = records.filter(record => deletedIds.has(record.id));
