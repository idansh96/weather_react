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
const CITY = { TLV: 'תל אביב', SGN: 'הו צ׳י מין', HAN: 'האנוי', DAD: 'דה נאנג', BKK: 'בנגקוק', HKT: 'פוקט', MNL: 'מנילה', CEB: 'סבו', DPS: 'באלי', CMB: 'קולומבו', NRT: 'טוקיו', HND: 'טוקיו', KIX: 'אוסקה', IST: 'איסטנבול', DXB: 'דובאי', AUH: 'אבו דאבי', DEL: 'דלהי', TAS: 'טשקנט', ICN: 'סיאול', DOH: 'דוחא', ALA: 'אלמטי', SIN: 'סינגפור', HKG: 'הונג קונג', ADD: 'אדיס אבבה', BAH: 'בחריין', MCT: 'מוסקט', BOM: 'מומבאי', KUL: 'קואלה לומפור' };

let data = null;
const state = { dest: null, depart: null, ret: null, flex: 2, travelers: 2, seder: true, tab: 'best' };
const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

const sederRule = () => data.trip.sederAbroad;
const sederOk = (d, r) => !state.seder || !sederRule() || (d <= sederRule().lastDeparture && r >= sederRule().firstReturn);
const destData = () => data.destinations[state.dest];
const byFp = (fp) => destData().offers.find((o) => o.fingerprint === fp);
const viewOf = (code) => { const d = data.destinations[code]; return (state.seder && d.views?.seder?.cheapestFp ? d.views.seder : d.views?.all) || { cheapestFp: d.cheapestFp, top3Fp: d.top3Fp }; };
const cheapestOf = (code) => { const d = data.destinations[code]; const fp = viewOf(code).cheapestFp; return d.offers.find((o) => o.fingerprint === fp); };
const airlineName = (c) => data.airlines?.[c]?.name || c;
const airlinesOf = (o) => [...new Set(o.airlines)].map(airlineName).join(' + ');
const paxLabel = () => (state.travelers === 2 ? 'לזוג' : `ל-${state.travelers} נוסעים`);
const stopsText = (o) => (o.maxStops === 0 ? 'ישירה' : `עצירה אחת${o.outbound?.via?.[0] ? ` ב${CITY[o.outbound.via[0]] || o.outbound.via[0]}` : ''}`);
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
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from ${o.origin} to ${o.destination} on ${o.departDate} returning ${o.returnDate} ${state.travelers} adults on ${[...new Set(o.airlines)].map(airlineName).join(' or ')} one stop or fewer`)}&curr=ILS&hl=he`;
}
function otherSites(o) {
  const a = state.travelers, O = o.origin, D = o.destination, d = o.departDate, r = o.returnDate, ymd = (x) => x.slice(2).replaceAll('-', '');
  const links = [
    ['Google Flights', o.googleBookingUrl || googleSearch(o)],
    ['Skyscanner', `https://www.skyscanner.co.il/transport/flights/${O.toLowerCase()}/${D.toLowerCase()}/${ymd(d)}/${ymd(r)}/?adultsv2=${a}&cabinclass=economy&stops=!twoPlusStops&currency=ILS`],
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
const bookCta = (o, cls = 'btn primary') => { const s = sortedSources(o)[0]; return bookLink(s, o, cls + ' stack', `להזמנה|ב-${sellerName(s)}`); };

// ---------- header ----------
function routeSvg(o) {
  const via = o.outbound?.via?.[0];
  const from = o.origin, to = o.destination;
  return `<svg class="route" viewBox="0 0 320 86" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <path d="M296 62 Q160 -8 24 62" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="2" stroke-dasharray="5 6"/>
    <circle cx="296" cy="62" r="5" fill="#fff"/><circle cx="24" cy="62" r="5" fill="var(--accent)"/>
    ${via ? `<circle cx="160" cy="27" r="4" fill="var(--band)" stroke="#fff" stroke-width="2"/><text x="160" y="14" text-anchor="middle" class="city">דרך ${esc(CITY[via] || via)}</text>` : ''}
    <g transform="translate(${via ? 212 : 160} ${via ? 34 : 27}) rotate(${via ? 196 : 180}) scale(1.15)"><path d="M10 0 C10 -1 8.5 -1.6 7 -1.6 L2 -1.6 L-3 -8.5 L-5.2 -8.5 L-2.4 -1.6 L-7 -1.6 L-9 -4.2 L-10.6 -4.2 L-9.4 0 L-10.6 4.2 L-9 4.2 L-7 1.6 L-2.4 1.6 L-5.2 8.5 L-3 8.5 L2 1.6 L7 1.6 C8.5 1.6 10 1 10 0 Z" fill="#fff"/></g>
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
    return `<button class="dest ${c === state.dest ? 'on' : ''}" data-dest="${c}"><b>${d.flag} ${esc(d.name)}</b><small>${prices[i] < Infinity ? `${ils(prices[i])}${prices[i] === min && codes.length > 1 ? ' · <span class="tag">הכי זול</span>' : ''}` : '—'}</small></button>`;
  }).join('');
}

function renderHero() {
  const d = destData(), hero = $('#hero');
  if (state.tab !== 'best') { hero.innerHTML = ''; return; }
  const o = cheapestOf(state.dest);
  if (!o) { hero.innerHTML = `<div class="hero-line">לא נמצאו עדיין טיסות עם עד עצירה אחת ל${esc(d.name)}.</div>`; return; }
  const pills = [];
  if (d.lowestEver && o.price <= d.lowestEver.price && d.history.length > 1) pills.push(['המחיר הנמוך ביותר עד היום', 'good']);
  if (d.insights && !d.insights.demo && d.insights.level) pills.push([{ low: 'זול מהרגיל לפי Google', typical: 'מחיר רגיל לפי Google', high: 'יקר מהרגיל לפי Google' }[d.insights.level] || '', d.insights.level === 'low' ? 'good' : '']);
  if (state.seder && sederRule()) pills.push(['ליל הסדר בחו״ל', '']);
  hero.innerHTML = `${routeSvg(o)}
    <div class="hero-price"><span class="big num">${ils(o.price)}</span><span class="per">לאדם, הלוך-חזור</span></div>
    <div class="hero-line"><b>${ils(o.price * state.travelers)} ${paxLabel()}</b> · ${day(o.departDate)} עד ${day(o.returnDate)} · ${o.nights} לילות</div>
    <div class="hero-line">${esc(airlinesOf(o))} · ${esc(stopsText(o))}${o.outbound?.durationMin ? ` · ${dur(o.outbound.durationMin)}` : ''}</div>
    ${pills.length ? `<div class="pills">${pills.map(([t, c]) => `<span class="pill ${c}">${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="cta-row">${bookCta(o)}<button class="btn ghost" data-open="${esc(o.fingerprint)}">פרטים והשוואה</button></div>`;
}

function renderFilters() {
  $('#filters').innerHTML = `<div class="filters-in">
    <div class="chipctl" role="group" aria-label="מספר נוסעים"><button data-pax="-1" aria-label="פחות נוסעים">−</button><span>${state.travelers} ${state.travelers === 1 ? 'מבוגר' : 'מבוגרים'}</span><button data-pax="1" aria-label="עוד נוסע">+</button></div>
    ${sederRule() ? `<button class="toggle" id="seder" aria-pressed="${state.seder}"><i></i>ליל הסדר בחו״ל</button>` : ''}
  </div>`;
}

// ---------- tabs ----------
function tabBest() {
  const d = destData(), view = viewOf(state.dest);
  const cheapest = cheapestOf(state.dest);
  const top3 = view.top3Fp.map(byFp).filter(Boolean);
  if (!top3.length) return '';
  const fastest = Math.min(...top3.map((o) => o.totalDurationMin || Infinity));
  return `<section class="section">
    <h2>3 הטיסות הטובות ביותר</h2>
    <p class="sub">נבחרו מתוך כל המקורות לפי מחיר, משך הטיסה ואיכות העצירה. לחיצה פותחת את הפרטים ואת ההשוואה בין הספקים.</p>
    <ol class="rows">${top3.map((o, i) => {
      const tags = [];
      if (o.fingerprint === cheapest?.fingerprint) tags.push(['הכי זול', 'good']);
      if (o.totalDurationMin === fastest && top3.length > 1) tags.push(['הכי קצר', 'hot']);
      tags.push([stopsText(o), '']);
      if (o.outbound?.durationMin) tags.push([dur(o.outbound.durationMin) + ' בכיוון', '']);
      const diff = cheapest && o.price > cheapest.price ? ` <small>(+${ils(o.price - cheapest.price)})</small>` : '';
      return `<li><button class="row ${i === 0 ? 'first' : ''}" data-open="${esc(o.fingerprint)}">
        <span class="rank">${i + 1}</span>
        <span class="p num">${ils(o.price)} <small>לאדם</small>${diff}</span>
        <span class="chev">‹</span>
        <span class="d"><b>${day(o.departDate)} – ${day(o.returnDate)}</b> · ${esc(airlinesOf(o))}</span>
        <span class="tags">${tags.map(([t, c]) => `<span class="tag-s ${c}">${esc(t)}</span>`).join('')}</span>
      </button></li>`;
    }).join('')}</ol>
  </section>`;
}

function bestInFlex(depart, ret, flex) {
  let best = null;
  for (const [k, v] of Object.entries(destData().matrix)) {
    const [d, r] = k.split('|');
    if (Math.abs(diffDays(depart, d)) <= flex && Math.abs(diffDays(ret, r)) <= flex && sederOk(d, r) && (!best || v.price < best.price)) best = { ...v, d, r };
  }
  return best;
}

function heatmap() {
  const d = destData(), t = data.trip, prices = Object.values(d.matrix).map((v) => v.price);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const cols = []; for (let n = t.nightsMin; n <= t.nightsMax; n++) cols.push(n);
  let rows = '';
  for (let dep = t.departFrom; dep <= t.departTo; dep = addDays(dep, 1)) {
    const hol = t.holidayStart && dep >= t.holidayStart && dep <= t.holidayEnd;
    const off = state.seder && sederRule() && dep > sederRule().lastDeparture;
    rows += `<tr class="${hol ? 'hol' : ''}${off ? ' off' : ''}"><th>${day(dep)}</th>`;
    for (const n of cols) {
      const r = addDays(dep, n), v = d.matrix[key(dep, r)], sel = dep === state.depart && r === state.ret;
      rows += v
        ? `<td class="num${sel ? ' sel' : ''}${v.price === lo ? ' min' : ''}" style="--f:${(hi === lo ? 0 : (v.price - lo) / (hi - lo)).toFixed(3)}" data-d="${dep}" data-r="${r}">${Math.round(v.price).toLocaleString('en-US')}</td>`
        : `<td class="empty${sel ? ' sel' : ''}" data-d="${dep}" data-r="${r}">—</td>`;
    }
    rows += '</tr>';
  }
  return `<table class="heat"><thead><tr><th>יציאה</th>${cols.map((n) => `<th>${n} לילות</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
    <div class="legend"><span>זול</span><i></i><span>יקר</span></div>`;
}

function tabDates() {
  const d = destData(), t = data.trip, cheapest = cheapestOf(state.dest);
  const nights = diffDays(state.depart, state.ret);
  const exact = d.matrix[key(state.depart, state.ret)];
  const flexBest = state.flex ? bestInFlex(state.depart, state.ret, state.flex) : null;
  const better = flexBest && (!exact || flexBest.price < exact.price) ? flexBest : null;
  const inRange = nights >= t.nightsMin && nights <= t.nightsMax;
  const selOffer = exact && byFp(exact.fp);
  const nightOpts = []; for (let n = t.nightsMin; n <= t.nightsMax; n++) nightOpts.push(n);
  return `<section class="section">
    <h2>לשחק עם התאריכים</h2>
    <p class="sub">טווח: יציאה ${dm(t.departFrom)}–${dm(t.departTo)}, חזרה עד ${dm(addDays(t.departTo, t.nightsMax))}. לחיצה על תאריך פותחת לוח שנה.</p>
    <div class="datepair">
      <div class="datebox"><div class="lbl">יציאה</div><label><b>${day(state.depart)}</b><input type="date" id="in-depart" value="${state.depart}" min="${t.departFrom}" max="${t.departTo}" aria-label="תאריך יציאה"></label>
        <div class="nudge"><button data-step="depart" data-v="-1" aria-label="יום קודם">−</button><button data-step="depart" data-v="1" aria-label="יום הבא">+</button></div></div>
      <div class="datebox"><div class="lbl">חזרה</div><label><b>${day(state.ret)}</b><input type="date" id="in-ret" value="${state.ret}" min="${addDays(t.departFrom, t.nightsMin)}" max="${addDays(t.departTo, t.nightsMax)}" aria-label="תאריך חזרה"></label>
        <div class="nudge"><button data-step="ret" data-v="-1" aria-label="יום קודם">−</button><button data-step="ret" data-v="1" aria-label="יום הבא">+</button></div></div>
    </div>
    <div class="seglbl">לילות</div>
    <div class="seg">${nightOpts.map((n) => `<button data-nights="${n}" class="${n === nights ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="seglbl">גמישות בתאריכים</div>
    <div class="seg">${[0, 1, 2, 3].map((f) => `<button data-flex="${f}" class="${f === state.flex ? 'on' : ''}">${f ? `±${f} ימים` : 'מדויק'}</button>`).join('')}</div>
    <div class="result">
      ${!inRange ? `<div>אפשר לבחור ${t.nightsMin}–${t.nightsMax} לילות (כרגע ${nights}).</div>`
        : exact ? `<div class="muted small">בתאריכים שבחרת</div><div><span class="big num">${ils(exact.price)}</span> <span class="muted">לאדם · ${ils(exact.price * state.travelers)} ${paxLabel()}</span></div>
          ${cheapest ? `<div class="delta ${exact.price > cheapest.price ? 'up' : 'down'}">${exact.price > cheapest.price ? `יקר ב-${ils(exact.price - cheapest.price)} מהזול ביותר` : 'זה המחיר הזול ביותר'}</div>` : ''}`
        : '<div>אין עדיין מחיר לשילוב הזה.</div>'}
      ${better ? `<div class="tip">בגמישות של ±${state.flex}: <b>${ils(better.price)}</b> ב-${day(better.d)} – ${day(better.r)}${exact ? ` (חוסך ${ils(exact.price - better.price)})` : ''}<button data-apply="${better.d}|${better.r}">לעבור</button></div>` : ''}
      ${selOffer ? `<div class="cta-row">${bookCta(selOffer)}<button class="btn ghost" data-open="${esc(selOffer.fingerprint)}">פרטים</button></div>` : ''}
    </div>
  </section>
  <section class="section">
    <h2>לוח מחירים</h2>
    <p class="sub">מחיר לאדם בשקלים. הירוק הכהה הוא הזול ביותר. ${state.seder && sederRule() ? 'שורות מעומעמות לא כוללות את ליל הסדר בחו״ל.' : ''} פסח: ${dm(t.holidayStart)}–${dm(t.holidayEnd)}.</p>
    ${heatmap()}
    <p class="sub" style="margin-top:8px">נבדקו ${d.combosCovered} מתוך ${d.combosTotal} שילובי תאריכים.</p>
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
  const sourcesNames = { travelpayouts: 'Aviasales (מאות סוכנויות)', serpapi: 'Google Flights (חברות תעופה וסוכנויות)', duffel: 'Duffel (ישירות מחברות התעופה)', demo: 'נתוני דמו' };
  return `<section class="section">
    <h2>מגמת המחיר ל${esc(d.name)}</h2>
    <p class="sub">המחיר הזול ביותר בכל סריקה, לאדם.</p>
    <div class="kpis">
      <div class="kpi"><b class="num">${c ? ils(c.price) : '—'}</b><span>עכשיו</span></div>
      <div class="kpi"><b class="num">${d.lowestEver ? ils(d.lowestEver.price) : '—'}</b><span>הכי נמוך שנמצא${d.lowestEver ? ` · ${ago(d.lowestEver.foundAt)}` : ''}</span></div>
    </div>
    ${sparkline(d.history)}
    ${ins?.typicalLow ? `<p class="sub" style="margin-top:8px">טווח מחיר רגיל${ins.demo ? ' (דמו)' : ' לפי Google'}: ${ils(ins.typicalLow)}–${ils(ins.typicalHigh)} לאדם</p>` : ''}
  </section>
  <section class="section"><div class="card" id="push-box"></div></section>
  <section class="section"><div class="card">
    <h2>סטטוס המערכת</h2>
    <ul class="list">
      <li><span>עדכון אחרון</span><b>${ago(data.generatedAt)}</b></li>
      <li><span>מקורות מחיר</span><span>${data.providers.map((p) => esc(sourcesNames[p] || p)).join('<br>')}</span></li>
      <li><span>התראות</span>${data.channels.length ? `<span class="ok">${data.channels.map(esc).join(', ')}</span>` : '<span class="warn">עוד לא הוגדרו</span>'}</li>
      <li><span>תזכורת שבועית</span><span>כל יום חמישי בבוקר</span></li>
      <li><span>חיפוש</span><span>${esc(data.origin)} · עד עצירה אחת · ${data.trip.nightsMin}–${data.trip.nightsMax} לילות</span></li>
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
    body = `<div class="muted small">${leg.departTime ? `יציאה ${esc(leg.departTime)} · ` : ''}${leg.stops === 0 ? 'ישירה' : 'עצירה אחת'}${leg.estimated ? ' (משוער)' : ''}</div>`;
  }
  return `<div class="leg"><h3>${title} · ${day(date)}<span>${dur(leg.durationMin)}</span></h3>${body}</div>`;
}

function openSheet(fp) {
  const o = byFp(fp);
  if (!o) return;
  const src = sortedSources(o), best = src[0]?.price || o.price, worst = Math.max(...src.map((s) => s.price));
  $('#sheet').innerHTML = `<div class="grab"></div>
    <div class="sheet-head"><div>
      <div class="big num">${ils(o.price)} <span class="muted" style="font-size:16px;font-weight:500">לאדם</span></div>
      <div class="muted">${ils(o.price * state.travelers)} ${paxLabel()} · ${o.nights} לילות · ${esc(airlinesOf(o))}</div>
    </div><button class="close" data-close="1" aria-label="סגירה">✕</button></div>
    ${legHtml('הלוך', o.outbound, o.departDate)}${legHtml('חזור', o.inbound, o.returnDate)}
    <div class="sellers"><h3 style="font-size:15px;margin:0 0 4px">השוואת ספקים (${src.length})</h3>
      ${src.map((s, i) => `<div class="seller ${i === 0 ? 'best' : ''}">
        <div class="name">${esc(sellerName(s))} <small>${KIND[s.kind] || ''}${s.cached ? ' · מחיר שמור' : ''}</small></div>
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
function renderPush(extra = '') {
  const box = $('#push-box');
  if (!box) return;
  let html = '<h2>התראות לנייד</h2><p class="sub">התראה בכל ירידת מחיר, ותזכורת בכל יום חמישי. אין צורך להוריד אפליקציה.</p>';
  if (!data.vapidPublicKey) html += '<p class="sub">ההתראות יופעלו אחרי ההקמה ב-GitHub.</p>';
  else if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    html += /iPhone|iPad/.test(navigator.userAgent) && !standalone()
      ? '<p>באייפון: בספארי לוחצים על כפתור השיתוף ואז על <b>"הוסף למסך הבית"</b>. פותחים את האפליקציה מהאייקון וחוזרים לכאן.</p>'
      : '<p class="sub">כאן אי אפשר להפעיל התראות. צריך לפתוח את האפליקציה מהכתובת הקבועה שלה בספארי (אחרי ההקמה).</p>';
  } else html += '<button class="btn primary block" id="push-on">הפעלת התראות במכשיר הזה</button>';
  box.innerHTML = html + extra;
}
async function enablePush() {
  try {
    if ((await Notification.requestPermission()) !== 'granted') return renderPush('<p class="warn">ההרשאה להתראות לא אושרה.</p>');
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(data.vapidPublicKey) }));
    const url = data.repo ? `https://github.com/${data.repo}/settings/secrets/actions` : '';
    renderPush(`<p class="ok">המכשיר רשום ✓</p><p class="small">צעד אחרון, פעם אחת: לוחצים "העתקת הקוד" ושולחים אותו ל-Claude בצ'אט. Claude ישמור אותו מוצפן. אפשר גם לשמור אותו ב-GitHub כ-Secret בשם <b>PUSH_SUBSCRIPTIONS</b>.</p>
      <textarea readonly id="sub-json" rows="3">${esc(JSON.stringify(sub))}</textarea>
      <div class="cta-row"><button class="btn soft" id="copy-sub">העתקת הקוד</button>${url ? `<a class="btn soft" href="${esc(url)}" target="_blank" rel="noopener">פתיחת ה-Secrets</a>` : ''}</div>`);
  } catch (e) { renderPush(`<p class="warn">שגיאה: ${esc(e.message)}</p>`); }
}

// ---------- render ----------
function render() {
  renderDests();
  renderHero();
  renderFilters();
  for (const b of document.querySelectorAll('.tabbar button')) b.classList.toggle('on', b.dataset.tab === state.tab);
  const demo = data.mode === 'demo' ? '<div class="note"><b>מצב דמו:</b> המחירים להמחשה בלבד, עד שיחוברו מקורות המחיר האמיתיים.</div>' : '';
  $('#app').innerHTML = demo + ({ best: tabBest, dates: tabDates, trend: tabTrend }[state.tab])();
  if (state.tab === 'trend') renderPush();
}

function save() { store.set('sel:' + state.dest, { depart: state.depart, ret: state.ret }); store.set('flex', state.flex); store.set('travelers', state.travelers); store.set('seder', state.seder); store.set('tab', state.tab); }

function selectDest(code) {
  state.dest = code;
  const saved = store.get('sel:' + code, null);
  const c = cheapestOf(code);
  if (saved && destData().matrix[key(saved.depart, saved.ret)] && sederOk(saved.depart, saved.ret)) Object.assign(state, saved);
  else if (c) { state.depart = c.departDate; state.ret = c.returnDate; }
  else { state.depart = data.trip.departFrom; state.ret = addDays(data.trip.departFrom, data.trip.nightsMin); }
  try { history.replaceState(null, '', '#' + code); } catch {}
  render();
}

document.addEventListener('click', (e) => {
  if (!data) return;
  const t = e.target.closest('button, td[data-d], .backdrop');
  if (!t || t.closest('form.inline')) return; // booking forms submit by themselves
  if (t.dataset.close) return closeSheet();
  if (t.dataset.open) return openSheet(t.dataset.open);
  if (t.dataset.dest) return selectDest(t.dataset.dest);
  if (t.dataset.tab) { state.tab = t.dataset.tab; save(); render(); window.scrollTo({ top: 0 }); return; }
  if (t.id === 'refresh') return load();
  if (t.id === 'push-on') return enablePush();
  if (t.id === 'copy-sub') { navigator.clipboard?.writeText($('#sub-json').value).then(() => (t.textContent = 'הועתק ✓'), () => $('#sub-json').select()); return; }
  if (t.id === 'seder') { state.seder = !state.seder; const c = cheapestOf(state.dest); if (c && !sederOk(state.depart, state.ret)) { state.depart = c.departDate; state.ret = c.returnDate; } }
  if (t.dataset.pax) state.travelers = Math.min(9, Math.max(1, state.travelers + +t.dataset.pax));
  if (t.dataset.step) {
    const v = +t.dataset.v;
    if (t.dataset.step === 'depart') { state.depart = addDays(state.depart, v); state.ret = addDays(state.ret, v); } else state.ret = addDays(state.ret, v);
  }
  if (t.dataset.nights) state.ret = addDays(state.depart, +t.dataset.nights);
  if (t.dataset.flex) state.flex = +t.dataset.flex;
  if (t.dataset.apply) [state.depart, state.ret] = t.dataset.apply.split('|');
  if (t.dataset.d) { state.depart = t.dataset.d; state.ret = t.dataset.r; window.scrollTo({ top: 0, behavior: 'smooth' }); }
  save(); render();
});
document.addEventListener('change', (e) => {
  if (!data) return;
  const t = e.target;
  if (t.id === 'in-depart' && t.value) { const n = diffDays(state.depart, state.ret); state.depart = t.value; state.ret = addDays(t.value, n); }
  else if (t.id === 'in-ret' && t.value) state.ret = t.value;
  else return;
  save(); render();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#sheet-wrap').hidden) closeSheet(); });

async function load() {
  $('#refresh').classList.add('spin');
  try {
    const r = await fetch(`data/latest.json?t=${Date.now()}`);
    data = await r.json();
    state.flex = +store.get('flex', 2);
    state.travelers = +store.get('travelers', data.defaultTravelers || 2);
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
