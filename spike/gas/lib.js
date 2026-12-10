const DAY_MS = 24 * 60 * 60 * 1000;
const ENROLL_MS = 10 * 60 * 1000;
const DEVICE_MS = 90 * DAY_MS;
const REQUEST_MS = 7 * DAY_MS;
const REQUEST_LIMIT = 500;

function fail_(code, message) {
  throw Object.assign(new Error(message), { apiCode: code });
}

function isObject_(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hashHex_(value, digest) {
  return Array.from(digest(value), byte => (byte & 255).toString(16).padStart(2, '0')).join('');
}

function sameHash_(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}

function consumeCode_(codes, hash, now) {
  const index = codes.findIndex(code => code.expiresAt > now && sameHash_(code.hash, hash));
  if (index < 0) return false;
  codes.splice(index, 1);
  return true;
}

function recentRequests_(entries, now) {
  return entries.filter(entry => now - entry.at < REQUEST_MS).slice(-REQUEST_LIMIT);
}

function orderedPayload_(obj, meta, keys) {
  const payload = { _meta: meta };
  for (const key of keys) payload[key] = obj[key] ?? [];
  for (const [key, value] of Object.entries(obj)) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) Object.defineProperty(payload, key, { value, enumerable: true });
  }
  return payload;
}

function formatPersonal(obj, { now = new Date().toISOString(), example = false } = {}) {
  if (example) {
    // The checked-in example was laid out by hand, with each record on one line.
    const inlineRecord = record => '{ ' + Object.entries(record).map(([key, value]) =>
      JSON.stringify(key) + ': ' + JSON.stringify(value)).join(', ') + ' }';
    const fields = Object.entries(obj).map(([key, value]) => {
      let body = JSON.stringify(value, null, 2).replace(/\n/g, '\n  ');
      if (key === 'projects') body = '[' + value.map(item => JSON.stringify(item)).join(', ') + ']';
      if ((key === 'todos' || key === 'logs') && value.length) {
        body = '[\n' + value.map(record => '    ' + inlineRecord(record)).join(',\n') + '\n  ]';
      }
      return '  ' + JSON.stringify(key) + ': ' + body;
    });
    return '{\n' + fields.join(',\n') + '\n}\n';
  }
  const meta = { schemaVersion: '1.0', app: '個人工作日誌', ...obj._meta };
  Object.assign(meta, { schemaVersion: '1.0', app: '個人工作日誌', savedAt: now });
  return JSON.stringify(orderedPayload_(obj, meta, ['projects', 'todos', 'logs']), null, 2);
}

function formatProduction(obj, { now = new Date().toISOString(), example = false } = {}) {
  if (example) return JSON.stringify(obj, null, 2) + '\n';
  const meta = { schemaVersion: '1.2', app: '產線日誌', ...obj._meta };
  Object.assign(meta, { schemaVersion: '1.2', exportedAt: now });
  return JSON.stringify(orderedPayload_(obj, meta, ['records', 'equipmentMap']), null, 2);
}

function photoDate_(date) {
  if (typeof date !== 'string' || !/^(?:\d{8}|\d{4}-\d{2}-\d{2})$/.test(date)) return null;
  const compact = date.replace(/-/g, '');
  const iso = compact.slice(0, 4) + '-' + compact.slice(4, 6) + '-' + compact.slice(6);
  const parsed = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? compact : null;
}

function photoName_(name) {
  return typeof name === 'string' && name.length <= 240 && !name.includes('..') && /^[\w.一-鿿-]+\.jpe?g$/i.test(name);
}

function uploadName_(name) {
  if (typeof name !== 'string' || !name || name.length > 230 || /[/\\]/.test(name)) {
    fail_('BAD_REQUEST', '照片檔名不合法');
  }
  const cleaned = name.replace(/[^\w.一-鿿-]+/g, '_').replace(/\.{2,}/g, '.');
  if (!photoName_(cleaned)) fail_('BAD_REQUEST', '請提供 JPEG 檔名');
  return cleaned;
}

function uniquePhotoName_(name, exists) {
  const dot = name.lastIndexOf('.');
  for (let i = 1, candidate = name; ; i++) {
    if (!exists(candidate)) return candidate;
    candidate = name.slice(0, dot) + '-' + i + name.slice(dot);
  }
}

function photoReferences_(records) {
  const references = new Set();
  for (const record of records) {
    for (const name of record.photos ?? []) references.add(photoDate_(record.date) + '/' + name);
  }
  return references;
}

function orphanMinAgeMs_(props) {
  // R5: Enforce the 24-hour minimum in every environment except explicitly configured TEST.
  if (props.getProperty('ENV') !== 'TEST') return DAY_MS;
  const minutes = props.getProperty('ORPHAN_MIN_AGE_MINUTES')?.trim();
  const milliseconds = Number(minutes) * 60 * 1000;
  return minutes && Number.isFinite(milliseconds) && milliseconds >= 0 ? milliseconds : DAY_MS;
}

function isOrphan_(item, references, now, maintenance, minAgeMs = DAY_MS) {
  return !maintenance && now - item.createdAt >= minAgeMs && !references.has(item.date + '/' + item.name);
}

function insideRoot_(node, rootId, idOf, parentsOf, seen = new Set()) {
  const id = idOf(node);
  if (id === rootId) return true;
  if (seen.has(id)) return false;
  const parents = parentsOf(node);
  const nextSeen = new Set(seen).add(id);
  return parents.length > 0 && parents.every(parent => insideRoot_(parent, rootId, idOf, parentsOf, nextSeen));
}
