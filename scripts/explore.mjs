#!/usr/bin/env node
// Manual research tool (workflow "Explore fares"): prints compact Google Flights results to the log.
// Usage: EXPLORE='[{"name":"x","engine":"google_flights_calendar","departure_id":"TLV",...}]' node scripts/explore.mjs
import { fetchJson } from './providers/common.mjs';
const key = process.env.SERPAPI_KEY;
const jobs = JSON.parse(process.env.EXPLORE);
const show = (j, engine) => {
  if (j.error) return `ERROR ${j.error}`;
  if (engine === 'google_flights_calendar') return (j.prices || []).map((p) => `${p.outbound_date?.slice(5)}${p.return_date ? `>${p.return_date.slice(5)}` : ''}=${p.price}`).join(' ') || `keys: ${Object.keys(j)}`;
  if (j.booking_options) return JSON.stringify({ bags: j.baggage_prices, fareBags: j.selected_flights?.map((f) => f.extensions?.filter((x) => /bag/i.test(x))), options: j.booking_options.map((o) => o.together ? `${o.together.book_with}:${o.together.price} ${o.together.option_title || ''} [${o.together.baggage_prices || 'no bag info'}] ${(o.together.extensions || []).filter((x) => /bag|carry/i.test(x))}` : `SEPARATE ${o.departing?.book_with}:${o.departing?.price}+${o.returning?.book_with}:${o.returning?.price}`) });
  const all = [...(j.best_flights || []), ...(j.other_flights || [])].filter((f) => f.price).sort((a, b) => a.price - b.price);
  return `${all.length} results\n` + all.slice(0, 12).map((f) => `   ${f.price} ${f.flights.map((s) => `${s.departure_airport.id} ${s.departure_airport.time.slice(5)}>${s.arrival_airport.id} ${s.arrival_airport.time.slice(5)} ${s.flight_number}`).join(' | ')} (${f.total_duration}m)`).join('\n');
};
/** Cheapest outbound -> cheapest return -> who sells it (3 searches). */
async function followCheapest(name, p) {
  const get = async (extra) => fetchJson(`https://serpapi.com/search.json?${new URLSearchParams({ engine: 'google_flights', currency: 'ILS', gl: 'il', hl: 'en', adults: '2', ...p, ...extra, api_key: key })}`, {}, { retries: 0, timeoutMs: 90000 });
  const best = (j) => [...(j.best_flights || []), ...(j.other_flights || [])].filter((f) => f.price).sort((a, b) => a.price - b.price || a.total_duration - b.total_duration)[0];
  try {
    const out = best(await get({})), backs = await get({ departure_token: out.departure_token }), back = best(backs);
    const b = await get({ booking_token: back.booking_token });
    const extra = JSON.stringify({ ext: [out.extensions, back.extensions], legExt: [...out.flights, ...back.flights].map((f) => f.extensions?.filter((x) => /separate|bag|ticket|self/i.test(x))) });
    return `## ${name} (follow)\nOUT ${show({ other_flights: [out] })}\nBACK ${show(backs)}\n${show(b)}\n${extra}\nfirst option: ${JSON.stringify(b.booking_options?.[0]).replace(/"post_data":"[^"]*"/g, '"post_data":"…"').slice(0, 900)}`;
  } catch (e) { return `## ${name} (follow)\nFAILED ${e.message.replaceAll(key, '***').slice(0, 300)}`; }
}
for (let i = 0; i < jobs.length; i += 5) {
  const out = await Promise.all(jobs.slice(i, i + 5).map(async ({ name, follow, ...p }) => {
    if (follow) return followCheapest(name, p);
    const q = new URLSearchParams({ engine: 'google_flights', currency: 'ILS', gl: 'il', hl: 'en', adults: '2', ...p, api_key: key });
    try { return `## ${name}\n${show(await fetchJson(`https://serpapi.com/search.json?${q}`, {}, { retries: 0, timeoutMs: 90000 }), p.engine)}`; }
    catch (e) { return `## ${name}\nFAILED ${e.message.replaceAll(key, '***').slice(0, 300)}`; }
  }));
  console.log(out.join('\n'));
}
