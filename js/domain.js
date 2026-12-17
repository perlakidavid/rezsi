// Üzleti logika: esedékesség, státusz, formázás, kimutatások.

export const CATEGORIES = [
  'Áram', 'Gáz', 'Víz-csatorna', 'Távhő', 'Közös költség', 'Szemétszállítás',
  'Internet / TV', 'Telefon', 'Lakásbiztosítás', 'Helyi adó', 'Takarítás', 'Egyéb',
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
export function coveredNearby(provider, period, payments) {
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

// --- több hónapos (két-/háromhavi) számlák: elszámolási időszak szerinti szétosztás ---
const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
const isoOk = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** Esedékes időszak az adott hónapban élő szolgáltatónál (since/until/active). */
export function isActiveIn(provider, period) {
  if (provider.active === false) return false;
  if (provider.since && period < provider.since) return false;
  if (provider.until && period > provider.until) return false;
  return true;
}

/**
 * Mely hónapokra vonatkozik egy fizetés, súlyokkal (összegük 1).
 * - Ha az elszámolási időszak legalább ~45 nap: napok arányában szétosztva a hónapokra.
 * - Különben, ha a szolgáltató két-/háromhavi stb.: a fizetés hónapjával végződő `ciklus` hónapra egyenlően.
 * - Különben: a fizetés hónapja.
 * @returns {Array<[string, number]>}
 */
export function coverageOf(payment, provider) {
  const { billFrom: bf, billTo: bt } = payment;
  if (isoOk(bf) && isoOk(bt) && bt >= bf && (new Date(bt) - new Date(bf)) / 86400000 >= 45) {
    const a = bf.slice(0, 7), b = bt.slice(0, 7);
    const out = [];
    for (let per = a; per <= b && out.length < 36; per = addMonths(per, 1)) {
      const { y, m } = parsePeriod(per);
      const from = per === a ? Number(bf.slice(8, 10)) : 1;
      const to = per === b ? Number(bt.slice(8, 10)) : daysInMonth(y, m);
      out.push([per, Math.max(0, to - from + 1)]);
    }
    const total = out.reduce((s, [, d]) => s + d, 0) || 1;
    return out.map(([per, d]) => [per, d / total]);
  }
  const step = provider ? stepOf(provider) : 1;
  if (step <= 1) return [[payment.period, 1]];
  return Array.from({ length: step }, (_, i) => [addMonths(payment.period, -(step - 1 - i)), 1 / step]);
}

/** Az a (más hónapban rögzített) fizetett tétel, amelynek az időszaka lefedi ezt a hónapot. */
export function coveringPayment(provider, period, payments) {
  if (stepOf(provider) <= 1) {
    // havi szolgáltatónál csak a hosszú elszámolási időszakú (pl. éves) tétel számít
    return payments.find((p) => p.providerId === provider.id && isPaid(p) && p.period !== period
      && coverageOf(p, null).some(([per]) => per === period)) || null;
  }
  return payments.find((p) => p.providerId === provider.id && isPaid(p) && p.period !== period
    && coverageOf(p, provider).some(([per]) => per === period)) || null;
}

/** A következő esedékes hónap (max. 12 hónapon belül). */
export function nextDuePeriod(provider, period) {
  for (let i = 1; i <= 12; i++) { const p = addMonths(period, i); if (isDue(provider, p)) return p; }
  return null;
}

/**
 * Időarányos havi összeg egy szolgáltatóra: a rögzített tételek erre a hónapra eső része;
 * ha nincs ilyen, a várható összeg / ciklus hossza (becslés).
 */
export function monthShare(provider, period, payments) {
  let amount = 0, hit = false;
  for (const p of payments) {
    if (p.providerId !== provider.id) continue;
    for (const [per, w] of coverageOf(p, provider)) if (per === period) { amount += Number(p.amount || 0) * w; hit = true; }
  }
  if (hit) return { amount, estimated: false };
  const step = stepOf(provider);
  if (!step || !isActiveIn(provider, period)) return { amount: 0, estimated: false };
  const exp = expectedAmount(provider, payments);
  return exp ? { amount: exp / step, estimated: true } : { amount: 0, estimated: false };
}

/** Időarányos (becsült) havi összesen több szolgáltatóra. */
export function monthTotalAccrual(providers, period, payments) {
  let amount = 0, estimated = false;
  for (const pv of providers) {
    const r = monthShare(pv, period, payments);
    amount += r.amount; estimated ||= r.estimated && r.amount > 0;
  }
  return { amount, estimated };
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

// --- fogyasztás (mennyiség, óraállás) ---
export const METERING = {
  '': 'Nincs mérés',
  reading: 'Óraállás – rendszeres leolvasás',
  quantity: 'Mennyiség a számláról',
};

/** Alapértelmezett mértékegység a kategória alapján. */
export function defaultUnit(category = '') {
  if (/áram|villany/i.test(category)) return 'kWh';
  if (/gáz|víz/i.test(category)) return 'm³';
  if (/távhő/i.test(category)) return 'GJ';
  return '';
}

const qtyFmt = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 1 });
export function qty(n, unit = '') {
  return n == null || isNaN(n) ? '–' : `${qtyFmt.format(n)}${unit ? ' ' + unit : ''}`;
}

/** Egy időtartam [from, to) mennyiségének szétosztása hónapokra, a napok arányában. */
export function spreadInterval(fromISO, toISO, total) {
  const t0 = Date.parse(`${fromISO}T00:00:00Z`), t1 = Date.parse(`${toISO}T00:00:00Z`);
  if (!(t1 > t0)) return [[toISO.slice(0, 7), total]];
  const out = [];
  for (let per = fromISO.slice(0, 7); per <= toISO.slice(0, 7) && out.length < 60; per = addMonths(per, 1)) {
    const { y, m } = parsePeriod(per);
    const ov = Math.min(Date.UTC(y, m, 1), t1) - Math.max(Date.UTC(y, m - 1, 1), t0);
    if (ov > 0) out.push([per, (total * ov) / (t1 - t0)]);
  }
  return out;
}

/**
 * Két egymást követő leolvasás közti szakaszok.
 * Mérőcserénél (reset) vagy csökkenő óraállásnál a szakasz érvénytelen (nem számít bele a fogyasztásba).
 */
export function readingIntervals(readings) {
  const rs = readings.filter((r) => isoOk(r.date) && r.value !== '' && r.value != null && !isNaN(r.value))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0)));
  const out = [];
  for (let i = 1; i < rs.length; i++) {
    const a = rs[i - 1], b = rs[i];
    const diff = Number(b.value) - Number(a.value);
    const days = Math.round((Date.parse(b.date) - Date.parse(a.date)) / 86400000);
    out.push({ from: a, to: b, diff, days, valid: !b.reset && diff >= 0 && days > 0 });
  }
  return out;
}

/**
 * Havi fogyasztás egy szolgáltatónál.
 * Óraállásos mérésnél a leolvasásokból (napok arányában), egyébként a számlákon megadott mennyiségből
 * (elszámolási időszak szerint szétosztva).
 * @returns {{ byMonth: Map<string, number>, source: 'reading'|'quantity'|null }}
 */
export function consumptionByMonth(provider, readings, payments) {
  const byMonth = new Map();
  const add = (per, v) => byMonth.set(per, (byMonth.get(per) || 0) + v);
  if (provider.metering === 'reading') {
    const iv = readingIntervals(readings.filter((r) => r.providerId === provider.id)).filter((x) => x.valid);
    if (iv.length) {
      for (const x of iv) for (const [per, v] of spreadInterval(x.from.date, x.to.date, x.diff)) add(per, v);
      return { byMonth, source: 'reading' };
    }
  }
  const qp = payments.filter((p) => p.providerId === provider.id && p.quantity != null && p.quantity !== '' && !isNaN(p.quantity));
  for (const p of qp) for (const [per, w] of coverageOf(p, provider)) add(per, Number(p.quantity) * w);
  return { byMonth, source: qp.length ? 'quantity' : null };
}

/** Átlagos egységár (Ft / egység) azokra a hónapokra, ahol fogyasztás és (időarányos) költség is van. */
export function unitPrice(provider, payments, byMonth, fromPeriod, toPeriod) {
  const cost = new Map();
  for (const p of payments) {
    if (p.providerId !== provider.id) continue;
    for (const [per, w] of coverageOf(p, provider)) cost.set(per, (cost.get(per) || 0) + Number(p.amount || 0) * w);
  }
  let c = 0, q = 0;
  for (const [per, v] of byMonth) {
    if (per < fromPeriod || per > toPeriod || !(v > 0) || !cost.get(per)) continue;
    c += cost.get(per); q += v;
  }
  return q > 0 ? c / q : null;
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
/** @param opts {accrual?: boolean} accrual = időarányosan (elszámolási időszak szerint szétosztva) */
export function yearReport(year, providers, payments, properties, { accrual = false } = {}) {
  const provById = new Map(providers.map((p) => [p.id, p]));
  const y = `${year}-`;
  const pieces = [];
  for (const p of payments) {
    const parts = accrual ? coverageOf(p, provById.get(p.providerId)) : [[p.period, 1]];
    const inYear = parts.filter(([per]) => per.startsWith(y));
    if (inYear.length) pieces.push({ p, parts: inYear });
  }
  const byMonth = Array(12).fill(0);
  const byProperty = new Map();
  const byCategory = new Map();
  const byProvider = new Map();
  for (const { p, parts } of pieces) {
    const amt = parts.reduce((s, [, w]) => s + Number(p.amount || 0) * w, 0);
    const prov = provById.get(p.providerId);
    for (const [per, w] of parts) byMonth[parsePeriod(per).m - 1] += Number(p.amount || 0) * w;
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
