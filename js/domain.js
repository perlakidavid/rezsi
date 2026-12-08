// Üzleti logika: esedékesség, státusz, formázás, kimutatások.

export const CATEGORIES = [
  'Áram', 'Gáz', 'Víz-csatorna', 'Távhő', 'Közös költség', 'Szemétszállítás',
  'Internet / TV', 'Telefon', 'Lakásbiztosítás', 'Helyi adó', 'Egyéb',
];

export const CYCLES = {
  monthly: { label: 'Havonta', step: 1 },
  bimonthly: { label: 'Kéthavonta', step: 2 },
  quarterly: { label: 'Negyedévente', step: 3 },
  semiannual: { label: 'Félévente', step: 6 },
  yearly: { label: 'Évente', step: 12 },
  irregular: { label: 'Alkalmanként', step: 0 },
};

export const METHODS = {
  transfer: 'Banki átutalás',
  portal: 'Online portál (kártya)',
  check: 'Csekk',
  auto: 'Automatikus (bankkártya / beszedés)',
  cash: 'Készpénz',
};

export const MONTHS = ['január', 'február', 'március', 'április', 'május', 'június',
  'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
export const MONTHS_SHORT = ['jan', 'feb', 'márc', 'ápr', 'máj', 'jún', 'júl', 'aug', 'szept', 'okt', 'nov', 'dec'];

// --- időszakok ("YYYY-MM") ---
export const pad = (n) => String(n).padStart(2, '0');
export const periodOf = (y, m) => `${y}-${pad(m)}`;
export function parsePeriod(p) { const [y, m] = p.split('-').map(Number); return { y, m }; }
export function addMonths(p, n) {
  const { y, m } = parsePeriod(p);
  const t = y * 12 + (m - 1) + n;
  return periodOf(Math.floor(t / 12), (t % 12) + 1);
}
export function currentPeriod(d = new Date()) { return periodOf(d.getFullYear(), d.getMonth() + 1); }
export function todayISO(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function periodLabel(p) { const { y, m } = parsePeriod(p); return `${y}. ${MONTHS[m - 1]}`; }

/** Esedékes-e a szolgáltató az adott hónapban. */
export function isDue(provider, period) {
  if (provider.active === false) return false;
  if (provider.since && period < provider.since) return false;
  if (provider.until && period > provider.until) return false;
  const step = CYCLES[provider.cycle || 'monthly']?.step ?? 1;
  if (step === 0) return false;
  if (step === 1) return true;
  const { m } = parsePeriod(period);
  const start = Number(provider.startMonth || 1);
  return ((m - start + 12) % 12) % step === 0;
}

export function dueDate(provider, period) {
  const { y, m } = parsePeriod(period);
  const last = new Date(y, m, 0).getDate();
  const day = Math.min(Number(provider.dueDay || last), last);
  return `${y}-${pad(m)}-${pad(day)}`;
}

export const isPaid = (p) => p.paid !== false;
const stepOf = (provider) => CYCLES[provider.cycle || 'monthly']?.step ?? 1;

/** Fizetett tétel van-e a szolgáltatónál a ciklus-ablakban (hosszabb ciklusnál a fizetés hónapja eltolódhat). */
function coveredNearby(provider, period, payments) {
  const step = stepOf(provider);
  if (step <= 1) return false;
  const lo = addMonths(period, -(step - 1));
  const hi = addMonths(period, step - 1);
  return payments.some((p) => p.providerId === provider.id && isPaid(p) && p.period >= lo && p.period <= hi);
}

/** @returns {'paid'|'unpaid'|'overdue'|'soon'|'due'|'none'} */
export function statusOf(provider, period, payments, today = todayISO()) {
  const inMonth = payments.filter((p) => p.providerId === provider.id && p.period === period);
  if (inMonth.some((p) => !isPaid(p))) return 'unpaid';
  if (inMonth.length) return 'paid';
  if (!isDue(provider, period)) return 'none';
  if (coveredNearby(provider, period, payments)) return 'none';
  const dd = dueDate(provider, period);
  if (today > dd) return 'overdue';
  const diff = (new Date(dd) - new Date(today)) / 86400000;
  return diff <= 5 ? 'soon' : 'due';
}

export const STATUS_LABEL = {
  paid: 'Fizetve', unpaid: 'Nyitott számla', overdue: 'Lejárt', soon: 'Hamarosan esedékes', due: 'Esedékes', none: '',
};

/** Korábbi hónapok elmaradt (rögzítetlen) esedékességei (visszamenőleg `months` hónapig). */
export function overdueBefore(providers, payments, period, months = 12) {
  const out = [];
  for (let i = 1; i <= months; i++) {
    const p = addMonths(period, -i);
    for (const prov of providers) {
      if (!isDue(prov, p)) continue;
      if (payments.some((x) => x.providerId === prov.id && x.period === p)) continue;
      if (coveredNearby(prov, p, payments)) continue;
      out.push({ provider: prov, period: p });
    }
  }
  return out.sort((a, b) => (a.period < b.period ? -1 : 1));
}

/** Rögzített, de még nem fizetett számlák. */
export function openInvoices(payments) {
  return payments.filter((p) => !isPaid(p)).sort((a, b) => (a.period < b.period ? -1 : 1));
}

/** Várható összeg: megadott fix összeg, különben az utolsó 3 időszak (havi összeg) átlaga. */
export function expectedAmount(provider, payments) {
  if (provider.expectedAmount) return Number(provider.expectedAmount);
  const byPeriod = new Map();
  for (const p of payments) {
    if (p.providerId !== provider.id) continue;
    byPeriod.set(p.period, (byPeriod.get(p.period) || 0) + Number(p.amount || 0));
  }
  const last = [...byPeriod.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 3);
  if (!last.length) return null;
  return Math.round(last.reduce((s, [, v]) => s + v, 0) / last.length / 10) * 10;
}

export function billingLabel(p) {
  if (!p.billFrom && !p.billTo) return '';
  const f = (d) => (d ? d.replace(/-/g, '.') + '.' : '?');
  return p.billFrom === p.billTo ? f(p.billFrom) : `${f(p.billFrom)}–${f(p.billTo)}`;
}

// --- formázás ---
const huf = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 0 });
export function money(n) { return n == null || n === '' || isNaN(n) ? '–' : `${huf.format(Math.round(n))} Ft`; }
export function shortDate(iso) {
  if (!iso) return '';
  const [, m, d] = iso.split('-');
  return `${MONTHS_SHORT[Number(m) - 1]}. ${Number(d)}.`;
}

// --- kimutatások ---
export function yearReport(year, providers, payments, properties) {
  const provById = new Map(providers.map((p) => [p.id, p]));
  const pays = payments.filter((p) => p.period.startsWith(`${year}-`));
  const byMonth = Array(12).fill(0);
  const byProperty = new Map();
  const byCategory = new Map();
  const byProvider = new Map();
  for (const p of pays) {
    const amt = Number(p.amount || 0);
    const prov = provById.get(p.providerId);
    byMonth[parsePeriod(p.period).m - 1] += amt;
    const propName = properties.find((x) => x.id === prov?.propertyId)?.name || 'Egyéb';
    byProperty.set(propName, (byProperty.get(propName) || 0) + amt);
    const cat = prov?.category || 'Egyéb';
    byCategory.set(cat, (byCategory.get(cat) || 0) + amt);
    const key = prov?.id || p.providerId;
    const cur = byProvider.get(key) || { provider: prov, total: 0, count: 0 };
    cur.total += amt; cur.count++;
    byProvider.set(key, cur);
  }
  const sortDesc = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  return {
    total: byMonth.reduce((a, b) => a + b, 0),
    byMonth,
    byProperty: sortDesc(byProperty),
    byCategory: sortDesc(byCategory),
    byProvider: [...byProvider.values()].sort((a, b) => b.total - a.total),
  };
}
