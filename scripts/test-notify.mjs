#!/usr/bin/env node
// Sends a test message to every configured channel – use it after adding the secrets.
import { notify, configuredChannels } from './lib/notify.mjs';
console.log('channels:', configuredChannels().join(', ') || 'none');
const res = await notify({ title: '✅ בדיקה – צייד הטיסות לפסח', message: 'אם קיבלת את ההודעה הזו, ההתראות עובדות.', url: process.env.APP_URL, priority: 3 });
if (res.some((r) => !r.ok)) process.exit(1);
