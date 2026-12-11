export const isTodoOpen = item => Boolean(item) && !['完成', '取消'].includes(item.status);
export const isOverdue = (item, day) => isTodoOpen(item) && Boolean(item.due) && item.due < day;

export function todoStatusCounts(items, day) {
  const open = items.filter(isTodoOpen);
  return [
    ['逾期', open.filter(item => isOverdue(item, day)).length],
    ...['進行中', '等待中', '未開始'].map(status => [status, open.filter(item => item.status === status).length]),
  ].filter(([, count]) => count > 0);
}

export function sortTodos(items, day) {
  return items.slice().sort((a, b) => {
    const aOpen = isTodoOpen(a);
    const bOpen = isTodoOpen(b);
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    if (!aOpen) return (b.completed || '').localeCompare(a.completed || '') || b.id - a.id;
    return Number(isOverdue(b, day)) - Number(isOverdue(a, day)) ||
      (a.due || '9999').localeCompare(b.due || '9999') ||
      (a.created || '').localeCompare(b.created || '') || a.id - b.id;
  });
}

export function sortLogs(items) {
  return items.slice().sort((a, b) => b.date.localeCompare(a.date) ||
    (a.start || '99:99').localeCompare(b.start || '99:99') || a.id - b.id);
}
