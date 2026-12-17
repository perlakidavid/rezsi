// Excel export: az app adataiból munkalapok összeállítása (tiszta függvény, tesztelhető).

import { CYCLES, METHODS, MONTHS_SHORT, isPaid, parsePeriod } from './domain.js';

const live = (arr) => (arr || []).filter((r) => !r.deleted);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** @param data  { properties, providers, payments } (sírkövekkel együtt is jó) */
export function buildExportSheets(data) {
  const props = live(data.properties);
  const providers = live(data.providers);
  const payments = live(data.payments);
  const propName = new Map(props.map((p) => [p.id, p.name]));
  const propOrder = new Map(props.map((p, i) => [p.id, i]));
  const provById = new Map(providers.map((p) => [p.id, p]));
  const provName = (id) => provById.get(id)?.name || '(törölt szolgáltató)';
  const provProp = (id) => propName.get(provById.get(id)?.propertyId) || '';
  const byPropThenName = (a, b) => (propOrder.get(a.propertyId) ?? 99) - (propOrder.get(b.propertyId) ?? 99)
    || cmp(a.name || '', b.name || '');

  // 1) Fizetések / számlák – minden tétel egy sor
  const payRows = [...payments]
    .sort((a, b) => cmp(b.period, a.period) || cmp(provProp(a.providerId), provProp(b.providerId))
      || cmp(provName(a.providerId), provName(b.providerId)) || cmp(a.billFrom || '', b.billFrom || ''))
    .map((p) => [
      p.period, provProp(p.providerId), provName(p.providerId), provById.get(p.providerId)?.category || '',
      Number(p.amount || 0), isPaid(p) ? 'Fizetve' : 'Nyitott', isPaid(p) ? p.paidAt || '' : '', isPaid(p) ? p.paidBy || '' : '',
      p.invoiceNo || '', p.billFrom || '', p.billTo || '', p.label || '', p.note || '',
    ]);
  const paySheet = {
    name: 'Fizetések',
    columns: [
      { header: 'Hónap', width: 9 }, { header: 'Ingatlan', width: 16 }, { header: 'Szolgáltató', width: 24 },
      { header: 'Kategória', width: 16 }, { header: 'Összeg', width: 13, type: 'money' }, { header: 'Állapot', width: 9 },
      { header: 'Fizetés dátuma', width: 13, type: 'date' }, { header: 'Ki fizette', width: 11 }, { header: 'Számlaszám', width: 18 },
      { header: 'Időszak -tól', width: 12, type: 'date' }, { header: 'Időszak -ig', width: 12, type: 'date' },
      { header: 'Címke', width: 12 }, { header: 'Megjegyzés', width: 30 },
    ],
    rows: payRows,
  };

  // 2) Havi összesítő – évenként szolgáltatónként jan…dec, év végén összesen sor
  const years = [...new Set(payments.map((p) => parsePeriod(p.period).y))].sort((a, b) => b - a);
  const sumRows = [];
  for (const y of years) {
    const perProv = new Map();
    for (const p of payments) {
      const { y: py, m } = parsePeriod(p.period);
      if (py !== y) continue;
      if (!perProv.has(p.providerId)) perProv.set(p.providerId, Array(12).fill(0));
      perProv.get(p.providerId)[m - 1] += Number(p.amount || 0);
    }
    const ids = [...perProv.keys()].sort((a, b) => byPropThenName(
      provById.get(a) || { name: provName(a) }, provById.get(b) || { name: provName(b) }));
    const total = Array(12).fill(0);
    for (const id of ids) {
      const months = perProv.get(id);
      months.forEach((v, i) => { total[i] += v; });
      sumRows.push([y, provProp(id), provName(id), provById.get(id)?.category || '',
        ...months.map((v) => v || null), months.reduce((a, b) => a + b, 0)]);
    }
    sumRows.push({ bold: true, cells: [y, '', `${y} összesen`, '', ...total.map((v) => v || null), total.reduce((a, b) => a + b, 0)] });
  }
  const sumSheet = {
    name: 'Havi összesítő',
    columns: [
      { header: 'Év', width: 6 }, { header: 'Ingatlan', width: 16 }, { header: 'Szolgáltató', width: 24 }, { header: 'Kategória', width: 16 },
      ...MONTHS_SHORT.map((m) => ({ header: m, width: 10, type: 'money' })), { header: 'Összesen', width: 13, type: 'money' },
    ],
    rows: sumRows,
  };

  // 3) Szolgáltatók – adatlap
  const provSheet = {
    name: 'Szolgáltatók',
    columns: [
      { header: 'Név', width: 24 }, { header: 'Ingatlan', width: 16 }, { header: 'Kategória', width: 16 },
      { header: 'Gyakoriság', width: 13 }, { header: 'Határidő (nap)', width: 8 }, { header: 'Fizetés módja', width: 20 },
      { header: 'Fix összeg', width: 12, type: 'money' }, { header: 'Kedvezményezett', width: 20 }, { header: 'Bankszámlaszám', width: 28 },
      { header: 'Közlemény', width: 18 }, { header: 'Online portál', width: 26 }, { header: 'Belépés (hol a jelszó)', width: 26 },
      { header: 'Ügyfélazonosító', width: 16 }, { header: 'Szerződésszám', width: 16 }, { header: 'Mérőóra', width: 16 },
      { header: 'Telefon', width: 14 }, { header: 'E-mail', width: 20 }, { header: 'Mettől', width: 9 }, { header: 'Meddig', width: 9 },
      { header: 'Aktív', width: 6 }, { header: 'Megjegyzés', width: 30 },
    ],
    rows: [...providers].sort(byPropThenName).map((p) => [
      p.name, propName.get(p.propertyId) || '', p.category || '', CYCLES[p.cycle || 'monthly']?.label || '',
      p.dueDay ? Number(p.dueDay) : '', METHODS[p.paymentMethod] || '', p.expectedAmount ? Number(p.expectedAmount) : '',
      p.beneficiary, p.bankAccount, p.reference, p.portalUrl, p.passwordRef, p.customerId, p.contractId, p.meterIds,
      p.phone, p.email, p.since, p.until, p.active !== false, p.notes,
    ]),
  };

  return [paySheet, sumSheet, provSheet];
}
