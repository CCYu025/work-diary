import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const iterator = values => {
  const queue = [...values];
  return { hasNext: () => queue.length > 0, next: () => queue.shift() };
};

class Blob {
  constructor(value, mimeType, name) {
    this.bytes = Buffer.from(value);
    this.mimeType = mimeType;
    this.name = name;
  }

  getBytes() { return [...this.bytes]; }
  getDataAsString() { return this.bytes.toString('utf8'); }
}

export function createFakes() {
  const state = {
    now: Date.parse('2026-01-10T00:00:00Z'), locked: false, timeout: false,
    owner: true, activeEmail: 'owner' + '@' + 'example.com', failWrite: () => false,
    failPropertyWrite: () => false, fetchStatus: () => null, uploadStatus: () => 200,
    loseUploadResponse: false, calls: [], costs: {},
  };
  const properties = new Map();
  const cache = new Map();
  const nodes = new Map();
  let nextId = 0;

  function record(service, method, key) {
    state.calls.push({ service, method, key, locked: state.locked });
    state.now += state.costs[method] ?? 0;
  }

  class Node {
    constructor(name, parent) {
      this.name = name;
      this.parents = parent ? [parent] : [];
      this.id = 'node-' + ++nextId;
      nodes.set(this.id, this);
      this.createdAt = state.now;
      this.trashed = false;
      parent?.children.push(this);
    }

    getName() { record('drive', 'getName'); return this.name; }
    getId() { record('drive', 'getId'); return this.id; }
    getParents() { record('drive', 'getParents'); return iterator(this.parents); }
    getDateCreated() { record('drive', 'getDateCreated'); return new Date(this.createdAt); }
    isTrashed() { record('drive', 'isTrashed'); return this.trashed; }
    setTrashed(value) { record('drive', 'setTrashed'); this.trashed = value; }
  }

  class File extends Node {
    constructor(blob, parent) {
      super(blob.name, parent);
      this.blob = blob;
    }

    getBlob() { record('drive', 'getBlob'); return this.blob; }
    getMimeType() { record('drive', 'getMimeType'); return this.blob.mimeType; }
    setContent(text) {
      record('drive', 'setContent');
      if (state.failWrite(this.name, text)) throw Error('fake write failure');
      this.blob = new Blob(text, this.blob.mimeType, this.name);
    }

    moveTo(folder) {
      record('drive', 'moveTo');
      for (const parent of this.parents) parent.children = parent.children.filter(node => node !== this);
      this.parents = [folder];
      folder.children.push(this);
    }
  }

  class Folder extends Node {
    children = [];

    folders() { return this.children.filter(node => node instanceof Folder && !node.trashed); }
    files() { return this.children.filter(node => node instanceof File && !node.trashed); }
    getFolders() { record('drive', 'getFolders'); return iterator(this.folders()); }
    getFiles() { record('drive', 'getFiles'); return iterator(this.files()); }
    getFoldersByName(name) { record('drive', 'getFoldersByName'); return iterator(this.folders().filter(node => node.name === name)); }
    getFilesByName(name) { record('drive', 'getFilesByName'); return iterator(this.files().filter(node => node.name === name)); }
    createFolder(name) { record('drive', 'createFolder'); return new Folder(name, this); }
    createFile(value, text, mime) {
      record('drive', 'createFile');
      const blob = typeof value === 'string' ? new Blob(text, mime, value) : value;
      if (state.failWrite(blob.name, text)) throw Error('fake write failure');
      return new File(blob, this);
    }
  }

  const root = new Folder('TEST');
  properties.set('ROOT_FOLDER_ID', root.id);
  properties.set('PAGES_ORIGIN', 'https://example.github.io');
  properties.set('PAGES_PATH', '/spike/');
  function available(node) {
    return !node.trashed && node.parents.every(available);
  }

  function response(status, value, bytes = []) {
    return {
      getResponseCode: () => status, getContent: () => bytes,
      getContentText: () => JSON.stringify(value),
    };
  }

  function upload(request, url) {
    const match = /^multipart\/related; boundary=(spike-[\w-]+)$/.exec(request.contentType);
    if (request.method !== 'post' || !match || url.search !== '?uploadType=multipart&fields=id' || !state.locked) {
      throw Error('unexpected fake Drive upload request');
    }
    const [, boundary] = match;
    const body = Buffer.from(request.payload);
    const prefix = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n';
    const divider = '\r\n--' + boundary + '\r\nContent-Type: image/jpeg\r\n\r\n';
    const suffix = '\r\n--' + boundary + '--\r\n';
    const media = body.indexOf(divider, prefix.length);
    if (media < 0 || !body.subarray(0, prefix.length).equals(Buffer.from(prefix))
      || !body.subarray(-suffix.length).equals(Buffer.from(suffix))) throw Error('unexpected fake multipart payload');
    const { name, parents, mimeType, appProperties } = JSON.parse(body.subarray(prefix.length, media));
    const dir = nodes.get(parents?.[0]);
    if (!(dir instanceof Folder) || !available(dir)) return response(404, {});
    if (parents.length !== 1 || mimeType !== 'image/jpeg' || boundary !== 'spike-' + appProperties?.spikeUpload
      || !/^\d{8}$/.test(dir.name) || !['照片', '縮圖'].includes(dir.parents[0]?.name)) {
      throw Error('unexpected fake Drive upload metadata');
    }
    const status = state.uploadStatus(dir.parents[0].name === '縮圖' ? 'thumb' : 'full', name);
    if (status < 200 || status >= 300) return response(status, {});
    const file = new File(new Blob(body.subarray(media + divider.length, -suffix.length), mimeType, name), dir);
    file.appProperties = appProperties;
    return response(status, { id: file.id });
  }

  const services = {
    ScriptApp: {
      getOAuthToken() {
        record('script', 'getOAuthToken');
        return 'fake-drive-token';
      },
    },
    UrlFetchApp: {
      fetchAll(requests) {
        record('fetch', 'fetchAll', requests.length);
        const results = requests.map(request => {
          const url = new URL(request.url);
          if (url.origin !== 'https://www.googleapis.com' || request.headers.Authorization !== 'Bearer fake-drive-token'
            || !request.muteHttpExceptions || request.followRedirects !== false) throw Error('unexpected fake Drive request');
          if (url.pathname === '/upload/drive/v3/files') return upload(request, url);
          if (url.pathname === '/drive/v3/files') {
            const query = url.searchParams.get('q');
            const marker = /appProperties has \{ key='spikeUpload' and value='([\w-]+)' \}/.exec(query)?.[1];
            const parents = [...query.matchAll(/'([\w-]+)' in parents/g)].map(match => match[1]);
            if (!marker || parents.length !== 2 || url.searchParams.get('fields') !== 'files(id)') throw Error('unexpected upload lookup');
            const files = [...nodes.values()].filter(node => node.appProperties?.spikeUpload === marker
              && available(node) && parents.includes(node.parents[0]?.id));
            return response(200, { files: files.map(({ id }) => ({ id })) });
          }
          const match = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
          if (!match || url.search !== '?alt=media') throw Error('unexpected fake Drive download request');
          const id = decodeURIComponent(match[1]);
          const file = nodes.get(id);
          const status = state.fetchStatus(id) ?? (file instanceof File && available(file) ? 200 : 404);
          return response(status, {}, [...(file?.blob?.bytes ?? [])]);
        });
        if (state.loseUploadResponse && requests.some(request => request.method === 'post')) throw Error('lost upload response');
        return results;
      },
    },
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [state.now])); }
      static now() { return state.now; }
    },
    DriveApp: {
      getFolderById(id) {
        record('drive', 'getFolderById', id);
        const node = nodes.get(id);
        if (!(node instanceof Folder)) throw Error('unknown folder');
        return node;
      },
      getFileById(id) {
        record('drive', 'getFileById', id);
        const node = nodes.get(id);
        if (!(node instanceof File)) throw Error('unknown file');
        return node;
      },
    },
    LockService: {
      getUserLock() {
        return {
          tryLock() {
            record('metrics-lock', 'tryLock');
            if (state.metricsLocked) return false;
            state.metricsLocked = true;
            return true;
          },
          releaseLock() { state.metricsLocked = false; },
        };
      },
      getScriptLock() {
        return {
          tryLock(ms) {
            record('lock', 'tryLock');
            state.waitedFor = ms;
            if (state.timeout || state.locked) return false;
            state.locked = true;
            return true;
          },
          releaseLock() { state.locked = false; },
        };
      },
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => {
          record('properties', 'getProperty', key);
          return properties.get(key) ?? null;
        },
        getProperties: () => {
          record('properties', 'getProperties');
          return Object.fromEntries(properties);
        },
        setProperty: (key, value) => {
          record('properties', 'setProperty', key);
          if (state.failPropertyWrite(key, value)) throw Error('fake property write failure');
          properties.set(key, value);
        },
        setProperties: data => {
          record('properties', 'setProperties');
          if (Object.entries(data).some(([key, value]) => state.failPropertyWrite(key, value))) {
            throw Error('fake property write failure');
          }
          for (const [key, value] of Object.entries(data)) properties.set(key, value);
        },
        deleteProperty: key => {
          record('properties', 'deleteProperty', key);
          properties.delete(key);
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get(key) {
          record('cache', 'get', key);
          const item = cache.get(key);
          return item && item.expiresAt > state.now ? item.value : null;
        },
        put(key, value, seconds) {
          record('cache', 'put', key);
          if (Buffer.byteLength(value) > 100 * 1024) throw Error('fake cache value too large');
          cache.set(key, { value, expiresAt: state.now + seconds * 1000 });
        },
        remove(key) {
          record('cache', 'remove', key);
          cache.delete(key);
        },
      }),
    },
    console: { info: message => record('log', 'info', message) },
    Utilities: {
      Charset: { UTF_8: 'UTF-8' },
      DigestAlgorithm: { SHA_256: 'SHA-256' },
      computeDigest: (_, value) => [...createHash('sha256')
        .update(typeof value === 'string' ? value : Buffer.from(value)).digest()].map(byte => byte << 24 >> 24),
      getUuid: randomUUID,
      newBlob: (bytes, mime, name) => new Blob(bytes, mime, name),
      base64Decode: value => [...Buffer.from(value, 'base64')],
      base64Encode: value => Buffer.from(value).toString('base64'),
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => state.owner ? state.activeEmail : '' }),
      getEffectiveUser: () => ({ getEmail: () => state.activeEmail }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: text => ({ text, setMimeType() { return this; } }),
    },
    HtmlService: { createHtmlOutput: text => ({ text }) },
  };
  return { state, services, root, properties, cache, outside: new Folder('Outside') };
}

export function loadGas(services = {}, withMain = false) {
  const context = vm.createContext(services);
  for (const name of withMain ? ['lib.js', 'validate.js', 'diary.js', 'metrics.js', 'main.js'] : ['lib.js']) {
    const source = readFileSync(new URL(name, import.meta.url), 'utf8');
    new vm.Script(source, { filename: name }).runInContext(context);
  }
  return context;
}
