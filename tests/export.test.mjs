import test from 'node:test';
import assert from 'node:assert/strict';
import { writeWorkbook, isoToExcelDate } from '../js/xlsxwriter.js';
import { buildExportSheets } from '../js/export.js';
import { readWorkbook } from '../js/xlsx.js';
import { sampleData } from '../js/sample.js';

test('xlsx író: oda-vissza olvasható (szöveg, szám, dátum, ékezet, speciális karakter)', async () => {
  const bytes = writeWorkbook([{
    name: 'Próba [1]',
    columns: [{ header: 'Név' }, { header: 'Összeg', type: 'money' }, { header: 'Dátum', type: 'date' }],
    rows: [['Árvíztűrő <&> "x"', 12345, '2026-12-14'], { bold: true, cells: ['Összesen', 12345, null] }],
  }]);
  const [sh] = await readWorkbook(bytes.buffer);
  assert.equal(sh.name, 'Próba  1');
  assert.equal(sh.cells.get('0,0').v, 'Név');
  assert.equal(sh.cells.get('1,0').v, 'Árvíztűrő <&> "x"');
  assert.equal(sh.cells.get('1,1').v, 12345);
  assert.deepEqual(sh.cells.get('1,2'), { v: '2026-12-14', t: 'd' });
  assert.equal(sh.cells.get('2,0').v, 'Összesen');
  assert.equal(sh.cells.has('2,2'), false);
  assert.equal(isoToExcelDate('1900-03-01'), 61);
});

test('export: munkalapok és összesítő a mintaadatból', async () => {
  const data = sampleData();
  const sheets = buildExportSheets(data);
  assert.deepEqual(sheets.map((s) => s.name), ['Fizetések', 'Havi összesítő', 'Szolgáltatók', 'Leolvasások']);
  const [pay, sum, prov] = sheets;
  const live = data.payments.filter((p) => !p.deleted);
  assert.equal(pay.rows.length, live.length);
  assert.equal(prov.rows.length, data.providers.length);
  // évenkénti összesen sor = az év tételeinek összege
  const totals = sum.rows.filter((r) => !Array.isArray(r));
  for (const t of totals) {
    const y = t.cells[0];
    const expected = live.filter((p) => p.period.startsWith(`${y}-`)).reduce((s, p) => s + Number(p.amount || 0), 0);
    assert.equal(t.cells.at(-1), expected);
  }
  // fizetések rendezése: legújabb hónap elöl
  assert.ok(pay.rows[0][0] >= pay.rows.at(-1)[0]);
  const wb = await readWorkbook(writeWorkbook(sheets).buffer);
  assert.equal(wb.length, 4);
});

test('export: törölt rekordok kimaradnak, törölt szolgáltató tétele jelölve', () => {
  const sheets = buildExportSheets({
    properties: [{ id: 'h', name: 'Otthon' }],
    providers: [{ id: 'a', name: 'Áram', propertyId: 'h' }, { id: 'x', deleted: true }],
    payments: [
      { id: '1', providerId: 'a', period: '2026-01', amount: 100, paid: false },
      { id: '2', providerId: 'gone', period: '2026-02', amount: 50, paidAt: '2026-02-03' },
      { id: '3', deleted: true },
    ],
  });
  const [pay, , prov] = sheets;
  assert.equal(prov.rows.length, 1);
  assert.equal(pay.rows.length, 2);
  assert.equal(pay.rows[0][2], '(törölt szolgáltató)');
  assert.equal(pay.rows[1][5], 'Nyitott');
  assert.equal(pay.rows[1][6], '');
});
