// Duffel – prices straight from airline systems (NDC / GDS). This is the "airline site" price.
// Searching is free; you only pay Duffel if you book through it (we don't).
// Docs: https://duffel.com/docs/api/v2/offer-requests/create-offer-request
import { makeOffer, legFromSegments, fetchJson, fxToIls } from './common.mjs';

export const name = 'duffel';
// Duffel test tokens (duffel_test_...) return made-up airlines and prices, which must never appear as real offers.
export const enabled = () => {
  const token = process.env.DUFFEL_TOKEN;
  if (token?.startsWith('duffel_test_')) { console.warn('[duffel] ignored: DUFFEL_TOKEN is a test token, a live token is needed'); return false; }
  return Boolean(token);
};

const isoDurationToMin = (d) => {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(d || '');
  return m ? (+(m[1] || 0)) * 1440 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : null;
};

export async function searchCombo({ cfg, dest, combo, airport }) {
  const adults = cfg.passengers.adults || 1;
  const passengers = Array.from({ length: adults }, () => ({ type: 'adult' }));
  const body = { data: {
    slices: [
      { origin: cfg.origin, destination: airport, departure_date: combo.depart },
      { origin: airport, destination: cfg.origin, departure_date: combo.ret },
    ],
    passengers, cabin_class: cfg.cabin || 'economy', max_connections: cfg.maxStops,
  } };
  const j = await fetchJson('https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=25000', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.DUFFEL_TOKEN}`, 'Duffel-Version': 'v2', 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  }, { retries: 1, timeoutMs: 60000 });
  const offers = [];
  for (const o of (j.data?.offers || []).sort((a, b) => +a.total_amount - +b.total_amount).slice(0, 8)) {
    const legs = o.slices.map((s) => legFromSegments(s.segments.map((g) => ({
      from: g.origin.iata_code, to: g.destination.iata_code, dep: g.departing_at, arr: g.arriving_at,
      carrier: g.marketing_carrier?.iata_code, flightNo: g.marketing_carrier_flight_number, airlineName: g.marketing_carrier?.name,
    })), isoDurationToMin(s.duration)));
    if (legs.some((l) => l.stops > cfg.maxStops)) continue;
    const rate = await fxToIls(o.total_currency);
    offers.push(makeOffer({
      destCode: dest.code, origin: cfg.origin, destination: airport, departDate: combo.depart, returnDate: combo.ret,
      price: (+o.total_amount * rate) / adults, airlines: legs.flatMap((l) => l.segments.map((s) => s.carrier)), outbound: legs[0], inbound: legs[1],
      source: { provider: name, label: `${o.owner?.name || 'Airline'} (מחיר ישיר)`, kind: 'airline', url: null },
    }));
  }
  return { offers };
}
