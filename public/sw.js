// Offline support: app shell cached, prices always network-first.
const CACHE = 'chapes-tisa-v11';
const SETTINGS = 'chapes-tisa-settings'; // kept across versions: the bell's on/off choice
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'icon.svg', 'icon-192.png', 'apple-touch-icon.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== SETTINGS).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

// Push notifications sent by the GitHub Actions scanner (price drop / Thursday reminder)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'חפש טיסה', body: e.data?.text() || '' }; }
  e.waitUntil((async () => {
    const muted = await caches.open(SETTINGS).then((c) => c.match('muted')).catch(() => null);
    const opts = { body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', data: { url: d.url || './' }, lang: 'he', dir: 'rtl' };
    if (!muted) return self.registration.showNotification(d.title || 'חפש טיסה', opts);
    // iOS cancels the subscription of an app that receives messages without showing them,
    // so while the bell is off the message is shown silently and removed at once.
    await self.registration.showNotification(d.title || 'חפש טיסה', { ...opts, silent: true, tag: 'muted' });
    for (const n of await self.registration.getNotifications({ tag: 'muted' })) n.close();
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => x.url.startsWith(self.registration.scope));
    return c ? c.focus().then(() => c.navigate(url)) : self.clients.openWindow(url);
  }));
});
