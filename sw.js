/* Generated route list restricts offline storage to public reading material. */
'use strict';
const base = new URL(self.registration.scope);
const cacheName = 'blog-reading-v1:' + base.pathname;
const absolute = path => new URL(path,base).href;
const pages = new Set(["", "docs/", "docs/attributes-and-reasons/", "docs/be-a-detective/", "docs/build-and-maintain/", "docs/c-to-cpp/", "docs/camera-handeye-calibration/", "docs/cpp-build-packages/", "docs/cpp/", "docs/face-recognition/", "docs/learning/", "docs/linux-c/", "docs/linux-intro/", "docs/mini-linux/", "docs/mini-sh/", "docs/pointers/", "docs/python-first/", "docs/ros-intro/", "docs/ros-sim/", "docs/ros-tools/", "docs/shell-and-languages/", "docs/slam-intro/", "docs/vision/", "docs/what-is-programming/", "docs/windows-to-linux/", "learning/", "posts/", "posts/agibot-g2-whole-body-mpc/", "posts/arm-impedance-control/", "posts/cpp-python-code-style/", "posts/cpp-toolchain/", "posts/dds-qos-tuning/", "posts/humanoid-0-to-1-toolchain/", "posts/legacy-gait-tuning/", "posts/mpc-qp-workshop/", "posts/mujoco-dynamics-viewer/", "posts/page/2/", "posts/parallel-ankle-kinematics/", "posts/quadruped-mpc-kinematics/", "posts/realtime-control-loop/", "posts/ros2-latency-benchmark/", "posts/runnable-demos/", "posts/sam3-foundationpose-6d-pose/", "posts/servoid-position-loop-identification/", "posts/sim2real-policy-checklist/", "posts/small-humanoid-consensus/", "posts/ur5e-delay-distance-check/", "posts/ur5e-moving-obstacles/", "posts/ur5e-rrt-connect/", "projects/", "projects/arm-impedance-ctrl/", "projects/arm-motion-planner/", "projects/cordis-cpp/", "projects/git-vis/", "projects/joysonrobot_comm/", "projects/servoid/"].map(absolute));
const livePages = new Set(["about/", "archive/", "graph/", "lab/", "lab/ankle/", "lab/arm-planner/", "lab/g2-mpc/", "lab/go2/", "lab/kinematics/", "lab/workbench/", "links/", "tags/", "tags/c/", "tags/dds/", "tags/git/", "tags/mpc/", "tags/mujoco/", "tags/python/", "tags/ros-2/", "tags/ros2/", "tags/sim2real/", "tags/\u4e2d\u95f4\u4ef6/", "tags/\u4eba\u5f62/", "tags/\u4eff\u771f/", "tags/\u4f18\u5316/", "tags/\u5168\u8eab\u63a7\u5236/", "tags/\u529b\u63a7/", "tags/\u53ef\u89c6\u5316/", "tags/\u56db\u8db3/", "tags/\u5b9e\u65f6\u6027/", "tags/\u5b9e\u65f6\u7cfb\u7edf/", "tags/\u5de5\u5177/", "tags/\u5de5\u5177\u94fe/", "tags/\u5f3a\u5316\u5b66\u4e60/", "tags/\u672c\u7ad9/", "tags/\u673a\u5668\u89c6\u89c9/", "tags/\u673a\u68b0\u81c2/", "tags/\u67b6\u6784/", "tags/\u6b65\u6001/", "tags/\u7cfb\u7edf\u5de5\u7a0b/", "tags/\u7cfb\u7edf\u8fa8\u8bc6/", "tags/\u8c03\u53c2/", "tags/\u8fd0\u52a8\u5b66/", "tags/\u8fd0\u52a8\u63a7\u5236/", "tags/\u8fd0\u52a8\u89c4\u5212/", "tags/\u8fd0\u63a7/", "tags/\u8fd0\u884c\u65f6/"].map(absolute));
const offline = absolute('offline.html');
const indexes = new Set(Object.keys({"search-index.json": "1d80bad08b1939af", "posts/library.html": "465e9baa2f97c612"}).map(absolute));
const searchIndex = absolute('search-index.json');
const core = [...["assets/images/blog-icon.png", "posts/", "assets/themes.css?v=744a2c43", "assets/site.css?v=744a2c43", "assets/site.js?v=744a2c43", "assets/reading.js?v=744a2c43", "assets/catalog.css?v=744a2c43", "assets/library.css?v=744a2c43", "assets/library.js?v=744a2c43", "assets/ui/select.css?v=744a2c43", "assets/uploads/\u4e0b\u8f7d.gif"].map(absolute), ...indexes];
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
  const navigation = r.mode === 'navigate';
  const page = navigation && pages.has(clean);
  const live = navigation && livePages.has(clean);
  const index = indexes.has(url.href) && !navigation;
  if (!page && !live && !asset(url) && !index) return;
  // Revalidate the HTML entry point even when its HTTP max-age has not
  // elapsed. Servers can answer 304. Leave versioned bundles in the fast path
  // and respect a reader's explicit hard reload or no-store request.
  const validate = (page || live || index) && !['reload','no-store'].includes(r.cache);
  const fetched = validate ? fetch(r,{cache:'no-cache'}) : fetch(r);
  if (live) {
    // Keep experiment state in the URL, never in the offline reading cache.
    event.respondWith(fetched.catch(async () => await caches.match(offline) || Response.error()));
    return;
  }
  const key = page ? clean : url.href;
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
