// Minimális .xlsx olvasó külső függőség nélkül (böngészőben és node-ban is fut).
// Csak amit az importhoz kell: munkalapok, cellaértékek (szám, szöveg, dátum, képlet gyorsítótárazott értéke),
// összevont cellák. Kicsomagolás: DecompressionStream('deflate-raw').

const td = new TextDecoder();

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** ZIP központi könyvtár beolvasása -> { név: Uint8Array } (lusta kicsomagolás) */
async function unzip(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Nem érvényes .xlsx (zip) fájl');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Sérült zip könyvtár');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nameLen));
    const lNameLen = dv.getUint16(local + 26, true);
    const lExtraLen = dv.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    const data = u8.subarray(start, start + csize);
    files[name] = { method, data };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    has: (name) => name in files,
    async text(name) {
      const f = files[name];
      if (!f) return null;
      if (f.method === 0) return td.decode(f.data);
      if (f.method === 8) return td.decode(await inflateRaw(f.data));
      throw new Error(`Nem támogatott tömörítés: ${f.method}`);
    },
  };
}

const unescapeXml = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&');

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? unescapeXml(m[1]) : null;
};

/** "AB12" -> { c: 27, r: 11 } (0-alapú) */
export function decodeRef(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { c: c - 1, r: Number(m[2]) - 1 };
}
export function colName(c) {
  let s = '';
  for (c += 1; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + ((c - 1) % 26)) + s;
  return s;
}

function textOf(xml) {
  // <t>…</t> darabok összefűzése (rich text futásokkal együtt), fonetikus <rPh> kihagyva
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of clean.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)) out += m[1] ? unescapeXml(m[1]) : '';
  return out;
}

const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
function isDateFormat(code) {
  if (!code) return false;
  const c = code.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, '').replace(/\\./g, '');
  return /[dmyhs]/i.test(c) && !/^[#0.,\s%]*$/.test(c);
}

/** Excel sorszám -> "YYYY-MM-DD" (1900-as dátumrendszer) */
export function excelDateToISO(n, date1904 = false) {
  const ms = Math.round((n - (date1904 ? -1462 : 0) - 25569) * 86400000);
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * @returns {Promise<{name:string, cells: Map<string, {v:any, t:'n'|'s'|'d'|'b'|'e'}>, maxRow:number, maxCol:number, merges: {s:{r,c}, e:{r,c}}[]}[]>}
 * A dátum cellák értéke ISO szöveg ("YYYY-MM-DD"), t:'d'.
 */
export async function readWorkbook(buf) {
  const zip = await unzip(buf);
  const wbXml = await zip.text('xl/workbook.xml');
  if (!wbXml) throw new Error('Nem Excel munkafüzet');
  const date1904 = /date1904="(1|true)"/.test(wbXml);
  const relsXml = (await zip.text('xl/_rels/workbook.xml.rels')) || '';
  const rels = {};
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) rels[attr(m[0], 'Id')] = attr(m[0], 'Target');

  const ssXml = await zip.text('xl/sharedStrings.xml');
  const shared = ssXml ? [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1])) : [];

  const stylesXml = (await zip.text('xl/styles.xml')) || '';
  const customFmts = {};
  for (const m of stylesXml.matchAll(/<numFmt\b[^>]*>/g)) customFmts[Number(attr(m[0], 'numFmtId'))] = attr(m[0], 'formatCode');
  const cellXfs = stylesXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
  const xfIsDate = cellXfs ? [...cellXfs[1].matchAll(/<xf\b[^>]*>/g)].map((m) => {
    const id = Number(attr(m[0], 'numFmtId') || 0);
    return BUILTIN_DATE_FMTS.has(id) || isDateFormat(customFmts[id]);
  }) : [];

  const sheets = [];
  for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name');
    const rid = attr(m[0], 'r:id');
    let target = rels[rid] || '';
    target = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = await zip.text(target);
    if (!xml) continue;
    const cells = new Map();
    let maxRow = -1; let maxCol = -1;
    for (const cm of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const head = `<c${cm[1]}>`;
      const body = cm[2] || '';
      const ref = attr(head, 'r');
      if (!ref) continue;
      const t = attr(head, 't') || 'n';
      const s = Number(attr(head, 's') || 0);
      const vm = body.match(/<v>([\s\S]*?)<\/v>/);
      let v = vm ? unescapeXml(vm[1]) : null;
      let type = 'n';
      if (t === 's') { v = v == null ? null : shared[Number(v)]; type = 's'; }
      else if (t === 'inlineStr') { v = textOf(body); type = 's'; }
      else if (t === 'str') { type = 's'; }
      else if (t === 'b') { v = v === '1'; type = 'b'; }
      else if (t === 'e') { type = 'e'; }
      else if (v != null) {
        v = Number(v);
        if (xfIsDate[s]) { v = excelDateToISO(v, date1904); type = 'd'; }
      }
      if (v == null || v === '') continue;
      const { r, c } = decodeRef(ref);
      cells.set(`${r},${c}`, { v, t: type });
      if (r > maxRow) maxRow = r;
      if (c > maxCol) maxCol = c;
    }
    const merges = [...xml.matchAll(/<mergeCell\b[^>]*ref="([A-Z]+\d+):([A-Z]+\d+)"/g)]
      .map((mm) => ({ s: decodeRef(mm[1]), e: decodeRef(mm[2]) }));
    sheets.push({ name, cells, maxRow, maxCol, merges });
  }
  return sheets;
}
