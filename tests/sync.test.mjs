// Két eszköz szinkronja egy szimulált GitHub Contents API ellen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../js/store.js';

class MemStorage { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }

// szimulált GitHub: egy fájl, sha-ellenőrzéssel
const remote = { content: null, sha: null, n: 0, writes: 0 };
let offline = false;
globalThis.fetch = async (url, opts = {}) => {
  if (offline) throw new TypeError('Failed to fetch');
  const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
  if (opts.method === 'PUT') {
    const b = JSON.parse(opts.body);
    if ((b.sha || null) !== remote.sha) return json(409, { message: 'conflict' });
    remote.content = b.content; remote.sha = `sha${++remote.n}`; remote.writes++;
    return json(200, { content: { sha: remote.sha } });
  }
  if (!remote.content) return json(404, {});
  return json(200, { content: remote.content, sha: remote.sha, size: remote.content.length });
};

const cfg = { mode: 'github', owner: 'o', repo: 'rezsi-adat', path: 'rezsi.json.enc', token: 't' };
const PW = 'kozos-jelszo-123';

test('két eszköz, egyidejű rögzítés, offline, törlés', async () => {
  const A = new Store(new MemStorage());
  await A.setup({ ...cfg, deviceName: 'A' }, PW, null, false);
  await A.sync();
  assert.ok(remote.content, 'A létrehozta a távoli fájlt');
  assert.ok(!atob(remote.content).includes('Otthon'));

  await A.upsert('properties', { id: 'p1', name: 'Otthon' });
  await A.sync();

  const B = new Store(new MemStorage());
  await B.setup({ ...cfg, deviceName: 'B' }, PW, null, false);
  assert.equal(B.list('properties')[0].name, 'Otthon', 'B látja A adatát');

  // rossz jelszó új eszközön
  const C = new Store(new MemStorage());
  await assert.rejects(C.setup(cfg, 'rossz-jelszo-xx', null, false), /Hibás jelszó/);

  // egyidejű rögzítés: mindkettő a régi sha-ról indul
  await A.upsert('payments', { id: 'x1', providerId: 'v', period: '2026-12', amount: 100 });
  await B.upsert('payments', { id: 'x2', providerId: 'g', period: '2026-12', amount: 200 });
  await Promise.all([A.sync(), B.sync()]);
  await A.sync(); await B.sync();
  assert.deepEqual(A.list('payments').map((p) => p.id).sort(), ['x1', 'x2']);
  assert.deepEqual(B.list('payments').map((p) => p.id).sort(), ['x1', 'x2']);

  // offline módosítás, később feltöltés
  offline = true;
  await B.upsert('payments', { id: 'x3', providerId: 'g', period: '2026-11', amount: 300 });
  await B.sync();
  assert.equal(B.syncState.status, 'offline');
  assert.equal(B.dirty, true);
  offline = false;
  await B.sync();
  assert.equal(B.dirty, false);
  await A.sync();
  assert.ok(A.get('payments', 'x3'), 'A megkapta az offline rögzítést');

  // törlés terjed
  await A.remove('payments', 'x1');
  await A.sync(); await B.sync();
  assert.equal(B.get('payments', 'x1'), undefined);

  // nincs felesleges írás, ha nincs változás
  const w = remote.writes; await A.sync(); await B.sync();
  assert.equal(remote.writes, w);

  // újraindítás: feloldás a helyi gyorsítótárból
  const A2 = new Store(A.ls);
  await A2.unlock(PW, false);
  assert.equal(A2.list('payments').length, 2);
  assert.equal(A2.token, 't');
  await assert.rejects(new Store(A.ls).unlock('rossz', false), /Hibás jelszó/);

  // jelszócsere: B a régi kulccsal nem tudja olvasni -> érthető hiba
  await A2.changePassword('uj-kozos-jelszo-456');
  await B.sync();
  assert.equal(B.syncState.status, 'error');
  assert.match(B.syncState.message, /más jelszóval/);
  const B2 = new Store(new MemStorage());
  await B2.setup(cfg, 'uj-kozos-jelszo-456', null, false);
  assert.equal(B2.list('payments').length, 2);
});
