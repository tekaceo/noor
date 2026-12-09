/* نور — service worker
   النهج: التنقّل network-first (عشان أي نسخة جديدة تظهر فورًا)، الأصول cache-first
   مع تحديث في الخلفية، ونداء مواقيت الصلاة network-first مع الرجوع لآخر رد محفوظ. */
var CACHE = 'noor-runtime-v11';
var SHELL = [
  './',
  'index.html',
  'manifest.json',
  'manifest-light.json',
  'push.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon-180.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) { return c.addAll(SHELL); })
      .catch(function () {})
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);

  /* مواقيت الصلاة: جرّب الشبكة الأول، ولو مفيش نت هات آخر رد محفوظ */
  if (url.hostname === 'api.aladhan.com') {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req).then(function (r) { return r || Response.error(); });
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  /* صفحات: الشبكة الأول، وبعدين النسخة المحفوظة */
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put('index.html', copy); });
        return res;
      }).catch(function () {
        return caches.match('index.html').then(function (r) {
          return r || caches.match('./') || caches.match('index.html');
        });
      })
    );
    return;
  }

  /* ملف نسخة الـAPK: الشبكة الأول دايمًا، عشان الرقم اللي على الصفحة يطابق الملف المنشور */
  if (url.pathname.indexOf('apk.json') !== -1) {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put('apk.json', copy); });
        return res;
      }).catch(function () {
        return caches.match('apk.json').then(function (r) { return r || Response.error(); });
      })
    );
    return;
  }

  /* أصول: الكاش الأول مع تحديث في الخلفية */
  e.respondWith(
    caches.match(req).then(function (cached) {
      var network = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});

/* ============================================================
   نور — إضافة الـ service worker للـ Web Push
   الصق الكود ده في آخر ملف sw.js الموجود. بيستبدل بلوك
   notificationclick القديم (النسخة دي بتغطي الاتنين).
   ============================================================ */

/* إشعار جاي من السيرفر والتطبيق مقفول */
self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  var title = data.title || 'نور';
  var options = {
    body: data.body || '',
    tag: data.tag || 'noor',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    renotify: false,
    silent: false,             /* مش إشعار صامت: يظهر على شاشة القفل ويطلع صوته */
    requireInteraction: false,
    timestamp: data.timestamp || Date.now(),
    data: { url: data.url || self.registration.scope, kind: (data.data && data.data.kind) || 'noor' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

/* ضغط على الإشعار: رجّع التطبيق للواجهة أو افتحه */
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].url.indexOf(self.registration.scope) === 0 && 'focus' in list[i]) return list[i].focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});
