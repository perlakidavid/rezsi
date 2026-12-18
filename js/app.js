import { store, uid } from './store.js';
import {
  CATEGORIES, CYCLES, METHODS, MONTHS, MONTHS_SHORT, STATUS_LABEL,
  addMonths, currentPeriod, periodLabel, todayISO, isDue, dueDate, statusOf,
  overdueBefore, expectedAmount, money, shortDate, yearReport, isPaid, openInvoices, billingLabel, coveredNearby,
  coveringPayment, nextDuePeriod, monthShare, monthTotalAccrual,
  METERING, defaultUnit, qty, readingIntervals, consumptionByMonth, unitPrice,
} from './domain.js';
import { sampleData } from './sample.js';
import { isEnvelope } from './crypto.js';

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

// HTML escape
const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl2br = (s) => h(s).replace(/\n/g, '<br>');
const sel = (cond) => (cond ? 'selected' : '');

const ui = {
  month: currentPeriod(),
  property: null, // null = alapértelmezett (lakóingatlan)
  year: new Date().getFullYear(),
  accrual: false, // kimutatás: időarányosan (elszámolási időszak szerint)
};

// ------------------------------------------------------------------ router
function route() {
  const hash = location.hash.replace(/^#\/?/, '');
  const [path] = hash.split('?');
  return path.split('/').filter(Boolean);
}

function render() {
  if (!store.isConfigured) return renderSetup();
  if (!store.unlocked) return renderLock();
  const r = route();
  const tab = r[0] || '';
  let body;
  switch (tab) {
    case '': body = viewOverview(); break;
    case 'szolgaltatok': body = viewProviders(); break;
    case 'szolgaltato':
      body = r[1] === 'uj' ? viewProviderForm(null)
        : r[2] === 'szerkeszt' ? viewProviderForm(r[1]) : viewProvider(r[1]);
      break;
    case 'kimutatas': body = viewReports(); break;
    case 'veszhelyzet': body = viewEmergency(); break;
    case 'beallitasok': body = viewSettings(); break;
    case 'ingatlan': body = viewPropertyForm(r[1] === 'uj' ? null : r[1]); break;
    default: body = `<p>Nincs ilyen oldal.</p>`;
  }
  const navTab = tab === 'szolgaltato' ? 'szolgaltatok' : tab === 'ingatlan' ? 'beallitasok' : tab;
  app.innerHTML = `
    <header class="topbar">
      <a href="#/" class="brand">Rezsi</a>
      <nav class="topnav">
        ${tabLink('', '🏠', 'Áttekintő', navTab)}
        ${tabLink('szolgaltatok', '📇', 'Szolgáltatók', navTab)}
        ${tabLink('kimutatas', '📊', 'Kimutatás', navTab)}
        ${tabLink('veszhelyzet', '🆘', 'Ha velem történik valami', navTab)}
        ${tabLink('beallitasok', '⚙️', 'Beállítások', navTab)}
      </nav>
      ${syncBadge()}
    </header>
    <main class="content">${body}</main>
    <nav class="tabbar">
      ${tabLink('', '🏠', 'Áttekintő', navTab)}
      ${tabLink('szolgaltatok', '📇', 'Szolgáltatók', navTab)}
      ${tabLink('kimutatas', '📊', 'Kimutatás', navTab)}
      ${tabLink('veszhelyzet', '🆘', 'Ha velem…', navTab)}
      ${tabLink('beallitasok', '⚙️', 'Beállítás', navTab)}
    </nav>`;
}

function tabLink(path, icon, label, active) {
  return `<a href="#/${path}" class="${active === path ? 'active' : ''}"><span>${icon}</span>${label}</a>`;
}

function syncBadge() {
  if (!store.isGitHub) return `<span class="sync local" title="Az adat csak ezen az eszközön van">Csak helyi</span>`;
  const { status, message } = store.syncState;
  const map = { idle: ['', '…'], syncing: ['syncing', 'Szinkron…'], ok: ['ok', '✓ Mentve'], offline: ['offline', 'Offline'], error: ['error', '⚠ Hiba'] };
  const [cls, label] = map[status] || map.idle;
  return `<button class="sync ${cls}" data-action="sync" title="${h(message)}">${store.dirty && status !== 'syncing' ? '● ' : ''}${label}</button>`;
}

// ------------------------------------------------------------------ setup / lock
function renderSetup() {
  app.innerHTML = `
  <main class="content narrow">
    <h1>Rezsi – első beállítás</h1>
    <p class="muted">Az adatok titkosítva tárolódnak. A közös jelszó nélkül senki nem tudja elolvasni őket – a jelszót tárold az Apple Jelszavak közös csoportjában.</p>
    <form id="setup-form" class="card form">
      <fieldset class="seg">
        <label><input type="radio" name="mode" value="github" checked> Szinkron a privát GitHub repóval</label>
        <label><input type="radio" name="mode" value="local"> Csak ezen az eszközön (kipróbálás)</label>
      </fieldset>
      <div class="gh-fields">
        <label>GitHub felhasználó / szervezet<input name="owner" autocomplete="off" autocapitalize="off" placeholder="pl. kovacspeter"></label>
        <label>Adat-repó neve<input name="repo" value="rezsi-adat" autocapitalize="off"></label>
        <label>Fájl útvonala<input name="path" value="rezsi.json.enc" autocapitalize="off"></label>
        <label>Hozzáférési token (fine-grained PAT)
          <input name="token" type="password" autocomplete="off" placeholder="github_pat_…">
          <small>Csak a <b>rezsi-adat</b> repóra, „Contents: Read and write” joggal. Lásd Apple Jelszavak → „Rezsi GitHub token”.</small>
        </label>
      </div>
      <label>Ki használja ezt az eszközt?<input name="deviceName" placeholder="pl. Péter" required></label>
      <label>Közös jelszó<input name="password" type="password" required autocomplete="current-password"></label>
      <label class="new-only">Jelszó még egyszer (csak ha most hozod létre az adatfájlt)<input name="password2" type="password" autocomplete="new-password"></label>
      <label class="check"><input type="checkbox" name="sample"> Mintaadattal induljon (ha még nincs adatfájl)</label>
      <label class="check"><input type="checkbox" name="remember" checked> Ezen az eszközön maradjak belépve</label>
      <p class="error" id="setup-error"></p>
      <button class="btn primary" type="submit">Indítás</button>
    </form>
  </main>`;
  const form = $('#setup-form');
  const toggle = () => { form.querySelector('.gh-fields').hidden = form.mode.value !== 'github'; };
  form.addEventListener('change', toggle);
  toggle();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const err = $('#setup-error');
    err.textContent = '';
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Dolgozom…';
    try {
      const cfg = f.mode === 'github'
        ? { mode: 'github', owner: f.owner.trim(), repo: f.repo.trim(), path: f.path.trim(), token: f.token.trim(), deviceName: f.deviceName.trim() }
        : { mode: 'local', deviceName: f.deviceName.trim() };
      if (cfg.mode === 'github' && (!cfg.owner || !cfg.repo || !cfg.path || !cfg.token)) throw new Error('Töltsd ki a GitHub mezőket.');
      if (f.password.length < 10) throw new Error('A jelszó legyen legalább 10 karakter.');
      // Jelszó-megerősítés csak új adatfájlnál kell; a store.setup jelzi, ha nincs távoli fájl.
      const initial = f.sample ? sampleData() : null;
      if (f.password2 && f.password2 !== f.password) throw new Error('A két jelszó nem egyezik.');
      if (cfg.mode === 'local' && !f.password2) throw new Error('Új adatfájlnál add meg a jelszót kétszer.');
      if (cfg.mode === 'github' && !f.password2) {
        // csak akkor engedjük, ha már létezik távoli fájl
        const { GitHubFile } = await import('./github.js');
        const exists = await new GitHubFile(cfg).read();
        if (!exists) throw new Error('Még nincs adatfájl a repóban – új létrehozásához add meg a jelszót kétszer.');
      }
      await store.setup(cfg, f.password, initial, !!f.remember);
      location.hash = '#/';
      render();
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false; btn.textContent = 'Indítás';
    }
  });
}

function renderLock() {
  app.innerHTML = `
  <main class="content narrow">
    <h1>Rezsi</h1>
    <form id="lock-form" class="card form">
      <label>Közös jelszó<input name="password" type="password" required autofocus autocomplete="current-password"></label>
      <label class="check"><input type="checkbox" name="remember" checked> Ezen az eszközön maradjak belépve</label>
      <p class="error" id="lock-error"></p>
      <button class="btn primary">Feloldás</button>
    </form>
    <p class="center"><button class="link danger" data-action="reset-device">Eszköz alaphelyzetbe állítása…</button></p>
  </main>`;
  $('#lock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('button');
    btn.disabled = true; btn.textContent = 'Feloldás…';
    try {
      await store.unlock(f.password, !!f.remember);
      render();
    } catch (ex) {
      $('#lock-error').textContent = ex.message;
      btn.disabled = false; btn.textContent = 'Feloldás';
    }
  });
}

// ------------------------------------------------------------------ helpers
function providersSorted() {
  const props = propsOrdered();
  const order = new Map(props.map((p, i) => [p.id, i]));
  return store.list('providers').sort((a, b) =>
    (order.get(a.propertyId) ?? 99) - (order.get(b.propertyId) ?? 99) || a.name.localeCompare(b.name, 'hu'));
}
const propName = (id) => store.get('properties', id)?.name || 'Ingatlan nélkül';

/** Ingatlanok: a lakóingatlan (home) elöl, a többi az eredeti sorrendben. */
function propsOrdered() {
  const props = store.list('properties');
  return [...props.filter((p) => p.home), ...props.filter((p) => !p.home)];
}
/** Az aktív ingatlan-szűrő: választott ingatlan, 'all', vagy alapértelmezésként a lakóingatlan. */
function curProp() {
  const props = propsOrdered();
  if (ui.property === 'all' && props.length > 1) return 'all';
  if (ui.property && props.some((p) => p.id === ui.property)) return ui.property;
  return props[0]?.id || 'all';
}

function propertyFilter() {
  const props = propsOrdered();
  if (props.length < 2) return '';
  const cur = curProp();
  return `<div class="chips">
    ${props.map((p) => `<button data-action="filter" data-id="${h(p.id)}" class="chip ${cur === p.id ? 'on' : ''}">${p.home ? '🏠 ' : ''}${h(p.name)}</button>`).join('')}
    <button data-action="filter" data-id="all" class="chip ${cur === 'all' ? 'on' : ''}">Mind</button>
  </div>`;
}
const matchProp = (pv) => { const cur = curProp(); return cur === 'all' || pv.propertyId === cur; };

function groupByProperty(items, getProv) {
  const groups = new Map();
  for (const it of items) {
    const k = getProv(it).propertyId || '';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  return groups;
}

// ------------------------------------------------------------------ overview
function viewOverview() {
  const period = ui.month;
  const payments = store.list('payments');
  const providers = providersSorted().filter(matchProp);
  // Megjelenik: ami esedékes vagy van tétele a hónapban, valamint az ingatlanonként "mindig listázott" szolgáltatók.
  const rows = providers
    .map((pv) => {
      const pays = payments.filter((p) => p.providerId === pv.id && p.period === period);
      let status = statusOf(pv, period, payments);
      let cover = null;
      if (status === 'none' && !pays.length) {
        cover = coveringPayment(pv, period, payments);
        if (cover || coveredNearby(pv, period, payments)) status = 'covered';
      }
      return { pv, status, pays, cover };
    })
    .filter((r) => r.pays.length || (r.status !== 'none' && r.status !== 'covered')
      || (r.pv.active !== false && (!r.pv.until || period <= r.pv.until) && alwaysListed(r.pv)));
  const isDueRow = (r) => r.status !== 'none' && r.status !== 'covered';
  const dueRows = rows.filter(isDueRow);

  const paidSum = dueRows.reduce((s, r) => s + r.pays.filter(isPaid).reduce((a, p) => a + Number(p.amount || 0), 0), 0);
  const openRows = dueRows.filter((r) => r.status !== 'paid');
  const openSum = openRows.reduce((s, r) => s + (r.status === 'unpaid'
    ? r.pays.filter((p) => !isPaid(p)).reduce((a, p) => a + Number(p.amount || 0), 0)
    : (expectedAmount(r.pv, payments) || 0)), 0);
  const doneCount = dueRows.length - openRows.length;
  // haladás: az e havi számlák + a korábbi számlával már lefedett (két-/háromhavi) tételek
  const trackRows = rows.filter((r) => isDueRow(r) || r.status === 'covered');
  const okCount = trackRows.filter((r) => r.status === 'paid' || r.status === 'covered').length;
  const pct = trackRows.length ? Math.round((okCount / trackRows.length) * 100) : 0;
  const provIds = new Set(providers.map((p) => p.id));
  // összehasonlítás időarányosan: a két-/háromhavi számlák az elszámolási időszakukra szétosztva
  const cmpNow = monthTotalAccrual(providers, period, payments);
  const cmpPrev = monthTotalAccrual(providers, addMonths(period, -1), payments);
  const cmpYear = monthTotalAccrual(providers, addMonths(period, -12), payments);
  const isCurrent = period === currentPeriod();
  const older = isCurrent || period > currentPeriod() ? overdueBefore(providers, payments, period, 12) : [];
  const openOther = openInvoices(payments).filter((p) => p.period !== period && provIds.has(p.providerId));

  const groups = groupByProperty(rows, (r) => r.pv);
  const order = { unpaid: 0, overdue: 0, soon: 1, due: 2, paid: 3, covered: 4, none: 5 };
  const groupHead = (pid, list) => {
    const track = list.filter((r) => isDueRow(r) || r.status === 'covered');
    const ok = track.filter((r) => r.status === 'paid' || r.status === 'covered').length;
    const all = track.length > 0 && ok === track.length;
    return `<h2 class="group-head ${all ? 'all-paid' : ''}"><span>${h(propName(pid))}</span>
      ${track.length ? `<span class="group-count">${all ? '✓ minden rendben' : `${ok} / ${track.length} rendben`}</span>` : ''}</h2>`;
  };

  return `
    <div class="month-nav">
      <button class="btn icon" data-action="month" data-delta="-1" aria-label="Előző hónap">‹</button>
      <h1>${periodLabel(period)}</h1>
      <button class="btn icon" data-action="month" data-delta="1" aria-label="Következő hónap">›</button>
    </div>
    ${!isCurrent ? `<p class="center"><button class="link" data-action="month-today">Ugrás az aktuális hónapra</button></p>` : ''}
    ${propertyFilter()}
    <div class="stats">
      <div class="stat ${dueRows.length && !openRows.length ? 'good' : ''}"><div class="stat-label">Fizetve</div><div class="stat-value">${money(paidSum)}</div><div class="stat-sub">${doneCount} / ${dueRows.length} e havi számla</div></div>
      <div class="stat"><div class="stat-label">Hátra (becsült)</div><div class="stat-value">${money(openSum)}</div><div class="stat-sub">${openRows.length} számla</div></div>
      <div class="stat"><div class="stat-label">Ebben a hónapban fizetendő</div><div class="stat-value">${money(paidSum + openSum)}</div><div class="stat-sub">fizetett + hátralévő</div></div>
    </div>
    ${trackRows.length ? `<div class="progress ${okCount === trackRows.length ? 'done' : ''}" title="Rendben = ebben a hónapban kifizetve, vagy egy korábbi (két-/háromhavi) számla már lefedi">
      <div class="progress-bar" style="width:${pct}%"></div>
      <span class="progress-label">${okCount === trackRows.length ? '✓ Ebben a hónapban minden rendben' : `${okCount} / ${trackRows.length} rendben · ${openRows.length} fizetendő`}</span></div>` : ''}
    ${older.length ? `
      <section class="card warn">
        <h2>⚠ Elmaradt korábbi tételek</h2>
        ${older.map(({ provider: pv, period: p }) => `
          <div class="item status-overdue">
            <a class="item-main" href="#/szolgaltato/${h(pv.id)}">
              <div class="item-title">${h(pv.name)}</div>
              <div class="item-sub">${periodLabel(p)} · ${h(propName(pv.propertyId))} · határidő ${shortDate(dueDate(pv, p))}</div>
            </a>
            <div class="item-side"><button class="btn pay" data-action="pay" data-provider="${h(pv.id)}" data-period="${p}" title="Fizetettnek jelölöm">✓ Kifizettem</button></div>
          </div>`).join('')}
      </section>` : ''}
    ${openOther.length ? `
      <section class="card warn">
        <h2>🧾 Nyitott számlák más hónapokból</h2>
        ${openOther.map((p) => {
          const pv = store.get('providers', p.providerId);
          return `<div class="item status-overdue">
            <a class="item-main" href="#/szolgaltato/${h(p.providerId)}">
              <div class="item-title">${h(pv?.name || '?')} · ${money(p.amount)}</div>
              <div class="item-sub">${[periodLabel(p.period), propName(pv?.propertyId), p.invoiceNo && `számla: ${p.invoiceNo}`, billingLabel(p)].filter(Boolean).map(h).join(' · ')}</div>
            </a>
            <div class="item-side"><button class="btn pay" data-action="pay-edit" data-id="${h(p.id)}" data-mark="1" title="Fizetettnek jelölöm">✓ Kifizettem</button></div>
          </div>`;
        }).join('')}
      </section>` : ''}
    ${rows.length === 0 ? `<p class="empty">Ehhez az ingatlanhoz még nincs szolgáltató.${store.list('providers').length ? '' : ' Vegyél fel szolgáltatókat a <a href="#/szolgaltatok">Szolgáltatók</a> fülön.'}</p>` : ''}
    <div class="cols">${[...groups.entries()].map(([pid, list]) => `
      <section class="group">
        ${groupHead(pid, list)}
        ${list.sort((a, b) => order[a.status] - order[b.status]).map(itemRow).join('')}
      </section>`).join('')}</div>
    <p class="center"><button class="btn" data-action="pay" data-free="1" data-period="${period}">+ Új számla / fizetés rögzítése</button></p>
    ${rows.length ? compareCard(period, cmpNow, cmpPrev, cmpYear) : ''}`;
}

/** Külön összehasonlító kártya: előző hónap és tavalyi azonos hónap, időarányos havi költséggel. */
function compareCard(period, now, prev, year) {
  const est = (r) => (r.estimated ? '<small class="muted"> (becsült)</small>' : '');
  const delta = (a, b) => {
    if (!b) return '<span class="delta muted">nincs adat</span>';
    const d = Math.round(((a - b) / b) * 100);
    if (d === 0) return '<span class="delta">± 0%</span>';
    return `<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}%</span>`;
  };
  const m = MONTHS[Number(period.slice(5)) - 1];
  return `
    <section class="card compare">
      <h2>Összehasonlítás <small class="muted">– időarányos havi költség</small></h2>
      <div class="compare-now">${periodLabel(period)}: <b>${money(now.amount)}</b>${est(now)}</div>
      <div class="compare-grid">
        <div class="compare-cell">
          <div class="stat-label">Előző hónaphoz (${periodLabel(addMonths(period, -1))})</div>
          <div class="stat-value">${money(prev.amount)}${est(prev)}</div>
          ${delta(now.amount, prev.amount)}
        </div>
        <div class="compare-cell">
          <div class="stat-label">Tavaly ugyanehhez (${Number(period.slice(0, 4)) - 1}. ${m})</div>
          <div class="stat-value">${money(year.amount)}${est(year)}</div>
          ${delta(now.amount, year.amount)}
        </div>
      </div>
      <p class="muted small">A két-/háromhavi számlák összege az elszámolási időszak hónapjaira van szétosztva, így a hónapok összevethetők. Ahol még nincs rögzített számla, ott a várható összeg arányos része szerepel (becsült).</p>
    </section>`;
}

// ------------------------------------------------------------------ fogyasztás
const unitOf = (pv) => pv?.unit || defaultUnit(pv?.category);
const readingsOf = (pvId) => store.list('readings').filter((r) => r.providerId === pvId)
  .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0)));
const parseNum = (v) => (v == null || String(v).trim() === '' ? null : Number(String(v).replace(/\s/g, '').replace(',', '.')));

function openReadingDialog({ providerId, readingId }) {
  const existing = readingId ? store.get('readings', readingId) : null;
  const pv = store.get('providers', existing?.providerId || providerId);
  if (!pv) return;
  const unit = unitOf(pv);
  const others = readingsOf(pv.id).filter((r) => r.id !== existing?.id);
  const dlg = openDialog(`
    <form class="form" id="reading-form">
      <h2>${existing ? 'Leolvasás módosítása' : 'Óraállás rögzítése'}</h2>
      <p><b>${h(pv.name)}</b><br><span class="muted">${h(propName(pv.propertyId))}${pv.meterIds ? ' · ' + h(pv.meterIds) : ''}</span></p>
      <div class="row">
        <label>Leolvasás napja<input type="date" name="date" value="${h(existing?.date || todayISO())}" required></label>
        <label>Óraállás (${h(unit || 'egység')})<input name="value" inputmode="decimal" value="${h(existing?.value ?? '')}" required autocomplete="off"></label>
      </div>
      <p class="muted small reading-hint"></p>
      <label class="check"><input type="checkbox" name="reset" ${existing?.reset ? 'checked' : ''}> Mérőcsere – ez az új óra kezdőállása</label>
      <label>Megjegyzés<input name="note" value="${h(existing?.note || '')}" placeholder="pl. bediktálva a portálon"></label>
      <div class="actions">
        ${existing ? '<button type="button" class="btn danger" data-act="delete">Törlés</button>' : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" data-act="cancel">Mégse</button>
        <button class="btn primary">Mentés</button>
      </div>
    </form>`);
  const form = $('#reading-form', dlg);
  const hint = $('.reading-hint', dlg);
  const prevOf = () => others.find((r) => r.date <= form.date.value) || null;
  const update = () => {
    const prev = prevOf();
    const v = parseNum(form.value.value);
    if (!prev) { hint.textContent = 'Ez lesz az első leolvasás – a fogyasztás a következőtől számolható.'; return; }
    const base = `Előző: ${qty(Number(prev.value), unit)} (${shortDate(prev.date)})`;
    if (v == null || isNaN(v)) { hint.textContent = base; return; }
    const diff = v - Number(prev.value);
    const days = Math.round((Date.parse(form.date.value) - Date.parse(prev.date)) / 86400000);
    hint.innerHTML = form.reset.checked ? `${h(base)} · mérőcsere: nem számolunk különbséget`
      : diff < 0 ? `${h(base)} · <b class="bad-text">kevesebb, mint az előző!</b> Elírás, vagy mérőcsere?`
        : `${h(base)} · fogyasztás: <b>${qty(diff, unit)}</b>${days > 0 ? ` ${days} nap alatt (${qty(diff / days, unit)}/nap)` : ''}`;
  };
  for (const n of ['date', 'value', 'reset']) form[n].addEventListener('input', update);
  update();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = parseNum(form.value.value);
    if (v == null || isNaN(v) || v < 0) { alert('Adj meg egy érvényes óraállást.'); return; }
    const prev = prevOf();
    if (prev && !form.reset.checked && v < Number(prev.value)
      && !confirm('Az óraállás kevesebb, mint az előző leolvasás. Mégis mented? (Mérőcserénél pipáld be a „Mérőcsere” mezőt.)')) return;
    await store.upsert('readings', {
      ...(existing || {}), providerId: pv.id, date: form.date.value, value: v, reset: form.reset.checked,
      note: form.note.value.trim(), by: existing?.by || store.config.deviceName || '',
    });
    dlg.close();
  });
  dlg.addEventListener('click', async (e) => {
    const act = e.target.dataset?.act;
    if (act === 'cancel') dlg.close();
    if (act === 'delete' && confirm('Törlöd ezt a leolvasást?')) { await store.remove('readings', existing.id); dlg.close(); }
  });
}

/** Fogyasztás kártya a szolgáltató adatlapján. */
function consumptionCard(pv, payments) {
  if (!pv.metering) return '';
  const unit = unitOf(pv);
  const readings = readingsOf(pv.id);
  const { byMonth, source } = consumptionByMonth(pv, readings, payments);
  const now = currentPeriod();
  const from12 = addMonths(now, -12);
  const last12 = [...byMonth].filter(([per]) => per >= from12 && per < now);
  const avg = last12.length ? last12.reduce((s, [, v]) => s + v, 0) / last12.length : null;
  const price = unitPrice(pv, payments, byMonth, from12, now);
  const months = Array.from({ length: 12 }, (_, i) => addMonths(now, -i)).filter((per) => byMonth.has(per) || byMonth.has(addMonths(per, -12)));
  const iv = new Map(readingIntervals(readings).map((x) => [x.to.id, x]));
  const last = readings[0];
  return `
    <section class="card">
      <div class="title-row"><h2>Fogyasztás <small class="muted">· ${h(unit)}</small></h2>
        ${pv.metering === 'reading' ? `<button class="btn small" data-action="reading" data-provider="${h(pv.id)}">+ Leolvasás</button>` : ''}</div>
      <div class="mini-stats">
        ${pv.metering === 'reading' ? `<div><span class="stat-label">Utolsó óraállás</span><b>${last ? qty(Number(last.value), unit) : '–'}</b><small class="muted">${last ? shortDate(last.date) : 'még nincs'}</small></div>` : ''}
        <div><span class="stat-label">Havi átlag (12 hó)</span><b>${avg != null ? qty(avg, unit) : '–'}</b></div>
        <div><span class="stat-label">Átlagos egységár</span><b>${price ? `${money(price)}/${h(unit)}` : '–'}</b><small class="muted">időarányosan</small></div>
      </div>
      ${months.length ? `<table class="table">
        <thead><tr><th>Hónap</th><th class="num">Fogyasztás</th><th class="num">Egy éve</th></tr></thead>
        <tbody>${months.map((per) => `<tr><td>${periodLabel(per)}</td><td class="num">${byMonth.has(per) ? qty(byMonth.get(per), unit) : '–'}</td>
          <td class="num muted">${byMonth.has(addMonths(per, -12)) ? qty(byMonth.get(addMonths(per, -12)), unit) : '–'}</td></tr>`).join('')}</tbody></table>`
        : `<p class="muted">${pv.metering === 'reading'
          ? 'Rögzíts legalább két leolvasást – a fogyasztást a kettő különbségéből számolom, napok arányában szétosztva a hónapokra.'
          : 'A számla rögzítésekor add meg a számlázott mennyiséget – abból készül a havi fogyasztás.'}</p>`}
      ${source === 'quantity' && pv.metering === 'reading' ? '<p class="muted small">Még nincs elég leolvasás, ezért a számlákon megadott mennyiséget mutatom.</p>' : ''}
      ${pv.metering === 'reading' && readings.length ? `<details ${readings.length <= 6 ? 'open' : ''}><summary>Leolvasások (${readings.length})</summary>
        <table class="table"><thead><tr><th>Dátum</th><th class="num">Óraállás</th><th class="num">Fogyasztás</th></tr></thead>
        <tbody>${readings.map((r) => {
          const x = iv.get(r.id);
          const d = r.reset ? '<small class="muted">mérőcsere</small>' : x ? (x.valid ? `${qty(x.diff, unit)}<br><small class="muted">${x.days} nap · ${qty(x.diff / x.days, unit)}/nap</small>` : '<small class="bad-text">hibás?</small>') : '<small class="muted">első</small>';
          return `<tr data-action="reading-edit" data-id="${h(r.id)}" class="clickable"><td>${shortDate(r.date)} ${r.date.slice(0, 4)}${r.by ? `<br><small class="muted">${h(r.by)}</small>` : ''}${r.note ? ` <span title="${h(r.note)}">📝</span>` : ''}</td>
            <td class="num">${qty(Number(r.value), unit)}</td><td class="num">${d}</td></tr>`;
        }).join('')}</tbody></table></details>` : ''}
    </section>`;
}

/** "okt.–nov." jellegű rövid időszak-címke egy tétel elszámolási időszakából. */
function shortRange(p) {
  const mo = (d) => MONTHS_SHORT[Number(d.slice(5, 7)) - 1] + '.';
  if (!p.billFrom || !p.billTo) return billingLabel(p);
  return p.billFrom.slice(0, 7) === p.billTo.slice(0, 7) ? mo(p.billFrom) : `${mo(p.billFrom)}–${mo(p.billTo)}`;
}

/** Ingatlanonként beállítható: a szolgáltató akkor is listázódjon, ha a hónapban nem esedékes. */
function alwaysListed(pv) {
  const prop = store.get('properties', pv.propertyId);
  return !(prop?.notListed || []).includes(pv.id);
}

function itemRow({ pv, status, pays, cover }) {
  const all = store.list('payments');
  const exp = expectedAmount(pv, all);
  const paid = pays.filter(isPaid);
  const unpaid = pays.filter((p) => !isPaid(p));
  const step = CYCLES[pv.cycle || 'monthly']?.step ?? 1;
  const multi = step > 1;
  const quiet = status === 'none' || status === 'covered';
  let amountTxt = '';
  if (unpaid.length) amountTxt = `nyitott: ${money(unpaid.reduce((s, p) => s + Number(p.amount || 0), 0))}`;
  else if (quiet && multi) {
    const share = monthShare(pv, ui.month, all);
    amountTxt = share.amount ? `havi ~${money(share.amount)}` : '';
  } else if (exp && !pays.length) amountTxt = `~${money(exp)}${multi ? ` / ${step} hónap` : ''}`;
  let usage = '';
  let readBtn = '';
  if (pv.metering) {
    const unit = unitOf(pv);
    const { byMonth } = consumptionByMonth(pv, store.list('readings'), all);
    if (byMonth.get(ui.month) > 0) usage = `${qty(byMonth.get(ui.month), unit)}`;
    if (pv.metering === 'reading' && ui.month <= currentPeriod()) {
      const r = readingsOf(pv.id).find((x) => x.date.slice(0, 7) === ui.month);
      if (r) usage = [usage, `óraállás ${qty(Number(r.value), unit)}`].filter(Boolean).join(', ');
      else readBtn = `<button class="btn small read" data-action="reading" data-provider="${h(pv.id)}" title="Havi óraállás rögzítése">📟 Leolvasás</button>`;
    }
  }
  const sub = [pv.category, multi ? CYCLES[pv.cycle].label.toLowerCase() : '', usage,
    !['paid', 'unpaid', 'none', 'covered'].includes(status) ? `határidő ${shortDate(dueDate(pv, ui.month))}` : '',
    amountTxt, quiet ? '' : METHODS[pv.paymentMethod]].filter(Boolean).map(h).join(' · ');
  const paidSum = paid.reduce((s, p) => s + Number(p.amount || 0), 0);
  const last = paid.map((p) => p.paidAt).filter(Boolean).sort().at(-1);
  const who = [...new Set(paid.map((p) => p.paidBy).filter(Boolean))].join(', ');
  let side;
  if (unpaid.length) {
    side = `<button class="btn pay" data-action="pay-edit" data-id="${h(unpaid[0].id)}" data-mark="1" title="Fizetettnek jelölöm">✓ Kifizettem</button>`;
  } else if (paid.length) {
    side = `<button class="paid-chip" ${paid.length === 1 ? `data-action="pay-edit" data-id="${h(paid[0].id)}"` : `data-action="goto" data-href="#/szolgaltato/${h(pv.id)}"`}>
      ✓ ${money(paidSum)}<small>${paid.length > 1 ? `${paid.length} számla · ` : ''}${last ? shortDate(last) : 'dátum nélkül'}${who ? ' · ' + h(who) : ''}</small></button>`;
  } else if (status === 'none' || status === 'covered') {
    side = `<button class="btn small" data-action="pay" data-provider="${h(pv.id)}" data-period="${ui.month}" title="Számla / fizetés rögzítése erre a hónapra">+ Rögzítés</button>`;
  } else {
    side = `<button class="btn pay" data-action="pay" data-provider="${h(pv.id)}" data-period="${ui.month}" title="Fizetettnek jelölöm">✓ Kifizettem</button>`;
  }
  const coverTxt = cover ? (billingLabel(cover) ? `${shortRange(cover)} számla` : `${MONTHS_SHORT[Number(cover.period.slice(5)) - 1]}. havi számla`) : '';
  const next = status === 'none' ? nextDuePeriod(pv, ui.month) : null;
  const badge = status === 'paid' ? '' : status === 'none'
    ? `<span class="badge none">${next ? `Következő számla: ${MONTHS_SHORT[Number(next.slice(5)) - 1]}.` : 'Nem esedékes'}</span>`
    : status === 'covered' ? `<span class="badge covered">✓ Fizetve${coverTxt ? ` (${h(coverTxt)})` : ' (ciklusban)'}</span>`
    : `<span class="badge ${status}">${STATUS_LABEL[status]}</span>`;
  return `
    <div class="item status-${status}">
      <a class="item-main" href="#/szolgaltato/${h(pv.id)}">
        <div class="item-title">${status === 'paid' ? '<span class="tick">✓</span> ' : ''}${h(pv.name)} ${badge}</div>
        <div class="item-sub">${sub}</div>
      </a>
      <div class="item-side ${readBtn ? 'side-stack' : ''}">${side}${readBtn}</div>
    </div>`;
}

// ------------------------------------------------------------------ payment dialog
function addDaysISO(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return todayISO(d);
}

/** Az előző számla elszámolási időszakának vége utáni nap (a számlák általában folytatólagosak). */
function nextBillFrom(providerId) {
  const prev = store.list('payments')
    .filter((p) => p.providerId === providerId && p.billTo)
    .sort((a, b) => (a.billTo < b.billTo ? 1 : -1))[0];
  return prev ? addDaysISO(prev.billTo, 1) : '';
}

/**
 * @param fixedPeriod  az Áttekintő egy adott havi tételéről nyitva: a hónap rögzített
 */
function openPayDialog({ providerId, period, paymentId, markPaid = false, fixedPeriod = false }) {
  const payments = store.list('payments');
  const existing = paymentId ? store.get('payments', paymentId) : null;
  const pid = existing?.providerId || providerId;
  const pv = pid ? store.get('providers', pid) : null;
  const amount = existing?.amount ?? (pv ? expectedAmount(pv, payments) : '') ?? '';
  const paidNow = existing ? (markPaid || isPaid(existing)) : true;
  const providers = providersSorted();
  const fallbackPeriod = existing?.period || period || ui.month;
  // kézi hónap: régi (appban rögzített) tételeknél és az Áttekintő havi gombjánál a hónap marad
  let periodManual = existing ? (existing.periodManual ?? existing.source !== 'excel') : fixedPeriod;
  const billFromInit = existing ? (existing.billFrom || '') : (pid ? nextBillFrom(pid) : '');
  const prefillHint = 'A kezdetet az előző számla időszakának végéből töltöttem ki.';
  const dlg = openDialog(`
    <form class="form" id="pay-form">
      <h2>${existing ? (markPaid ? 'Számla kifizetése' : 'Számla / fizetés módosítása') : 'Számla / fizetés rögzítése'}</h2>
      ${pv && existing ? `<p><b>${h(pv.name)}</b><br><span class="muted">${h(propName(pv.propertyId))}</span></p>`
        : `<label>Szolgáltató<select name="providerId" required>
            <option value="">– válassz –</option>
            ${providers.map((p) => `<option value="${h(p.id)}" ${sel(p.id === pid)}>${h(p.name)} (${h(propName(p.propertyId))})</option>`).join('')}
          </select></label>`}
      <label>Összeg (Ft)<input type="number" name="amount" inputmode="numeric" min="0" step="1" value="${h(amount)}" required></label>
      <fieldset class="billing">
        <legend>Elszámolási időszak <button type="button" class="link small" data-act="full-month">egész hónap</button></legend>
        <div class="row">
          <label>-tól<input type="date" name="billFrom" value="${h(billFromInit)}"></label>
          <label>-ig<input type="date" name="billTo" value="${h(existing?.billTo || '')}"></label>
        </div>
        <small class="muted bill-hint">${!existing && billFromInit ? prefillHint : ''}</small>
      </fieldset>
      <label class="qty-field"><span>Számlázott mennyiség (<span class="qty-unit">${h(unitOf(pv) || 'egység')}</span>)</span>
        <input name="quantity" inputmode="decimal" value="${h(existing?.quantity ?? '')}" placeholder="nem kötelező – pl. általánynál üresen hagyható" autocomplete="off"></label>
      <label class="check"><input type="checkbox" name="paid" ${paidNow ? 'checked' : ''}> Kifizetve</label>
      <div class="paid-fields">
        <div class="row">
          <label>Fizetés dátuma<input type="date" name="paidAt" value="${h(existing?.paidAt || (paidNow ? todayISO() : ''))}"></label>
          <label>Ki fizette?<input name="paidBy" value="${h(existing?.paidBy ?? store.config.deviceName ?? '')}"></label>
        </div>
      </div>
      <div class="row">
        <label>Számla sorszáma<input name="invoiceNo" value="${h(existing?.invoiceNo || '')}" autocapitalize="off"></label>
        <label>Tarifa / mérő / címke<input name="label" value="${h(existing?.label || '')}" placeholder="pl. A1, H tarifa"></label>
      </div>
      <label>Megjegyzés<input name="note" value="${h(existing?.note || '')}"></label>
      <label>Melyik havi áttekintőben szerepeljen?
        <input type="month" name="period" value="${h(fallbackPeriod)}" required>
        <small class="muted period-hint"></small></label>
      <div class="actions">
        ${existing ? `<button type="button" class="btn danger" data-act="delete">Törlés</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" data-act="cancel">Mégse</button>
        <button class="btn primary">Mentés</button>
      </div>
    </form>`);
  const form = $('#pay-form', dlg);
  const hint = $('.period-hint', dlg);

  const syncPeriod = () => {
    if (periodManual) {
      const what = fixedPeriod && !existing && form.period.value === fallbackPeriod ? 'Ehhez a hónaphoz rögzítve.' : 'Kézzel megadva.';
      hint.innerHTML = `${what} <button type="button" class="link small" data-act="auto-period">Legyen automatikus</button>`;
      return;
    }
    let p = fallbackPeriod; let why = 'az aktuális hónap';
    if (form.paid.checked && form.paidAt.value) { p = form.paidAt.value.slice(0, 7); why = 'a befizetés hónapja'; }
    else if (form.billTo.value) { p = form.billTo.value.slice(0, 7); why = 'az elszámolási időszak vége'; }
    form.period.value = p;
    hint.textContent = `Automatikus: ${why}.`;
  };
  const toggle = () => {
    form.querySelector('.paid-fields').hidden = !form.paid.checked;
    if (form.paid.checked && !form.paidAt.value) form.paidAt.value = todayISO();
    syncPeriod();
  };
  form.paid.addEventListener('change', toggle);
  for (const n of ['paidAt', 'billTo']) form[n].addEventListener('change', syncPeriod);
  form.period.addEventListener('input', () => { periodManual = true; syncPeriod(); });
  const qtoggle = () => {
    const cur = store.get('providers', form.providerId?.value || pid);
    // Mérhető kategóriánál (áram, gáz, víz, távhő) akkor is mutatjuk, ha a mérés módja még nincs beállítva.
    $('.qty-field', dlg).hidden = !cur?.metering && !defaultUnit(cur?.category) && !(existing?.quantity != null && existing?.quantity !== '');
    $('.qty-unit', dlg).textContent = unitOf(cur) || 'egység';
  };
  qtoggle();
  form.providerId?.addEventListener('change', qtoggle);
  form.providerId?.addEventListener('change', () => {
    if (form.billFrom.value) return;
    const nb = nextBillFrom(form.providerId.value);
    if (nb) { form.billFrom.value = nb; $('.bill-hint', dlg).textContent = prefillHint; }
  });
  toggle();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const providerIdFinal = f.providerId || pid;
    const invoiceNo = (f.invoiceNo || '').trim();
    if (f.billFrom && f.billTo && f.billTo < f.billFrom) { alert('Az elszámolási időszak vége nem lehet a kezdete előtt.'); return; }
    if (invoiceNo && !existing && store.list('payments').some((p) => p.providerId === providerIdFinal && p.invoiceNo === invoiceNo)
      && !confirm('Ezzel a számlaszámmal már van rögzített tétel ennél a szolgáltatónál. Mégis rögzíted?')) return;
    const paid = !!f.paid;
    const quantity = parseNum(f.quantity);
    if (quantity != null && (isNaN(quantity) || quantity < 0)) { alert('A mennyiség nem érvényes szám.'); return; }
    await store.upsert('payments', {
      ...(existing || {}),
      ...(existing?.source === 'excel' ? { editedInApp: true } : {}),
      providerId: providerIdFinal, period: f.period, periodManual, amount: Number(f.amount),
      paid, paidAt: paid ? (f.paidAt || null) : null, paidBy: paid ? (f.paidBy || '').trim() : '',
      invoiceNo, billFrom: f.billFrom || null, billTo: f.billTo || null, label: (f.label || '').trim(), note: (f.note || '').trim(),
      quantity,
    });
    // Ha mennyiséget adott meg, de a szolgáltatónál nincs mérés beállítva, kapcsoljuk be,
    // hogy a fogyasztás megjelenjen a szolgáltató adatlapján.
    const prov = store.get('providers', providerIdFinal);
    if (quantity != null && prov && !prov.metering) {
      await store.upsert('providers', { ...prov, metering: 'quantity', unit: prov.unit || defaultUnit(prov.category) });
    }
    dlg.close();
  });
  dlg.addEventListener('click', async (e) => {
    const act = e.target.dataset?.act;
    if (act === 'cancel') dlg.close();
    if (act === 'delete' && confirm('Biztosan törlöd ezt a tételt?')) { await store.remove('payments', existing.id); dlg.close(); }
    if (act === 'auto-period') { periodManual = false; syncPeriod(); }
    if (act === 'full-month') {
      const p = form.period.value || fallbackPeriod;
      const [y, m] = p.split('-').map(Number);
      form.billFrom.value = `${p}-01`;
      form.billTo.value = `${p}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
      $('.bill-hint', dlg).textContent = '';
      syncPeriod();
    }
  });
}

function openDialog(inner) {
  const dlg = document.createElement('dialog');
  dlg.innerHTML = inner;
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  return dlg;
}

// ------------------------------------------------------------------ providers
function viewProviders() {
  const list = providersSorted().filter(matchProp);
  const groups = groupByProperty(list, (p) => p);
  return `
    <div class="title-row"><h1>Szolgáltatók</h1><a class="btn primary" href="#/szolgaltato/uj">+ Új</a></div>
    ${propertyFilter()}
    ${list.length ? '' : `<p class="empty">Még nincs szolgáltató. ${store.list('properties').length ? '' : 'Előbb vegyél fel egy ingatlant a <a href="#/beallitasok">Beállításokban</a>.'}</p>`}
    ${[...groups.entries()].map(([pid, items]) => `
      <section class="group">
        <h2>${h(propName(pid))}</h2>
        ${items.map((pv) => `
          <a class="item ${pv.active === false ? 'inactive' : ''}" href="#/szolgaltato/${h(pv.id)}">
            <div class="item-main">
              <div class="item-title">${h(pv.name)}${pv.active === false ? ' <span class="badge">inaktív</span>' : ''}</div>
              <div class="item-sub">${[pv.category, CYCLES[pv.cycle || 'monthly']?.label, METHODS[pv.paymentMethod]].filter(Boolean).map(h).join(' · ')}</div>
            </div>
            <div class="item-side chevron">›</div>
          </a>`).join('')}
      </section>`).join('')}`;
}

function copyField(label, value, { mono = false } = {}) {
  if (!value) return '';
  return `<div class="field"><div class="field-label">${h(label)}</div>
    <div class="field-value ${mono ? 'mono' : ''}">${nl2br(value)}</div>
    <button class="btn small" data-action="copy" data-value="${h(value)}">Másol</button></div>`;
}
function plainField(label, html) {
  if (!html) return '';
  return `<div class="field"><div class="field-label">${h(label)}</div><div class="field-value">${html}</div></div>`;
}
function safeUrl(u) {
  try { const x = new URL(u); return ['https:', 'http:'].includes(x.protocol) ? x.href : ''; } catch { return ''; }
}

function viewProvider(id) {
  const pv = store.get('providers', id);
  if (!pv) return `<p>A szolgáltató nem található.</p>`;
  const payments = store.list('payments').filter((p) => p.providerId === id).sort((a, b) => (a.period < b.period ? 1 : -1));
  const cyc = CYCLES[pv.cycle || 'monthly'];
  const schedule = cyc.step === 0 ? cyc.label
    : cyc.step === 1 ? `${cyc.label}, ${pv.dueDay ? pv.dueDay + '-ig' : 'hó végéig'}`
      : `${cyc.label} (${MONTHS[(Number(pv.startMonth || 1) - 1)]}-tól), ${pv.dueDay ? pv.dueDay + '-ig' : 'hó végéig'}`;
  const url = safeUrl(pv.portalUrl);
  const year = new Date().getFullYear();
  const ytd = payments.filter((p) => p.period.startsWith(`${year}-`)).reduce((s, p) => s + Number(p.amount || 0), 0);
  const tel = (s) => h(s).replace(/(\+?\d[\d \-/]{6,}\d)/g, (m) => `<a href="tel:${m.replace(/[^\d+]/g, '')}">${m}</a>`);

  return `
    <p><a href="#/szolgaltatok" class="link">‹ Szolgáltatók</a></p>
    <div class="title-row">
      <h1>${h(pv.name)}</h1>
      <a class="btn" href="#/szolgaltato/${h(id)}/szerkeszt">Szerkeszt</a>
    </div>
    <p class="muted">${h(propName(pv.propertyId))} · ${h(pv.category || '')}${pv.active === false ? ' · <b>inaktív</b>' : ''}</p>
    <div class="cols"><div>
    <section class="card">
      <h2>Fizetés</h2>
      ${plainField('Ütemezés', h(schedule))}
      ${plainField('Mód', h(METHODS[pv.paymentMethod] || ''))}
      ${plainField('Várható összeg', expectedAmount(pv, payments) ? money(expectedAmount(pv, payments)) + (pv.expectedAmount ? '' : ' <small class="muted">(utolsó fizetések átlaga)</small>') : '')}
      ${copyField('Kedvezményezett', pv.beneficiary)}
      ${copyField('Bankszámlaszám', pv.bankAccount, { mono: true })}
      ${copyField('Közlemény', pv.reference)}
      ${url ? plainField('Online portál', `<a href="${h(url)}" target="_blank" rel="noopener">${h(url)}</a>`) : ''}
      ${pv.passwordRef ? plainField('Belépés', `🔑 ${h(pv.passwordRef)}`) : ''}
      ${!payments.some((p) => p.period === ui.month) && isDue(pv, ui.month)
        ? `<button class="btn pay wide" data-action="pay" data-provider="${h(id)}" data-period="${ui.month}">✓ Kifizettem – ${periodLabel(ui.month)}</button>` : ''}
    </section>
    <section class="card">
      <h2>Azonosítók</h2>
      ${copyField('Ügyfél-/felhasználási hely azonosító', pv.customerId, { mono: true })}
      ${copyField('Szerződésszám', pv.contractId, { mono: true })}
      ${copyField('Mérőóra', pv.meterIds)}
      ${!pv.customerId && !pv.contractId && !pv.meterIds ? '<p class="muted">Nincs megadva.</p>' : ''}
    </section>
    ${pv.phone || pv.email || pv.notes ? `
    <section class="card">
      <h2>Kapcsolat, megjegyzés</h2>
      ${plainField('Telefon', pv.phone ? tel(pv.phone) : '')}
      ${pv.email ? plainField('E-mail', `<a href="mailto:${h(pv.email)}">${h(pv.email)}</a>`) : ''}
      ${plainField('Megjegyzés', pv.notes ? nl2br(pv.notes) : '')}
    </section>` : ''}
    </div>
    <div>
    ${consumptionCard(pv, payments)}
    <section class="card">
      <div class="title-row"><h2>Számlák, fizetések <small class="muted">· ${year}: ${money(ytd)}</small></h2>
        <button class="btn small" data-action="pay" data-free="1" data-provider="${h(id)}" data-period="${ui.month}">+ Új</button></div>
      ${payments.length ? `<table class="table">
        <thead><tr><th>Hónap / számla</th><th class="num">Összeg</th><th>Fizetve</th></tr></thead>
        <tbody>${payments.map((p) => `
          <tr data-action="pay-edit" data-id="${h(p.id)}" class="clickable">
            <td>${periodLabel(p.period)}${[p.label, p.invoiceNo, billingLabel(p)].filter(Boolean).length
              ? `<br><small class="muted">${[p.label, p.invoiceNo, billingLabel(p)].filter(Boolean).map(h).join(' · ')}</small>` : ''}</td>
            <td class="num">${money(p.amount)}${p.quantity != null && p.quantity !== '' ? `<br><small class="muted">${qty(Number(p.quantity), unitOf(pv))}</small>` : ''}</td>
            <td>${isPaid(p) ? `${p.paidAt ? shortDate(p.paidAt) : '✓'}${p.paidBy ? ' · ' + h(p.paidBy) : ''}` : '<span class="badge unpaid">nyitott</span>'}${p.note ? ` <span title="${h(p.note)}">📝</span>` : ''}</td>
          </tr>`).join('')}</tbody></table>` : '<p class="muted">Még nincs rögzített fizetés.</p>'}
    </section></div></div>`;
}

function viewProviderForm(id) {
  const pv = id ? store.get('providers', id) : { cycle: 'monthly', paymentMethod: 'transfer', active: true, since: currentPeriod(), propertyId: curProp() !== 'all' ? curProp() : propsOrdered()[0]?.id };
  if (!pv) return `<p>A szolgáltató nem található.</p>`;
  const props = store.list('properties');
  const v = (k) => h(pv[k] ?? '');
  queueMicrotask(() => bindProviderForm(id));
  return `
    <p><a href="${id ? `#/szolgaltato/${h(id)}` : '#/szolgaltatok'}" class="link">‹ Vissza</a></p>
    <h1>${id ? 'Szolgáltató szerkesztése' : 'Új szolgáltató'}</h1>
    <form id="provider-form" class="card form">
      <label>Név<input name="name" value="${v('name')}" required></label>
      <label>Ingatlan<select name="propertyId">
        ${props.map((p) => `<option value="${h(p.id)}" ${sel(p.id === pv.propertyId)}>${h(p.name)}</option>`).join('')}
        <option value="" ${sel(!pv.propertyId)}>– nincs –</option>
      </select></label>
      <label>Kategória<input name="category" list="cat-list" value="${v('category')}">
        <datalist id="cat-list">${CATEGORIES.map((c) => `<option value="${h(c)}">`).join('')}</datalist></label>
      <div class="row">
        <label>Gyakoriság<select name="cycle">${Object.entries(CYCLES).map(([k, c]) => `<option value="${k}" ${sel(k === (pv.cycle || 'monthly'))}>${c.label}</option>`).join('')}</select></label>
        <label class="start-month">Kezdő hónap<select name="startMonth">${MONTHS.map((m, i) => `<option value="${i + 1}" ${sel(Number(pv.startMonth || 1) === i + 1)}>${m}</option>`).join('')}</select></label>
        <label>Határidő (nap)<input name="dueDay" type="number" min="1" max="31" inputmode="numeric" value="${v('dueDay')}" placeholder="hó vége"></label>
      </div>
      <div class="row">
        <label>Fix összeg (Ft)<input name="expectedAmount" type="number" min="0" inputmode="numeric" value="${v('expectedAmount')}" placeholder="változó"></label>
        <label>Fizetés módja<select name="paymentMethod">${Object.entries(METHODS).map(([k, l]) => `<option value="${k}" ${sel(k === pv.paymentMethod)}>${l}</option>`).join('')}</select></label>
      </div>
      <fieldset class="billing">
        <legend>Fogyasztás mérése</legend>
        <div class="row">
          <label>Mérés módja<select name="metering">${Object.entries(METERING).map(([k, l]) => `<option value="${k}" ${sel(k === (pv.metering || ''))}>${l}</option>`).join('')}</select></label>
          <label class="unit-field">Mértékegység<input name="unit" value="${v('unit')}" placeholder="${h(defaultUnit(pv.category) || 'pl. kWh')}" list="unit-list">
            <datalist id="unit-list"><option value="kWh"><option value="m³"><option value="GJ"></datalist></label>
        </div>
        <small class="metering-hint"></small>
      </fieldset>
      <label>Kedvezményezett neve<input name="beneficiary" value="${v('beneficiary')}"></label>
      <label>Bankszámlaszám<input name="bankAccount" value="${v('bankAccount')}" inputmode="numeric" placeholder="12345678-12345678-12345678"></label>
      <label>Közlemény<input name="reference" value="${v('reference')}"></label>
      <label>Online portál címe<input name="portalUrl" type="url" value="${v('portalUrl')}" placeholder="https://…"></label>
      <label>Belépési adatok helye (jelszót NE írj ide!)<input name="passwordRef" value="${v('passwordRef')}" placeholder="Apple Jelszavak → Közös → …"></label>
      <label>Ügyfél-/felhasználási hely azonosító<input name="customerId" value="${v('customerId')}"></label>
      <label>Szerződésszám<input name="contractId" value="${v('contractId')}"></label>
      <label>Mérőóra (gyári szám, helye)<input name="meterIds" value="${v('meterIds')}"></label>
      <label>Telefon<input name="phone" value="${v('phone')}" inputmode="tel"></label>
      <label>E-mail<input name="email" type="email" value="${v('email')}"></label>
      <label>Megjegyzés<textarea name="notes" rows="3">${v('notes')}</textarea></label>
      <div class="row">
        <label>Mettől követjük (hónap)<input name="since" type="month" value="${v('since')}"></label>
        <label>Meddig (megszűnt)<input name="until" type="month" value="${v('until')}"></label>
      </div>
      <label class="check"><input type="checkbox" name="active" ${pv.active !== false ? 'checked' : ''}> Aktív</label>
      <div class="actions">
        ${id ? `<button type="button" class="btn danger" id="pv-delete">Törlés</button>` : ''}
        <span class="spacer"></span>
        <button class="btn primary">Mentés</button>
      </div>
    </form>`;
}

function bindProviderForm(id) {
  const form = $('#provider-form');
  if (!form) return;
  const toggle = () => { form.querySelector('.start-month').hidden = ['monthly', 'irregular'].includes(form.cycle.value); };
  form.cycle.addEventListener('change', toggle);
  toggle();
  const mhints = {
    '': 'Ha szeretnéd követni a fogyasztást (kWh, m³), válassz mérési módot.',
    reading: 'Pl. villany: havonta rögzíted az óraállást, a fogyasztást az app számolja. Az áttekintőn megjelenik egy „📟 Leolvasás” gomb.',
    quantity: 'Pl. víz: a számla rögzítésekor megadhatod a számlázott mennyiséget (általánynál üresen hagyható).',
  };
  const mtoggle = () => {
    form.querySelector('.unit-field').hidden = !form.metering.value;
    form.querySelector('.metering-hint').textContent = mhints[form.metering.value] || '';
    form.unit.placeholder = defaultUnit(form.category.value) || 'pl. kWh';
  };
  form.metering.addEventListener('change', mtoggle);
  form.category.addEventListener('input', mtoggle);
  mtoggle();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const old = id ? store.get('providers', id) : {};
    const rec = {
      ...old,
      ...Object.fromEntries(Object.entries(f).map(([k, val]) => [k, typeof val === 'string' ? val.trim() : val])),
      active: !!f.active,
      expectedAmount: f.expectedAmount ? Number(f.expectedAmount) : null,
      dueDay: f.dueDay ? Number(f.dueDay) : null,
      startMonth: Number(f.startMonth || 1),
      metering: f.metering || '',
      unit: f.metering ? ((f.unit || '').trim() || defaultUnit(f.category)) : (old.unit || ''),
    };
    const saved = await store.upsert('providers', rec);
    location.hash = `#/szolgaltato/${saved.id}`;
  });
  $('#pv-delete')?.addEventListener('click', async () => {
    const n = store.list('payments').filter((p) => p.providerId === id).length;
    const msg = n
      ? `Ehhez a szolgáltatóhoz ${n} fizetés tartozik. Ha megszűnt, inkább állítsd inaktívra (a kimutatásokban megmaradnak). Mégis törlöd a fizetésekkel együtt?`
      : 'Biztosan törlöd?';
    if (!confirm(msg)) return;
    for (const p of store.list('payments').filter((x) => x.providerId === id)) await store.remove('payments', p.id);
    for (const r of store.list('readings').filter((x) => x.providerId === id)) await store.remove('readings', r.id);
    await store.remove('providers', id);
    location.hash = '#/szolgaltatok';
  });
}

// ------------------------------------------------------------------ reports
function viewReports() {
  const providers = store.list('providers');
  const payments = store.list('payments');
  const props = store.list('properties');
  const years = [...new Set(payments.map((p) => Number(p.period.slice(0, 4))))].sort();
  if (!years.includes(ui.year)) years.push(ui.year);
  years.sort();
  const filteredProv = providers.filter(matchProp);
  const ids = new Set(filteredProv.map((p) => p.id));
  const opts = { accrual: ui.accrual };
  const rep = yearReport(ui.year, filteredProv, payments.filter((p) => ids.has(p.providerId)), props, opts);
  const prev = yearReport(ui.year - 1, filteredProv, payments.filter((p) => ids.has(p.providerId)), props, opts);
  const max = Math.max(...rep.byMonth, 1);
  const monthsWithData = rep.byMonth.filter((x) => x > 0).length;
  // csak azonos hónapokat vetünk össze, és csak ha az előző évben mindegyikre van adat
  const months = rep.byMonth.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0);
  const comparable = months.length && months.every((i) => prev.byMonth[i] > 0);
  const cur = months.reduce((s, i) => s + rep.byMonth[i], 0);
  const old = months.reduce((s, i) => s + prev.byMonth[i], 0);
  const delta = comparable ? Math.round(((cur - old) / old) * 100) : null;

  return `
    <div class="title-row"><h1>Kimutatás</h1>
      <span class="title-tools">
        <button class="btn small" data-action="export-xlsx" title="Minden adat letöltése Excelben">⬇ Excel</button>
        <select data-action="year" aria-label="Év">${years.map((y) => `<option ${sel(y === ui.year)}>${y}</option>`).join('')}</select>
      </span>
    </div>
    ${propertyFilter()}
    <div class="chips seg-chips" role="group" aria-label="Számítási mód">
      <button data-action="accrual" data-on="0" class="chip ${ui.accrual ? '' : 'on'}">Fizetés hónapja szerint</button>
      <button data-action="accrual" data-on="1" class="chip ${ui.accrual ? 'on' : ''}">Időarányosan (elszámolási időszak szerint)</button>
    </div>
    ${ui.accrual ? '<p class="muted small">A két-/háromhavi számlák összege szét van osztva azokra a hónapokra, amelyekre vonatkozik – így a havi oszlopok nem ugrálnak.</p>' : ''}
    <div class="stats">
      <div class="stat"><div class="stat-label">${ui.year} összesen</div><div class="stat-value">${money(rep.total)}</div>
        <div class="stat-sub">${delta == null ? '&nbsp;' : `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}% az előző év azonos időszakához képest`}</div></div>
      <div class="stat"><div class="stat-label">Havi átlag</div><div class="stat-value">${money(monthsWithData ? rep.total / monthsWithData : 0)}</div>
        <div class="stat-sub">${monthsWithData} hónap adata alapján</div></div>
    </div>
    <section class="card viz">
      <h2>Havi kiadás, ${ui.year}</h2>
      <div class="bars" role="img" aria-label="Havi kiadás oszlopdiagram">
        ${rep.byMonth.map((v, i) => `
          <div class="bar-col" tabindex="0" data-tip="${MONTHS[i]}: ${money(v)}">
            <div class="bar" style="height:${(v / max) * 100}%"></div>
            <div class="bar-label">${MONTHS_SHORT[i]}</div>
          </div>`).join('')}
      </div>
      <details><summary>Táblázat</summary>
        <table class="table"><tbody>${rep.byMonth.map((v, i) => `<tr><td>${MONTHS[i]}</td><td class="num">${money(v)}</td></tr>`).join('')}</tbody></table>
      </details>
    </section>
    <div class="cols"><div>
    ${curProp() === 'all' && rep.byProperty.length > 1 ? breakdown('Ingatlanonként', rep.byProperty, rep.total) : ''}
    ${breakdown('Kategóriánként', rep.byCategory, rep.total)}
    </div>
    <section class="card">
      <h2>Szolgáltatónként</h2>
      <table class="table">
        <thead><tr><th>Szolgáltató</th><th class="num">Összesen</th><th class="num">Átlag / alkalom</th></tr></thead>
        <tbody>${rep.byProvider.map((r) => `
          <tr><td><a href="#/szolgaltato/${h(r.provider?.id)}">${h(r.provider?.name || '(törölt)')}</a><br><small class="muted">${h(propName(r.provider?.propertyId))}</small></td>
          <td class="num">${money(r.total)}</td><td class="num">${money(r.total / r.count)}<br><small class="muted">${r.count}×</small></td></tr>`).join('')}
        </tbody>
      </table>
    </section></div>`;
}

function breakdown(title, entries, total) {
  if (!entries.length) return '';
  const max = entries[0][1] || 1;
  return `<section class="card">
    <h2>${title}</h2>
    ${entries.map(([name, v]) => `
      <div class="hbar-row">
        <div class="hbar-head"><span>${h(name)}</span><span class="num">${money(v)} <small class="muted">${total ? Math.round((v / total) * 100) : 0}%</small></span></div>
        <div class="hbar-track"><div class="hbar" style="width:${(v / max) * 100}%"></div></div>
      </div>`).join('')}
  </section>`;
}

// ------------------------------------------------------------------ emergency
function viewEmergency() {
  const notes = store.list('notes').sort((a, b) => (a.order || 0) - (b.order || 0));
  const providers = providersSorted().filter((p) => p.active !== false);
  const groups = groupByProperty(providers, (p) => p);
  return `
    <div class="title-row"><h1>Ha velem történik valami</h1>
      <button class="btn no-print" data-action="print">Nyomtatás</button></div>
    <p class="muted">Minden, amit tudnod kell a családi kiadásokról. A jelszavak az Apple Jelszavak közös csoportjában vannak.</p>
    <div class="cols">${notes.map((n) => `
      <section class="card">
        <div class="title-row"><h2>${h(n.title)}</h2>
          <button class="btn small no-print" data-action="note-edit" data-id="${h(n.id)}">Szerkeszt</button></div>
        <p>${nl2br(n.body)}</p>
      </section>`).join('')}</div>
    <p class="no-print"><button class="btn" data-action="note-edit">+ Új szakasz</button></p>
    <h2>Rendszeres fizetések – hogyan kell fizetni</h2>
    <div class="cols">${[...groups.entries()].map(([pid, list]) => `
      <section class="card">
        <h3>${h(propName(pid))}</h3>
        ${list.map((pv) => {
          const exp = expectedAmount(pv, store.list('payments'));
          const how = [
            METHODS[pv.paymentMethod],
            pv.bankAccount ? `számla: ${pv.bankAccount}${pv.beneficiary ? ' (' + pv.beneficiary + ')' : ''}` : '',
            pv.reference ? `közlemény: ${pv.reference}` : '',
            pv.portalUrl ? `portál: ${pv.portalUrl}` : '',
            pv.passwordRef ? `🔑 ${pv.passwordRef}` : '',
          ].filter(Boolean);
          return `<div class="em-item">
            <a href="#/szolgaltato/${h(pv.id)}"><b>${h(pv.name)}</b></a>
            <span class="muted"> – ${h(CYCLES[pv.cycle || 'monthly'].label.toLowerCase())}${pv.dueDay ? `, ${pv.dueDay}-ig` : ''}${exp ? `, kb. ${money(exp)}` : ''}</span>
            <ul>${how.map((x) => `<li>${h(x)}</li>`).join('')}${pv.notes ? `<li>${nl2br(pv.notes)}</li>` : ''}</ul>
          </div>`;
        }).join('')}
      </section>`).join('')}</div>`;
}

function openNoteDialog(id) {
  const n = id ? store.get('notes', id) : { title: '', body: '', order: store.list('notes').length + 1 };
  const dlg = openDialog(`
    <form class="form" id="note-form">
      <h2>${id ? 'Szakasz szerkesztése' : 'Új szakasz'}</h2>
      <label>Cím<input name="title" value="${h(n.title)}" required></label>
      <label>Szöveg<textarea name="body" rows="8">${h(n.body)}</textarea></label>
      <label>Sorrend<input name="order" type="number" value="${h(n.order)}"></label>
      <p class="muted small">Jelszót, PIN-kódot ide se írj – csak hogy hol található.</p>
      <div class="actions">
        ${id ? `<button type="button" class="btn danger" data-act="delete">Törlés</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" data-act="cancel">Mégse</button>
        <button class="btn primary">Mentés</button>
      </div>
    </form>`);
  $('#note-form', dlg).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    await store.upsert('notes', { ...n, title: f.title.trim(), body: f.body, order: Number(f.order) || 0 });
    dlg.close();
  });
  dlg.addEventListener('click', async (e) => {
    const act = e.target.dataset?.act;
    if (act === 'cancel') dlg.close();
    if (act === 'delete' && confirm('Törlöd ezt a szakaszt?')) { await store.remove('notes', id); dlg.close(); }
  });
}

// ------------------------------------------------------------------ settings
function viewSettings() {
  const cfg = store.config;
  const props = propsOrdered();
  const { status, message } = store.syncState;
  return `
    <h1>Beállítások</h1>
    <div class="cols">
    <section class="card">
      <div class="title-row"><h2>Ingatlanok</h2><a class="btn small" href="#/ingatlan/uj">+ Új</a></div>
      ${props.length ? props.map((p) => `
        <a class="item" href="#/ingatlan/${h(p.id)}"><div class="item-main"><div class="item-title">${h(p.name)}${p.home ? ' <span class="badge">🏠 lakóingatlan</span>' : ''}</div>
        <div class="item-sub">${h(p.address || '')}</div></div><div class="item-side chevron">›</div></a>`).join('')
        : '<p class="muted">Még nincs ingatlan.</p>'}
    </section>
    <section class="card form">
      <h2>Ez az eszköz</h2>
      <label>Ki használja?<input id="device-name" value="${h(cfg.deviceName || '')}"></label>
      ${cfg.mode === 'github' ? `
        <p class="muted">Szinkron: <b>${h(cfg.owner)}/${h(cfg.repo)}</b> · ${h(cfg.path)}<br>
        Állapot: ${h(message || status)}</p>
        <div class="actions"><button class="btn" data-action="sync">Szinkronizálás most</button>
        <button class="btn" data-action="token">Token cseréje</button></div>`
        : `<p class="muted">Az adat csak ezen az eszközön van. A közös használathoz állítsd be a GitHub szinkront (eszköz alaphelyzetbe → új beállítás; előtte készíts mentést).</p>`}
    </section>
    <section class="card">
      <h2>Mentés és visszaállítás</h2>
      <div class="actions wrap">
        <button class="btn" data-action="export-enc">Titkosított mentés letöltése</button>
        <button class="btn" data-action="export-plain">Olvasható JSON letöltése</button>
        <label class="btn">Visszaállítás fájlból<input type="file" accept=".json,.enc,application/json" data-action="import-file" hidden></label>
      </div>
      <p class="muted small">Az olvasható JSON titkosítatlan – csak saját eszközön tárold, és töröld használat után.</p>
    </section>
    <section class="card">
      <h2>Excel export</h2>
      <p class="muted">Az összes számla és fizetés, havi összesítő évenként és a szolgáltatók adatlapja egy .xlsx fájlban (Excel, Numbers, Google Táblázatok).</p>
      <button class="btn" data-action="export-xlsx">Excel letöltése</button>
      <p class="muted small">A fájl titkosítatlan – csak saját eszközön tárold.</p>
    </section>
    <section class="card">
      <h2>Excel import</h2>
      <p class="muted">A régi Excel követőfájlok (.xlsx) beolvasása. Maga a fájl nem töltődik fel sehova, csak a kiolvasott tételek kerülnek az appba (titkosítva).</p>
      <label class="btn">Excel fájl kiválasztása<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-action="excel-file" hidden></label>
    </section>
    <section class="card">
      <h2>Biztonság</h2>
      <div class="actions wrap">
        <button class="btn" data-action="change-password">Jelszó módosítása</button>
        <button class="btn" data-action="lock">Kilépés (zárolás)</button>
        <button class="btn" data-action="load-sample">Mintaadat betöltése</button>
        <button class="btn danger" data-action="reset-device">Eszköz alaphelyzetbe</button>
      </div>
    </section>
    </div>
    <p class="muted small center">Rezsi v${APP_VERSION}</p>`;
}

function listedFieldset(id, p) {
  if (!id) return '';
  const provs = store.list('providers').filter((x) => x.propertyId === id && x.active !== false)
    .sort((a, b) => a.name.localeCompare(b.name, 'hu'));
  if (!provs.length) return '';
  const off = new Set(p.notListed || []);
  return `<fieldset class="billing listed">
      <legend>Mindig listázott fizetések az áttekintőn</legend>
      <small>A bepipáltak minden hónapban látszanak, akkor is, ha épp nem esedékesek. A többi csak abban a hónapban jelenik meg, amikor esedékes vagy van rögzített tétele.</small>
      ${provs.map((x) => `<label class="check"><input type="checkbox" name="listed" value="${h(x.id)}" ${off.has(x.id) ? '' : 'checked'}>
        ${h(x.name)} <small>${[x.category, CYCLES[x.cycle || 'monthly']?.label].filter(Boolean).map(h).join(' · ')}</small></label>`).join('')}
    </fieldset>`;
}

function viewPropertyForm(id) {
  const p = id ? store.get('properties', id) : {};
  if (!p) return `<p>Nem található.</p>`;
  queueMicrotask(() => {
    const form = $('#property-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      const home = f.home != null;
      const provs = id ? store.list('providers').filter((x) => x.propertyId === id) : [];
      const listed = new Set(new FormData(form).getAll('listed'));
      const notListed = provs.filter((x) => !listed.has(x.id)).map((x) => x.id);
      const saved = await store.upsert('properties', { ...p, name: f.name.trim(), address: f.address.trim(), notes: f.notes, home, notListed });
      if (home) { // csak egy lakóingatlan lehet
        for (const o of store.list('properties')) if (o.home && o.id !== saved.id) await store.upsert('properties', { ...o, home: false });
      }
      location.hash = '#/beallitasok';
    });
    $('#prop-delete')?.addEventListener('click', async () => {
      if (store.list('providers').some((x) => x.propertyId === id)) return alert('Ehhez az ingatlanhoz szolgáltatók tartoznak – előbb azokat helyezd át vagy töröld.');
      if (!confirm('Törlöd az ingatlant?')) return;
      await store.remove('properties', id);
      location.hash = '#/beallitasok';
    });
  });
  return `
    <p><a href="#/beallitasok" class="link">‹ Beállítások</a></p>
    <h1>${id ? 'Ingatlan szerkesztése' : 'Új ingatlan'}</h1>
    <form id="property-form" class="card form">
      <label>Megnevezés<input name="name" value="${h(p.name)}" required placeholder="pl. Otthon"></label>
      <label>Cím<input name="address" value="${h(p.address)}"></label>
      <label>Megjegyzés<textarea name="notes" rows="3">${h(p.notes)}</textarea></label>
      <label class="check"><input type="checkbox" name="home" ${p.home ? 'checked' : ''}> 🏠 Lakóingatlan (alapértelmezett az áttekintőn és a kimutatásokban)</label>
      ${listedFieldset(id, p)}
      <div class="actions">${id ? `<button type="button" class="btn danger" id="prop-delete">Törlés</button>` : ''}<span class="spacer"></span><button class="btn primary">Mentés</button></div>
    </form>`;
}

function download(name, content, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importFile(file) {
  const text = await file.text();
  let json = JSON.parse(text);
  if (isEnvelope(json)) {
    const pw = prompt('A mentés jelszava:');
    if (!pw) return;
    const { keyContextForEnvelope, decryptJson } = await import('./crypto.js');
    try {
      json = await decryptJson(await keyContextForEnvelope(pw, json), json);
    } catch { return alert('Hibás jelszó.'); }
  }
  if (!json || !Array.isArray(json.providers)) return alert('Ez nem rezsi-mentés.');
  const merge = confirm('Összefésüljem a jelenlegi adatokkal?\n\nOK = összefésülés (a meglévő megmarad)\nMégse = teljes csere a fájl tartalmára');
  if (!merge && !confirm('Biztosan lecseréled az összes adatot a fájl tartalmára? Ez minden eszközön érvényes lesz.')) return;
  await store.replaceAll(json, { merge });
  alert('Kész.');
}

// ------------------------------------------------------------------ excel import
const normName = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

async function startExcelImport(file) {
  const { analyzeWorkbook } = await import('./importer.js');
  let analysis;
  try {
    analysis = await analyzeWorkbook(await file.arrayBuffer(), file.name);
  } catch (ex) {
    return alert(`Nem sikerült beolvasni: ${ex.message}`);
  }
  if (!analysis.records.length) return alert('Nem találtam felismerhető számlablokkot a fájlban (fejlécsor „Összeg” oszloppal).');
  openImportDialog(analysis);
}

function openImportDialog(a) {
  const props = store.list('properties');
  const match = props.find((p) => normName(p.name) === normName(a.propertyName));
  const noDate = a.records.filter((r) => !r.paidAt).length;
  const dlg = openDialog(`
    <form class="form" id="import-form">
      <h2>Excel import – ${h(a.fileName)}</h2>
      <p class="muted small">${a.records.length} számla, ${a.providers.length} szolgáltató${a.skippedSheets.length ? ` · kihagyott lap: ${a.skippedSheets.map(h).join(', ')}` : ''}</p>
      <label>Ingatlan<select name="propertyId">
        ${props.map((p) => `<option value="${h(p.id)}" ${sel(match?.id === p.id)}>${h(p.name)}</option>`).join('')}
        <option value="__new" ${sel(!match)}>+ Új ingatlan…</option>
      </select></label>
      <label class="new-prop">Új ingatlan neve<input name="newProperty" value="${h(a.propertyName)}"></label>
      <h3>Felismert szolgáltatók</h3>
      <div id="imp-rows"></div>
      ${noDate ? `<label class="check"><input type="checkbox" name="assumePaid" checked> A dátum nélküli ${noDate} számla már ki van fizetve</label>
        <p class="muted small">Ha kiveszed a pipát, ezek „nyitott számlaként” jelennek meg az Áttekintőben.</p>` : ''}
      ${a.warnings.length ? `<details open><summary>Ellenőrizd (${a.warnings.length})</summary><ul class="warn-list">${a.warnings.map((w) => `<li>${h(w)}</li>`).join('')}</ul></details>` : ''}
      <p class="muted small">Az új szolgáltatók gyakoriságát a számlákból becsültem – utólag a szolgáltató adatlapján javíthatod.
        Újraimportálásnál nem lesz duplikáció, és amit az appban rögzítettél vagy javítottál, azt az import nem írja felül.</p>
      <div class="actions"><span class="spacer"></span>
        <button type="button" class="btn" data-act="cancel">Mégse</button>
        <button class="btn primary">Importálás</button></div>
    </form>`);
  const form = $('#import-form', dlg);
  const renderRows = () => {
    const pid = form.propertyId.value;
    form.querySelector('.new-prop').hidden = pid !== '__new';
    const existing = pid === '__new' ? [] : store.list('providers').filter((p) => p.propertyId === pid);
    $('#imp-rows', dlg).innerHTML = a.providers.map((p) => {
      const auto = existing.find((x) => normName(x.name) === p.key);
      return `<div class="imp-row">
        <div class="hbar-head"><b>${h(p.name)}</b><span class="num">${p.count} számla</span></div>
        <small class="muted">${h(p.category)} · ${h(CYCLES[p.cycle]?.label || '')} · ${money(p.total)}${p.unpaid ? ` · ${p.unpaid} dátum nélkül` : ''}</small>
        <select name="map:${h(p.key)}" aria-label="${h(p.name)} – hová kerüljön"><option value="">→ Új szolgáltatóként</option>
          ${existing.map((x) => `<option value="${h(x.id)}" ${sel(auto?.id === x.id)}>→ ${h(x.name)}</option>`).join('')}</select>
      </div>`;
    }).join('');
  };
  form.propertyId.addEventListener('change', renderRows);
  renderRows();
  dlg.addEventListener('click', (e) => { if (e.target.dataset?.act === 'cancel') dlg.close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const btn = form.querySelector('.btn.primary');
    btn.disabled = true; btn.textContent = 'Importálás…';
    try {
      let propertyId = f.get('propertyId');
      if (propertyId === '__new') {
        const name = String(f.get('newProperty') || '').trim() || a.propertyName;
        propertyId = (await store.upsert('properties', { name, address: '', notes: '' })).id;
      }
      const providerMap = {};
      for (const p of a.providers) providerMap[p.key] = f.get(`map:${p.key}`) || null;
      const { buildImport } = await import('./importer.js');
      const { newProviders, payments } = buildImport(a, { propertyId, providerMap, assumePaid: f.get('assumePaid') != null || !noDate, since: currentPeriod() });
      const { mergeImport } = await import('./importer.js');
      const { toWrite, skipped } = mergeImport(store.data.payments, payments); // sírkövekkel együtt: törölt tétel ne támadjon fel
      const keepExistingProv = newProviders.filter((p) => !store.get('providers', p.id));
      await store.bulkUpsert('providers', keepExistingProv);
      await store.bulkUpsert('payments', toWrite);
      dlg.close();
      toast(`Importálva: ${toWrite.length} tétel${skipped ? ` · ${skipped} már szerepelt az appban, kihagyva` : ''}`);
      ui.property = propertyId;
      location.hash = '#/szolgaltatok';
    } catch (ex) {
      alert(`Hiba: ${ex.message}`);
      btn.disabled = false; btn.textContent = 'Importálás';
    }
  });
}

// ------------------------------------------------------------------ global events
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'SELECT' || el.type === 'file') return;
  const a = el.dataset.action;
  switch (a) {
    case 'month': ui.month = addMonths(ui.month, Number(el.dataset.delta)); render(); break;
    case 'month-today': ui.month = currentPeriod(); render(); break;
    case 'filter': ui.property = el.dataset.id; render(); break;
    case 'accrual': ui.accrual = el.dataset.on === '1'; render(); break;
    case 'reading': openReadingDialog({ providerId: el.dataset.provider }); break;
    case 'reading-edit': openReadingDialog({ readingId: el.dataset.id }); break;
    case 'pay': openPayDialog({ providerId: el.dataset.provider, period: el.dataset.period, fixedPeriod: el.dataset.free !== '1' }); break;
    case 'pay-edit': openPayDialog({ paymentId: el.dataset.id, markPaid: el.dataset.mark === '1' }); break;
    case 'goto': location.hash = el.dataset.href; break;
    case 'sync': store.sync(); break;
    case 'copy':
      try { await navigator.clipboard.writeText(el.dataset.value); toast('Vágólapra másolva'); } catch { prompt('Másold ki:', el.dataset.value); }
      break;
    case 'print': window.print(); break;
    case 'note-edit': openNoteDialog(el.dataset.id); break;
    case 'lock': store.lock(); location.hash = '#/'; break;
    case 'reset-device':
      if (confirm('Ez törli az adatokat és a beállítást EZEN az eszközön (a GitHubon lévő adat megmarad). Folytatod?')) { store.resetDevice(); location.hash = '#/'; render(); }
      break;
    case 'token': {
      const t = prompt('Új GitHub token:');
      if (t) await store.setToken(t.trim());
      break;
    }
    case 'change-password': {
      const p1 = prompt('Új közös jelszó (min. 10 karakter):');
      if (!p1) break;
      if (p1.length < 10) { alert('Túl rövid.'); break; }
      if (prompt('Új jelszó még egyszer:') !== p1) { alert('Nem egyezik.'); break; }
      try {
        await store.sync();
        await store.changePassword(p1);
        alert('Kész. A többi eszközön (pl. a párod telefonján) az új jelszóval újra be kell állítani az appot (Eszköz alaphelyzetbe → beállítás). Frissítsd az Apple Jelszavakban is!');
      } catch (ex) { alert('Hiba: ' + ex.message); }
      break;
    }
    case 'load-sample':
      if (confirm('Lecseréli a jelenlegi adatokat a mintaadatra (minden szinkronizált eszközön!). Folytatod?')) await store.replaceAll(sampleData());
      break;
    case 'export-enc': {
      const { encryptJson } = await import('./crypto.js');
      download(`rezsi-mentes-${todayISO()}.json`, JSON.stringify(await encryptJson(store.ctx, store.data)));
      break;
    }
    case 'export-xlsx': {
      const [{ buildExportSheets }, { writeWorkbook }] = await Promise.all([import('./export.js'), import('./xlsxwriter.js')]);
      download(`rezsi-${todayISO()}.xlsx`, writeWorkbook(buildExportSheets(store.data)),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      break;
    }
    case 'export-plain':
      if (confirm('Titkosítatlan fájlt töltesz le. Folytatod?')) {
        const d = {};
        for (const c of ['properties', 'providers', 'payments', 'notes']) d[c] = store.list(c);
        download(`rezsi-olvashato-${todayISO()}.json`, JSON.stringify({ schema: 1, ...d }, null, 2));
      }
      break;
    default: break;
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.action === 'year') { ui.year = Number(el.value); render(); }
  if (el.dataset.action === 'import-file' && el.files[0]) {
    try { await importFile(el.files[0]); } catch (ex) { alert('Hiba: ' + ex.message); }
    el.value = '';
  }
  if (el.dataset.action === 'excel-file' && el.files[0]) {
    await startExcelImport(el.files[0]);
    el.value = '';
  }
  if (el.id === 'device-name') {
    store.config = { ...store.config, deviceName: el.value.trim() };
    toast('Mentve');
  }
});

let toastTimer;
function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), msg.length > 40 ? 4000 : 1800);
}

// Rerender adatváltozáskor, de ne dobjuk el a félig kitöltött űrlapot.
store.onChange(() => {
  if (document.querySelector('#provider-form, #property-form, #setup-form, #lock-form') && store.unlocked) {
    const badge = $('.topbar .sync');
    if (badge) badge.outerHTML = syncBadge();
    return;
  }
  render();
});
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
window.addEventListener('online', () => store.sync());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') store.sync(); });

const APP_VERSION = '0.7.0';

(async () => {
  await store.tryAutoUnlock();
  render();
})();

// Service worker + „Új verzió érhető el” sáv.
// Az új SW azonnal átveszi az irányítást (skipWaiting), de a már futó oldal még a régi
// kódot használja – ezért szólunk, és a gombbal újratöltjük.
function showUpdateBar() {
  if ($('#update-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'update-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<span>Új verzió érhető el</span><button type="button" class="btn small primary">Frissítés</button>';
  bar.querySelector('button').addEventListener('click', () => {
    if (document.querySelector('#provider-form, #property-form') && !confirm('A félig kitöltött űrlap elveszik. Frissítsünk?')) return;
    location.reload();
  });
  document.body.appendChild(bar);
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) showUpdateBar(); });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 60 * 60 * 1000);
  });
}
