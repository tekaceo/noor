/* ============================================================
   نور — Web Push (اشتراك حقيقي يوصل والتطبيق مقفول)
   iOS 16.4+ · التطبيق لازم يكون مضاف على الشاشة الرئيسية
   ============================================================ */
(function () {
  'use strict';

  var WORKER = 'https://noor-push.tekadev.workers.dev';
  var VAPID_PUBLIC = 'BGT2-Tix2Ua_rYLEgKMB9oQBAAvEb3dIiplMwBb1FtHs8HEsaTnYNdC9QMr9udZZSzJvxxvPhEvnBnJhOIYevYk';
  var STORE_KEY = 'noor.push';
  var EVERY_OPTIONS = [0.5, 1, 2, 3, 5, 10, 15];
  var DEFAULT_PREFS = { prayer: true, adhkar: true, adhkarEveryMinutes: 15 };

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
  function prefs() {
    var s = state();
    var p = s.prefs || {};
    return {
      prayer: p.prayer !== false,
      adhkar: p.adhkar !== false,
      adhkarEveryMinutes: EVERY_OPTIONS.indexOf(p.adhkarEveryMinutes) >= 0 ? p.adhkarEveryMinutes : DEFAULT_PREFS.adhkarEveryMinutes
    };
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
  function sendSubscription(sub, p) {
    var json = sub.toJSON();
    return post('/subscribe', {
      subscription: { endpoint: json.endpoint, keys: json.keys },
      prefs: p,
      tz: 'Africa/Cairo',
      city: 'Cairo'
    }).then(function (res) {
      /* السيرفر بيرفع أقل مدة لدقيقة، بس بنحتفظ باختيار المستخدم عشان المؤقّت المحلي يمشي على ٣٠ ثانية */
      var keep = Object.assign({}, (res && res.prefs) || p);
      if (p && typeof p.adhkarEveryMinutes === 'number') keep.adhkarEveryMinutes = p.adhkarEveryMinutes;
      saveState({ endpoint: json.endpoint, prefs: keep, at: Date.now() });
      return res;
    });
  }

  /* ---------- الاشتراك ---------- */
  function subscribe(p) {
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
    }).then(function (sub) { return sendSubscription(sub, p || prefs()); });
  }

  /* تحديث التفضيلات من غير إعادة اشتراك */
  function updatePrefs(p) {
    return registerSW().then(function (reg) {
      return reg.pushManager.getSubscription();
    }).then(function (sub) {
      if (!sub) return subscribe(p);
      return sendSubscription(sub, p);
    });
  }

  /* ---------- إلغاء ---------- */
  function unsubscribe() {
    return registerSW().then(function (reg) {
      return reg.pushManager.getSubscription();
    }).then(function (sub) {
      if (!sub) return { ok: true, removed: false };
      return post('/unsubscribe', { endpoint: sub.endpoint })
        .catch(function () {})
        .then(function () { return sub.unsubscribe(); })
        .then(function () { saveState({}); return { ok: true, removed: true }; });
    });
  }

  function requestPermission() {
    if (Notification.permission === 'granted') return Promise.resolve('granted');
    if (Notification.permission === 'denied') return Promise.resolve('denied');
    return Promise.resolve(Notification.requestPermission());
  }

  function enable(p) {
    if (isIOS() && !isStandalone()) return Promise.reject(new Error('ios-not-standalone'));
    return requestPermission().then(function (perm) {
      if (perm !== 'granted') throw new Error(perm);
      return subscribe(p || prefs());
    });
  }

  /* ---------- واجهة جاهزة ---------- */
  function render(el) {
    if (!el) return;
    var p = prefs();
    var LABELS = { 0.5: 'كل ٣٠ ثانية', 1: 'كل دقيقة', 2: 'كل دقيقتين', 3: 'كل ٣ دقائق', 5: 'كل ٥ دقائق', 10: 'كل ١٠ دقائق', 15: 'كل ربع ساعة' };
    var opts = EVERY_OPTIONS.map(function (n) {
      return '<option value="' + n + '"' + (n === p.adhkarEveryMinutes ? ' selected' : '') + '>' +
        (LABELS[n] || ('كل ' + n + ' دقيقة')) + '</option>';
    }).join('');

    el.innerHTML =
      '<div class="push-row"><span>تنبيه الصلاة</span>' +
      '<button type="button" data-push="prayer" class="push-toggle' + (p.prayer ? ' is-on' : '') + '"></button></div>' +
      '<div class="push-row"><span>الذكر</span>' +
      '<button type="button" data-push="adhkar" class="push-toggle' + (p.adhkar ? ' is-on' : '') + '"></button></div>' +
      '<div class="push-row"><span>كل قد إيه</span>' +
      '<select data-push-every>' + opts + '</select></div>' +
      '<p class="push-note">' + noteText() + '</p>';

    function commit(next) {
      var go = Notification.permission === 'granted' ? updatePrefs(next) : enable(next);
      go.then(function () { render(el); }).catch(function (err) { showError(el, err); });
    }

    el.querySelectorAll('[data-push]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = prefs();
        var key = btn.getAttribute('data-push');
        next[key] = !next[key];
        commit(next);
      });
    });
    var sel = el.querySelector('[data-push-every]');
    if (sel) {
      sel.addEventListener('change', function () {
        var next = prefs();
        next.adhkarEveryMinutes = parseInt(sel.value, 10) || DEFAULT_PREFS.adhkarEveryMinutes;
        commit(next);
      });
    }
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

  function init(el) {
    if (!supported()) return;
    var s = state();
    if (Notification.permission === 'granted' && s.endpoint) {
      subscribe(prefs()).catch(function () {});
    }
    if (el) render(el);
  }

  window.NoorPush = {
    enable: enable,
    updatePrefs: updatePrefs,
    unsubscribe: unsubscribe,
    state: state,
    prefs: prefs,
    init: init,
    render: render,
    supported: supported,
    isIOS: isIOS,
    isStandalone: isStandalone
  };
})();
