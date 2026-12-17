// Állapotkezelés, helyi titkosított gyorsítótár és szinkron a privát GitHub repóval.
//
// Szinkron modell: minden rekordnak van `id` és `updatedAt` mezője, a törlés "sírkő"
// (deleted:true). Szinkronkor letöltjük a távoli állapotot, rekordonként összefésüljük
// (az újabb updatedAt nyer), majd visszaírjuk sha-val. Ütközésnél újrapróbáljuk.
// Így offline módosítás és két eszközről (férj/feleség) egyidejű rögzítés is biztonságos.

import { newKeyContext, keyContextForEnvelope, encryptJson, decryptJson, isEnvelope } from './crypto.js';
import { GitHubFile, ConflictError } from './github.js';

export const COLLECTIONS = ['properties', 'providers', 'payments', 'notes', 'readings'];
const LS_CONFIG = 'rezsi.config';
const LS_CACHE = 'rezsi.cache';
const IDB_NAME = 'rezsi';

export function emptyData() {
  return { schema: 1, properties: [], providers: [], payments: [], notes: [], readings: [] };
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Rekordonkénti összefésülés; az újabb updatedAt nyer, egyenlőségnél a távoli. */
export function mergeData(local, remote) {
  if (!remote) return structuredClone(local);
  if (!local) return structuredClone(remote);
  const out = { schema: Math.max(local.schema || 1, remote.schema || 1) };
  // előre-kompatibilis: az ismeretlen (újabb verzióban bevezetett) gyűjteményeket is megtartjuk
  const extra = [local, remote].flatMap((d) => Object.keys(d).filter((k) => Array.isArray(d[k]) && !COLLECTIONS.includes(k)));
  for (const c of [...COLLECTIONS, ...new Set(extra)]) {
    const map = new Map();
    for (const r of remote[c] || []) map.set(r.id, r);
    for (const r of local[c] || []) {
      const o = map.get(r.id);
      if (!o || (r.updatedAt || 0) > (o.updatedAt || 0)) map.set(r.id, r);
    }
    out[c] = [...map.values()];
  }
  return out;
}

function sameData(a, b) {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}
function normalize(d) {
  const o = {};
  for (const c of COLLECTIONS) o[c] = [...(d[c] || [])].sort((x, y) => (x.id < y.id ? -1 : 1));
  return o;
}

// --- IndexedDB: a "megjegyzett" nem-exportálható kulcs tárolására ---------------
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbOp(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}
const idbGet = (k) => idbOp('readonly', (s) => s.get(k));
const idbSet = (k, v) => idbOp('readwrite', (s) => s.put(v, k));
const idbDel = (k) => idbOp('readwrite', (s) => s.delete(k));

// -------------------------------------------------------------------------------

export class Store {
  constructor(storage = globalThis.localStorage) {
    this.ls = storage;
    this.data = null;          // teljes adat (sírkövekkel együtt)
    this.ctx = null;           // { key, salt, iter }
    this.token = null;
    this.sha = null;
    this.dirty = false;        // van-e még fel nem töltött helyi módosítás
    this.syncState = { status: 'idle', message: '' };
    this.listeners = new Set();
    this.syncTimer = null;
    this.syncing = null;
  }

  // --- konfiguráció ---
  get config() {
    try { return JSON.parse(this.ls.getItem(LS_CONFIG)); } catch { return null; }
  }
  set config(v) { this.ls.setItem(LS_CONFIG, JSON.stringify(v)); }
  get isConfigured() { return !!this.config && !!this.ls.getItem(LS_CACHE); }
  get isGitHub() { return this.config?.mode === 'github'; }
  get unlocked() { return !!this.data; }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this); }
  setSync(status, message = '') { this.syncState = { status, message }; this.emit(); }

  file() {
    const c = this.config;
    return new GitHubFile({ owner: c.owner, repo: c.repo, path: c.path, branch: c.branch || undefined, token: this.token });
  }

  // --- első beállítás ---
  /**
   * @param {{mode:'local'|'github', owner?, repo?, path?, branch?, token?}} cfg
   * @param {string} password
   * @param {object|null} initialData  ha nincs még távoli fájl, ezzel indul
   * @param {boolean} remember
   */
  async setup(cfg, password, initialData, remember) {
    let data = null;
    if (cfg.mode === 'github') {
      this.token = cfg.token;
      const gh = new GitHubFile({ ...cfg, branch: cfg.branch || undefined });
      const remote = await gh.read();
      if (remote) {
        if (!isEnvelope(remote.json)) throw new Error('A távoli fájl nem titkosított rezsi-adat');
        const ctx = await keyContextForEnvelope(password, remote.json);
        try {
          data = await decryptJson(ctx, remote.json);
        } catch {
          throw new Error('Hibás jelszó (a távoli adat nem fejthető vissza)');
        }
        this.ctx = ctx;
        this.sha = remote.sha;
        this.dirty = false;
      }
    }
    if (!data) {
      this.ctx = await newKeyContext(password);
      data = initialData ? structuredClone(initialData) : emptyData();
      this.sha = null;
      this.dirty = cfg.mode === 'github';
    }
    const { token, ...plainCfg } = cfg;
    this.config = plainCfg;
    this.data = data;
    await this.saveCache();
    await this.setRemember(remember);
    this.emit();
    if (this.dirty) this.sync();
  }

  // --- feloldás ---
  async unlock(password, remember) {
    const cache = JSON.parse(this.ls.getItem(LS_CACHE));
    const ctx = await keyContextForEnvelope(password, cache);
    let payload;
    try {
      payload = await decryptJson(ctx, cache);
    } catch {
      throw new Error('Hibás jelszó');
    }
    this.ctx = ctx;
    this.loadPayload(payload);
    await this.setRemember(remember);
    this.emit();
    this.sync();
  }

  /** Megjegyzett kulccsal automatikus feloldás. */
  async tryAutoUnlock() {
    if (!this.isConfigured) return false;
    let saved;
    try { saved = await idbGet('key'); } catch { return false; }
    if (!saved) return false;
    try {
      const cache = JSON.parse(this.ls.getItem(LS_CACHE));
      const payload = await decryptJson(saved, cache);
      this.ctx = saved;
      this.loadPayload(payload);
      this.emit();
      this.sync();
      return true;
    } catch {
      await idbDel('key');
      return false;
    }
  }

  async setRemember(on) {
    try {
      if (on) await idbSet('key', this.ctx); // CryptoKey nem-exportálható, csak ebben a böngészőben használható
      else await idbDel('key');
    } catch { /* privát mód stb. */ }
  }

  loadPayload(p) {
    this.data = p.data;
    this.sha = p.sha || null;
    this.dirty = !!p.dirty;
    this.token = p.token || null;
  }

  lock() {
    this.data = null;
    this.ctx = null;
    this.token = null;
    idbDel('key').catch(() => {});
    this.emit();
  }

  async saveCache() {
    const env = await encryptJson(this.ctx, { data: this.data, sha: this.sha, dirty: this.dirty, token: this.token });
    this.ls.setItem(LS_CACHE, JSON.stringify(env));
  }

  resetDevice() {
    this.ls.removeItem(LS_CONFIG);
    this.ls.removeItem(LS_CACHE);
    idbDel('key').catch(() => {});
    this.data = null;
    this.ctx = null;
    this.token = null;
    this.emit();
  }

  // --- adatelérés ---
  list(coll) {
    return (this.data?.[coll] || []).filter((r) => !r.deleted);
  }
  get(coll, id) {
    return this.list(coll).find((r) => r.id === id);
  }

  async upsert(coll, rec) {
    const now = Date.now();
    const item = { ...rec, id: rec.id || uid(), updatedAt: now };
    if (!item.createdAt) item.createdAt = now;
    const arr = (this.data[coll] ||= []);
    const i = arr.findIndex((r) => r.id === item.id);
    if (i >= 0) arr[i] = item; else arr.push(item);
    await this.changed();
    return item;
  }

  /** Több rekord egyszerre (import). Meglévő id esetén a régi mezők megmaradnak, az újak felülírják. */
  async bulkUpsert(coll, recs) {
    const now = Date.now();
    const arr = (this.data[coll] ||= []);
    const index = new Map(arr.map((r, i) => [r.id, i]));
    for (const rec of recs) {
      const i = index.get(rec.id);
      const old = i != null && !arr[i].deleted ? arr[i] : null;
      const item = { ...(old || {}), ...rec, id: rec.id || uid(), updatedAt: now, createdAt: old?.createdAt || now };
      if (i != null) arr[i] = item; else { index.set(item.id, arr.length); arr.push(item); }
    }
    await this.changed();
  }

  async remove(coll, id) {
    const arr = (this.data[coll] ||= []);
    const i = arr.findIndex((r) => r.id === id);
    if (i >= 0) arr[i] = { id, deleted: true, updatedAt: Date.now() };
    await this.changed();
  }

  /** Teljes adatcsere (pl. import). Minden rekord friss időbélyeget kap, hogy nyerjen az összefésülésnél. */
  async replaceAll(newData, { merge = false } = {}) {
    const now = Date.now();
    const stamped = emptyData();
    for (const c of COLLECTIONS) {
      stamped[c] = (newData[c] || []).map((r) => ({ ...r, id: r.id || uid(), updatedAt: now }));
    }
    if (merge) {
      this.data = mergeData(stamped, this.data);
    } else {
      // a meglévő, újban nem szereplő rekordokat sírkővel töröljük, hogy a szinkron is törölje
      for (const c of COLLECTIONS) {
        const keep = new Set(stamped[c].map((r) => r.id));
        for (const r of this.data[c] || []) if (!keep.has(r.id)) stamped[c].push({ id: r.id, deleted: true, updatedAt: now });
      }
      this.data = stamped;
    }
    await this.changed();
  }

  async changed() {
    this.dirty = this.isGitHub;
    await this.saveCache();
    this.emit();
    if (this.isGitHub) {
      clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => this.sync(), 800);
    }
  }

  // --- szinkron ---
  async sync() {
    if (!this.isGitHub || !this.unlocked) return;
    if (this.syncing) return this.syncing.then(() => this.dirty && this.sync());
    this.syncing = this._sync().finally(() => { this.syncing = null; });
    return this.syncing;
  }

  async _sync() {
    this.setSync('syncing');
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const gh = this.file();
        const remote = await gh.read();
        let remoteData = null;
        if (remote) {
          try {
            remoteData = await decryptJson(this.ctx, remote.json);
          } catch {
            throw new Error('A szerveren lévő adat más jelszóval van titkosítva (jelszócsere másik eszközön?). Lépj ki és állítsd be újra az eszközt.');
          }
        }
        const merged = mergeData(this.data, remoteData);
        const needPush = !remoteData || !sameData(merged, remoteData);
        const localChanged = !sameData(merged, this.data);
        if (!needPush) {
          this.data = merged;
          this.sha = remote.sha;
          this.dirty = false;
          await this.saveCache();
          if (localChanged) this.emit();
          this.setSync('ok', 'Szinkronizálva');
          return;
        }
        try {
          const env = await encryptJson(this.ctx, merged);
          const who = this.config.deviceName ? ` (${this.config.deviceName})` : '';
          this.sha = await gh.write(env, remote?.sha, `Adat frissítés${who}`);
          this.data = merged;
          this.dirty = false;
          await this.saveCache();
          this.setSync('ok', 'Szinkronizálva');
          return;
        } catch (e) {
          if (e instanceof ConflictError) continue;
          throw e;
        }
      }
      throw new Error('Ismételt ütközés a szinkronnál, próbáld újra.');
    } catch (e) {
      const offline = e instanceof TypeError || globalThis.navigator?.onLine === false;
      this.setSync(offline ? 'offline' : 'error', offline ? 'Offline – a módosítások később töltődnek fel' : e.message);
    }
  }

  // --- jelszócsere ---
  async changePassword(newPassword) {
    this.ctx = await newKeyContext(newPassword);
    this.dirty = this.isGitHub;
    await this.saveCache();
    await this.setRemember(!!(await idbGet('key').catch(() => null)));
    if (this.isGitHub) await this.forcePush();
  }

  /** Jelszócsere után a távoli fájlt mindenképp az új kulccsal írjuk felül (összefésülés nélkül nem fejthető vissza). */
  async forcePush() {
    const gh = this.file();
    const remote = await gh.read();
    const env = await encryptJson(this.ctx, this.data);
    this.sha = await gh.write(env, remote?.sha, 'Jelszócsere');
    this.dirty = false;
    await this.saveCache();
    this.setSync('ok', 'Szinkronizálva');
  }

  async setToken(token) {
    this.token = token;
    await this.saveCache();
    this.sync();
  }
}

export const store = new Store();
