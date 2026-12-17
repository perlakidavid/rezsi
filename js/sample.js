// Kitalált mintaadat kipróbáláshoz. Semmi valós adat!
import { addMonths, currentPeriod, isDue, dueDate } from './domain.js';

export function sampleData() {
  const properties = [
    { id: 'prop-otthon', name: 'Otthon', home: true, address: '1111 Budapest, Minta utca 1.', notes: '' },
    { id: 'prop-nyaralo', name: 'Nyaraló', address: '8600 Siófok, Példa sor 2.', notes: 'Télen víztelenítve.' },
  ];
  const P = (o) => ({ cycle: 'monthly', paymentMethod: 'transfer', active: true, since: '2025-01', ...o });
  const providers = [
    P({ id: 'pv-aram', propertyId: 'prop-otthon', name: 'Minta Áramszolgáltató Zrt.', category: 'Áram', dueDay: 15,
      customerId: '1000123456', contractId: 'SZ-778899', meterIds: 'Mérő: 12345678', metering: 'reading', unit: 'kWh',
      paymentMethod: 'portal', portalUrl: 'https://example.com/aram', passwordRef: 'Apple Jelszavak → Közös → Áram portál',
      phone: '+36 1 234 5678', notes: 'Egyetemes szolgáltatás, havi részszámla, éves elszámolás júniusban.' }),
    P({ id: 'pv-gaz', propertyId: 'prop-otthon', name: 'Példa Gázművek', category: 'Gáz', dueDay: 20,
      customerId: 'G-55443322', bankAccount: '11111111-22222222-33333333', beneficiary: 'Példa Gázművek Zrt.',
      reference: 'G-55443322', passwordRef: 'Apple Jelszavak → Közös → Gáz' }),
    P({ id: 'pv-viz', propertyId: 'prop-otthon', name: 'Fővárosi Minta Vízművek', category: 'Víz-csatorna', cycle: 'bimonthly',
      startMonth: 1, dueDay: 10, customerId: 'V-998877', paymentMethod: 'check', notes: 'Csekk jön postán, appban befizetve.' }),
    P({ id: 'pv-kozos', propertyId: 'prop-otthon', name: 'Társasház közös költség', category: 'Közös költség', dueDay: 10,
      expectedAmount: 28000, bankAccount: '12345678-87654321-00000000', beneficiary: 'Minta u. 1. Társasház',
      reference: '3. em. 12. ajtó közös ktg', phone: 'Közös képviselő: +36 30 111 2222' }),
    P({ id: 'pv-net', propertyId: 'prop-otthon', name: 'Netszolgáltató Kft.', category: 'Internet / TV', dueDay: 25,
      expectedAmount: 9990, paymentMethod: 'auto', notes: 'Bankkártyáról automatikusan levonja, csak ellenőrizni kell.' }),
    P({ id: 'pv-adó', propertyId: 'prop-otthon', name: 'Önkormányzat – építményadó', category: 'Helyi adó', cycle: 'semiannual',
      startMonth: 3, dueDay: 15, expectedAmount: 42000, bankAccount: '10000000-20000000-30000000',
      beneficiary: 'Minta Önkormányzat Építményadó számla', reference: 'Adóazonosító + építményadó' }),
    P({ id: 'pv-n-aram', propertyId: 'prop-nyaralo', name: 'Minta Áramszolgáltató Zrt.', category: 'Áram', dueDay: 15,
      customerId: '1000654321', paymentMethod: 'portal', portalUrl: 'https://example.com/aram',
      passwordRef: 'Apple Jelszavak → Közös → Áram portál' }),
    P({ id: 'pv-n-biz', propertyId: 'prop-nyaralo', name: 'Biztosító Példa Zrt. – lakásbiztosítás', category: 'Lakásbiztosítás',
      cycle: 'yearly', startMonth: 4, dueDay: 1, expectedAmount: 54000, contractId: 'LB-2024-0001',
      bankAccount: '99999999-88888888-77777777', beneficiary: 'Biztosító Példa Zrt.', reference: 'LB-2024-0001' }),
  ];

  const base = { 'pv-aram': 14500, 'pv-gaz': 19000, 'pv-viz': 11000, 'pv-kozos': 28000, 'pv-net': 9990,
    'pv-adó': 42000, 'pv-n-aram': 4200, 'pv-n-biz': 54000 };
  const seasonal = { 'pv-gaz': [2.2, 2.0, 1.5, 1, 0.5, 0.3, 0.3, 0.3, 0.5, 1, 1.6, 2.1] };
  const payments = [];
  const now = currentPeriod();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // az elmúlt 14 hónap kifizetve, kivéve az aktuális hónapot (az "nyitott") és egy kihagyott tételt
  for (let i = 14; i >= 1; i--) {
    const period = addMonths(now, -i);
    for (const pv of providers) {
      if (!isDue(pv, period)) continue;
      if (i === 1 && pv.id === 'pv-viz') continue; // szándékosan elmaradt, hogy látszódjon a figyelmeztetés
      const m = Number(period.slice(5)) - 1;
      const factor = seasonal[pv.id]?.[m] ?? 1;
      const jitter = pv.expectedAmount ? 1 : 0.85 + rnd() * 0.3;
      const amount = Math.round((base[pv.id] * factor * jitter) / 10) * 10;
      const dd = dueDate(pv, period);
      payments.push({ id: `pay-${pv.id}-${period}`, providerId: pv.id, period, amount,
        paidAt: dd.slice(0, 8) + String(Math.max(1, Number(dd.slice(8)) - 3)).padStart(2, '0'),
        paidBy: rnd() > 0.5 ? 'Péter' : 'Anna' });
    }
  }

  // villany: havi óraállás minden hónap 1-jén (kitalált), a víz általányos – mennyiség a számlán
  const readings = [];
  let meter = 23150;
  const kwhSeason = [310, 280, 250, 210, 180, 170, 175, 180, 200, 240, 280, 320];
  for (let i = 14; i >= 0; i--) {
    const per = addMonths(now, -i);
    readings.push({ id: `rd-aram-${per}`, providerId: 'pv-aram', date: `${per}-01`, value: meter, by: rnd() > 0.5 ? 'Péter' : 'Anna' });
    meter += Math.round(kwhSeason[Number(per.slice(5)) - 1] * (0.9 + rnd() * 0.2));
  }
  for (const p of payments) if (p.providerId === 'pv-viz') p.quantity = Math.round(p.amount / 650);
  const viz = providers.find((x) => x.id === 'pv-viz');
  if (viz) { viz.metering = 'quantity'; viz.unit = 'm³'; }

  const notes = [
    { id: 'n-1', order: 1, title: 'Első lépések', body:
      'Ne ess pánikba, minden itt van. A havi áttekintőben látod, mi esedékes. Ami piros, az lejárt – azt fizesd először.\n' +
      'Jelszavak: Apple Jelszavak → "Közös" csoport.' },
    { id: 'n-2', order: 2, title: 'Bankszámlák', body:
      'Közös számla: Minta Bank, a netbank belépés: Apple Jelszavak → Közös → Minta Bank.\n' +
      'Az automatikus levonások erről a számláról mennek.' },
    { id: 'n-3', order: 3, title: 'Kit hívj?', body:
      'Könyvelő / pénzügyi tanácsadó: Minta Mária, +36 30 000 0000\nKözös képviselő: +36 30 111 2222' },
    { id: 'n-4', order: 4, title: 'Fontos papírok', body:
      'Szerződések: dolgozószoba, kék dosszié.\nIngatlan papírok: széf.' },
  ];

  return { schema: 1, properties, providers, payments, notes, readings };
}
