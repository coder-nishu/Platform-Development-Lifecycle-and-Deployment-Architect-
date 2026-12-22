/* Saves everything in this browser. IndexedDB is the main store; the exam in progress is also
   mirrored to localStorage, because that write completes even while the window is closing. */
var Store = (function () {
  'use strict';
  const LIVE = 'msep.live', FALLBACK = 'msep.kv.';
  const cache = new Map();
  let db = null, onError = () => {};

  const local = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* storage blocked */ } }
  };

  function open() {
    return new Promise(resolve => {
      let req;
      try { req = indexedDB.open('my-salesforce-exam-prep', 1); } catch (e) { return resolve(null); }
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => resolve(null);
    });
  }

  function write(work) {
    return new Promise(resolve => {
      const tx = db.transaction('kv', 'readwrite');
      work(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => { onError(); resolve(false); };
    });
  }

  async function init(errorHandler) {
    onError = errorHandler || onError;
    db = await open();
    if (db) {
      await new Promise(resolve => {
        const req = db.transaction('kv').objectStore('kv').openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return resolve();
          cache.set(c.key, c.value);
          c.continue();
        };
        req.onerror = () => { onError(); resolve(); };
      });
    } else {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k.startsWith(FALLBACK)) cache.set(k.slice(FALLBACK.length), JSON.parse(localStorage.getItem(k)));
        }
      } catch (e) { onError(); }
    }
    try {
      const live = JSON.parse(local.get(LIVE));
      const saved = live && cache.get('attempt:' + live.id);
      if (live && !(saved && (saved.finishedAt || saved.savedAt >= live.savedAt))) set('attempt:' + live.id, live);
    } catch (e) { local.del(LIVE); }
  }

  function set(key, value) {
    cache.set(key, value);
    if (db) return write(s => s.put(JSON.parse(JSON.stringify(value)), key));
    if (!local.set(FALLBACK + key, JSON.stringify(value))) onError();
    return Promise.resolve();
  }

  function del(key) {
    cache.delete(key);
    if (db) return write(s => s.delete(key));
    local.del(FALLBACK + key);
    return Promise.resolve();
  }

  const get = (key, otherwise) => cache.has(key) ? cache.get(key) : otherwise;
  const list = prefix => [...cache].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);

  /* ---- attempts ---- */
  function saveAttempt(a) {
    a.savedAt = Date.now();
    if (a.finishedAt) local.del(LIVE); else local.set(LIVE, JSON.stringify(a));
    return set('attempt:' + a.id, a);
  }
  function removeAttempt(id) {
    const live = local.get(LIVE);
    if (live && live.includes('"id":"' + id + '"')) local.del(LIVE);
    return del('attempt:' + id);
  }

  /* ---- backup ---- */
  const all = () => Object.fromEntries(cache);
  async function replaceAll(data) {
    local.del(LIVE);
    const old = [...cache.keys()];
    cache.clear();
    for (const [k, v] of Object.entries(data)) cache.set(k, v);
    if (db) return write(s => { s.clear(); for (const [k, v] of cache) s.put(v, k); });
    old.forEach(k => local.del(FALLBACK + k));
    for (const [k, v] of cache) if (!local.set(FALLBACK + k, JSON.stringify(v))) onError();
  }

  return { init, get, set, del, list, saveAttempt, removeAttempt, all, replaceAll, local };
})();
