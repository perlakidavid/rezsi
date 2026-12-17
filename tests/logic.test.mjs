// Futtatás: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { newKeyContext, keyContextForEnvelope, encryptJson, decryptJson } from '../js/crypto.js';
import { mergeData } from '../js/store.js';
import { isDue, statusOf, dueDate, addMonths, overdueBefore, yearReport, coverageOf, coveringPayment, monthShare, nextDuePeriod } from '../js/domain.js';
import { sampleData } from '../js/sample.js';

test('titkosítás oda-vissza, hibás jelszó elutasítva', async () => {
  const ctx = await newKeyContext('helyes-jelszo-123');
  const env = await encryptJson(ctx, { a: 'árvíztűrő' });
  const ctx2 = await keyContextForEnvelope('helyes-jelszo-123', env);
  assert.deepEqual(await decryptJson(ctx2, env), { a: 'árvíztűrő' });
  const bad = await keyContextForEnvelope('rossz', env);
  await assert.rejects(decryptJson(bad, env));
});

test('összefésülés: újabb nyer, sírkő terjed, mindkét oldal új rekordja megmarad', () => {
  const local = { properties: [], providers: [], notes: [], payments: [
    { id: 'a', amount: 1, updatedAt: 10 }, { id: 'b', amount: 2, updatedAt: 30 }, { id: 'l', updatedAt: 5 }, { id: 'd', deleted: true, updatedAt: 50 }] };
  const remote = { properties: [], providers: [], notes: [], payments: [
    { id: 'a', amount: 9, updatedAt: 20 }, { id: 'b', amount: 8, updatedAt: 25 }, { id: 'r', updatedAt: 5 }, { id: 'd', amount: 3, updatedAt: 40 }] };
  const m = Object.fromEntries(mergeData(local, remote).payments.map((p) => [p.id, p]));
  assert.equal(m.a.amount, 9);
  assert.equal(m.b.amount, 2);
  assert.ok(m.l && m.r);
  assert.equal(m.d.deleted, true);
});

test('esedékesség ciklusok', () => {
  const q = { cycle: 'quarterly', startMonth: 2 };
  assert.deepEqual(['2026-02', '2026-05', '2026-08', '2026-11'].map((p) => isDue(q, p)), [true, true, true, true]);
  assert.equal(isDue(q, '2026-03'), false);
  assert.equal(isDue({ cycle: 'yearly', startMonth: 12 }, '2027-12'), true);
  assert.equal(isDue({ cycle: 'monthly', since: '2026-05' }, '2026-04'), false);
  assert.equal(isDue({ cycle: 'monthly', active: false }, '2026-04'), false);
  assert.equal(isDue({ cycle: 'irregular' }, '2026-04'), false);
  assert.equal(dueDate({ dueDay: 31 }, '2026-02'), '2026-02-28');
  assert.equal(dueDate({}, '2024-02'), '2024-02-29');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(addMonths('2026-12', 1), '2027-01');
});

test('státusz', () => {
  const pv = { id: 'x', dueDay: 15 };
  assert.equal(statusOf(pv, '2026-12', [], '2026-12-16'), 'overdue');
  assert.equal(statusOf(pv, '2026-12', [], '2026-12-12'), 'soon');
  assert.equal(statusOf(pv, '2026-12', [], '2026-12-01'), 'due');
  assert.equal(statusOf(pv, '2026-12', [{ providerId: 'x', period: '2026-12' }], '2026-12-20'), 'paid');
});

test('mintaadat: van elmaradt tétel és kimutatás', () => {
  const d = sampleData();
  const now = new Date(); const p = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const od = overdueBefore(d.providers, d.payments, p, 12);
  assert.ok(od.some((x) => x.provider.id === 'pv-viz') || !isDue(d.providers.find((x) => x.id === 'pv-viz'), addMonths(p, -1)));
  const r = yearReport(now.getFullYear() - 1, d.providers, d.payments, d.properties);
  assert.ok(r.total > 0 && r.byProperty.length === 2);
});

test('több hónapos számla: elszámolási időszak szerinti szétosztás', () => {
  const water = { id: 'w', cycle: 'bimonthly', startMonth: 2, active: true };
  const monthly = { id: 'm', cycle: 'monthly', active: true };
  // kéthavi, elszámolási időszakkal (okt. 1. – nov. 30.), decemberben fizetve
  const bill = { providerId: 'w', period: '2026-12', amount: 12200, billFrom: '2026-10-01', billTo: '2026-11-30' };
  const cov = coverageOf(bill, water);
  assert.deepEqual(cov.map(([p]) => p), ['2026-10', '2026-11']);
  assert.ok(Math.abs(cov[0][1] - 31 / 61) < 1e-9);
  // időszak nélkül: a fizetés hónapjával végződő 2 hónap
  assert.deepEqual(coverageOf({ ...bill, billFrom: null, billTo: null }, water), [['2026-11', 0.5], ['2026-12', 0.5]]);
  // havi szolgáltató, rövid (havi) időszak: nem osztjuk szét
  assert.deepEqual(coverageOf({ period: '2026-12', billFrom: '2026-11-15', billTo: '2026-12-14' }, monthly), [['2026-12', 1]]);
  // lefedettség + időarányos rész
  assert.equal(coveringPayment(water, '2026-11', [bill]), bill);
  assert.equal(coveringPayment(water, '2027-01', [bill]), null);
  assert.equal(Math.round(monthShare(water, '2026-11', [bill]).amount), 6000);
  const est = monthShare(water, '2027-01', [bill]);
  assert.equal(est.estimated, true);
  assert.equal(est.amount, 6100);
  assert.equal(nextDuePeriod(water, '2026-11'), '2026-12');
  // éves kimutatás időarányosan: a decemberi fizetés okt./nov. hónapokra kerül
  const rep = yearReport(2026, [water], [bill], [], { accrual: true });
  assert.equal(rep.byMonth[11], 0);
  assert.equal(Math.round(rep.byMonth[9] + rep.byMonth[10]), 12200);
  assert.equal(yearReport(2026, [water], [bill], []).byMonth[11], 12200);
});
