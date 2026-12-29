// Oberfläche, Speicherung, Belege, Sicherung. Rechenlogik: logic.js
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const { fmt, dt, tm, num, WASH } = L;
const eur = n => n == null ? '–' : fmt(n, 2) + ' €';
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const monthName = d => `${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const cut = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
const ICON = {
  fuel: 'M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M2.5 21h13M7 7h4v4H7zM14 12h2a2 2 0 0 1 2 2v3a1.5 1.5 0 0 0 3 0V9l-3.5-3.5',
  wash: 'M3 17v-3l2-1 2-4h10l2 4 2 1v3zM6 17v2M18 17v2M7 3v2M12 2v3M17 3v2',
  cost: 'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h3',
  trip: 'M6 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8.5 18.5H16a3.5 3.5 0 0 0 0-7H8a3.500 3.500 0 0 1 0-7h7.500',
  fixed: 'M4 5h16v16H4zM4 10h16M8 2v5M16 2v5M9 15.500l2 2 4-4',
  rem: 'M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 22h4',
  doc: 'M6 2h8l5 5v15H6zM14 2v5h5M9 13h7M9 17h7',
  home: 'M3 14a9 9 0 0 1 18 0M12 14l4-4.500M3 14v3h18v-3',
  log: 'M8 6h13M8 12h13M8 18h13M3.500 6h.01M3.500 12h.01M3.500 18h.01',
  stat: 'M4 21V11M10 21V4M16 21v-8M21 21H2',
  more: 'M5 12h.01M12 12h.01M19 12h.01', clip: 'M20 11l-8.500 8.500a5 5 0 0 1-7-7L13 4a3.500 3.500 0 0 1 5 5l-8.500 8.500a1.800 1.800 0 0 1-2.500-2.500L14.500 7.500', x: 'M6 6l12 12M18 6L6 18',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;
const VIEWS = { uebersicht: ['Übersicht', 'home'], verlauf: ['Verlauf', 'log'], statistik: ['Statistik', 'stat'], dokumente: ['Dokumente', 'doc'], mehr: ['Mehr', 'more'] };

// ---------- Zustand und Speicherung ----------
const S = { vehicles: {}, fixed: {}, reminders: {}, docs: {}, settings: {}, entries: {} };
const TABLES = [...Object.keys(S)];
const host = window.frameElement?.host;
let ready = false, driveOn = false, role = { admin: false, adminOnly: true }, people = [];
let failure = '', view = 'uebersicht', filter = 'all', query = '', limit = 80, period = '12', form = null, undo = null;
const pref = { get: k => { try { return localStorage.getItem('fb-' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('fb-' + k, v); } catch { } } };
let cur = pref.get('vehicle');

const ws = msg => host.hass.callWS(msg);
const loaded = () => ready;
const guard = () => { if (!ready) throw new Error('Die Daten sind noch nicht geladen. Bitte kurz warten.'); };
const clean = o => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'id').map(([k, v]) => [k, v === undefined ? null : v]));
async function putMany(table, map) {
  guard();
  const ids = Object.keys(map);
  for (let i = 0; i < ids.length; i += 300) await ws({ type: 'fahrtenbuch/write', table, items: Object.fromEntries(ids.slice(i, i + 300).map(k => [k, map[k] && clean(map[k])])) });
}
const put = (table, id, rec) => putMany(table, { [id]: rec });
const drop = (table, id) => put(table, id, null);
const putEntries = map => putMany('entries', map);
const putAny = put;

// Belege: Home Assistant braucht für Bilder und Downloads signierte Adressen
const API = '/api/fahrtenbuch/';
const sign = async path => (await ws({ type: 'auth/sign_path', path, expires: 3600 })).path;
const fileUrl = (f, mode) => sign(`${API}files/${f.id}/${mode}/${encodeURIComponent((f.name || 'Beleg').replace(/[\\/]/g, '_'))}`);
const call = async (path, init) => { const r = await host.hass.fetchWithAuth(API + path, init); if (!r.ok) throw new Error((await r.json().catch(() => null))?.message || (r.status === 404 ? 'Datei nicht gefunden.' : `Fehler ${r.status}`)); return r; };
const assets = {
  upload: async (blob, o) => (await call('files', { method: 'POST', body: blob, headers: { 'Content-Type': o?.type || blob.type } })).json(),
  list: () => ws({ type: 'fahrtenbuch/files' }),
};
const images = root => root.querySelectorAll('[data-f]').forEach(async el => { const f = { id: el.dataset.f, name: el.dataset.n }; try { el[el.tagName === 'IMG' ? 'src' : 'href'] = await fileUrl(f, 'view'); } catch { } });
const download = path => { const l = document.createElement('a'); l.href = path; l.download = ''; document.body.append(l); l.click(); l.remove(); };

const ofV = t => Object.values(S[t]).filter(r => r.v === cur);
const E = () => ofV('entries');
const V = () => S.vehicles[cur];
const mayAdd = () => role.admin || !role.adminOnly;
const isAd = tank => tank === 2 && V()?.fuel2 === L.ADBLUE;
const unit = (tank = 1) => ((tank === 2 ? V()?.fuel2 : V()?.fuel) === 'Strom' ? 'kWh' : (tank === 2 ? V()?.fuel2 : V()?.fuel) === 'Erdgas (CNG)' ? 'kg' : 'l');
// Der Kaufpreis zählt nur in der Statistik mit, und nur wenn er dort eingeschaltet ist
let withBuy = pref.get('withBuy') === '1';
const costsOf = es => L.payments(es, ofV('fixed')).filter(p => !L.isBuy(p.e) || view === 'statistik' && withBuy);
const odoNow = () => L.lastOdo(E(), V());

async function connect() {
  const take = (t, items) => { for (const [id, r] of Object.entries(items)) if (r) S[t][id] = { ...r, id }; else delete S[t][id]; };
  await host.hass.connection.subscribeMessage(m => {
    if (m.role) role = m.role;
    if (m.full) { for (const t of TABLES) { S[t] = {}; take(t, m.full[t] || {}); } ready = true; } else take(m.table, m.items);
    paint();
  }, { type: 'fahrtenbuch/subscribe' });
  if (role.admin) people = (await ws({ type: 'config/auth/list' }).catch(() => [])).filter(u => u.is_active && !u.system_generated).map(u => ({ id: u.id, name: u.name || u.username || 'Ohne Namen', admin: u.is_owner || u.group_ids.includes('system-admin') }));
}
let raf = 0;
const paint = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };

// ---------- Hinweise und Rückfragen ----------
let toastT;
function toast(msg, back) {
  const t = $('#toast'); undo = back || null;
  t.firstElementChild.textContent = msg; t.lastElementChild.hidden = !back; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; undo = null; }, back ? 8000 : 5000);
}
function ask(title, text, yes, danger) {
  const d = $('#ask');
  d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="btns"><button class="btn ${danger ? 'bad' : ''}" value="1">${esc(yes)}</button><button class="btn alt" value="">Abbrechen</button></div>`;
  return new Promise(r => { d.onclick = e => { if (e.target.value !== undefined && e.target.tagName === 'BUTTON') { d.returnValue = e.target.value; d.close(e.target.value); } }; d.oncancel = () => { d.returnValue = ''; }; d.onclose = () => r(d.returnValue === '1'); d.returnValue = ''; d.showModal(); });
}
const say = e => {
  if (e?.code === 'unauthorized') return 'Dafür fehlt deinem Benutzer die Berechtigung.';
  if (typeof e === 'number' || e?.code === 3) return 'Keine Verbindung zu Home Assistant.';
  return e?.message || 'Das hat nicht geklappt.';
};

// ---------- Ansichten ----------
const kpi = (l, v, s = '') => `<div><dt>${l}</dt><dd>${v}${s ? `<em>${s}</em>` : ''}</dd></div>`;
const remText = (r, st) => [st.days != null && (st.days < 0 ? `seit ${-st.days} ${st.days === -1 ? 'Tag' : 'Tagen'} fällig` : st.days === 0 ? 'heute fällig' : `in ${st.days} ${st.days === 1 ? 'Tag' : 'Tagen'} (${dt(r.date)})`), st.km != null && (st.km < 0 ? `${fmt(-st.km)} km überfällig` : `in ${fmt(st.km)} km`)].filter(Boolean).join(' oder ');
const usage = (per100, tank) => isAd(tank) ? `${fmt(per100 * 10, 1)} l/1.000 km` : `${fmt(per100, 1)} ${unit(tank)}/100 km`;
function row(e, cons) {
  const clip = e.files?.length ? ` · ${e.files.length} ${e.files.length === 1 ? 'Beleg' : 'Belege'}` : '';
  let ic = e.k, t, s, a, b = '';
  if (e.k === 'fuel') { t = e.station || e.ft || 'Tanken'; const c = cons[e.id], u = unit(e.tank); s = `${e.ft === L.ADBLUE && e.station ? 'AdBlue · ' : ''}${fmt(e.l, 2)} ${u}${e.ppl ? ` zu ${fmt(e.ppl, 3)} €` : ''}${e.full ? '' : ' · teilgetankt'}`; a = eur(e.total); b = c ? usage(c.per100, e.tank) : e.odo ? fmt(e.odo) + ' km' : ''; }
  else if (e.k === 'cost') { ic = e.cat === WASH ? 'wash' : 'cost'; t = e.title || e.cat; s = e.title && e.title !== e.cat ? e.cat : e.note || ''; a = (e.income ? '+' : '') + eur(e.amount); b = e.odo ? fmt(e.odo) + ' km' : ''; }
  else if (e.k === 'trip') { t = [e.from, e.to].filter(Boolean).join(' – ') || e.title || 'Fahrt'; s = [L.PURPOSE[e.purpose], e.from || e.to ? e.title : ''].filter(Boolean).join(' · '); if (e.track) s += (s ? ' · ' : '') + 'mit Karte'; a = e.open ? 'offen' : fmt(e.km, 1, 0) + ' km'; b = tm(e.d) + (e.end ? '–' + tm(e.end) : ''); }
  else { ic = 'fixed'; t = e.title; s = e.cat || 'Fixkosten'; a = eur(e.amount); }
  return `<li><button class="row" data-a="edit" data-t="${e.k ? 'entries' : 'fixed'}" data-id="${esc(e.id)}">${icon(ic)}<span><strong>${esc(t)}</strong><small>${dt(e.day || e.d)}${s ? ' · ' + esc(s) : ''}${clip}</small></span><span class="amt">${a}<small>${b}</small></span></button></li>`;
}
const AD_LOW = 1500;
function tanks() {
  const rows = [1, 2].map(t => [t, (t === 1 || V().fuel2) && L.tankState(E(), V(), t)]).filter(([, s]) => s);
  if (!rows.length) return '';
  const ev = V().fuel === L.EV, live = V().live || {}, at = k => `Stand ${dt(live[k])} ${tm(live[k])}`;
  const note = ([t, s]) => {
    const n = esc(t === 2 ? V().fuel2 : V().fuel), out = [];
    if (s.measured) out.push(`${n}: ${t === 1 && ev ? 'Akkustand' : 'Füllstand'} aus dem Auto, ${at('levelAt')}.`);
    else if (s.pct != null) out.push(`${n}: geschätzt aus deinen ${unit(t) === 'kWh' ? 'Ladungen' : 'Tankungen'}${s.assumed ? ', mit angenommenen 1,5 l/1.000 km bis zur zweiten Volltankung' : ''}.`);
    if (s.fromCar) out.push(`Reichweite aus dem Auto, ${at('rangeAt')}.`);
    else if (s.measured && s.range != null) out.push('Reichweite gerechnet mit deinem Durchschnittsverbrauch.');
    return out.join(' ');
  };
  // Beim Akku zählt der Ladestand in Prozent, beim Tank der Inhalt
  const value = (t, s) => [s.pct != null && (t === 1 && ev || s.l == null) && `${fmt(s.pct, 0)} %`, s.l != null && `${fmt(s.l, isAd(t) ? 1 : 0)} ${unit(t)}`, s.range != null && `ca. ${fmt(s.fromCar ? s.range : Math.round(s.range / 10) * 10)} km`].filter(Boolean).join(', ');
  return `<h2>${ev ? rows.length > 1 ? 'Akku und Tank' : 'Akku' : 'Im Tank'}</h2><div class="bars">${rows.map(([t, s]) => `<div><span>${ev && t === 1 ? s.pct != null ? 'Ladung' : 'Reichweite' : esc(t === 2 ? V().fuel2 : V().fuel)}${isAd(t) && s.range < AD_LOW ? ' <small class="late">bald nachfüllen</small>' : ''}</span><b>${value(t, s)}</b>${s.pct != null ? `<i style="width:${Math.min(100, s.pct)}%"></i>` : ''}</div>`).join('')}</div><p class="note">${rows.map(note).join(' ')}</p>`;
}
const PAGES = {
  uebersicht() {
    const es = E(), cons = L.consumption(es), now = L.today(), pay = costsOf(es), odo = odoNow();
    const inM = m => pay.filter(p => p.d.slice(0, 7) === m).reduce((s, p) => s + p.amount, 0);
    const fuels = es.filter(e => e.k === 'fuel').sort(L.byDate), avg = L.average(cons, 1), lastC = fuels.map(f => cons[f.id]).filter(c => c?.tank === 1).pop(), lp = fuels.filter(f => f.ppl && f.ft !== L.ADBLUE).pop();
    const rem = ofV('reminders').filter(r => !r.done).map(r => [r, L.remState(r, odo)]).filter(([, s]) => s.s !== 'ok');
    const open = es.find(e => e.k === 'trip' && e.open), recent = es.slice().sort((a, b) => L.byDate(b, a)).slice(0, 5);
    const bk = S.settings.main?.lastBackup, old = es.length > 5 && false;
    return `<section class="hero"><div class="in"><small>${esc([V().make, V().model].filter(Boolean).join(' ') || V().name)}</small>
      <div class="odo" role="img" aria-label="${fmt(odo)} Kilometer">${String(Math.round(odo)).padStart(6, '0').split('').map(c => `<b>${c}</b>`).join('')}<span>km</span></div>
      <dl class="kpis">${kpi('Ø Verbrauch', avg ? fmt(avg, 1) : '–', avg ? `${unit()}/100 km${lastC ? `, zuletzt ${fmt(lastC.per100, 1)}` : ''}` : 'ab 2 Volltankungen')}${kpi('Kosten im ' + MON[+now.slice(5, 7) - 1], fmt(inM(now.slice(0, 7)), 0) + ' €', `Vormonat ${fmt(inM(L.addMonths(now.slice(0, 8) + '01', -1).slice(0, 7)), 0)} €`)}${kpi('Letzter Preis', lp ? fmt(lp.ppl, 3) : '–', lp ? `€ je ${unit(lp.tank)}` : 'noch nicht getankt')}</dl></div></section>
      <div class="in">${open ? `<div class="run"><span><strong>Fahrt läuft seit ${tm(open.d)}</strong>${esc(open.from || dt(open.d))}</span><button class="btn" data-a="endtrip" data-id="${esc(open.id)}">Beenden</button></div>` : ''}
      <div class="quick">${[['fuel', 'Tanken'], ['wash', 'Wäsche'], ['cost', 'Kosten'], ['trip', 'Fahrt']].map(([k, n]) => `<button data-a="new" data-k="${k}">${icon(k)}${n}</button>`).join('')}</div>
      ${rem.length ? `<h2>Steht an</h2><ul class="list">${rem.map(([r, s]) => remRow(r, s)).join('')}</ul>` : ''}
      ${tanks()}
      <h2>Letzte Einträge</h2>${recent.length ? `<ul class="list">${recent.map(e => row(e, cons)).join('')}</ul><p><button class="link" data-a="go" data-v="verlauf">Alle anzeigen</button></p>` : '<p class="note">Noch nichts eingetragen. Fang mit der nächsten Tankfüllung an.</p>'}
      ${pay.length ? '<h2>Kosten je Monat</h2>' + chartBox('months') : ''}
      ${old ? `<p class="note">${bk ? `Letzte Sicherung am ${dt(bk)}.` : 'Noch keine Sicherung angelegt.'} <button class="link" data-a="go" data-v="mehr">Jetzt sichern</button></p>` : ''}</div>`;
  },
  verlauf() {
    const es = E(), cons = L.consumption(es), q = query.toLowerCase();
    let list = [...es, ...ofV('fixed').flatMap(f => L.fixedDates(f).map(d => ({ ...f, day: d, d })))];
    list = list.filter(e => (filter === 'all' || (filter === 'fixed' ? !e.k : filter === 'wash' ? e.k === 'cost' && e.cat === WASH : e.k === filter)) && (!q || [e.title, e.cat, e.station, e.note, e.from, e.to, e.ft, dt(e.d), ...(e.files || []).map(f => f.name)].join(' ').toLowerCase().includes(q))).sort((a, b) => L.byDate(b, a));
    const val = e => e.k === 'trip' ? 0 : (e.k === 'fuel' ? e.total : e.income ? -e.amount : e.amount) || 0, sums = {}; let m = '', out = '';
    for (const e of list) sums[e.d.slice(0, 7)] = (sums[e.d.slice(0, 7)] || 0) + val(e);
    for (const e of list.slice(0, limit)) { const k = e.d.slice(0, 7); if (k !== m) { out += `${m ? '</ul>' : ''}<div class="month"><h3>${monthName(k)}</h3><span>${filter === 'trip' ? fmt(list.filter(x => x.d.startsWith(k)).reduce((s, x) => s + (x.km || 0), 0), 1, 0) + ' km' : eur(sums[k])}</span></div><ul class="list">`; m = k; } out += row(e, cons); }
    return `<div class="in"><h2>Verlauf</h2><input id="q" class="search" type="search" placeholder="Suchen, z. B. Tankstelle oder Werkstatt" aria-label="Verlauf durchsuchen" value="${esc(query)}">
      <div class="chips">${[['all', 'Alle'], ['fuel', 'Tanken'], ['wash', 'Wäsche'], ['cost', 'Kosten'], ['fixed', 'Fixkosten'], ['trip', 'Fahrten']].map(([k, n]) => `<button data-a="filter" data-k="${k}" aria-pressed="${filter === k}">${n}</button>`).join('')}</div>
      ${out ? out + '</ul>' : `<p class="empty">${q || filter !== 'all' ? 'Dazu gibt es keine Einträge.' : 'Noch keine Einträge.'}</p>`}${list.length > limit ? '<div class="btns"><button class="btn alt" data-a="morerows">Weitere anzeigen</button></div>' : ''}</div>`;
  },
  statistik() {
    const es = E(), [from, to] = range(), pay = costsOf(es).filter(p => p.d >= from && p.d <= to), cons = L.consumption(es);
    const total = pay.reduce((s, p) => s + p.amount, 0), km = L.kmIn(L.odoPoints(es, V()), from, to), fuel = pay.filter(p => p.group === 'Kraftstoff' && p.cat !== L.ADBLUE).reduce((s, p) => s + p.amount, 0);
    const cats = {}; for (const p of pay) cats[p.cat] = (cats[p.cat] || 0) + p.amount;
    const sorted = Object.entries(cats).sort((a, b) => b[1] - a[1]), max = Math.max(1, ...sorted.map(c => c[1]));
    const trips = es.filter(e => e.k === 'trip' && e.d >= from && e.d <= to), tk = {}; for (const t of trips) tk[t.purpose] = (tk[t.purpose] || 0) + (t.km || 0);
    const fills = es.filter(e => e.k === 'fuel' && e.ft !== L.ADBLUE && e.d >= from && e.d <= to), cs = Object.values(cons).filter(c => c.tank === 1 && c.d >= from && c.d <= to).map(c => c.per100);
    const years = [...new Set(es.map(e => e.d.slice(0, 4)))].sort().reverse(), first = pay.reduce((m, p) => p.d < m ? p.d : m, L.today()), end = to < L.today() ? to : L.today(), start = from > first ? from : first;
    const buys = es.filter(L.isBuy).sort(L.byDate), sum = buys.reduce((s, e) => s + (e.amount || 0), 0), inside = buys.some(e => e.d >= from && e.d <= to);
    const buy = buys.length ? `<label class="chk"><input id="withbuy" type="checkbox" ${withBuy ? 'checked' : ''}>Kaufpreis einrechnen (${eur(sum)})</label>${withBuy && !inside ? `<p class="note">Der Kauf vom ${dt(buys[0].d)} liegt nicht in diesem Zeitraum. Unter „Gesamt“ zählt er mit.</p>` : ''}` : '<p class="note"><button class="link" data-a="new" data-k="buy">Kaufpreis eintragen</button>, wenn du ihn in der Statistik einrechnen möchtest.</p>';
    const months = Math.max(1, (+end.slice(0, 4) - +start.slice(0, 4)) * 12 + +end.slice(5, 7) - +start.slice(5, 7) + 1);
    return `<div class="in plain"><h2>Statistik</h2><div class="chips">${[['12', '12 Monate'], ['all', 'Gesamt'], ...years.map(y => [y, y])].map(([k, n]) => `<button data-a="period" data-k="${k}" aria-pressed="${period === k}">${n}</button>`).join('')}</div>
      ${buy}<p class="big">${eur(total)}</p><p class="note">${km ? `${fmt(km)} km gefahren, ` : ''}im Schnitt ${eur(total / months)} im Monat</p>
      <dl class="kpis">${kpi('Kosten je km', km ? fmt(total / km * 100, 1) : '–', km ? buys.length ? withBuy && inside ? 'Cent, mit Kaufpreis' : 'Cent, ohne Kaufpreis' : 'Cent, alles eingerechnet' : 'ab 2 km-Ständen')}${kpi('Sprit je 100 km', km ? eur(fuel / km * 100) : '–', `${fills.length} × getankt`)}${kpi('Verbrauch', fmt(L.average(cons, 1, from, to), 1), cs.length ? `${fmt(Math.min(...cs), 1)} bis ${fmt(Math.max(...cs), 1)} ${unit()}` : '')}</dl>
      ${V().fuel2 && L.average(cons, 2, from, to) ? `<p class="note">Zweiter Tank (${esc(V().fuel2)}): Ø ${usage(L.average(cons, 2, from, to), 2)}</p>` : ''}
      ${sorted.length ? `<h2>Wofür das Geld weggeht</h2><div class="bars">${sorted.map(([c, a]) => `<div><span>${esc(c)}</span><b>${eur(a)}</b><i style="width:${Math.max(0, a) / max * 100}%"></i></div>`).join('')}</div><h2>Kosten je Monat</h2>${chartBox('months')}` : '<p class="empty">In diesem Zeitraum gibt es keine Kosten.</p>'}
      ${cs.length > 1 ? `<h2>Verbrauch in ${unit()}/100 km</h2>${chartBox('cons')}` : ''}${fills.filter(f => f.ppl).length > 1 ? `<h2>Preis je ${unit()} in Euro</h2>${chartBox('price')}` : ''}
      <h2>Jahresbericht</h2><p class="note">Kosten, Verbrauch und Fahrten eines Jahres als PDF, ${buys.length ? withBuy ? 'mit Kaufpreis' : 'ohne Kaufpreis' : 'zum Ausdrucken oder Ablegen'}.</p><div class="btns">${[...new Set([L.today().slice(0, 4), ...years])].map(y => `<button class="btn alt" data-a="report" data-y="${esc(y)}">${esc(y)}</button>`).join('')}</div>
      ${trips.length ? `<h2>Fahrten</h2><div class="bars">${Object.entries(tk).sort((a, b) => b[1] - a[1]).map(([p, k]) => `<div><span>${L.PURPOSE[p] || 'Ohne Art'}</span><b>${fmt(k, 1, 0)} km</b><i style="width:${k / Math.max(1, ...Object.values(tk)) * 100}%"></i></div>`).join('')}</div>` : ''}</div>`;
  },
  dokumente() {
    const docs = ofV('docs').sort((a, b) => (a.title || '').localeCompare(b.title || '')), bills = [...E(), ...ofV('fixed')].filter(e => e.files?.length).sort((a, b) => (b.d || b.start) < (a.d || a.start) ? -1 : 1);
    return `<div class="in"><h2>Dokumente</h2>${docs.length ? `<ul class="list">${docs.map(d => { const n = d.until ? L.daysTo(d.until) : null; return `<li><button class="row" data-a="edit" data-t="docs" data-id="${esc(d.id)}">${icon('doc')}<span><strong>${esc(d.title)}</strong><small>${esc(d.cat || '')}${d.until ? ` · <span class="${n < 0 ? 'late' : n < 30 ? 'soon' : ''}">${n < 0 ? 'abgelaufen am' : 'gültig bis'} ${dt(d.until)}</span>` : ''}</small></span><span class="amt"><small>${d.files?.length || 0} ${d.files?.length === 1 ? 'Datei' : 'Dateien'}</small></span></button></li>`; }).join('')}</ul>` : '<p class="note">Hier ist Platz für Zulassungsschein, Versicherungspolizze, Prüfgutachten oder Kaufvertrag.</p>'}
      <div class="btns"><button class="btn" data-a="new" data-k="doc">Dokument hinzufügen</button></div>
      <h2>Rechnungen und Belege</h2>${bills.length ? `<ul class="list">${bills.slice(0, 200).map(e => e.files.map((f, i) => `<li><button class="row" data-a="open" data-t="${e.k ? 'entries' : 'fixed'}" data-id="${esc(e.id)}" data-i="${i}">${icon('clip')}<span><strong>${esc(e.title || e.station || e.cat || 'Tanken')}</strong><small>${dt(e.d || e.start)} · ${esc(f.name)}</small></span><span class="amt">${e.k === 'trip' ? '' : eur(e.k === 'fuel' ? e.total : e.amount)}</span></button></li>`).join('')).join('')}</ul>` : '<p class="note">Fotos und PDF, die du beim Tanken, bei einer Wäsche oder bei Kosten anhängst, erscheinen hier gesammelt.</p>'}</div>`;
  },
  mehr() {
    const odo = odoNow(), rem = ofV('reminders').map(r => [r, L.remState(r, odo)]).sort((a, b) => (a[0].done - b[0].done) || ((a[1].days ?? 9999) - (b[1].days ?? 9999))), fx = ofV('fixed'), act = fx.filter(f => !f.end || f.end >= L.today()), st = S.settings.main || {};
    const phones = Object.values(host.hass.states).filter(s => s.entity_id.startsWith('notify.'));
    const perM = act.reduce((s, f) => s + (f.amount || 0) / (f.every || 1), 0);
    return `<div class="in"><h2>Fixkosten</h2>${fx.length ? `<p class="note">Zusammen ${eur(perM)} im Monat</p><ul class="list">${fx.map(f => { const n = f.start && L.nextFixed(f); return `<li><button class="row" data-a="edit" data-t="fixed" data-id="${esc(f.id)}">${icon('fixed')}<span><strong>${esc(f.title)}</strong><small>${EVERY[f.every] || ''}${n ? ', nächste am ' + dt(n) : ', beendet'}</small></span><span class="amt">${eur(f.amount)}</span></button></li>`; }).join('')}</ul>` : '<p class="note">Versicherung, Leasing oder Stellplatz einmal anlegen. Die App bucht den Betrag dann jeden Monat selbst.</p>'}<div class="btns"><button class="btn alt" data-a="new" data-k="fixed">Fixkosten anlegen</button></div>
      <h2>Erinnerungen</h2>${rem.length ? `<ul class="list">${rem.map(([r, s]) => remRow(r, s)).join('')}</ul>` : '<p class="note">Nach Datum oder Kilometerstand, zum Beispiel für Service, Pickerl oder Reifenwechsel.</p>'}<div class="btns"><button class="btn alt" data-a="new" data-k="rem">Erinnerung anlegen</button></div>
      <h2>Unterwegs</h2><div class="btns"><button class="btn alt" data-a="calc">Spritrechner</button><a class="btn alt" style="text-decoration:none" href="https://www.google.com/maps/search/Tankstelle" target="_blank" rel="noopener">Tankstellen in der Nähe</a></div>
      ${!role.admin ? '' : `<h2>Benachrichtigungen</h2>${phones.length ? `<p class="note">Fällige Erinnerungen gehen um 9 Uhr an diese Geräte:</p>${phones.map(p => `<label class="chk"><input type="checkbox" id="n-${esc(p.entity_id)}" data-notify="${esc(p.entity_id)}" ${st.notify?.includes(p.entity_id) ? 'checked' : ''}>${esc(p.attributes.friendly_name || p.entity_id)}</label>`).join('')}${st.notify?.length ? '<div class="btns"><button class="btn alt" data-a="testnotify">Probenachricht senden</button></div>' : ''}` : '<p class="note">Sobald die Home-Assistant-App auf deinem Handy angemeldet ist, kannst du es hier auswählen.</p>'}
      <h2>Sicherung</h2><p class="note">Alle Daten und Belege sind in jedem Backup von Home Assistant enthalten.${st.lastBackup ? ` Eigene Sicherung zuletzt am ${dt(st.lastBackup)}.` : ''}</p>
      ${driveOn ? `<div class="btns"><button class="btn" data-a="drivesave">Auf Google Drive sichern</button><button class="btn alt" data-a="drivelist">Aus Drive importieren</button></div><label class="chk"><input id="auto" type="checkbox" ${st.auto ? 'checked' : ''}>Jede Woche automatisch auf Google Drive sichern</label>` : '<p class="note">Zum direkten Sichern auf Google Drive richte in Home Assistant die Integration Google Drive ein. Ohne sie lädst du die ZIP-Datei herunter und legst sie selbst in Drive ab. Beim Importieren kannst du im Auswahlfenster vom Handy Google Drive öffnen.</p>'}`}
      <h2>Export und Import als Datei</h2><div class="btns"><button class="btn alt" data-a="zip">Alles als ZIP</button><button class="btn alt" data-a="csv">Kosten für Excel</button><button class="btn alt" data-a="tripcsv">Fahrten für Excel</button><button class="btn alt" data-a="fuelio">Fuelio-Datei</button>
      <label class="btn pick">Datei importieren<input id="imp" type="file" accept=".zip,.json,.csv,application/zip,application/json,text/csv"></label></div><p class="note">Importieren kannst du eine eigene Sicherung oder eine Fuelio-Datei (CSV oder ZIP).</p>
      <h2>Fahrzeuge</h2>${!V().odoEntity && odoSensors().length ? '<p class="note">Dein Auto meldet einen Kilometerstand. Wähl ihn beim Fahrzeug aus, dann trägt ihn das Fahrtenbuch selbst ein.</p>' : ''}<div class="btns"><button class="btn alt" data-a="edit" data-t="vehicles" data-id="${esc(cur)}">Dieses Fahrzeug bearbeiten</button>${mayAdd() ? '<button class="btn alt" data-a="new" data-k="vehicle">Weiteres Fahrzeug</button>' : ''}</div></div>`;
  },
};
const EVERY = { 1: 'Monatlich', 2: 'Alle 2 Monate', 3: 'Vierteljährlich', 6: 'Halbjährlich', 12: 'Jährlich' };
const remRow = (r, s) => `<li><button class="row" data-a="edit" data-t="reminders" data-id="${esc(r.id)}">${icon('rem')}<span><strong>${esc(r.title)}</strong><small class="${s.s}">${s.s === 'done' ? 'erledigt' : remText(r, s)}</small></span></button></li>`;
const range = () => period === 'all' ? ['0', '9'] : period === '12' ? [L.addMonths(L.today().slice(0, 8) + '01', -11), L.today() + 'T99'] : [period + '-01-01', period + '-12-31T99'];

function render() {
  const m = $('#main'), v = V();
  if (!v) cur = Object.keys(S.vehicles)[0] || null;
  $('#nav').innerHTML = Object.entries(VIEWS).map(([k, [n, i]]) => `<a href="#${k}"${k === view ? ' aria-current="page"' : ''}>${icon(i)}${n}</a>`).join('');
  $('#plate b').textContent = V() ? V().plate || V().name : 'Fahrtenbuch';
  $('#nav').hidden = !V(); $('#fab').hidden = !V() || view === 'uebersicht' || view === 'mehr';
  $('#menu').hidden = !(host?.narrow || host?.hass?.dockedSidebar === 'always_hidden');
  document.documentElement.dataset.theme = host?.hass?.themes?.darkMode ? 'dark' : 'light';
  if (failure) { m.innerHTML = `<p class="empty err">${esc(failure)}</p>`; return; }
  if (!V()) {
    m.innerHTML = loaded() && !role.admin && role.adminOnly ? '<p class="empty">Für dich ist noch kein Fahrzeug freigegeben. Ein Administrator kann das im Fahrtenbuch beim Fahrzeug einstellen.</p>' : loaded() ? `<div class="in"><h2>Dein Auto anlegen</h2><p>Leg dein Fahrzeug an oder übernimm deine Daten aus Fuelio.</p><div class="btns"><button class="btn" data-a="new" data-k="vehicle">Fahrzeug anlegen</button><label class="btn alt pick">Fuelio-Datei oder Sicherung<input id="imp" type="file" accept=".zip,.json,.csv,application/zip,application/json,text/csv"></label></div><p class="note">Die Sicherung aus der bisherigen App ist die ZIP-Datei unter Mehr, Alles als ZIP. In Fuelio findest du die Datei unter Import/Export. Im Auswahlfenster vom Handy kannst du auch Google Drive öffnen.</p></div>`
      : `<p class="empty">Daten werden geladen …</p>`; return;
  }
  const y = m.scrollTop, act = document.activeElement?.id === 'q', pos = act && $('#q').selectionStart, same = m.dataset.v === view + cur;
  m.innerHTML = PAGES[view]();
  m.dataset.v = view + cur; m.scrollTop = same ? y : 0;
  if (act && $('#q')) { $('#q').focus(); $('#q').setSelectionRange(pos, pos); }
  drawCharts();
}

// ---------- Diagramme ----------
const chartBox = id => `${id === 'months' ? `<div class="leg">${L.GROUPS.map((g, i) => `<span><i style="background:var(--s${i})"></i>${g}</span>`).join('')}</div>` : ''}<div class="chart" data-c="${id}"></div><p class="tip" aria-live="polite"></p>`;
const chartRO = new ResizeObserver(es => es.forEach(e => draw(e.target)));
function drawCharts() { chartRO.disconnect(); document.querySelectorAll('.chart').forEach(c => { draw(c); chartRO.observe(c); }); }
const nice = m => { const p = 10 ** Math.floor(Math.log10(m || 1)); return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k * 4 >= m && k > 0) || p * 10; };
function draw(el) {
  const W = el.clientWidth, H = 210, id = el.dataset.c, es = E(), [from, to] = view === 'statistik' ? range() : (() => { const [a, b] = [L.addMonths(L.today().slice(0, 8) + '01', -11), L.today() + 'T99']; return [a, b]; })();
  if (!W) return;
  const l = 44, r = 8, t = 10, b = 26, w = W - l - r, h = H - t - b, tip = el.nextElementSibling;
  let s = '', hits = [];
  if (id === 'months') {
    const pay = costsOf(es).filter(p => p.amount > 0 && p.d >= from && p.d <= to); if (!pay.length) return;
    let ms = []; const last = (to < L.today() ? to : L.today()).slice(0, 7), first = pay.reduce((m, p) => p.d < m ? p.d : m, '9').slice(0, 7), yearly = +last.slice(0, 4) - +first.slice(0, 4) > 2;
    if (yearly) for (let y = +first.slice(0, 4); y <= +last.slice(0, 4); y++) ms.push(String(y)); else for (let m = first; m <= last; m = L.addMonths(m + '-01', 1).slice(0, 7)) ms.push(m);
    const data = ms.map(m => L.GROUPS.map(g => pay.filter(p => p.group === g && p.d.startsWith(m)).reduce((a, p) => a + p.amount, 0))), max = Math.max(...data.map(d => d.reduce((a, x) => a + x, 0))), st = nice(max), top = Math.ceil(max / st) * st, bw = w / ms.length, B = Math.min(30, bw * .68);
    for (let v = 0; v <= top + 1e-9; v += st) { const y = t + h - v / top * h; s += `<path d="M${l} ${y}H${W - r}" stroke="var(--line)" stroke-width="1"/><text x="${l - 6}" y="${y + 4}" text-anchor="end">${fmt(v)}</text>`; }
    const every = Math.ceil(ms.length / (w / 40));
    data.forEach((d, i) => {
      const x = l + bw * i + (bw - B) / 2; let y = t + h; const tops = d.map((v, j) => v > 0 ? j : -1), lastJ = Math.max(...tops);
      d.forEach((v, j) => { if (v <= 0) return; const hh = v / top * h, dh = Math.max(1, hh - (j === lastJ ? 0 : 2)), R = j === lastJ ? Math.min(4, dh, B / 2) : 0; y -= hh; const y0 = y + hh - dh; s += `<path fill="var(--s${j})" stroke="none" d="M${x} ${y0 + dh}V${y0 + R}q0 ${-R} ${R} ${-R}H${x + B - R}q${R} 0 ${R} ${R}V${y0 + dh}z"/>`; });
      if ((ms.length - 1 - i) % every === 0) s += `<text x="${x + B / 2}" y="${H - 6}" text-anchor="middle">${yearly ? ms[i] : MON[+ms[i].slice(5) - 1].slice(0, 3)}</text>`;
      hits.push([x + B / 2, `${yearly ? ms[i] : monthName(ms[i])}: ${eur(d.reduce((a, x) => a + x, 0))} (${d.map((v, j) => v > 0 ? `${L.GROUPS[j]} ${fmt(v, 0)}` : '').filter(Boolean).join(', ') || 'keine Kosten'})`]);
    });
  } else {
    const dg = id === 'cons' ? 1 : 3, pts = (id === 'cons' ? Object.values(L.consumption(es)).filter(c => c.tank === 1).map(c => [c.d, c.per100]) : es.filter(e => e.k === 'fuel' && e.ppl && (e.tank || 1) === 1).map(e => [e.d, e.ppl])).filter(p => p[0] >= from && p[0] <= to).sort((a, b) => a[0] < b[0] ? -1 : 1);
    if (pts.length < 2) return;
    const T = pts.map(p => +new Date(p[0])), lo0 = Math.min(...pts.map(p => p[1])), hi0 = Math.max(...pts.map(p => p[1])), st = nice((hi0 - lo0) || hi0 * .1), lo = Math.max(0, Math.floor(lo0 / st) * st), hi = Math.max(lo + st, Math.ceil(hi0 / st) * st);
    const X = i => l + (T.at(-1) > T[0] ? (T[i] - T[0]) / (T.at(-1) - T[0]) : .5) * w, Y = v => t + h - (v - lo) / (hi - lo) * h;
    for (let v = lo; v <= hi + 1e-9; v += st) s += `<path d="M${l} ${Y(v)}H${W - r}" stroke="var(--line)" stroke-width="1"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmt(v, id === 'cons' ? 1 : 2)}</text>`;
    s += `<path d="M${pts.map((p, i) => `${X(i)} ${Y(p[1])}`).join('L')}" stroke="var(--s0)" stroke-width="2"/>` + (pts.length < 40 ? pts : [pts.at(-1)]).map(p => `<circle cx="${X(pts.indexOf(p))}" cy="${Y(p[1])}" r="4" fill="var(--s0)" stroke="var(--bg)" stroke-width="2"/>`).join('');
    s += `<text x="${l}" y="${H - 6}">${dt(pts[0][0])}</text><text x="${W - r}" y="${H - 6}" text-anchor="end">${dt(pts.at(-1)[0])}</text>`;
    hits = pts.map((p, i) => [X(i), `${dt(p[0])}: ${fmt(p[1], dg)} ${id === 'cons' ? unit() + '/100 km' : '€'}`]);
  }
  el.innerHTML = `<svg role="img" aria-label="${esc(hits.at(-1)[1])}">${s}<path class="cur" stroke="var(--ink)" stroke-width="1" stroke-dasharray="3 3"/></svg>`;
  const show = i => { tip.textContent = hits[i][1]; }; show(hits.length - 1);
  el.onpointermove = el.onpointerdown = e => { const x = e.clientX - el.getBoundingClientRect().left; let k = 0; hits.forEach((p, i) => { if (Math.abs(p[0] - x) < Math.abs(hits[k][0] - x)) k = i; }); el.querySelector('.cur').setAttribute('d', `M${hits[k][0]} ${t}V${t + h}`); show(k); };
}

// ---------- Formulare ----------
const opt = (list, v) => list.map(o => { const [k, n] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(k)}"${String(k) === String(v ?? '') ? ' selected' : ''}>${esc(n)}</option>`; }).join('');
const catList = v => [...new Set([...L.CATS, ...Object.values(S.entries).filter(e => e.k === 'cost').map(e => e.cat), ...Object.values(S.fixed).map(f => f.cat), v].filter(Boolean))];
const F = {
  fuel: { t: 'entries', title: 'Tanken', files: 'Rechnung oder Kassenbon', fields: r => [['d', 'Datum und Uhrzeit', 'dt'], ['odo', 'Kilometerstand', 'int', { half: 1, hint: !r.id && r.odo ? `aus dem Auto, ${dt(V().live.odoAt).slice(0, 6)} ${tm(V().live.odoAt)}` : odoNow() ? `zuletzt ${fmt(odoNow())}` : 'vom Tacho' }], ['l', `Menge in ${unit(r.tank)}`, 'dec', { half: 1, dg: 3, req: 1, hint: 'von der Zapfsäule' }], ['ppl', `Preis je ${unit(r.tank)}`, 'dec', { half: 1, dg: 3, hint: 'zwei Werte genügen' }], ['total', 'Gesamtpreis in €', 'money', { half: 1, hint: 'der dritte wird berechnet' }], ['full', 'Vollgetankt', 'chk'], ['missed', 'Davor eine Tankung nicht eingetragen', 'chk'], ...(V().fuel2 ? [['tank', 'Tank', 'sel', { o: [[1, V().fuel], [2, V().fuel2]] }]] : []), ['ft', 'Kraftstoff', 'sel', { half: 1, o: ['', ...L.FUELS.filter(f => f !== L.ADBLUE || isAd(2) || r.ft === f)] }], ['station', 'Tankstelle', 'text', { half: 1, list: [...new Set(E().map(e => e.station).filter(Boolean))].slice(0, 60) }], ['note', 'Notiz', 'area']] },
  wash: { t: 'entries', title: 'Autowäsche', files: 'Beleg', fields: () => [['d', 'Datum und Uhrzeit', 'dt'], ['amount', 'Betrag in €', 'money', { half: 1, req: 1 }], ['title', 'Art der Wäsche', 'text', { half: 1, list: ['Waschstraße', 'SB-Wäsche', 'Handwäsche', 'Innenreinigung'] }], ['odo', 'Kilometerstand', 'int', { opt: 1 }], ['note', 'Notiz', 'area']] },
  cost: { t: 'entries', title: 'Kosten', files: 'Rechnung', fields: r => [['d', 'Datum und Uhrzeit', 'dt'], ['title', 'Wofür?', 'text', { ph: 'z. B. Ölwechsel' }], ['amount', 'Betrag in €', 'money', { half: 1, req: 1 }], ['cat', 'Kategorie', 'sel', { half: 1, o: catList(r.cat) }], ['ncat', 'Eigene Kategorie', 'text', { opt: 1 }], ['odo', 'Kilometerstand', 'int', { opt: 1 }], ['income', 'Das ist eine Einnahme (z. B. Rückerstattung)', 'chk'], ['note', 'Notiz', 'area']] },
  trip: { t: 'entries', title: 'Fahrt', files: 'Beleg', fields: () => [['purpose', 'Art der Fahrt', 'sel', { o: Object.entries(L.PURPOSE) }], ['d', 'Beginn', 'dt', { half: 1 }], ['end', 'Ende', 'dt', { half: 1 }], ['odo0', 'km-Stand Beginn', 'int', { half: 1 }], ['odo1', 'km-Stand Ende', 'int', { half: 1 }], ['km', 'Strecke in km', 'dec', { dg: 1, hint: 'wird aus den km-Ständen berechnet; beides leer lassen, wenn die Fahrt gerade erst beginnt' }], ['from', 'Von', 'text', { half: 1, list: places() }], ['to', 'Nach', 'text', { half: 1, list: places() }], ['title', 'Zweck oder besuchter Kunde', 'text'], ['note', 'Notiz', 'area']] },
  fixed: { t: 'fixed', title: 'Fixkosten', files: 'Vertrag oder Rechnung', fields: r => [['title', 'Bezeichnung', 'text', { req: 1, ph: 'z. B. Versicherung' }], ['amount', 'Betrag in €', 'money', { half: 1, req: 1 }], ['every', 'Zahlung', 'sel', { half: 1, o: Object.entries(EVERY) }], ['cat', 'Kategorie', 'sel', { o: catList(r.cat).filter(c => c !== WASH && c !== 'Kaufpreis') }], ['start', 'Erste Zahlung', 'date', { half: 1, req: 1 }], ['end', 'Letzte Zahlung', 'date', { half: 1, opt: 1 }], ...(r.id ? [['change', 'Neuer Betrag gilt ab', 'date', { hint: 'nur bei einer Preisänderung ausfüllen; frühere Monate behalten den alten Betrag' }]] : []), ['note', 'Notiz', 'area']] },
  rem: { t: 'reminders', title: 'Erinnerung', fields: () => [['title', 'Woran erinnern?', 'text', { req: 1, ph: 'z. B. Pickerl' }], ['date', 'Fällig am', 'date', { half: 1 }], ['odo', 'oder bei km-Stand', 'int', { half: 1, hint: '' }], ['repM', 'Wiederholen nach Monaten', 'int', { half: 1, opt: 1 }], ['repKm', 'Wiederholen nach km', 'int', { half: 1, opt: 1 }], ['lead', 'Tage vorher anzeigen', 'int', { half: 1 }], ['leadKm', 'km vorher anzeigen', 'int', { half: 1 }], ['note', 'Notiz', 'area']] },
  doc: { t: 'docs', title: 'Dokument', files: 'Datei oder Foto', fields: () => [['title', 'Bezeichnung', 'text', { req: 1, ph: 'z. B. Zulassungsschein' }], ['cat', 'Art', 'sel', { half: 1, o: ['Zulassung', 'Versicherung', 'Prüfgutachten', 'Kaufvertrag', 'Leasing & Kredit', 'Garantie', 'Service', 'Sonstiges'] }], ['until', 'Gültig bis', 'date', { half: 1, opt: 1 }], ['note', 'Notiz', 'area']] },
  vehicle: { t: 'vehicles', title: 'Fahrzeug', fields: r => [['name', 'Name', 'text', { req: 1, half: 1, ph: 'z. B. Golf' }], ['plate', 'Kennzeichen', 'text', { half: 1 }], ['fuel', 'Kraftstoff', 'sel', { half: 1, o: L.FUELS.filter(f => f !== L.ADBLUE) }], ['fuel2', 'Zweiter Tank', 'sel', { half: 1, o: [['', 'keiner'], ...L.FUELS] }], ['odo', 'Kilometerstand', 'int', { half: 1, hint: 'beim Anlegen' }], ['tankSize', 'Tank- oder Akkugröße', 'dec', { half: 1, dg: 1, hint: 'in Litern, bei Strom in kWh' }], ['tankSize2', 'Größe zweiter Tank', 'dec', { half: 1, dg: 1, hint: 'z. B. AdBlue, in Litern' }], ['make', 'Marke', 'text', { half: 1 }], ['model', 'Modell', 'text', { half: 1 }], ['year', 'Baujahr', 'year', { half: 1 }], ['vin', 'Fahrgestellnummer', 'text', { half: 1 }], ['note', 'Notiz', 'area'],
    ...(role.admin ? [['users', 'Zugriff', 'users']] : []),
    ['odoEntity', 'Kilometerstand aus dem Auto', 'sel', { o: [['', 'keiner'], ...keep(odoSensors(), r.odoEntity)], hint: odoSensors().length ? 'Sensor deiner Auto-Integration' : 'Richte zuerst die Integration deines Autos ein, z. B. Škoda oder Stellantis' }], ['fuelEntity', 'Tank- oder Akkustand aus dem Auto', 'sel', { o: [['', 'keiner'], ...keep(levelSensors(), r.fuelEntity)], hint: 'braucht die Größe, um Liter oder kWh anzuzeigen' }], ['rangeEntity', 'Reichweite aus dem Auto', 'sel', { o: [['', 'keine'], ...keep(rangeSensors(), r.rangeEntity)], hint: 'ohne Auswahl wird sie aus deinem Verbrauch gerechnet' }],
    ['chargeEntity', 'Laden zu Hause eintragen', 'sel', { o: [['', 'aus'], ...keep(meters(), r.chargeEntity)], hint: 'Energiezähler deiner Wallbox in kWh; nur für Fahrzeuge mit Strom' }], ['chargePrice', 'Strompreis zu Hause in € je kWh', 'dec', { dg: 4, hint: 'z. B. 0,25; gilt für neue Ladungen und für alte ohne Preis' }],
    ['autoEntity', 'Fahrten automatisch erkennen, wenn verbunden', 'sel', { o: [['', 'aus'], ...keep(links(), r.autoEntity)], hint: 'Sensor „Bluetooth-Verbindung“ oder „Android Auto“ aus der Home-Assistant-App' }], ['autoDevice', 'Bluetooth-Name des Autos', 'text', { half: 1, list: btNames(), hint: 'nur bei Bluetooth' }], ['autoTracker', 'Standort von', 'sel', { half: 1, o: [['', 'keiner'], ...keep(trackers(), r.autoTracker)], hint: 'für Strecke und Karte' }]] },
};
const places = () => [...new Set(E().filter(e => e.k === 'trip').flatMap(e => [e.from, e.to]).filter(Boolean))].slice(0, 80);
const named = s => [s.entity_id, s.attributes.friendly_name || s.entity_id];
const states = () => Object.values(host.hass.states);
const byName = (a, b) => a[1].localeCompare(b[1]);
const keep = (list, id) => !id || list.some(x => x[0] === id) ? list : [...list, [id, id]]; // gerade nicht verfügbare Auswahl behalten
const links = () => states().filter(s => s.attributes.connected_paired_devices || /^(binary_sensor|sensor|input_boolean)\..*(bluetooth_connection|android_auto|auto_verbunden)/.test(s.entity_id)).map(named).sort(byName);
const fromCar = (s, re) => { const reg = host.hass.entities?.[s.entity_id]; return s.entity_id.startsWith('sensor.') && reg?.platform !== 'fahrtenbuch' && re.test([s.entity_id, s.attributes.friendly_name, reg?.translation_key].join(' ')); };
const inKm = s => ['km', 'mi'].includes(s.attributes.unit_of_measurement);
const isOdo = s => inKm(s) && fromCar(s, /mileage|odometer|kilometerstand|kilometerz|laufleistung/i) && !fromCar(s, /maintenance|wartung|inspe[ck]tion/i);
const odoSensors = () => states().filter(isOdo).map(named).sort(byName);
const rangeSensors = () => states().filter(s => inKm(s) && fromCar(s, /autonomy|range|reichweite/i)).map(named).sort(byName);
// Akkus gibt es in Home Assistant viele. Angeboten werden die von Geräten mit Kilometerstand, sonst nur eindeutig benannte.
const levelSensors = () => {
  const all = states(), device = s => host.hass.entities?.[s.entity_id]?.device_id, cars = new Set(all.filter(isOdo).map(device).filter(Boolean));
  const battery = s => s.attributes.device_class === 'battery' && fromCar(s, /./) && !fromCar(s, /service|12_?v|starter/i) && (cars.has(device(s)) || fromCar(s, /state_of_charge|(^|[_ ])soc([_ ]|$)|ladezustand|akkustand|ladestand/i));
  return all.filter(s => s.attributes.unit_of_measurement === '%' && (fromCar(s, /fuel|kraftstoff|tankf|tank_level/i) || battery(s))).map(named).sort(byName);
};
// Energiezähler, Wallboxen zuerst. Viele heißen nur „Total Energy“, daher zählen auch die Nachbarsensoren am selben Gerät.
const meters = () => {
  const all = states(), device = s => host.hass.entities?.[s.entity_id]?.device_id, box = s => fromCar(s, /wallbox|charger|evse|ladestation|charging_power|charge_current|connector|ladeleistung|go_?e_?charger|easee|zaptec|keba/i) && !/battery|akku/i.test(s.entity_id);
  const boxes = new Set(all.filter(box).map(device).filter(Boolean)), first = s => box(s) || boxes.has(device(s));
  const list = all.filter(s => s.attributes.device_class === 'energy' && ['kWh', 'Wh', 'MWh'].includes(s.attributes.unit_of_measurement) && /^total/.test(s.attributes.state_class) && fromCar(s, /./));
  return [...list.filter(first).map(named).sort(byName), ...list.filter(s => !first(s)).map(named).sort(byName)];
};
const trackers = () => states().filter(s => s.entity_id.startsWith('device_tracker.') && s.attributes.source_type === 'gps').map(named).sort(byName);
const btNames = () => [...new Set(states().flatMap(s => [].concat(s.attributes.paired_devices || [], s.attributes.connected_paired_devices || [])).map(x => /\((.+)\)/.exec(x)?.[1] || String(x)))].filter(x => x && x !== '[]').slice(0, 40);
const kindOf = (t, r) => t === 'entries' ? r.k === 'cost' && r.cat === WASH ? 'wash' : r.k : { fixed: 'fixed', reminders: 'rem', docs: 'doc', vehicles: 'vehicle' }[t];
const shown = (v, ty, o) => v == null || v === '' ? '' : ty === 'dec' ? v.toLocaleString('de-DE', { maximumFractionDigits: o.dg ?? 2, useGrouping: false }) : ty === 'money' ? fmt(v, 2).replace(/\./g, '') : ty === 'int' ? String(v).replace('.', ',') : v;

function openForm(kind, rec, keep) {
  const f = F[kind], isNew = !rec.id;
  form = keep || { kind, rec, files: (rec.files || []).slice(), added: [], removed: [], touched: [], order: [], vals: null, warned: false };
  const fs = f.fields(rec);
  $('#sheet').innerHTML = `<div class="sh"><h2>${isNew ? f.title : f.title + ' bearbeiten'}</h2><button class="x" data-a="close" aria-label="Schließen">${icon('x')}</button></div><div class="sb">${kind === 'trip' && rec.track ? '<div id="map" class="map" role="region" aria-label="Karte mit der gefahrenen Strecke"></div><p class="note leg"><span><i style="background:var(--go)"></i>Start</span><span><i style="background:var(--stop)"></i>Ziel</span></p>' : ''}<form id="form" novalidate>
    ${fs.map(([n, l, ty, o = {}]) => { const v = shown(rec[n], ty, o), i = `id="f-${n}" name="${n}"`, h = o.hint ?? (o.opt ? 'optional' : null), cl = o.half ? ' class="half"' : '';
      if (ty === 'chk') return `<label class="chk"><input type="checkbox" ${i} ${rec[n] ? 'checked' : ''}>${l}</label>`;
      if (ty === 'users') return accessField(rec);
      const c = ty === 'sel' ? `<select ${i}>${opt(o.o, rec[n])}</select>` : ty === 'area' ? `<textarea ${i} rows="2">${esc(v)}</textarea>` : `<input ${i} value="${esc(v)}" ${ty === 'dt' ? 'type="datetime-local"' : ty === 'date' ? 'type="date"' : ['int', 'dec', 'money', 'year'].includes(ty) ? `type="text" inputmode="${ty === 'year' ? 'numeric' : 'decimal'}" autocomplete="off"` : `type="text"`} ${o.ph ? `placeholder="${esc(o.ph)}"` : ''} ${o.list ? `list="l-${n}"` : ''}>${o.list ? `<datalist id="l-${n}">${o.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`;
      return `<label${cl}>${l}${h != null ? `<small>${esc(h) || '&nbsp;'}</small>` : ''}${c}</label>`; }).join('')}
    ${f.files ? `<div><span style="font-weight:500;font-size:15px">${f.files}</span><div id="files" class="files"></div><label class="btn alt pick" style="margin-top:8px">${icon('clip')}Foto oder PDF anhängen<input id="up" type="file" accept="image/*,application/pdf" multiple></label></div>` : ''}
    <p id="ferr" class="err" role="alert" hidden></p>
    <div class="save"><button class="btn" type="submit">Speichern</button>${kind === 'rem' && !isNew && !rec.done ? '<button class="btn alt" type="button" data-a="done">Erledigt</button>' : ''}${isNew || (kind === 'vehicle' && !role.admin) ? '' : '<button class="btn bad" type="button" data-a="del">Löschen</button>'}</div>
    ${kind === 'rem' && !isNew && rec.date ? '<button class="link" type="button" data-a="ics">In den Handy-Kalender übernehmen</button>' : ''}</form></div>`;
  if (form.vals) for (const [k, v] of Object.entries(form.vals)) { const el = $('#f-' + k); if (el) el.type === 'checkbox' ? el.checked = v : el.value = v; }
  drawFiles();
  if (!$('#sheet').open) $('#sheet').showModal();
  $('#sheet').scrollTop = 0;
  if ($('#map')) drawMap($('#map'), L.track(rec.track), rec.open);
}

// ---------- Karte ----------
let leaflet;
const loadLeaflet = () => leaflet ||= new Promise((ok, bad) => {
  const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'leaflet.css';
  const s = document.createElement('script'); s.src = 'leaflet.js'; s.onload = () => ok(window.L); s.onerror = () => { leaflet = null; bad(new Error('Die Karte konnte nicht geladen werden.')); };
  document.head.append(c, s);
});
async function drawMap(el, pts, open) {
  try {
    // Kartenbilder kommen über Home Assistant selbst, der Browser fragt keinen fremden Dienst
    const [G, { token }] = await Promise.all([loadLeaflet(), ws({ type: 'map_tiles/access_token' })]);
    if (!el.isConnected || !pts.length) return;
    const map = G.map(el, { attributionControl: true }), css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
    map.attributionControl.setPrefix(false);
    G.tileLayer(`/api/map_tiles/raster/{z}/{x}/{y}.png?token=${encodeURIComponent(token)}`, { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(map);
    G.polyline(pts, { color: '#fff', weight: 8, opacity: .9 }).addTo(map); G.polyline(pts, { color: '#1c5fb8', weight: 4 }).addTo(map);
    const dot = (p, c, t) => G.circleMarker(p, { radius: 8, color: '#fff', weight: 3, fillColor: c, fillOpacity: 1 }).bindTooltip(t).addTo(map);
    dot(pts[0], col('--go'), 'Start'); if (pts.length > 1) dot(pts.at(-1), col('--stop'), open ? 'Letzter Standort' : 'Ziel');
    map.fitBounds(G.latLngBounds(pts), { padding: [24, 24], maxZoom: 16 });
  } catch (e) { if (el.isConnected) { el.className = 'note'; el.textContent = say(e); } }
}
const accessField = rec => {
  const own = Array.isArray(rec.users), some = people.filter(p => !p.admin), admins = people.filter(p => p.admin);
  return `<fieldset><legend>Zugriff</legend><label>Wer darf dieses Fahrzeug sehen und bearbeiten?<select id="f-access" name="access">${opt([['', role.adminOnly ? 'Nur Administratoren' : 'Alle Benutzer'], ['some', 'Ausgewählte Benutzer']], own ? 'some' : '')}</select></label>
    <div id="f-people"${own ? '' : ' hidden'}>${some.length ? some.map(p => `<label class="chk"><input type="checkbox" id="f-u_${esc(p.id)}" name="u_${esc(p.id)}" ${own && rec.users.includes(p.id) ? 'checked' : ''}>${esc(p.name)}</label>`).join('') : '<p class="note">Außer Administratoren gibt es noch keine Benutzer. Lege sie in Home Assistant unter Einstellungen, Personen an.</p>'}</div>
    <p class="note">Administratoren haben immer Zugriff${admins.length ? ': ' + esc(admins.map(p => p.name).join(', ')) : ''}.</p>
    <label class="chk"><input type="checkbox" id="f-noSensors" name="noSensors" ${rec.noSensors ? 'checked' : ''}>Keine Sensoren für dieses Fahrzeug anlegen</label><p class="note">Sensoren wie Kilometerstand und Kosten können in Home Assistant alle Benutzer sehen, auch ohne Zugriff auf das Fahrzeug.</p></fieldset>`;
};
const vals = () => Object.fromEntries([...$('#form').elements].filter(e => e.name).map(e => [e.name, e.type === 'checkbox' ? e.checked : e.value]));
const blank = kind => {
  const d = L.stamp(), odo = odoNow() || null;
  return { fuel: { k: 'fuel', v: cur, d, full: true, tank: 1, ft: V()?.fuel, odo: V()?.odoEntity && V().live?.odo ? Math.round(V().live.odo) : null }, wash: { k: 'cost', v: cur, d, cat: WASH }, cost: { k: 'cost', v: cur, d, cat: 'Service' }, buy: { k: 'cost', v: cur, d, title: 'Kaufpreis', cat: 'Kaufpreis' }, trip: { k: 'trip', v: cur, d, purpose: pref.get('purpose') || 'private', odo0: odo }, fixed: { v: cur, every: 1, cat: 'Versicherung', start: L.today().slice(0, 8) + '01' }, rem: { v: cur, lead: 14, leadKm: 500 }, doc: { v: cur, cat: 'Zulassung' }, vehicle: { fuel: 'Super 95' } }[kind];
};
const showErr = m => { const e = $('#ferr'); if (!e) return toast(m); e.textContent = m; e.hidden = !m; if (m) e.scrollIntoView({ block: 'nearest' }); };

async function submit() {
  const { kind, rec } = form, f = F[kind], raw = vals(), out = { ...rec };
  for (const [n, l, ty, o = {}] of f.fields(rec)) {
    if (ty === 'users') { if (people.length) out.users = raw.access ? people.filter(p => raw['u_' + p.id]).map(p => p.id) : null; out.noSensors = raw.noSensors; continue; }
    let v = raw[n];
    if (['int', 'dec', 'money', 'year'].includes(ty)) { v = num(v, ty === 'year' ? 'dec' : ty); if (Number.isNaN(v) || v < 0) return showErr(`Bitte bei „${l}“ eine Zahl eingeben.`); }
    else if (typeof v === 'string') v = v.trim() || null;
    if (o.req && (v == null || v === '')) return showErr(`Bitte „${l}“ ausfüllen.`);
    out[n] = v;
  }
  out.files = form.files;
  if (!rec.id && f.t === 'entries' && !form.touched.includes('d')) out.d = L.stamp();
  if (f.t === 'entries' && !out.d) return showErr('Bitte ein Datum angeben.');
  if (kind === 'fuel') { out.tank = +(out.tank || 1); if (isAd(2)) { if (out.ft === L.ADBLUE) out.tank = 2; else if (out.tank === 2) out.ft = L.ADBLUE; } if (out.total == null && out.ppl != null) out.total = Math.round(out.ppl * out.l * 100) / 100; if (out.ppl == null && out.total != null) out.ppl = Math.round(out.total / out.l * 1000) / 1000; if (!out.l) return showErr('Die Menge muss größer als null sein.'); }
  if (kind === 'wash') out.title ||= WASH;
  if (kind === 'cost') { if (out.ncat) out.cat = out.ncat; delete out.ncat; out.title ||= out.cat; }
  if (kind === 'trip') {
    if (out.odo0 != null && out.odo1 != null) { if (out.odo1 < out.odo0) return showErr('Der km-Stand am Ende ist kleiner als am Beginn.'); out.km = Math.round((out.odo1 - out.odo0) * 10) / 10; }
    if (out.end && out.end < out.d) return showErr('Das Ende liegt vor dem Beginn.');
    out.open = out.km == null; if (out.open) out.end = null; else if (!out.end) out.end = rec.open ? L.stamp() : out.d;
    if (!out.open) for (const k of ['auto', 'autoKm', 'autoPos']) delete out[k];
    pref.set('purpose', out.purpose);
  }
  if (kind === 'fixed') { out.every = +out.every; if (out.end && out.end < out.start) return showErr('Die letzte Zahlung liegt vor der ersten.'); }
  if (kind === 'rem') { if (!out.date && !out.odo) return showErr('Bitte ein Datum oder einen km-Stand angeben.'); out.done = false; }
  if (kind === 'vehicle') { if (!rec.id) out.since = L.today(); out.live = S.vehicles[rec.id]?.live; }
  if (kind === 'vehicle' && out.autoEntity && !out.autoDevice && host.hass.states[out.autoEntity]?.attributes.connected_paired_devices) return showErr('Bitte den Bluetooth-Namen des Autos angeben, sonst zählt jedes verbundene Gerät.');
  if (kind === 'fuel' && !form.big) {
    const size = out.tank === 2 ? V().tankSize2 : V().tankSize;
    if (size && out.l > size * (unit(out.tank) === 'kWh' ? 1.3 : 1.1)) { form.big = true; return showErr(`In den ${unit(out.tank) === 'kWh' ? 'Akku' : 'Tank'} passen laut Fahrzeug nur ${fmt(size, 1, 0)} ${unit(out.tank)}. Stimmt die Menge? Zum Übernehmen noch einmal speichern.`); }
  }
  if (['fuel', 'wash', 'cost'].includes(kind) && out.odo && !form.warned) {
    const pts = L.odoPoints(E().filter(e => e.id !== rec.id), { ...V(), live: null }), lo = Math.max(0, ...pts.filter(p => p.d < out.d).map(p => p.odo)), hi = Math.min(Infinity, ...pts.filter(p => p.d > out.d).map(p => p.odo));
    if (out.odo < lo || out.odo > hi) { form.warned = true; return showErr(out.odo < lo ? `Vor diesem Datum steht schon ${fmt(lo)} km im Buch. Stimmt der km-Stand? Zum Übernehmen noch einmal speichern.` : `Danach stehen erst ${fmt(hi)} km im Buch. Stimmt der km-Stand? Zum Übernehmen noch einmal speichern.`); }
  }
  const btn = $('#form [type=submit]'); btn.disabled = true;
  try {
    const id = rec.id || uid(); delete out.id;
    const change = out.change; delete out.change;
    if (kind === 'fixed' && rec.id && change && out.amount !== rec.amount) {
      if (change <= rec.start) { btn.disabled = false; return showErr('Der neue Betrag muss nach der ersten Zahlung beginnen.'); }
      // nächste reguläre Zahlung ab dem Stichtag, damit der Rhythmus erhalten bleibt
      let s = rec.start, i = 0; while (s < change && i < 1200) s = L.addMonths(rec.start, ++i * (rec.every || 1));
      await put('fixed', uid(), { ...out, start: s, files: [] }); await put('fixed', id, { ...rec, end: L.addDays(s, -1) });
    } else await putAny(f.t, id, out);
    if (kind === 'vehicle') { cur = id; pref.set('vehicle', id); }
    const gone = form.removed; form = null; $('#sheet').close(); render();
    toast(out.open ? 'Fahrt gestartet' : 'Gespeichert');
  } catch (e) { btn.disabled = false; showErr(say(e)); }
}
async function closeForm() {
  const f = form; form = null; $('#sheet').close();
  }
async function remove() {
  const { kind, rec } = form, t = F[kind].t;
  if (kind === 'vehicle') {
    if (!await ask('Fahrzeug löschen?', `„${rec.name}“ wird mit allen Einträgen, Fixkosten, Erinnerungen und Dokumenten gelöscht. Das lässt sich nicht rückgängig machen.`, 'Alles löschen', true)) return;
    try {
      await putEntries(Object.fromEntries(Object.values(S.entries).filter(e => e.v === rec.id).map(e => [e.id, null])));
      for (const k of ['fixed', 'reminders', 'docs']) for (const r of Object.values(S[k])) if (r.v === rec.id) await drop(k, r.id);
      await drop('vehicles', rec.id); 
      form = null; $('#sheet').close(); cur = null; view = 'uebersicht'; render(); toast('Fahrzeug gelöscht');
    } catch (e) { showErr(say(e)); }
    return;
  }
  try { await putAny(t, rec.id, null); } catch (e) { return showErr(say(e)); }
  const added = form.added; form = null; $('#sheet').close();
  // Belege ohne Eintrag räumt Home Assistant erst nach einer Woche weg
    toast('Gelöscht', async () => { try { await putAny(t, rec.id, rec); toast('Wiederhergestellt'); } catch (e) { toast(say(e)); } });
}

// ---------- Belege ----------
function drawFiles() {
  const el = $('#files'); if (!el) return;
  el.innerHTML = form.files.map((f, i) => `<div class="file">${f.type?.startsWith('image/') ? `<img data-f="${esc(f.id)}" data-n="${esc(f.name)}" alt="">` : '<span class="pdf">PDF</span>'}<button type="button" data-a="openf" data-i="${i}">${esc(f.name)}</button><button type="button" class="x" data-a="unfile" data-i="${i}" aria-label="${esc(f.name)} entfernen">${icon('x')}</button></div>`).join('');
  images(el);
}
async function shrink(file) {
  if (file.type === 'application/pdf' || (/^image\/(jpeg|png|webp|gif)$/.test(file.type) && file.size < 600000)) return file;
  if (!file.type.startsWith('image/')) throw { code: 'unsupported_type' };
  let b; try { b = await createImageBitmap(file); } catch { throw new Error(`„${file.name}“ kann hier nicht gelesen werden. Bitte als JPG oder PDF anhängen.`); }
  const k = Math.min(1, 2200 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', .82));
}
async function addFiles(input) {
  const list = [...input.files], my = form, lab = input.parentElement; input.value = '';
  showErr(''); lab.style.opacity = .5; input.disabled = true; const sb = $('#form [type=submit]'); sb.disabled = true; sb.textContent = 'Beleg wird hochgeladen …';
  for (const f of list) try {
    const b = await shrink(f), a = await assets.upload(b, { type: b.type });
    const rec = { id: a.id, name: b === f ? f.name : f.name.replace(/\.\w+$/, '') + '.jpg', type: b.type, size: a.sizeBytes };
    if (form !== my) continue;
    my.files.push(rec); my.added.push(a.id); drawFiles();
  } catch (e) { if (form === my) showErr(say(e)); }
  if (form === my) { lab.style.opacity = ''; input.disabled = false; sb.disabled = false; sb.textContent = 'Speichern'; }
}
let shownFile = null;
function openFile(f) {
  shownFile = f; const d = $('#ask'), img = f.type?.startsWith('image/');
  d.onclick = null; d.onclose = null; d.oncancel = null;
  d.innerHTML = `<h2>${esc(f.name)}</h2><div class="view">${img ? `<img data-f="${esc(f.id)}" data-n="${esc(f.name)}" alt="${esc(f.name)}">` : '<p>PDF-Dokument</p>'}</div><div class="btns">${img ? '' : `<a class="btn" style="text-decoration:none" data-f="${esc(f.id)}" data-n="${esc(f.name)}" target="_blank" rel="noopener">Öffnen</a>`}<button class="btn alt" data-a="savefile">Herunterladen</button><button class="btn alt" data-a="closeask">Schließen</button></div>`;
  images(d); d.showModal();
}

// ---------- Export und Import ----------
const fname = s => String(s || 'Fahrzeug').replace(/[^\wäöüÄÖÜß-]+/g, '-');
const enc = s => new TextEncoder().encode(s);
async function save(filename, text) { const r = await (await call('temp/' + encodeURIComponent(filename), { method: 'POST', body: text })).json(); download(await sign(r.path)); toast('Download gestartet'); }
const mark = () => role.admin && put('settings', 'main', { ...S.settings.main, lastBackup: L.today() });
async function zipAll() { download(await sign(`${API}export/Fahrtenbuch-Backup-${L.today()}.zip`)); toast('Download gestartet'); await mark(); }

// Liest CSV, JSON oder ZIP und liefert {data, files}
function decode(name, bytes) {
  const sets = [], files = {}; let own = false;
  const take = (n, b) => {
    if (b[0] === 0x50 && b[1] === 0x4b) { const z = fflate.unzipSync(b); for (const [k, v] of Object.entries(z)) if (/\.(zip|json|csv)$/i.test(k)) take(k, v); else if (k.startsWith('belege/')) files[k.slice(7).split('_')[0]] = v; return; }
    const s = new TextDecoder().decode(b);
    if (L.isFuelio(s)) sets.push(L.fromFuelio(s));
    else if (/^\ufeff?\s*\{/.test(s)) { const j = JSON.parse(s); if (j.app !== 'fahrtenbuch') throw new Error('Diese JSON-Datei ist keine Sicherung dieser App.'); own = true; sets.push(j); }
  };
  take(name, bytes);
  if (!sets.length) throw new Error('Das ist weder eine Sicherung dieser App noch eine Fuelio-Datei.');
  const data = { vehicles: {}, entries: {}, fixed: {}, reminders: {}, docs: {}, skipped: 0 };
  for (const s of sets) { for (const t of ['vehicles', 'entries', 'fixed', 'reminders', 'docs']) if (s[t] && typeof s[t] === 'object') for (const [id, r] of Object.entries(s[t])) if (/^[\w.:~@+-]{1,120}$/.test(id) && r && typeof r === 'object') data[t][id] = r; data.skipped += s.skipped || 0; }
  for (const [id, e] of Object.entries(data.entries)) if (typeof e.d !== 'string' || !/^[\w.:~@+-]{1,80}$/.test(e.v || '')) { delete data.entries[id]; data.skipped++; }
  return { data, files, own };
}
async function importData({ data, files, own }) {
  guard();
  const c = k => Object.values(data.entries).filter(e => e.k === k).length, n = (x, one, many) => x ? `${x} ${x === 1 ? one : many}` : '';
  if (!own) for (const t of ['vehicles', 'entries', 'fixed', 'reminders']) for (const id of Object.keys(data[t])) if (S[t][id]) delete data[t][id];
  const parts = [n(Object.keys(data.vehicles).length, 'Fahrzeug', 'Fahrzeuge'), n(c('fuel'), 'Tankung', 'Tankungen'), n(c('cost'), 'Kosteneintrag', 'Kosteneinträge'), n(c('trip'), 'Fahrt', 'Fahrten'), n(Object.keys(data.fixed).length, 'Fixkosten-Posten', 'Fixkosten-Posten'), n(Object.keys(data.reminders).length, 'Erinnerung', 'Erinnerungen'), n(Object.keys(data.docs).length, 'Dokument', 'Dokumente')].filter(Boolean);
  if (!parts.length) return toast('Es gibt nichts Neues zu importieren.');
  if (!await ask('Importieren?', `${parts.join(', ')}.${data.skipped ? ` ${data.skipped} unvollständige Zeilen werden ausgelassen.` : ''} ${own ? 'Einträge, die es schon gibt, bekommen den Stand aus der Sicherung. Alles andere bleibt.' : 'Bereits importierte Einträge bleiben unverändert. Wiederkehrende Kosten aus Fuelio laufen ab der nächsten Fälligkeit als Fixkosten weiter.'}`, 'Importieren')) return;
  toast('Import läuft …');
  // Fehlende Belege aus ZIP oder Drive zurückholen
  const refs = ['entries', 'fixed', 'docs'].flatMap(t => Object.values(data[t]).flatMap(r => Array.isArray(r.files) ? r.files : r.files = [])); let lost = 0;
  if (refs.length) {
    const have = new Set(await assets.list());
    for (const f of refs) if (!have.has(f.id)) try {
      const b = files[f.id]; if (!b) throw 0;
      const a = await assets.upload(new Blob([b], { type: f.type }), { type: f.type }); f.id = a.id;
    } catch { lost++; f.missing = true; }
    for (const t of ['entries', 'fixed', 'docs']) for (const r of Object.values(data[t])) r.files = r.files.filter(f => !f.missing);
  }
  // Eine Sicherung darf die heutige Freigabe eines vorhandenen Fahrzeugs nicht ändern
  if (role.admin) for (const [id, r] of Object.entries(data.vehicles)) if (S.vehicles[id]) r.users = S.vehicles[id].users ?? null;
  await putMany('vehicles', data.vehicles);
  await putEntries(data.entries);
  for (const t of ['fixed', 'reminders', 'docs']) await putMany(t, data[t]);
  const first = Object.keys(data.vehicles)[0]; if (first && !V()) { cur = first; pref.set('vehicle', cur); }
  if ($('#sheet').open) $('#sheet').close();
  view = 'uebersicht'; location.hash = view; render(); toast(lost ? `Importiert. ${lost} Belege fehlen in der Sicherung.` : 'Import fertig');
}

// ---------- Google Drive ----------
async function driveSave() { toast('Sicherung wird hochgeladen …'); await ws({ type: 'fahrtenbuch/drive', action: 'save' }); await mark(); toast('Auf Google Drive gesichert'); }
async function driveList() {
  toast('Suche auf Google Drive …');
  const all = await ws({ type: 'fahrtenbuch/drive', action: 'list' }); $('#toast').hidden = true;
  $('#sheet').innerHTML = `<div class="sh"><h2>Aus Google Drive</h2><button class="x" data-a="close" aria-label="Schließen">${icon('x')}</button></div><div class="sb">${all.length ? `<ul class="list">${all.map(f => `<li><button class="row" data-a="driveget" data-id="${esc(f.id)}" data-n="${esc(f.name)}">${icon('doc')}<span><strong>${esc(f.name)}</strong><small>${f.modifiedTime ? dt(L.stamp(new Date(f.modifiedTime))) : ''}</small></span></button></li>`).join('')}</ul>` : '<p class="empty">Noch keine Sicherung gefunden. Angezeigt werden nur Dateien, die Home Assistant selbst dort abgelegt hat.</p>'}<p id="ferr" class="err" role="alert" hidden></p></div>`;
  $('#sheet').showModal();
}

// ---------- Spritrechner ----------
function calc() {
  const avg = V() && L.average(L.consumption(E()), 1), lp = E().filter(e => e.ppl && (e.tank || 1) === 1).sort(L.byDate).pop()?.ppl, u = unit();
  $('#sheet').innerHTML = `<div class="sh"><h2>Spritrechner</h2><button class="x" data-a="close" aria-label="Schließen">${icon('x')}</button></div><div class="sb"><form id="calc"><label class="half">Strecke in km<input id="c-km" inputmode="decimal" value="100"></label><label class="half">Personen<input id="c-n" inputmode="numeric" value="1"></label><label class="half">${u}/100 km<input id="c-l" inputmode="decimal" value="${shown(avg || 7, 'dec', { dg: 1 })}"></label><label class="half">Preis je ${u}<input id="c-p" inputmode="decimal" value="${shown(lp || 1.6, 'dec', { dg: 3 })}"></label><label class="chk"><input id="c-r" type="checkbox">Hin und zurück</label><div><p class="big" id="c-out"></p><p class="note" id="c-sub"></p></div></form></div>`;
  const go = () => { const g = (i, k) => num($(i).value, k) || 0, km = g('#c-km', 'int') * ($('#c-r').checked ? 2 : 1), l = km * g('#c-l') / 100, c = l * g('#c-p'), n = Math.max(1, Math.round(g('#c-n', 'int'))); $('#c-out').textContent = eur(c); $('#c-sub').textContent = `${fmt(l, 1)} ${u} für ${fmt(km)} km${n > 1 ? `, ${eur(c / n)} pro Person` : ''}`; };
  $('#calc').oninput = go; $('#calc').onsubmit = e => e.preventDefault(); go(); $('#sheet').showModal();
}

// ---------- Bedienung ----------
const menu = (title, body) => { $('#sheet').innerHTML = `<div class="sh"><h2>${title}</h2><button class="x" data-a="close" aria-label="Schließen">${icon('x')}</button></div><div class="sb"><ul class="list">${body}</ul></div>`; if (!$('#sheet').open) $('#sheet').showModal(); };
const A = {
  go: d => { location.hash = d.v; }, filter: d => { filter = d.k; limit = 80; render(); }, period: d => { period = d.k; render(); }, morerows: () => { limit += 150; render(); },
  add: () => menu('Eintragen', [['fuel', 'Tanken', 'fuel'], ['wash', 'Autowäsche', 'wash'], ['cost', 'Kosten', 'cost'], ['trip', 'Fahrt', 'trip'], ['fixed', 'Fixkosten', 'fixed'], ['rem', 'Erinnerung', 'rem'], ['doc', 'Dokument', 'doc']].map(([k, n, i]) => `<li><button class="row" data-a="new" data-k="${k}">${icon(i)}<strong>${n}</strong></button></li>`).join('')),
  vehicles: () => { if (!V()) return; menu('Fahrzeuge', Object.values(S.vehicles).map(v => `<li><button class="row" data-a="pick" data-id="${esc(v.id)}">${icon('wash')}<span><strong>${esc(v.name)}</strong><small>${esc(v.plate || '')}</small></span><span class="amt">${v.id === cur ? 'aktiv' : ''}</span></button></li>`).join('') + (!mayAdd() ? '' : `<li><button class="row" data-a="new" data-k="vehicle">${icon('x').replace('<svg', '<svg style="transform:rotate(45deg)"')}<strong>Weiteres Fahrzeug</strong></button></li>`)); },
  pick: d => { cur = d.id; pref.set('vehicle', cur); $('#sheet').close(); render(); },
  new: d => openForm(d.k === 'buy' ? 'cost' : d.k, blank(d.k)),
  edit: d => { const r = S[d.t][d.id]; if (r) openForm(kindOf(d.t, r), r); },
  endtrip: d => { const r = S.entries[d.id]; openForm('trip', { ...r, end: L.stamp(), km: r.autoKm ? Math.round(r.autoKm * 10) / 10 : null }); $('#f-odo1')?.focus(); },
  close: () => form ? closeForm() : $('#sheet').close(), closeask: () => $('#ask').close(), del: remove,
  done: async () => { const r = form.rec, n = L.remNext(r, odoNow()); await put('reminders', r.id, n); form = null; $('#sheet').close(); toast(n.done ? 'Erledigt' : `Erledigt, nächstes Mal ${[n.date && 'am ' + dt(n.date), n.odo && 'bei ' + fmt(n.odo) + ' km'].filter(Boolean).join(' oder ')}`, () => put('reminders', r.id, r)); },
  ics: () => save(`Erinnerung-${fname(form.rec.title)}.ics`, L.ics(form.rec, V().name)),
  undo: () => { const u = undo; $('#toast').hidden = true; undo = null; return u?.(); },
  open: d => openFile(S[d.t][d.id].files[d.i]), openf: d => openFile(form.files[d.i]),
  unfile: d => { const [f] = form.files.splice(d.i, 1); if (form.added.includes(f.id)) { form.added = form.added.filter(x => x !== f.id); } else form.removed.push(f.id); drawFiles(); },
  savefile: async () => download(await fileUrl(shownFile, 'save')),
  calc, zip: zipAll, drivesave: () => driveSave(), drivelist: driveList,
  report: d => save(`Jahresbericht-${fname(V().name)}-${d.y}.pdf`, L.report(V(), E(), ofV('fixed'), d.y, withBuy)),
  csv: () => save(`Kosten-${fname(V().name)}-${L.today()}.csv`, L.costTable(V(), E(), ofV('fixed'))), tripcsv: () => save(`Fahrten-${fname(V().name)}-${L.today()}.csv`, L.tripTable(V(), E())), fuelio: () => save(`Fuelio-${fname(V().name)}-${L.today()}.csv`, L.toFuelio(V(), E(), ofV('fixed'))),
  driveget: async d => importData(decode(d.n, new Uint8Array(await (await call('drive/' + d.id)).arrayBuffer()))),
  menu: () => host.toggleMenu(), testnotify: async () => { await ws({ type: 'fahrtenbuch/test_notify' }); toast('Probenachricht gesendet'); },
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
  const slowOne = ['zip', 'drivesave', 'drivelist', 'driveget', 'done', 'savefile', 'testnotify', 'report'].includes(b.dataset.a);
  if (slowOne) b.disabled = true;
  try { await A[b.dataset.a]?.(b.dataset); } catch (x) { const m = say(x); $('#ferr') && $('#sheet').open ? showErr(m) : $('#ask').open ? ($('#ask').close(), toast(m)) : toast(m); } finally { if (slowOne) b.disabled = false; }
});
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'form') submit(); });
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') { query = t.value; limit = 80; render(); return; }
  if (!form || !t.name) return;
  if (t.name === 'access') $('#f-people').hidden = !t.value;
  form.touched.push(t.name); form.warned = form.warned && t.name !== 'odo'; form.big = form.big && !['l', 'tank', 'ft'].includes(t.name);
  if (form.kind === 'fuel' && t.name === 'tank') $('#f-ft').value = (t.value === '2' ? V().fuel2 : V().fuel) || '';
  if (form.kind === 'fuel' && t.name === 'ft' && isAd(2)) $('#f-tank').value = t.value === L.ADBLUE ? '2' : '1';
  if (form.kind === 'fuel' && ['l', 'ppl', 'total'].includes(t.name)) {
    form.order = [...form.order.filter(x => x !== t.name), t.name];
    const g = n => num($('#f-' + n).value, n === 'total' ? 'money' : 'dec'), miss = ['l', 'ppl', 'total'].filter(n => !form.order.slice(-2).includes(n));
    const known = ['l', 'ppl', 'total'].filter(n => g(n) > 0), target = form.order.length > 1 ? miss[0] : known.length === 3 ? (t.name === 'total' ? 'ppl' : 'total') : known.length === 2 ? ['l', 'ppl', 'total'].find(n => !known.includes(n)) : null;
    if (target && target !== t.name) { const l = g('l'), p = g('ppl'), s = g('total'), v = target === 'total' ? l * p : target === 'ppl' ? s / l : s / p; if (isFinite(v) && v > 0) $('#f-' + target).value = target === 'total' ? v.toFixed(2).replace('.', ',') : v.toFixed(3).replace('.', ','); }
  }
  if (form.kind === 'trip' && /^odo/.test(t.name)) { const a = num($('#f-odo0').value, 'int'), b = num($('#f-odo1').value, 'int'); if (a != null && b >= a && b != null) $('#f-km').value = shown(b - a, 'dec', { dg: 1 }); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  try {
    if (t.id === 'up') await addFiles(t);
    if (t.id === 'imp' && t.files[0]) { const f = t.files[0], b = new Uint8Array(await f.arrayBuffer()); t.value = ''; await importData(decode(f.name, b)); }
    if (t.id === 'withbuy') { withBuy = t.checked; pref.set('withBuy', withBuy ? '1' : '0'); render(); }
    if (t.dataset.notify) { const s = new Set(S.settings.main?.notify); t.checked ? s.add(t.dataset.notify) : s.delete(t.dataset.notify); await put('settings', 'main', { ...S.settings.main, notify: [...s] }); }
    if (t.id === 'auto') await put('settings', 'main', { ...S.settings.main, auto: t.checked });
  } catch (x) { toast(say(x)); }
});
$('#sheet').addEventListener('cancel', e => { if (form) { e.preventDefault(); closeForm(); } });
const route = () => { const h = location.hash.slice(1); view = VIEWS[h] ? h : 'uebersicht'; render(); };
addEventListener('hashchange', route);

// ---------- Start ----------
let dark, narrow;
window.fahrtenbuchHass = h => { if (h && (h.themes?.darkMode !== dark || host.narrow !== narrow)) { dark = h.themes?.darkMode; narrow = host.narrow; if (ready) paint(); } };
route();
if (host?.hass) {
  connect().catch(e => { failure = say(e); render(); });
  ws({ type: 'fahrtenbuch/drive', action: 'status' }).then(v => { driveOn = v; if (ready) paint(); }, () => { });
} else { failure = 'Bitte das Fahrtenbuch über die Seitenleiste von Home Assistant öffnen.'; render(); }
}
