// Jahresbericht als PDF. Schreibt das PDF selbst, mit den Standardschriften jedes PDF-Betrachters.
{
const WIDTH = [
  // Zeichenbreiten von Helvetica und Helvetica-Bold ab Leerzeichen, WinAnsi
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 350 556 350 222 556 333 1000 556 556 333 1000 667 333 1000 350 611 350 350 222 222 333 333 350 556 1000 333 1000 500 333 944 350 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 584 611 556 556 556 556 500 556 500',
  '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 350 556 350 278 556 500 1000 556 556 333 1000 667 333 1000 350 611 350 350 278 278 500 500 350 556 1000 333 1000 556 333 944 350 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 584 611 611 611 611 611 556 611 556',
].map(s => s.split(' ').map(Number));
const EXTRA = { '€': 128, '‚': 130, '„': 132, '…': 133, 'Š': 138, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, 'š': 154, 'ž': 158 };
const code = c => EXTRA[c] ?? (c.charCodeAt(0) < 128 || c.charCodeAt(0) > 159 && c.charCodeAt(0) < 256 ? c.charCodeAt(0) : null);
// Zeichen außerhalb der Schrift auf den Grundbuchstaben zurückführen, z. B. č auf c
const bytes = s => [...String(s ?? '').replace(/[\s\u202f\u00a0]+/g, ' ')].flatMap(c => { const k = code(c); if (k != null) return [k]; const b = c.normalize('NFD')[0]; return [b !== c && code(b) != null ? code(b) : 63]; });
const width = (s, size, bold) => bytes(s).reduce((w, b) => w + (WIDTH[+!!bold][b - 32] || 0), 0) * size / 1000;
const fit = (s, max, size, bold) => { s = String(s ?? ''); if (width(s, size, bold) <= max) return s; while (s && width(s + '…', size, bold) > max) s = s.slice(0, -1); return s.trimEnd() + '…'; };
const INK = '#17191b', MUTE = '#5a5f64', LINE = '#dfe1e2', SIGN = '#ffcf0d', SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600'];
const W = 595, H = 842, M = 42, MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const n2 = x => +x.toFixed(2), rgb = h => [1, 3, 5].map(i => n2(parseInt(h.slice(i, i + 2), 16) / 255)).join(' ');

class Pdf {
  pages = []; y = 0;
  constructor(head) { this.head = head; this.page(); }
  page() { this.out = []; this.pages.push(this.out); this.y = 50; if (this.pages.length > 1) { this.text(this.head, M, 34, { size: 8, color: MUTE }); this.y = 60; } }
  need(h) { if (this.y + h > H - 52) { this.page(); return true; } return false; }
  rect(x, y, w, h, color) { this.out.push(`${rgb(color)} rg ${n2(x)} ${n2(H - y - h)} ${n2(w)} ${n2(h)} re f`); }
  text(s, x, y, { size = 9, bold, color = INK, align, w = 0 } = {}) {
    if (align === 'r') x += w - width(s, size, bold);
    const hex = bytes(s).map(b => b.toString(16).padStart(2, '0')).join('');
    if (hex) this.out.push(`BT /F${bold ? 2 : 1} ${size} Tf ${rgb(color)} rg ${n2(x)} ${n2(H - y)} Td <${hex}> Tj ET`);
  }
  title(s) { this.need(70); this.y += 24; this.text(s, M, this.y, { size: 13, bold: true }); this.y += 10; }
  note(s, size = 8.5) {
    let line = ''; const put = () => { this.need(14); this.y += size + 3.5; this.text(line, M, this.y, { size, color: MUTE }); };
    for (const w of s.split(' ')) { if (width(line + ' ' + w, size) > W - 2 * M) { put(); line = w; } else line = line ? line + ' ' + w : w; }
    if (line) put();
  }
  // cols: [Überschrift, Breite, rechtsbündig]; rows: Zellen, letzte Zeile mit bold fett
  table(cols, rows) {
    const sum = cols.reduce((a, c) => a + c[1], 0), k = (W - 2 * M) / sum;
    const line = (cells, o = {}) => { let x = M; cells.forEach((c, i) => { const w = cols[i][1] * k - 6; this.text(fit(c, w, 8.5, o.bold), x, this.y, { size: 8.5, align: cols[i][2] ? 'r' : '', w, ...o }); x += cols[i][1] * k; }); };
    const head = () => { this.y += 13; line(cols.map(c => c[0]), { color: MUTE, bold: true }); this.rect(M, this.y + 4, W - 2 * M, .8, INK); this.y += 4; };
    this.need(44); head();
    for (const r of rows) {
      if (this.need(16)) head();
      this.y += 11.5; line(r, r.bold ? { bold: true } : {}); this.rect(M, this.y + 3.5, W - 2 * M, .4, LINE); this.y += 3.5;
    }
  }
  bytes() {
    const objs = [], add = s => objs.push(s), n = this.pages.length;
    add('<</Type/Catalog/Pages 2 0 R/Lang(de)>>');
    add(`<</Type/Pages/Count ${n}/Kids[${this.pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`);
    for (const f of ['Helvetica', 'Helvetica-Bold']) add(`<</Type/Font/Subtype/Type1/BaseFont/${f}/Encoding/WinAnsiEncoding>>`);
    this.pages.forEach((p, i) => {
      this.out = p; this.text(`Seite ${i + 1} von ${n}`, M, H - 28, { size: 8, color: MUTE, align: 'r', w: W - 2 * M });
      const s = p.join('\n');
      add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>`);
      add(`<</Length ${s.length}>>stream\n${s}\nendstream`);
    });
    let s = '%PDF-1.4\n'; const at = [];
    objs.forEach((o, i) => { at.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = s.length;
    s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`;
    return Uint8Array.from(s, c => c.charCodeAt(0));
  }
}

L.report = (v, entries, fixed, year, withBuy) => {
  const { fmt, dt, tm } = L, eur = n => fmt(n, 2) + ' €', kmText = (n, dg = 0) => fmt(n, dg, 0) + ' km';
  const from = year + '-01-01', to = year + '-12-31T99', today = L.today(), running = year === today.slice(0, 4), inYear = e => e.d >= from && e.d <= to;
  const every = L.payments(entries, fixed).filter(inYear).sort(L.byDate), buys = every.filter(p => L.isBuy(p.e)), pay = withBuy ? every : every.filter(p => !L.isBuy(p.e));
  const total = pay.reduce((s, p) => s + p.amount, 0), pts = L.odoPoints(entries, v), km = L.kmIn(pts, from, to), cons = Object.values(L.consumption(entries)).filter(inYear);
  const unit = f => f === L.EV ? 'kWh' : f === 'Erdgas (CNG)' ? 'kg' : 'l', max = a => a.length ? Math.max(...a) : null;
  const before = max(pts.filter(p => p.d < from).map(p => p.odo)), within = pts.filter(inYear).map(p => p.odo), end = max(within), start = before ?? (within.length ? Math.min(...within) : null);
  const fuels = entries.filter(e => e.k === 'fuel' && inYear(e)), trips = entries.filter(e => e.k === 'trip' && !e.open && inYear(e)).sort(L.byDate);
  const p = new Pdf(`Jahresbericht ${year} · ${v.name}${v.plate ? ' · ' + v.plate : ''}`);

  p.rect(0, 0, W, 96, SIGN);
  p.text(`Jahresbericht ${year}`, M, 48, { size: 24, bold: true });
  p.text(fit([...new Set([v.name, [v.make, v.model].filter(Boolean).join(' '), v.plate].filter(Boolean))].join(' · '), W - 2 * M, 12), M, 70, { size: 12 });
  p.text(running ? `Stand ${dt(today)}, das Jahr läuft noch` : `Erstellt am ${dt(today)}`, M, 86, { size: 8.5 });
  p.y = 122;
  const tanks = [1, 2].map(t => { const f = fuels.filter(e => (e.tank || 1) === t); return f.length && [t === 2 ? v.fuel2 : v.fuel, f.reduce((s, e) => s + (e.l || 0), 0), L.average(cons, t)]; }).filter(Boolean);
  const boxes = [['Gesamtkosten', eur(total)], ['Gefahren', km ? kmText(km) : '–'], ['Kosten je km', km ? fmt(total / km * 100, 1) + ' Cent' : '–']];
  boxes.forEach(([a, b], i) => { const x = M + i * (W - 2 * M) / 3; p.rect(x, p.y - 8, (W - 2 * M) / 3 - 14, 1.2, INK); p.text(a, x, p.y + 6, { color: MUTE }); p.text(b, x, p.y + 25, { size: 16, bold: true }); });
  p.y += 36;
  if (start != null && end > start) p.note(`Kilometerstand von ${kmText(start)} auf ${kmText(end)}.`);
  for (const [f, sum, avg] of tanks) p.note(`${f || 'Kraftstoff'}: ${fmt(sum, 2)} ${unit(f)}${avg ? `, Durchschnitt ${f === L.ADBLUE ? `${fmt(avg * 10, 1)} l/1.000 km` : `${fmt(avg, 1)} ${unit(f)}/100 km`}` : ''}.`);
  if (buys.length) p.note(`Kaufpreis von ${eur(buys.reduce((s, b) => s + b.amount, 0))} am ${dt(buys[0].d)} ist ${withBuy ? 'in den Kosten enthalten' : 'nicht in den Kosten enthalten'}.`);

  if (pay.length) {
    const cats = {}; for (const x of pay) cats[x.cat] = (cats[x.cat] || 0) + x.amount;
    p.title('Kosten nach Kategorie');
    const share = a => total > 0 ? fmt(a / total * 100, 0) + ' %' : '';
    p.table([['Kategorie', 5], ['Anteil', 1.2, 1], ['Betrag', 2, 1]], [...Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, a]) => [c, share(a), eur(a)]), Object.assign(['Summe', '', eur(total)], { bold: true })]);

    p.need(230); p.title('Kosten je Monat');
    const data = MON.map((_, i) => L.GROUPS.map(g => pay.filter(x => x.group === g && +x.d.slice(5, 7) === i + 1).reduce((s, x) => s + x.amount, 0))), top = Math.max(1, ...data.map(d => d.reduce((s, x) => s + Math.max(0, x), 0)));
    let lx = M; p.y += 10; L.GROUPS.forEach((g, i) => { p.rect(lx, p.y - 6.5, 7, 7, SERIES[i]); p.text(g, lx + 11, p.y, { size: 8.5, color: MUTE }); lx += width(g, 8.5) + 28; });
    const base = p.y + 128, bw = (W - 2 * M) / 12;
    data.forEach((d, i) => { let y = base; const x = M + i * bw + bw * .2; d.forEach((a, j) => { if (a <= 0) return; const h = a / top * 100; p.rect(x, y - h, bw * .6, Math.max(.6, h - 1), SERIES[j]); y -= h; }); const sum = d.reduce((s, x) => s + x, 0), t = sum ? fmt(sum, 0) : ''; p.text(t, M + i * bw + (bw - width(t, 7.5)) / 2, y - 4, { size: 7.5 }); const m = MON[i].slice(0, 3); p.text(m, M + i * bw + (bw - width(m, 8)) / 2, base + 12, { size: 8, color: MUTE }); });
    p.rect(M, base, W - 2 * M, .8, INK); p.y = base + 20;
    const cell = a => a ? fmt(a, 2) : '–', col = L.GROUPS.map((_, j) => data.reduce((s, d) => s + d[j], 0));
    p.table([['Monat', 2], ...L.GROUPS.map(g => [g, 1.6, 1]), ['Summe in €', 1.7, 1]], [...data.map((d, i) => [MON[i], ...d.map(cell), cell(d.reduce((s, x) => s + x, 0))]).filter((_, i) => !running || i < +today.slice(5, 7)), Object.assign(['Summe', ...col.map(cell), cell(total)], { bold: true })]);
  } else { p.title('Kosten'); p.note('In diesem Jahr sind keine Kosten eingetragen.'); }

  if (trips.length) {
    const by = {}; for (const t of trips) { const b = by[t.purpose] ||= [0, 0]; b[0]++; b[1] += t.km || 0; }
    const all = trips.reduce((s, t) => s + (t.km || 0), 0);
    p.title('Fahrten nach Art');
    p.table([['Art', 4], ['Fahrten', 1.2, 1], ['Anteil', 1.2, 1], ['Strecke', 2, 1]], [...Object.entries(by).sort((a, b) => b[1][1] - a[1][1]).map(([k, [n, s]]) => [L.PURPOSE[k] || 'Ohne Art', String(n), all ? fmt(s / all * 100, 0) + ' %' : '', kmText(s, 1)]), Object.assign(['Summe', String(trips.length), '', kmText(all, 1)], { bold: true })]);
  }
  if (pay.length) {
    p.title('Alle Kosten');
    p.table([['Datum', 1.5], ['Kategorie', 2.2], ['Bezeichnung', 4.2], ['Menge', 1.5, 1], ['km-Stand', 1.4, 1], ['Betrag', 1.7, 1]], pay.map(x => { const e = x.e || x.f; return [dt(x.d), x.cat, e.k === 'fuel' ? [e.station, e.ft !== x.cat && e.ft].filter(Boolean).join(', ') : e.title || '', e.k === 'fuel' ? `${fmt(e.l, 2)} ${unit((e.tank || 1) === 2 ? v.fuel2 : v.fuel)}` : '', e.odo ? fmt(e.odo) : '', eur(x.amount)]; }));
  }
  if (trips.length) {
    p.title('Alle Fahrten');
    p.table([['Datum', 1.5], ['Zeit', 1.7], ['Von', 2.4], ['Nach', 2.4], ['Zweck', 2.4], ['Art', 1.5], ['km-Stand', 1.4, 1], ['km', .9, 1]], trips.map(t => [dt(t.d), tm(t.d) + (t.end ? '–' + tm(t.end) : ''), t.from, t.to, t.title, L.PURPOSE[t.purpose] || '', t.odo1 ? fmt(t.odo1) : '', fmt(t.km, 1, 0)]));
    if (trips.some(t => t.note?.startsWith('Automatisch erkannt'))) { p.y += 4; p.note('Automatisch erkannte Fahrten sind eine Näherung aus den Standorten des Handys und kein Fahrtenbuch im steuerrechtlichen Sinn.'); }
  }
  return p.bytes();
};
if (typeof module !== 'undefined') module.exports = L;
}
