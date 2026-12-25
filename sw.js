// 인터넷이 끊겨도 열리도록 파일을 보관하고, 연결되면 새 버전을 받음
var CACHE = 'frame-v1';
var FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  // 주소가 만료돼 오류가 와도 보관해 둔 화면을 사용
  e.respondWith(fetch(e.request).then(function (res) {
    if (!res.ok) return caches.match(e.request).then(function (hit) { return hit || res; });
    var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    return res;
  }).catch(function () { return caches.match(e.request); }));
});
