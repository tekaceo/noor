/* ============================================================
   نور — Web Push (اشتراك حقيقي يوصل والتطبيق مقفول)
   iOS 16.4+ · التطبيق لازم يكون مضاف على الشاشة الرئيسية
   ============================================================ */
(function () {
  'use strict';

  var WORKER = 'https://noor-push.tekadev.workers.dev';                 /* مثال: https://noor-push.xxx.workers.dev */
  var VAPID_PUBLIC = 'BGT2-Tix2Ua_rYLEgKMB9oQBAAvEb3dIiplMwBb1FtHs8HEsaTnYNdC9QMr9udZZSzJvxxvPhEvnBnJhOIYevYk';     /* المفتاح العام (base64url) */
  var STORE_KEY = 'noor.push';

  function b64urlToBytes(s) {
    var pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
    var b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }

  function isStandalone() {
    return (window.navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }
  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function supported() {
    return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
  }
  function state() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveState(o) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(o)); } catch (e) {}
  }

  function registerSW() {
    return navigator.serviceWorker.register('sw.js', { scope: './' })
      .then(function () { return navigator.serviceWorker.ready; });
  }

  function post(path, body) {
    return fetch(WORKER + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); });
  }

  /* ---------- الاشتراك ---------- */
  function subscribe(prefs) {
    if (!supported()) return Promise.reject(new Error('unsupported'));
    if (isIOS() && !isStandalone()) return Promise.reject(new Error('ios-not-standalone'));
    return registerSW().then(function (reg) {
      return reg.pushManager.getSubscription().then(function (existing) {
        if (existing) return existing;
        return reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: b64urlToBytes(VAPID_PUBLIC)
        });
      });
    }).then(function (sub) {
      var json = sub.toJSON();
      return post('/subscribe', {
        subscription: { endpoint: json.endpoint, keys: json.keys },
        prefs: prefs || { prayer: true, adhkar: true },
        tz: 'Africa/Cairo',
        city: 'Cairo'
      }).then(function (res) {
        saveState({ endpoint: json.endpoint, prefs: (res && res.prefs) || prefs || { prayer: true, adhkar: true }, at: Date.now() });
        return res;
      });
    });
  }

  /* تحديث التفضيلات من غير ما نعيد الاشتراك */
  function updatePrefs(prefs) {
    return registerSW().then(function (reg) {
      return reg.pushManager.getSubscription();
    }).then(function (sub) {
      if (!sub) return subscribe(prefs);
      var json = sub.toJSON();
      return post('/subscribe', {
        subscription: { endpoint: json.endpoint, keys: json.keys },
        prefs: prefs,
        tz: 'Africa/Cairo',
        city: 'Cairo'
      }).then(function (res) {
        var s = state(); s.prefs = prefs; s.endpoint = json.endpoint; saveState(s);
        return res;
      });
    });
  }

  /* ---------- إلغاء ---------- */
  function unsubscribe() {
    return registerSW().then(function (reg) {
      return reg.pushManager.getSubscription();
    }).then(function (sub) {
      if (!sub) return { ok: true, removed: false };
      var endpoint = sub.endpoint;
      return post('/unsubscribe', { endpoint: endpoint })
        .catch(function () {})
        .then(function () { return sub.unsubscribe(); })
        .then(function () { saveState({}); return { ok: true, removed: true }; });
    });
  }

  /* ---------- زرار الإشعارات ---------- */
  function requestPermission() {
    if (Notification.permission === 'granted') return Promise.resolve('granted');
    if (Notification.permission === 'denied') return Promise.resolve('denied');
    return Promise.resolve(Notification.requestPermission());
  }

  function enable(prefs) {
    if (isIOS() && !isStandalone()) {
      return Promise.reject(new Error('ios-not-standalone'));
    }
    return requestPermission().then(function (perm) {
      if (perm !== 'granted') throw new Error(perm);
      return subscribe(prefs);
    });
  }

  /* ---------- واجهة بسيطة (لو عايز تعرضها زي ما هي) ---------- */
  function render(el) {
    if (!el) return;
    var s = state();
    var p = (s.prefs || {});
    el.innerHTML =
      '<div class="push-row"><span>تنبيه الصلاة</span>' +
      '<button type="button" data-push="prayer" class="push-toggle' + (p.prayer !== false ? ' is-on' : '') + '"></button></div>' +
      '<div class="push-row"><span>ذكر كل ربع ساعة</span>' +
      '<button type="button" data-push="adhkar" class="push-toggle' + (p.adhkar !== false ? ' is-on' : '') + '"></button></div>' +
      '<p class="push-note">' + noteText() + '</p>';

    el.querySelectorAll('[data-push]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var s2 = state();
        var prefs = Object.assign({ prayer: true, adhkar: true }, s2.prefs || {});
        var key = btn.getAttribute('data-push');
        prefs[key] = !prefs[key];
        if (Notification.permission !== 'granted') {
          enable(prefs).then(function () { render(el); }).catch(function (err) { showError(el, err); });
        } else {
          updatePrefs(prefs).then(function () { render(el); }).catch(function (err) { showError(el, err); });
        }
      });
    });
  }

  function noteText() {
    if (!supported()) return 'المتصفح ده مش بيدعم إشعارات الويب.';
    if (isIOS() && !isStandalone()) return 'على الآيفون: ضيف نور على الشاشة الرئيسية الأول، وبعدين افتحه من الأيقونة وفعّل الإشعارات.';
    if (Notification.permission === 'denied') return 'الإشعارات مقفولة من إعدادات المتصفح. افتح إعدادات الموقع واسمح بها.';
    if (Notification.permission === 'granted') return 'الإشعارات مفعّلة — هتوصلك والتطبيق مقفول.';
    return 'دوس على أي مفتاح فوق عشان تسمح بالإشعارات.';
  }
  function showError(el, err) {
    var p = el.querySelector('.push-note');
    if (!p) return;
    var msg = String((err && err.message) || err);
    p.textContent = msg === 'ios-not-standalone'
      ? 'لازم تفتح نور من الأيقونة على الشاشة الرئيسية الأول.'
      : msg === 'denied'
        ? 'الإشعارات مرفوضة من المتصفح. فعّلها من إعدادات الموقع.'
        : 'مش عارف أفعل الإشعارات: ' + msg;
  }

  /* ---------- تهيئة ---------- */
  function init(el) {
    if (!supported()) return;
    /* لو مفعّل قبل كده، حدّث الاشتراك على السيرفر (endpoint ممكن يكون اتغير) */
    var s = state();
    if (Notification.permission === 'granted' && s.endpoint) {
      subscribe(s.prefs || { prayer: true, adhkar: true }).catch(function () {});
    }
    if (el) render(el);
  }

  window.NoorPush = {
    enable: enable,
    updatePrefs: updatePrefs,
    unsubscribe: unsubscribe,
    state: state,
    init: init,
    render: render,
    supported: supported,
    isIOS: isIOS,
    isStandalone: isStandalone
  };
})();
