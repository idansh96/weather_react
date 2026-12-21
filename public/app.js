// Mobile UI – plain JS, no build step. Reads data/latest.json produced by scripts/search.mjs.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ils = (n) => '₪' + Math.round(n).toLocaleString('en-US');
const WD = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const addDays = (iso, d) => { const x = new Date(iso + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const dm = (iso) => `${+iso.slice(8, 10)}.${+iso.slice(5, 7)}`;
const wd = (iso) => WD[new Date(iso + 'T00:00:00Z').getUTCDay()];
const dur = (min) => (min ? `${Math.floor(min / 60)}ש׳${min % 60 ? ` ${min % 60}ד׳` : ''}` : '');
const key = (d, r) => `${d}|${r}`;
const KIND = { airline: 'חברת התעופה', ota: 'סוכנות', meta: 'מנוע חיפוש' };

let data = null;
const state = { dest: null, depart: null, ret: null, flex: 2, travelers: 2, seder: true };
const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const sederRule = () => data.trip.sederAbroad;
const sederOk = (d, r) => !state.seder || !sederRule() || (d <= sederRule().lastDeparture && r >= sederRule().firstReturn);
const viewOf = (code) => { const d = data.destinations[code]; return (state.seder && d.views?.seder?.cheapestFp ? d.views.seder : d.views?.all) || { cheapestFp: d.cheapestFp, top3Fp: d.top3Fp }; };
const total = (p) => p * state.travelers;
const paxLabel = () => (state.travelers === 2 ? 'לזוג' : `ל-${state.travelers} נוסעים`);

function airlineName(code) { return data.airlines?.[code]?.name || code; }

function searchLinks(o) {
  const a = state.travelers, O = o.origin, D = o.destination, d = o.departDate, r = o.returnDate;
  const ymd = (x) => x.slice(2).replaceAll('-', '');
  const links = [
    ['Google Flights', o.googleBookingUrl || googleSearch(o)],
    ['Skyscanner', `https://www.skyscanner.co.il/transport/flights/${O.toLowerCase()}/${D.toLowerCase()}/${ymd(d)}/${ymd(r)}/?adultsv2=${a}&cabinclass=economy&stops=!twoPlusStops&currency=ILS`],
    ['Kayak', `https://www.kayak.com/flights/${O}-${D}/${d}/${r}/${a}adults?sort=price_a`],
    ['Momondo', `https://www.momondo.com/flight-search/${O}-${D}/${d}/${r}/${a}adults?sort=price_a`],
  ];
  for (const c of new Set(o.airlines)) if (data.airlines?.[c]) links.push([`אתר ${data.airlines[c].name}`, data.airlines[c].url, true]);
  return links;
}

function googleSearch(o) {
  const air = [...new Set(o.airlines)].map(airlineName).join(' or ');
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from ${o.origin} to ${o.destination} on ${o.departDate} returning ${o.returnDate} ${state.travelers} adults ${air ? `on ${air} ` : ''}one stop or fewer`)}&curr=ILS&hl=he`;
}

/** The click that takes you to this exact flight at the cheapest seller (form POST for Google's seller links). */
function bookButton(src, o, cls = 'btn book', text) {
  const label = text || `להזמנה ב-${src?.label || 'Google Flights'} ←`;
  if (src?.booking) {
    const inputs = [...new URLSearchParams(src.booking.post)].map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
    return `<form method="post" action="${esc(src.booking.url)}" target="_blank" class="inline">${inputs}<button class="${cls}">${esc(label)}</button></form>`;
  }
  const url = src?.url || o.googleBookingUrl || googleSearch(o);
  return `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
}

function legHtml(label, leg, date) {
  if (!leg) return '';
  const segs = leg.segments || [];
  const from = segs[0]?.from, to = segs.at(-1)?.to;
  const plusDay = segs.length && segs.at(-1).arr?.slice(0, 10) > segs[0].dep?.slice(0, 10) ? `<sup>+${diffDays(segs[0].dep.slice(0, 10), segs.at(-1).arr.slice(0, 10))}</sup>` : '';
  const stops = leg.stops === 0 ? 'ישירה' : leg.layovers?.length
    ? leg.layovers.map((l) => `עצירה ב-${esc(l.airport)} (${dur(l.durationMin)}${l.overnight ? ', לילה' : ''})`).join(', ')
    : 'עצירה אחת';
  const times = segs.length ? `<bdi dir="ltr">${esc(from)} ${esc(leg.departTime)} → ${esc(leg.arriveTime)}${plusDay} ${esc(to)}</bdi>` : (leg.departTime ? `יציאה ${esc(leg.departTime)}` : '');
  return `<div class="leg"><span class="leg-label">${label} ${wd(date)} ${dm(date)}</span><span>${times}</span><span class="muted">${dur(leg.durationMin)}${leg.estimated ? ' (משוער)' : ''} · ${stops}</span></div>`;
}

function offerCard(o, { title = '', badges = [], hero = false, compareTo } = {}) {
  const el = $('#tpl-offer').content.firstElementChild.cloneNode(true);
  if (hero) el.classList.add('hero');
  const diff = compareTo != null && o.price !== compareTo ? `<bdi dir="ltr" class="diff ${o.price > compareTo ? 'up' : 'down'}">${o.price > compareTo ? '+' : '−'}${ils(Math.abs(o.price - compareTo))}</bdi>` : '';
  $('.price', el).innerHTML = `${title ? `<div class="card-title">${esc(title)}</div>` : ''}<span class="amount">${ils(o.price)}</span><span class="per"> לאדם</span>${diff}<div class="muted small">${state.travelers > 1 ? `<b>${ils(total(o.price))}</b> ${paxLabel()} · ` : ''}הלוך-חזור כולל מיסים</div>`;
  $('.badges', el).innerHTML = badges.map((b) => `<span class="badge ${b[1] || ''}">${esc(b[0])}</span>`).join('');
  $('.route', el).innerHTML = `<b>${o.airlines.map((c) => esc(airlineName(c))).join(' + ')}</b> · ${esc(o.origin)} ⇄ ${esc(o.destination)} · ${o.nights} לילות`;
  $('.legs', el).innerHTML = legHtml('הלוך', o.outbound, o.departDate) + legHtml('חזור', o.inbound, o.returnDate);
  const src = [...o.sources].sort((a, b) => a.price - b.price);
  if (src.length) {
    const best = src[0].price;
    $('.sources', el).innerHTML = `<details ${hero ? 'open' : ''}><summary>הכי זול אצל <b>${esc(src[0].label)}</b>${src.length > 1 ? ` · השוואה בין ${src.length} ספקים` : ''}</summary><ul>${src.map((s) => `<li class="${s.price === best ? 'best' : ''}">
      <span>${s.booking || s.url ? bookButton(s, o, 'src-link', s.label) : esc(s.label)} <span class="kind ${s.kind}">${KIND[s.kind] || ''}</span>${s.cached ? ' <span class="kind">מטמון</span>' : ''}</span>
      <span>${ils(s.price)}${s.price > best ? ` <bdi dir="ltr" class="muted">(+${ils(s.price - best)})</bdi>` : ' ✓'}</span></li>`).join('')}</ul>
      <div class="muted small">נבדק ${ago(src[0].checkedAt)}</div></details>`;
  }
  $('.links', el).innerHTML = bookButton(src[0], o) + `<div class="muted small more">לבדוק גם ב:</div>` + searchLinks(o).map(([l, u, air]) => `<a class="btn ${air ? 'air' : ''}" href="${esc(u)}" target="_blank" rel="noopener">${esc(l)}</a>`).join('');
  return el;
}

function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 2) return 'עכשיו';
  if (m < 60) return `לפני ${m} דק׳`;
  const h = Math.round(m / 60);
  if (h < 48) return `לפני ${h} שע׳`;
  return `לפני ${Math.round(h / 24)} ימים`;
}

const destData = () => data.destinations[state.dest];
const byFp = (fp) => destData().offers.find((o) => o.fingerprint === fp);
function cheapestOf(code) { const d = data.destinations[code]; const fp = viewOf(code).cheapestFp; return d.offers.find((o) => o.fingerprint === fp); }

function bestInFlex(depart, ret, flex) {
  const m = destData().matrix;
  let best = null;
  for (const [k, v] of Object.entries(m)) {
    const [d, r] = k.split('|');
    if (Math.abs(diffDays(depart, d)) <= flex && Math.abs(diffDays(ret, r)) <= flex && sederOk(d, r) && (!best || v.price < best.price)) best = { ...v, d, r };
  }
  return best;
}

function save() { store.set('sel:' + state.dest, { depart: state.depart, ret: state.ret }); store.set('flex', state.flex); store.set('travelers', state.travelers); store.set('seder', state.seder); }

function selectDest(code) {
  state.dest = code;
  const saved = store.get('sel:' + code, null);
  const c = cheapestOf(code);
  if (saved && destData().matrix[key(saved.depart, saved.ret)] && sederOk(saved.depart, saved.ret)) Object.assign(state, saved);
  else if (c) { state.depart = c.departDate; state.ret = c.returnDate; }
  else { state.depart = data.trip.departFrom; state.ret = addDays(data.trip.departFrom, data.trip.nightsMin); }
  history.replaceState(null, '', '#' + code);
  render();
}

function renderChips() {
  const codes = Object.keys(data.destinations);
  const prices = codes.map((c) => cheapestOf(c)?.price ?? Infinity);
  const min = Math.min(...prices);
  $('#dests').innerHTML = codes.map((c, i) => {
    const d = data.destinations[c];
    return `<button class="chip ${c === state.dest ? 'active' : ''}" data-dest="${c}">${d.flag} ${esc(d.name)}<small>${prices[i] < Infinity ? `${ils(prices[i])} לאדם` : '—'}${prices[i] === min && codes.length > 1 ? ' 🏷️' : ''}</small></button>`;
  }).join('');
}

function sparkline(points) {
  if (points.length < 2) return '<div class="muted small">ההיסטוריה תתמלא עם כל סריקה.</div>';
  const w = 320, h = 70, ps = points.map((p) => p.price), lo = Math.min(...ps), hi = Math.max(...ps), span = hi - lo || 1;
  const xy = points.map((p, i) => `${(i / (points.length - 1)) * w},${h - 6 - ((p.price - lo) / span) * (h - 12)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" class="spark" preserveAspectRatio="none"><polyline points="${xy}" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
    <div class="spark-axis muted small"><span>${ils(hi)} מקס׳</span><span>${ils(lo)} מינ׳</span></div>`;
}

function heatmap() {
  const d = destData(), t = data.trip, prices = Object.values(d.matrix).map((v) => v.price);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const nightsCols = []; for (let n = t.nightsMin; n <= t.nightsMax; n++) nightsCols.push(n);
  let rows = '';
  for (let dep = t.departFrom; dep <= t.departTo; dep = addDays(dep, 1)) {
    const holiday = t.holidayStart && dep >= t.holidayStart && dep <= t.holidayEnd;
    const off = state.seder && sederRule() && dep > sederRule().lastDeparture;
    rows += `<tr class="${holiday ? 'holiday' : ''}${off ? ' off' : ''}"><th>${wd(dep)} ${dm(dep)}${dep === t.holidayStart ? ' 🍷' : ''}</th>`;
    for (const n of nightsCols) {
      const r = addDays(dep, n), v = d.matrix[key(dep, r)];
      const sel = dep === state.depart && r === state.ret;
      if (!v) { rows += `<td class="empty ${sel ? 'sel' : ''}" data-d="${dep}" data-r="${r}">—</td>`; continue; }
      const f = hi === lo ? 0 : (v.price - lo) / (hi - lo);
      rows += `<td class="${sel ? 'sel' : ''}${v.price === lo ? ' min' : ''}" style="--f:${f.toFixed(3)}" data-d="${dep}" data-r="${r}">${ils(v.price)}</td>`;
    }
    rows += '</tr>';
  }
  return `<table class="heat"><thead><tr><th>יציאה \\ לילות</th>${nightsCols.map((n) => `<th>${n}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
}

function render() {
  const d = destData(), app = $('#app');
  renderChips();
  $('#updated').textContent = `עודכן ${ago(data.generatedAt)} · ${new Date(data.generatedAt).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })} · עד עצירה אחת`;
  app.innerHTML = '';
  if (data.mode === 'demo') app.insertAdjacentHTML('beforeend', `<div class="banner">⚠️ <b>מצב דמו</b> – המחירים להמחשה בלבד. אחרי שמוסיפים מפתחות API (ראו README) המערכת עוברת למחירים אמיתיים.</div>`);
  app.insertAdjacentHTML('beforeend', `<section class="card controls">
    <div class="stepper"><span>נוסעים</span><button data-pax="-1" aria-label="פחות נוסעים">−</button><b>${state.travelers} ${state.travelers === 1 ? 'מבוגר' : 'מבוגרים'}</b><button data-pax="1" aria-label="עוד נוסע">+</button></div>
    ${sederRule() ? `<label class="switch"><input type="checkbox" id="seder" ${state.seder ? 'checked' : ''}><span>🍷 ליל הסדר בחו״ל <span class="muted small">(יציאה עד ${dm(sederRule().lastDeparture)})</span></span></label>` : ''}
  </section>`);
  const view = viewOf(state.dest);
  const cheapest = byFp(view.cheapestFp);
  if (!cheapest) { app.insertAdjacentHTML('beforeend', `<div class="card">לא נמצאו עדיין טיסות עם עד עצירה אחת ל${esc(d.name)} בטווח התאריכים.</div>`); return; }

  // 1. cheapest
  const hero = document.createElement('section');
  hero.innerHTML = `<h2>הכי זול ל${esc(d.name)} ${d.flag}${state.seder && sederRule() ? ' · כולל ליל הסדר בחו״ל' : ''}</h2>`;
  const heroBadges = [];
  if (d.lowestEver && cheapest.price <= d.lowestEver.price) heroBadges.push(['שפל של כל הזמנים', 'good']);
  if (d.insights && !d.insights.demo && d.insights.level) heroBadges.push([{ low: 'מחיר נמוך לפי Google', typical: 'מחיר רגיל לפי Google', high: 'מחיר גבוה לפי Google' }[d.insights.level] || d.insights.level, d.insights.level === 'low' ? 'good' : d.insights.level === 'high' ? 'bad' : '']);
  hero.append(offerCard(cheapest, { hero: true, badges: heroBadges }));
  app.append(hero);

  // 2. date player
  const sec = document.createElement('section');
  sec.className = 'card dates';
  const nights = diffDays(state.depart, state.ret);
  const exact = d.matrix[key(state.depart, state.ret)];
  const flexBest = state.flex ? bestInFlex(state.depart, state.ret, state.flex) : null;
  const inRange = nights >= data.trip.nightsMin && nights <= data.trip.nightsMax;
  sec.innerHTML = `<h2>🎛️ לשחק עם התאריכים</h2>
    <div class="stepper"><span>יציאה</span><button data-step="depart" data-v="-1">−</button><label class="date"><b>${wd(state.depart)} ${dm(state.depart)}</b><input type="date" id="in-depart" value="${state.depart}" min="${data.trip.departFrom}" max="${data.trip.departTo}" aria-label="תאריך יציאה"></label><button data-step="depart" data-v="1">+</button></div>
    <div class="stepper"><span>חזרה</span><button data-step="ret" data-v="-1">−</button><label class="date"><b>${wd(state.ret)} ${dm(state.ret)}</b><input type="date" id="in-ret" value="${state.ret}" min="${addDays(data.trip.departFrom, data.trip.nightsMin)}" max="${addDays(data.trip.departTo, data.trip.nightsMax)}" aria-label="תאריך חזרה"></label><button data-step="ret" data-v="1">+</button></div>
    <div class="muted small">טווח: יציאה ${dm(data.trip.departFrom)}–${dm(data.trip.departTo)}, חזרה עד ${dm(addDays(data.trip.departTo, data.trip.nightsMax))}. לחיצה על התאריך פותחת לוח שנה.</div>
    <div class="seg"><span>לילות</span>${[data.trip.nightsMin, Math.round((data.trip.nightsMin + data.trip.nightsMax) / 2), data.trip.nightsMax].filter((v, i, a) => a.indexOf(v) === i).map((n) => `<button data-nights="${n}" class="${n === nights ? 'on' : ''}">${n}</button>`).join('')}<span class="muted small">(${nights})</span></div>
    <div class="seg"><span>גמישות</span>${[0, 1, 2, 3].map((f) => `<button data-flex="${f}" class="${f === state.flex ? 'on' : ''}">${f ? '±' + f : 'מדויק'}</button>`).join('')}</div>
    <div class="result">${!inRange ? `<span class="muted">מחוץ לטווח ${data.trip.nightsMin}–${data.trip.nightsMax} לילות</span>` : exact ? `בתאריכים האלה: <b class="big">${ils(exact.price)}</b> לאדם <span class="diff ${exact.price > cheapest.price ? 'up' : ''}">${exact.price > cheapest.price ? `<bdi dir="ltr">+${ils(exact.price - cheapest.price)}</bdi> מהזול ביותר` : 'הזול ביותר!'}</span>` : '<span class="muted">אין עדיין מחיר לשילוב הזה</span>'}
      ${flexBest && (!exact || flexBest.price < exact.price) ? `<div class="flex-tip">💡 בגמישות ±${state.flex}: <b>${ils(flexBest.price)}</b> ב-${wd(flexBest.d)} ${dm(flexBest.d)} – ${wd(flexBest.r)} ${dm(flexBest.r)}${exact ? ` (חיסכון ${ils(exact.price - flexBest.price)})` : ''} <button class="link" data-apply="${flexBest.d}|${flexBest.r}">החל</button></div>` : ''}</div>`;
  app.append(sec);
  const selFp = (flexBest && (!exact || flexBest.price < exact.price)) ? flexBest.fp : exact?.fp;
  const selOffer = selFp && byFp(selFp);
  if (selOffer && selOffer.fingerprint !== cheapest.fingerprint) sec.append(offerCard(selOffer, { title: 'הטיסה הזולה לבחירה שלך', compareTo: cheapest.price }));

  // 3. heatmap
  const hm = document.createElement('section');
  hm.className = 'card';
  hm.innerHTML = `<h2>📅 לוח מחירים</h2><div class="muted small">לחיצה על משבצת בוחרת תאריכים. ${data.trip.holidayStart ? `פסח: ${dm(data.trip.holidayStart)}–${dm(data.trip.holidayEnd)} (מסומן) · 🍷 ערב החג` : ''}</div>${heatmap()}<div class="muted small">נבדקו ${d.combosCovered}/${d.combosTotal} שילובי תאריכים</div>`;
  app.append(hm);

  // 4. top 3
  const top = document.createElement('section');
  top.innerHTML = `<h2>🏆 3 הטיסות הטובות ביותר</h2><div class="muted small explain">ההשוואה בין כל מנועי החיפוש והספקים. הדירוג לפי מחיר, זמן טיסה ואיכות העצירה. כפתור "להזמנה" מוביל לטיסה עצמה אצל הספק הזול.</div>`;
  const top3 = view.top3Fp.map(byFp).filter(Boolean);
  const fastest = Math.min(...top3.map((o) => o.totalDurationMin || Infinity));
  top3.forEach((o, i) => {
    const b = [[`#${i + 1}`, 'rank']];
    if (o.fingerprint === cheapest.fingerprint) b.push(['הכי זול', 'good']);
    if (o.totalDurationMin === fastest && top3.length > 1) b.push(['הכי קצר', '']);
    if (o.maxStops === 0) b.push(['ישירה', 'good']);
    top.append(offerCard(o, { badges: b, compareTo: cheapest.price }));
  });
  app.append(top);

  // 5. history
  const hs = document.createElement('section');
  hs.className = 'card';
  const ins = d.insights;
  hs.innerHTML = `<h2>📉 מגמת המחיר</h2>${sparkline(d.history)}
    ${d.lowestEver ? `<div>שפל כל הזמנים: <b>${ils(d.lowestEver.price)}</b> <span class="muted small">(${ago(d.lowestEver.foundAt)})</span></div>` : ''}
    ${ins && ins.typicalLow ? `<div class="muted small">טווח מחיר טיפוסי${ins.demo ? ' (דמו)' : ' לפי Google'}: ${ils(ins.typicalLow)}–${ils(ins.typicalHigh)}</div>` : ''}`;
  app.append(hs);

  // 6. status
  const st = document.createElement('section');
  st.className = 'card status small';
  st.innerHTML = `<h2>⚙️ סטטוס המערכת</h2>
    <div>מקורות מחיר: <b>${data.providers.map(esc).join(', ')}</b></div>
    <div>התראות: ${data.channels.length ? `<b>${data.channels.map(esc).join(', ')}</b>` : '<span class="bad-text">לא הוגדרו עדיין</span>'} · תזכורת בכל יום חמישי</div>
    <div>מוצא: ${esc(data.origin)} · המחירים לאדם (נבדקו ל-${data.passengers.adults} מבוגרים) · עד עצירה אחת · ${data.trip.nightsMin}–${data.trip.nightsMax} לילות</div>
    <div id="push-box"></div>
    ${data.errors?.length ? `<details><summary>${data.errors.length} שגיאות בסריקה האחרונה</summary><pre>${esc(data.errors.join('\n'))}</pre></details>` : ''}`;
  app.append(st);
  renderPush();
}

// ---------- iPhone push (no app needed: Add to Home Screen → enable) ----------
const b64ToBytes = (b) => { const s = atob((b + '='.repeat((4 - (b.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function renderPush(extra = '') {
  const box = $('#push-box');
  if (!box || !data.vapidPublicKey) return;
  const secretsUrl = data.repo ? `https://github.com/${data.repo}/settings/secrets/actions` : null;
  let html = '<h2 class="mt">🔔 התראות לנייד</h2>';
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    html += /iPhone|iPad/.test(navigator.userAgent) && !standalone()
      ? '<div>כדי לקבל התראות באייפון בלי להוריד אפליקציה: בספארי לוחצים על כפתור השיתוף ⬆️ ← <b>"הוסף למסך הבית"</b>, פותחים את האפליקציה מהאייקון וחוזרים לכאן.</div>'
      : '<div class="muted">הדפדפן הזה לא תומך בהתראות. באייפון: ספארי ← הוסף למסך הבית.</div>';
  } else {
    html += `<button class="btn book" id="push-on">הפעל התראות במכשיר הזה</button>`;
  }
  box.innerHTML = html + extra + (secretsUrl ? '' : '');
}
async function enablePush() {
  try {
    if ((await Notification.requestPermission()) !== 'granted') return renderPush('<div class="bad-text">ההרשאה להתראות לא אושרה.</div>');
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(data.vapidPublicKey) }));
    const json = JSON.stringify(sub);
    const url = data.repo ? `https://github.com/${data.repo}/settings/secrets/actions` : '';
    renderPush(`<div class="push-ok">✅ המכשיר רשום. צעד אחרון (פעם אחת): להעתיק את הקוד ולשמור אותו ב-GitHub כ-Secret בשם <b>PUSH_SUBSCRIPTIONS</b>. מכשיר נוסף (למשל של אשתך) = עוד שורה באותו Secret.</div>
      <textarea readonly id="sub-json" rows="3">${esc(json)}</textarea>
      <button class="btn" id="copy-sub">העתק קוד</button> ${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">פתח את הגדרות ה-Secrets</a>` : ''}`);
  } catch (e) { renderPush(`<div class="bad-text">שגיאה: ${esc(e.message)}</div>`); }
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button, td[data-d]');
  if (t?.closest('form.inline')) return; // booking form submits by itself
  if (!t || !data) return;
  if (t.dataset.dest) { window.scrollTo({ top: 0 }); return selectDest(t.dataset.dest); }
  if (t.dataset.step) {
    const v = +t.dataset.v;
    if (t.dataset.step === 'depart') { state.depart = addDays(state.depart, v); state.ret = addDays(state.ret, v); }
    else state.ret = addDays(state.ret, v);
  }
  if (t.dataset.nights) state.ret = addDays(state.depart, +t.dataset.nights);
  if (t.dataset.flex) state.flex = +t.dataset.flex;
  if (t.dataset.apply) [state.depart, state.ret] = t.dataset.apply.split('|');
  if (t.dataset.d) { state.depart = t.dataset.d; state.ret = t.dataset.r; document.querySelector('.dates')?.scrollIntoView({ behavior: 'smooth' }); }
  if (t.id === 'refresh') return load();
  if (t.id === 'push-on') return enablePush();
  if (t.id === 'copy-sub') { navigator.clipboard?.writeText($('#sub-json').value).then(() => (t.textContent = 'הועתק ✓'), () => $('#sub-json').select()); return; }
  if (t.dataset.pax) state.travelers = Math.min(9, Math.max(1, state.travelers + +t.dataset.pax));
  if (t.closest('form')) return;
  save(); render();
});

document.addEventListener('change', (e) => {
  if (!data) return;
  const t = e.target;
  if (t.id === 'seder') { state.seder = t.checked; const c = cheapestOf(state.dest); if (c && !sederOk(state.depart, state.ret)) { state.depart = c.departDate; state.ret = c.returnDate; } }
  else if (t.id === 'in-depart' && t.value) { const n = diffDays(state.depart, state.ret); state.depart = t.value; state.ret = addDays(t.value, n); }
  else if (t.id === 'in-ret' && t.value) state.ret = t.value;
  else return;
  save(); render();
});

async function load() {
  $('#refresh').classList.add('spin');
  try {
    const r = await fetch(`data/latest.json?t=${Date.now()}`);
    data = await r.json();
    state.flex = +store.get('flex', 2);
    state.travelers = +store.get('travelers', data.defaultTravelers || 2);
    state.seder = store.get('seder', data.trip.sederAbroad?.enabledByDefault ?? false);
    const want = location.hash.slice(1);
    selectDest(data.destinations[want] ? want : state.dest && data.destinations[state.dest] ? state.dest : data.defaultDestination);
  } catch (err) {
    $('#app').innerHTML = `<div class="card">שגיאה בטעינת הנתונים: ${esc(err.message)}</div>`;
  } finally { $('#refresh').classList.remove('spin'); }
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
load();
