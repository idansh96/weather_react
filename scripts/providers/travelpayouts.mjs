// Travelpayouts / Aviasales Data API – free, cached prices found by Aviasales users in the last days.
// One call per airport per return-month gives the whole date matrix => cheap "wide scan".
// Docs: https://support.travelpayouts.com/hc/en-us/articles/203956163
import { inWindow, addDays } from '../lib/dates.mjs';
import { makeOffer, fetchJson } from './common.mjs';

export const name = 'travelpayouts';
export const enabled = () => Boolean(process.env.TRAVELPAYOUTS_TOKEN);

export async function scanDestination({ cfg, dest }) {
  const token = process.env.TRAVELPAYOUTS_TOKEN;
  const { departFrom, departTo } = cfg.trip;
  const depMonths = [...new Set([departFrom.slice(0, 7), departTo.slice(0, 7)])];
  const lastReturn = addDays(departTo, cfg.trip.nightsMax);
  const retMonths = [...new Set([addDays(departFrom, cfg.trip.nightsMin).slice(0, 7), lastReturn.slice(0, 7)])];
  const offers = [];
  const adults = cfg.passengers.adults + (cfg.passengers.children || 0);
  for (const airport of dest.airports) {
    for (const dm of depMonths) for (const rm of retMonths) {
      if (rm < dm) continue;
      const q = new URLSearchParams({
        origin: cfg.origin, destination: airport, departure_at: dm, return_at: rm,
        one_way: 'false', direct: 'false', sorting: 'price', limit: '1000', currency: 'ils', token,
      });
      let j;
      try { j = await fetchJson(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${q}`); }
      catch (e) { console.warn(`[travelpayouts] ${airport} ${dm}/${rm}: ${e.message}`); continue; }
      for (const t of j.data || []) {
        const dep = t.departure_at?.slice(0, 10), ret = t.return_at?.slice(0, 10);
        if (!dep || !ret || !inWindow(cfg.trip, dep, ret)) continue;
        if ((t.transfers ?? 0) > cfg.maxStops || (t.return_transfers ?? 0) > cfg.maxStops) continue;
        const outbound = { stops: t.transfers ?? 0, durationMin: t.duration_to ?? null, via: [], layovers: [], segments: [], departTime: t.departure_at.slice(11, 16), arriveTime: null };
        const inbound = { stops: t.return_transfers ?? 0, durationMin: t.duration_back ?? null, via: [], layovers: [], segments: [], departTime: t.return_at.slice(11, 16), arriveTime: null };
        offers.push(makeOffer({
          destCode: dest.code, origin: cfg.origin, destination: t.destination_airport || airport,
          departDate: dep, returnDate: ret, price: t.price * adults, airlines: [t.airline], outbound, inbound,
          source: { provider: name, label: 'Aviasales (מטמון)', kind: 'meta', url: t.link ? `https://www.aviasales.com${t.link}` : null },
        }));
      }
    }
  }
  return { offers, coveredAllCombos: true };
}
