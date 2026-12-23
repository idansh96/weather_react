import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { cleanVapidKey, vapidKeyStatus } from '../lib/notify.mjs';
import { buildCombos, inWindow, addDays } from '../lib/dates.mjs';
import { mergeOffers, pickTop, score } from '../lib/scoring.mjs';
import { makeOffer, legFromSegments } from '../providers/common.mjs';
import { verdict } from '../weekly.mjs';
import { applyCalendars, parseBags, correctListPrice, keepKnownSellers } from '../providers/serpapi.mjs';
import { isDue } from '../is-due.mjs';
import { enabled as duffelEnabled } from '../providers/duffel.mjs';

const trip = { departFrom: '2027-04-12', departTo: '2027-04-23', nightsMin: 14, nightsMax: 16 };
const leg = (from, to, date, carrier, via) => legFromSegments(via
  ? [{ from, to: via, dep: `${date}T06:00`, arr: `${date}T09:00`, carrier, flightNo: '1' }, { from: via, to, dep: `${date}T11:00`, arr: `${date}T22:00`, carrier, flightNo: '2' }]
  : [{ from, to, dep: `${date}T06:00`, arr: `${date}T18:00`, carrier, flightNo: '1' }]);
const offer = (price, source, carrier = 'TK', depart = '2027-04-15', ret = '2027-04-30') => makeOffer({
  destCode: 'VN', origin: 'TLV', destination: 'SGN', departDate: depart, returnDate: ret, price, airlines: [carrier],
  outbound: leg('TLV', 'SGN', depart, carrier, 'IST'), inbound: leg('SGN', 'TLV', ret, carrier, 'IST'),
  source: { provider: 'x', label: source, kind: 'ota' },
});

test('date window: 12 departure days x 3 trip lengths', () => {
  const c = buildCombos(trip);
  assert.equal(c.length, 36);
  assert.equal(c[0].ret, '2027-04-26');
  assert.ok(inWindow(trip, '2027-04-20', addDays('2027-04-20', 15)));
  assert.ok(!inWindow(trip, '2027-04-20', addDays('2027-04-20', 17)));
  assert.ok(!inWindow(trip, '2027-04-25', addDays('2027-04-25', 15)));
});

test('layovers are computed from segments', () => {
  const l = leg('TLV', 'SGN', '2027-04-15', 'TK', 'IST');
  assert.equal(l.stops, 1);
  assert.equal(l.layovers[0].airport, 'IST');
  assert.equal(l.layovers[0].durationMin, 120);
});

test('same itinerary from several sellers is merged and cheapest seller wins', () => {
  const merged = mergeOffers([offer(4000, 'Turkish'), offer(3800, 'Trip.com'), offer(3900, 'Kiwi')]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].price, 3800);
  assert.equal(merged[0].cheapestSource, 'Trip.com');
  assert.equal(merged[0].sources.length, 3);
});

test('top-3 dedupes same dates+airline and score penalises long trips', () => {
  const cfg = { scoring: { shekelsPerExtraHour: 40 } };
  const a = offer(3000, 'a'), b = offer(3100, 'b'), c = offer(3050, 'c', 'EK'), d = offer(3300, 'd', 'EY', '2027-04-16', '2027-05-01');
  [a, b, c, d].forEach((o) => (o.score = score(o, cfg, o.totalDurationMin)));
  assert.equal(score({ ...a, totalDurationMin: a.totalDurationMin + 600 }, cfg, a.totalDurationMin), 3000 + 400);
  const top = pickTop([a, b, c, d], 3);
  assert.deepEqual(top.map((o) => o.price), [3000, 3050, 3300]);
});

test('weekly verdict says "book now" at the lowest price ever', () => {
  const o = offer(3000, 'x');
  const dest = { offers: [o], cheapestFp: o.fingerprint, history: [3600, 3500, 3400, 3300, 3200, 3000].map((price) => ({ price })), lowestEver: { price: 3000 }, insights: null };
  assert.match(verdict(dest, '2027-01-07').text, /אטרקטיבי/);
  const dest2 = { ...dest, history: [2900, 2800, 2700, 2950, 3100].map((price) => ({ price })), lowestEver: { price: 2700 } };
  assert.match(verdict(dest2, '2027-01-07').text, /סביר/);
  assert.match(verdict(dest2, '2027-03-01').text, /לסגור בקרוב/);
});

test('per-adult price text and Seder-abroad rule', async () => {
  const { priceText, sederOk } = await import('../search.mjs');
  assert.equal(priceText(3890, 2), '₪3,890 לאדם · ₪7,780 לזוג');
  assert.equal(priceText(3890, 1), '₪3,890 לאדם');
  const trip = { sederAbroad: { lastDeparture: '2027-04-20', firstReturn: '2027-04-22' } };
  assert.ok(sederOk(trip, { departDate: '2027-04-20', returnDate: '2027-05-05' }));
  assert.ok(!sederOk(trip, { departDate: '2027-04-21', returnDate: '2027-05-05' })); // would spend Seder night on the plane
});

test('push subscriptions: one per line or JSON array', async () => {
  const { parseSubscriptions } = await import('../lib/notify.mjs');
  const s = { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'a', auth: 'b' } };
  assert.equal(parseSubscriptions(`${JSON.stringify(s)}\n${JSON.stringify(s)}\n`).length, 2);
  assert.equal(parseSubscriptions(JSON.stringify([s])).length, 1);
  assert.equal(parseSubscriptions('').length, 0);
});

test('encrypted push subscriptions round-trip', async () => {
  const { encryptSubscriptions, decryptSubscriptions } = await import('../lib/notify.mjs');
  const json = JSON.stringify([{ endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'a', auth: 'b' } }]);
  const blob = encryptSubscriptions(json, 'k1');
  assert.equal(decryptSubscriptions(blob, 'k1'), json);
  assert.throws(() => decryptSubscriptions(blob, 'other-key'));
});

test('hourly scan attempts run only when the last scan is old enough', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  assert.equal(isDue('schedule', '2026-12-23T10:00:00Z', now), false);
  assert.equal(isDue('schedule', '2026-12-23T08:00:00Z', now), true);
  assert.equal(isDue('schedule', undefined, now), true);
  assert.equal(isDue('push', '2026-12-23T11:59:00Z', now), true);
});

test('a Duffel test token never counts as a live price source', () => {
  process.env.DUFFEL_TOKEN = 'duffel_test_x';
  assert.equal(duffelEnabled(), false);
  process.env.DUFFEL_TOKEN = 'duffel_live_x';
  assert.equal(duffelEnabled(), true);
  delete process.env.DUFFEL_TOKEN;
});

test('the push key is found even with junk pasted around it, and a wrong one is reported', () => {
  const e = createECDH('prime256v1'); e.generateKeys();
  const key = Buffer.from(e.getPrivateKey('hex').padStart(64, '0'), 'hex').toString('base64url'), pub = e.getPublicKey('base64url');
  for (const raw of [key, ` "${key}"\n`, `VAPID_PRIVATE_KEY= ${key}`, `\u200f${key}\u200e`, `${key.slice(0, 20)}\n${key.slice(20)}`]) assert.equal(cleanVapidKey(raw, pub), key);
  assert.equal(cleanVapidKey(key.slice(1), pub), null);
  assert.equal(vapidKeyStatus(key, pub), 'ok');
  assert.match(vapidKeyStatus(pub, pub), /public key/);
  assert.match(vapidKeyStatus(key.slice(1), pub), /42 characters/);
});

test('price calendars: fill gaps, drop outdated flights, never override a newer search', () => {
  const cfg = { origin: 'TLV' }, dest = { code: 'VN' }, combo = '2027-04-15|2027-04-29';
  const detailed = (price, checkedAt) => { const o = offer(price, 'Google Flights', 'QR', '2027-04-15', '2027-04-29'); o.destination = 'HAN'; o.maxStops = 2; return { provider: 'serpapi2', dest: 'VN', combo, checkedAt, offer: o }; };
  const cal = (price, checkedAt) => ({ VN: { x: { airport: 'HAN', stops: 2, checkedAt, prices: { [combo]: price } } } });
  const run = (entries, c) => { const pool = { entries, cal: c }; applyCalendars({ cfg, dest, pool }); return pool.entries.map((e) => `${e.provider}:${e.offer.price}`); };
  assert.deepEqual(run([], cal(3500, '2026-12-23T00:00:00Z')), ['gcal:3500']);
  assert.deepEqual(run([detailed(3500, '2026-12-22T00:00:00Z')], cal(3500, '2026-12-23T00:00:00Z')), ['serpapi2:3500']);
  assert.deepEqual(run([detailed(3500, '2026-12-22T00:00:00Z')], cal(4000, '2026-12-23T00:00:00Z')), ['gcal:4000']); // price went up
  assert.deepEqual(run([detailed(4000, '2026-12-23T00:00:00Z')], cal(3500, '2026-12-22T00:00:00Z')), ['serpapi2:4000']); // the search is newer
});

test('baggage terms and real seller prices', () => {
  assert.deepEqual(parseBags(['1 free carry-on', '2 free checked bags']), { carry: 1, checked: 2 });
  assert.deepEqual(parseBags(['1 free carry-on', 'No checked bags']), { carry: 1, checked: 0 });
  assert.deepEqual(parseBags(['1st checked bag: ₪210']), { carry: null, checked: 0 });
  assert.deepEqual(parseBags(undefined), { carry: null, checked: null });
  const make = () => offer(3527, 'Google Flights', 'QR', '2027-04-15', '2027-04-30');
  const o = make(); o.sources[0].kind = 'meta';
  o.sources.push({ label: 'Qatar Airways', kind: 'airline', price: 4050, provider: 'serpapi' });
  o.bookingOptionsChecked = new Date().toISOString();
  assert.equal(correctListPrice(o).price, 4050); // nobody sells it for 3,527
  const again = make(); again.sources[0].kind = 'meta';
  assert.equal(keepKnownSellers(again, o).price, 4050); // and the next scan remembers that
});
