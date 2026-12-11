function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('work-diary-preview-test', 1);
    request.onupgradeneeded = () => {
      for (const name of ['snapshots', 'metrics', 'cleanup']) request.result.createObjectStore(name);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('本機儲存空間被其他分頁鎖住'));
  });
}

async function transaction(name, mode, operate) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const requests = operate(tx.objectStore(name));
      tx.oncomplete = () => resolve(requests.map(request => request.result));
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function stored(name, key) {
  const [value] = await transaction(name, 'readonly', store => [store.get(key)]);
  return value;
}

export async function rows(name, count) {
  const [keys, values] = await transaction(name, 'readonly', store => [
    store.getAllKeys(undefined, count), store.getAll(undefined, count),
  ]);
  return keys.map((key, index) => [key, values[index]]);
}

export function put(name, key, value) {
  return transaction(name, 'readwrite', store => [store.put(value, key)]);
}

export function remove(name, keys) {
  return transaction(name, 'readwrite', store => keys.map(key => store.delete(key)));
}
