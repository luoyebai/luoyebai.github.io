/* Generated route list restricts offline storage to public reading material. */
'use strict';
const base = new URL(self.registration.scope);
const cacheName = 'blog-reading-v1:' + base.pathname;
const absolute = path => new URL(path,base).href;
const pages = new Set(["", "docs/", "docs/attributes-and-reasons/", "docs/be-a-detective/", "docs/build-and-maintain/", "docs/c-to-cpp/", "docs/camera-handeye-calibration/", "docs/cpp-build-packages/", "docs/cpp/", "docs/face-recognition/", "docs/learning/", "docs/linux-c/", "docs/linux-intro/", "docs/mini-linux/", "docs/mini-sh/", "docs/pointers/", "docs/python-first/", "docs/ros-intro/", "docs/ros-sim/", "docs/ros-tools/", "docs/shell-and-languages/", "docs/slam-intro/", "docs/vision/", "docs/what-is-programming/", "docs/windows-to-linux/", "learning/", "posts/", "posts/agibot-g2-whole-body-mpc/", "posts/arm-impedance-control/", "posts/cpp-python-code-style/", "posts/cpp-toolchain/", "posts/dds-qos-tuning/", "posts/humanoid-0-to-1-toolchain/", "posts/legacy-gait-tuning/", "posts/mpc-qp-workshop/", "posts/mujoco-dynamics-viewer/", "posts/page/2/", "posts/parallel-ankle-kinematics/", "posts/quadruped-mpc-kinematics/", "posts/realtime-control-loop/", "posts/ros2-latency-benchmark/", "posts/runnable-demos/", "posts/sam3-foundationpose-6d-pose/", "posts/servoid-position-loop-identification/", "posts/sim2real-policy-checklist/", "posts/small-humanoid-consensus/", "projects/", "projects/arm-impedance-ctrl/", "projects/cordis-cpp/", "projects/git-vis/", "projects/joysonrobot_comm/", "projects/servoid/"].map(absolute));
const offline = absolute('offline.html');
const indexes = new Set(Object.keys({"search-index.json": "5b02de29bf58ea0c", "posts/library.html": "f5c1546ed7c54fa9"}).map(absolute));
const searchIndex = absolute('search-index.json');
const core = [...["assets/images/blog-icon.png", "posts/", "assets/themes.css?v=76dfb12c", "assets/site.css?v=76dfb12c", "assets/site.js?v=76dfb12c", "assets/reading.js?v=76dfb12c", "assets/catalog.css?v=76dfb12c", "assets/library.css?v=76dfb12c", "assets/library.js?v=76dfb12c", "assets/ui/select.css?v=76dfb12c", "assets/uploads/\u4e0b\u8f7d.gif"].map(absolute), ...indexes];
const prefix = absolute('assets/');
const asset = url => url.href.startsWith(prefix) &&
  !/\/(?:vendor\/mujoco|tools|files)\//.test(url.pathname) &&
  /\.(?:js|css|woff2?|webp|png|jpe?g|svg|gif|avif)$/i.test(url.pathname);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // Reuse the page's versioned bundles on first install. Pages and search
    // indexes can change independently and must still be refreshed.
    await cache.addAll([offline,...core].map(url => {
      const versioned = url.startsWith(prefix) && new URL(url).searchParams.has('v');
      return new Request(url, {cache: versioned ? 'force-cache' : 'reload'});
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    for (const req of await cache.keys()) {
      if (!pages.has(req.url) && !asset(new URL(req.url)) && req.url !== offline &&
          !indexes.has(req.url)) await cache.delete(req);
    }
    await self.clients.claim();
  })());
});
async function store(key,response) {
  if (response.status !== 200 || response.redirected || response.type !== 'basic' ||
      Number(response.headers.get('Content-Length')) > 3200000 ||
      /no-store|private/i.test(response.headers.get('Cache-Control')||'')) return;
  const cache = await caches.open(cacheName);
  await cache.put(key,response);
  if (pages.has(key) || core.includes(key)) return;
  const items = await cache.keys();
  // Limit old asset revisions even on a site updated many times in one day.
  const stale = items.filter(r => !pages.has(r.url) && r.url !== offline && !core.includes(r.url));
  if (stale.length > 180) await Promise.all(stale.slice(0,-180).map(r => cache.delete(r)));
}
async function cachedIndex(cache, cached) {
  const entries = await cached.json();
  const saved = new Set((await cache.keys()).map(r => r.url).filter(url => pages.has(url)));
  const available = entries.filter(row => {
    if (!['post','project','doc'].includes(row.t)) return false;
    const url = new URL(row.url, base);
    return saved.has(url.origin + url.pathname);
  });
  return new Response(JSON.stringify(available), {headers:{
    'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Offline-Index':'1',
  }});
}
self.addEventListener('fetch', event => {
  const r = event.request, url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== base.origin || r.headers.has('range')) return;
  const clean = url.origin + url.pathname;
  const page = r.mode === 'navigate' && pages.has(clean);
  // Never intercept synchronization, admin requests, sandbox frames, private
  // URLs or arbitrary query values. Theme overrides affect only client DOM.
  const index = indexes.has(url.href) && r.mode !== 'navigate';
  if (!page && !asset(url) && !index) return;
  const key = page ? clean : url.href;
  const fetched = index ? fetch(r,{cache:'no-cache'}) : fetch(r);
  event.waitUntil(fetched.then(res => store(key,res.clone())).catch(() => {}));
  event.respondWith(fetched.catch(async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(key);
    if (cached && key === searchIndex) return cachedIndex(cache,cached);
    return cached || (page && await cache.match(offline)) || Response.error();
  }));
});
// First navigation happened before installation. The client can prime only
// the page it is already displaying and same-origin assets it just loaded.
self.addEventListener('message', event => {
  if (event.data?.type !== 'prime-reader' || !event.source) return;
  const url = new URL(event.source.url);
  const key = url.origin + url.pathname;
  if (!pages.has(key)) return;
  const list = [key,...(event.data.files || []).slice(0,60).filter(f => {
    try { return asset(new URL(f)); } catch { return false; }
  })];
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    for (const file of new Set(list)) {
      if (!await cache.match(file)) {
        try { await store(file,await fetch(file,{cache:'force-cache'})); } catch { /* Retry on a later visit. */ }
      }
    }
  })());
});
