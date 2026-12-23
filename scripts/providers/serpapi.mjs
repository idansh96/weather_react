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

function baseParams(cfg, dest, combo) {
  return {
    engine: 'google_flights', departure_id: cfg.origin, arrival_id: dest.airports.join(','),
    outbound_date: combo.depart, return_date: combo.ret, type: '1', currency: 'ILS', hl: 'en', gl: 'il',
    adults: String(cfg.passengers.adults || 1),
    stops: cfg.maxStops <= 0 ? '1' : cfg.maxStops === 1 ? '2' : '3', api_key: process.env.SERPAPI_KEY,
  };
}

const toSegments = (flights) => (flights || []).map((f) => {
  const [carrier, num] = (f.flight_number || '').split(' ');
  return { from: f.departure_airport?.id, to: f.arrival_airport?.id, dep: f.departure_airport?.time?.replace(' ', 'T'), arr: f.arrival_airport?.time?.replace(' ', 'T'), carrier, flightNo: num || '', airlineName: f.airline };
});

const perAdult = (cfg, total) => total / (cfg.passengers.adults || 1);

export async function searchCombo({ cfg, dest, combo }) {
  const j = await fetchJson(`${BASE}?${new URLSearchParams(baseParams(cfg, dest, combo))}`);
  if (j.error && !/hasn't returned any results/i.test(j.error)) throw new Error(j.error);
  const all = [...(j.best_flights || []), ...(j.other_flights || [])];
  const offers = all.filter((f) => f.price && (f.flights?.length || 9) - 1 <= cfg.maxStops).map((f) => {
    const segs = toSegments(f.flights);
    const outbound = legFromSegments(segs, f.total_duration);
    const o = makeOffer({
      destCode: dest.code, origin: cfg.origin, destination: segs.at(-1)?.to || dest.airports[0],
      departDate: combo.depart, returnDate: combo.ret, price: perAdult(cfg, f.price), airlines: segs.map((s) => s.carrier), outbound,
      inbound: { stops: outbound.stops, durationMin: outbound.durationMin, via: [], layovers: [], segments: [], estimated: true },
      source: { provider: name, label: 'Google Flights', kind: 'meta', url: j.search_metadata?.google_flights_url },
    });
    o._departureToken = f.departure_token;
    return o;
  });
  const pi = j.price_insights;
  const insights = pi ? { level: pi.price_level, typicalLow: pi.typical_price_range?.[0] && perAdult(cfg, pi.typical_price_range[0]), typicalHigh: pi.typical_price_range?.[1] && perAdult(cfg, pi.typical_price_range[1]), lowest: pi.lowest_price && perAdult(cfg, pi.lowest_price), combo: combo.key } : null;
  return { offers, insights };
}

/** Same flight, same Google price as last time: keep the sellers we already found instead of losing them. */
export function keepKnownSellers(offer, prev, now = Date.now()) {
  const google = (o) => o.sources.find((s) => s.label === 'Google Flights');
  const age = now - Date.parse(prev?.bookingOptionsChecked);
  if (!(age < 5 * 864e5) || google(prev)?.price !== google(offer)?.price) return offer;
  return Object.assign(offer, {
    inbound: prev.inbound, totalDurationMin: prev.totalDurationMin, maxStops: prev.maxStops, airlines: prev.airlines,
    googleBookingUrl: prev.googleBookingUrl, bookingOptionsChecked: prev.bookingOptionsChecked,
    sources: [...offer.sources, ...prev.sources.filter((s) => s.label !== 'Google Flights')],
  });
}

/** 2 extra calls: pick return flight, then fetch booking options (airline vs OTAs). Mutates the offer. */
/** One extra call: the same search for 1 adult. Confirms that Google's price is the total for all adults. */
export async function priceBasisCheck({ cfg, dest, offer }) {
  const one = { ...cfg, passengers: { ...cfg.passengers, adults: 1 } };
  const { offers } = await searchCombo({ cfg: one, dest, combo: { depart: offer.departDate, ret: offer.returnDate, key: '' } });
  const same = offers.find((o) => o.fingerprint.split('|')[3] === offer.fingerprint.split('|')[3]);
  const google = offer.sources.find((s) => s.label === 'Google Flights')?.price ?? offer.price;
  return { perAdultFromSearchFor2: google, searchFor1: same?.price ?? null };
}

export async function enrichWithBookingOptions({ cfg, dest, offer }) {
  if (!offer._departureToken) return offer;
  const combo = { depart: offer.departDate, ret: offer.returnDate };
  const p = { ...baseParams(cfg, dest, combo), departure_token: offer._departureToken };
  const r = await fetchJson(`${BASE}?${new URLSearchParams(p)}`);
  const returns = [...(r.best_flights || []), ...(r.other_flights || [])].filter((f) => (f.flights?.length || 9) - 1 <= cfg.maxStops);
  const back = returns.sort((a, b) => a.price - b.price)[0];
  if (!back) return offer;
  const segs = toSegments(back.flights);
  offer.inbound = legFromSegments(segs, back.total_duration);
  offer.totalDurationMin = (offer.outbound?.durationMin || 0) + (offer.inbound?.durationMin || 0);
  offer.maxStops = Math.max(offer.outbound.stops, offer.inbound.stops);
  offer.airlines = [...new Set([...offer.airlines, ...segs.map((s) => s.carrier)])];
  if (!back.booking_token) return offer;
  const b = await fetchJson(`${BASE}?${new URLSearchParams({ ...baseParams(cfg, dest, combo), booking_token: back.booking_token })}`);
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
      checkedAt: new Date().toISOString(),
    });
  }
  offer.bookingOptionsChecked = new Date().toISOString();
  return offer;
}
