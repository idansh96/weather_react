// Helpers shared by all providers: build a normalized offer object.
import { diffDays } from '../lib/dates.mjs';

export const minutesBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 60000);

/** segments: [{from,to,dep,arr,carrier,flightNo}] with dep/arr ISO local-ish strings. */
export function legFromSegments(segments, totalDurationMin) {
  const layovers = [];
  for (let i = 1; i < segments.length; i++) {
    const prev = segments[i - 1], cur = segments[i];
    const durationMin = minutesBetween(prev.arr, cur.dep);
    layovers.push({ airport: cur.from, durationMin, overnight: prev.arr.slice(0, 10) !== cur.dep.slice(0, 10) });
  }
  return {
    stops: Math.max(0, segments.length - 1),
    durationMin: totalDurationMin ?? (segments.length ? minutesBetween(segments[0].dep, segments.at(-1).arr) : null),
    via: layovers.map((l) => l.airport),
    layovers,
    segments,
    departTime: segments[0]?.dep?.slice(11, 16) || null,
    arriveTime: segments.at(-1)?.arr?.slice(11, 16) || null,
  };
}

export function makeOffer({ destCode, origin, destination, departDate, returnDate, price, airlines, outbound, inbound, source }) {
  const flights = (leg) => (leg?.segments || []).map((s) => `${s.carrier}${s.flightNo}`).join('-');
  const fpParts = flights(outbound) ? [flights(outbound), flights(inbound)] : [airlines.join('+'), outbound?.stops, inbound?.stops, outbound?.departTime];
  const totalDurationMin = (outbound?.durationMin || 0) + (inbound?.durationMin || 0);
  return {
    destCode,
    origin,
    destination,
    departDate,
    returnDate,
    nights: diffDays(departDate, returnDate),
    price: Math.round(price),
    airlines: [...new Set(airlines.filter(Boolean))],
    outbound,
    inbound,
    maxStops: Math.max(outbound?.stops ?? 0, inbound?.stops ?? 0),
    totalDurationMin,
    fingerprint: [destination, departDate, returnDate, ...fpParts].join('|'),
    sources: [{ ...source, price: Math.round(price), checkedAt: source.checkedAt || new Date().toISOString() }],
  };
}

export async function fetchJson(url, opts = {}, { retries = 2, timeoutMs = 45000 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
      const text = await r.text();
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}: ${text.slice(0, 200)}`);
      if (!r.ok) { const e = new Error(`HTTP ${r.status}: ${text.slice(0, 300)}`); e.fatal = true; throw e; }
      return JSON.parse(text);
    } catch (e) {
      lastErr = e;
      if (e.fatal) break;
      await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
    }
  }
  throw lastErr;
}

let fxCache;
/** Returns multiplier to convert `from` currency into ILS. */
export async function fxToIls(from) {
  if (!from || from.toUpperCase() === 'ILS') return 1;
  fxCache ??= {};
  if (fxCache[from]) return fxCache[from];
  const fallback = { USD: 3.6, EUR: 3.95, GBP: 4.6 };
  try {
    const j = await fetchJson(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=ILS`, {}, { retries: 1, timeoutMs: 10000 });
    fxCache[from] = j.rates.ILS;
  } catch {
    console.warn(`[fx] could not fetch ${from}->ILS, using fallback`);
    fxCache[from] = fallback[from] ?? 3.7;
  }
  return fxCache[from];
}
