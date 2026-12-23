#!/usr/bin/env node
// Thursday reminder: current best deal + verdict "book now?" for the main destination.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readJson, writeJson, ilsFmt } from './lib/store.mjs';
import { notify, configuredChannels } from './lib/notify.mjs';
import { offerLine, priceText, preferredText } from './search.mjs';
import { diffDays } from './lib/dates.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function verdict(dest, today = new Date().toISOString().slice(0, 10)) {
  const cheapest = dest.offers.find((o) => o.fingerprint === dest.cheapestFp);
  if (!cheapest) return null;
  const prices = dest.history.map((p) => p.price).sort((a, b) => a - b);
  const pct = prices.length > 4 ? prices.filter((p) => p < cheapest.price).length / prices.length : null;
  const daysLeft = diffDays(today, cheapest.departDate);
  const ins = dest.insights;
  let text;
  if ((ins && !ins.demo && ins.level === 'low') || (pct !== null && pct <= 0.2) || (prices.length >= 6 && dest.lowestEver && cheapest.price <= dest.lowestEver.price)) {
    text = '🔥 המחיר עכשיו אטרקטיבי (בשפל של התקופה) – זה זמן טוב לסגור.';
  } else if (daysLeft < 75) {
    text = `⏳ נשארו ${daysLeft} ימים לטיסה – מחירים לפסח נוטים לעלות מכאן. מומלץ לסגור בקרוב.`;
  } else if (ins && !ins.demo && ins.level === 'high') {
    text = '📈 המחיר כרגע גבוה מהרגיל – אפשר להמתין עוד קצת, אני ממשיך לעקוב.';
  } else {
    text = '👀 המחיר סביר. ממשיך לעקוב ואתריע ברגע שיירד.';
  }
  return { cheapest, text, daysLeft };
}

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  const stateFile = join(ROOT, 'state', 'weekly.json');
  if (process.env.EVENT === 'schedule' && (await readJson(stateFile, {})).lastSent === today) return console.log('already sent today – skipping');
  if (!configuredChannels().length) return console.log('channels: none – nothing sent');
  const send = async (msg) => {
    const res = await notify(msg);
    if (!res.some((r) => r.ok)) throw new Error('the reminder was not delivered on any channel');
    await writeJson(stateFile, { lastSent: today });
  };
  const latest = await readJson(join(ROOT, 'public', 'data', 'latest.json'));
  if (!latest) throw new Error('no data yet – run the search first');
  const dest = latest.destinations[latest.defaultDestination];
  // Demo prices are invented: remind, but never quote them or judge whether to buy.
  if (latest.mode === 'demo') {
    return send({
      title: `🗓️ תזכורת יום חמישי: לא לשכוח לסגור טיסה ל${dest.name} לפסח`,
      message: 'עוד לא חוברו מקורות מחיר אמיתיים, ולכן אין השבוע מחיר לדווח עליו.',
      url: latest.appUrl, priority: 4, tags: ['calendar', 'airplane'],
    });
  }
  const v = verdict(dest);
  if (!v) return console.log('no offers – skipping weekly reminder');
  const top3 = dest.top3Fp.map((fp) => dest.offers.find((o) => o.fingerprint === fp)).filter(Boolean);
  const others = Object.values(latest.destinations).filter((d) => d.code !== dest.code)
    .map((d) => ({ d, o: d.offers.find((x) => x.fingerprint === d.cheapestFp) })).filter((x) => x.o)
    .sort((a, b) => a.o.price - b.o.price).slice(0, 2);
  const mine = dest.offers.find((o) => o.fingerprint === dest.views?.preferred?.cheapestFp);
  await send({
    title: `🗓️ תזכורת יום חמישי: ${dest.name} לפסח מ-${ilsFmt(v.cheapest.price)} לאדם – לא לשכוח לסגור טיסה!`,
    message: `${v.text}${mine ? `\n\nבתאריכים שלך (${preferredText(latest.trip)}): ${priceText(mine.price, latest.defaultTravelers)}\n${offerLine(mine)}` : ''}\n\nהכי זול בכל התאריכים: ${priceText(v.cheapest.price, latest.defaultTravelers)}\n${offerLine(v.cheapest)}\n\n3 האטרקטיביות (לאדם):\n${top3.map((o, i) => `${i + 1}. ${ilsFmt(o.price)} – ${offerLine(o)}`).join('\n')}${others.length ? `\n\nלהשוואה: ${others.map((x) => `${x.d.flag} ${x.d.name} ${ilsFmt(x.o.price)}`).join(' · ')}` : ''}`,
    url: latest.appUrl, priority: 4, tags: ['calendar', 'airplane'],
  });
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
