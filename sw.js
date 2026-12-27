// دفء التلاوة: إشعارات الجوال (تحديث 080).
// هذا الملف يستقبل الإشعارات فقط. لا يخزّن صفحات الموقع ولا يعترض تحميلها، فالتحديثات تصل كالعادة.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { /* إشعار بلا نص */ }
  e.waitUntil(self.registration.showNotification(d.t || 'دفء التلاوة', { body: d.b || 'لديك جديد في الموقع', tag: d.g || undefined, renotify: !!d.g, data: { u: d.u || '#/' },
    icon: 'icons/app-192.png', badge: 'icons/badge-96.png', lang: 'ar', dir: 'rtl' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const u = String(e.notification.data?.u || '#/'), hash = u.startsWith('#/') ? u : '#/';
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => c.url.startsWith(self.registration.scope));
    const c = open.find(x => x.focused) || open[0];
    if (c) { c.postMessage({ dtOpen: hash }); try { await c.focus(); return; } catch { /* نفتح نافذة جديدة */ } }
    await self.clients.openWindow(self.registration.scope + hash);
  })());
});
