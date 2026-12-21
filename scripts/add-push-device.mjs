#!/usr/bin/env node
// Adds a device's push subscription (the code shown in the app) to push-subscriptions.enc.
//   VAPID_PRIVATE_KEY=... node scripts/add-push-device.mjs '<subscription json>'
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { encryptSubscriptions, decryptSubscriptions, parseSubscriptions } from './lib/notify.mjs';
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'push-subscriptions.enc');
const key = process.env.VAPID_PRIVATE_KEY;
const sub = JSON.parse(process.argv[2]);
if (!key || !sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('need VAPID_PRIVATE_KEY and a valid subscription');
const subs = existsSync(file) ? parseSubscriptions(decryptSubscriptions(readFileSync(file, 'utf8'), key)) : [];
const next = [...subs.filter((s) => s.endpoint !== sub.endpoint), sub];
writeFileSync(file, encryptSubscriptions(JSON.stringify(next), key) + '\n');
console.log(`saved ${next.length} device(s)`);
