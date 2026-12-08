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
  function ddmmyyyy(d) { return pad(d.getDate()) + '-' + pad(d.getMonth() + 1) + '-' + d.getFullYear(); }
  function todayKey() { return ddmmyyyy(new Date()); }

  /* ============================================================
     ROUTER
     ============================================================ */
  var VIEWS = ['home', 'salah', 'tasbih', 'adhkar', 'ramadan'];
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
      b.classList.toggle('is-active', b.dataset.view === name);
      if (b.classList.contains('nav-link')) b.setAttribute('aria-current', b.dataset.view === name ? 'page' : 'false');
    });
    if (!opts || !opts.keepScroll) window.scrollTo(0, 0);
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
  var FALLBACK = { lat: 30.0131, lon: 31.2089, label: 'الجيزة، مصر' };
  var NAMES = { Fajr: 'الفجر', Sunrise: 'الشروق', Dhuhr: 'الظهر', Asr: 'العصر', Maghrib: 'المغرب', Isha: 'العشاء' };
  var ORDER = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

  var prayer = { today: null, tomorrow: null, hijri: null, loc: store.get('noor.loc', null) || FALLBACK };

  function apiUrl(day, loc) {
    return 'https://api.aladhan.com/v1/timings/' + ddmmyyyy(day) +
      '?latitude=' + loc.lat + '&longitude=' + loc.lon + '&method=5&school=0';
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
    if (!hijri) { el.textContent = new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return; }
    var wd = (hijri.weekday && hijri.weekday.ar) ? hijri.weekday.ar : '';
    var mo = (hijri.month && hijri.month.ar) ? hijri.month.ar : '';
    el.textContent = [wd, hijri.day + ' ' + mo + ' ' + hijri.year + ' هـ'].filter(Boolean).join(' · ');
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
        '<span class="p-time">' + timings[k].slice(0, 5) + '</span>';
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
    $('#next-time').textContent = pad(n.at.getHours()) + ':' + pad(n.at.getMinutes());
    $('#next-countdown').textContent = 'بعد ' +
      (h ? h + ' ساعة و' : '') + m + ' دقيقة' + (h ? '' : ' و' + s + ' ثانية');
    $$('.prayer-item').forEach(function (li) {
      li.classList.toggle('is-next', li.dataset.key === n.key);
    });
  }

  function loadPrayer() {
    var now = new Date();
    var loc = prayer.loc;
    $('#place-label').textContent = loc.label || 'موقعك الحالي';
    var key = 'noor.prayer.' + ddmmyyyy(now) + '.' + loc.lat.toFixed(2) + ',' + loc.lon.toFixed(2);
    var cached = store.get(key, null);

    function apply(today, hijri) {
      prayer.today = today;
      prayer.hijri = hijri;
      renderGrid(today);
      renderHijri(hijri);
      renderSalah();
      tick();
    }

    if (cached && cached.today) { apply(cached.today, cached.hijri); }
    else { $('#next-countdown').textContent = 'جارٍ جلب المواقيت…'; }

    Promise.all([fetchDay(now, loc), fetchDay(new Date(now.getTime() + 864e5), loc)]).then(function (res) {
      var today = res[0], tom = res[1];
      if (!today) {
        if (!cached) $('#next-countdown').textContent = 'تعذّر جلب المواقيت — تحقّق من الاتصال';
        return;
      }
      prayer.tomorrow = tom ? tom.timings : null;
      apply(today.timings, today.date ? today.date.hijri : null);
      store.set(key, { today: today.timings, hijri: today.date ? today.date.hijri : null });
    });
  }

  $('#locate-btn').addEventListener('click', function () {
    var btn = this;
    if (!navigator.geolocation) { $('#place-label').textContent = 'المتصفح لا يدعم تحديد الموقع'; return; }
    btn.disabled = true;
    btn.style.opacity = '.6';
    navigator.geolocation.getCurrentPosition(function (pos) {
      prayer.loc = { lat: pos.coords.latitude, lon: pos.coords.longitude, label: 'موقعك الحالي' };
      store.set('noor.loc', prayer.loc);
      btn.disabled = false; btn.style.opacity = '';
      loadPrayer();
    }, function () {
      btn.disabled = false; btn.style.opacity = '';
      $('#place-label').textContent = 'تعذّر تحديد الموقع — الجيزة';
      prayer.loc = FALLBACK;
      loadPrayer();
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

  function renderTasbih() {
    var d = activeDhikr();
    var rec = tstate.data[d.id];
    var inRound = rec.c % d.target;
    $('#tasbih-count').textContent = rec.c;
    $('#tasbih-target').textContent = 'من ' + d.target;
    $('#ring-fill').style.strokeDashoffset = String(RING_LEN - (inRound / d.target) * RING_LEN);
    $('#tasbih-btn').classList.toggle('is-full', rec.c > 0 && inRound === 0);
    $('#tasbih-hint').textContent = rec.c === 0 ? 'اضغط الدائرة للعدّ'
      : (inRound === 0 ? 'تمّت الدورة — تابع' : 'اضغط بعد كل مرة');
    var roundsBox = $('#rounds-box');
    roundsBox.hidden = rec.r < 1;
    $('#rounds-num').textContent = rec.r;
    var q = $('#quick-tasbih');
    if (q) q.textContent = rec.c;
  }

  $('#tasbih-btn').addEventListener('click', function () {
    var d = activeDhikr();
    var rec = tstate.data[d.id];
    rec.c += 1;
    if (rec.c % d.target === 0) {
      rec.r = Math.floor(rec.c / d.target);
      buzz([14, 45, 14]);
      var btn = this;
      btn.classList.remove('pulse');
      void btn.offsetWidth;
      btn.classList.add('pulse');
    } else {
      buzz(9);
    }
    store.set('noor.tasbih', tstate);
    renderTasbih();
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
    $('#adhkar-progress-txt').textContent = done + ' / ' + list.length;
    var q = $('#quick-adhkar');
    if (q) {
      q.textContent = done + '/' + list.length;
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
      ref.textContent = item.r || '';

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

  fetch('adhkar.json?v=11', { cache: 'force-cache' })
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
        '<span class="salah-time">' + (times[k] ? times[k].slice(0, 5) : '—') + '</span>';
      b.addEventListener('click', function () {
        if (sstate.done[k]) { delete sstate.done[k]; buzz(6); }
        else { sstate.done[k] = 1; buzz(12); }
        saveSalah();
        renderSalah();
      });
      box.appendChild(b);
    });
    var total = SALAH.length;
    $('#salah-count').textContent = done + ' / ' + total;
    $('#salah-bar').style.width = (done / total) * 100 + '%';
    $('#salah-hint').textContent = done === total ? 'كمّلت صلوات اليوم — تقبّل الله'
      : (done ? 'فاضل ' + (total - done) + ' من ٥' : 'ابدأ بالفجر');
  }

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

  function paintTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#F6F0E3' : '#07090C');
    var btn = $('#theme-btn');
    if (btn) {
      var label = t === 'light' ? 'الوضع الداكن' : 'الوضع الفاتح';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      btn.setAttribute('aria-pressed', t === 'light' ? 'true' : 'false');
    }
  }

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function initTheme() {
    paintTheme(currentTheme());
    var btn = $('#theme-btn');
    if (btn) {
      btn.addEventListener('click', function () {
        var next = currentTheme() === 'light' ? 'dark' : 'light';
        store.set(THEME_KEY, next);
        paintTheme(next);
        buzz(8);
      });
    }
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: light)');
      var follow = function (e) {
        if (!store.get(THEME_KEY, null)) paintTheme(e.matches ? 'light' : 'dark');
      };
      if (mq.addEventListener) mq.addEventListener('change', follow);
      else if (mq.addListener) mq.addListener(follow);
    }
  }

  /* ============================================================
     BOOT
     ============================================================ */
  initTheme();
  renderPills();
  renderTasbih();
  renderSalah();
  loadPrayer();
  renderRamadan();
  setInterval(tick, 1000);
  setInterval(renderRamadan, 1000);

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { tick(); renderRamadan(); }
  });

  var startView = (location.hash || '#home').replace('#', '');
  setView(VIEWS.indexOf(startView) !== -1 ? startView : 'home');
  window.addEventListener('hashchange', function () {
    var v = (location.hash || '#home').replace('#', '');
    if (v !== current) setView(v, { keepScroll: true });
  });
})();
