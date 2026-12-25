'use strict';
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var DAYS = ['일', '월', '화', '수', '목', '금', '토'];
  var MAX_SIDE = 1280, MAX_SHOWN = 5;
  function each(selector, fn) { Array.prototype.forEach.call(document.querySelectorAll(selector), fn); }

  function load(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v === null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

  var settings = Object.assign({ interval: 30, fit: 'cover', h24: false, dim: true }, load('frame.settings', {}));
  var events = load('frame.events', []);

  /* 시계 */
  var lastMinute = -1;
  function tick() {
    var now = new Date(), h = now.getHours(), m = now.getMinutes();
    var shown = settings.h24 ? h : (h % 12 || 12);
    $('hm').textContent = (settings.h24 && shown < 10 ? '0' : '') + shown + ':' + (m < 10 ? '0' : '') + m;
    $('ampm').textContent = settings.h24 ? '' : (h < 12 ? '오전' : '오후');
    $('date').textContent = (now.getMonth() + 1) + '월 ' + now.getDate() + '일 ' + DAYS[now.getDay()] + '요일';
    document.body.classList.toggle('night', settings.dim && (h >= 22 || h < 7));
    if (m !== lastMinute) {
      lastMinute = m;
      // 화면 잔상 방지를 위해 1분마다 몇 픽셀씩 이동
      $('board').style.transform = 'translate(' + ((m % 5) - 2) * 3 + 'px,' + ((m % 3) - 1) * 3 + 'px)';
      renderUpcoming();
    }
  }

  /* 일정 */
  function nextTime(ev, now) {
    var d = ev.date.split('-').map(Number), t = (ev.time || '23:59').split(':').map(Number);
    var at = new Date(d[0], d[1] - 1, d[2], t[0], t[1]);
    // 시간이 있는 일정은 1시간 지나면 숨김
    var limit = new Date(now.getTime() - (ev.time ? 3600000 : 0));
    if (ev.repeat === 'weekly') while (at < limit) at.setDate(at.getDate() + 7);
    if (ev.repeat === 'yearly') {
      var y = at.getFullYear();
      while (at < limit) at = new Date(++y, d[1] - 1, d[2], t[0], t[1]);
    }
    return at < limit ? null : at;
  }
  function dayLabel(at, now) {
    var a = new Date(at.getFullYear(), at.getMonth(), at.getDate());
    var b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var diff = Math.round((a - b) / 86400000);
    if (diff <= 0) return '오늘';
    if (diff === 1) return '내일';
    var text = (at.getMonth() + 1) + '/' + at.getDate() + ' (' + DAYS[at.getDay()] + ')';
    return at.getFullYear() === now.getFullYear() ? text : at.getFullYear() + '/' + text;
  }
  function item(parent, parts, className) {
    var li = document.createElement('li');
    if (className) li.className = className;
    parts.forEach(function (p) {
      var s = document.createElement('span');
      s.className = p[0]; s.textContent = p[1]; li.appendChild(s);
    });
    parent.appendChild(li);
    return li;
  }
  function renderUpcoming() {
    var now = new Date(), list = $('upcoming');
    var next = events.map(function (ev) { return { ev: ev, at: nextTime(ev, now) }; })
      .filter(function (x) { return x.at; })
      .sort(function (a, b) { return a.at - b.at; })
      .slice(0, MAX_SHOWN);
    list.textContent = '';
    if (!next.length) item(list, [['what', '등록된 일정이 없어요']], 'empty');
    next.forEach(function (x) {
      var label = dayLabel(x.at, now);
      item(list, [['when', label + (x.ev.time ? ' ' + x.ev.time : '')], ['what', x.ev.title]], label === '오늘' ? 'today' : '');
    });
  }
  function renderAll() {
    var list = $('allEvents');
    list.textContent = '';
    events.slice().sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); }).forEach(function (ev) {
      var repeat = { weekly: ' · 매주', yearly: ' · 매년' }[ev.repeat] || '';
      var li = item(list, [['what', ev.date + (ev.time ? ' ' + ev.time : '') + ' ' + ev.title + repeat]]);
      var del = document.createElement('button');
      del.type = 'button'; del.textContent = '삭제';
      del.onclick = function () {
        events = events.filter(function (e) { return e.id !== ev.id; });
        save('frame.events', events); renderAll(); renderUpcoming();
      };
      li.appendChild(del);
    });
  }
  $('eventForm').onsubmit = function (e) {
    e.preventDefault();
    var title = $('evTitle').value.trim();
    if (!title || !$('evDate').value) return;
    events.push({ id: Date.now() + '-' + Math.random(), title: title, date: $('evDate').value, time: $('evTime').value, repeat: $('evRepeat').value });
    save('frame.events', events);
    e.target.reset(); renderAll(); renderUpcoming();
  };

  /* 사진: 탭 안의 IndexedDB에 줄여서 저장 */
  var db = null, keys = [], index = -1, layer = 0, timer = null, urls = ['', ''];
  function openDb() {
    return new Promise(function (ok, fail) {
      var r = indexedDB.open('frame', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('photos', { autoIncrement: true }); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { fail(r.error); };
    });
  }
  function run(mode, action) {
    return new Promise(function (ok, fail) {
      var tx = db.transaction('photos', mode), req = action(tx.objectStore('photos'));
      tx.oncomplete = function () { ok(req.result); };
      tx.onerror = tx.onabort = function () { fail(tx.error); };
    });
  }
  function shrink(file) {
    return new Promise(function (ok, fail) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? ok(b) : fail(new Error('convert')); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); fail(new Error('decode')); };
      img.src = url;
    });
  }
  function show(blob) {
    var slides = document.querySelectorAll('.slide');
    layer = 1 - layer;
    if (urls[layer]) URL.revokeObjectURL(urls[layer]);
    urls[layer] = URL.createObjectURL(blob);
    slides[layer].style.backgroundImage = 'url("' + urls[layer] + '")';
    slides[layer].style.backgroundSize = settings.fit;
    slides[layer].classList.add('on');
    slides[1 - layer].classList.remove('on');
  }
  function nextPhoto() {
    if (!keys.length) return;
    index = (index + 1) % keys.length;
    run('readonly', function (s) { return s.get(keys[index]); }).then(function (b) { if (b) show(b); });
  }
  function restart() {
    clearInterval(timer);
    timer = setInterval(nextPhoto, settings.interval * 1000);
  }
  function refreshPhotos() {
    return run('readonly', function (s) { return s.getAllKeys(); }).then(function (k) {
      keys = k; index = -1;
      $('hint').hidden = k.length > 0 || events.length > 0;
      $('photoInfo').textContent = '저장된 사진 ' + k.length + '장';
      if (!k.length) each('.slide', function (s) { s.classList.remove('on'); s.style.backgroundImage = ''; });
      nextPhoto(); restart();
    });
  }
  $('files').onchange = function (e) {
    var files = Array.prototype.slice.call(e.target.files), failed = 0;
    var chain = files.reduce(function (p, file, i) {
      return p.then(function () {
        $('photoInfo').textContent = '사진 넣는 중 ' + (i + 1) + ' / ' + files.length;
        return shrink(file)
          .then(function (b) { return run('readwrite', function (s) { return s.add(b); }); })
          .catch(function () { failed++; });
      });
    }, Promise.resolve());
    chain.then(refreshPhotos).then(function () {
      if (failed) $('photoInfo').textContent += ' · ' + failed + '장은 넣지 못했어요';
      e.target.value = '';
    });
  };
  $('clearBtn').onclick = function () {
    if (!confirm('액자에서 사진을 모두 뺄까요? (갤러리 원본은 그대로예요)')) return;
    run('readwrite', function (s) { return s.clear(); }).then(refreshPhotos);
  };

  /* 설정 */
  function bind(id, prop, isCheck, after) {
    var el = $(id);
    if (isCheck) el.checked = settings[id]; else el.value = settings[id];
    el.onchange = function () {
      settings[id] = isCheck ? el.checked : (prop === 'number' ? Number(el.value) : el.value);
      save('frame.settings', settings);
      if (after) after();
    };
  }
  bind('interval', 'number', false, restart);
  bind('fit', 'text', false, function () {
    each('.slide', function (s) { s.style.backgroundSize = settings.fit; });
  });
  bind('h24', 'check', true, tick);
  bind('dim', 'check', true, tick);

  var idleTimer = null;
  function wake() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { document.body.classList.add('idle'); }, 6000);
  }
  document.addEventListener('touchstart', wake);
  document.addEventListener('mousedown', wake);
  $('openBtn').onclick = function () { renderAll(); $('panel').hidden = false; };
  $('closeBtn').onclick = function () {
    $('panel').hidden = true;
    $('hint').hidden = keys.length > 0 || events.length > 0;
  };
  // 오래된 크롬은 webkit 접두어가 붙은 전체화면 기능만 지원
  $('fullBtn').onclick = function () {
    var root = document.documentElement;
    var current = document.fullscreenElement || document.webkitFullscreenElement;
    var go = current ? (document.exitFullscreen || document.webkitExitFullscreen) : (root.requestFullscreen || root.webkitRequestFullscreen);
    if (go) go.call(current ? document : root);
    keepAwake();
  };

  /* 화면 꺼짐 방지 (지원하는 브라우저만) */
  function keepAwake() {
    if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(function () {});
  }
  document.addEventListener('visibilitychange', keepAwake);

  /* 가벼운 잠금: 한 번 맞히면 이 탭에서는 기억 */
  var PIN_HASH = '4db66d3d418cb69dfeee5b357c62ec6daa9dbccc6550bd501d5ed4f3de42c43c';
  function sha256(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }
  $('lock').hidden = load('frame.unlocked', false);
  $('lock').onsubmit = function (e) {
    e.preventDefault();
    sha256($('pin').value).then(function (hash) {
      var ok = hash === PIN_HASH;
      $('pinError').textContent = ok ? '' : '비밀번호가 달라요';
      $('pin').value = '';
      if (ok) { save('frame.unlocked', true); $('lock').hidden = true; keepAwake(); }
    });
  };
  $('lockBtn').onclick = function () {
    save('frame.unlocked', false); $('panel').hidden = true; $('lock').hidden = false;
  };

  tick(); setInterval(tick, 1000); wake(); keepAwake();
  $('hint').hidden = events.length > 0;
  openDb().then(function (d) { db = d; return refreshPhotos(); })
    .catch(function () { $('photoInfo').textContent = '이 브라우저에서는 사진을 저장할 수 없어요'; });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
