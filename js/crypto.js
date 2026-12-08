// Kliensoldali titkosítás: PBKDF2(SHA-256) -> AES-GCM 256.
// A titkosított boríték formátuma (JSON):
// { v:1, kdf:{alg:"PBKDF2", hash:"SHA-256", iter, salt}, iv, ct }   (base64 mezők)

const ITERATIONS = 600_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 0x8000) {
    s += String.fromCharCode(...arr.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function unb64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

export async function deriveKey(password, salt, iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Kulcs-kontextus: a jelszóból származtatott kulcs + a hozzá tartozó só. */
export async function newKeyContext(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return { key, salt, iter: ITERATIONS };
}

export async function keyContextForEnvelope(password, envelope) {
  const salt = unb64(envelope.kdf.salt);
  const key = await deriveKey(password, salt, envelope.kdf.iter);
  return { key, salt, iter: envelope.kdf.iter };
}

export async function encryptJson(ctx, obj) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, ctx.key, enc.encode(JSON.stringify(obj)));
  return {
    v: 1,
    kdf: { alg: 'PBKDF2', hash: 'SHA-256', iter: ctx.iter, salt: b64(ctx.salt) },
    iv: b64(iv),
    ct: b64(ct),
  };
}

/** Hibás jelszónál DOMException-t (OperationError) dob. */
export async function decryptJson(ctx, envelope) {
  if (!envelope || envelope.v !== 1) throw new Error('Ismeretlen fájlformátum');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(envelope.iv) }, ctx.key, unb64(envelope.ct));
  return JSON.parse(dec.decode(pt));
}

export function isEnvelope(x) {
  return x && x.v === 1 && x.kdf && x.iv && x.ct;
}
