// DEMO provider – synthetic but realistic-looking data so the app works before any API key is set.
// The UI shows a clear "דמו" banner whenever this provider produced the data.
import { buildCombos } from '../lib/dates.mjs';
import { makeOffer, legFromSegments } from './common.mjs';

export const name = 'demo';

function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// [airline, hub (null = direct), flight minutes TLV->hub, hub->dest, price factor, outbound dep hour]
const ROUTES = {
  VN: [['TK', 'IST', 140, 650, 1.0, 6], ['EK', 'DXB', 200, 430, 1.07, 23], ['FZ', 'DXB', 200, 420, 0.92, 1], ['EY', 'AUH', 190, 430, 1.03, 21], ['AI', 'DEL', 300, 290, 0.95, 18], ['HY', 'TAS', 270, 420, 0.88, 13]],
  TH: [['LY', null, 660, 0, 1.15, 23], ['TK', 'IST', 140, 590, 0.98, 6], ['EK', 'DXB', 200, 375, 1.04, 23], ['FZ', 'DXB', 200, 370, 0.9, 1], ['EY', 'AUH', 190, 375, 0.99, 21], ['HY', 'TAS', 270, 380, 0.86, 13]],
  PH: [['EK', 'DXB', 200, 510, 1.0, 23], ['EY', 'AUH', 190, 520, 0.97, 21], ['TK', 'IST', 140, 700, 1.02, 6], ['FZ', 'DXB', 200, 500, 0.9, 1]],
  ID: [['EK', 'DXB', 200, 560, 1.0, 23], ['TK', 'IST', 140, 720, 1.03, 6], ['EY', 'AUH', 190, 560, 0.96, 21], ['FZ', 'DXB', 200, 555, 0.92, 1]],
  LK: [['FZ', 'DXB', 200, 280, 0.9, 1], ['EY', 'AUH', 190, 260, 1.0, 21], ['EK', 'DXB', 200, 285, 1.05, 23], ['AI', 'DEL', 300, 230, 0.93, 18]],
  JP: [['TK', 'IST', 140, 690, 1.0, 6], ['KE', 'ICN', 690, 140, 1.08, 22], ['EK', 'DXB', 200, 590, 1.04, 23], ['EY', 'AUH', 190, 600, 0.98, 21], ['HY', 'TAS', 270, 560, 0.9, 13]],
};
const BASE = { VN: 4300, TH: 3600, PH: 5100, ID: 5300, LK: 3500, JP: 5900 };
const OTAS = ['Kiwi.com', 'Trip.com', 'Gotogate', 'Mytrip', 'eDreams'];
const AIRLINE_NAMES = { TK: 'Turkish Airlines', EK: 'Emirates', FZ: 'flydubai', EY: 'Etihad', AI: 'Air India', HY: 'Uzbekistan Airways', LY: 'El Al', KE: 'Korean Air' };

function season(depart) {
  const day = +depart.slice(8, 10);
  if (day >= 18 && day <= 21) return 1.2;  // right before the Seder – everybody flies
  if (day >= 15 && day <= 17) return 1.08;
  if (day <= 13) return 0.96;
  if (day >= 23) return 0.9;
  return 1.0;
}

const pad = (n) => String(n).padStart(2, '0');
function addMin(dateIso, hour, minutes) {
  const d = new Date(`${dateIso}T${pad(hour)}:00:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() + minutes);
  return d.toISOString().slice(0, 16);
}

function buildLeg(from, to, hub, dateIso, depHour, m1, m2, layoverMin, carrier, r) {
  const fn = () => String(100 + Math.floor(r() * 800));
  const dep1 = `${dateIso}T${pad(depHour)}:${pad(Math.floor(r() * 4) * 15)}`;
  if (!hub) return legFromSegments([{ from, to, dep: dep1, arr: addMin(dateIso, depHour, m1 + 300), carrier, flightNo: fn() }], m1);
  const arr1 = addMin(dateIso, depHour, m1);
  const dep2 = addMin(dateIso, depHour, m1 + layoverMin);
  const arr2 = addMin(dateIso, depHour, m1 + layoverMin + m2 + 240); // + time-zone shift for display
  return legFromSegments([
    { from, to: hub, dep: dep1, arr: arr1, carrier, flightNo: fn() },
    { from: hub, to, dep: dep2, arr: arr2, carrier, flightNo: fn() },
  ], m1 + layoverMin + m2);
}

export async function scanDestination({ cfg, dest, runSeed }) {
  const offers = [];
  const adults = cfg.passengers.adults + (cfg.passengers.children || 0);
  for (const combo of buildCombos(cfg.trip)) {
    for (const [carrier, hub, m1, m2, factor, depHour] of ROUTES[dest.code] || ROUTES.VN) {
      const r = rng(`${dest.code}|${combo.key}|${carrier}|${runSeed}`);
      const stable = rng(`${dest.code}|${combo.key}|${carrier}`);
      if (stable() < 0.25) continue; // not every airline flies every day
      const airport = dest.airports[Math.floor(stable() * dest.airports.length)];
      const weekendReturn = [5, 6].includes(new Date(combo.ret + 'T00:00:00Z').getUTCDay()) ? 1.04 : 1;
      const perPerson = BASE[dest.code] * season(combo.depart) * factor * weekendReturn * (0.93 + r() * 0.14) * (combo.nights === 15 ? 1 : 1.02);
      const out = buildLeg(cfg.origin, airport, hub, combo.depart, depHour, m1, m2, 90 + Math.floor(stable() * 8) * 60, carrier, stable);
      const back = buildLeg(airport, cfg.origin, hub, combo.ret, (depHour + 9) % 24, m2, m1, 80 + Math.floor(stable() * 6) * 60, carrier, stable);
      const price = Math.round((perPerson * adults) / 10) * 10;
      const o = makeOffer({
        destCode: dest.code, origin: cfg.origin, destination: airport, departDate: combo.depart, returnDate: combo.ret,
        price, airlines: [carrier], outbound: out, inbound: back,
        source: { provider: name, label: `${AIRLINE_NAMES[carrier] || carrier} (אתר החברה)`, kind: 'airline', url: null },
      });
      for (const ota of OTAS) {
        if (r() < 0.55) continue;
        const p = Math.round((price * (0.95 + r() * 0.12)) / 10) * 10;
        o.sources.push({ provider: name, label: ota, kind: 'ota', price: p, url: null, checkedAt: o.sources[0].checkedAt });
      }
      o.sources.push({ provider: name, label: 'Google Flights', kind: 'meta', price, url: null, checkedAt: o.sources[0].checkedAt });
      offers.push(o);
    }
  }
  return { offers, coveredAllCombos: true, insights: { level: 'typical', typicalLow: Math.round(BASE[dest.code] * 0.9 * adults), typicalHigh: Math.round(BASE[dest.code] * 1.25 * adults), demo: true } };
}
