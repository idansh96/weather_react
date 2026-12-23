#!/usr/bin/env node
// Sends a test message to every configured channel – use it after adding the secrets.
import { notify, configuredChannels } from './lib/notify.mjs';
console.log('channels:', configuredChannels().join(', ') || 'none');
// diagnostics without revealing values
const raw = process.env.PUSH_SUBSCRIPTIONS || '';
console.log(`VAPID key: ${process.env.VAPID_PRIVATE_KEY ? 'set' : 'missing'} | PUSH_SUBSCRIPTIONS: ${raw ? `${raw.length} chars, apple=${raw.includes('web.push.apple.com')}` : 'missing'}`);
const res = await notify({ title: '✅ בדיקה – חפש טיסה', message: 'אם קיבלת את ההודעה הזו, ההתראות עובדות.', url: process.env.APP_URL, priority: 3 });
if (!res.length || res.some((r) => !r.ok)) { console.error('test message was NOT delivered'); process.exit(1); }
