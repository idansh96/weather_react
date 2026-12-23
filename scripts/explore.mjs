#!/usr/bin/env node
// Manual research tool (workflow "Explore fares"): prints compact Google Flights results to the log.
// Usage: EXPLORE='[{"name":"x","engine":"google_flights_calendar","departure_id":"TLV",...}]' node scripts/explore.mjs
import { fetchJson } from './providers/common.mjs';
const key = process.env.SERPAPI_KEY;
const jobs = JSON.parse(process.env.EXPLORE);
const show = (j, engine) => {
  if (j.error) return `ERROR ${j.error}`;
  if (engine === 'google_flights_calendar') return (j.prices || []).map((p) => `${p.outbound_date?.slice(5)}${p.return_date ? `>${p.return_date.slice(5)}` : ''}=${p.price}`).join(' ') || `keys: ${Object.keys(j)}`;
  if (j.booking_options) return JSON.stringify({ bags: j.baggage_prices, options: j.booking_options.map((o) => o.together ? `${o.together.book_with}:${o.together.price}` : `SEPARATE ${o.departing?.book_with}:${o.departing?.price}+${o.returning?.book_with}:${o.returning?.price}`) });
  const all = [...(j.best_flights || []), ...(j.other_flights || [])].filter((f) => f.price).sort((a, b) => a.price - b.price);
  return `${all.length} results\n` + all.slice(0, 12).map((f) => `   ${f.price} ${f.flights.map((s) => `${s.departure_airport.id} ${s.departure_airport.time.slice(5)}>${s.arrival_airport.id} ${s.arrival_airport.time.slice(5)} ${s.flight_number}`).join(' | ')} (${f.total_duration}m)`).join('\n');
};
for (let i = 0; i < jobs.length; i += 5) {
  const out = await Promise.all(jobs.slice(i, i + 5).map(async ({ name, ...p }) => {
    const q = new URLSearchParams({ engine: 'google_flights', currency: 'ILS', gl: 'il', hl: 'en', adults: '2', ...p, api_key: key });
    try { return `## ${name}\n${show(await fetchJson(`https://serpapi.com/search.json?${q}`, {}, { retries: 0, timeoutMs: 90000 }), p.engine)}`; }
    catch (e) { return `## ${name}\nFAILED ${e.message.replaceAll(key, '***').slice(0, 300)}`; }
  }));
  console.log(out.join('\n'));
}
