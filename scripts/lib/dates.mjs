// Date helpers – everything is plain YYYY-MM-DD strings (no time zones involved).

export function addDays(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function diffDays(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

export function comboKey(depart, ret) {
  return `${depart}|${ret}`;
}

/** All (depart, return) pairs inside the configured window. */
export function buildCombos(trip) {
  const combos = [];
  for (let d = trip.departFrom; d <= trip.departTo; d = addDays(d, 1)) {
    for (let n = trip.nightsMin; n <= trip.nightsMax; n++) {
      const r = addDays(d, n);
      combos.push({ depart: d, ret: r, nights: n, key: comboKey(d, r) });
    }
  }
  return combos;
}

export function inWindow(trip, depart, ret) {
  if (depart < trip.departFrom || depart > trip.departTo) return false;
  const n = diffDays(depart, ret);
  return n >= trip.nightsMin && n <= trip.nightsMax;
}
