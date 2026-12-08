// Minimális GitHub Contents API kliens egyetlen fájl olvasásához/írásához.
// A fájl tartalma mindig ASCII JSON (titkosított boríték), ezért sima btoa/atob elég.

const API = 'https://api.github.com';

export class ConflictError extends Error {
  constructor() { super('A fájl közben megváltozott a szerveren'); this.name = 'ConflictError'; }
}

export class GitHubFile {
  /** @param {{owner:string, repo:string, path:string, branch?:string, token:string}} cfg */
  constructor(cfg) {
    this.cfg = cfg;
  }

  get url() {
    const { owner, repo, path } = this.cfg;
    const p = path.split('/').map(encodeURIComponent).join('/');
    return `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${p}`;
  }

  headers() {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.cfg.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    };
  }

  /** @returns {Promise<{json:any, sha:string} | null>} null, ha a fájl még nem létezik */
  async read() {
    const q = this.cfg.branch ? `?ref=${encodeURIComponent(this.cfg.branch)}` : '';
    const res = await fetch(this.url + q, { headers: this.headers(), cache: 'no-store' });
    if (res.status === 404) return null;
    if (!res.ok) throw await apiError(res);
    const body = await res.json();
    if (!body.content && body.size > 0) throw new Error('A fájl túl nagy a Contents API-hoz (>1 MB)');
    const text = atob(body.content.replace(/\n/g, ''));
    return { json: JSON.parse(text), sha: body.sha };
  }

  /** @returns {Promise<string>} az új sha */
  async write(json, sha, message) {
    const payload = {
      message,
      content: btoa(JSON.stringify(json)),
      ...(sha ? { sha } : {}),
      ...(this.cfg.branch ? { branch: this.cfg.branch } : {}),
    };
    const res = await fetch(this.url, {
      method: 'PUT',
      headers: { ...this.headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 409 || (res.status === 422 && !sha)) throw new ConflictError();
    if (!res.ok) throw await apiError(res);
    const body = await res.json();
    return body.content.sha;
  }
}

async function apiError(res) {
  let msg = '';
  try { msg = (await res.json()).message || ''; } catch { /* ignore */ }
  const hints = {
    401: 'Érvénytelen vagy lejárt token.',
    403: 'A tokennek nincs jogosultsága (Contents: Read and write kell az adat-repóra).',
    404: 'A repó nem található, vagy a token nem fér hozzá.',
  };
  return new Error(`GitHub hiba ${res.status}: ${hints[res.status] || msg}`);
}
