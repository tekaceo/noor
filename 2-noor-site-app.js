/* ============================================================
   نور — Noor  ·  app.js
   Vanilla JS, no build step. Everything persists in localStorage.
   ============================================================ */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- tiny store ---------- */
  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; }
      catch (e) { return fb; }
    },
    set: function (k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
    }
  };

  function buzz(pattern) {
    if (navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) {} }
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  /* المواقيت بتيجي من السيرفر 24 ساعة، وبتتعرض 12 ساعة بـ ص/م */
  /* ---- أرقام لاتينية في كل حاجة بتتعرض: مصدر واحد لكل رقم في الواجهة ---- */
  var AR_D = '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669';
  function num(v) {
    return String(v).replace(/[\u0660-\u0669]/g, function (c) { return String(AR_D.indexOf(c)); });
  }
  /* نطاق أرقام جوّه نص عربي بيتعزل LTR عشان ما ينعكسش: 13\u201315 مش 15\u201313 */
  function numRange(a, b) { return '<bdi dir="ltr">' + num(a) + '\u2013' + num(b) + '</bdi>'; }

  function to12(hm) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(hm || ''));
    if (!m) return '—';
    var h = parseInt(m[1], 10);
    var h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ':' + m[2] + ' ' + (h < 12 ? 'ص' : 'م');
  }
  function ddmmyyyy(d) { return pad(d.getDate()) + '-' + pad(d.getMonth() + 1) + '-' + d.getFullYear(); }
  function todayKey() { return ddmmyyyy(new Date()); }

  /* ============================================================
     ROUTER
     ============================================================ */
  var VIEWS = ['home', 'salah', 'fasting', 'tasbih', 'adhkar', 'ramadan', 'qibla'];
  var TAB_FOR = { qibla: 'salah' };  /* القبلة بتفتح من صلواتي، فالتاب بتاعها يفضل مضاء */
  var current = 'home';

  function setView(name, opts) {
    if (VIEWS.indexOf(name) === -1) name = 'home';
    current = name;
    VIEWS.forEach(function (v) {
      var el = document.getElementById('view-' + v);
      if (!el) return;
      var on = v === name;
      el.hidden = !on;
      el.classList.toggle('is-active', on);
      if (on) revealIn(el);
    });
    $$('.nav-link, .tab').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.view === (TAB_FOR[name] || name));
      if (b.classList.contains('nav-link')) b.setAttribute('aria-current', b.dataset.view === (TAB_FOR[name] || name) ? 'page' : 'false');
    });
    if (typeof qiblaEnter === 'function') qiblaEnter(name);
    if (!opts || !opts.keepScroll) {
      var scroller = document.getElementById('main');
      if (scroller) scroller.scrollTop = 0;
      window.scrollTo(0, 0);
    }
    if (history.replaceState) history.replaceState(null, '', '#' + name);
  }

  function revealIn(root) {
    var items = $$('.card, .dua, .countdown, .tasbih-stage, .quick-card, .prayer-card', root);
    items.forEach(function (el, i) {
      if (reduceMotion) { el.classList.add('reveal', 'is-in'); return; }
      el.classList.add('reveal');
      setTimeout(function () { el.classList.add('is-in'); }, 40 + i * 55);
    });
  }

  $$('.nav-link, .tab').forEach(function (b) {
    b.addEventListener('click', function () { setView(b.dataset.view); });
  });
  $$('.quick-card').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      setView(a.getAttribute('href').replace('#', ''));
    });
  });

  /* ============================================================
     PRAYER TIMES  (Aladhan API, no key)
     ============================================================ */
  var FALLBACK = { lat: 30.0131, lon: 31.2089, label: 'الجيزة، مصر', fallback: true };
  var NAMES = { Fajr: 'الفجر', Sunrise: 'الشروق', Dhuhr: 'الظهر', Asr: 'العصر', Maghrib: 'المغرب', Isha: 'العشاء' };
  var ORDER = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

  var prayer = { today: null, tomorrow: null, hijri: null, loc: store.get('noor.loc', null) || FALLBACK,
                 method: parseInt(store.get('noor.method', 5), 10) || 5 };

  /* ---- جسر التطبيق الأندرويد (NoorGeo) ----
     جوه التطبيق: window.NoorGeo موجود.
       NoorGeo.ask()  -> بينادي على إذن الموقع، والنتيجة بترجع في
                         window.noorOnLocation(json) = {ok:true,lat,lon} أو
                         {ok:false,error:'denied'|'timeout'|'no-provider'}
       NoorGeo.state()-> {granted, providers, fallback} من غير ما يسأل
       NoorGeo.startHeading()/stopHeading() -> البوصلة، والقراءة بترجع في
                         window.noorOnHeading(deg, acc) من الشمال الحقيقي
     بره التطبيق مفيش NoorGeo، فبنفضل على navigator.geolocation
     و deviceorientationabsolute زي ما هما.
     مبنطلبش الموقع وقت التحميل — بس لما يدوس «موقعي». */
  /* الجسر الأصلي بيتحقن بعد تحميل الصفحة، فبنقراه وقت الاستخدام مش وقت التحميل */
  function ngPick(geoName, nativeName) {
    var g = window.NoorGeo || null, n = window.NoorNative || null;
    if (g && typeof g[geoName] === 'function') {
      return function () { return g[geoName].apply(g, arguments); };
    }
    if (n && typeof n[nativeName] === 'function') {
      return function () { return n[nativeName].apply(n, arguments); };
    }
    return null;
  }

  var NG = {
    get ask() { return ngPick('ask', 'requestLocation'); },
    get state() { return ngPick('state', 'locationState'); },
    get start() { return ngPick('startHeading', 'startHeading'); },
    get stop() { return ngPick('stopHeading', 'stopHeading'); },
    get track() { return ngPick('startTracking', 'startTracking'); },
    get untrack() { return ngPick('stopTracking', 'stopTracking'); },
    get save() { return ngPick('savePlace', 'savePlace'); }
  };

  var GEO_FAIL = 'مش قادر أوصل للموقع، بستخدم الجيزة';
  var geoWait = 0, geoBtn = null;

  function geoBusy(on) {
    if (!geoBtn) return;
    geoBtn.disabled = !!on;
    geoBtn.style.opacity = on ? '.6' : '';
    if (!on) geoBtn = null;
  }

  function nativePos(o) {
    if (!o || typeof o.lat !== 'number' || typeof o.lon !== 'number') return null;
    if (!isFinite(o.lat) || !isFinite(o.lon)) return null;
    if (Math.abs(o.lat) > 90 || Math.abs(o.lon) > 180) return null;
    return { lat: o.lat, lon: o.lon, label: o.label || 'موقعك الحالي', native: true, fallback: false };
  }

  function geoFail() {
    clearTimeout(geoWait);
    geoBusy(false);
    /* لو التطبيق بعت موقع حقيقي مش بنرجّع للجيزة */
    if (!prayer.loc || !prayer.loc.native) { prayer.loc = FALLBACK; loadPrayer(); }
    var pl = $('#place-label');
    if (pl) pl.textContent = GEO_FAIL;   /* بعد loadPrayer عشان ميتكتبش فوقها */
  }

  /* التطبيق بينادي الدالة دي بالنتيجة */
  window.noorOnLocation = function (json) {
    var o = json;
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { o = null; } }
    if (o && o.mode === 'track') { qiblaTrackFix(o); return; }
    if (o && o.ok) {
      var loc = nativePos(o);
      if (loc) {
        clearTimeout(geoWait);
        geoBusy(false);
        applyPlace(loc);
        return;
      }
    }
    geoFail();
    if (current === 'qibla' && (qibla.state === 'locating' || qibla.state === 'locfail')) {
      qiblaState(o && o.error === 'denied' ? 'locdenied'
        : (o && o.error === 'no-provider' ? 'locoff' : 'locfail'));
    }
  };

  /* مكان حقيقي جديد: بنحفظه ونعيد المواقيت والقبلة عليه */
  function applyPlace(loc) {
    if (!loc || typeof loc.lat !== 'number' || typeof loc.lon !== 'number') return;
    clearTimeout(qibla.wait);
    prayer.loc = loc;
    store.set('noor.loc', loc);
    loadPrayer();
    qiblaCard(); qiblaPaint();
    nativeSavePlace(loc);
    geocodeLabel(loc);
    if (current === 'qibla') { qiblaSensors(); qiblaTrackStart(); }
  }

  /* بنبعت المكان للتطبيق عشان المواقيت والمنبّهات تتحسب من مكانه الحقيقي */
  function nativeSavePlace(loc) {
    if (!NG || !NG.save || !loc) return;
    var tz = '';
    try { tz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || ''; } catch (e) { tz = ''; }
    try { NG.save(loc.lat, loc.lon, loc.label || '', prayer.method || 5, tz, loc.country || ''); } catch (e) {}
  }

  /* اسم البلد والمدينة (اختياري): بيفيد في اسم المكان وفي اختيار طريقة الحساب */
  var geoNameWait = 0;
  function geocodeLabel(loc) {
    if (!loc || loc.geocoded) return;
    if (typeof fetch !== 'function') return;
    loc.geocoded = true;
    var url = 'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + loc.lat +
      '&longitude=' + loc.lon + '&localityLanguage=ar';
    var ctl = null;
    try { ctl = new AbortController(); } catch (e) { ctl = null; }
    clearTimeout(geoNameWait);
    if (ctl) geoNameWait = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 7000);
    fetch(url, ctl ? { signal: ctl.signal, cache: 'no-store' } : { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        clearTimeout(geoNameWait);
        if (!j) return;
        var city = j.city || j.locality || j.principalSubdivision || '';
        var country = j.countryName || '';
        var code = (j.countryCode || '').toUpperCase();
        var label = [city, country].filter(Boolean).join('، ');
        if (label) loc.label = label;
        if (code) loc.country = code;
        var before = prayer.method;
        if (code) prayer.method = methodFor(code, prayer.method);
        if (prayer.loc === loc) {
          prayer.loc = loc;
          store.set('noor.loc', loc);
          qiblaCard(); qiblaPaint();
          nativeSavePlace(loc);
        }
        if (prayer.method !== before) { store.set('noor.method', prayer.method); loadPrayer(); }
      })
      .catch(function () { clearTimeout(geoNameWait); });
  }

  /* طريقة حساب المواقيت حسب البلد: مصر هيئة المساحة المصرية، وغيرها الأقرب له */
  var METHOD_BY_COUNTRY = {
    EG: 5, SD: 5, LY: 5, SA: 4, AE: 16, KW: 9, QA: 10, BH: 8, OM: 8, YE: 8,
    JO: 23, LB: 3, SY: 3, IQ: 3, PS: 3, TN: 3, DZ: 3, MA: 3, MR: 3, SO: 3, DJ: 3, KM: 3,
    TR: 13, PK: 1, IN: 1, BD: 1, AF: 1, IR: 7, ID: 20, MY: 17, SG: 11, BN: 11,
    US: 2, CA: 2, GB: 3, FR: 12, DE: 3, NL: 3, BE: 3, ES: 3, IT: 3, SE: 3, NO: 3,
    DK: 3, FI: 3, RU: 3, AU: 3, NZ: 3, ZA: 3, NG: 3, KE: 3, GH: 3, ET: 3, BR: 3, AR: 3
  };

  function methodFor(code, prev) {
    if (code && METHOD_BY_COUNTRY[code]) return METHOD_BY_COUNTRY[code];
    return prev || 5;
  }

  /* المسافة بين نقطتين بالمتر */
  function metersBetween(a, b) {
    if (!a || !b) return 1e9;
    var R = 6371000, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var s1 = Math.sin(dLat / 2), s2 = Math.sin(dLon / 2);
    var h = s1 * s1 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * s2 * s2;
    return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }

  function apiUrl(day, loc) {
    return 'https://api.aladhan.com/v1/timings/' + ddmmyyyy(day) +
      '?latitude=' + loc.lat + '&longitude=' + loc.lon +
      '&method=' + (prayer.method || 5) + '&school=0';
  }

  function fetchDay(day, loc) {
    return fetch(apiUrl(day, loc), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) { return j && j.data ? j.data : null; })
      .catch(function () { return null; });
  }

  function atTime(hhmm, base) {
    var p = (hhmm || '00:00').split(':');
    var d = new Date(base);
    d.setHours(parseInt(p[0], 10), parseInt(p[1], 10), 0, 0);
    return d;
  }

  function renderHijri(hijri) {
    var el = $('#hijri-date');
    if (!hijri) { el.textContent = new Date().toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return; }
    var wd = (hijri.weekday && hijri.weekday.ar) ? hijri.weekday.ar : '';
    var mo = (hijri.month && hijri.month.ar) ? hijri.month.ar : '';
    el.textContent = [wd, num(hijri.day) + ' ' + mo + ' ' + num(hijri.year) + ' هـ'].filter(Boolean).join(' · ');
  }

  /* جمع عربي صح: 1 مفرد، 2 مثنى، 3-10 جمع، 11+ مفرد */
  function arUnit(n, one, two, few) {
    if (n === 1) return one;
    if (n === 2) return two;
    if (n >= 3 && n <= 10) return few;
    return one;
  }

  function renderGridSkeleton() {
    var grid = $('#prayer-grid');
    if (!grid) return;
    var cell = '<li class="prayer-item">' +
      '<span class="skeleton" style="width:34px;height:9px"></span>' +
      '<span class="skeleton" style="width:44px;height:14px;margin-top:9px"></span></li>';
    var html = '';
    for (var i = 0; i < 6; i++) html += cell;
    grid.innerHTML = html;
  }

  function renderGridError() {
    var grid = $('#prayer-grid');
    if (!grid) return;
    grid.innerHTML = '<li class="grid-state">' +
      '<span>تعذّر جلب المواقيت. اتأكد من الاتصال وجرّب تاني.</span>' +
      '<button type="button" id="prayer-retry">جرّب تاني</button></li>';
  }

  function renderGrid(timings) {
    var grid = $('#prayer-grid');
    grid.innerHTML = '';
    ORDER.forEach(function (k) {
      if (!timings[k]) return;
      var li = document.createElement('li');
      li.className = 'prayer-item';
      li.dataset.key = k;
      li.innerHTML = '<span class="p-name">' + NAMES[k] + '</span>' +
        '<span class="p-time">' + to12(timings[k]) + '</span>';
      grid.appendChild(li);
    });
  }

  function nextPrayer(now) {
    var t = prayer.today;
    if (!t) return null;
    for (var i = 0; i < ORDER.length; i++) {
      var k = ORDER[i];
      if (k === 'Sunrise') continue;
      var when = atTime(t[k], now);
      if (when > now) return { key: k, at: when };
    }
    if (prayer.tomorrow) return { key: 'Fajr', at: atTime(prayer.tomorrow.Fajr, new Date(now.getTime() + 864e5)) };
    return null;
  }

  function tick() {
    var now = new Date();
    if (sstate.date !== todayKey()) {
      sstate = { date: todayKey(), done: {} };
      saveSalah();
      renderSalah();
    }
    var n = nextPrayer(now);
    if (!n) return;
    var diff = Math.max(0, n.at - now);
    var h = Math.floor(diff / 36e5);
    var m = Math.floor((diff % 36e5) / 6e4);
    var s = Math.floor((diff % 6e4) / 1e3);
    $('#next-name').textContent = 'صلاة ' + NAMES[n.key];
    $('#next-time').textContent = to12(pad(n.at.getHours()) + ':' + pad(n.at.getMinutes()));
    $('#next-countdown').textContent = 'بعد ' +
      (h ? h + ' ' + arUnit(h, 'ساعة', 'ساعتين', 'ساعات') + ' و' : '') +
      m + ' ' + arUnit(m, 'دقيقة', 'دقيقتين', 'دقائق') +
      (h ? '' : ' و' + s + ' ' + arUnit(s, 'ثانية', 'ثانيتين', 'ثواني'));
    $$('.prayer-item').forEach(function (li) {
      li.classList.toggle('is-next', li.dataset.key === n.key);
    });
  }

  function loadPrayer() {
    var now = new Date();
    var loc = prayer.loc;
    $('#place-label').textContent = loc.label || 'موقعك الحالي';
    var key = 'noor.prayer.' + ddmmyyyy(now) + '.' + loc.lat.toFixed(2) + ',' + loc.lon.toFixed(2) +
      '.' + (prayer.method || 5);
    var cached = store.get(key, null);

    function apply(today, hijri) {
      prayer.today = today;
      prayer.hijri = hijri;
      renderGrid(today);
      renderHijri(hijri);
      renderSalah();
      renderFasting();
      renderMissed();
      tick();
    }

    if (cached && cached.today) { apply(cached.today, cached.hijri); }
    else { $('#next-countdown').textContent = 'جارٍ جلب المواقيت…'; renderGridSkeleton(); }

    Promise.all([fetchDay(now, loc), fetchDay(new Date(now.getTime() + 864e5), loc)]).then(function (res) {
      var today = res[0], tom = res[1];
      if (!today) {
        if (!cached) { $('#next-countdown').textContent = 'تعذّر جلب المواقيت — تحقّق من الاتصال'; renderGridError(); }
        return;
      }
      prayer.tomorrow = tom ? tom.timings : null;
      apply(today.timings, today.date ? today.date.hijri : null);
      store.set(key, { today: today.timings, hijri: today.date ? today.date.hijri : null });
    });
  }

  $('#prayer-grid').addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('#prayer-retry') : null;
    if (!b) return;
    renderGridSkeleton();
    loadPrayer();
  });

  $('#locate-btn').addEventListener('click', function () {
    var btn = this;
    if (btn.disabled) return;

    /* جوه التطبيق: الموقع بييجي من الجسر، والنتيجة في noorOnLocation */
    if (NG && NG.ask) {
      var st = null;
      try { st = NG.state ? NG.state() : null; } catch (e) { st = null; }
      if (typeof st === 'string') { try { st = JSON.parse(st); } catch (e2) { st = null; } }
      if (st && st.granted === false && !st.providers) { geoFail(); return; }
      btn.disabled = true; btn.style.opacity = '.6'; geoBtn = btn;
      clearTimeout(geoWait);
      geoWait = setTimeout(geoFail, 15000);   /* التطبيق سكت */
      try { NG.ask(); } catch (e) { geoFail(); }
      return;
    }

    if (!navigator.geolocation) { $('#place-label').textContent = 'المتصفح لا يدعم تحديد الموقع'; return; }
    btn.disabled = true;
    btn.style.opacity = '.6';
    navigator.geolocation.getCurrentPosition(function (pos) {
      btn.disabled = false; btn.style.opacity = '';
      applyPlace({ lat: pos.coords.latitude, lon: pos.coords.longitude,
                   label: 'موقعك الحالي', native: false, fallback: false });
    }, function () {
      btn.disabled = false; btn.style.opacity = '';
      if (!prayer.loc || !prayer.loc.native) { prayer.loc = FALLBACK; loadPrayer(); }
      $('#place-label').textContent = GEO_FAIL;
    }, { timeout: 8000, maximumAge: 600000 });
  });

  /* ============================================================
     TASBIH
     ============================================================ */
  var DHIKR = [
    { id: 'subhan', label: 'سبحان الله', target: 33 },
    { id: 'hamd', label: 'الحمد لله', target: 33 },
    { id: 'akbar', label: 'الله أكبر', target: 33 },
    { id: 'tahlil', label: 'لا إله إلا الله', target: 33 },
    { id: 'istighfar', label: 'أستغفر الله', target: 33 },
    { id: 'salawat', label: 'اللهم صلِّ على محمد', target: 33 }
  ];
  var RING_LEN = 2 * Math.PI * 112;
  var tstate = store.get('noor.tasbih', { active: 'subhan', data: {} });
  if (!tstate.data) tstate.data = {};
  DHIKR.forEach(function (d) { if (!tstate.data[d.id]) tstate.data[d.id] = { c: 0, r: 0 }; });

  function activeDhikr() {
    for (var i = 0; i < DHIKR.length; i++) if (DHIKR[i].id === tstate.active) return DHIKR[i];
    return DHIKR[0];
  }

  function renderPills() {
    var box = $('#dhikr-pills');
    box.innerHTML = '';
    DHIKR.forEach(function (d) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pill' + (d.id === tstate.active ? ' is-active' : '');
      b.textContent = d.label;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', d.id === tstate.active ? 'true' : 'false');
      b.addEventListener('click', function () {
        tstate.active = d.id;
        store.set('noor.tasbih', tstate);
        renderPills(); renderTasbih();
        buzz(6);
      });
      box.appendChild(b);
    });
  }

  /* ---------- أشكال العدّاد الثلاثة ---------- */
  var tmode = store.get('noor.tasbihMode', 'beads');
  var STAR_ROT = 0;
  var SVGNS = 'http://www.w3.org/2000/svg';

  function polar(cx, cy, r, deg) {
    var a = (deg - 90) * Math.PI / 180;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  }

  var BEAD_N = 33;
  var BEAD_ROT = -8;
  var BEAD_CX = 160, BEAD_CY = 166;
  var BEAD_LOOP = [
    { a: [161, 34], c1: [173, 54], c2: [262, 104], b: [264, 196] },
    { a: [264, 196], c1: [264, 248], c2: [216, 281], b: [158, 281] },
    { a: [158, 281], c1: [100, 281], c2: [56, 248], b: [56, 196] },
    { a: [56, 196], c1: [56, 104], c2: [145, 54], b: [161, 34] }
  ];
  var BEAD_R = 9.7;
  var BEADS = { pts: [], cum: [0], total: 0, st: [], active: 0, bottom: [161, 274] };

  function rotPt(p) {
    var a = BEAD_ROT * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    var x = p[0] - BEAD_CX, y = p[1] - BEAD_CY;
    return [BEAD_CX + x * c - y * s, BEAD_CY + x * s + y * c];
  }

  function rotVec(v) {
    var a = BEAD_ROT * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
  }

  function bezPt(a, c1, c2, b, t) {
    var mt = 1 - t, w0 = mt * mt * mt, w1 = 3 * mt * mt * t, w2 = 3 * mt * t * t, w3 = t * t * t;
    return [w0 * a[0] + w1 * c1[0] + w2 * c2[0] + w3 * b[0],
            w0 * a[1] + w1 * c1[1] + w2 * c2[1] + w3 * b[1]];
  }

  function buildLoop() {
    var pts = [], cum = [0], i, k, seg, STEPS = 44;
    for (i = 0; i < BEAD_LOOP.length; i++) {
      seg = BEAD_LOOP[i];
      for (k = (i ? 1 : 0); k <= STEPS; k++) {
        pts.push(rotPt(bezPt(seg.a, seg.c1, seg.c2, seg.b, k / STEPS)));
      }
    }
    for (i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.sqrt(Math.pow(pts[i][0] - pts[i - 1][0], 2) +
                                      Math.pow(pts[i][1] - pts[i - 1][1], 2)));
    }
    BEADS.pts = pts; BEADS.cum = cum; BEADS.total = cum[cum.length - 1];

    var low = pts[0];
    for (i = 1; i < pts.length; i++) if (pts[i][1] > low[1]) low = pts[i];
    BEADS.bottom = low;
  }

  function loopAt(len) {
    var cum = BEADS.cum, lo = 0, hi = cum.length - 1, mid;
    len = ((len % BEADS.total) + BEADS.total) % BEADS.total;
    while (lo < hi - 1) { mid = (lo + hi) >> 1; if (cum[mid] <= len) lo = mid; else hi = mid; }
    var span = (cum[hi] - cum[lo]) || 1, t = (len - cum[lo]) / span;
    var p0 = BEADS.pts[lo], p1 = BEADS.pts[hi];
    return [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
  }

  function loopTangent(len) {
    var a = loopAt(len - 1.8), b = loopAt(len + 1.8);
    var dx = b[0] - a[0], dy = b[1] - a[1], m = Math.sqrt(dx * dx + dy * dy) || 1;
    return [dx / m, dy / m];
  }

  function svgEl(name, attrs, cls) {
    var e = document.createElementNS(SVGNS, name);
    if (cls) e.setAttribute('class', cls);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function makeBead(x, y, i, scl) {
    var g = svgEl('g', {
      'class': 'tbead',
      transform: 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') scale(' +
                 (scl || 1).toFixed(3) + ')'
    });
    var inner = svgEl('g', { 'class': 'tbead-in' });

    var variant = i % 7;
    inner.appendChild(svgEl('circle', {
      r: BEAD_R, 'class': 'tbead-body',
      fill: 'url(#' + (variant === 3 ? 'woodG2' : variant === 4 ? 'woodG3' : 'woodG') + ')'
    }));

    var grain = svgEl('g', {
      'class': 'tbead-grain',
      'clip-path': 'url(#beadClip)',
      transform: 'rotate(' + (((i * 53) % 180) - 90) + ')'
    });
    [
      'M-10.4 -4.2 C-4.6 -6.6 3.8 -2.8 10.4 -5',
      'M-10.4 -0.4 C-3.4 -2.6 3.4 2.4 10.4 -0.2',
      'M-10.4 3.4 C-4.4 1.8 4.4 4.6 10.4 3',
      'M-10.4 6.4 C-4.6 5.2 4.6 7.4 10.4 6.2'
    ].forEach(function (d) { grain.appendChild(svgEl('path', { d: d })); });
    grain.appendChild(svgEl('path', { d: 'M-10.4 1.6 C-3 0.2 3 3.6 10.4 2.2', 'class': 'tg-hi' }));
    inner.appendChild(grain);

    inner.appendChild(svgEl('ellipse', {
      'class': 'tbead-shade', cx: 1.4, cy: 5.6, rx: 6.4, ry: 3.6
    }));
    inner.appendChild(svgEl('circle', { r: BEAD_R - 1.3, 'class': 'tbead-bevel' }));
    inner.appendChild(svgEl('ellipse', {
      'class': 'tbead-spec',
      cx: -3, cy: -3.6, rx: 3.4, ry: 2.2,
      transform: 'rotate(-28 -3 -3.6)'
    }));
    inner.appendChild(svgEl('circle', { r: BEAD_R, 'class': 'tbead-rim' }));

    g.appendChild(inner);
    return g;
  }

  function buildBeads() {
    var g = $('#tbeads-g');
    if (!g) return;
    buildLoop();

    var strand = $('#tbeads-strand');
    if (strand) {
      var d = 'M' + BEAD_LOOP[0].a[0] + ' ' + BEAD_LOOP[0].a[1];
      BEAD_LOOP.forEach(function (sg) {
        var a = rotPt(sg.c1), b = rotPt(sg.c2), c = rotPt(sg.b);
        d += ' C' + a[0].toFixed(1) + ' ' + a[1].toFixed(1) + ' ' +
             b[0].toFixed(1) + ' ' + b[1].toFixed(1) + ' ' +
             c[0].toFixed(1) + ' ' + c[1].toFixed(1);
      });
      strand.setAttribute('d', d + ' Z');
    }

    var shadow = $('#tbeads-shadow');
    if (shadow) shadow.innerHTML = '';
    g.innerHTML = '';
    BEADS.st = [];

    for (var i = 0; i < BEAD_N; i++) {
      var len = (i / BEAD_N) * BEADS.total;
      var p = loopAt(len);
      var tg = loopTangent(len);
      var nx = tg[1], ny = -tg[0];
      if ((p[0] - 160) * nx + (p[1] - 166) * ny < 0) { nx = -nx; ny = -ny; }

      /* الخرزات مش على دايرة هندسية: كل حبة لها ميل بسيط وحجم مختلف شوية */
      var jit = Math.sin(i * 2.399) * 1.9 + Math.sin(i * 0.73 + 1.1) * 0.9;
      var scl = 1 + Math.sin(i * 1.71 + 0.4) * 0.06;
      p = [p[0] + nx * jit, p[1] + ny * jit];
      BEADS.st.push({ x: p[0], y: p[1], tx: tg[0], ty: tg[1], nx: nx, ny: ny });

      var bead = makeBead(p[0], p[1], i, scl);
      bead.style.setProperty('--lx', (nx * 2.6).toFixed(2) + 'px');
      bead.style.setProperty('--ly', (ny * 2.6).toFixed(2) + 'px');
      g.appendChild(bead);

      if (shadow) {
        shadow.appendChild(svgEl('ellipse', {
          cx: (p[0] + 1.8).toFixed(2), cy: (p[1] + 4.4).toFixed(2),
          rx: (9.2 * scl).toFixed(2), ry: (7.2 * scl).toFixed(2)
        }));
      }
    }

    buildTail();
  }

  function buildTail() {
    var tail = $('#tbeads-tail');
    if (!tail) return;
    tail.innerHTML = '';
    var bx = BEADS.bottom[0], by = BEADS.bottom[1];

    tail.appendChild(svgEl('ellipse', {
      'class': 'tj-shadow', cx: (bx + 1.6).toFixed(2), cy: (by + 26).toFixed(2),
      rx: 11, ry: 7
    }));
    tail.appendChild(svgEl('path', {
      'class': 'tj-string', d: 'M' + bx.toFixed(1) + ' ' + (by + 10).toFixed(1) +
        ' V' + (by + 15).toFixed(1)
    }));
    tail.appendChild(svgEl('ellipse', {
      'class': 'tj-bead', cx: bx.toFixed(1), cy: by.toFixed(1), rx: 9.4, ry: 12.4
    }));
    tail.appendChild(svgEl('ellipse', {
      'class': 'tj-rim', cx: bx.toFixed(1), cy: by.toFixed(1), rx: 9.4, ry: 12.4
    }));
    tail.appendChild(svgEl('ellipse', {
      'class': 'tj-spec', cx: (bx - 3.2).toFixed(1), cy: (by - 4.6).toFixed(1), rx: 3.2, ry: 4.6
    }));
    tail.appendChild(svgEl('ellipse', {
      'class': 'tj-knot', cx: bx.toFixed(1), cy: (by + 19).toFixed(1), rx: 4.4, ry: 3.6
    }));
    tail.appendChild(svgEl('path', {
      'class': 'tassel-band',
      d: 'M' + (bx - 5.2).toFixed(1) + ' ' + (by + 22).toFixed(1) +
         ' Q' + bx.toFixed(1) + ' ' + (by + 24.6).toFixed(1) + ' ' +
         (bx + 5.2).toFixed(1) + ' ' + (by + 22).toFixed(1)
    }));

    var threads = [];
    var spans = [-12.5, -8.2, -3.8, 0.4, 4.6, 9, 13];
    spans.forEach(function (dx, k) {
      var len = 26 + (k % 3 ? 2.5 : 0);
      threads.push('M' + (bx + dx * 0.32).toFixed(1) + ' ' + (by + 23).toFixed(1) +
                   ' L' + (bx + dx).toFixed(1) + ' ' + (by + 23 + len).toFixed(1));
    });
    tail.appendChild(svgEl('path', { 'class': 'tassel-threads', d: threads.join(' ') }));
  }

  function buildStar() {
    var g = $('#tstar-g');
    if (!g) return;
    g.innerHTML = '';
    var cx = 120, cy = 120, rOut = 106, rIn = 42;
    for (var k = 0; k < 8; k++) {
      var a0 = k * 45, a1 = a0 + 45;
      var tip = polar(cx, cy, rOut, a0 + 22.5);
      var s0 = polar(cx, cy, rIn, a0), s1 = polar(cx, cy, rIn, a1);
      var p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('d', 'M' + cx + ' ' + cy +
        ' L' + s0.x.toFixed(1) + ' ' + s0.y.toFixed(1) +
        ' L' + tip.x.toFixed(1) + ' ' + tip.y.toFixed(1) +
        ' L' + s1.x.toFixed(1) + ' ' + s1.y.toFixed(1) + ' Z');
      p.setAttribute('class', 'tstar-seg');
      g.appendChild(p);
    }
  }

  function renderBeads(inRound, target) {
    var beads = $$('#tbeads-g .tbead');
    if (!beads.length) return;
    var done = Math.round((inRound / target) * beads.length);
    var active = Math.min(done, beads.length - 1);
    BEADS.active = active;
    beads.forEach(function (b, i) {
      b.classList.toggle('is-done', i < done);
      b.classList.toggle('is-active', i === active);
    });
  }

  function nudgeBeads() {
    var g = $('#tbeads-g');
    if (!g || tmode !== 'beads') return;
    var st = BEADS.st[BEADS.active];
    if (!st) return;
    g.style.setProperty('--nx', (st.tx * 1.9).toFixed(2) + 'px');
    g.style.setProperty('--ny', (st.ty * 1.9).toFixed(2) + 'px');
    g.classList.remove('nudge');
    requestAnimationFrame(function () { g.classList.add('nudge'); });
  }

  function renderStar(inRound, target) {
    var segs = $$('#tstar-g .tstar-seg');
    if (!segs.length) return;
    var p = target ? inRound / target : 0;
    segs.forEach(function (seg, k) {
      var f = Math.max(0, Math.min(1, p * 8 - k));
      seg.style.opacity = String(0.16 + f * 0.84);
    });
  }

  function setTmode(m) {
    tmode = m;
    store.set('noor.tasbihMode', m);
    var st = $('#tasbih-stage');
    if (st) st.setAttribute('data-mode', m);
    $$('#tasbih-modes [data-mode]').forEach(function (b) {
      var on = b.getAttribute('data-mode') === m;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    renderTasbih();
  }

  function renderTasbih() {
    var d = activeDhikr();
    var rec = tstate.data[d.id];
    var inRound = rec.c % d.target;
    var stage = $('#tasbih-stage');
    if (stage) stage.setAttribute('data-mode', tmode);
    var dn = $('#tasbih-dhikr');
    if (dn) dn.textContent = d.label;
    renderBeads(inRound, d.target);
    renderStar(inRound, d.target);
    $('#tasbih-count').textContent = rec.c;
    var resetBtn = $('#reset-btn');
    if (resetBtn) {
      var nothing = rec.c === 0;
      resetBtn.disabled = nothing;
      resetBtn.setAttribute('aria-disabled', nothing ? 'true' : 'false');
    }
    $('#tasbih-target').textContent = 'من ' + num(d.target);
    $('#ring-fill').style.strokeDashoffset = String(RING_LEN - (inRound / d.target) * RING_LEN);
    $('#tasbih-btn').classList.toggle('is-full', rec.c > 0 && inRound === 0);
    var tapHint = tmode === 'star' ? 'اضغط النجمة للعدّ'
      : tmode === 'neon' ? 'اضغط الشاشة للعدّ' : 'اضغط الخرزات للعدّ';
    $('#tasbih-hint').textContent = rec.c === 0 ? tapHint
      : (inRound === 0 ? 'تمّت الدورة — تابع' : 'اضغط بعد كل مرة');
    var roundsBox = $('#rounds-box');
    roundsBox.hidden = rec.r < 1;
    $('#rounds-num').textContent = num(rec.r);
    var q = $('#quick-tasbih');
    if (q) q.textContent = num(rec.c);
  }

  var lastTapAt = 0;

  function tasbihTap() {
    /* ضغطة واحدة = عدّة واحدة، حتى لو الويب فيو بعت الحدث مرتين */
    var now = Date.now();
    if (now - lastTapAt < 45) return;
    lastTapAt = now;
    var d = activeDhikr();
    var rec = tstate.data[d.id];
    rec.c += 1;
    if (rec.c % d.target === 0) {
      rec.r = Math.floor(rec.c / d.target);
      buzz([14, 45, 14]);
      var btn = $('#tasbih-btn');
      btn.classList.remove('pulse');
      void btn.offsetWidth;
      btn.classList.add('pulse');
    } else {
      buzz(9);
    }
    STAR_ROT += 6;
    var sg = $('#tstar-g');
    if (sg) sg.style.transform = 'rotate(' + STAR_ROT + 'deg)';
    store.set('noor.tasbih', tstate);
    renderTasbih();
    nudgeBeads();
  }

  /* الضغط بيتحسب مرة واحدة على pointerup — من غير click خالص،
     عشان مفيش تحديد نص ولا عدّ مزدوج */
  function bindTap(el) {
    if (!el) return;
    var press = null;
    el.addEventListener('pointerdown', function (e) {
      if (e.isPrimary === false) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      press = { x: e.clientX, y: e.clientY, id: e.pointerId };
      if (e.cancelable) e.preventDefault();
    });
    el.addEventListener('pointerup', function (e) {
      if (!press || e.pointerId !== press.id) { press = null; return; }
      var moved = Math.abs(e.clientX - press.x) > 26 || Math.abs(e.clientY - press.y) > 26;
      press = null;
      if (!moved) tasbihTap();
    });
    el.addEventListener('pointercancel', function () { press = null; });
    el.addEventListener('pointerleave', function () { press = null; });
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  bindTap($('#tasbih-btn'));
  bindTap($('#tbeads'));
  bindTap(document.querySelector('.tstar'));
  $('#tasbih-btn').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      tasbihTap();
    }
  });

  $('#undo-btn').addEventListener('click', function () {
    var rec = tstate.data[activeDhikr().id];
    rec.c = Math.max(0, rec.c - 1);
    rec.r = Math.floor(rec.c / activeDhikr().target);
    store.set('noor.tasbih', tstate);
    renderTasbih();
    buzz(6);
  });

  $('#reset-btn').addEventListener('click', function () {
    var rec = tstate.data[activeDhikr().id];
    rec.c = 0; rec.r = 0;
    store.set('noor.tasbih', tstate);
    renderTasbih();
    buzz([10, 30, 10]);
  });

  buildBeads();
  buildStar();
  $$('#tasbih-modes [data-mode]').forEach(function (b) {
    b.addEventListener('click', function () {
      setTmode(b.getAttribute('data-mode'));
      buzz(6);
    });
  });
  setTmode(tmode);

  /* ============================================================
     ADHKAR
     ============================================================ */
  var ADH = { data: null, period: null };
  var adhState = store.get('noor.adhkar', { date: todayKey(), done: {} });
  if (adhState.date !== todayKey()) { adhState = { date: todayKey(), done: {} }; }
  if (!adhState.done) adhState.done = {};

  function autoPeriod() {
    var h = new Date().getHours();
    return (h >= 4 && h < 16) ? 'morning' : 'evening';
  }

  function saveAdh() { store.set('noor.adhkar', adhState); }

  function adhDone(period, i) { return !!(adhState.done[period] && adhState.done[period][i]); }

  function setAdhDone(period, i, v) {
    if (!adhState.done[period]) adhState.done[period] = {};
    if (v) adhState.done[period][i] = 1; else delete adhState.done[period][i];
    saveAdh();
  }

  function renderSegment() {
    var seg = $('.segment');
    seg.dataset.period = ADH.period;
    $$('.seg').forEach(function (b) {
      var on = b.dataset.period === ADH.period;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function renderProgress() {
    if (!ADH.data) return;
    var list = ADH.data[ADH.period] || [];
    var done = list.filter(function (_, i) { return adhDone(ADH.period, i); }).length;
    $('#adhkar-progress-bar').style.width = (list.length ? (done / list.length) * 100 : 0) + '%';
    $('#adhkar-progress-txt').textContent = num(done) + ' / ' + num(list.length);
    var q = $('#quick-adhkar');
    if (q) {
      q.textContent = num(done) + '/' + num(list.length);
      var lbl = document.querySelector('.quick-card[href="#adhkar"] .quick-k');
      if (lbl) lbl.textContent = ADH.period === 'morning' ? 'أذكار الصباح' : 'أذكار المساء';
    }
  }

  function renderAdhkar() {
    if (!ADH.data) return;
    var list = ADH.data[ADH.period] || [];
    var box = $('#adhkar-list');
    box.innerHTML = '';
    list.forEach(function (item, i) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'adhkar-card';
      card.setAttribute('aria-label', 'ذكر — يُقال ' + item.c + ' مرة');

      var text = document.createElement('span');
      text.className = 'dh-text';
      text.textContent = item.t;

      var foot = document.createElement('span');
      foot.className = 'dh-foot';

      var ref = document.createElement('span');
      ref.className = 'dh-ref';
      ref.textContent = noBreakRefs(item.r || '');

      var badge = document.createElement('span');
      badge.className = 'dh-badge';
      badge.textContent = '× ' + item.c;

      var check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      check.setAttribute('class', 'dh-check');
      check.setAttribute('viewBox', '0 0 24 24');
      var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M4 12.5l5 5L20 6.5');
      check.appendChild(path);

      foot.appendChild(badge);
      if (item.w) {
        var warn = document.createElement('span');
        warn.className = 'dh-warn';
        warn.textContent = item.w;
        foot.appendChild(warn);
      }
      foot.appendChild(ref);
      card.appendChild(check);
      card.appendChild(text);
      card.appendChild(foot);

      var left = adhState.done[ADH.period] && adhState.done[ADH.period][i] ? 0 : item.c;
      if (left === 0) {
        card.classList.add('is-done');
        badge.classList.add('is-hidden');
      } else {
        badge.textContent = '× ' + left;
      }

      card.addEventListener('click', function () {
        if (card.classList.contains('is-done')) return;
        var remaining = parseInt(badge.textContent.replace(/\D/g, ''), 10) - 1;
        if (remaining <= 0) {
          card.classList.add('is-done');
          badge.classList.add('is-hidden');
          setAdhDone(ADH.period, i, true);
          buzz([12, 40, 12]);
        } else {
          badge.textContent = '× ' + remaining;
          buzz(8);
        }
        renderProgress();
      });

      box.appendChild(card);
    });
    renderProgress();
  }

  function setPeriod(p) {
    ADH.period = p;
    renderSegment();
    renderAdhkar();
    revealIn($('#view-adhkar'));
  }

  $$('.seg').forEach(function (b) {
    b.addEventListener('click', function () { setPeriod(b.dataset.period); });
  });

  var resetAdhBtn = document.createElement('button');
  resetAdhBtn.type = 'button';
  resetAdhBtn.className = 'ghost-btn';
  resetAdhBtn.textContent = 'إعادة';
  resetAdhBtn.style.padding = '5px 12px';
  resetAdhBtn.style.fontSize = '.72rem';
  resetAdhBtn.addEventListener('click', function () {
    adhState.done[ADH.period] = {};
    saveAdh();
    renderAdhkar();
    buzz(10);
  });
  $('#view-adhkar .progress-row').appendChild(resetAdhBtn);

  fetch('adhkar.json?v=20', { cache: 'force-cache' })
    .then(function (r) { return r.json(); })
    .then(function (j) {
      ADH.data = j;
      setPeriod(autoPeriod());
    })
    .catch(function () {
      $('#adhkar-list').innerHTML = '<p class="fine">تعذّر تحميل الأذكار. أعد تحميل الصفحة.</p>';
    });


  /* ============================================================
     SALAH TRACKER  (per-day checkmarks)
     ============================================================ */
  var SALAH = [['Fajr', 'الفجر'], ['Dhuhr', 'الظهر'], ['Asr', 'العصر'], ['Maghrib', 'المغرب'], ['Isha', 'العشاء']];
  var sstate = store.get('noor.salah', null);
  if (!sstate || sstate.date !== todayKey() || !sstate.done) sstate = { date: todayKey(), done: {} };

  function saveSalah() { store.set('noor.salah', sstate); }

  function renderSalah() {
    var box = $('#salah-list');
    if (!box) return;
    box.innerHTML = '';
    var times = prayer.today || {};
    var done = 0;
    SALAH.forEach(function (p) {
      var k = p[0], label = p[1];
      var on = !!sstate.done[k];
      if (on) done++;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'salah-row' + (on ? ' is-done' : '');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', label + (on ? ' — مصلّاة' : ' — لم تُصلَّ بعد'));
      b.innerHTML = '<span class="salah-check"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg></span>' +
        '<span class="salah-name">' + label + '</span>' +
        '<span class="salah-time">' + (times[k] ? to12(times[k]) : '—') + '</span>';
      b.addEventListener('click', function () {
        if (sstate.done[k]) { delete sstate.done[k]; buzz(6); }
        else { sstate.done[k] = 1; buzz(12); }
        saveSalah();
        renderSalah();
      });
      box.appendChild(b);
    });
    var total = SALAH.length;
    $('#salah-count').textContent = num(done) + ' / ' + num(total);
    $('#salah-bar').style.width = (done / total) * 100 + '%';
    $('#salah-hint').textContent = done === total ? 'كمّلت صلوات اليوم — تقبّل الله'
      : (done ? 'فاضل ' + (total - done) + ' من 5' : 'ابدأ بالفجر');
    renderMissed();
  }

  /* ---- الصلوات اللي خرج وقتها النهاردة ولسه ما اتعلّمتش ---- */
  var SALAH_CUT = { Fajr: 'Sunrise', Dhuhr: 'Asr', Asr: 'Maghrib', Maghrib: 'Isha' };

  function minutesOf(hm) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(hm || ''));
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }

  function renderMissed() {
    var el = $('#missed-line');
    if (!el) return;
    var t = prayer.today;
    var names = [];
    if (t) {
      var now = new Date();
      var nowMin = now.getHours() * 60 + now.getMinutes();
      SALAH.forEach(function (p) {
        /* وقت الصلاة بيخلص عند بداية اللي بعده؛ الفجر بيخلص بالشروق */
        var cut = SALAH_CUT[p[0]];
        if (!cut) return;
        var cutMin = minutesOf(t[cut]);
        if (cutMin === null || nowMin < cutMin) return;
        if (sstate.done[p[0]]) return;
        names.push(p[1]);
      });
    }
    var txt = '';
    if (names.length) {
      var joined = names[0];
      for (var k = 1; k < names.length; k++) joined += ' و' + names[k];
      txt = 'فات معاد صلاة ' + joined;
    }
    var label = $('#missed-text');
    if (label && label.textContent !== txt) label.textContent = txt;
    el.hidden = !txt;
  }

  /* ============================================================
     DUA OF THE DAY  (بطاقة صغيرة في الرئيسية)
     ============================================================ */
  var DUAS = null;
  var duaIdx = 0;

  function dayIndex(n) {
    var now = new Date();
    var start = new Date(now.getFullYear(), 0, 0);
    return Math.floor((now - start) / 864e5) % n;
  }

  function paintDua() {
    if (!DUAS || !DUAS.length) return;
    var d = DUAS[duaIdx % DUAS.length];
    $('#dua-kicker').textContent = d.k ? 'دعاء ' + d.k : 'دعاء';
    $('#dua-body').textContent = d.t;
    $('#dua-src').textContent = d.r || 'حصن المسلم';
    $('#dua-card').hidden = false;
  }

  function loadDuas() {
    fetch('duas.json?v=31', { cache: 'force-cache' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        DUAS = (j && j.duas) || [];
        duaIdx = dayIndex(DUAS.length);
        paintDua();
      })
      .catch(function () {});
  }

  /* ============================================================
     ADHKAR CHAPTERS  (كل أبواب حصن المسلم)
     ============================================================ */
  var chIndex = null;
  var CH_CACHE = {};

  function loadChapterIndex() {
    if (chIndex) return Promise.resolve(chIndex);
    var cached = store.get('noor.chIndex', null);
    return fetch('adhkar-index.json', { cache: 'force-cache' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        chIndex = (j && j.chapters) || [];
        store.set('noor.chIndex', chIndex);
        return chIndex;
      })
      .catch(function () {
        if (cached && cached.length) { chIndex = cached; return chIndex; }
        throw new Error('no index');
      });
  }

  function paintChapters(list) {
    var box = $('#chapter-grid');
    if (!box) return;
    box.innerHTML = '';
    var shown = 0;
    list.forEach(function (ch) {
      shown++;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chapter-btn';
      var ti = document.createElement('span');
      ti.className = 'cb-title';
      ti.textContent = ch.t;
      var n = document.createElement('span');
      n.className = 'cb-n';
      n.textContent = ch.n;
      b.appendChild(ti);
      b.appendChild(n);
      b.addEventListener('click', function () { openChapter(ch); });
      box.appendChild(b);
    });
    if (!shown) box.innerHTML = '<p class="fine">مفيش قسم بالاسم ده.</p>';
  }

  function renderChapters() {
    loadChapterIndex().then(function (list) {
      $('#chapters-count').textContent = list.length + ' قسم';
      paintChapters(list);
    }).catch(function () {
      $('#chapter-grid').innerHTML = '<p class="fine">تعذّر تحميل الأقسام. جرّب تاني بعد شوية.</p>';
    });
  }

  /* المراجع فيها أرقام زي 3/168 — مانخليش الشرطة المائلة تكسر الرقم على سطرين */
  function noBreakRefs(t) {
    return String(t).replace(/\s*\/\s*/g, '\u2060/\u2060');
  }

  /* نسخة بيانات الأذكار — لو النصوص اتصلحت، الكاش القديم ميتقراش */
  var DATA_VER = 3;

  function paintChapterItems(ch) {
    var box = $('#chapter-items');
    box.innerHTML = '';
    (ch.items || []).forEach(function (it, idx) {
      var card = document.createElement('div');
      card.className = 'adhkar-card is-static';
      card.setAttribute('data-idx', idx);
      var text = document.createElement('span');
      text.className = 'dh-text';
      text.textContent = it[0];
      var foot = document.createElement('span');
      foot.className = 'dh-foot';
      if (it[1] > 1) {
        var badge = document.createElement('span');
        badge.className = 'dh-badge';
        badge.textContent = '× ' + it[1];
        foot.appendChild(badge);
      }
      if (it[3]) {
        var warn = document.createElement('span');
        warn.className = 'dh-warn';
        warn.textContent = it[3];
        foot.appendChild(warn);
      }
      var ref = document.createElement('span');
      ref.className = 'dh-ref';
      ref.textContent = noBreakRefs(it[2] || '');
      foot.appendChild(ref);
      card.appendChild(text);
      card.appendChild(foot);
      box.appendChild(card);
    });
  }

  function openChapter(ch, idx) {
    adhMode('chapter');
    $('#chapter-title').textContent = ch.t;
    $('#chapter-sub').textContent = 'من حصن المسلم · ' + ch.n + ' ذكر';
    var box = $('#chapter-items');
    var main = document.getElementById('main');
    if (main) main.scrollTop = 0;
    if (CH_CACHE[ch.s]) { paintChapterItems(CH_CACHE[ch.s]); focusItem(idx); return; }
    var saved = store.get('noor.ch' + DATA_VER + '.' + ch.s, null);
    if (saved && saved.items) { CH_CACHE[ch.s] = saved; paintChapterItems(saved); focusItem(idx); return; }
    box.innerHTML = '<div class="sk-card"><span class="skeleton" style="width:70%;height:11px"></span>' +
      '<span class="skeleton" style="width:100%;height:13px"></span>' +
      '<span class="skeleton" style="width:86%;height:13px"></span>' +
      '<span class="skeleton" style="width:38%;height:11px;margin-top:4px"></span></div>' +
      '<div class="sk-card" style="margin-top:12px"><span class="skeleton" style="width:58%;height:11px"></span>' +
      '<span class="skeleton" style="width:94%;height:13px"></span></div>';
    fetch('adhkar/' + ch.s + '.json', { cache: 'force-cache' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        CH_CACHE[ch.s] = data;
        store.set('noor.ch' + DATA_VER + '.' + ch.s, data);
        paintChapterItems(data);
        focusItem(idx);
      })
      .catch(function () {
        box.innerHTML = '<p class="fine">تعذّر تحميل القسم. جرّب تاني.</p>';
      });
  }

  function focusItem(idx) {
    if (idx === null || idx === undefined || idx < 0) return;
    var main = document.getElementById('main');
    var card = document.querySelector('#chapter-items .adhkar-card[data-idx="' + idx + '"]');
    if (!main || !card) return;
    requestAnimationFrame(function () {
      var bar = $('#adhkar-bar');
      var off = (bar ? bar.getBoundingClientRect().height : 0) + 14;
      main.scrollTop += card.getBoundingClientRect().top - main.getBoundingClientRect().top - off;
      card.classList.add('is-flash');
      setTimeout(function () { card.classList.remove('is-flash'); }, 2400);
    });
  }

  function closeChapter() {
    adhMode('home');
    var main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  }

  /* ---------- السطر الثابت: بحث شامل في كل الأذكار + أقسام سريعة ---------- */
  var S_DATA = null, sLoad = null, sTimer = null, sSeq = 0;

  function adhMode(mode) {
    var v = $('#view-adhkar');
    if (!v) return;
    v.classList.toggle('is-chapter', mode === 'chapter');
    v.classList.toggle('is-results', mode === 'results');
    $('#chapter-reader').hidden = mode !== 'chapter';
    $('#adhkar-results').hidden = mode !== 'results';
    $('#chapters-block').hidden = mode !== 'home';
    $('#adhkar-back').hidden = mode === 'home';
  }

  function scrollMainTop() {
    var main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  }

  function normAr(t) {
    return String(t || '')
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .replace(/\u0624/g, '\u0648')
      .replace(/\u0626/g, '\u064A')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function loadSearch() {
    if (S_DATA) return Promise.resolve(S_DATA);
    if (sLoad) return sLoad;
    sLoad = fetch('adhkar-search.json?v=34', { cache: 'force-cache' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var items = (j.items || []).map(function (it) {
          return { s: it[0], i: it[1], t: it[2], n: normAr(it[2]) };
        });
        S_DATA = { chapters: j.chapters || [], items: items };
        return S_DATA;
      })
      .catch(function (e) { sLoad = null; throw e; });
    return sLoad;
  }

  var AR_EQ = { '\u0627': '[\u0627\u0623\u0625\u0622\u0671]', '\u064A': '[\u064A\u0649]', '\u0647': '[\u0647\u0629]', '\u0648': '[\u0648\u0624]' };
  var DIAC = '[\\u0610-\\u061A\\u064B-\\u065F\\u0670\\u06D6-\\u06ED\\u0640]*';
  function loosePattern(w) {
    var out = '';
    for (var i = 0; i < w.length; i++) {
      var c = w.charAt(i);
      out += (AR_EQ[c] || c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) + DIAC;
    }
    return out;
  }

  function snippetNode(text, start, end, re) {
    var frag = document.createDocumentFragment();
    var s = text.slice(start, end);
    var last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(s)) !== null) {
      if (!m[0].length) { re.lastIndex++; continue; }
      if (m.index > last) frag.appendChild(document.createTextNode(s.slice(last, m.index)));
      var mk = document.createElement('mark');
      mk.textContent = m[0];
      frag.appendChild(mk);
      last = m.index + m[0].length;
    }
    if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
    return frag;
  }

  function paintResults(hits, chHits, words, rawQ) {
    var box = $('#adhkar-results');
    box.innerHTML = '';
    var q = rawQ.trim();
    var total = hits.length + chHits.length;

    if (!total) {
      box.innerHTML = '';
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20.5 20.5l-4-4"/></svg>';
      var et = document.createElement('p');
      et.className = 'empty-title';
      et.textContent = 'مفيش نتائج لـ «' + q + '»';
      var es = document.createElement('p');
      es.className = 'empty-sub';
      es.textContent = 'جرّب كلمة أقصر، أو ابدأ من قسم جاهز';
      var ec = document.createElement('div');
      ec.className = 'empty-chips';
      [['morning', 'صباح'], ['evening', 'مساء'], ['ch-28', 'نوم'], ['q:سفر', 'سفر']].forEach(function (pair) {
        var b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('data-chip', pair[0]);
        b.textContent = pair[1];
        ec.appendChild(b);
      });
      empty.appendChild(et);
      empty.appendChild(es);
      empty.appendChild(ec);
      box.appendChild(empty);
      return;
    }

    var head = document.createElement('p');
    head.className = 'sr-count';
    head.textContent = total + ' نتيجة · «' + q + '»';
    box.appendChild(head);

    var list = document.createElement('div');
    list.className = 'sr-list';

    /* الأقسام اللي اسمها فيه البحث بتظهر الأول */
    chHits.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'sr-item sr-chapter';
      var k = document.createElement('span');
      k.className = 'sr-k';
      k.textContent = 'قسم';
      var t = document.createElement('span');
      t.className = 'sr-t sr-title';
      t.textContent = c[1];
      b.appendChild(k);
      b.appendChild(t);
      b.addEventListener('click', function () { openChapterByKey(c[0]); });
      list.appendChild(b);
    });

    var re = new RegExp(words.map(loosePattern).join('|'), 'g');
    var firstRe = new RegExp('(' + words.map(loosePattern).join('|') + ')');

    hits.slice(0, 60).forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'sr-item';
      var k = document.createElement('span');
      k.className = 'sr-k';
      k.textContent = it.chTitle || 'قسم';
      var t = document.createElement('span');
      t.className = 'sr-t';
      var text = it.t;
      var m = firstRe.exec(text);
      var start = m ? Math.max(0, m.index - 60) : 0;
      var end = Math.min(text.length, start + 220);
      if (start > 0) t.appendChild(document.createTextNode('… '));
      t.appendChild(snippetNode(text, start, end, re));
      if (end < text.length) t.appendChild(document.createTextNode(' …'));
      b.appendChild(k);
      b.appendChild(t);
      b.addEventListener('click', function () { openChapterByKey(it.s, it.i); });
      list.appendChild(b);
    });

    box.appendChild(list);

    if (hits.length > 60) {
      var more = document.createElement('p');
      more.className = 'sr-count';
      more.textContent = 'فيه ' + (hits.length - 60) + ' نتيجة تانية — كمّل كتابة عشان توصلها.';
      box.appendChild(more);
    }

    if (chHits.length) {
      var row = document.createElement('div');
      row.className = 'sr-ch-row';
      chHits.slice(0, 8).forEach(function (c) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = c[1];
        b.addEventListener('click', function () { openChapterByKey(c[0]); });
        row.appendChild(b);
      });
      box.appendChild(row);
    }
  }

  function openChapterByKey(key, idx) {
    loadChapterIndex().then(function (list) {
      var ch = null;
      for (var i = 0; i < list.length; i++) { if (list[i].s === key) { ch = list[i]; break; } }
      if (ch) openChapter(ch, idx);
    }).catch(function () {});
  }

  function runSearch(raw) {
    var q = normAr(raw);
    var box = $('#adhkar-results');
    if (q.length < 2) {
      sSeq++;
      if ($('#view-adhkar').classList.contains('is-results')) adhMode('home');
      box.innerHTML = '';
      return;
    }
    var seq = ++sSeq;
    adhMode('results');
    box.innerHTML = '<p class="fine">بيدوّر…</p>';
    loadSearch().then(function (D) {
      if (seq !== sSeq) return;
      var words = q.split(' ').filter(Boolean);
      var hits = [];
      for (var i = 0; i < D.items.length; i++) {
        var it = D.items[i], ok = true;
        for (var w = 0; w < words.length; w++) {
          if (it.n.indexOf(words[w]) === -1) { ok = false; break; }
        }
        if (ok) hits.push(it);
      }
      var chHits = D.chapters.filter(function (c) {
        var t = normAr(c[1]);
        for (var w = 0; w < words.length; w++) { if (t.indexOf(words[w]) === -1) return false; }
        return true;
      });
      var chName = {};
      D.chapters.forEach(function (c) { chName[c[0]] = c[1]; });
      hits.forEach(function (it) { it.chTitle = chName[it.s] || 'قسم'; });
      paintResults(hits, chHits, words, raw);
    }).catch(function () {
      if (seq !== sSeq) return;
      box.innerHTML = '<p class="fine">تعذّر البحث. جرّب تاني.</p>';
    });
  }

  function wireAdhkarNav() {
    var input = $('#adhkar-search');
    var clear = $('#adhkar-clear');
    var back = $('#adhkar-back');
    if (!input || !back) return;

    input.addEventListener('focus', function () { loadSearch().catch(function () {}); });
    input.addEventListener('input', function () {
      clear.hidden = !this.value;
      clearTimeout(sTimer);
      var v = this.value;
      sTimer = setTimeout(function () { runSearch(v); }, 130);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); this.blur(); clearTimeout(sTimer); runSearch(this.value); }
    });
    clear.addEventListener('click', function () {
      input.value = '';
      clear.hidden = true;
      sSeq++;
      $('#adhkar-results').innerHTML = '';
      adhMode('home');
      input.focus();
    });
    back.addEventListener('click', function () {
      input.value = '';
      clear.hidden = true;
      sSeq++;
      $('#adhkar-results').innerHTML = '';
      closeChapter();
    });

    /* شرايح الأقسام: تفويض واحد على الشاشة كلها، فبتشتغل كمان جوه الحالة الفاضية */
    function runChip(b) {
      var v = b.getAttribute('data-chip');
      $$('#adhkar-chips [data-chip]').forEach(function (x) { x.classList.toggle('is-on', x === b); });
      if (v === 'morning' || v === 'evening') {
        input.value = ''; clear.hidden = true; sSeq++;
        $('#adhkar-results').innerHTML = '';
        adhMode('home');
        setPeriod(v);
        scrollMainTop();
        return;
      }
      if (v.indexOf('q:') === 0) {
        var q = v.slice(2);
        input.value = q; clear.hidden = false;
        runSearch(q);
        scrollMainTop();
        return;
      }
      openChapterByKey(v);
      scrollMainTop();
    }

    var adhView = $('#view-adhkar');
    if (adhView) {
      adhView.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('[data-chip]') : null;
        if (b) runChip(b);
      });
    }
  }
  wireAdhkarNav();

  /* ============================================================
     RAMADAN
     ============================================================ */
  var RAMADAN_START = new Date('2027-02-08T00:00:00+02:00');

  function renderRamadan() {
    var now = new Date();
    var diff = RAMADAN_START - now;
    if (diff <= 0) {
      $('#cd-days').textContent = '0';
      $('#cd-hours').textContent = '0';
      $('#cd-mins').textContent = '0';
      $('#cd-secs').textContent = '0';
      var note = $('#ramadan-note');
      if (note && note.dataset.done !== '1') {
        note.textContent = 'بلغنا الله وإياكم رمضان.';
        note.dataset.done = '1';
      }
      return;
    }
    var d = Math.floor(diff / 864e5);
    var h = Math.floor((diff % 864e5) / 36e5);
    var m = Math.floor((diff % 36e5) / 6e4);
    var s = Math.floor((diff % 6e4) / 1e3);
    $('#cd-days').textContent = d;
    $('#cd-hours').textContent = h;
    $('#cd-mins').textContent = m;
    $('#cd-secs').textContent = s;
  }

  /* ============================================================
     THEME  (dark / light)
     ============================================================ */
  var THEME_KEY = 'noor.theme';
  var FONT_KEY = 'noor.font';
  var THEMES = [
    { id: 'night', name: 'الليلي الذهبي', light: false, color: '#07090C' },
    { id: 'cream', name: 'الكريمي', light: true, color: '#F6F0E3' },
    { id: 'emerald', name: 'زمردي', light: false, color: '#05100C' },
    { id: 'navy', name: 'كحلي', light: false, color: '#060A14' },
    { id: 'neon', name: 'أزرق نيون', light: false, color: '#03060B' },
    { id: 'rose', name: 'روز جولد', light: true, color: '#FBF1EE' }
  ];
  var FONTS = [
    { id: 'kufi', name: 'Reem Kufi' },
    { id: 'amiri', name: 'Amiri' },
    { id: 'plex', name: 'IBM Plex' },
    { id: 'naskh', name: 'Noto Naskh' }
  ];

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) return list[i]; }
    return null;
  }
  function normTheme(v) {
    if (v === 'dark') return 'night';
    if (v === 'light') return 'cream';
    return byId(THEMES, v) ? v : 'night';
  }
  function currentTheme() { return normTheme(document.documentElement.getAttribute('data-theme')); }
  function currentFont() {
    var f = document.documentElement.getAttribute('data-font');
    return byId(FONTS, f) ? f : 'kufi';
  }

  function paintThemeLabel() {
    var t = byId(THEMES, currentTheme()) || THEMES[0];
    var f = byId(FONTS, currentFont()) || FONTS[0];
    var lbl = $('#theme-sub-label');
    if (lbl) lbl.textContent = t.name + ' · ' + f.name;
    $$('#theme-grid .theme-card').forEach(function (c) {
      var on = c.getAttribute('data-t') === t.id;
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('#font-row .font-chip').forEach(function (c) {
      var on = c.getAttribute('data-f') === f.id;
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function paintTheme(id, quiet) {
    var t = byId(THEMES, normTheme(id)) || THEMES[0];
    var root = document.documentElement;
    root.setAttribute('data-theme', t.id);
    root.classList.toggle('is-light', !!t.light);
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t.color);
    var ml = document.getElementById('manifest-link');
    if (ml) ml.setAttribute('href', t.light ? 'manifest-light.json' : 'manifest.json');
    var btn = $('#theme-btn');
    if (btn) {
      var label = t.light ? 'الوضع الداكن' : 'الوضع الفاتح';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      btn.setAttribute('aria-pressed', t.light ? 'true' : 'false');
    }
    paintThemeLabel();
    if (!quiet) store.set(THEME_KEY, t.id);
  }

  function paintFont(id, quiet) {
    var f = byId(FONTS, id) || FONTS[0];
    document.documentElement.setAttribute('data-font', f.id);
    paintThemeLabel();
    if (!quiet) store.set(FONT_KEY, f.id);
  }

  function openThemeSheet(on) {
    var sh = $('#theme-sheet');
    if (!sh) return;
    sh.hidden = !on;
    if (on) paintThemeLabel();
  }

  function initTheme() {
    paintTheme(currentTheme(), true);
    paintFont(currentFont(), true);

    var btn = $('#theme-btn');
    if (btn) {
      btn.addEventListener('click', function () {
        var t = byId(THEMES, currentTheme());
        paintTheme(t && t.light ? 'night' : 'cream');
        buzz(8);
      });
    }

    var open = $('#theme-open');
    if (open) open.addEventListener('click', function () { openThemeSheet(true); buzz(6); });
    var close = $('#theme-close');
    if (close) close.addEventListener('click', function () { openThemeSheet(false); });
    var sheet = $('#theme-sheet');
    if (sheet) sheet.addEventListener('click', function (e) { if (e.target === sheet) openThemeSheet(false); });

    $$('#theme-grid .theme-card').forEach(function (c) {
      c.addEventListener('click', function () {
        paintTheme(c.getAttribute('data-t'));
        buzz(8);
      });
    });
    $$('#font-row .font-chip').forEach(function (c) {
      c.addEventListener('click', function () {
        paintFont(c.getAttribute('data-f'));
        buzz(8);
      });
    });

    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: light)');
      var follow = function (e) {
        if (!store.get(THEME_KEY, null)) paintTheme(e.matches ? 'cream' : 'night', true);
      };
      if (mq.addEventListener) mq.addEventListener('change', follow);
      else if (mq.addListener) mq.addListener(follow);
    }
  }

  /* ============================================================
     FASTING  (Umm al-Qura via Intl, no network)
     ============================================================ */
  var WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  var HIJRI = null, HIJRI_NAME = null;
  try {
    HIJRI = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric' });
    HIJRI_NAME = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { month: 'long' });
  } catch (e) { HIJRI = null; }

  function hijriOf(d) {
    if (!HIJRI) return null;
    try {
      var parts = HIJRI.formatToParts(d), out = {};
      parts.forEach(function (p) { if (p.type !== 'literal') out[p.type] = p.value; });
      return { day: parseInt(out.day, 10), month: parseInt(out.month, 10), year: parseInt(out.year, 10) };
    } catch (e) { return null; }
  }

  function hijriMonthName(d) {
    if (!HIJRI_NAME) return '';
    try { return HIJRI_NAME.format(d); } catch (e) { return ''; }
  }

  function addDays(base, n) {
    var x = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }

  function shortDate(d) {
    try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' }).format(d); }
    catch (e) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); }
  }

  function fastReasons(d) {
    var h = hijriOf(d);
    var wd = d.getDay();
    var list = [];
    if (h && h.month === 9) list.push('رمضان');
    if (wd === 1) list.push('الاثنين');
    if (wd === 4) list.push('الخميس');
    if (h && h.day >= 13 && h.day <= 15) list.push('الأيام البيض');
    return list;
  }

  var fastState = store.get('noor.fast', null);
  if (!fastState || fastState.date !== todayKey()) fastState = { date: todayKey(), done: false };

  function nextFastingDays() {
    var today = new Date();
    var out = [];
    for (var i = 1; i <= 7; i++) {
      var d = addDays(today, i);
      if (d.getDay() === 1) { out.push({ title: 'الاثنين', sub: shortDate(d), days: i, when: d }); break; }
    }
    for (var j = 1; j <= 7; j++) {
      var d2 = addDays(today, j);
      if (d2.getDay() === 4) { out.push({ title: 'الخميس', sub: shortDate(d2), days: j, when: d2 }); break; }
    }
    for (var k = 0; k <= 40; k++) {
      var d3 = addDays(today, k), h3 = hijriOf(d3);
      if (h3 && h3.day === 13) {
        out.push({ title: 'الأيام البيض', sub: numRange(13, 15) + ' ' + hijriMonthName(d3), days: k, when: d3 });
        break;
      }
    }
    for (var m = 0; m <= 420; m++) {
      var d4 = addDays(today, m), h4 = hijriOf(d4);
      if (h4 && h4.month === 9 && h4.day === 1) { out.push({ title: 'رمضان', sub: shortDate(d4), days: m, when: d4 }); break; }
    }
    return out.sort(function (x, y) { return x.days - y.days; });
  }

  function inDays(n) {
    if (n === 0) return 'النهاردة';
    if (n === 1) return 'بكرة';
    if (n === 2) return 'بعد يومين';
    if (n <= 10) return 'بعد ' + n + ' أيام';
    return 'بعد ' + n + ' يومًا';
  }

  function renderFasting() {
    var today = new Date();
    var h = hijriOf(today);
    var dateEl = $('#fast-date');
    if (!dateEl) return;
    dateEl.innerHTML = '<span class="fd-day">' + WEEKDAYS[today.getDay()] + '</span>' +
      (h ? '<span class="fd-hijri">' + num(h.day) + ' ' + hijriMonthName(today) + ' ' + num(h.year) + '</span>' : '');

    var reasons = fastReasons(today);
    var badge = $('#fast-badge');
    badge.textContent = reasons.length ? 'يوم صيام · ' + reasons.join(' · ') : 'مش من أيام الصيام المستحبة';

    var win = $('#fast-window');
    if (reasons.length && prayer.today && prayer.today.Fajr && prayer.today.Maghrib) {
      win.hidden = false;
      win.textContent = 'من الفجر ' + to12(prayer.today.Fajr) + ' للمغرب ' + to12(prayer.today.Maghrib);
    } else {
      win.hidden = true;
    }

    var btn = $('#fast-toggle');
    btn.classList.toggle('is-on', !!fastState.done);
    btn.setAttribute('aria-pressed', fastState.done ? 'true' : 'false');
    $('#fast-toggle-txt').textContent = fastState.done ? 'صمت النهاردة' : 'سجّل صيام النهاردة';

    var list = $('#fast-list');
    list.innerHTML = '';
    nextFastingDays().forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'fast-row' + (item.days <= 2 ? ' is-soon' : '');
      li.innerHTML = '<span class="f-name">' + item.title + '<span class="f-sub">' + item.sub + '</span></span>' +
        '<span class="f-in">' + inDays(item.days) + '</span>';
      list.appendChild(li);
    });
  }

  /* ============================================================
     PRAYER NOTIFICATIONS
     ============================================================ */
  var NOTIFY_KEY = 'noor.notify';

  function notifySupported() { return typeof window.Notification !== 'undefined'; }

  /* الصفحة على الموبايل مش بتقدر تعمل new Notification (بيرمي TypeError في كروم أندرويد وسفاري)،
     فبنبعت من الـ service worker لو متسجل، والـ constructor fallback للديسكتوب بس. */
  function notifyShow(title, opts) {
    var o = opts || {};
    var fallback = function () { try { new Notification(title, o); } catch (e) {} };
    if (!('serviceWorker' in navigator)) { fallback(); return; }
    navigator.serviceWorker.getRegistration().then(function (reg) {
      if (reg && reg.showNotification) {
        reg.showNotification(title, o).catch(function () { fallback(); });
      } else { fallback(); }
    }).catch(fallback);
  }
  function notifyOn() {
    return !!store.get(NOTIFY_KEY, false) && notifySupported() && Notification.permission === 'granted';
  }

  /* ---------- Web Push (إشعار من السيرفر، بيوصل والتطبيق مقفول) ---------- */
  function pushApi() { return typeof window.NoorPush !== 'undefined' ? window.NoorPush : null; }
  function pushUsable() {
    var p = pushApi();
    if (!p || !p.supported()) return false;
    if (p.isIOS() && !p.isStandalone()) return false;
    return true;
  }
  function pushState() {
    var p = pushApi();
    var s = (p && p.state()) || {};
    var pr = s.prefs || {};
    return {
      subscribed: !!s.endpoint,
      prayer: pr.prayer !== false,
      adhkar: pr.adhkar !== false,
      every: parseInt(pr.adhkarEveryMinutes, 10) || 0
    };
  }
  function pushActive() {
    return pushUsable() && pushState().subscribed && notifySupported() && Notification.permission === 'granted';
  }
  /* المفتاح بيعرض حالة السيرفر لو متاح، وإلا الحالة المحلية */
  function prefOn(key) {
    if (pushActive()) return pushState()[key];
    return key === 'prayer' ? !!store.get(NOTIFY_KEY, false) : dhikrOn;
  }
  function prefEvery() {
    if (dhikrEvery >= 0.5) return dhikrEvery;
    var e = parseFloat(pushState().every);
    return e >= 0.5 ? e : 15;
  }
  function everyLabel(n) {
    var map = { 0.5: '30 ثانية', 1: 'دقيقة', 2: 'دقيقتين', 3: '3 دقائق', 5: '5 دقائق', 10: '10 دقائق', 15: 'ربع ساعة' };
    return map[n] || (n + ' دقيقة');
  }

  function notifyNote() {
    var p = pushApi();
    if (pushActive()) {
      var st = pushState();
      if (st.prayer && st.adhkar) return 'الإشعارات شغالة من السيرفر — بتوصل حتى والتطبيق مقفول.';
      if (!st.prayer && !st.adhkar) return 'مفيش إشعارات متبعتة دلوقتي — الاتنين مقفولين.';
      return st.prayer ? 'تنبيه الصلاة بس هو اللي بيوصل.' : 'إشعار الذكر بس هو اللي بيوصل.';
    }
    if (p && p.isIOS() && !p.isStandalone()) {
      return 'على الآيفون الإشعار مش هيوصل غير لما تضيف نور على الشاشة الرئيسية، وتفتحه من الأيقونة، وتدوس على المفتاح.';
    }
    if (!notifySupported()) return 'المتصفح ده مش بيدعم الإشعارات. سطر «فات معاد صلاة» في الرئيسية شغال عادي.';
    if (Notification.permission === 'denied') return 'الإشعارات مقفولة للموقع من إعدادات المتصفح. افتح إعدادات الموقع واسمح بالإشعارات، وبعدين ارجع فعّلها من هنا.';
    if (pushUsable()) return 'دوس على أي مفتاح فوق عشان تسمح بالإشعارات — بعدها بتوصل من السيرفر حتى والتطبيق مقفول.';
    return 'الإشعارات بتتبعت بس والموقع مفتوح — المتصفحات مش بتسمح لموقع ثابت يبعت إشعار وهو مقفول.';
  }

  /* رقم نسخة الـAPK مكتوب بالإيد هنا كاحتياطي فقط (لما النت مقطوع أو جوه التطبيق).
     الرقم الحقيقي اللي الناس بتشوفه جاي من apk.json، والملف ده بيتولّد من الـAPK
     نفسه وقت النشر، فمستحيل يختلف عن الملف المنشور. */
  var APK_FALLBACK = { version: '1.13', sizeMb: '1.2' };

  function apkSizeMb(bytes) {
    var n = Number(bytes);
    if (!n || n < 1024) return APK_FALLBACK.sizeMb;
    return (n / 1048576).toFixed(1);
  }

  function paintApkMeta(version, sizeMb) {
    var row = $('#apk-row'), sub = $('#apk-sub');
    if (sub) {
      sub.innerHTML = 'نسخة الأندرويد <bdi>' + version + '</bdi> &#183; الحجم <bdi>' + sizeMb + '</bdi> م.ب';
    }
    if (row) {
      row.setAttribute('href', 'noor.apk?v=' + encodeURIComponent(version));
      row.setAttribute('download', 'noor.apk');
    }
  }

  function renderApkMeta() {
    paintApkMeta(APK_FALLBACK.version, APK_FALLBACK.sizeMb);
    if (!window.fetch) return;
    fetch('apk.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (m) {
        if (!m || !m.versionName) return;
        paintApkMeta(String(m.versionName), apkSizeMb(m.sizeBytes));
      })
      .catch(function () {});
  }

  function renderNotify() {
    var sw = $('#notify-toggle');
    if (sw) {
      var on = prefOn('prayer');
      sw.classList.toggle('is-on', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
      sw.disabled = !notifySupported() && !pushUsable();
    }
    var note = $('#notify-note');
    if (note) note.textContent = notifyNote();
    var nsub = $('#notify-sub');
    if (nsub) {
      nsub.textContent = pushActive()
        ? 'إشعار وقت دخول كل صلاة، بيوصل والتطبيق مقفول.'
        : 'إشعار من المتصفح وقت دخول كل صلاة، والموقع مفتوح.';
    }
    var sub = $('#dhikr-sub');
    if (sub) {
      if (!prefOn('adhkar')) sub.textContent = 'الذكر مقفول.';
      else if (pushActive()) sub.textContent = 'إشعار ذكر كل ' + everyLabel(prefEvery()) + '، بيوصل والتطبيق مقفول.';
      else sub.textContent = 'ذكر قصير يظهر فوق الشاشة كل ' + everyLabel(prefEvery()) + '، ويختفي لوحده.';
    }
    renderDhikrSwitch();
  }

  /* تفعيل/تغيير التفضيلات على السيرفر — لازم يتنادى من ضغطة مستخدم عشان إذن الإشعارات */
  function applyPrefs(prefs) {
    var p = pushApi();
    if (!p) return;
    var granted = notifySupported() && Notification.permission === 'granted';
    var op = granted ? p.updatePrefs(prefs) : p.enable(prefs);
    op.then(function () {
      store.set(NOTIFY_KEY, !!prefs.prayer);
      if (prefs.adhkarEveryMinutes) {
        dhikrEvery = parseFloat(prefs.adhkarEveryMinutes);
        store.set('noor.dhikrEvery', dhikrEvery);
      }
      renderNotify();
      scheduleDhikr();
    }).catch(function (err) {
      var note = $('#notify-note');
      if (!note) return;
      var msg = String((err && err.message) || err);
      note.textContent = msg === 'ios-not-standalone'
        ? 'لازم تفتح نور من الأيقونة على الشاشة الرئيسية الأول، وبعدين تدوس على المفتاح.'
        : msg === 'denied'
          ? 'الإشعارات مرفوضة من المتصفح. فعّلها من إعدادات الموقع وبعدين ارجع هنا.'
          : 'مش عارف أفعّل الإشعارات: ' + msg;
    });
  }

  function askNotify() {
    if (pushUsable()) {
      applyPrefs({ prayer: !prefOn('prayer'), adhkar: pushState().adhkar, adhkarEveryMinutes: pushState().every || dhikrEvery });
      return;
    }
    if (!notifySupported()) return;
    if (notifyOn()) { store.set(NOTIFY_KEY, false); renderNotify(); return; }
    var done = function (perm) {
      store.set(NOTIFY_KEY, perm === 'granted');
      renderNotify();
      if (perm === 'granted') {
        notifyShow('نور', { body: 'تم تفعيل تنبيه الصلاة. هيوصلك إشعار وقت دخول كل صلاة والموقع مفتوح.', tag: 'noor-on' });
      }
    };
    if (Notification.permission === 'granted') { done('granted'); return; }
    if (Notification.permission === 'denied') { done('denied'); return; }
    try {
      var r = Notification.requestPermission(done);
      if (r && r.then) r.then(done);
    } catch (e) {}
  }

  function checkPrayerNotify() {
    if (pushActive()) return;   /* السيرفر هو اللي بيبعت */
    if (!notifyOn() || !prayer.today) return;
    var now = new Date();
    var hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
    var key = todayKey();
    var sent = store.get('noor.notifySent', null);
    if (!sent || sent.date !== key) sent = { date: key, keys: [] };
    var fresh = false;
    SALAH.forEach(function (p) {
      var t = prayer.today[p[0]];
      if (!t || t.slice(0, 5) !== hm) return;
      if (sent.keys.indexOf(p[0]) !== -1) return;
      sent.keys.push(p[0]);
      fresh = true;
      notifyShow('نور — ' + p[1], { body: 'حان وقت صلاة ' + p[1] + ' · ' + to12(hm), tag: 'noor-' + p[0], dir: 'rtl', lang: 'ar' });
    });
    if (fresh) store.set('noor.notifySent', sent);
  }

  /* ---- settings sheet ---- */
  function openSettings(open) {
    var sheet = $('#settings-sheet');
    if (!sheet) return;
    sheet.hidden = !open;
    document.body.style.overflow = open ? 'hidden' : '';
    if (open) renderNotify();
    else setDhikrList(false);
  }

  /* ============================================================
     DHIKR TOAST  (every 15 min, quiet)
     ============================================================ */
  var DHIKR_TOAST = [
    'سبحان الله',
    'الحمد لله',
    'الله أكبر',
    'لا إله إلا الله',
    'أستغفر الله',
    'أستغفر الله وأتوب إليه',
    'سبحان الله وبحمده',
    'سبحان الله العظيم',
    'لا حول ولا قوة إلا بالله',
    'سبحان الله والحمد لله ولا إله إلا الله والله أكبر',
    'لا إله إلا الله وحده لا شريك له، له الملك وله الحمد وهو على كل شيء قدير',
    'اللهم صلِّ وسلم على نبينا محمد',
    'لا إله إلا أنت سبحانك إني كنت من الظالمين'
  ];
  var dhikrOn = store.get('noor.dhikrOn', true) !== false;
  var dhikrEvery = parseFloat(store.get('noor.dhikrEvery', 15));
  if (!(dhikrEvery >= 0)) dhikrEvery = 15;
  var dhikrTimer = null;
  var dhikrLast = -1;
  var dhikrHide = null;

  function showDhikr(force) {
    if (!dhikrOn) return;
    if (!force && document.hidden) return;
    if (!force && (current === 'adhkar' || current === 'tasbih')) return;
    if (!$('#settings-sheet').hidden) return;
    var i = Math.floor(Math.random() * DHIKR_TOAST.length);
    if (i === dhikrLast) i = (i + 1) % DHIKR_TOAST.length;
    dhikrLast = i;
    var el = $('#dhikr-toast');
    el.querySelector('.dt-text').textContent = DHIKR_TOAST[i];
    el.classList.add('is-on');
    clearTimeout(dhikrHide);
    dhikrHide = setTimeout(function () { el.classList.remove('is-on'); }, 10000);
  }

  /* الذكر المحلي بيمشي على الفترة المختارة، وبيقف لما السيرفر يبقى هو اللي بيبعت */
  function scheduleDhikr() {
    if (dhikrTimer) { clearTimeout(dhikrTimer); dhikrTimer = null; }
    /* الذكر في الواجهة بيمشي على الفترة المختارة والتطبيق مفتوح،
       والسيرفر بيكمّل لما يكون مقفول */
    if (!dhikrOn) return;
    var ms = Math.max(0.5, prefEvery()) * 60000;
    dhikrTimer = setTimeout(function () { showDhikr(); scheduleDhikr(); }, ms);
  }

  function dhikrOpts() {
    var list = $('#dhikr-every-list');
    return list ? list.querySelectorAll('.sel-opt') : [];
  }

  /* الاختيار بيتعرض في الزرار والقايمة كلها HTML بتاعنا — مفيش بيكر native */
  function renderDhikrSwitch() {
    var label = $('#dhikr-every-label');
    if (!label) return;
    var opts = dhikrOpts();
    var want = prefOn('adhkar') ? String(prefEvery()) : '0';
    var chosen = null, i;
    for (i = 0; i < opts.length; i++) {
      if (opts[i].getAttribute('data-v') === want) { chosen = opts[i]; break; }
    }
    if (!chosen) {
      for (i = 0; i < opts.length; i++) {
        if (opts[i].getAttribute('data-v') === '15') { chosen = opts[i]; break; }
      }
    }
    for (i = 0; i < opts.length; i++) {
      opts[i].setAttribute('aria-selected', opts[i] === chosen ? 'true' : 'false');
    }
    if (chosen) label.textContent = chosen.textContent;
  }

  function setDhikrList(open) {
    var list = $('#dhikr-every-list'), btn = $('#dhikr-every-btn');
    if (!list || !btn) return;
    list.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function dhikrListOpen() {
    var list = $('#dhikr-every-list');
    return !!list && !list.hidden;
  }

  /* ============================================================
     PWA  (install + offline)
     ============================================================ */
  var deferredPrompt = null;

  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }

  function isInAppBrowser() {
    var ua = navigator.userAgent || '';
    return /FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|Twitter|Snapchat|TikTok|MicroMessenger/i.test(ua);
  }

  function isIOS() {
    var ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function installHintText() {
    var ua = navigator.userAgent || '';
    if (isInAppBrowser()) return 'أنت فاتح اللينك جوه تطبيق تاني. افتحه في كروم أو سفاري الأول، وبعدها ثبّته من هناك.';
    if (isIOS()) return 'من زرار المشاركة (مربّع وفيه سهم فوق) اختار «Add to Home Screen» أو «إضافة إلى الشاشة الرئيسية».';
    if (/Android/i.test(ua)) return 'من قائمة ⋮ فوق يمين في كروم اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».';
    return 'من قائمة المتصفح اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».';
  }

  function renderInstall() {
    var row = $('#install-row'), btn = $('#install-btn'), hint = $('#install-hint');
    if (!row) return;
    row.hidden = false;
    if (isStandalone()) {
      if (btn) btn.hidden = true;
      if (hint) { hint.hidden = false; hint.textContent = 'التطبيق متثبت على الشاشة الرئيسية.'; }
      return;
    }
    if (deferredPrompt) {
      if (btn) btn.hidden = false;
      if (hint) hint.hidden = true;
      return;
    }
    if (btn) btn.hidden = true;
    if (hint) { hint.hidden = false; hint.textContent = installHintText(); }
  }

  function initPWA() {
    renderInstall();

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      renderInstall();
    });

    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      renderInstall();
    });

    var btn = $('#install-btn');
    if (btn) {
      btn.addEventListener('click', function () {
        if (!deferredPrompt) { renderInstall(); return; }
        try {
          deferredPrompt.prompt();
          var choice = deferredPrompt.userChoice;
          var done = function () { deferredPrompt = null; renderInstall(); };
          if (choice && choice.then) choice.then(done); else done();
        } catch (e) { deferredPrompt = null; renderInstall(); }
      });
    }

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  /* ============================================================
     BOOT
     ============================================================ */
  initTheme();
  initPWA();
  renderApkMeta();
  renderDhikrSwitch();
  renderFasting();
  renderNotify();
  if (pushApi()) pushApi().init();
  renderPills();
  renderTasbih();
  renderSalah();
  loadPrayer();
  loadDuas();
  renderChapters();
  renderRamadan();
  setInterval(function () { tick(); checkPrayerNotify(); renderMissed(); }, 1000);
  setInterval(renderRamadan, 1000);

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { tick(); renderRamadan(); renderFasting(); checkPrayerNotify(); }
  });

  $('#fast-toggle').addEventListener('click', function () {
    if (fastState.date !== todayKey()) fastState = { date: todayKey(), done: false };
    fastState.done = !fastState.done;
    store.set('noor.fast', fastState);
    buzz(10);
    renderFasting();
  });

  $('#missed-line').addEventListener('click', function () { setView('salah'); });

  $('#dua-next').addEventListener('click', function () {
    if (!DUAS || DUAS.length < 2) return;
    var next = Math.floor(Math.random() * DUAS.length);
    if (next === duaIdx % DUAS.length) next = (next + 1) % DUAS.length;
    duaIdx = next;
    paintDua();
    buzz(6);
  });

  var chBackBtn = $('#chapter-back');
  if (chBackBtn) chBackBtn.addEventListener('click', closeChapter);
  $('#settings-btn').addEventListener('click', function () { openSettings(true); });
  $('#settings-close').addEventListener('click', function () { openSettings(false); });
  $('#settings-sheet').addEventListener('click', function (e) { if (e.target === this) openSettings(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (dhikrListOpen()) { setDhikrList(false); return; }
    openSettings(false);
  });
  $('#notify-toggle').addEventListener('click', askNotify);

  function setDhikrEvery(v) {
    if (isNaN(v) || v < 0) v = 0;
    var on = v > 0;
    if (on) { dhikrEvery = v; store.set('noor.dhikrEvery', dhikrEvery); }
    dhikrOn = on;
    store.set('noor.dhikrOn', dhikrOn);
    if (!dhikrOn) {
      clearTimeout(dhikrHide);
      $('#dhikr-toast').classList.remove('is-on');
    }
    /* الإشعارات من السيرفر بتتزامن لو الاشتراك شغال، والمؤقّت المحلي بيمشي على نفس الفترة */
    if (pushUsable()) {
      applyPrefs({ prayer: pushState().prayer, adhkar: on, adhkarEveryMinutes: dhikrEvery }).catch(function () {});
    }
    renderNotify();
    scheduleDhikr();
  }

  var everyBtn = $('#dhikr-every-btn');
  if (everyBtn) {
    everyBtn.addEventListener('click', function () { setDhikrList(!dhikrListOpen()); });
  }
  var everyList = $('#dhikr-every-list');
  if (everyList) {
    everyList.addEventListener('click', function (e) {
      var opt = e.target && e.target.closest ? e.target.closest('.sel-opt') : null;
      if (!opt) return;
      setDhikrList(false);
      setDhikrEvery(parseFloat(opt.getAttribute('data-v')));
    });
  }

  $('#dhikr-toast').addEventListener('click', function () {
    clearTimeout(dhikrHide);
    this.classList.remove('is-on');
  });

  $('#dhikr-preview').addEventListener('click', function () {
    openSettings(false);
    setTimeout(function () { showDhikr(true); }, 280);
  });

  document.addEventListener('noor:dhikr', function () { showDhikr(true); });
  scheduleDhikr();


  /* ============================================================
     QIBLA — اتجاه القبلة
     الزاوية بتتحسب محليًا من إحداثيات موقع صلواتي للكعبة، والبوصلة
     بتلف مع حسّاس الموبايل. لو مفيش حسّاس أو إذن، بنقولها بصراحة
     ومابنرسمش سهم بيدّعي إنه عارف الاتجاه.
     ============================================================ */
  var KAABA = { lat: 21.4225, lon: 39.8262 };
  var qibla = { bearing: null, heading: null, state: 'idle', bound: false, smooth: null, acc: null,
                wait: 0, sawRelative: false, tracking: null, watch: null };

  function qiblaBearing(lat, lon) {
    var p1 = lat * Math.PI / 180, p2 = KAABA.lat * Math.PI / 180, dl = (KAABA.lon - lon) * Math.PI / 180;
    var y = Math.sin(dl) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  /* المكان الحقيقي بس: الجيزة احتياطي للمواقيت، ومينفعش تبقى اتجاه قبلة */
  function realPlace() {
    var l = prayer.loc;
    if (!l || typeof l.lat !== 'number' || typeof l.lon !== 'number') return null;
    if (l.fallback) return null;
    return l;
  }

  function qiblaPlace() { return realPlace(); }

  function qiblaCard() {
    var place = realPlace(), deg = $('#qibla-card-deg'), lbl = $('#qibla-card-place');
    if (!place) {
      qibla.bearing = null;
      if (deg) deg.textContent = '—';
      if (lbl) lbl.textContent = 'حدد موقعك';
      return;
    }
    qibla.bearing = qiblaBearing(place.lat, place.lon);
    if (deg) deg.textContent = Math.round(qibla.bearing) + '°';
    if (lbl) lbl.textContent = place.label || 'موقعك';
  }

  var QIBLA_MSG = {
    idle: '',
    ask: 'السفاري محتاج إذن الحركة والتوجيه.',
    denied: 'إذن البوصلة مرفوض.',
    unsupported: 'مفيش قراءة بوصلة من الجهاز.',
    relative: 'البوصلة مش متظبطة على الشمال.',
    calibrate: 'دقة البوصلة ضعيفة.',
    noloc: 'لسه مفيش موقع.',
    noheading: 'مفيش قراءة بوصلة من التطبيق.',
    locating: 'بحدد موقعك…',
    locdenied: 'محتاج إذن الموقع عشان أحسب اتجاه القبلة.',
    locoff: 'خدمة الموقع مقفولة في الموبايل.',
    locfail: 'مش قادر أجيب موقعك دلوقتي.',
    ready: '',
    aligned: ''
  };

  function qiblaState(s) {
    qibla.state = s;
    var el = $('#qibla-state');
    if (!el) return;
    el.textContent = QIBLA_MSG[s] || '';
    el.dataset.state = s;
    var btn = $('#qibla-cta');
    if (!btn) return;
    var show = (s === 'idle' || s === 'ask' || s === 'denied' || s === 'relative' || s === 'calibrate'
      || s === 'noloc' || s === 'noheading' || s === 'locdenied' || s === 'locfail' || s === 'locoff');
    btn.hidden = !show;
    btn.textContent = s === 'ask' ? 'اسمح بالبوصلة'
      : (s === 'noloc' || s === 'locdenied' || s === 'locfail' || s === 'locoff') ? 'حدد موقعي'
      : s === 'noheading' ? 'جرّب تاني'
      : (s === 'denied' || s === 'relative' || s === 'calibrate') ? 'جرّب تاني' : 'شغّل البوصلة';
  }

  function qiblaPaint() {
    var rose = $('#qibla-rose'), needle = $('#qibla-needle'), dial = $('#qibla-dial');
    var deg = $('#qibla-live-deg');
    if (!rose) return;
    if (qibla.bearing === null) {
      rose.setAttribute('transform', 'rotate(0 120 120)');
      if (needle) needle.setAttribute('transform', 'rotate(0 120 120)');
      if (dial) { dial.dataset.live = '0'; dial.dataset.near = '0'; }
      if (deg) deg.textContent = '—';
      return;
    }
    var h = (qibla.heading === null) ? 0 : qibla.heading;
    rose.setAttribute('transform', 'rotate(' + (-h).toFixed(1) + ' 120 120)');
    if (needle) needle.setAttribute('transform', 'rotate(' + qibla.bearing.toFixed(1) + ' 120 120)');
    if (dial) dial.dataset.live = qibla.heading === null ? '0' : '1';
    if (deg) deg.textContent = Math.round(qibla.bearing) + '°';
    /* القرب من القبلة بيتقال بالضوء مش بالكلام */
    if (dial) {
      var d = (qibla.heading === null) ? 999 : Math.abs(((qibla.bearing - qibla.heading + 540) % 360) - 180);
      dial.dataset.near = (qibla.heading !== null && d <= 5) ? '1' : '0';
    }
  }

  function qiblaFeed(heading, acc) {
    if (typeof heading !== 'number' || !isFinite(heading)) return;
    heading = ((heading % 360) + 360) % 360;
    if (qibla.smooth === null) qibla.smooth = heading;
    else {
      var step = ((heading - qibla.smooth + 540) % 360) - 180;
      qibla.smooth = (qibla.smooth + step * 0.2 + 360) % 360;
    }
    qibla.heading = qibla.smooth;
    qibla.acc = (typeof acc === 'number' && isFinite(acc)) ? acc : null;
    clearTimeout(qibla.wait);
    if (qibla.acc !== null && qibla.acc > 20) qiblaState('calibrate');
    else if (qibla.state !== 'ready') qiblaState('ready');
    qiblaPaint();
  }

  /* التطبيق بينادي الدالة دي بالزاوية من الشمال الحقيقي */
  window.noorOnHeading = function (deg, acc) { qiblaFeed(deg, acc); };

  function qiblaOnOrient(e) {
    var heading = null, acc = null;
    if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
      heading = e.webkitCompassHeading;
      if (typeof e.webkitCompassAccuracy === 'number') acc = e.webkitCompassAccuracy;
    } else if (typeof e.alpha === 'number' && (e.absolute === true || e.type === 'deviceorientationabsolute')) {
      heading = (360 - e.alpha) % 360;
    }
    if (heading === null) {
      /* قراءة من غير شمال = مش اتجاه قبلة، فبنستنى ونقولها في الآخر */
      qibla.sawRelative = true;
      return;
    }
    qiblaFeed(heading, acc);
  }

  function qiblaListen() {
    if (qibla.bound) return;
    qibla.bound = true;
    window.addEventListener('deviceorientationabsolute', qiblaOnOrient, true);
    window.addEventListener('deviceorientation', qiblaOnOrient, true);
  }

  /* لو الحسّاس ساكت 1.6 ثانية بنقولها صريحة، مش بنخترع اتجاه */
  function qiblaAwait() {
    clearTimeout(qibla.wait);
    qibla.wait = setTimeout(function () {
      if (qibla.heading !== null) return;
      if (NG.start) { qiblaState('noheading'); return; }
      qiblaState(qibla.sawRelative ? 'relative' : 'unsupported');
    }, 1600);
  }

  /* الإذن: كروم بيديه من غير ضغطة، وسفاري لازم ضغطة — فبنجرّب وبنسأل لو اتقفل */
  function qiblaPerm() {
    var DOE = window.DeviceOrientationEvent;
    if (!DOE || typeof DOE.requestPermission !== 'function') {
      qiblaListen(); qiblaAwait(); qiblaState('idle'); return;
    }
    var p;
    try { p = DOE.requestPermission(); } catch (e) { qiblaState('ask'); return; }
    if (!p || typeof p.then !== 'function') { qiblaListen(); qiblaAwait(); qiblaState('idle'); return; }
    p.then(function (res) {
      if (res !== 'granted') { qiblaState('denied'); return; }
      qiblaListen(); qiblaAwait(); qiblaState('idle');
    }).catch(function () { qiblaState('ask'); });
  }

  /* جوه التطبيق البوصلة بتيجي من الجسر، بره بنسمع من المتصفح */
  function qiblaNative() {
    if (qibla.bound) return;
    qibla.bound = true;
    qiblaState('idle');
    qiblaAwait();
    try { NG.start(); } catch (e) { qiblaState('noheading'); }
  }

  /* البوصلة بس: جسر التطبيق لو موجود، وإلا متصفح */
  function qiblaSensors() {
    if (qibla.bound) return;
    if (NG && NG.start) { qiblaNative(); return; }
    if (!('DeviceOrientationEvent' in window)) { qiblaState('unsupported'); return; }
    qiblaPerm();
  }

  /* ---- الموقع: بنسأل لما شاشة القبلة تفتح، والرفض بيتقال صريح ---- */
  function qiblaAskLoc() {
    qiblaState('locating');
    qiblaPaint();
    clearTimeout(qibla.wait);
    qibla.wait = setTimeout(function () {
      if (realPlace()) return;
      if (qibla.state === 'locating') qiblaState('locfail');
    }, 22000);

    if (NG && NG.ask) {
      try { NG.ask(); } catch (e) { qiblaState('locfail'); }
      return;
    }
    if (!navigator.geolocation) { qiblaState('noloc'); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      applyPlace({ lat: pos.coords.latitude, lon: pos.coords.longitude,
                   label: 'موقعك الحالي', native: false, fallback: false });
    }, function () {
      if (!realPlace()) qiblaState('locdenied');
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  /* ---- متابعة الموقع: القبلة تفضل صح لو المستخدم اتحرّك ---- */
  function qiblaTrackStart() {
    if (qibla.tracking) return;
    if (NG && NG.track) {
      try { NG.track(); qibla.tracking = 'native'; } catch (e) { qibla.tracking = null; }
      return;
    }
    if (navigator.geolocation && navigator.geolocation.watchPosition) {
      try {
        qibla.watch = navigator.geolocation.watchPosition(function (pos) {
          qiblaTrackFix({ ok: true, lat: pos.coords.latitude, lon: pos.coords.longitude,
                          acc: pos.coords.accuracy });
        }, function () {}, { enableHighAccuracy: true, maximumAge: 60000, timeout: 25000 });
        qibla.tracking = 'web';
      } catch (e) { qibla.tracking = null; }
    }
  }

  function qiblaTrackStop() {
    if (qibla.tracking === 'native' && NG && NG.untrack) { try { NG.untrack(); } catch (e) {} }
    if (qibla.tracking === 'web' && qibla.watch !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(qibla.watch); } catch (e) {}
    }
    qibla.watch = null;
    qibla.tracking = null;
  }

  /* قراءة جديدة أثناء المتابعة: بنحدّث الاتجاه، والمواقيت بس لو اتحرّك مسافة كبيرة */
  function qiblaTrackFix(o) {
    var loc = nativePos(o);
    if (!loc) return;
    var prev = realPlace();
    var moved = prev ? metersBetween(prev, loc) : 1e9;
    if (moved < 250) return;
    prayer.loc = loc;
    store.set('noor.loc', loc);
    qiblaCard();
    qiblaPaint();
    if (moved > 20000 || !prev) {
      loadPrayer();
      nativeSavePlace(loc);
      geocodeLabel(loc);
    }
  }

  function qiblaStop() {
    if (qibla.tracking) qiblaTrackStop();
    if (!qibla.bound) return;
    if (NG.stop) { try { NG.stop(); } catch (e) {} }
    else {
      window.removeEventListener('deviceorientationabsolute', qiblaOnOrient, true);
      window.removeEventListener('deviceorientation', qiblaOnOrient, true);
    }
    qibla.bound = false; qibla.smooth = null; qibla.heading = null; qibla.acc = null; qibla.sawRelative = false;
    clearTimeout(qibla.wait);
  }

  function qiblaEnter(name) {
    document.body.classList.toggle('is-qibla', name === 'qibla');
    if (name === 'salah') { qiblaCard(); qiblaPaint(); }
    if (name !== 'qibla') { qiblaStop(); return; }
    qiblaCard();
    qiblaPaint();
    if (!realPlace()) { qiblaAskLoc(); return; }
    qiblaSensors();
    qiblaTrackStart();
  }

  function qiblaCta() {
    if (qibla.state === 'noloc' || qibla.state === 'locdenied'
      || qibla.state === 'locfail' || qibla.state === 'locoff') { qiblaAskLoc(); return; }
    if (NG.start && qibla.state === 'noheading') { qibla.bound = false; qiblaNative(); return; }
    qiblaPerm();
  }

  function qiblaTicks() {
    var g = $('#qibla-ticks');
    if (!g || g.childNodes.length) return;
    var html = '';
    for (var a = 0; a < 360; a += 10) {
      var major = a % 90 === 0, len = major ? 13 : 6;
      var sn = Math.sin(a * Math.PI / 180), cs = Math.cos(a * Math.PI / 180);
      html += '<line class="' + (major ? 'qd-tick qd-tick-major' : 'qd-tick') + '"' +
        ' x1="' + (120 + sn * 104).toFixed(1) + '" y1="' + (120 - cs * 104).toFixed(1) + '"' +
        ' x2="' + (120 + sn * (104 - len)).toFixed(1) + '" y2="' + (120 - cs * (104 - len)).toFixed(1) + '"/>';
    }
    g.innerHTML = html;
  }

  qiblaTicks();
  qiblaCard();
  var qiblaCtaBtn = $('#qibla-cta');
  if (qiblaCtaBtn) qiblaCtaBtn.addEventListener('click', qiblaCta);
  var qiblaBackBtn = $('#qibla-back');
  if (qiblaBackBtn) qiblaBackBtn.addEventListener('click', function () { setView('salah'); });
  var qiblaOpenBtn = $('#qibla-open');
  if (qiblaOpenBtn) qiblaOpenBtn.addEventListener('click', function () { setView('qibla'); });

  var startView = (location.hash || '#home').replace('#', '');
  setView(VIEWS.indexOf(startView) !== -1 ? startView : 'home');
  window.addEventListener('hashchange', function () {
    var v = (location.hash || '#home').replace('#', '');
    if (v !== current) setView(v, { keepScroll: true });
  });
})();
