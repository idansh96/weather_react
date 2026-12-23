// Google Flights (live) via SerpApi. Shows the real current price and – for the best deal –
// the list of booking options: airline website vs. online travel agencies.
// Docs: https://serpapi.com/google-flights-api
import { makeOffer, legFromSegments, fetchJson } from './common.mjs';

export const name = 'serpapi';
export const enabled = () => Boolean(process.env.SERPAPI_KEY);

const BASE = 'https://serpapi.com/search.json';

/** Plan and remaining quota (Account API; does not use up a search). Logs are public: never log the email or the key. */
export async function accountInfo() {
  const j = await fetchJson(`https://serpapi.com/account.json?${new URLSearchParams({ api_key: process.env.SERPAPI_KEY })}`, {}, { retries: 1, timeoutMs: 15000 });
  return { plan: j.plan_name, monthlyPrice: j.plan_monthly_price, perMonth: j.searches_per_month, left: j.total_searches_left, usedThisMonth: j.this_month_usage, perHour: j.account_rate_limit_per_hour };
}

const calls = { n: 0 };
async function query(params) {
  calls.n++;
  const j = await fetchJson(`${BASE}?${new URLSearchParams({ ...params, api_key: process.env.SERPAPI_KEY })}`, {}, { retries: 0, timeoutMs: 90000 });
  if (j.error && !/hasn't returned any results/i.test(j.error)) throw new Error(j.error);
  return j;
}
const common = (cfg) => ({ currency: 'ILS', gl: 'il', hl: 'en', adults: String(cfg.passengers.adults || 1) });
const STOPS = { 0: '1', 1: '2', 2: '3' }; // our "at most N stops" -> Google's filter value

function baseParams(cfg, dest, combo, stops) {
  return {
    engine: 'google_flights', ...common(cfg), departure_id: cfg.origin, arrival_id: dest.airports.join(','),
    outbound_date: combo.depart, return_date: combo.ret, type: '1', stops: STOPS[stops],
    show_hidden: 'true', deep_search: 'true', // without these Google leaves many (often the cheapest) flights out
  };
}

/** One search = the cheapest price for every departure day, for one airport, trip length and stop limit. */
export async function calendar({ cfg, airport, nights, stops }) {
  const j = await query({
    engine: 'google_flights_calendar', ...common(cfg), departure_id: cfg.origin, arrival_id: airport,
    date_range_start: cfg.trip.departFrom, date_range_end: cfg.trip.departTo, round_trip_days: String(nights), stops: STOPS[stops],
  });
  return Object.fromEntries((j.prices || []).filter((p) => p.price && p.return_date).map((p) => [`${p.outbound_date}|${p.return_date}`, Math.round(perAdult(cfg, p.price))]));
}

const toSegments = (flights) => (flights || []).map((f) => {
  const [carrier, num] = (f.flight_number || '').split(' ');
  return { from: f.departure_airport?.id, to: f.arrival_airport?.id, dep: f.departure_airport?.time?.replace(' ', 'T'), arr: f.arrival_airport?.time?.replace(' ', 'T'), carrier, flightNo: num || '', airlineName: f.airline };
});

const perAdult = (cfg, total) => total / (cfg.passengers.adults || 1);

/** Every outbound flight for one date pair. `stops` = the most stops allowed in each direction. */
export async function searchCombo({ cfg, dest, combo, stops }) {
  const j = await query(baseParams(cfg, dest, combo, stops));
  const all = [...(j.best_flights || []), ...(j.other_flights || [])];
  const offers = all.filter((f) => f.price && (f.flights?.length || 9) - 1 <= stops).map((f) => {
    const segs = toSegments(f.flights);
    const outbound = legFromSegments(segs, f.total_duration);
    const o = makeOffer({
      destCode: dest.code, origin: cfg.origin, destination: segs.at(-1)?.to || dest.airports[0],
      departDate: combo.depart, returnDate: combo.ret, price: perAdult(cfg, f.price), airlines: segs.map((s) => s.carrier), outbound,
      inbound: { stops, durationMin: outbound.durationMin, via: [], layovers: [], segments: [], estimated: true },
      source: { provider: name, label: 'Google Flights', kind: 'meta', url: j.search_metadata?.google_flights_url },
    });
    o.maxStops = stops; // the return flight is not known yet, only that it respects the limit
    o.stopLimit = stops;
    o.fingerprint += `|s${stops}`;
    o._departureToken = f.departure_token;
    return o;
  });
  const pi = j.price_insights;
  const insights = pi ? { level: pi.price_level, typicalLow: pi.typical_price_range?.[0] && perAdult(cfg, pi.typical_price_range[0]), typicalHigh: pi.typical_price_range?.[1] && perAdult(cfg, pi.typical_price_range[1]), lowest: pi.lowest_price && perAdult(cfg, pi.lowest_price), combo: combo.key } : null;
  return { offers, insights };
}

/** ["1 free carry-on", "2 free checked bags"] -> { carry: 1, checked: 2 } per passenger. null = the seller does not say. */
export function parseBags(list) {
  const out = { carry: null, checked: null };
  for (const x of list || []) {
    const kind = /carry/i.test(x) ? 'carry' : /checked/i.test(x) ? 'checked' : null;
    if (!kind) continue;
    const free = x.match(/(\d+)\s+free/i);
    if (free) out[kind] = +free[1];
    else if (/^\s*no\b/i.test(x) || /fee|[$₪€]|ILS|USD/i.test(x)) out[kind] = 0;
  }
  return out;
}

/** Google's list price is sometimes lower than every seller's real price: then the sellers win. */
export function correctListPrice(offer) {
  const g = offer.sources.find((s) => s.label === 'Google Flights'), sellers = offer.sources.filter((s) => s.kind !== 'meta');
  if (!g || !sellers.length) return offer;
  const min = Math.min(...sellers.map((s) => s.price)), list = g.listPrice ?? g.price;
  if (min > list * 1.005) { g.listPrice = list; g.price = min; }
  offer.price = Math.min(...offer.sources.map((s) => s.price));
  return offer;
}

/** Same flight, same Google price as last time: keep the sellers we already found instead of losing them. */
export function keepKnownSellers(offer, prev, now = Date.now()) {
  const google = (o) => o.sources.find((s) => s.label === 'Google Flights');
  const age = now - Date.parse(prev?.bookingOptionsChecked);
  if (!(age < 5 * 864e5) || (google(prev)?.listPrice ?? google(prev)?.price) !== google(offer)?.price) return offer;
  return correctListPrice(Object.assign(offer, {
    inbound: prev.inbound, totalDurationMin: prev.totalDurationMin, maxStops: prev.maxStops, airlines: prev.airlines,
    googleBookingUrl: prev.googleBookingUrl, bookingOptionsChecked: prev.bookingOptionsChecked,
    sources: [...offer.sources, ...prev.sources.filter((s) => s.label !== 'Google Flights')],
  }));
}

/** 2 extra calls: pick return flight, then fetch booking options (airline vs OTAs). Mutates the offer. */
export async function enrichWithBookingOptions({ cfg, dest, offer }) {
  if (!offer._departureToken) return offer;
  const combo = { depart: offer.departDate, ret: offer.returnDate };
  const base = baseParams(cfg, dest, combo, offer.stopLimit);
  const r = await query({ ...base, departure_token: offer._departureToken });
  const returns = [...(r.best_flights || []), ...(r.other_flights || [])].filter((f) => (f.flights?.length || 9) - 1 <= offer.stopLimit && f.price);
  const back = returns.sort((a, b) => a.price - b.price || a.total_duration - b.total_duration)[0];
  if (!back) return offer;
  const segs = toSegments(back.flights);
  offer.inbound = legFromSegments(segs, back.total_duration);
  offer.totalDurationMin = (offer.outbound?.durationMin || 0) + (offer.inbound?.durationMin || 0);
  offer.maxStops = Math.max(offer.outbound.stops, offer.inbound.stops);
  offer.airlines = [...new Set([...offer.airlines, ...segs.map((s) => s.carrier)])];
  if (!back.booking_token) return offer;
  const b = await query({ ...base, booking_token: back.booking_token });
  const googleUrl = b.search_metadata?.google_flights_url || null; // Google Flights page of this exact itinerary
  offer.googleBookingUrl = googleUrl;
  offer.sources = offer.sources.filter((s) => s.label === 'Google Flights'); // sellers are listed afresh below
  const airlineNames = new Set([...offer.outbound.segments, ...offer.inbound.segments].map((s) => s.airlineName?.toLowerCase()));
  for (const opt of b.booking_options || []) {
    const t = opt.together;
    if (!t?.price) continue;
    const isAirline = airlineNames.has(String(t.book_with || '').toLowerCase()) || /airline|airways|air /i.test(t.book_with || '');
    const req = t.booking_request;
    offer.sources.push({
      provider: name, label: t.book_with || 'Google option', kind: isAirline ? 'airline' : 'ota', price: Math.round(perAdult(cfg, t.price)),
      url: googleUrl,
      // POSTing this form opens the seller's own page with this exact flight already selected
      booking: req?.url && req?.post_data ? { url: req.url, post: req.post_data } : null,
      fare: t.option_title || null,
      bags: parseBags(t.baggage_prices),
      checkedAt: new Date().toISOString(),
    });
  }
  offer.bookingOptionsChecked = new Date().toISOString();
  return correctListPrice(offer);
}

// ---------- the daily scan ----------
const NIGHTS = (trip) => Array.from({ length: trip.nightsMax - trip.nightsMin + 1 }, (_, i) => trip.nightsMin + i);
const PROVIDER = { 1: 'serpapi', 2: 'serpapi2' }; // details are kept separately per stop limit
const googlePrice = (o) => { const g = o.sources.find((x) => x.label === 'Google Flights'); return g?.listPrice ?? g?.price ?? o.price; };
const hasBags = (o) => o.sources.some((s) => s.bags);

/** Turns the calendars into offers without flight details, and removes detailed offers the newer calendar proves outdated. */
export function applyCalendars({ cfg, dest, pool }) {
  const cals = Object.values(pool.cal?.[dest.code] || {});
  pool.entries = pool.entries.filter((e) => e.dest !== dest.code || (e.provider !== 'gcal' && !(PROVIDER[1] === e.provider || PROVIDER[2] === e.provider ? cals.some((c) =>
    c.stops === (e.provider === PROVIDER[2] ? 2 : 1) && c.airport === e.offer.destination && Date.parse(c.checkedAt) > Date.parse(e.checkedAt) + 6e4
    && c.prices[e.combo] && googlePrice(e.offer) < c.prices[e.combo] * 0.985) : false)));
  for (const c of cals) for (const [combo, price] of Object.entries(c.prices)) {
    const known = pool.entries.some((e) => e.dest === dest.code && e.combo === combo && e.provider !== 'gcal'
      && ((e.provider === PROVIDER[c.stops] && Date.parse(e.checkedAt) >= Date.parse(c.checkedAt)) // a full search of these dates is at least as recent
        || (e.offer.destination === c.airport && e.offer.maxStops <= c.stops && googlePrice(e.offer) <= price * 1.01)));
    if (known) continue;
    const [departDate, returnDate] = combo.split('|');
    const leg = () => ({ stops: c.stops, durationMin: null, via: [], layovers: [], segments: [], estimated: true });
    const o = makeOffer({ destCode: dest.code, origin: cfg.origin, destination: c.airport, departDate, returnDate, price, airlines: [], outbound: leg(), inbound: leg(),
      source: { provider: name, label: 'Google Flights', kind: 'meta', url: null, checkedAt: c.checkedAt } });
    Object.assign(o, { calendar: true, fingerprint: `${c.airport}|${combo}|cal${c.stops}` });
    pool.entries.push({ provider: 'gcal', dest: dest.code, combo, checkedAt: c.checkedAt, offer: o });
  }
}

/** Keeps the cheapest offers of a date pair, at most two per airline combination. */
function store({ pool, dest, combo, stops, offers, nowIso }) {
  const provider = PROVIDER[stops];
  const old = pool.entries.filter((e) => e.provider === provider && e.dest === dest.code && e.combo === combo.key);
  for (const o of offers) keepKnownSellers(o, old.find((e) => e.offer.fingerprint === o.fingerprint)?.offer);
  pool.entries = pool.entries.filter((e) => !old.includes(e));
  const perAirline = {};
  let n = 0;
  for (const o of offers) {
    const a = o.airlines.join();
    if (n >= 8 || (perAirline[a] || 0) >= 2) continue;
    perAirline[a] = (perAirline[a] || 0) + 1; n++;
    pool.entries.push({ provider, dest: dest.code, combo: combo.key, checkedAt: nowIso, offer: o });
  }
}

/**
 * Spends at most `budget` searches: price calendars first (all dates at once), then flight details and
 * sellers for the cheapest option of every scope that does not have them yet.
 * scopes: [(offer) => boolean], in order of importance.
 */
export async function scan({ cfg, dest, pool, budget, scopes, nowIso, errors, full = false }) {
  const start = calls.n, used = () => calls.n - start, now = Date.parse(nowIso);
  const cal = ((pool.cal ??= {})[dest.code] ??= {});
  const all = [2, 1].flatMap((stops) => NIGHTS(cfg.trip).flatMap((nights) => (cfg.providers.serpapi.calendarAirports || dest.airports).map((airport) => ({ stops, nights, airport, id: `${airport}|${nights}|${stops}` }))));
  const age = (j) => now - (Date.parse(cal[j.id]?.checkedAt) || 0);
  const stale = () => all.filter((j) => age(j) > 18 * 36e5).sort((a, b) => age(b) - age(a));
  const inParallel = async (list, fn) => { for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(fn)); };
  const refresh = (jobs) => inParallel(jobs, async (j) => {
    try {
      const prices = await calendar({ cfg, ...j });
      cal[j.id] = { ...j, checkedAt: nowIso, prices };
      console.log(`[serpapi] calendar ${j.id}: ${Object.keys(prices).length} dates, from ${Math.min(...Object.values(prices))}`);
    } catch (e) { errors.push(`serpapi-calendar/${j.id}: ${e.message}`); }
  });
  await refresh(stale().slice(0, full ? all.length : Math.max(1, budget - 3))); // 3 searches are kept for one flight's details
  applyCalendars({ cfg, dest, pool });

  const lowest = (o) => Math.min(...o.sources.map((x) => x.price));
  const mine = () => pool.entries.filter((e) => e.dest === dest.code).map((e) => e.offer).sort((a, b) => lowest(a) - lowest(b));
  const comboOf = (o) => ({ depart: o.departDate, ret: o.returnDate, key: `${o.departDate}|${o.returnDate}` });
  const details = async (o, stops, withSellers) => {
    const combo = comboOf(o);
    try {
      const { offers } = await searchCombo({ cfg, dest, combo, stops });
      offers.sort((a, b) => a.price - b.price || a.totalDurationMin - b.totalDurationMin);
      store({ pool, dest, combo, stops, offers, nowIso });
      console.log(`[serpapi] ${combo.key} up to ${stops} stops: ${offers.length} flights${offers[0] ? `, from ${offers[0].price}` : ''}`);
      const target = offers.find((x) => x.fingerprint === o.fingerprint) || offers[0]; // the flight that was asked about, if it is still sold
      if (withSellers && target) await enrichWithBookingOptions({ cfg, dest, offer: target });
    } catch (e) { errors.push(`serpapi/${combo.key}/${stops}: ${e.message}`); }
  };
  if (full) { // once: flight details for the cheapest return date of every departure day
    const best = new Map();
    for (const o of mine()) if (o.maxStops === 2 && !best.has(o.departDate)) best.set(o.departDate, o);
    await inParallel([...best.values()].filter((o) => o.calendar).slice(0, Math.max(0, budget - used() - 12)), (o) => details(o, 2, false));
    applyCalendars({ cfg, dest, pool });
  }
  const tried = new Set();
  // A real seller price can turn out higher than Google's list price, and then another flight becomes the
  // cheapest: keep going until the cheapest flight of every scope has been checked with its sellers.
  for (let round = 0; round < 3; round++) for (const stops of [2, 1]) for (const inScope of scopes) {
    if (used() + 3 > budget) break;
    const o = mine().find((x) => x.maxStops <= stops && inScope(x));
    if (!o || (hasBags(o) && now - Date.parse(o.bookingOptionsChecked) < 4 * 864e5)) continue;
    const id = `${o.fingerprint}|${stops}`;
    if (tried.has(id)) continue;
    tried.add(id);
    await details(o, stops, true);
    applyCalendars({ cfg, dest, pool });
  }
  if (budget > used()) { await refresh(stale().slice(0, budget - used())); applyCalendars({ cfg, dest, pool }); }
  for (const e of pool.entries) delete e.offer._departureToken;
  console.log(`[serpapi] ${used()} searches used`);
}

/** Other countries, for comparison only: one search a week for the main airport and the middle trip length. */
export async function scanOther({ cfg, dest, pool, nowIso, errors }) {
  const cal = ((pool.cal ??= {})[dest.code] ??= {});
  const tried = (pool.calTried ??= {});
  if (Date.parse(nowIso) - (Date.parse(tried[dest.code]) || 0) < 7 * 864e5) return;
  tried[dest.code] = nowIso;
  const j = { airport: dest.airports[0], nights: NIGHTS(cfg.trip)[Math.floor(NIGHTS(cfg.trip).length / 2)], stops: 2 };
  try {
    cal[`${j.airport}|${j.nights}|${j.stops}`] = { ...j, checkedAt: nowIso, prices: await calendar({ cfg, ...j }) };
    console.log(`[serpapi] calendar ${dest.code}: from ${Math.min(...Object.values(cal[`${j.airport}|${j.nights}|${j.stops}`].prices))}`);
  } catch (e) { errors.push(`serpapi-calendar/${dest.code}: ${e.message}`); }
}
