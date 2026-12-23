// "Attractiveness" = price + the value of your time + penalties for nasty layovers.
// Lower score is better. Price is always shown as-is; the score only orders the Top 3.

export function score(offer, cfg, minDurationMin) {
  const s = cfg.scoring || {};
  const perHour = s.shekelsPerExtraHour ?? 40;
  if (!offer.totalDurationMin) return Math.round(offer.price + 1000); // no flight details yet: do not recommend it over a known flight
  const extraHours = Math.max(0, (offer.totalDurationMin - (minDurationMin || offer.totalDurationMin)) / 60);
  let penalty = extraHours * perHour;
  for (const leg of [offer.outbound, offer.inbound]) {
    if (!leg) continue;
    for (const l of leg.layovers || []) {
      if (l.durationMin / 60 >= (s.longLayoverHours ?? 6)) penalty += s.longLayoverPenalty ?? 150;
      if (l.overnight) penalty += 60;
    }
  }
  return Math.round(offer.price + penalty);
}

/** Pick top-N offers by score, avoiding near-duplicates (same dates + same airline). */
export function pickTop(offers, n = 3) {
  const seen = new Set();
  const out = [];
  for (const o of [...offers].sort((a, b) => a.score - b.score)) {
    const k = `${o.departDate}|${o.returnDate}|${o.airlines.join(',')}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(o);
    if (out.length === n) break;
  }
  return out;
}

/** Merge offers describing the same itinerary coming from different sources. Keeps every source price. */
export function mergeOffers(offers) {
  const map = new Map();
  for (const o of offers) {
    const k = o.fingerprint;
    const prev = map.get(k);
    if (!prev) { map.set(k, { ...o, sources: [...o.sources] }); continue; }
    for (const src of o.sources) {
      const same = prev.sources.find((x) => x.provider === src.provider && x.label === src.label && (x.fare || null) === (src.fare || null));
      if (!same) prev.sources.push(src);
      else if (src.price < same.price) Object.assign(same, src);
    }
    if (!prev.googleBookingUrl && o.googleBookingUrl) prev.googleBookingUrl = o.googleBookingUrl;
    // richer itinerary details win
    if (!prev.outbound?.segments?.length && o.outbound?.segments?.length) {
      prev.outbound = o.outbound; prev.inbound = o.inbound; prev.totalDurationMin = o.totalDurationMin;
    }
  }
  for (const o of map.values()) {
    o.sources.sort((a, b) => a.price - b.price);
    o.price = o.sources[0].price;
    o.cheapestSource = o.sources[0].label;
  }
  return [...map.values()];
}
