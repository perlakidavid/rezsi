import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyzeWorkbook, buildImport, parseBilling, classifyHeader, propertyNameFromFile } from '../js/importer.js';
import { statusOf, openInvoices, expectedAmount } from '../js/domain.js';

const buf = fs.readFileSync(new URL('./fixtures/minta-kovetofajl.xlsx', import.meta.url));

test('időszak-szövegek', () => {
  assert.deepEqual(parseBilling('2025.03.14-2026.03.13'), { from: '2025-03-14', to: '2026-03-13' });
  assert.deepEqual(parseBilling('2024.03.14.-2025.03.13'), { from: '2024-03-14', to: '2025-03-13' });
  assert.deepEqual(parseBilling('2026.01.01-03.31'), { from: '2026-01-01', to: '2026-03-31' });
  assert.deepEqual(parseBilling('\n2026.04.05-2026.05.04'), { from: '2026-04-05', to: '2026-05-04' });
  assert.deepEqual(parseBilling('2024.12.20 -2025.03.19'), { from: '2024-12-20', to: '2025-03-19' });
  assert.deepEqual(parseBilling('2026 I félév'), { from: '2026-01-01', to: '2026-06-30' });
  assert.deepEqual(parseBilling('2025 II félév késedelmi pótlék'), { from: '2025-07-01', to: '2025-12-31' });
  assert.equal(classifyHeader('Befiztetés dátuma'), 'paidAt');
  assert.equal(classifyHeader('Fogyasztás mérő gyári száma'), 'meter');
  assert.equal(classifyHeader(' Áram (Szolgáltató)'), 'provider');
  assert.equal(propertyNameFromFile('Rezsi fizetés -Minta_utca.xlsx'), 'Minta utca');
  assert.equal(propertyNameFromFile('Rezsi fizetés_példafalu.xlsx'), 'Példafalu');
});

test('munkafüzet elemzése', async () => {
  const a = await analyzeWorkbook(buf, 'Rezsi fizetés_minta.xlsx');
  assert.deepEqual(a.skippedSheets, ['ÓRA_ÁLLÁS']);
  const names = a.providers.map((p) => p.name).sort();
  assert.deepEqual(names, ['Villany', 'Szemét', 'Szemét díj', 'Víz (Példa)', 'Áram (Minta)', 'Áram (Másik)', 'Építmény Adó'].sort());
  const by = (n) => a.records.filter((r) => r.providerName === n);

  const viz = by('Víz (Példa)');
  assert.equal(viz.length, 2);
  assert.equal(viz[1].billTo, '2026-06-30');
  assert.equal(a.providers.find((p) => p.name === 'Víz (Példa)').meters.length, 1, 'ZR-123 és ZR123 egy mérő');
  assert.equal(a.providers.find((p) => p.name === 'Víz (Példa)').cycle, 'quarterly');

  const ado = by('Építmény Adó');
  assert.equal(ado[0].billFrom, '2026-01-01');
  assert.equal(ado[1].paidAt, null);
  assert.equal(a.providers.find((p) => p.name === 'Építmény Adó').cycle, 'semiannual');

  const masik = by('Áram (Másik)');
  assert.equal(masik.length, 2, 'szolgáltatóváltás a blokk közepén');
  assert.equal(masik[1].paidAt, '2024-09-03', 'összevont cella dátuma mindkét sorra');
  assert.equal(masik[0].invoiceDate, '2024-07-01');
  assert.equal(by('Áram (Minta)').find((r) => r.sheet === '2024').txId, '1234567890');

  const vill = by('Villany');
  assert.equal(vill.length, 3);
  assert.equal(vill[0].paidAt, '2026-02-20', 'fejléc nélküli dátumoszlop');
  assert.equal(vill[1].label, 'H tarifa');
  assert.equal(vill[2].billFrom, '2026-02-05');

  const szemet = by('Szemét');
  assert.equal(szemet[0].note, 'Szerződéskor a helyszínen fizettem');
  assert.equal(szemet[0].invoiceNo, '');
  assert.ok(szemet[0].period, 'hiányzó időszak pótolva');
});

test('import rekordok: determinisztikus id, fizetettség, nyitott számlák', async () => {
  const a = await analyzeWorkbook(buf, 'x.xlsx');
  const r1 = buildImport(a, { propertyId: 'p1', assumePaid: false, since: '2026-12' });
  const r2 = buildImport(a, { propertyId: 'p1', assumePaid: false, since: '2026-12' });
  assert.deepEqual(r1.payments.map((p) => p.id), r2.payments.map((p) => p.id));
  assert.equal(new Set(r1.payments.map((p) => p.id)).size, r1.payments.length, 'nincs id-ütközés');
  assert.equal(r1.newProviders.length, a.providers.length);
  const open = openInvoices(r1.payments);
  assert.equal(open.length, a.records.filter((r) => !r.paidAt).length);
  const paidAll = buildImport(a, { propertyId: 'p1', assumePaid: true, since: '2026-12' });
  assert.equal(openInvoices(paidAll.payments).length, 0);

  // meglévő szolgáltatóhoz rendelés
  const key = a.providers[0].key;
  const r3 = buildImport(a, { propertyId: 'p1', providerMap: { [key]: 'meglevo' }, since: '2026-12' });
  assert.equal(r3.newProviders.length, a.providers.length - 1);
  assert.ok(r3.payments.some((p) => p.providerId === 'meglevo'));

  // nyitott számla -> 'unpaid' státusz, több számla egy hónapban -> összeg
  const vill = r1.newProviders.find((p) => p.name === 'Villany');
  assert.equal(statusOf({ ...vill, since: '2020-01' }, '2026-02', r1.payments), 'paid');
  const elsz = r1.payments.find((p) => p.providerId === vill.id && !p.paid);
  assert.equal(statusOf({ ...vill, since: '2020-01' }, elsz.period, r1.payments), 'unpaid');
  assert.equal(expectedAmount({ id: vill.id }, r1.payments.filter((p) => p.period === '2026-02')), 3400);
});

test('újraimport nem duplikál és nem írja felül az appban rögzítettet', async () => {
  const { mergeImport } = await import('../js/importer.js');
  const a = await analyzeWorkbook(buf, 'x.xlsx');
  const { payments } = buildImport(a, { propertyId: 'p1', since: '2026-12' });
  // első import: minden bekerül
  const first = mergeImport([], payments);
  assert.equal(first.toWrite.length, payments.length);
  assert.equal(first.skipped, 0);
  const db = first.toWrite.map((p) => ({ ...p }));
  // appban: egyet módosítanak, egyet törölnek, egy számlát kézzel is felvittek (más id, azonos számlaszám)
  db[0] = { ...db[0], amount: 1, editedInApp: true };
  db[1] = { id: db[1].id, deleted: true };
  const withInvoice = payments.find((p, i) => i > 1 && p.invoiceNo);
  db.splice(db.findIndex((p) => p.id === withInvoice.id), 1);
  db.push({ id: 'kezi', providerId: withInvoice.providerId, invoiceNo: withInvoice.invoiceNo, amount: 5 });
  const again = mergeImport(db, payments);
  const ids = new Set(again.toWrite.map((p) => p.id));
  assert.ok(!ids.has(db[0].id), 'appban szerkesztett nem íródik felül');
  assert.ok(!ids.has(db[1].id), 'törölt nem támad fel');
  assert.ok(!ids.has(withInvoice.id), 'kézzel felvitt azonos számla nem duplikálódik');
  assert.equal(again.skipped, 3);
  // a többi (érintetlen import) frissülhet
  assert.equal(again.toWrite.length, payments.length - 3);
});
