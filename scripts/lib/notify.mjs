// Sends the same message to every channel that has credentials configured (env vars / GitHub secrets):
//  • iPhone/Android push straight from the web app (no app to install): VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTIONS
//  • Push to phone via ntfy (free app, no account):   NTFY_TOPIC [, NTFY_SERVER, NTFY_TOKEN]
//  • WhatsApp via CallMeBot (free, personal use):     CALLMEBOT_PHONE, CALLMEBOT_APIKEY
//  • WhatsApp via Twilio (paid, more robust):         TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM, TWILIO_TO
//  • Telegram bot:                                     TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const env = process.env;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** PUSH_SUBSCRIPTIONS may hold one subscription JSON per line, or a JSON array (e.g. your phone + your wife's). */
export function parseSubscriptions(raw) {
  if (!raw?.trim()) return [];
  const t = raw.trim();
  if (t.startsWith('[')) return JSON.parse(t);
  return t.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => JSON.parse(l));
}

// Subscriptions can also live in the repo, encrypted with a key derived from VAPID_PRIVATE_KEY (AES-256-GCM),
// so a device can be added without editing GitHub secrets on a phone. File: push-subscriptions.enc
import { createHash, createECDH, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
const ENC_FILE = join(ROOT, 'push-subscriptions.enc');
const vapidPublicKey = () => JSON.parse(readFileSync(join(ROOT, 'config.json'), 'utf8')).push.vapidPublicKey;
const matchesPublic = (key, pub) => {
  try { const e = createECDH('prime256v1'); e.setPrivateKey(Buffer.from(key, 'base64url')); return e.getPublicKey('base64url') === pub; } catch { return false; }
};
/** Finds the private key inside what was pasted (quotes, labels, spaces or invisible characters around it). Null if it is not there. */
export function cleanVapidKey(raw, pub = vapidPublicKey()) {
  const candidates = [...(raw || '').split(/[^A-Za-z0-9_-]+/), (raw || '').replace(/[^A-Za-z0-9_-]/g, '')];
  return candidates.find((c) => c.length === 43 && matchesPublic(c, pub)) || null;
}
/** What is wrong with the stored key, without revealing it (logs are public). */
export function vapidKeyStatus(raw = env.VAPID_PRIVATE_KEY, pub = vapidPublicKey()) {
  const t = (raw || '').trim();
  if (!t) return 'missing';
  if (cleanVapidKey(t, pub)) return 'ok';
  if (t.includes(pub)) return 'WRONG: this is the public key';
  if (t.includes('endpoint')) return 'WRONG: this is the device code';
  return `WRONG: does not match the app (${t.length} characters, expected 43)`;
}
const encKey = (vapid) => createHash('sha256').update(`push-subs:${vapid.trim()}`).digest();
export function encryptSubscriptions(json, vapid) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', encKey(vapid), iv);
  const data = Buffer.concat([c.update(json, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}
export function decryptSubscriptions(blob, vapid) {
  const [iv, tag, data] = blob.trim().split('.').map((x) => Buffer.from(x, 'base64'));
  const d = createDecipheriv('aes-256-gcm', encKey(vapid), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}
function allSubscriptionsRaw() {
  const parts = [];
  if (env.PUSH_SUBSCRIPTIONS?.trim()) parts.push(env.PUSH_SUBSCRIPTIONS.trim());
  const key = cleanVapidKey(env.VAPID_PRIVATE_KEY);
  if (key && existsSync(ENC_FILE)) {
    try { parts.push(decryptSubscriptions(readFileSync(ENC_FILE, 'utf8'), key)); }
    catch (e) { console.warn(`[notify] could not decrypt ${ENC_FILE}: ${e.message}`); }
  }
  return parts.map((p) => (p.startsWith('[') ? JSON.parse(p).map((x) => JSON.stringify(x)).join('\n') : p)).join('\n');
}
/** Short fingerprints of the connected devices, so the app can tell whether this phone is connected. */
export const deviceIds = () => parseSubscriptions(allSubscriptionsRaw()).map((s) => createHash('sha256').update(s.endpoint).digest('hex').slice(0, 16));
const hasWebPush = () => Boolean(cleanVapidKey(env.VAPID_PRIVATE_KEY) && allSubscriptionsRaw());

async function webpush({ title, message, url }) {
  const { default: wp } = await import('web-push');
  const cfg = JSON.parse(readFileSync(join(ROOT, 'config.json'), 'utf8'));
  const subject = url?.startsWith('https://') ? new URL(url).origin : 'https://github.com';
  wp.setVapidDetails(subject, cfg.push.vapidPublicKey, cleanVapidKey(env.VAPID_PRIVATE_KEY));
  const payload = JSON.stringify({ title, body: message.slice(0, 1500), url });
  const subs = parseSubscriptions(allSubscriptionsRaw());
  let ok = 0;
  const errs = [];
  for (const sub of subs) {
    try { await wp.sendNotification(sub, payload, { TTL: 86400, urgency: 'high' }); ok++; }
    catch (e) { errs.push(`${e.statusCode || ''} ${e.body || e.message}`.trim()); }
  }
  if (!ok) throw new Error(`web push failed for all ${subs.length} device(s): ${errs.join('; ')}`);
  if (errs.length) console.warn(`[notify] web push: ${errs.length} device(s) failed: ${errs.join('; ')}`);
}

export function configuredChannels() {
  const ch = [];
  if (hasWebPush()) ch.push(`פוש לנייד (${(() => { try { return parseSubscriptions(allSubscriptionsRaw()).length; } catch { return '?'; } })()} מכשירים)`);
  if (env.NTFY_TOPIC) ch.push('push (ntfy)');
  if (env.CALLMEBOT_PHONE && env.CALLMEBOT_APIKEY) ch.push('WhatsApp');
  if (env.TWILIO_SID && env.TWILIO_TOKEN && env.TWILIO_FROM && env.TWILIO_TO) ch.push('WhatsApp (Twilio)');
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) ch.push('Telegram');
  return ch;
}

async function ntfy({ title, message, url, priority, tags }) {
  const server = (env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '');
  const headers = { 'Content-Type': 'application/json' };
  if (env.NTFY_TOKEN) headers.Authorization = `Bearer ${env.NTFY_TOKEN}`;
  const body = { topic: env.NTFY_TOPIC, title, message, priority: priority ?? 4, tags: tags ?? ['airplane'] };
  if (url) { body.click = url; body.actions = [{ action: 'view', label: 'פתח את האפליקציה', url }]; }
  const r = await fetch(server, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`ntfy ${r.status}: ${await r.text()}`);
}

async function callmebot({ title, message, url }) {
  const text = `*${title}*\n${message}${url ? `\n${url}` : ''}`;
  const q = new URLSearchParams({ phone: env.CALLMEBOT_PHONE, text, apikey: env.CALLMEBOT_APIKEY });
  const r = await fetch(`https://api.callmebot.com/whatsapp.php?${q}`);
  const t = await r.text();
  if (!r.ok || /error|invalid/i.test(t.slice(0, 300))) throw new Error(`CallMeBot ${r.status}: ${t.slice(0, 200)}`);
}

async function twilio({ title, message, url }) {
  const wa = (n) => (n.startsWith('whatsapp:') ? n : `whatsapp:${n}`);
  const body = new URLSearchParams({ From: wa(env.TWILIO_FROM), To: wa(env.TWILIO_TO), Body: `${title}\n${message}${url ? `\n${url}` : ''}` });
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_SID}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${env.TWILIO_SID}:${env.TWILIO_TOKEN}`).toString('base64') },
    body,
  });
  if (!r.ok) throw new Error(`Twilio ${r.status}: ${await r.text()}`);
}

async function telegram({ title, message, url }) {
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: `${title}\n\n${message}${url ? `\n\n${url}` : ''}`, disable_web_page_preview: true }),
  });
  if (!r.ok) throw new Error(`Telegram ${r.status}: ${await r.text()}`);
}

/** Returns a list of {channel, ok, error}. Never throws – a broken channel must not break the scan. */
export async function notify(msg) {
  const jobs = [];
  if (hasWebPush()) jobs.push(['iPhone push', webpush]);
  if (env.NTFY_TOPIC) jobs.push(['push (ntfy)', ntfy]);
  if (env.CALLMEBOT_PHONE && env.CALLMEBOT_APIKEY) jobs.push(['WhatsApp (CallMeBot)', callmebot]);
  if (env.TWILIO_SID && env.TWILIO_TOKEN && env.TWILIO_FROM && env.TWILIO_TO) jobs.push(['WhatsApp (Twilio)', twilio]);
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) jobs.push(['Telegram', telegram]);
  if (!jobs.length) {
    console.log(`[notify] no channel configured – message would be:\n${msg.title}\n${msg.message}`);
    return [];
  }
  const results = [];
  for (const [channel, fn] of jobs) {
    try { await fn(msg); results.push({ channel, ok: true }); console.log(`[notify] sent via ${channel}`); }
    catch (e) { results.push({ channel, ok: false, error: e.message }); console.error(`[notify] ${channel} failed: ${e.message}`); }
  }
  return results;
}
