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
const KIND = { airline: 'חברת התעופה', ota: 'סוכנות', meta: 'מנוע חיפוש' };
const CITY = { TLV: 'תל אביב', SGN: 'הו צ׳י מין', HAN: 'האנוי', DAD: 'דה נאנג', BKK: 'בנגקוק', HKT: 'פוקט', MNL: 'מנילה', CEB: 'סבו', DPS: 'באלי', CMB: 'קולומבו', NRT: 'טוקיו', HND: 'טוקיו', KIX: 'אוסקה', IST: 'איסטנבול', DXB: 'דובאי', AUH: 'אבו דאבי', DEL: 'דלהי', TAS: 'טשקנט', ICN: 'סיאול', DOH: 'דוחא', ALA: 'אלמטי', SIN: 'סינגפור', HKG: 'הונג קונג', ADD: 'אדיס אבבה', BAH: 'בחריין', MCT: 'מוסקט', BOM: 'מומבאי', KUL: 'קואלה לומפור', WAW: 'ורשה', LHR: 'לונדון', CDG: 'פריז', FRA: 'פרנקפורט', MUC: 'מינכן', VIE: 'וינה', ZRH: 'ציריך', FCO: 'רומא', ATH: 'אתונה', LCA: 'לרנקה', BUD: 'בודפשט', PRG: 'פראג', AMS: 'אמסטרדם', BRU: 'בריסל', CPH: 'קופנהגן', HEL: 'הלסינקי', MAD: 'מדריד', SOF: 'סופיה', OTP: 'בוקרשט', TBS: 'טביליסי', GYD: 'באקו', AMM: 'עמאן', CAI: 'קהיר', RUH: 'ריאד', JED: 'ג׳דה', SAW: 'איסטנבול', PEK: 'בייג׳ינג', PVG: 'שנגחאי', CAN: 'גואנגג׳ואו', TPE: 'טאיפיי', CMN: 'קזבלנקה' };

let data = null;
// from / to: leave no earlier than `from`, be back no later than `to`
const state = { dest: null, from: null, to: null, travelers: 2, stops: 2, seder: true, tab: 'best', bell: 'none' };
const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

const sederRule = () => data.trip.sederAbroad;
const sederOk = (d, r) => !state.seder || !sederRule() || (d <= sederRule().lastDeparture && r >= sederRule().firstReturn);
const destData = () => data.destinations[state.dest];
const byFp = (fp) => destData().offers.find((o) => o.fingerprint === fp);
const limits = () => { const t = data.trip; return { from: [t.departFrom, t.departTo], to: [addDays(t.departFrom, t.nightsMin), addDays(t.departTo, t.nightsMax)] }; };
const defaultDates = () => { const p = data.trip.preferred, l = limits(); return p ? { from: p.departFrom, to: p.returnTo } : { from: l.from[0], to: l.to[1] }; };
const isDefaultDates = () => state.from === defaultDates().from && state.to === defaultDates().to;
const inDates = (o, all, stops = state.stops) => (o.maxStops ?? 0) <= stops && (all || (o.departDate >= state.from && o.returnDate <= state.to)) && sederOk(o.departDate, o.returnDate);
/** Offers for the chosen dates, cheapest first (all = ignore the chosen dates). */
const offersOf = (code, all = false, stops = state.stops) => data.destinations[code].offers.filter((o) => inDates(o, all, stops)).sort((a, b) => a.price - b.price || !!a.calendar - !!b.calendar);
const cheapestOf = (code, all = false, stops = state.stops) => offersOf(code, all, stops)[0];
/** Cheapest price of every date pair, for the chosen number of stops. */
const matrixOf = (code) => { const m = {}; for (const o of data.destinations[code].offers) { const k = key(o.departDate, o.returnDate); if ((o.maxStops ?? 0) <= state.stops && !(m[k]?.price <= o.price)) m[k] = { price: o.price }; } return m; };
/** Three attractive offers: a different airline each time when possible. */
function top3Of(code) {
  const known = offersOf(code).filter((o) => !o.calendar); // only flights whose details we have
  const sorted = known.sort((a, b) => a.score - b.score), out = [], airlines = new Set(), seen = new Set();
  for (const o of sorted) { const a = o.airlines.join(); if (out.length < 3 && !airlines.has(a)) { airlines.add(a); seen.add(`${o.departDate}${o.returnDate}${a}`); out.push(o); } }
  for (const o of sorted) { const k = `${o.departDate}${o.returnDate}${o.airlines.join()}`; if (out.length < 3 && !seen.has(k)) { seen.add(k); out.push(o); } }
  return out.sort((a, b) => a.score - b.score);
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
const airlinesOf = (o) => [...new Set(o.airlines)].map(airlineName).join(' + ');
const paxLabel = () => (state.travelers === 2 ? 'לזוג' : `ל-${state.travelers} נוסעים`);
const viaName = (c) => CITY[c] || `\u2068${c}\u2069`;
const stopsText = (o) => {
  const via = o.outbound?.via || [], n = via.length || (o.calendar || o.outbound?.estimated ? o.maxStops : o.outbound?.stops ?? o.maxStops);
  const base = n === 0 ? 'ישירה' : n === 1 ? 'עצירה אחת' : `${n} עצירות`;
  return `${o.calendar && n ? 'עד ' : ''}${base}${via.length ? `: ${via.map(viaName).join(', ')}` : ''}`;
};
const airlinesText = (o) => (o.airlines.length ? airlinesOf(o) : 'פרטי הטיסה ב-Google Flights');
const sortedSources = (o) => [...o.sources].sort((a, b) => a.price - b.price);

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
const bookCta = (o, cls = 'btn primary') => { const s = sortedSources(o)[0]; return bookLink(s, o, cls + ' stack', `לאתר ההזמנה|${sellerName(s)}`); };

// ---------- header ----------
function routeSvg(o) {
  const vias = (o.outbound?.via || []).slice(0, 2), from = o.origin, to = o.destination;
  const at = (t) => [(1 - t) ** 2 * 296 + 2 * t * (1 - t) * 160 + t * t * 24, (1 - t) ** 2 * 62 + 2 * t * (1 - t) * -8 + t * t * 62]; // point on the arc
  const spots = vias.length === 2 ? [0.32, 0.68] : [0.5];
  return `<svg class="route" viewBox="0 0 320 86" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <path d="M296 62 Q160 -8 24 62" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="2" stroke-dasharray="5 6"/>
    <circle cx="296" cy="62" r="5" fill="#fff"/><circle cx="24" cy="62" r="5" fill="var(--accent)"/>
    ${vias.map((v, i) => { const [x, y] = at(spots[i]); return `<circle cx="${x}" cy="${y}" r="4" fill="var(--band)" stroke="#fff" stroke-width="2"/><text x="${x}" y="${y - 11}" text-anchor="middle" class="city">${esc(CITY[v] || v)}</text>`; }).join('')}
    ${(([x, y]) => `<g transform="translate(${x} ${y}) rotate(${vias.length === 1 ? 196 : 180}) scale(1.15)">`)(at(vias.length === 1 ? 0.3 : 0.5))}<path d="M10 0 C10 -1 8.5 -1.6 7 -1.6 L2 -1.6 L-3 -8.5 L-5.2 -8.5 L-2.4 -1.6 L-7 -1.6 L-9 -4.2 L-10.6 -4.2 L-9.4 0 L-10.6 4.2 L-9 4.2 L-7 1.6 L-2.4 1.6 L-5.2 8.5 L-3 8.5 L2 1.6 L7 1.6 C8.5 1.6 10 1 10 0 Z" fill="#fff"/></g>
    <text x="296" y="84" text-anchor="middle">${esc(from)} <tspan class="city">${esc(CITY[from] || '')}</tspan></text>
    <text x="24" y="84" text-anchor="middle">${esc(to)} <tspan class="city">${esc(CITY[to] || '')}</tspan></text>
  </svg>`;
}

function renderDests() {
  const codes = Object.keys(data.destinations);
  const prices = codes.map((c) => cheapestOf(c)?.price ?? Infinity);
  const min = Math.min(...prices);
  $('#dests').innerHTML = codes.map((c, i) => {
    const d = data.destinations[c];
    return `<button class="dest ${c === state.dest ? 'on' : ''}" data-dest="${c}"><b>${d.flag} ${esc(d.name)}</b><small>${prices[i] < Infinity ? `${ils(prices[i])}${prices[i] === min && prices.filter(Number.isFinite).length > 1 ? ' · <span class="tag">הכי זול</span>' : ''}` : '—'}</small></button>`;
  }).join('');
}

function renderDates() {
  const box = (end, lbl, aria) => { const [lo, hi] = limits()[end], v = state[end]; return `<div class="dbox"><button data-move="${end}" data-v="-1" aria-label="${aria}: יום אחד אחורה" ${v <= lo ? 'disabled' : ''}>−</button>
    <label><small>${lbl}</small><b class="num">${day(v)}</b><input type="date" id="in-${end}" value="${v}" min="${lo}" max="${hi}" aria-label="${aria}"></label>
    <button data-move="${end}" data-v="1" aria-label="${aria}: יום אחד קדימה" ${v >= hi ? 'disabled' : ''}>+</button></div>`; };
  $('#dates').innerHTML = state.tab === 'trend' ? '' : `<div class="dboxes">${box('from', 'יציאה מ־', 'יציאה לא לפני')}${box('to', 'חזרה עד', 'חזרה לא אחרי')}</div>
    <div class="stops" role="group" aria-label="מספר עצירות">${[[1, 'עד עצירה אחת'], [2, 'עד 2 עצירות']].map(([n, t]) => `<button data-stops="${n}" class="${state.stops === n ? 'on' : ''}" aria-pressed="${state.stops === n}">${t}</button>`).join('')}</div>
    ${isDefaultDates() ? '' : `<button class="reset" data-reset="1">חזרה ל-${dm(defaultDates().from)}–${dm(defaultDates().to)}</button>`}`;
}

function renderHero() {
  const d = destData(), hero = $('#hero');
  if (state.tab !== 'best') { hero.innerHTML = ''; return; }
  const o = cheapestOf(state.dest), any = cheapestOf(state.dest, true);
  if (!o) {
    const blockedBySeder = state.seder && sederRule() && d.offers.some((x) => x.departDate >= state.from && x.returnDate <= state.to);
    hero.innerHTML = `<div class="hero-line">${!d.offers.length ? `עוד אין מחירים ל${esc(d.name)}.`
      : blockedBySeder ? 'בתאריכים האלה לא תהיו בחו״ל בליל הסדר.' : `לא נמצאה טיסה עם עד ${state.stops > 1 ? '2 עצירות' : 'עצירה אחת'} בתאריכים האלה.`}</div>
      <div class="cta-row">${blockedBySeder ? '<button class="btn primary" id="seder">להציג בכל זאת</button>' : ''}${any ? `<button class="btn ghost" data-range="${any.departDate}|${any.returnDate}">הכי זול: ${ils(any.price)}</button>` : ''}</div>`;
    return;
  }
  const pills = [];
  const low = isDefaultDates() ? d.preferred : null;
  if (low?.lowestEver && low.history.length > 1 && o.price <= low.lowestEver.price) pills.push(['המחיר הנמוך עד היום בתאריכים האלה', 'good']);
  if (sederRule() && o.departDate <= sederRule().lastDeparture && o.returnDate >= sederRule().firstReturn) pills.push(['ליל הסדר בחו״ל', '']);
  const saves = any && any.price < o.price ? o.price - any.price : 0;
  const two = state.stops < 2 && cheapestOf(state.dest, false, 2), twoSaves = two && two.price < o.price ? o.price - two.price : 0;
  const bag = sortedSources(o)[0]?.checkedBag;
  if (bag) pills.push(['כולל מזוודה', '']);
  hero.innerHTML = `<div class="hero-line lead">הכי זול בתאריכים שבחרת · נבדק ${ago(sortedSources(o)[0]?.checkedAt)}</div>
    <div class="hero-price"><span class="big num">${ils(o.price)}</span><span class="per">לאדם, הלוך-חזור</span></div>
    <div class="hero-line"><b>${ils(o.price * state.travelers)} ${paxLabel()}</b> · ${day(o.departDate)} עד ${day(o.returnDate)} · ${o.nights} לילות</div>
    <div class="hero-line"><bdi>${esc(airlinesText(o))}</bdi> · ${esc(stopsText(o))}${o.outbound?.durationMin ? ` · ${dur(o.outbound.durationMin)} בהלוך` : ''}</div>
    ${pills.length ? `<div class="pills">${pills.map(([t, c]) => `<span class="pill ${c}">${esc(t)}</span>`).join('')}</div>` : ''}
    ${twoSaves ? `<button class="save" data-stops="2"><span>עם 2 עצירות: <b class="nw num">${ils(two.price)}</b></span><em>לחסוך ${ils(twoSaves)} לאדם ‹</em></button>` : ''}
    ${saves ? `<button class="save" data-range="${any.departDate}|${any.returnDate}"><span>גמישים? <b class="nw">${dm(any.departDate)}–${dm(any.returnDate)}</b> ב-<b class="nw num">${ils(any.price)}</b></span><em>לחסוך ${ils(saves)} לאדם ‹</em></button>` : ''}
    <div class="cta-row">${bookCta(o)}<button class="btn ghost" data-open="${esc(o.fingerprint)}">פרטים והשוואה</button></div>
    ${o.calendar ? '' : routeSvg(o)}`;
}

function renderFilters() {
  $('#filters').innerHTML = `<div class="filters-in">
    <div class="chipctl" role="group" aria-label="מספר נוסעים"><button data-pax="-1" aria-label="פחות נוסעים">−</button><span>${state.travelers} ${state.travelers === 1 ? 'מבוגר' : 'מבוגרים'}</span><button data-pax="1" aria-label="עוד נוסע">+</button></div>
    ${sederRule() ? `<button class="toggle" id="seder" aria-pressed="${state.seder}"><i></i>ליל הסדר בחו״ל</button>` : ''}
  </div>`;
}

// ---------- tabs ----------
function tabBest() {
  const cheapest = cheapestOf(state.dest);
  const top3 = top3Of(state.dest);
  if (!top3.length) return '';
  const fastest = Math.min(...top3.map((o) => o.totalDurationMin || Infinity));
  return `<section class="section">
    <h2>${top3.length === 3 ? '3 ההצעות הטובות' : 'ההצעות הטובות'} ל-${dm(state.from)}–${dm(state.to)}</h2>
    <p class="sub">לפי מחיר, משך הטיסה ואיכות העצירה, מחברות תעופה שונות אם יש. לחיצה פותחת פרטים והשוואת ספקים.</p>
    <ol class="rows">${top3.map((o, i) => {
      const tags = [];
      if (sortedSources(o)[0]?.checkedBag) tags.push(['כולל מזוודה', '']);
      if (o.fingerprint === cheapest?.fingerprint) tags.push(['הכי זול', 'good']);
      if (o.totalDurationMin === fastest && top3.length > 1) tags.push(['הכי קצר', 'hot']);
      tags.push([stopsText(o), '']);
      if (o.outbound?.durationMin) tags.push([dur(o.outbound.durationMin) + ' בכיוון', '']);
      const diff = cheapest && o.price > cheapest.price ? ` <small>(+${ils(o.price - cheapest.price)})</small>` : '';
      return `<li><button class="row ${i === 0 ? 'first' : ''}" data-open="${esc(o.fingerprint)}">
        <span class="rank">${i + 1}</span>
        <span class="p num">${ils(o.price)} <small>לאדם</small>${diff}</span>
        <span class="chev">‹</span>
        <span class="d"><b>${day(o.departDate)} – ${day(o.returnDate)}</b> · <bdi>${esc(airlinesText(o))}</bdi></span>
        <span class="tags">${tags.map(([t, c]) => `<span class="tag-s ${c}">${esc(t)}</span>`).join('')}</span>
      </button></li>`;
    }).join('')}</ol>
  </section>`;
}

function heatmap() {
  const t = data.trip, matrix = matrixOf(state.dest), prices = Object.values(matrix).map((v) => v.price);
  const lo = Math.min(...prices), hi = Math.max(...prices), best = cheapestOf(state.dest);
  const cols = []; for (let n = t.nightsMin; n <= t.nightsMax; n++) cols.push(n);
  let rows = '';
  for (let dep = t.departFrom; dep <= t.departTo; dep = addDays(dep, 1)) {
    const hol = t.holidayStart && dep >= t.holidayStart && dep <= t.holidayEnd;
    rows += `<tr class="${hol ? 'hol' : ''}"><th>${day(dep)}</th>`;
    for (const n of cols) {
      const r = addDays(dep, n), v = matrix[key(dep, r)], sel = best && dep === best.departDate && r === best.returnDate;
      const cls = `num${sel ? ' sel' : ''}${inDates({ departDate: dep, returnDate: r }) ? '' : ' out'}`;
      rows += v
        ? `<td class="${cls}${v.price === lo ? ' min' : ''}" style="--f:${(hi === lo ? 0 : (v.price - lo) / (hi - lo)).toFixed(3)}"><button data-range="${dep}|${r}" aria-label="${day(dep)} עד ${day(r)}, ${ils(v.price)}">${Math.round(v.price).toLocaleString('en-US')}<small>${dm(r)}</small></button></td>`
        : `<td class="empty ${cls}">—</td>`;
    }
    rows += '</tr>';
  }
  return `<table class="heat"><thead><tr><th>יציאה</th>${cols.map((n) => `<th>${n} לילות</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
    <div class="legend"><span>זול</span><i></i><span>יקר</span></div>`;
}

function tabDates() {
  const d = destData(), t = data.trip, o = cheapestOf(state.dest);
  return `${o ? `<div class="result"><div class="muted small">הכי זול בתאריכים שבחרת</div>
      <div><span class="big num">${ils(o.price)}</span> <span class="muted">לאדם · ${ils(o.price * state.travelers)} ${paxLabel()}</span></div>
      <div class="muted">${day(o.departDate)} עד ${day(o.returnDate)} · <bdi>${esc(airlinesText(o))}</bdi> · ${esc(stopsText(o))}</div>
      <div class="cta-row">${bookCta(o)}<button class="btn ghost" data-open="${esc(o.fingerprint)}">פרטים</button></div></div>`
    : '<div class="result">אין מחיר בתאריכים שבחרת.</div>'}
  <section class="section" style="margin-top:22px">
    <h2>לוח מחירים</h2>
    <p class="sub">מחיר לאדם עם עד ${state.stops > 1 ? '2 עצירות' : 'עצירה אחת'}, ומתחתיו תאריך החזרה. לחיצה על מחיר בוחרת את התאריכים האלה. התאריכים שמחוץ לבחירה שלך מעומעמים. פסח: ${dm(t.holidayStart)}–${dm(t.holidayEnd)}.</p>
    ${Object.keys(matrixOf(state.dest)).length ? heatmap() : `<p>עוד אין מחירים ל${esc(d.name)}.</p>`}
  </section>`;
}

function sparkline(points) {
  if (points.length < 2) return '<p class="sub">הגרף יתמלא עם כל סריקה (כמה פעמים ביום).</p>';
  const w = 320, h = 90, ps = points.map((p) => p.price), lo = Math.min(...ps), hi = Math.max(...ps), span = hi - lo || 1;
  const xy = points.map((p, i) => `${((i / (points.length - 1)) * w).toFixed(1)},${(h - 8 - ((p.price - lo) / span) * (h - 16)).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" class="spark" preserveAspectRatio="none" aria-label="גרף מחיר"><polyline points="${xy}" fill="none" stroke="currentColor" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>
    <div class="legend"><span>${ils(hi)}</span><span style="flex:1"></span><span>${ils(lo)}</span></div>`;
}

function tabTrend() {
  const d = destData(), c = cheapestOf(state.dest), ins = d.insights;
  const mine = isDefaultDates() && d.preferred;
  const sourcesNames = { travelpayouts: 'Aviasales (מאות סוכנויות)', serpapi: 'Google Flights (חברות תעופה וסוכנויות)', duffel: 'Duffel (ישירות מחברות התעופה)', demo: 'נתוני דמו' };
  return `<section class="section">
    <h2>מגמת המחיר ל${esc(d.name)}</h2>
    <p class="sub">${mine ? `המחיר הזול ביותר ל-${dm(state.from)}–${dm(state.to)} בכל סריקה, לאדם.` : 'המחיר הזול ביותר בכל התאריכים, בכל סריקה, לאדם.'}</p>
    <div class="kpis">
      <div class="kpi"><b class="num">${c ? ils(c.price) : '—'}</b><span>עכשיו · ${dm(state.from)}–${dm(state.to)}</span></div>
      <div class="kpi"><b class="num">${d.lowestEver ? ils(d.lowestEver.price) : '—'}</b><span>הכי נמוך בכל התאריכים${d.lowestEver ? ` · ${ago(d.lowestEver.foundAt)}` : ''}</span></div>
    </div>
    ${sparkline(mine ? mine.history : d.history)}
    ${ins?.typicalLow ? `<p class="sub" style="margin-top:8px">טווח מחיר רגיל${ins.demo ? ' (דמו)' : ' לפי Google'}: ${ils(ins.typicalLow)}–${ils(ins.typicalHigh)} לאדם</p>` : ''}
  </section>
  <section class="section"><div class="card" id="push-box" hidden></div></section>
  <section class="section"><div class="card">
    <h2>סטטוס המערכת</h2>
    <ul class="list">
      <li><span>עדכון אחרון</span><b>${ago(data.generatedAt)}</b></li>
      <li><span>מקורות מחיר</span><span>${data.providers.map((p) => esc(sourcesNames[p] || p)).join('<br>')}</span></li>
      <li><span>התראות במכשיר הזה</span>${{ on: '<span class="ok">פועלות</span>', muted: '<span>כבויות</span>' }[state.bell] || '<span class="warn">עוד לא חוברו</span>'}</li>
      <li><span>תזכורת שבועית</span><span>כל יום חמישי בבוקר</span></li>
      <li><span>חיפוש</span><span>${esc(data.origin)} · עד 2 עצירות · ${data.trip.nightsMin}–${data.trip.nightsMax} לילות</span></li>
    </ul>
    ${data.errors?.length ? `<details><summary class="small">${data.errors.length} שגיאות בסריקה האחרונה</summary><pre>${esc(data.errors.join('\n'))}</pre></details>` : ''}
  </div></section>`;
}

// ---------- detail sheet ----------
function legHtml(title, leg, date) {
  if (!leg) return '';
  const segs = leg.segments || [];
  let body = '';
  if (segs.length) {
    segs.forEach((s, i) => {
      const plus = s.arr?.slice(0, 10) > segs[0].dep?.slice(0, 10) ? ` <small>(+${diffDays(segs[0].dep.slice(0, 10), s.arr.slice(0, 10))})</small>` : '';
      body += `<div class="seg-line"><span class="dot"></span><div class="t">${esc(s.dep?.slice(11, 16))} · ${esc(CITY[s.from] || s.from)} <small>${esc(s.from)}</small></div></div>
        <div class="seg-line"><span class="rail"></span><div class="muted small">${esc(airlineName(s.carrier))} ${esc(s.carrier)}${esc(s.flightNo)}</div></div>
        <div class="seg-line"><span class="dot"></span><div class="t">${esc(s.arr?.slice(11, 16))}${plus} · ${esc(CITY[s.to] || s.to)} <small>${esc(s.to)}</small></div></div>`;
      const l = leg.layovers?.[i];
      if (l) body += `<div class="seg-line"><span class="rail"></span><div><span class="lay ${l.durationMin >= 360 ? 'long' : ''}">עצירה ${dur(l.durationMin)}${l.overnight ? ' · לילה' : ''}</span></div></div>`;
    });
  } else {
    body = `<div class="muted small">${leg.estimated ? `עד ${leg.stops > 1 ? '2 עצירות' : 'עצירה אחת'}. את השעות רואים ובוחרים באתר ההזמנה.` : `${leg.departTime ? `יציאה ${esc(leg.departTime)} · ` : ''}${leg.stops === 0 ? 'ישירה' : leg.stops === 1 ? 'עצירה אחת' : `${leg.stops} עצירות`}`}</div>`;
  }
  return `<div class="leg"><h3>${title} · ${day(date)}<span>${leg.estimated ? '' : dur(leg.durationMin)}</span></h3>${body}</div>`;
}

function openSheet(fp) {
  const o = byFp(fp);
  if (!o) return;
  const src = sortedSources(o), best = src[0]?.price || o.price, worst = Math.max(...src.map((s) => s.price));
  $('#sheet').innerHTML = `<div class="grab"></div>
    <div class="sheet-head"><div>
      <div class="big num">${ils(o.price)} <span class="muted" style="font-size:16px;font-weight:500">לאדם</span></div>
      <div class="muted">${ils(o.price * state.travelers)} ${paxLabel()} · ${o.nights} לילות · <bdi>${esc(airlinesText(o))}</bdi></div>
    </div><button class="close" data-close="1" aria-label="סגירה">✕</button></div>
    ${legHtml('הלוך', o.outbound, o.departDate)}${legHtml('חזור', o.inbound, o.returnDate)}
    <div class="sellers"><h3 style="font-size:15px;margin:0 0 4px">השוואת ספקים (${src.length})</h3>
      ${src.map((s, i) => `<div class="seller ${i === 0 ? 'best' : ''}">
        <div class="name">${esc(sellerName(s))} <small>${KIND[s.kind] || ''}${s.cached ? ' · מחיר שמור' : ''}${s.checkedBag ? ' · כולל מזוודה' : ''}</small></div>
        <div class="pr num">${ils(s.price)}${i > 0 ? ` <small class="muted">+${ils(s.price - best)}</small>` : ''}</div>
        <div class="meter"><i style="width:${worst === best ? 100 : 55 + (45 * (worst - s.price)) / (worst - best)}%"></i></div>
        ${s.booking || s.url ? `<div>${bookLink(s, o, 'go', 'לטיסה הזו אצל ' + sellerName(s))}</div>` : ''}
      </div>`).join('')}
      <p class="sub small">נבדק ${ago(src[0]?.checkedAt)}. המחיר הסופי נקבע באתר ההזמנה.</p>
    </div>
    ${bookCta(o, 'btn primary block')}
    <div class="seglbl">לבדוק את אותם תאריכים גם ב:</div>
    <div class="also">${otherSites(o).map(([l, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(l)}</a>`).join('')}</div>`;
  $('#sheet-wrap').hidden = false;
  document.body.style.overflow = 'hidden';
  $('#sheet .close').focus();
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
  let html = '<h2>התראות לנייד</h2><p class="sub">התראה בכל ירידת מחיר, ותזכורת בכל יום חמישי.</p>';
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
  renderFilters();
  for (const b of document.querySelectorAll('.tabbar button')) b.classList.toggle('on', b.dataset.tab === state.tab);
  const demo = data.mode === 'demo' ? '<div class="note"><b>מצב דמו:</b> המחירים להמחשה בלבד, עד שיחוברו מקורות המחיר האמיתיים.</div>' : '';
  $('#app').innerHTML = demo + ({ best: tabBest, dates: tabDates, trend: tabTrend }[state.tab])();
  if (state.tab === 'trend') renderPush();
}

function save() { store.set('dates', { from: state.from, to: state.to }); store.set('travelers', state.travelers); store.set('stops', state.stops); store.set('seder', state.seder); store.set('tab', state.tab); }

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
  if (t.dataset.tab) { state.tab = t.dataset.tab; save(); render(); window.scrollTo({ top: 0 }); return; }
  if (t.id === 'refresh') return load();
  if (t.id === 'bell') return void tapBell();
  if (t.id === 'push-on') return enablePush();
  if (t.id === 'copy-sub') { navigator.clipboard?.writeText($('#sub-json').value).then(() => (t.textContent = 'הועתק ✓'), () => $('#sub-json').select()); return; }
  if (t.id === 'seder') state.seder = !state.seder;
  if (t.dataset.stops) state.stops = +t.dataset.stops;
  if (t.dataset.pax) state.travelers = Math.min(9, Math.max(1, state.travelers + +t.dataset.pax));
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
    state.stops = +store.get('stops', 2);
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
