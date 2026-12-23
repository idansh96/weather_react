#!/usr/bin/env node
// Main scan: collects prices from every configured provider, merges them, ranks them,
// writes public/data/*.json for the mobile app, and alerts on a new lowest price.
//
//   node scripts/search.mjs            live (uses whatever API keys exist; demo if none)
//   node scripts/search.mjs --demo     force demo data
//   node scripts/search.mjs --no-alerts
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildCombos, comboKey } from './lib/dates.mjs';
import { score, pickTop, mergeOffers } from './lib/scoring.mjs';
import { allAirlines, airlineName, learnAirlines } from './lib/links.mjs';
import { readJson, writeJson, ilsFmt } from './lib/store.mjs';
import { notify, configuredChannels, deviceIds } from './lib/notify.mjs';
import * as travelpayouts from './providers/travelpayouts.mjs';
import * as serpapi from './providers/serpapi.mjs';
import * as duffel from './providers/duffel.mjs';
import * as demo from './providers/demo.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'public', 'data');
const STATE = join(ROOT, 'state'); // not deployed: raw quotes pool + price history
const args = new Set(process.argv.slice(2));
const LIVE_MAX_AGE_H = 21 * 24; // every date pair is re-checked within ~18 days; the app shows when each price was checked

export const appUrl = () => process.env.APP_URL || (process.env.GITHUB_REPOSITORY
  ? `https://${process.env.GITHUB_REPOSITORY.split('/')[0].toLowerCase()}.github.io/${process.env.GITHUB_REPOSITORY.split('/')[1]}/`
  : 'http://localhost:8080/');

const dm = (iso) => `${+iso.slice(8, 10)}.${+iso.slice(5, 7)}`;
/** "₪3,890 לאדם · ₪7,780 לזוג" */
export const priceText = (perAdult, travelers = 2) => `${ilsFmt(perAdult)} לאדם${travelers > 1 ? ` · ${ilsFmt(perAdult * travelers)} ${travelers === 2 ? 'לזוג' : `ל-${travelers} נוסעים`}` : ''}`;
/** Seder night abroad: leave by the day before Passover eve, come back after it. */
export const sederOk = (trip, o) => !trip.sederAbroad || (o.departDate <= trip.sederAbroad.lastDeparture && o.returnDate >= trip.sederAbroad.firstReturn);
/** Inside the dates the user prefers: leave no earlier than, be back no later than. */
export const inPreferred = (trip, o) => Boolean(trip.preferred) && o.departDate >= trip.preferred.departFrom && o.returnDate <= trip.preferred.returnTo;
/** No very long wait on the way there. */
const comfortable = (o) => o.outbound?.durationMin > 0 && o.outbound.durationMin <= 26 * 60;
export const preferredText = (trip) => `${dm(trip.preferred.departFrom)}–${dm(trip.preferred.returnTo)}`;
export const offerLine = (o) => {
  const n = o.outbound?.via?.length ? o.outbound.stops : o.maxStops;
  const stops = `${o.calendar && n > 0 ? 'עד ' : ''}${n === 0 ? 'ישירה' : n === 1 ? 'עצירה אחת' : `${n} עצירות`}${o.outbound?.via?.length ? ` (${o.outbound.via.join('/')})` : ''}`;
  return [`${o.origin}→${o.destination}`, `${dm(o.departDate)}–${dm(o.returnDate)} (${o.nights} לילות)`, o.airlines.map(airlineName).join(' + '), stops].filter(Boolean).join(' | ');
};

/** Which combos (and airports) to spend a limited API budget on. */
function pickTasks({ combos, airports, budget, currentPrices, lastChecked, now }) {
  const units = airports ? combos.flatMap((c) => airports.map((a) => ({ ...c, airport: a, id: `${c.key}|${a}` }))) : combos.map((c) => ({ ...c, id: c.key }));
  const fresh = (u) => lastChecked[u.id] && now - Date.parse(lastChecked[u.id]) < 12 * 3600e3;
  const chosen = [];
  // a third of the budget: re-check the cheapest known combos (they are the ones that matter)
  const byPrice = units.filter((u) => !fresh(u) && currentPrices[u.key] != null).sort((a, b) => currentPrices[a.key] - currentPrices[b.key]);
  for (const u of byPrice) { if (chosen.length >= Math.ceil(budget / 3)) break; chosen.push(u); }
  // the rest: the stalest / never-checked combos, so over a few days the whole window is covered
  const byAge = units.filter((u) => !chosen.includes(u)).sort((a, b) => (Date.parse(lastChecked[a.id] || 0) || 0) - (Date.parse(lastChecked[b.id] || 0) || 0));
  for (const u of byAge) { if (chosen.length >= budget) break; chosen.push(u); }
  return chosen;
}

function slim(o) {
  const { _departureToken, ...rest } = o;
  return rest;
}

export async function run() {
  const cfg = await readJson(join(ROOT, 'config.json'));
  const pool = await readJson(join(STATE, 'pool.json'), { entries: [], lastChecked: {} });
  const history = await readJson(join(STATE, 'history.json'), { mode: null, dests: {} });
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const liveProviders = [travelpayouts, serpapi, duffel].filter((p) => p.enabled());
  const mode = args.has('--demo') || !liveProviders.length ? 'demo' : 'live';
  console.log(`mode=${mode} providers=${mode === 'demo' ? 'demo' : liveProviders.map((p) => p.name).join(',')}`);

  if (history.mode !== mode) { // switching demo<->live: start clean so demo prices never pollute real alerts
    pool.entries = []; pool.lastChecked = {}; pool.lastRun = {}; pool.serpSweeps = 0; history.dests = {}; history.mode = mode;
  }
  const replace = (provider, destCode, comboKeys, offers) => {
    const keys = comboKeys ? new Set(comboKeys) : null;
    pool.entries = pool.entries.filter((e) => !(e.provider === provider && e.dest === destCode && (!keys || keys.has(e.combo))));
    const perCombo = {};
    for (const offer of [...offers].sort((a, b) => a.price - b.price)) {
      const combo = comboKey(offer.departDate, offer.returnDate);
      if ((perCombo[combo] = (perCombo[combo] || 0) + 1) > 5) continue;
      pool.entries.push({ provider, dest: destCode, combo, checkedAt: nowIso, offer: slim(offer) });
    }
  };
  const errors = [];
  const insightsByDest = {};
  pool.lastRun ??= {};
  // paid/limited providers may run less often than the scan itself (protects the free monthly quota)
  const due = (p) => {
    const h = cfg.providers?.[p.name]?.minHoursBetweenRuns ?? 0;
    return p.enabled() && (!pool.lastRun[p.name] || now - Date.parse(pool.lastRun[p.name]) >= (h - 0.25) * 3600e3);
  };
  let serpLeft = null, serpPerHour = Infinity; // searches left this month / allowed per hour
  if (mode === 'live' && serpapi.enabled()) {
    try { const acc = await serpapi.accountInfo(); serpLeft = acc.left ?? 0; serpPerHour = acc.perHour || Infinity; console.log(`[serpapi] account ${JSON.stringify(acc)}`); }
    catch (e) { console.warn(`[serpapi] account check failed: ${e.message.replaceAll(process.env.SERPAPI_KEY, '***')}`); }
  }
  let serpDue = mode === 'live' && due(serpapi); const duffelDue = mode === 'live' && due(duffel);
  if (duffelDue) pool.lastRun.duffel = nowIso;
  const combos = buildCombos(cfg.trip);
  // Spread the monthly quota evenly over the days that are left until it renews.
  const serpCfg = cfg.providers?.serpapi || {};
  const force = mode === 'live' && serpapi.enabled() && process.env.FORCE_SCAN === '1';
  const firstScan = !pool.cal?.[cfg.defaultDestination]; // no price calendars yet: do one wide scan
  const today = new Date(now), reset = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + (today.getUTCDate() >= (serpCfg.quotaResetDay ?? 1) ? 1 : 0), serpCfg.quotaResetDay ?? 1));
  const daysLeft = Math.max(1, Math.ceil((reset - now) / 864e5));
  const full = firstScan && serpLeft >= 100;
  const serpBudget = full ? Math.min(40, serpPerHour) : force ? 20 : Math.min(serpCfg.maxCallsPerDay ?? 8, serpLeft ?? 0, Math.ceil((serpLeft ?? 0) / daysLeft));
  if (mode === 'live' && serpapi.enabled() && (full || force)) serpDue = true;
  if (serpDue && (serpLeft == null || serpLeft < serpBudget || serpBudget < 2)) { serpDue = false; console.warn(`[serpapi] skipped: ${serpLeft} searches left for ${daysLeft} days`); }
  if (serpDue) pool.lastRun.serpapi = nowIso;
  const runSeed = new Date(now).toISOString().slice(0, 13); // changes every hour => demo prices move a bit

  for (const dest of cfg.destinations.filter((d) => d.enabled)) {
    const isPrimary = dest.primary || dest.code === cfg.defaultDestination;
    if (mode === 'demo') {
      const r = await demo.scanDestination({ cfg, dest, runSeed });
      replace('demo', dest.code, null, r.offers);
      insightsByDest[dest.code] = r.insights;
      continue;
    }
    if (travelpayouts.enabled()) {
      try { const r = await travelpayouts.scanDestination({ cfg, dest }); replace('travelpayouts', dest.code, null, r.offers); console.log(`[travelpayouts] ${dest.code}: ${r.offers.length} offers`); }
      catch (e) { errors.push(`travelpayouts/${dest.code}: ${e.message}`); }
    }
    const currentPrices = {};
    for (const e of pool.entries.filter((x) => x.dest === dest.code)) currentPrices[e.combo] = Math.min(currentPrices[e.combo] ?? Infinity, ...e.offer.sources.map((x) => x.price));

    if (serpDue && isPrimary) {
      await serpapi.scan({ cfg, dest, pool, budget: serpBudget, full, nowIso, errors, scopes: [(o) => inPreferred(cfg.trip, o), (o) => sederOk(cfg.trip, o), (o) => inPreferred(cfg.trip, o) && comfortable(o)] });
    } else if (serpapi.enabled()) {
      if (!isPrimary && serpLeft > 60) await serpapi.scanOther({ cfg, dest, pool, nowIso, errors });
      serpapi.applyCalendars({ cfg, dest, pool });
    }

    const dCfg = cfg.providers?.duffel || {};
    if (duffelDue && (isPrimary || !dCfg.primaryOnly)) {
      const lc = (pool.lastChecked.duffel ??= {})[dest.code] ??= {};
      const tasks = pickTasks({ combos, airports: dest.airports, budget: dCfg.callsPerRun ?? 12, currentPrices, lastChecked: lc, now });
      const byCombo = new Map();
      for (const t of tasks) {
        try {
          const r = await duffel.searchCombo({ cfg, dest, combo: t, airport: t.airport });
          byCombo.set(t.key, [...(byCombo.get(t.key) || []), ...r.offers]);
          lc[t.id] = nowIso;
          console.log(`[duffel] ${dest.code} ${t.key} ${t.airport}: ${r.offers.length} offers`);
        } catch (e) { errors.push(`duffel/${dest.code}/${t.id}: ${e.message}`); }
      }
      for (const [key, offers] of byCombo) {
        // replace only the airports we re-checked
        const checkedAirports = new Set(tasks.filter((t) => t.key === key).map((t) => t.airport));
        pool.entries = pool.entries.filter((e) => !(e.provider === 'duffel' && e.dest === dest.code && e.combo === key && checkedAirports.has(e.offer.destination)));
        for (const offer of offers) pool.entries.push({ provider: 'duffel', dest: dest.code, combo: key, checkedAt: nowIso, offer: slim(offer) });
      }
    }
  }

  // drop old live quotes
  pool.entries = pool.entries.filter((e) => ['travelpayouts', 'demo'].includes(e.provider) || now - Date.parse(e.checkedAt) < LIVE_MAX_AGE_H * 3600e3);

  // ---------- build the app data ----------
  learnAirlines(pool.entries.map((e) => e.offer));
  const latest = {
    generatedAt: nowIso, mode, appUrl: appUrl(),
    providers: mode === 'demo' ? ['demo'] : liveProviders.map((p) => p.name),
    channels: configuredChannels(), pushDevices: deviceIds(),
    origin: cfg.origin, currency: cfg.currency, passengers: cfg.passengers, maxStops: cfg.maxStops, trip: cfg.trip,
    defaultDestination: cfg.defaultDestination, airlines: allAirlines(),
    priceBasis: 'adult', defaultTravelers: cfg.display?.defaultTravelers || 2,
    repo: process.env.GITHUB_REPOSITORY || null, vapidPublicKey: cfg.push?.vapidPublicKey || null,
    destinations: {}, errors: errors.slice(0, 20),
  };
  const alerts = [];
  const travelers = cfg.display?.defaultTravelers || 2;
  for (const dest of cfg.destinations.filter((d) => d.enabled)) {
    let offers = mergeOffers(pool.entries.filter((e) => e.dest === dest.code).map((e) => e.offer))
      .filter((o) => o.maxStops <= cfg.maxStops);
    const durations = offers.map((o) => o.totalDurationMin).filter((d) => d > 0);
    const minDur = durations.length ? Math.min(...durations) : 0;
    for (const o of offers) {
      o.score = score(o, cfg, minDur);
    }
    offers.sort((a, b) => a.price - b.price || !!a.calendar - !!b.calendar);
    const matrix = {};
    const bestPerCombo = new Map();
    for (const o of offers) {
      const k = comboKey(o.departDate, o.returnDate);
      if (!bestPerCombo.has(k)) { bestPerCombo.set(k, o); matrix[k] = { price: o.price, fp: o.fingerprint, nights: o.nights }; }
    }
    const sederOffers = offers.filter((o) => sederOk(cfg.trip, o));
    // Alerts and history use prices confirmed by a seller; Google's list alone can be too low.
    const confirmed = (list) => list.find((o) => o.sources.some((x) => x.kind !== 'meta')) || null;
    const views = {
      all: { cheapest: confirmed(offers) || offers[0] || null, top3: pickTop(offers, 3) },
      seder: { cheapest: confirmed(sederOffers) || sederOffers[0] || null, top3: pickTop(sederOffers, 3) },
    };
    const windowOffers = offers.filter((o) => inPreferred(cfg.trip, o));
    if (cfg.trip.preferred) views.preferred = { cheapest: confirmed(windowOffers) || windowOffers[0] || null, top3: pickTop(windowOffers, 3) };
    // the "main" view drives alerts and the weekly reminder
    const mainView = cfg.trip.sederAbroad?.enabledByDefault && views.seder.cheapest ? views.seder : views.all;
    const top3 = mainView.top3;
    const keep = new Map();
    const airlinesPerCombo = {}; // the app picks a top 3 for any dates, so it needs the best few airlines of every date pair
    for (const o of offers) {
      const set = (airlinesPerCombo[`${comboKey(o.departDate, o.returnDate)}|${o.maxStops > 1 ? 2 : 1}`] ??= new Set()); // separately for "up to 1" and "up to 2" stops
      if (set.size < 3 && !set.has(o.airlines.join())) { set.add(o.airlines.join()); keep.set(o.fingerprint, o); }
    }
    for (const o of [...bestPerCombo.values(), ...views.all.top3, ...views.seder.top3, ...(views.preferred?.top3 || []),
      ...[...offers].sort((a, b) => a.score - b.score).slice(0, 15), ...[...sederOffers].sort((a, b) => a.score - b.score).slice(0, 10)]) keep.set(o.fingerprint, o);
    const cheapest = mainView.cheapest;

    // history + alerts
    const h = (history.dests[dest.code] ??= { lowestEver: null, points: [] });
    if (cheapest) {
      h.points.push({ t: nowIso, price: cheapest.price });
      h.points = h.points.slice(-500);
      const prev = h.lowestEver;
      const isPrimary = dest.primary || dest.code === cfg.defaultDestination;
      const shouldAlert = (isPrimary && confirmed([cheapest])) || cfg.alerts?.notifyAlsoForNonPrimary;
      if ((!prev || cheapest.price < prev.price) && (!isPrimary || confirmed([cheapest]))) {
        const drop = prev ? prev.price - cheapest.price : 0;
        h.lowestEver = { price: cheapest.price, foundAt: nowIso, line: offerLine(cheapest), fp: cheapest.fingerprint };
        if (shouldAlert && (!prev || drop >= (cfg.alerts?.minDropIls ?? 0))) {
          alerts.push({
            dest: dest.code,
            title: prev ? `✈️ ירידת מחיר ל${dest.name}: ${ilsFmt(cheapest.price)} לאדם` : `✈️ המעקב התחיל – ${dest.name} מ-${ilsFmt(cheapest.price)} לאדם`,
            message: `${priceText(cheapest.price, travelers)}\n${offerLine(cheapest)}\nהכי זול אצל: ${cheapest.cheapestSource}${prev ? `\nהמחיר הנמוך הקודם: ${ilsFmt(prev.price)} – ירד ב-${ilsFmt(drop)} לאדם` : ''}`,
            url: `${appUrl()}#${dest.code}`, priority: prev ? 5 : 3, tags: ['airplane', 'chart_with_downwards_trend'],
          });
        }
      }
      const target = cfg.alerts?.targetPriceIls;
      if (shouldAlert && target > 0 && cheapest.price <= target && h.lastTargetAlertPrice !== cheapest.price && !alerts.length) {
        h.lastTargetAlertPrice = cheapest.price;
        alerts.push({ title: `🎯 ${dest.name} מתחת למחיר היעד: ${ilsFmt(cheapest.price)} לאדם`, message: `${priceText(cheapest.price, travelers)}\n${offerLine(cheapest)}`, url: `${appUrl()}#${dest.code}`, priority: 5 });
      }
    }
    // the preferred dates have their own price history and their own alert
    const best = views.preferred?.cheapest;
    if (best) {
      const name = `${cfg.trip.preferred.departFrom}|${cfg.trip.preferred.returnTo}`;
      if (h.preferred?.dates !== name) h.preferred = { dates: name, lowestEver: null, points: [] };
      const p = h.preferred, prev = p.lowestEver;
      p.points.push({ t: nowIso, price: best.price });
      p.points = p.points.slice(-500);
      if ((!prev || best.price < prev.price) && confirmed([best])) {
        const drop = prev ? prev.price - best.price : 0;
        p.lowestEver = { price: best.price, foundAt: nowIso, line: offerLine(best), fp: best.fingerprint };
        const alreadyAlerted = best.fingerprint === cheapest?.fingerprint && alerts.some((x) => x.dest === dest.code);
        if ((dest.primary || dest.code === cfg.defaultDestination) && !alreadyAlerted && (!prev || drop >= (cfg.alerts?.minDropIls ?? 0))) {
          alerts.push({
            dest: dest.code,
            title: prev ? `✈️ ירידת מחיר בתאריכים שלך: ${ilsFmt(best.price)} לאדם` : `✈️ המעקב על ${preferredText(cfg.trip)} התחיל: ${ilsFmt(best.price)} לאדם`,
            message: `${dest.name}, ${priceText(best.price, travelers)}\n${offerLine(best)}\nהכי זול אצל: ${best.cheapestSource}${prev ? `\nהמחיר הנמוך הקודם: ${ilsFmt(prev.price)} – ירד ב-${ilsFmt(drop)} לאדם` : ''}`,
            url: `${appUrl()}#${dest.code}`, priority: prev ? 5 : 3, tags: ['airplane', 'chart_with_downwards_trend'],
          });
        }
      }
    }
    latest.destinations[dest.code] = {
      code: dest.code, name: dest.name, flag: dest.flag, airports: dest.airports, primary: !!dest.primary,
      cheapestFp: cheapest?.fingerprint || null,
      top3Fp: top3.map((o) => o.fingerprint),
      views: Object.fromEntries(Object.entries(views).map(([k, v]) => [k, { cheapestFp: v.cheapest?.fingerprint || null, top3Fp: v.top3.map((o) => o.fingerprint) }])),
      matrix,
      offers: [...keep.values()].sort((a, b) => a.price - b.price),
      insights: insightsByDest[dest.code] || null,
      lowestEver: h.lowestEver,
      history: h.points.slice(-120),
      preferred: h.preferred ? { lowestEver: h.preferred.lowestEver, history: h.preferred.points.slice(-120) } : null,
      combosCovered: Object.keys(matrix).length, combosTotal: combos.length,
    };
  }

  await writeJson(join(DATA, 'latest.json'), latest);
  await writeJson(join(STATE, 'pool.json'), pool);
  await writeJson(join(STATE, 'history.json'), history);

  for (const dest of Object.values(latest.destinations)) {
    const c = dest.offers.find((o) => o.fingerprint === dest.cheapestFp);
    console.log(`${dest.flag} ${dest.code}: ${c ? `${ilsFmt(c.price)}  ${offerLine(c)}` : 'no offers'}  (${dest.combosCovered}/${dest.combosTotal} date combos)`);
  }
  if (errors.length) console.warn(`${errors.length} provider errors:\n  ${errors.slice(0, 10).join('\n  ')}`);

  if (args.has('--no-alerts')) return latest;
  if (mode === 'demo') { if (alerts.length) console.log(`[alerts] demo mode – ${alerts.length} alert(s) suppressed`); return latest; }
  for (const a of alerts) await notify(a);
  return latest;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().catch((e) => { console.error(e); process.exit(1); });
}
