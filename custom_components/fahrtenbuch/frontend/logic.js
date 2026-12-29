// Reine Rechen- und Formatlogik ohne Oberfläche. Wird von app.js und den Tests genutzt.
const L = {};
{
const WASH = 'Wäsche';
L.WASH = WASH;
L.CATS = ['Service', 'Reparatur', 'Reifen', WASH, 'Parken', 'Maut & Vignette', 'Versicherung', 'Steuer', '§57a / TÜV', 'Strafe', 'Zubehör', 'Kredit & Leasing', 'Garage & Stellplatz', 'Kaufpreis', 'Sonstiges'];
L.GROUPS = ['Kraftstoff', 'Fixkosten', 'Wäsche', 'Sonstiges'];
L.EV = 'Strom';
L.FUELS = ['Super 95', 'Super E10', 'Super Plus 98', 'Premium 100', 'Diesel', 'Premium-Diesel', 'Autogas (LPG)', 'Erdgas (CNG)', 'E85', 'Strom', 'AdBlue'];
// Wird extra getankt, gehört aber weder zum Verbrauch noch zum Spritpreis
const AD = 'AdBlue';
L.ADBLUE = AD;
const AD_RATE = 0.15; // l/100 km, Annahme bis zwei Volltankungen eingetragen sind
const FTYPE = { 110: 0, 119: 1, 112: 2, 113: 3, 114: 3, 201: 4, 202: 5, 209: 4, 211: 4, 217: 10, 218: 4, 219: 4, 305: 8, 401: 6, 501: 7, 502: 7, 503: 7, 601: 9, 602: 9 };
const FBACK = [110, 119, 112, 113, 201, 202, 401, 501, 305, 601, 217];

const p2 = n => String(n).padStart(2, '0');
L.stamp = (t = new Date()) => `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}T${p2(t.getHours())}:${p2(t.getMinutes())}`;
L.today = () => L.stamp().slice(0, 10);
L.addMonths = (d, n) => {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  const t = y * 12 + m - 1 + n, Y = Math.floor(t / 12), M = t % 12;
  return `${Y}-${p2(M + 1)}-${p2(Math.min(day, new Date(Y, M + 1, 0).getDate()))}`;
};
L.addDays = (d, n) => { const [y, m, a] = d.slice(0, 10).split('-').map(Number); return L.stamp(new Date(y, m - 1, a + n)).slice(0, 10); };
L.daysTo = d => { const f = s => { const [y, m, a] = s.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, a) / 864e5; }; return f(d) - f(L.today()); };

// Deutsche Zahleneingabe. kind: int (Kilometer), money (Euro), dec (Liter, Preis je Liter)
L.num = (s, kind = 'dec') => {
  s = String(s ?? '').replace(/[\s\u00a0\u202f€]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (kind !== 'dec' && /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(s)) return NaN;
  return Number(s);
};
L.fmt = (n, dg = 0, min = dg) => n == null || !isFinite(n) ? '–' : n.toLocaleString('de-DE', { maximumFractionDigits: dg, minimumFractionDigits: min });

L.fixedDates = (f, until = L.today()) => {
  const out = [], step = f.every || 1;
  if (!f.start) return out;
  const last = f.end && f.end < until ? f.end : until;
  for (let i = 0; i < 1200; i++) { const d = L.addMonths(f.start, i * step); if (d > last) break; out.push(d); }
  return out;
};
L.nextFixed = f => {
  for (let i = 0; i < 1200; i++) { const d = L.addMonths(f.start, i * (f.every || 1)); if (f.end && d > f.end) return null; if (d > L.today()) return d; }
  return null;
};

// Strecke auspacken (Google-Polyline, 5 Nachkommastellen), Gegenstück zu track.py
L.track = s => {
  const out = [], pos = [0, 0]; let v = 0, shift = 0, k = 0;
  for (const c of s || '') {
    const b = c.charCodeAt(0) - 63; v += (b & 31) * 2 ** shift; shift += 5;
    if (b < 32) { pos[k] += v % 2 ? -(v + 1) / 2 : v / 2; v = shift = 0; if (k) out.push([pos[0] / 1e5, pos[1] / 1e5]); k ^= 1; }
  }
  return out;
};

const byDate = (a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : (a.odo || 0) - (b.odo || 0);
L.byDate = byDate;

// Verbrauch von Volltankung zu Volltankung, je Tank getrennt.
L.consumption = entries => {
  const out = {};
  for (const tank of [1, 2]) {
    let last = null, acc = 0, broken = false;
    for (const e of entries.filter(e => e.k === 'fuel' && (e.tank || 1) === tank && e.odo > 0 && e.l > 0).sort(byDate)) {
      acc += e.l;
      if (e.missed) broken = true;
      if (!e.full) continue;
      if (last && !broken && e.odo > last.odo) { const km = e.odo - last.odo; out[e.id] = { km, l: acc, per100: acc / km * 100, tank, d: e.d }; }
      last = e; acc = 0; broken = false;
    }
  }
  return out;
};
L.average = (cons, tank, from = '', to = '9') => {
  let km = 0, l = 0;
  for (const c of Object.values(cons)) if ((!tank || c.tank === tank) && c.d >= from && c.d <= to) { km += c.km; l += c.l; }
  return km ? l / km * 100 : null;
};

L.odoPoints = (entries, vehicle) => {
  const pts = [];
  if (vehicle?.odo > 0) pts.push({ d: vehicle.since || '0000', odo: vehicle.odo });
  if (vehicle?.odoEntity && vehicle.live?.odo > 0) pts.push({ d: vehicle.live.odoAt, odo: vehicle.live.odo });
  for (const e of entries) {
    if (e.k === 'trip') { if (e.odo0 > 0) pts.push({ d: e.d, odo: e.odo0 }); if (e.odo1 > 0) pts.push({ d: e.end || e.d, odo: e.odo1 }); }
    else if (e.odo > 0) pts.push({ d: e.d, odo: e.odo });
  }
  return pts.sort(byDate);
};
L.lastOdo = (entries, vehicle) => L.odoPoints(entries, vehicle).reduce((m, p) => Math.max(m, p.odo), 0);
// Inhalt und Reichweite eines Tanks, gemessen oder aus den Tankungen geschätzt
L.tankState = (entries, v, tank) => {
  const size = (tank === 2 ? v.tankSize2 : v.tankSize) || 0;
  let rate = L.average(L.consumption(entries), tank);
  const assumed = tank === 2 && !rate && v.fuel2 === AD;
  if (assumed) rate = AD_RATE;
  const measured = tank === 1 && !!v.fuelEntity && v.live?.level != null;
  // Reichweite laut Auto geht vor, sie berücksichtigt auch Temperatur und Fahrweise
  const car = (tank === 1 && v.rangeEntity ? v.live?.range : null) ?? null;
  let level = null, pct = null;
  if (measured) { pct = v.live.level; if (size) level = pct / 100 * size; }
  else if (size && rate) {
    let at = 0;
    for (const e of entries.filter(e => e.k === 'fuel' && (e.tank || 1) === tank && e.odo > 0 && e.l > 0).sort(byDate)) {
      if (level != null) level = Math.max(0, level - Math.max(0, e.odo - at) * rate / 100);
      if (e.full) level = size; else if (e.missed) level = null; else if (level != null) level = Math.min(size, level + e.l);
      at = e.odo;
    }
    if (level != null) { level = Math.max(0, level - Math.max(0, L.lastOdo(entries, v) - at) * rate / 100); pct = level / size * 100; }
  }
  if (pct == null && car == null) return null;
  return { l: level, pct, range: car ?? (level != null && rate ? level / rate * 100 : null), fromCar: car != null, assumed, measured };
};
L.kmIn = (pts, from = '', to = '9') => {
  const inside = pts.filter(p => p.d >= from && p.d <= to), before = pts.filter(p => p.d < from);
  if (!inside.length) return 0;
  const lo = before.length ? Math.max(...before.map(p => p.odo)) : Math.min(...inside.map(p => p.odo));
  return Math.max(0, Math.max(...inside.map(p => p.odo)) - lo);
};

// Alle Zahlungen eines Fahrzeugs samt fälliger Fixkosten als flache Liste
// Kaufpreis des Fahrzeugs: eigene Kategorie oder eindeutig benannter Kosteneintrag
const BUY_CAT = /^\s*(kauf|kaufpreis|autokauf|fahrzeugkauf|anschaffung|anschaffungspreis)\s*$/i, BUY_TITLE = /^\s*(kaufpreis|autokauf|fahrzeugkauf|anschaffungspreis)(\s|$)/i;
L.isBuy = e => e?.k === 'cost' && !e.income && (BUY_CAT.test(e.cat || '') || BUY_TITLE.test(e.title || ''));
L.payments = (entries, fixed) => {
  const out = [];
  for (const e of entries) {
    if (e.k === 'fuel' && e.total) out.push({ d: e.d, amount: e.total, group: 'Kraftstoff', cat: e.ft === AD || e.ft === L.EV ? e.ft : 'Kraftstoff', e });
    if (e.k === 'cost' && e.amount) out.push({ d: e.d, amount: e.income ? -e.amount : e.amount, group: e.cat === WASH ? WASH : 'Sonstiges', cat: e.income ? 'Einnahmen' : e.cat, e });
  }
  for (const f of fixed) for (const d of L.fixedDates(f)) out.push({ d, amount: f.amount || 0, group: 'Fixkosten', cat: f.cat || 'Fixkosten', f });
  return out;
};

L.remState = (r, odo) => {
  const days = r.date ? L.daysTo(r.date) : null, km = r.odo ? r.odo - odo : null;
  const late = (days != null && days < 0) || (km != null && km < 0);
  const soon = !late && ((days != null && days <= (r.lead ?? 14)) || (km != null && km <= (r.leadKm ?? 500)));
  return { days, km, s: r.done ? 'done' : late ? 'late' : soon ? 'soon' : 'ok' };
};
L.remNext = (r, odo) => {
  if (!r.repM && !r.repKm) return { ...r, done: true };
  const n = { ...r };
  if (r.repM) { let d = L.addMonths(r.date || L.today(), r.repM); if (d <= L.today()) d = L.addMonths(L.today(), r.repM); n.date = d; } else n.date = null;
  n.odo = r.repKm ? odo + r.repKm : null;
  return n;
};

L.parseCSV = (text, sep = ',') => {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
};
const cell = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';

L.isFuelio = t => /^\ufeff?\s*"?## vehicle/i.test(t);
const hash = s => { let h = 5381; for (const c of s) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
const when = s => {
  let m = /^(\d{4})-(\d\d?)-(\d\d?)(?:[ T](\d\d?):(\d\d))?/.exec(s || '');
  if (!m) { const g = /^(\d\d?)\.(\d\d?)\.(\d{4})(?:[ T](\d\d?):(\d\d))?/.exec(s || ''); if (g) m = [0, g[3], g[2], g[1], g[4], g[5]]; }
  if (!m || +m[1] < 1980) return null;
  const day = Math.min(+m[3], new Date(+m[1], +m[2], 0).getDate());
  return `${m[1]}-${p2(m[2])}-${p2(day)}T${p2(m[4] || 0)}:${m[5] || '00'}`;
};
const CATMAP = [[/wash|wäsche|waschen/i, WASH], [/^service|inspektion/i, 'Service'], [/mainten|wartung|reparatur|repair/i, 'Reparatur'], [/park/i, 'Parken'], [/toll|maut|vignette/i, 'Maut & Vignette'], [/insur|versicher/i, 'Versicherung'], [/^tax|steuer/i, 'Steuer'], [/^mot$|tüv|pickerl|57a/i, '§57a / TÜV'], [/fine|straf|bußgeld|ticket/i, 'Strafe'], [/access|zubeh/i, 'Zubehör'], [/tyre|tire|reifen/i, 'Reifen'], [/^other|sonstig/i, 'Sonstiges']];

L.fromFuelio = text => {
  const sec = {}; let cur = null, head = null;
  for (const r of L.parseCSV(text)) {
    const m = /^\s*## *(.+)/.exec(r[0] || '');
    if (m) { cur = sec[m[1].trim().toLowerCase()] = []; head = null; continue; }
    if (!cur || r.every(c => c === '')) continue;
    if (!head) { head = r.map(h => h.trim()); continue; }
    cur.push(Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  }
  const V = sec.vehicle?.[0];
  if (!V) throw new Error('Kein Fahrzeug in der Fuelio-Datei gefunden.');
  const n = s => { const x = Number(s); return s !== '' && isFinite(x) ? x : null; };
  const get = (r, start) => { const k = Object.keys(r).find(k => k.toLowerCase().startsWith(start)); return k ? r[k] : ''; };
  const keyOf = (r, start) => Object.keys(r).find(k => k.toLowerCase().startsWith(start)) || '';
  const vid = 'fu' + hash([V.Name, V.Plate, V.VIN].join('|'));
  const miles = V.DistUnit === '1', km = x => x ? Math.round(x * (miles ? 1.609344 : 1) * 10) / 10 : null;
  const out = { vehicles: {}, entries: {}, fixed: {}, reminders: {}, docs: {}, skipped: 0 };
  const types = {};
  (sec.log || []).forEach((r, i) => {
    const d = when(r.Data), unit = keyOf(r, 'fuel (');
    const l = (n(get(r, 'fuel (')) || 0) * (/us/i.test(unit) ? 3.785411784 : /uk|imp/i.test(unit) ? 4.54609 : 1);
    if (!d || !l) { out.skipped++; return; }
    const total = n(get(r, 'price')), id = `${vid}-l${r.UniqueId || i}`, ft = L.FUELS[FTYPE[r.FuelType]] || null;
    if (ft) types[ft] = (types[ft] || 0) + 1;
    out.entries[id] = { k: 'fuel', v: vid, d, odo: km(n(get(r, 'odo'))), l: Math.round(l * 1000) / 1000, total, ppl: total ? Math.round(total / l * 1000) / 1000 : null, full: r.Full === '1', missed: r.Missed === '1', tank: r.TankNumber === '2' || ft === AD ? 2 : 1, ft, station: get(r, 'city') || null, note: get(r, 'notes') || null, files: [] };
  });
  const cats = Object.fromEntries((sec.costcategories || []).map(c => [c.CostTypeID, CATMAP.find(([re]) => re.test(c.Name))?.[1] || c.Name]));
  const odoNow = Math.max(0, ...Object.values(out.entries).map(e => e.odo || 0));
  (sec.costs || []).forEach((r, i) => {
    const d = when(r.Date), amount = Math.abs(n(r.Cost) || 0), cat = cats[r.CostTypeID] || 'Sonstiges', id = `${vid}-c${r.UniqueId || i}`, rep = n(r.RepeatMonths) || 0, repKm = km(n(r.RepeatOdo));
    if (!d) { out.skipped++; return; }
    if (r.isTemplate === '1') {
      // Vorlage für Wiederkehrendes: erst ab der nächsten Fälligkeit zählen, sonst würden gebuchte Beträge doppelt gerechnet
      if (rep && amount) { let s = d.slice(0, 10), j = 0; while (s <= L.today() && j < 1200) s = L.addMonths(d, ++j * rep); out.fixed[id] = { v: vid, title: r.CostTitle || cat, amount, cat, every: rep, start: s, end: null, note: r.Notes || null, files: [] }; }
      else out.skipped++;
    } else out.entries[id] = { k: 'cost', v: vid, d, odo: km(n(r.Odo)), title: r.CostTitle || cat, cat, amount, income: r.isIncome === '1', note: r.Notes || null, files: [] };
    const rd = when(r.RemindDate)?.slice(0, 10), ro = km(n(r.RemindOdo));
    const okD = rd && L.daysTo(rd) > -60, okO = ro && ro > odoNow;
    if (okD || okO) out.reminders[id] = { v: vid, title: r.CostTitle || cat, date: okD ? rd : null, odo: okO ? ro : null, repM: rep || null, repKm, lead: 14, leadKm: 500, note: r.Notes || null, done: false };
  });
  (sec.triplog || []).forEach((r, i) => {
    const d = when(r.StartDate); if (!d) { out.skipped++; return; }
    out.entries[`${vid}-t${r.UniqueId || r.Id || i}`] = { k: 'trip', v: vid, d, end: when(r.EndDate), odo0: km(n(r.StartOdo)), odo1: km(n(r.EndOdo)), km: Math.round((n(r.TripDist) || 0) / 100) / 10, title: r.title || null, purpose: /work|busin|arbeit|dienst|geschäft|beruf/i.test(r.TripCategory || '') ? 'business' : 'private', from: r.StartName || null, to: r.EndName || null, note: r.TripNote || null, open: false, files: [] };
  });
  const top = Object.entries(types).filter(([f]) => f !== AD).sort((a, b) => b[1] - a[1])[0]?.[0] || (/^2/.test(V.Tank1Type) ? 'Diesel' : /^4/.test(V.Tank1Type) ? 'Autogas (LPG)' : /^6/.test(V.Tank1Type) ? 'Strom' : 'Super 95');
  const t2 = types[AD] ? AD : V.TankCount === '2' ? (/^4/.test(V.Tank2Type) ? 'Autogas (LPG)' : /^5/.test(V.Tank2Type) ? 'Erdgas (CNG)' : 'Autogas (LPG)') : null;
  out.vehicles[vid] = { name: V.Name || 'Fahrzeug', plate: V.Plate || null, make: V.Make || null, model: V.Model || null, year: n(V.Year), vin: V.VIN || null, fuel: top, fuel2: t2, tankSize: n(V.Tank1Capacity) || null, tankSize2: t2 && n(V.Tank2Capacity) || null, odo: null, since: null, note: [V.Description, V.Insurance].filter(Boolean).join(' · ') || null };
  return out;
};

L.toFuelio = (v, entries, fixed) => {
  const row = a => a.map(cell).join(',') + '\n', cons = L.consumption(entries), sp = d => (d || '').replace('T', ' ');
  const code = f => FBACK[L.FUELS.indexOf(f)] ?? 0;
  let s = '"## Vehicle"\n' + row(['Name', 'Description', 'DistUnit', 'FuelUnit', 'ConsumptionUnit', 'ImportCSVDateFormat', 'VIN', 'Insurance', 'Plate', 'Make', 'Model', 'Year', 'TankCount', 'Tank1Type', 'Tank2Type', 'Active', 'Tank1Capacity', 'Tank2Capacity', 'FuelUnitTank2', 'FuelConsumptionTank2'])
    + row([v.name, v.note, 0, 0, 0, 'yyyy-MM-dd', v.vin, '', v.plate, v.make, v.model, v.year, v.fuel2 ? 2 : 1, Math.floor(code(v.fuel) / 100) * 100, v.fuel2 ? Math.floor(code(v.fuel2) / 100) * 100 : 0, 1, v.tankSize || 0, v.fuel2 && v.tankSize2 || 0, 0, 0]);
  s += '"## Log"\n' + row(['Data', 'Odo (km)', 'Fuel (litres)', 'Full', 'Price (optional)', 'l/100km (optional)', 'latitude (optional)', 'longitude (optional)', 'City (optional)', 'Notes (optional)', 'Missed', 'TankNumber', 'FuelType', 'VolumePrice', 'StationID (optional)', 'ExcludeDistance', 'UniqueId', 'TankCalc']);
  let id = 1;
  for (const e of entries.filter(e => e.k === 'fuel').sort(byDate).reverse()) s += row([sp(e.d), e.odo || 0, e.l, +!!e.full, e.total || 0, cons[e.id] ? cons[e.id].per100.toFixed(2) : 0, 0, 0, e.station, e.note, +!!e.missed, e.tank || 1, code(e.ft || v.fuel), e.ppl || 0, 0, 0, id++, 0]);
  const costs = entries.filter(e => e.k === 'cost').map(e => ({ ...e }));
  for (const f of fixed) for (const d of L.fixedDates(f)) costs.push({ d: d + 'T00:00', title: f.title, cat: f.cat || 'Fixkosten', amount: f.amount, note: f.note });
  const cats = [...new Set(costs.map(c => c.cat))];
  s += '"## CostCategories"\n' + row(['CostTypeID', 'Name', 'priority', 'color']) + cats.map((c, i) => row([i + 50, c, 0, ''])).join('');
  s += '"## Costs"\n' + row(['CostTitle', 'Date', 'Odo', 'CostTypeID', 'Notes', 'Cost', 'flag', 'idR', 'read', 'RemindOdo', 'RemindDate', 'isTemplate', 'RepeatOdo', 'RepeatMonths', 'isIncome', 'UniqueId']);
  for (const c of costs.sort(byDate).reverse()) s += row([c.title, sp(c.d), c.odo || 0, cats.indexOf(c.cat) + 50, c.note, c.amount || 0, 0, 0, 0, 0, '2011-01-01', 0, 0, 0, +!!c.income, id++]);
  return s;
};

const de = (n, dg) => n == null ? '' : n.toFixed(dg).replace('.', ',');
const safe = v => typeof v === 'string' && /^[=+\-@]/.test(v) && !/^-?[\d,]+$/.test(v) ? "'" + v : v;
L.table = rows => '\ufeff' + rows.map(r => r.map(v => cell(safe(v))).join(';')).join('\r\n');
L.PURPOSE = { business: 'Dienstlich', commute: 'Arbeitsweg', private: 'Privat' };
const dt = d => d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '', tm = d => d?.length > 10 ? d.slice(11, 16) : '';
L.dt = dt; L.tm = tm;
L.costTable = (v, entries, fixed) => {
  const c = L.consumption(entries);
  return L.table([['Datum', 'Uhrzeit', 'Fahrzeug', 'Gruppe', 'Kategorie', 'Titel', 'Betrag', 'km-Stand', 'Liter/kWh', 'Preis je Einheit', 'Verbrauch /100 km', 'Tankstelle', 'Notiz', 'Belege'],
    ...L.payments(entries, fixed).sort(byDate).map(p => { const e = p.e || p.f; return [dt(p.d), tm(p.d), v.name, p.group, p.cat, e.title || e.ft || '', de(p.amount, 2), e.odo || '', de(e.l, 3), de(e.ppl, 3), c[e.id] ? de(c[e.id].per100, 2) : '', e.station, e.note, (e.files || []).map(f => f.name).join(', ')]; })]);
};
L.tripTable = (v, entries) => L.table([['Datum', 'Beginn', 'Ende', 'Fahrzeug', 'Art', 'Von', 'Nach', 'Zweck', 'km-Stand Beginn', 'km-Stand Ende', 'Strecke km', 'Notiz'],
  ...entries.filter(e => e.k === 'trip').sort(byDate).map(e => [dt(e.d), tm(e.d), tm(e.end), v.name, L.PURPOSE[e.purpose] || '', e.from, e.to, e.title, e.odo0 || '', e.odo1 || '', de(e.km, 1), e.note])]);

L.ics = (r, vname) => {
  const t = s => String(s || '').replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n'), d = r.date.replace(/-/g, ''), e = L.addDays(r.date, 1).replace(/-/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fahrtenbuch//DE', 'BEGIN:VEVENT', `UID:${r.id}@fahrtenbuch`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${e}`, `SUMMARY:${t(r.title + ' (' + vname + ')')}`, r.note ? `DESCRIPTION:${t(r.note)}` : '', r.repM ? `RRULE:FREQ=MONTHLY;INTERVAL=${r.repM}` : '', 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${t(r.title)}`, 'TRIGGER:-PT15H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
};
}
if (typeof module !== 'undefined') module.exports = L;
