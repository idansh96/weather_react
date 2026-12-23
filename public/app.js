// Mobile UI – plain JS, no build step. Reads data/latest.json produced by scripts/search.mjs.
{
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ils = (n) => '₪' + Math.round(n).toLocaleString('en-US');
const WD = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const addDays = (iso, d) => { const x = new Date(iso + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const dm = (iso) => `${+iso.slice(8, 10)}.${+iso.slice(5, 7)}`;
const wd = (iso) => WD[new Date(iso + 'T00:00:00Z').getUTCDay()];
const day = (iso) => `${wd(iso)} ${dm(iso)}`;
const dur = (min) => (min ? `${Math.floor(min / 60)} שע׳${min % 60 ? ` ${min % 60} דק׳` : ''}` : '');
const key = (d, r) => `${d}|${r}`;
const hours = (min) => (min ? `${Math.round(min / 60)} שע׳` : '');
const CITY = { TLV: 'תל אביב', SGN: 'הו צ׳י מין', HAN: 'האנוי', DAD: 'דה נאנג', BKK: 'בנגקוק', HKT: 'פוקט', MNL: 'מנילה', CEB: 'סבו', DPS: 'באלי', CMB: 'קולומבו', NRT: 'טוקיו', HND: 'טוקיו', KIX: 'אוסקה', IST: 'איסטנבול', DXB: 'דובאי', AUH: 'אבו דאבי', DEL: 'דלהי', TAS: 'טשקנט', ICN: 'סיאול', DOH: 'דוחא', ALA: 'אלמטי', SIN: 'סינגפור', HKG: 'הונג קונג', ADD: 'אדיס אבבה', BAH: 'בחריין', MCT: 'מוסקט', BOM: 'מומבאי', KUL: 'קואלה לומפור', WAW: 'ורשה', LHR: 'לונדון', CDG: 'פריז', FRA: 'פרנקפורט', MUC: 'מינכן', VIE: 'וינה', ZRH: 'ציריך', FCO: 'רומא', ATH: 'אתונה', LCA: 'לרנקה', BUD: 'בודפשט', PRG: 'פראג', AMS: 'אמסטרדם', BRU: 'בריסל', CPH: 'קופנהגן', HEL: 'הלסינקי', MAD: 'מדריד', SOF: 'סופיה', OTP: 'בוקרשט', TBS: 'טביליסי', GYD: 'באקו', AMM: 'עמאן', CAI: 'קהיר', RUH: 'ריאד', JED: 'ג׳דה', SAW: 'איסטנבול', PEK: 'בייג׳ינג', PVG: 'שנגחאי', CAN: 'גואנגג׳ואו', TPE: 'טאיפיי', CMN: 'קזבלנקה' };

let data = null;
// from / to: leave no earlier than `from`, be back no later than `to`
const state = { dest: null, from: null, to: null, travelers: 2, stops: 2, carry: 1, checked: 0, open: null, seder: true, tab: 'best', bell: 'none' };
const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

const sederRule = () => data.trip.sederAbroad;
const sederOk = (d, r) => !state.seder || !sederRule() || (d <= sederRule().lastDeparture && r >= sederRule().firstReturn);
const destData = () => data.destinations[state.dest];
const byFp = (fp) => destData().offers.find((o) => o.fingerprint === fp);
const limits = () => { const t = data.trip; return { from: [t.departFrom, t.departTo], to: [addDays(t.departFrom, t.nightsMin), addDays(t.departTo, t.nightsMax)] }; };
const defaultDates = () => { const p = data.trip.preferred, l = limits(); return p ? { from: p.departFrom, to: p.returnTo } : { from: l.from[0], to: l.to[1] }; };
const isDefaultDates = () => state.from === defaultDates().from && state.to === defaultDates().to;
const inDates = (o, all, stops = state.stops) => (o.maxStops ?? 0) <= stops && (all || (o.departDate >= state.from && o.returnDate <= state.to)) && sederOk(o.departDate, o.returnDate);
/** The sellers of a flight, cheapest first. Google's own list price counts only until sellers were checked. */
const isChecked = (o) => o.sources.some((s) => s.kind !== 'meta');
const sortedSources = (o) => { const real = o.sources.filter((s) => s.kind !== 'meta'); return [...(real.length ? real : o.sources)].sort((a, b) => a.price - b.price); };
/** Price per person with the chosen bags: the cheapest seller that includes them. ok = false: they cost extra, or nobody says. */
function quote(o, carry = state.carry, checked = state.checked) {
  const src = sortedSources(o);
  const fit = src.find((s) => (!checked || s.bags?.checked >= checked) && (carry < 2 ? !carry || s.bags?.carry !== 0 : s.bags?.carry >= carry));
  if (fit) return { price: fit.price, src: fit, ok: true, rank: fit.price };
  return { price: src[0].price, src: src[0], ok: false, rank: src[0].price + 900 * checked + (carry > 1 ? 500 : 0) }; // rank only orders the list
}
/** Offers for the chosen dates and bags, cheapest first (all = ignore the chosen dates). */
const offersOf = (code, all = false, stops = state.stops) => data.destinations[code].offers.filter((o) => inDates(o, all, stops)).sort((a, b) => quote(a).rank - quote(b).rank || !!a.calendar - !!b.calendar);
const cheapestOf = (code, all = false, stops = state.stops) => offersOf(code, all, stops)[0];
/** Cheapest price of every date pair, for the chosen number of stops. */
const matrixOf = (code) => { const m = {}; for (const o of data.destinations[code].offers) { const k = key(o.departDate, o.returnDate); if ((o.maxStops ?? 0) <= state.stops && !(m[k]?.price <= o.price)) m[k] = { price: o.price }; } return m; };
/** Up to three more offers next to the cheapest one: best value, fastest, then other airlines. */
function moreOf(code, hero) {
  const same = (a, b) => a.departDate === b.departDate && a.returnDate === b.returnDate && a.airlines.join() === b.airlines.join();
  const list = offersOf(code).filter((o) => !o.calendar && !same(o, hero)), value = (o) => o.score - o.price + quote(o).rank, out = [];
  const add = (o, tag) => { if (o && out.length < 3 && !out.some((x) => same(x.o, o))) out.push({ o, tag }); };
  const byValue = [...list].sort((a, b) => value(a) - value(b));
  add(byValue[0], 'הכי משתלם');
  const quick = list.filter((o) => quote(o).rank < quote(hero).rank * 1.6 && o.totalDurationMin < hero.totalDurationMin).sort((a, b) => a.totalDurationMin - b.totalDurationMin)[0];
  if (quick && out[0]?.o === quick) out[0].tag = 'משתלם ומהיר'; else add(quick, 'הכי מהיר');
  for (const o of byValue) if (!out.some((x) => x.o.airlines.join() === o.airlines.join())) add(o, '');
  for (const o of byValue) add(o, '');
  return out;
}
/** Moves one end of the range; the other end follows when the trip would become too short. */
function setDates(end, value) {
  const l = limits(), clamp = (v, [lo, hi]) => (v < lo ? lo : v > hi ? hi : v), n = data.trip.nightsMin;
  state[end] = clamp(value, l[end]);
  if (diffDays(state.from, state.to) < n) {
    if (end === 'from') state.to = clamp(addDays(state.from, n), l.to); else state.from = clamp(addDays(state.to, -n), l.from);
  }
}
const airlineName = (c) => data.airlines?.[c]?.name || c;
const paxLabel = () => (state.travelers === 2 ? 'לזוג' : `ל-${state.travelers} נוסעים`);
const viaName = (c) => CITY[c] || `\u2068${c}\u2069`;
const stopsText = (o) => {
  const n = o.outbound?.via?.length || (o.calendar || o.outbound?.estimated ? o.maxStops : o.outbound?.stops ?? o.maxStops);
  return `${o.calendar && n ? 'עד ' : ''}${n === 0 ? 'ישירה' : n === 1 ? 'עצירה אחת' : `${n} עצירות`}`;
};
const airlinesText = (o) => [...new Set(o.airlines)].map(airlineName).join(' + ');

function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 2) return 'עכשיו';
  if (m < 60) return `לפני ${m} דק׳`;
  const h = Math.round(m / 60);
  return h < 48 ? `לפני ${h} שע׳` : `לפני ${Math.round(h / 24)} ימים`;
}

// ---------- links ----------
function googleSearch(o) {
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from ${o.origin} to ${o.destination} on ${o.departDate} returning ${o.returnDate} ${state.travelers} adults${o.airlines.length ? ` on ${[...new Set(o.airlines)].map(airlineName).join(' or ')}` : ''} ${state.stops > 1 ? 'two stops' : 'one stop'} or fewer`)}&curr=ILS&hl=he`;
}
function otherSites(o) {
  const a = state.travelers, O = o.origin, D = o.destination, d = o.departDate, r = o.returnDate, ymd = (x) => x.slice(2).replaceAll('-', '');
  const links = [
    ['Google Flights', o.googleBookingUrl || googleSearch(o)],
    ['Skyscanner', `https://www.skyscanner.co.il/transport/flights/${O.toLowerCase()}/${D.toLowerCase()}/${ymd(d)}/${ymd(r)}/?adultsv2=${a}&cabinclass=economy${state.stops > 1 ? '' : '&stops=!twoPlusStops'}&currency=ILS`],
    ['Kayak', `https://www.kayak.com/flights/${O}-${D}/${d}/${r}/${a}adults?sort=price_a`],
    ['Momondo', `https://www.momondo.com/flight-search/${O}-${D}/${d}/${r}/${a}adults?sort=price_a`],
  ];
  for (const c of new Set(o.airlines)) if (data.airlines?.[c]?.url) links.push([`אתר ${data.airlines[c].name}`, data.airlines[c].url]);
  return links;
}
/** The click that opens this exact flight at a seller (POST form for Google's seller links). */
function bookLink(src, o, cls, label) {
  const [main, sub] = label.split('|');
  const text = sub ? `<span>${esc(main)}</span><small>${esc(sub)}</small>` : esc(main);
  if (src?.booking) {
    const inputs = [...new URLSearchParams(src.booking.post)].map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
    return `<form method="post" action="${esc(src.booking.url)}" target="_blank" class="inline">${inputs}<button class="${cls}">${text}</button></form>`;
  }
  const url = src?.url || o.googleBookingUrl || googleSearch(o);
  return `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${text}</a>`;
}
const sellerName = (s) => s?.label?.replace(/ \(.*\)$/, '') || 'Google Flights';
const bookCta = (o) => { const q = quote(o); return bookLink(q.src, o, 'btn primary', `לאתר ${sellerName(q.src)}`); };

// ---------- header ----------
const ICON = {
  pax: '<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  stops: '<circle cx="4.5" cy="12" r="2.2"/><circle cx="19.5" cy="12" r="2.2"/><path d="M6.7 12h3M14.3 12h3"/><circle cx="12" cy="12" r="1.6"/>',
  carry: '<rect x="7" y="8" width="10" height="11" rx="2"/><path d="M10 8V3.5h4V8M9.5 19v2M14.5 19v2"/>',
  checked: '<rect x="3.5" y="7.5" width="17" height="12.5" rx="2.5"/><path d="M9 7.5v-3h6v3M8 7.5V20M16 7.5V20"/>',
};
const icon = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
const price = (o) => `${isChecked(o) ? '' : '<i class="about">≈</i>'}${ils(quote(o).price)}`;

/** The way there as a line of dots: Tel Aviv, stops, destination. */
function pathHtml(o) {
  if (o.calendar || !o.outbound?.via) return '';
  const pts = [o.origin, ...o.outbound.via, o.destination];
  return `<div class="path">${pts.map((c, i) => `<span class="${i === 0 || i === pts.length - 1 ? 'end' : ''}"><i></i>${esc(viaName(c))}</span>`).join('')}</div>`;
}
/** What the chosen seller includes. */
function bagsHtml(o) {
  const { src, ok } = quote(o), b = src.bags || {}, out = [];
  if (b.carry > 0) out.push(['carry', `${b.carry > 1 ? `${b.carry} טרולי` : 'טרולי'} כלול`, 'yes']);
  if (b.checked > 0) out.push(['checked', `${b.checked > 1 ? `${b.checked} מזוודות` : 'מזוודה'} ${b.checked > 1 ? 'כלולות' : 'כלולה'}`, 'yes']);
  if (!ok) {
    if (state.checked > (b.checked || 0)) out.push(['checked', 'מזוודה בתוספת', 'no']);
    if (state.carry > 1 && !(b.carry >= state.carry)) out.push(['carry', 'טרולי שני בתוספת', 'no']);
  } else if (b.checked === 0) out.push(['checked', 'בלי מזוודה', '']);
  return out.length ? `<div class="bags">${out.map(([i, t, c]) => `<span class="${c}">${icon(i)}${t}</span>`).join('')}</div>` : '';
}

// ---------- header ----------
function renderDests() {
  const show = state.tab !== 'trend';
  $('#dests').innerHTML = Object.entries(data.destinations).map(([c, d]) => {
    const o = show && cheapestOf(c);
    return `<button class="dest ${c === state.dest ? 'on' : ''}" data-dest="${c}" aria-pressed="${c === state.dest}"><b>${d.flag} ${esc(d.name)}</b>${o ? `<small class="num">${ils(quote(o).price)}</small>` : ''}</button>`;
  }).join('');
}

/** The four trip options. Tapping one opens its choices, with what each choice does to the price. */
const OPTIONS = {
  pax: { field: 'travelers', name: 'נוסעים', values: [1, 2, 3, 4, 5, 6], show: (v) => v },
  stops: { field: 'stops', name: 'עצירות', values: [1, 2], show: (v) => `עד ${v}` },
  carry: { field: 'carry', name: 'טרולי', values: [0, 1, 2], show: (v) => v || 'בלי' },
  checked: { field: 'checked', name: 'מזוודה', values: [0, 1, 2], show: (v) => v || 'בלי' },
};
function choiceNote(k, v) {
  if (k === 'pax') return '';
  if (k === 'stops') { const o = cheapestOf(state.dest, false, v); return o ? ils(quote(o).price) : '—'; }
  if (!v) return '';
  const bags = (n) => (k === 'carry' ? [n, state.checked] : [state.carry, n]);
  const best = (n) => { const ps = offersOf(state.dest).map((o) => quote(o, ...bags(n))).filter((q) => q.ok).map((q) => q.price); return ps.length ? Math.min(...ps) : null; };
  const with_ = best(v), without = best(0);
  return with_ == null ? 'בתוספת' : with_ > without ? `+${ils(with_ - without)}` : 'כלול';
}
function optionsHtml() {
  const cur = OPTIONS[state.open];
  return `<div class="opts">${Object.entries(OPTIONS).map(([k, x]) => `<button data-opt="${k}" class="${state.open === k ? 'on' : ''}" aria-expanded="${state.open === k}">${icon(k)}<b>${x.show(state[x.field])}</b><small>${x.name}</small></button>`).join('')}</div>
    ${cur ? `<div class="choices" role="group" aria-label="${cur.name}">${cur.values.map((v) => { const n = choiceNote(state.open, v); return `<button data-set="${cur.field}" data-v="${v}" class="${state[cur.field] === v ? 'on' : ''}" aria-pressed="${state[cur.field] === v}"><b>${cur.show(v)}</b>${n ? `<small class="num">${n}</small>` : ''}</button>`; }).join('')}</div>
      ${state.open === 'carry' || state.open === 'checked' ? '<p class="hint">לכל נוסע, הלוך-חזור</p>' : ''}` : ''}`;
}

function renderDates() {
  const box = (end, lbl, aria) => { const [lo, hi] = limits()[end], v = state[end]; return `<div class="dbox"><button data-move="${end}" data-v="-1" aria-label="${aria}: יום אחד אחורה" ${v <= lo ? 'disabled' : ''}>−</button>
    <label><small>${lbl}</small><b class="num">${day(v)}</b><input type="date" id="in-${end}" value="${v}" min="${lo}" max="${hi}" aria-label="${aria}"></label>
    <button data-move="${end}" data-v="1" aria-label="${aria}: יום אחד קדימה" ${v >= hi ? 'disabled' : ''}>+</button></div>`; };
  $('#dates').innerHTML = state.tab !== 'best' ? '' : `<div class="dboxes">${box('from', 'יציאה מ־', 'יציאה לא לפני')}${box('to', 'חזרה עד', 'חזרה לא אחרי')}</div>
    ${isDefaultDates() ? '' : `<button class="reset" data-reset="1">חזרה ל-${dm(defaultDates().from)}–${dm(defaultDates().to)}</button>`}
    ${optionsHtml()}`;
}

function renderHero() {
  const d = destData(), hero = $('#hero');
  if (state.tab !== 'best') { hero.innerHTML = ''; return; }
  const o = cheapestOf(state.dest), any = cheapestOf(state.dest, true);
  if (!o) {
    const blocked = state.seder && sederRule() && d.offers.some((x) => x.departDate >= state.from && x.returnDate <= state.to);
    hero.innerHTML = `<div class="deal"><b>${!d.offers.length ? 'עוד אין מחירים' : blocked ? 'בתאריכים האלה תהיו בארץ בליל הסדר' : 'אין טיסה בתאריכים האלה'}</b>
      ${blocked ? '<button class="btn primary" id="seder">להציג בכל זאת</button>' : ''}${any ? `<button class="btn soft" data-range="${any.departDate}|${any.returnDate}">${dm(any.departDate)}–${dm(any.returnDate)} · ${ils(quote(any).price)}</button>` : ''}</div>`;
    return;
  }
  const q = quote(o), low = isDefaultDates() && !state.checked && state.stops > 1 ? d.preferred : null;
  const record = low?.lowestEver && low.history.length > 1 && q.price <= low.lowestEver.price;
  // one tip only: the change that saves the most
  const two = state.stops < 2 && cheapestOf(state.dest, false, 2), tips = [];
  if (any && quote(any).rank < q.rank) tips.push([q.rank - quote(any).rank, `data-range="${any.departDate}|${any.returnDate}"`, `${dm(any.departDate)}–${dm(any.returnDate)}`]);
  if (two && quote(two).rank < q.rank) tips.push([q.rank - quote(two).rank, 'data-set="stops" data-v="2"', 'עם 2 עצירות']);
  const tip = tips.sort((a, b) => b[0] - a[0])[0];
  hero.innerHTML = `<div class="deal">
    <div class="deal-top"><span class="badge">${record ? 'שיא: הכי זול עד היום' : 'הכי זול'}</span><span class="muted small">${ago(q.src.checkedAt)}</span></div>
    <button class="deal-main" data-open="${esc(o.fingerprint)}" aria-label="פרטי הטיסה">
      <span class="deal-price"><span class="big num">${price(o)}</span><span class="per">לאדם</span><span class="sum num">${ils(q.price * state.travelers)} ${paxLabel()}</span></span>
      <span class="deal-when"><b>${day(o.departDate)} – ${day(o.returnDate)}</b><span>${o.nights} לילות${o.outbound?.durationMin ? ` · ${hours(o.outbound.durationMin)}` : ` · ${stopsText(o)}`}</span></span>
      ${pathHtml(o)}
      ${o.airlines.length ? `<bdi class="air">${esc(airlinesText(o))}</bdi>` : ''}
      ${bagsHtml(o)}
    </button>
    <div class="cta-row">${bookCta(o)}<button class="btn soft" data-open="${esc(o.fingerprint)}">פרטים</button></div>
  </div>
  ${tip ? `<button class="save" ${tip[1]}><span>${tip[2]}</span><em class="num">חוסך ${ils(tip[0])} ‹</em></button>` : ''}`;
}

// ---------- tabs ----------
function tabBest() {
  const hero = cheapestOf(state.dest), more = hero ? moreOf(state.dest, hero) : [];
  if (!more.length) return '';
  return `<section class="section"><h2>עוד הצעות טובות</h2>
    <ul class="rows">${more.map(({ o, tag }) => `<li><button class="row" data-open="${esc(o.fingerprint)}">
      <span class="row-info">${tag ? `<span class="badge">${tag}</span>` : ''}<b>${day(o.departDate)} – ${day(o.returnDate)}</b>
        <small>${esc(viaName(o.destination))} · ${stopsText(o)}${o.outbound?.durationMin ? ` · ${hours(o.outbound.durationMin)}` : ''}</small></span>
      <span class="row-price"><b class="num">${price(o)}</b><small>${quote(o).ok ? 'לאדם' : 'בלי מזוודה'}</small></span>
    </button></li>`).join('')}</ul></section>`;
}

function heatmap() {
  const t = data.trip, matrix = matrixOf(state.dest), prices = Object.values(matrix).map((v) => v.price);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const cols = []; for (let n = t.nightsMin; n <= t.nightsMax; n++) cols.push(n);
  let rows = '';
  for (let dep = t.departFrom; dep <= t.departTo; dep = addDays(dep, 1)) {
    const hol = t.holidayStart && dep >= t.holidayStart && dep <= t.holidayEnd;
    rows += `<tr class="${hol ? 'hol' : ''}"><th>${day(dep)}</th>`;
    for (const n of cols) {
      const r = addDays(dep, n), v = matrix[key(dep, r)], cls = `num${sederOk(dep, r) ? '' : ' out'}`;
      rows += v
        ? `<td class="${cls}${v.price === lo ? ' min' : ''}" style="--f:${(hi === lo ? 0 : (v.price - lo) / (hi - lo)).toFixed(3)}"><button data-pick="${dep}|${r}" aria-label="${day(dep)} עד ${day(r)}, ${ils(v.price)}">${Math.round(v.price).toLocaleString('en-US')}<small>${dm(r)}</small></button></td>`
        : `<td class="empty ${cls}">—</td>`;
    }
    rows += '</tr>';
  }
  return `<table class="heat"><thead><tr><th>יציאה</th>${cols.map((n) => `<th>${n} לילות</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
}

function tabDates() {
  const has = Object.keys(matrixOf(state.dest)).length;
  return `<section class="section">
    <div class="head"><h2>לוח מחירים</h2>${sederRule() ? `<button class="toggle" id="seder" aria-pressed="${state.seder}"><i></i>סדר בחו״ל</button>` : ''}</div>
    <p class="sub">₪ לאדם · עד ${state.stops} עצירות · בלי מזוודה</p>
    ${has ? heatmap() : '<p>עוד אין מחירים.</p>'}
  </section>`;
}

function sparkline(points) {
  if (points.length < 2) return '';
  const w = 320, h = 90, ps = points.map((p) => p.price), lo = Math.min(...ps), hi = Math.max(...ps), span = hi - lo || 1;
  const xy = points.map((p, i) => `${((i / (points.length - 1)) * w).toFixed(1)},${(h - 8 - ((p.price - lo) / span) * (h - 16)).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" class="spark" preserveAspectRatio="none" role="img" aria-label="גרף מחיר, מ-${ils(ps[0])} ל-${ils(ps.at(-1))}"><polyline points="${xy}" fill="none" stroke="currentColor" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>
    <div class="legend num"><span>${dm(points[0].t)}</span><span>היום</span></div>`;
}

function tabTrend() {
  const d = destData(), p = d.preferred, points = p ? p.history : d.history, now = points.at(-1), low = (p || d).lowestEver;
  return `<div class="card" id="push-box" hidden></div>
  <section class="section">
    <h2>${esc(d.name)}${p ? ` · ${dm(defaultDates().from)}–${dm(defaultDates().to)}` : ''}</h2>
    <div class="kpis">
      <div class="kpi"><span>עכשיו</span><b class="num">${now ? ils(now.price) : '—'}</b></div>
      <div class="kpi"><span>הכי נמוך עד היום</span><b class="num">${low ? ils(low.price) : '—'}</b></div>
    </div>
    ${sparkline(points)}
  </section>
  <ul class="list">
    <li><span>עודכן</span><b>${ago(data.generatedAt)}</b></li>
    <li><span>התראות</span>${{ on: '<b class="ok">פועלות</b>', muted: '<b>כבויות</b>' }[state.bell] || '<b class="warn">לא מחוברות</b>'}</li>
    <li><span>תזכורת</span><b>כל יום חמישי</b></li>
  </ul>
  ${data.errors?.length ? `<details class="small muted"><summary>${data.errors.length} שגיאות בסריקה האחרונה</summary><pre>${esc(data.errors.join('\n'))}</pre></details>` : ''}`;
}

// ---------- detail sheet ----------
function legHtml(title, leg, date) {
  if (!leg) return '';
  const segs = leg.segments || [];
  const body = segs.length ? segs.map((s, i) => {
    const plus = diffDays(segs[0].dep.slice(0, 10), s.arr.slice(0, 10)), l = leg.layovers?.[i];
    return `<div class="fly"><span class="num">${esc(s.dep.slice(11, 16))}</span><b>${esc(viaName(s.from))}</b><i></i><b>${esc(viaName(s.to))}</b><span class="num">${esc(s.arr.slice(11, 16))}${plus ? `<sup>+${plus}</sup>` : ''}</span></div>
      <div class="fly-no"><bdi>${esc(airlineName(s.carrier))} ${esc(s.carrier)}${esc(s.flightNo)}</bdi></div>
      ${l ? `<div class="lay ${l.durationMin >= 360 ? 'long' : ''}">המתנה ${dur(l.durationMin)}${l.overnight ? ' · לילה' : ''}</div>` : ''}`;
  }).join('') : '<div class="muted small">השעות מופיעות באתר המוכר</div>';
  return `<div class="leg"><h3>${title} · ${day(date)}<span>${leg.estimated ? '' : dur(leg.durationMin)}</span></h3>${body}</div>`;
}

function openSheet(fp) {
  const o = byFp(fp);
  if (!o) return;
  const q = quote(o), src = sortedSources(o), checked = isChecked(o);
  const bagText = (s) => (!s.bags ? '' : s.bags.checked > 0 ? `${s.bags.checked > 1 ? `${s.bags.checked} מזוודות` : 'כולל מזוודה'}` : s.bags.checked === 0 ? 'בלי מזוודה' : 'מזוודה: לא צוין');
  $('#sheet').innerHTML = `<div class="grab"></div>
    <div class="sheet-head"><div>
      <div class="big num">${price(o)} <span class="per">לאדם</span></div>
      <div class="muted">${ils(q.price * state.travelers)} ${paxLabel()} · ${o.nights} לילות</div>
    </div><button class="close" data-close="1" aria-label="סגירה">✕</button></div>
    ${bagsHtml(o)}
    ${checked ? '' : '<p class="note">מחיר משוער מגוגל. עוד לא נבדק מול המוכרים.</p>'}
    ${legHtml('הלוך', o.outbound, o.departDate)}${legHtml('חזור', o.inbound, o.returnDate)}
    ${checked ? `<h3 class="h3">איפה קונים</h3><div class="sellers">${src.map((s) => `<div class="seller ${s === q.src ? 'best' : ''}">
        <span class="name"><bdi>${esc(sellerName(s))}</bdi><small>${bagText(s)}</small></span><b class="num">${ils(s.price)}</b>${bookLink(s, o, 'go', 'לאתר')}</div>`).join('')}</div>
      ${src.some((s) => s.bags?.checked > 1) && o.airlines.includes('QR') ? '<p class="sub small">ב-Qatar מגבילים גם את המשקל הכולל. בודקים באתר לפני תשלום.</p>' : ''}` : ''}
    <div class="also">${otherSites(o).map(([l, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(l)}</a>`).join('')}</div>
    <div class="sheet-cta">${bookCta(o)}</div>`;
  $('#sheet-wrap').hidden = false;
  document.body.style.overflow = 'hidden';
  $('#sheet').scrollTop = 0;
  $('#sheet .close').focus({ preventScroll: true });
}
function closeSheet() { $('#sheet-wrap').hidden = true; document.body.style.overflow = ''; }

// ---------- push (iPhone: Add to Home Screen → enable, no app download) ----------
const b64ToBytes = (b) => { const s = atob((b + '='.repeat((4 - (b.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const hasPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const SETTINGS = 'chapes-tisa-settings'; // shared with the service worker, which reads it when a message arrives
const isMuted = async () => Boolean(await (await caches.open(SETTINGS)).match('muted'));
const setMuted = async (on) => { const c = await caches.open(SETTINGS); return on ? c.put('muted', new Response('1')) : c.delete('muted'); };
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
/** on | muted | code (this phone still has to be connected) | none */
async function bellState() {
  try {
    if (!hasPush() || Notification.permission !== 'granted') return 'none';
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (!sub) return 'none';
    if (!(data.pushDevices || []).includes(await sha(sub.endpoint))) return 'code';
    return (await isMuted()) ? 'muted' : 'on';
  } catch { return 'none'; }
}
async function refreshBell() {
  state.bell = await bellState();
  const b = $('#bell'), on = state.bell === 'on';
  b.classList.toggle('off', !on);
  b.setAttribute('aria-pressed', on);
  b.setAttribute('aria-label', on ? 'ההתראות פועלות. לחיצה מכבה' : 'ההתראות כבויות. לחיצה מפעילה');
}
let toastTimer;
function toast(text) { const t = $('#toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2600); }
async function tapBell() {
  if (state.bell === 'on' || state.bell === 'muted') {
    await setMuted(state.bell === 'on');
    await refreshBell();
    toast(state.bell === 'on' ? 'ההתראות פועלות' : 'ההתראות כבויות');
    if (state.tab === 'trend') render();
    return;
  }
  state.tab = 'trend'; save(); render();
  $('#push-box').scrollIntoView({ block: 'center' });
}

/** The set-up card. Shown only while this phone is not connected yet. */
function renderPush(extra = '') {
  const box = $('#push-box');
  if (!box) return;
  box.hidden = state.bell === 'on' || state.bell === 'muted';
  if (box.hidden) return;
  let html = '<h2>התראות לנייד</h2>';
  if (!hasPush()) {
    html += /iPhone|iPad/.test(navigator.userAgent) && !standalone()
      ? '<p>באייפון: בספארי לוחצים על כפתור השיתוף ואז על <b>"הוסף למסך הבית"</b>. פותחים את האפליקציה מהאייקון וחוזרים לכאן.</p>'
      : '<p class="sub">הדפדפן הזה לא תומך בהתראות.</p>';
  } else if (state.bell === 'code' && !extra) return void enablePush();
  else if (!extra.includes('sub-json')) html += '<button class="btn primary block" id="push-on">הפעלת התראות במכשיר הזה</button>';
  box.innerHTML = html + extra;
}
async function enablePush() {
  try {
    if ((await Notification.requestPermission()) !== 'granted') return renderPush('<p class="warn">ההרשאה להתראות לא אושרה.</p>');
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(data.vapidPublicKey) }));
    await refreshBell();
    renderPush(`<p class="small">צעד אחרון, פעם אחת: לוחצים "העתקת הקוד" ושולחים אותו ל-Claude בצ'אט.</p>
      <textarea readonly id="sub-json" rows="3">${esc(JSON.stringify(sub))}</textarea>
      <button class="btn primary block" id="copy-sub">העתקת הקוד</button>`);
  } catch (e) { renderPush(`<p class="warn">שגיאה: ${esc(e.message)}</p>`); }
}

// ---------- render ----------
function render() {
  renderDests();
  renderDates();
  renderHero();
  for (const b of document.querySelectorAll('.tabbar button')) b.classList.toggle('on', b.dataset.tab === state.tab);
  const demo = data.mode === 'demo' ? '<div class="note">דמו: המחירים להמחשה בלבד</div>' : '';
  $('#app').innerHTML = demo + ({ best: tabBest, dates: tabDates, trend: tabTrend }[state.tab])();
  if (state.tab === 'trend') renderPush();
}

function save() { store.set('dates', { from: state.from, to: state.to }); store.set('travelers', state.travelers); for (const k of ['stops', 'carry', 'checked']) store.set(k, state[k]); store.set('seder', state.seder); store.set('tab', state.tab); }

function selectDest(code) {
  state.dest = code;
  try { history.replaceState(null, '', '#' + code); } catch {}
  render();
}

document.addEventListener('click', (e) => {
  if (!data) return;
  const t = e.target.closest('button, .backdrop');
  if (!t || t.closest('form.inline')) return; // booking forms submit by themselves
  if (t.dataset.close) return closeSheet();
  if (t.dataset.open) return openSheet(t.dataset.open);
  if (t.dataset.dest) return selectDest(t.dataset.dest);
  if (t.dataset.tab) { state.open = null; state.tab = t.dataset.tab; save(); render(); window.scrollTo({ top: 0 }); return; }
  if (t.id === 'refresh') return load();
  if (t.id === 'bell') return void tapBell();
  if (t.id === 'push-on') return enablePush();
  if (t.id === 'copy-sub') { navigator.clipboard?.writeText($('#sub-json').value).then(() => (t.textContent = 'הועתק ✓'), () => $('#sub-json').select()); return; }
  if (t.id === 'seder') state.seder = !state.seder;
  if (t.dataset.opt) state.open = state.open === t.dataset.opt ? null : t.dataset.opt;
  if (t.dataset.set) state[t.dataset.set] = +t.dataset.v;
  if (t.dataset.pick) { [state.from, state.to] = t.dataset.pick.split('|'); if (!sederOk(state.from, state.to)) state.seder = false; state.tab = 'best'; window.scrollTo({ top: 0 }); }
  if (t.dataset.move) setDates(t.dataset.move, addDays(state[t.dataset.move], +t.dataset.v));
  if (t.dataset.reset) Object.assign(state, defaultDates());
  if (t.dataset.range) { [state.from, state.to] = t.dataset.range.split('|'); if (!sederOk(state.from, state.to)) state.seder = false; window.scrollTo({ top: 0, behavior: 'smooth' }); }
  save(); render();
});
document.addEventListener('change', (e) => {
  if (!data) return;
  const t = e.target;
  if ((t.id !== 'in-from' && t.id !== 'in-to') || !t.value) return;
  setDates(t.id.slice(3), t.value);
  save(); render();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#sheet-wrap').hidden) closeSheet(); });

async function load() {
  $('#refresh').classList.add('spin');
  try {
    const r = await fetch(`data/latest.json?t=${Date.now()}`);
    data = await r.json();
    Object.assign(state, defaultDates());
    const saved = store.get('dates', null), l = limits();
    if (saved && saved.from >= l.from[0] && saved.from <= l.from[1] && saved.to >= l.to[0] && saved.to <= l.to[1] && diffDays(saved.from, saved.to) >= data.trip.nightsMin) Object.assign(state, saved);
    await refreshBell();
    state.travelers = +store.get('travelers', data.defaultTravelers || 2);
    state.stops = +store.get('stops', 2); state.carry = +store.get('carry', 1); state.checked = +store.get('checked', 0);
    state.seder = store.get('seder', data.trip.sederAbroad?.enabledByDefault ?? false);
    state.tab = store.get('tab', 'best');
    const want = location.hash.slice(1);
    selectDest(data.destinations[want] ? want : state.dest && data.destinations[state.dest] ? state.dest : data.defaultDestination);
  } catch (err) {
    $('#hero').innerHTML = `<div class="hero-line">שגיאה בטעינת הנתונים: ${esc(err.message)}</div>`;
  } finally { $('#refresh').classList.remove('spin'); }
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
load();
}
