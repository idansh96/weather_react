#!/usr/bin/env node
// Thursday reminder: current best deal + verdict "book now?" for the main destination.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readJson, ilsFmt } from './lib/store.mjs';
import { notify } from './lib/notify.mjs';
import { offerLine, priceText } from './search.mjs';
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
  const latest = await readJson(join(ROOT, 'public', 'data', 'latest.json'));
  if (!latest) throw new Error('no data yet – run the search first');
  const dest = latest.destinations[latest.defaultDestination];
  const v = verdict(dest);
  if (!v) return console.log('no offers – skipping weekly reminder');
  const top3 = dest.top3Fp.map((fp) => dest.offers.find((o) => o.fingerprint === fp)).filter(Boolean);
  const others = Object.values(latest.destinations).filter((d) => d.code !== dest.code)
    .map((d) => ({ d, o: d.offers.find((x) => x.fingerprint === d.cheapestFp) })).filter((x) => x.o)
    .sort((a, b) => a.o.price - b.o.price).slice(0, 2);
  const demo = latest.mode === 'demo' ? '\n\n⚠️ נתוני דמו – עוד לא חוברו מפתחות API אמיתיים.' : '';
  await notify({
    title: `🗓️ תזכורת יום חמישי: ${dest.name} לפסח מ-${ilsFmt(v.cheapest.price)} לאדם – לא לשכוח לסגור טיסה!`,
    message: `${v.text}\n\nהכי זול: ${priceText(v.cheapest.price, latest.defaultTravelers)}\n${offerLine(v.cheapest)}\n\n3 האטרקטיביות (לאדם):\n${top3.map((o, i) => `${i + 1}. ${ilsFmt(o.price)} – ${offerLine(o)}`).join('\n')}${others.length ? `\n\nלהשוואה: ${others.map((x) => `${x.d.flag} ${x.d.name} ${ilsFmt(x.o.price)}`).join(' · ')}` : ''}${demo}`,
    url: latest.appUrl, priority: 4, tags: ['calendar', 'airplane'],
  });
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
