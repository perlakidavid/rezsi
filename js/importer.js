// A régi Excel követőfájlok értelmezése.
//
// Felismert elrendezés: munkalaponként (pl. évenként) egy fejlécsor, abban egymás mellett
// szolgáltató-blokkok. Egy blokk első oszlopának fejléce a szolgáltató neve ("Áram (Szolgáltató)",
// "Víz", "Szemét díj"…), a további oszlopok fejlécei mezőnevek (Szla sorszáma, Elszámolási
// időszak, Összeg, Befizetés dátuma, Szla kelte, Tranzakciós azonosító, Mérő gyári száma).
// Az első oszlop sorai sorcímkék (tarifa, "elszámoló", "2026 I félév"), vagy – ha a sorban
// más adat nincs – szolgáltatóváltás (pl. "Áram (MVM)" a blokk közepén).
// Fejléc nélküli, dátumokat tartalmazó oszlop a blokkon belül = befizetés dátuma.

import { readWorkbook, colName } from './xlsx.js';
import { CATEGORIES } from './domain.js';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function classifyHeader(text) {
  const t = norm(text);
  if (!t) return null;
  if (t.includes('sorsz')) return 'invoiceNo';
  if (t.includes('idoszak')) return 'billing';
  if (t.includes('osszeg')) return 'amount';
  if (t.includes('kelte')) return 'invoiceDate';
  if (t.includes('tranzakc')) return 'txId';
  if (t.includes('mero')) return 'meter';
  if (t.includes('datum') || t.includes('befiz') || t.includes('fizetes')) return 'paidAt';
  return 'provider';
}

export function guessCategory(name) {
  const t = norm(name);
  const rules = [
    [/aram|villany|e-?on|mvm|elmu|emasz/, 'Áram'], [/gaz|fogaz|foldgaz/, 'Gáz'], [/viz|csatorna|drv|vizmu/, 'Víz-csatorna'],
    [/tavho|futes/, 'Távhő'], [/kozos/, 'Közös költség'], [/szemet|hulladek|kuka/, 'Szemétszállítás'],
    [/internet|tv|telekom|vodafone|digi|yettel/, 'Internet / TV'], [/telefon|mobil/, 'Telefon'],
    [/takarit/, 'Takarítás'], [/biztosit/, 'Lakásbiztosítás'], [/ado|epitmeny|telekado/, 'Helyi adó'],
  ];
  for (const [re, cat] of rules) if (re.test(t)) return cat;
  return CATEGORIES.at(-1);
}

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

/** "2025.03.14-2026.03.13", "2024.03.14.-2025.03.13", "2026.01.01-03.31", "2026 I félév" -> {from,to} */
export function parseBilling(text, fallbackYear) {
  const s = String(text ?? '').trim();
  if (!s) return {};
  const full = [...s.matchAll(/(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})/g)].map((m) => iso(m[1], m[2], m[3]));
  if (full.length >= 2) return { from: full[0], to: full[1] };
  if (full.length === 1) {
    const short = s.slice(s.indexOf(full[0].slice(0, 4)) + 4).match(/-\s*(\d{1,2})\s*\.\s*(\d{1,2})\.?\s*$/);
    if (short) return { from: full[0], to: iso(full[0].slice(0, 4), short[1], short[2]) };
    return { from: full[0], to: full[0] };
  }
  const half = norm(s).match(/(\d{4})\s*(ii|i)\s*\.?\s*felev/);
  if (half) return half[2] === 'i' ? { from: `${half[1]}-01-01`, to: `${half[1]}-06-30` } : { from: `${half[1]}-07-01`, to: `${half[1]}-12-31` };
  const q = norm(s).match(/(\d{4})\s*(i{1,3}|iv|[1-4])\s*\.?\s*negyedev/);
  if (q) {
    const n = { i: 1, ii: 2, iii: 3, iv: 4 }[q[2]] || Number(q[2]);
    const last = new Date(Number(q[1]), n * 3, 0).getDate();
    return { from: iso(q[1], n * 3 - 2, 1), to: iso(q[1], n * 3, last) };
  }
  void fallbackYear;
  return {};
}

function parseLooseDate(v) {
  if (v == null) return null;
  if (v.t === 'd') return v.v;
  const m = String(v.v).match(/^\s*(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\.?\s*$/);
  return m ? iso(m[1], m[2], m[3]) : null;
}

const asText = (v) => (v == null ? '' : typeof v.v === 'number' ? String(v.v) : cleanName(v.v));
const looksLikeNote = (s) => /[a-záéíóöőúüű]{3,}\s+[a-záéíóöőúüű]{3,}/i.test(s);

function hash(str) {
  // két FNV-1a 32 bites hash -> 64 bit jellegű, base36
  let h1 = 0x811c9dc5; let h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

/** Egy munkalap feldolgozása -> számlarekordok */
export function parseSheet(sheet) {
  const get = (r, c) => sheet.cells.get(`${r},${c}`);
  // összevont cellák: a bal felső érték minden cellára érvényes
  const mergedVal = new Map();
  for (const m of sheet.merges) {
    const top = get(m.s.r, m.s.c);
    if (!top) continue;
    for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) mergedVal.set(`${r},${c}`, top);
  }
  const val = (r, c) => get(r, c) ?? mergedVal.get(`${r},${c}`);

  // fejlécsor: az első sor (első 5-ből), amelyben "összeg" szerepel
  let hr = -1;
  for (let r = 0; r <= Math.min(4, sheet.maxRow); r++) {
    for (let c = 0; c <= sheet.maxCol; c++) {
      const v = get(r, c);
      if (v?.t === 's' && classifyHeader(v.v) === 'amount') { hr = r; break; }
    }
    if (hr >= 0) break;
  }
  if (hr < 0) return { records: [], skipped: true };

  // blokkok
  const blocks = [];
  for (let c = 0; c <= sheet.maxCol; c++) {
    const v = get(hr, c);
    const kind = v?.t === 's' ? classifyHeader(v.v) : null;
    if (kind === 'provider') blocks.push({ start: c, name: cleanName(v.v), cols: {} });
    else if (kind && blocks.length) blocks.at(-1).cols[kind] ??= c;
  }
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    b.end = (blocks[i + 1]?.start ?? sheet.maxCol + 1) - 1;
    // fejléc nélküli oszlopok: ha főleg dátum van benne és nincs még befizetés-oszlop -> az
    if (b.cols.paidAt == null) {
      for (let c = b.start + 1; c <= b.end; c++) {
        if (get(hr, c) || Object.values(b.cols).includes(c)) continue;
        let dates = 0; let other = 0;
        for (let r = hr + 1; r <= sheet.maxRow; r++) {
          const v = val(r, c);
          if (!v) continue;
          if (parseLooseDate(v)) dates++; else other++;
        }
        if (dates > 0 && dates >= other) { b.cols.paidAt = c; break; }
      }
    }
  }

  const year = /^\d{4}$/.test(sheet.name.trim()) ? Number(sheet.name.trim()) : null;
  const records = [];
  const warnings = [];
  for (const b of blocks) {
    if (b.cols.amount == null) { warnings.push(`${sheet.name}: „${b.name}” blokkban nincs Összeg oszlop – kihagyva`); continue; }
    let provider = b.name;
    for (let r = hr + 1; r <= sheet.maxRow; r++) {
      const label = asText(get(r, b.start));
      const amountCell = val(r, b.cols.amount);
      const fieldsInRow = Object.values(b.cols).some((c) => get(r, c));
      if (!amountCell && label && !fieldsInRow) { provider = label; continue; } // szolgáltatóváltás
      if (!amountCell) continue;
      const amount = typeof amountCell.v === 'number' ? amountCell.v : Number(String(amountCell.v).replace(/[^\d,.-]/g, '').replace(',', '.'));
      if (!Number.isFinite(amount)) { warnings.push(`${sheet.name}!${colName(b.cols.amount)}${r + 1}: nem szám összeg („${amountCell.v}”)`); continue; }

      let invoiceNo = b.cols.invoiceNo != null ? asText(get(r, b.cols.invoiceNo)) : '';
      let note = '';
      if (invoiceNo && looksLikeNote(invoiceNo)) { note = invoiceNo; invoiceNo = ''; }
      const billingCell = b.cols.billing != null ? get(r, b.cols.billing) : null;
      const billText = billingCell ? asText(billingCell) : '';
      let bill = billingCell?.t === 'd' ? { from: billingCell.v, to: billingCell.v } : parseBilling(billText, year);
      if (!bill.from && label) bill = parseBilling(label, year);
      const paidCell = b.cols.paidAt != null ? val(r, b.cols.paidAt) : null;
      const paidAt = parseLooseDate(paidCell);
      const invoiceDate = b.cols.invoiceDate != null ? parseLooseDate(val(r, b.cols.invoiceDate)) : null;
      const txId = b.cols.txId != null ? asText(val(r, b.cols.txId)).replace(/\.$/, '') : '';
      const meter = b.cols.meter != null ? asText(get(r, b.cols.meter)) : '';

      const period = (paidAt || bill.to || invoiceDate || (year ? `${year}-01` : '')).slice(0, 7);
      records.push({
        sheet: sheet.name, cell: `${colName(b.start)}${r + 1}`, providerName: cleanName(provider),
        label, invoiceNo, billText, billFrom: bill.from || null, billTo: bill.to || null,
        amount: Math.round(amount), paidAt, invoiceDate, txId, meter, note, period, periodGuessed: !paidAt && !bill.to && !invoiceDate,
      });
    }
  }
  return { records, warnings };
}

function guessCycle(recs) {
  // 1) ha van elszámolási időszak: a hosszak mediánja napban
  const days = recs.filter((r) => r.billFrom && r.billTo && r.billTo > r.billFrom)
    .map((r) => (new Date(r.billTo) - new Date(r.billFrom)) / 86400000).sort((a, b) => a - b);
  if (days.length) {
    const d = days[Math.floor(days.length / 2)];
    return d <= 45 ? 'monthly' : d <= 75 ? 'bimonthly' : d <= 135 ? 'quarterly' : d <= 270 ? 'semiannual' : 'yearly';
  }
  // 2) különben évenként a különböző fizetési hónapok száma, medián
  const perYear = new Map();
  for (const r of recs) {
    const y = (r.period || '').slice(0, 4);
    if (!y) continue;
    if (!perYear.has(y)) perYear.set(y, new Set());
    perYear.get(y).add(r.period);
  }
  const counts = [...perYear.values()].map((x) => x.size).sort((a, b) => a - b);
  if (!counts.length) return 'irregular';
  const med = counts[Math.floor(counts.length / 2)];
  return med >= 10 ? 'monthly' : med >= 5 ? 'bimonthly' : med >= 3 ? 'quarterly' : med === 2 ? 'semiannual' : 'yearly';
}

function uniqueMeters(recs) {
  const seen = new Map();
  for (const r of recs) {
    if (!r.meter) continue;
    const k = r.meter.replace(/[^0-9a-z]/gi, '').toUpperCase();
    if (!seen.has(k)) seen.set(k, r.meter);
  }
  return [...seen.values()];
}

/** Ingatlan-név javaslat a fájlnévből: "Rezsi fizetés -Minta_utca.xlsx" -> "Minta utca" */
export function propertyNameFromFile(fileName) {
  let s = fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
  s = s.replace(/rezsi/ig, '').replace(/fizet[ée]s(ek)?/ig, '').replace(/k[öo]vet[őo]/ig, '');
  s = s.replace(/^[\s\-–_.]+|[\s\-–_.]+$/g, '').replace(/\s+/g, ' ');
  return s ? s[0].toLocaleUpperCase('hu') + s.slice(1) : 'Ingatlan';
}

/** Teljes munkafüzet elemzése. */
export async function analyzeWorkbook(buf, fileName = '') {
  const sheets = await readWorkbook(buf);
  const records = [];
  const warnings = [];
  const skippedSheets = [];
  for (const sh of sheets) {
    const res = parseSheet(sh);
    if (res.skipped) { skippedSheets.push(sh.name); continue; }
    records.push(...res.records);
    warnings.push(...res.warnings);
  }
  const today = new Date().toISOString().slice(0, 10);
  const byProv = new Map();
  for (const r of records) {
    const where = `${r.sheet}!${r.cell} (${r.providerName})`;
    if (r.paidAt && r.paidAt > today) warnings.push(`${where}: a befizetés dátuma a jövőben van (${r.paidAt}) – elírás?`);
    else if (r.paidAt && r.billTo && (new Date(r.paidAt) - new Date(r.billTo)) / 86400000 > 270) {
      warnings.push(`${where}: a befizetés (${r.paidAt}) jóval az elszámolási időszak vége (${r.billTo}) után – elírás?`);
    }
    if (r.paidAt && r.billFrom && r.paidAt < r.billFrom) warnings.push(`${where}: a befizetés (${r.paidAt}) az elszámolási időszak kezdete előtt van – elírás?`);
    const k = norm(r.providerName);
    if (!byProv.has(k)) byProv.set(k, { key: k, name: r.providerName, records: [] });
    byProv.get(k).records.push(r);
  }
  for (const p of byProv.values()) {
    const known = p.records.map((r) => r.period).filter(Boolean).sort();
    for (const r of p.records) if (!r.period && known.length) { r.period = known[0]; r.periodGuessed = true; }
  }
  const providers = [...byProv.values()].map((p) => {
    const periods = p.records.map((r) => r.period).filter(Boolean).sort();
    return {
      key: p.key, name: p.name, category: guessCategory(p.name), cycle: guessCycle(p.records),
      count: p.records.length, total: p.records.reduce((s, r) => s + r.amount, 0),
      first: periods[0], last: periods.at(-1),
      meters: uniqueMeters(p.records),
      unpaid: p.records.filter((r) => !r.paidAt).length,
    };
  });
  return { fileName, propertyName: propertyNameFromFile(fileName), providers, records, warnings, skippedSheets };
}

/**
 * Az elemzésből app-rekordok.
 * @param analysis analyzeWorkbook eredménye
 * @param opts {propertyId, providerMap: {[key]: existingProviderId | null}, assumePaid:boolean, since:'YYYY-MM'}
 * @returns {{newProviders: object[], payments: object[]}}
 */
export function buildImport(analysis, { propertyId, providerMap = {}, assumePaid = true, since }) {
  const newProviders = [];
  const idFor = {};
  for (const p of analysis.providers) {
    if (providerMap[p.key]) { idFor[p.key] = providerMap[p.key]; continue; }
    const id = `imp-${hash(`${propertyId}|${p.key}`)}`;
    idFor[p.key] = id;
    newProviders.push({
      id, propertyId, name: p.name, category: p.category, cycle: p.cycle,
      paymentMethod: 'transfer', active: true, since,
      meterIds: p.meters.join(', '), notes: `Importálva: ${analysis.fileName}`,
    });
  }
  const payments = analysis.records.map((r) => {
    const provKey = norm(r.providerName);
    const ident = r.invoiceNo ? `inv|${r.invoiceNo}` : `pos|${r.sheet}|${r.cell}|${r.amount}`;
    const noteParts = [r.note, r.txId && `Tranzakció: ${r.txId}`, r.periodGuessed && 'időszak becsült'].filter(Boolean);
    return {
      id: `x-${hash(`${propertyId}|${provKey}|${ident}`)}`,
      providerId: idFor[provKey], period: r.period, amount: r.amount,
      paid: r.paidAt ? true : assumePaid, paidAt: r.paidAt || null,
      invoiceNo: r.invoiceNo || '', billFrom: r.billFrom, billTo: r.billTo,
      label: [r.label, r.meter].filter(Boolean).join(' · '),
      note: noteParts.join('; '), source: 'excel',
    };
  });
  return { newProviders, payments };
}

/**
 * Import összevetése a meglévő adatokkal, hogy az app maradhasson az egyetlen igazságforrás:
 * - amit az appban rögzítettek vagy módosítottak, azt az import soha nem írja felül;
 * - ha ugyanaz a számla (szolgáltató + számlaszám) már szerepel, kihagyjuk;
 * - korábbi importból származó, érintetlen tételt frissíthet (pl. javított Excel).
 * @returns {{toWrite: object[], skipped: number}}
 */
export function mergeImport(existingPayments, payments) {
  const byId = new Map(existingPayments.map((p) => [p.id, p]));
  const byInvoice = new Map(existingPayments.filter((p) => p.invoiceNo).map((p) => [`${p.providerId}|${p.invoiceNo}`, p]));
  const toWrite = [];
  let skipped = 0;
  for (const p of payments) {
    const old = byId.get(p.id);
    if (old) {
      if (old.source !== 'excel' || old.editedInApp) { skipped++; continue; }
      toWrite.push(p);
      continue;
    }
    const twin = p.invoiceNo && byInvoice.get(`${p.providerId}|${p.invoiceNo}`);
    if (twin) { skipped++; continue; }
    toWrite.push(p);
  }
  return { toWrite, skipped };
}
