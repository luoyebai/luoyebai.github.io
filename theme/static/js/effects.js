/* 交互动效：滚动进度、进场、卡片倾斜、光标聚光、吸顶导航、回顶、目录跟随、代码复制 */
(function () {
  'use strict';

  var HTML = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var finePointer = window.matchMedia('(pointer: fine)');

  function motionOn() { return HTML.getAttribute('data-motion') !== 'off' && !reduce.matches; }

  /* ---------- 滚动进度 + 吸顶导航 + 回顶 ---------- */
  var bar = document.querySelector('.scroll-progress i');
  var nav = document.getElementById('nav');
  var toTop = document.querySelector('[data-to-top]');
  var syncOutline = null;
  var ticking = false;
  // 续读去重时移入备用文章节点，让它们与最初显示的卡片共用交互和动效。
  var alternates = document.getElementById('journal-alternates')?.content;
  function includingAlternates(selector, extra) {
    var nodes = Array.from(document.querySelectorAll(selector));
    if (alternates) nodes.push(...alternates.querySelectorAll(extra || selector));
    return nodes;
  }

  function onScroll() {
    var y = window.scrollY || 0;
    var h = document.documentElement.scrollHeight - window.innerHeight;
    var p = syncOutline ? syncOutline() : (h > 0 ? Math.min(1, y / h) : 0);
    if (bar) bar.style.width = (p * 100).toFixed(2) + '%';
    if (nav) nav.classList.toggle('is-stuck', y > 12);
    if (toTop) toTop.classList.toggle('is-on', y > 620);
    ticking = false;
  }
  function requestScroll() {
    if (!ticking) { ticking = true; window.requestAnimationFrame(onScroll); }
  }
  window.addEventListener('scroll', requestScroll, { passive: true });
  onScroll();

  if (toTop) {
    toTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: motionOn() ? 'smooth' : 'auto' });
    });
    if (window.IntersectionObserver && document.body.classList.contains('page-home')) {
      var controls = includingAlternates(
        'main .card-options, main .more, main .card-tags a, [data-recent-toggle], [data-reading-recent-list], .reading-feedback, .lab-invitation :is(input,button,a)',
        '.card-options, .card-tags a');
      var corner;
      function watchCorner() {
        if (corner) corner.disconnect();
        // 用未受进场动画影响的固定按钮位置裁出右下角。只在控件进出时更新。
        var margin = (4 - toTop.offsetTop) + 'px 0px 0px ' + (4 - toTop.offsetLeft) + 'px';
        var overlaps = new Set();
        corner = new IntersectionObserver(function (entries, observer) {
          if (observer !== corner) return;
          entries.forEach(function (entry) {
            if (entry.isIntersecting) overlaps.add(entry.target);
            else overlaps.delete(entry.target);
          });
          toTop.classList.toggle('is-yielding', overlaps.size > 0);
        }, {rootMargin: margin});
        controls.forEach(function (control) { corner.observe(control); });
      }
      watchCorner();
      window.addEventListener('resize', watchCorner, { passive: true });
    }
  }

  /* ---------- 显现、倾斜、光斑共用一个按需动画时钟 ----------
     指针和滚动事件只更新目标；帧内先读布局，再写样式。
     指数阻尼按经过的秒数计算，60/120 Hz 的速度相同，静止收敛后不再申请帧。
     --rv 就是实际显示进度；首页的章节连线也使用这一个时钟。 */
  var revealables = includingAlternates('.reveal');
  // 首页内容进场只需一个开关。和章节共用位置缓存、滚动事件、焦点处理与时钟。
  var entries = includingAlternates('.home-journal .latest-entry, .featured-notes .post-card, ' +
    '.home-flow .direction-card, .home-flow .project-card, .home-flow .lab-invitation, .home-flow .step-lab',
    '.latest-entry, .post-card');
  entries.forEach(function (el) {
    el.classList.add('home-entry');
    if (!el.classList.contains('reveal')) revealables.push(el);
  });
  var reveals = revealables.map(function (el) {
    return {el: el, top: 0, lag: 0, target: 0, entry: el.classList.contains('home-entry'),
      home: !!(el.closest && el.closest('[data-home-flow]'))};
  });
  var chapters = [].slice.call(document.querySelectorAll('[data-scroll-chapter]')).map(function (el) {
    return {el: el, top: 0, height: 1, enter: null, progress: null, enterTarget: 0, progressTarget: 0};
  });
  var tilts = [], movingTilts = [], activeTilt = null;
  var spot = document.querySelector('.spotlight');
  var spotOn = false, spotFresh = true, sx = 0, sy = 0, cx = 0, cy = 0;
  var art = document.querySelector('.hero-illustration');
  var artX = 0, artY = 0, aimX = 0, aimY = 0;
  var motionFrame = 0, motionTime = null, layoutDirty = true, targetsDirty = true;
  var layoutKey = '';

  function clamp(value, lo, hi) { return Math.max(lo, Math.min(hi, value)); }
  function now() { return window.performance ? window.performance.now() : Date.now(); }
  function follow(value, target, rate, dt, epsilon) {
    var next = value + (target - value) * (1 - Math.exp(-rate * dt));
    return Math.abs(target - next) < epsilon ? target : next;
  }
  function pointerOn() {
    return motionOn() && finePointer.matches && !document.hidden && HTML.getAttribute('data-focus') !== 'on';
  }
  function spotAllowed() { return spot && pointerOn() && HTML.getAttribute('data-performance') !== 'compact'; }
  // Use the existing on-demand motion frame. The pointer never touches
  // layout after one measurement per visit to the hero.
  function paintArt(x, y) {
    if (x === artX && y === artY) return;
    art.style.setProperty('--art-x', x.toFixed(2) + 'px');
    art.style.setProperty('--art-y', y.toFixed(2) + 'px');
    artX = x; artY = y;
  }
  if (art) {
    var hero = art.closest('.hero-orbit'), visual = art.closest('.orbit-visual'), bounds;
    if (window.IntersectionObserver) new IntersectionObserver(function (entries) {
      art.classList.toggle('is-nearby', entries[0].isIntersecting);
    }).observe(art);
    function resetArt() {
      aimX = aimY = 0; bounds = null;
      if (artX || artY) wakeMotion();
    }
    hero.addEventListener('pointermove', function (ev) {
      if (!pointerOn() || ev.pointerType === 'touch' || window.innerWidth <= 820 ||
          HTML.getAttribute('data-performance') === 'compact' || visual.classList.contains('is-orbit')) return;
      if (!bounds) bounds = hero.getBoundingClientRect();
      aimX = clamp(.5 - (ev.clientX - bounds.left) / bounds.width, -.5, .5) * 16;
      aimY = clamp(.5 - (ev.clientY - bounds.top) / bounds.height, -.5, .5) * 10;
      wakeMotion();
    }, {passive:true});
    ['pointerleave', 'pointercancel'].forEach(function (type) { hero.addEventListener(type, resetArt); });
    ['blur', 'resize', 'scroll'].forEach(function (type) { window.addEventListener(type, resetArt, {passive:true}); });
    visual.addEventListener('click', resetArt);
  }
  function paintReveal(el, value) {
    if (el.__rv === value) return false;
    el.__rv = value;
    el.style.setProperty('--rv', String(value));
    el.classList.toggle('is-in', value === 1);
    return true;
  }
  function revealEvent(time, active) {
    document.dispatchEvent(new CustomEvent('reveal:frame', {detail: {time: time, active: active}}));
  }
  function showAll() {
    var changed = false;
    reveals.forEach(function (item) { changed = paintReveal(item.el, 1) || changed; });
    chapters.forEach(function (item) { changed = paintChapter(item, 1, 1) || changed; });
    if (changed) revealEvent(now(), false);
  }
  function stopMotion() {
    if (motionFrame) window.cancelAnimationFrame(motionFrame);
    motionFrame = 0; motionTime = null;
  }
  function wakeMotion() {
    if (!window.requestAnimationFrame || motionFrame || document.hidden || !motionOn()) return;
    if (motionTime === null) motionTime = now();
    motionFrame = window.requestAnimationFrame(motionStep);
  }
  function docTop(el) {
    // Transformed client rectangles would feed the 34px reveal offset back into the target.
    var top = 0;
    while (el) { top += el.offsetTop; el = el.offsetParent; }
    return top;
  }
  function measureReveals() {
    reveals.forEach(function (item) {
      if (item.el.isConnected === false) { item.top = Infinity; return; }
      var siblings = item.el.parentElement ? [].slice.call(item.el.parentElement.children).filter(function (el) {
        return el.classList.contains('reveal');
      }) : [];
      item.top = docTop(item.el);
      // 窄屏图表排在说明下方，等曲线本身进入视口再开始描线。
      if (item.entry && item.el.classList.contains('step-lab')) item.top += item.el.offsetHeight * .48;
      // 首页那一列卡片用**跟着滚轮走**的错峰：行程拉长之后，排头与排尾
      // 相隔 .085 的行程才看得出来是「一张张浮起来」；手机上不累加延迟。
      item.lag = item.home
        ? (window.innerWidth <= 700 ? 0 : clamp(siblings.indexOf(item.el), 0, 2) * .085)
        : clamp(siblings.indexOf(item.el), 0, 5) * .07;
    });
    chapters.forEach(function (item) { item.top = docTop(item.el); item.height = Math.max(1, item.el.offsetHeight); });
    layoutDirty = false; targetsDirty = true;
    if (activeTilt) activeTilt.dirty = true;
  }
  function readRevealTargets() {
    var y = window.pageYOffset || 0, vh = window.innerHeight || 800;
    var atBottom = y + vh >= HTML.scrollHeight - 2;
    reveals.forEach(function (item) {
      if (item.entry) {
        // 一进入视口就让动画播完。完全退到屏幕下方后才允许下一次进场。
        var distance = y + vh - item.top;
        if (atBottom || distance >= 0 || item.el.contains(document.activeElement)) item.target = 1;
        else if (distance < -32) item.target = 0;
        return;
      }
      if (!item.home) { item.target = clamp((y + vh * .88 - item.top) / (vh * .44) - item.lag, 0, 1); return; }
      /* 首页正文：**跟着滚轮一点点浮起来**，而不是「进视野就快速淡入一次」。
         行程 = 半屏多一点（元素顶端从视口 98% 走到 46% 处才走完），所以每滚一格
         它就多露一点，停下来就停在半路；走完时内容已经稳稳落在视口上半部。 */
      item.target = atBottom || (document.activeElement && item.el.contains(document.activeElement))
        ? 1 : clamp((y + vh * .98 - item.top) / (vh * .52) - item.lag, 0, 1);
    });
    chapters.forEach(function (item) {
      item.enterTarget = clamp((y + vh * .9 - item.top) / (vh * .28), 0, 1);
      item.progressTarget = atBottom ? 1 : clamp((y + vh * .58 - item.top) / item.height, 0, 1);
    });
    targetsDirty = false;
  }
  function paintChapter(item, enter, progress) {
    if (item.enter === enter && item.progress === progress) return false;
    if (item.enter !== enter) item.el.style.setProperty('--chapter-enter', String(enter));
    if (item.progress !== progress) item.el.style.setProperty('--chapter-progress', String(progress));
    item.enter = enter; item.progress = progress;
    return true;
  }
  function maxTilt() {
    var state = window.Theme && window.Theme.state;
    var value = parseFloat(state ? state.tilt : HTML.getAttribute('data-tilt'));
    return clamp(isNaN(value) ? 12 : value, 0, 30);
  }
  function queueTilt(item) {
    if (movingTilts.indexOf(item) === -1) movingTilts.push(item);
    wakeMotion();
  }
  function writeTilt(item, x, y, lift) {
    if (chapters.length && (item.x !== x || item.y !== y)) {
      var range = maxTilt() || 1;
      item.layer.style.setProperty('--gleam-x', clamp(50 + 100 * y / range, 0, 100).toFixed(1) + '%');
      item.layer.style.setProperty('--gleam-y', clamp(50 - 100 * x / range, 0, 100).toFixed(1) + '%');
    }
    if (chapters.length && item.lift !== lift) item.layer.style.setProperty('--gleam', clamp(-lift / 5, 0, 1).toFixed(3));
    if (item.x !== x) item.layer.style.setProperty('--rx', x + 'deg');
    if (item.y !== y) item.layer.style.setProperty('--ry', y + 'deg');
    if (item.lift !== lift) item.layer.style.setProperty('--lift', lift + 'px');
    item.x = x; item.y = y; item.lift = lift;
  }
  function leaveTilt(item) {
    item.tx = item.ty = item.tl = 0; item.pressed = false; item.dirty = false;
    if (activeTilt === item) activeTilt = null;
    queueTilt(item);
  }
  function clearTilts() {
    tilts.forEach(function (item) {
      writeTilt(item, 0, 0, 0); item.tx = item.ty = item.tl = 0;
      item.dirty = item.pressed = false;
    });
    movingTilts = []; activeTilt = null;
  }
  function stopSpot() {
    spotOn = false; spotFresh = true;
    if (spot) spot.classList.remove('is-on');
  }
  function readTiltTarget() {
    if (!activeTilt || !activeTilt.dirty) return;
    var item = activeTilt, rect = item.card.getBoundingClientRect(), max = maxTilt();
    item.tx = !item.pressed && rect.height ? -clamp((item.py - rect.top) / rect.height - .5, -.5, .5) * max : 0;
    item.ty = !item.pressed && rect.width ? clamp((item.px - rect.left) / rect.width - .5, -.5, .5) * max : 0;
    item.tl = item.pressed || !max ? 0 : -5;
    item.dirty = false;
    if (movingTilts.indexOf(item) === -1) movingTilts.push(item);
  }
  function motionStep(timestamp) {
    motionFrame = 0;
    if (document.hidden || !motionOn()) { syncMotion(); return; }
    var dt = Math.max(0, (timestamp - motionTime) / 1000);
    motionTime = timestamp;
    if (layoutDirty) measureReveals();
    if (targetsDirty) readRevealTargets();
    readTiltTarget();

    var revealChanged = false, revealActive = false;
    reveals.forEach(function (item) {
      var value = Number.isFinite(item.el.__rv) ? item.el.__rv : 0;
      /* 首页**直接等于滚动目标**，不做时间阻尼：阻尼会让内容"追"滚轮 ——
         快速滚一下再停下，它还在自己慢慢挪，看起来就像卡片在一格一格地爬。
         滚轮驱动的东西就该跟手：停在哪，卡片就停在哪一步。
         非首页（正文、列表）保留原来的阻尼。 */
      value = item.home || item.entry ? item.target : follow(value, item.target, 10, dt, .0001);
      revealChanged = paintReveal(item.el, value) || revealChanged;
      revealActive = revealActive || value !== item.target;
    });
    chapters.forEach(function (item) {
      var enter = follow(item.enter === null ? 0 : item.enter, item.enterTarget, 10, dt, .0001);
      var progress = follow(item.progress === null ? 0 : item.progress, item.progressTarget, 10, dt, .0001);
      revealChanged = paintChapter(item, enter, progress) || revealChanged;
      revealActive = revealActive || enter !== item.enterTarget || progress !== item.progressTarget;
    });
    movingTilts = movingTilts.filter(function (item) {
      writeTilt(item, follow(item.x, item.tx, 14, dt, .001), follow(item.y, item.ty, 14, dt, .001), follow(item.lift, item.tl, 14, dt, .001));
      return item.x !== item.tx || item.y !== item.ty || item.lift !== item.tl;
    });
    var spotActive = false;
    if (art) paintArt(follow(artX, aimX, 9, dt, .03), follow(artY, aimY, 9, dt, .03));
    if (spotOn) {
      var nextX = spotFresh ? sx : follow(cx, sx, 10, dt, .1);
      var nextY = spotFresh ? sy : follow(cy, sy, 10, dt, .1);
      if (spotFresh || cx !== nextX || cy !== nextY) spot.style.transform = 'translate3d(' + nextX + 'px,' + nextY + 'px,0)';
      if (spotFresh) spot.classList.add('is-on');
      cx = nextX; cy = nextY;
      spotFresh = false;
      spotActive = cx !== sx || cy !== sy;
    }
    // Emit after all writes so the canvas can follow the rendered card in this very frame.
    if (revealChanged) revealEvent(timestamp, revealActive);
    if (revealActive || movingTilts.length || spotActive || artX !== aimX || artY !== aimY) wakeMotion();
    else motionTime = null;
  }
  function invalidateLayout() { layoutDirty = true; wakeMotion(); }
  function syncMotion() {
    if (art && (!pointerOn() || HTML.getAttribute('data-performance') === 'compact')) {
      bounds = null; aimX = aimY = 0; paintArt(0, 0);
    }
    var key = [HTML.getAttribute('data-font'), HTML.getAttribute('data-width'), HTML.style.getPropertyValue('--font-scale')].join('|');
    if (key !== layoutKey) { layoutKey = key; layoutDirty = true; }
    if (!motionOn() || !window.requestAnimationFrame) {
      stopMotion(); clearTilts(); stopSpot(); showAll(); return;
    }
    if (document.hidden) { stopMotion(); clearTilts(); stopSpot(); return; }
    if (!pointerOn()) clearTilts();
    else if (activeTilt) { activeTilt.dirty = true; queueTilt(activeTilt); }
    if (!spotAllowed()) stopSpot();
    targetsDirty = true;
    if (reveals.length || chapters.length || movingTilts.length || spotOn) wakeMotion();
  }

  if (window.requestAnimationFrame) {
    if (reveals.length) HTML.classList.add('reveal-driven');
    includingAlternates('.card[data-tiltable]').forEach(function (card) {
      var layer = card.querySelector('.card-tilt');
      if (!layer) return;
      var item = {card: card, layer: layer, x: 0, y: 0, lift: 0, tx: 0, ty: 0, tl: 0, px: 0, py: 0, dirty: false, pressed: false};
      tilts.push(item);
      function point(ev) {
        if (!pointerOn() || ev.pointerType === 'touch') return;
        if (activeTilt && activeTilt !== item) leaveTilt(activeTilt);
        activeTilt = item; item.px = ev.clientX; item.py = ev.clientY; item.dirty = true;
        queueTilt(item);
      }
      card.addEventListener('pointerenter', point, {passive: true});
      card.addEventListener('pointermove', point, {passive: true});
      card.addEventListener('pointerleave', function () { if (activeTilt === item) leaveTilt(item); });
      card.addEventListener('pointercancel', function () { if (activeTilt === item) leaveTilt(item); });
      // Only the visual layer changes; anchors and tag hit boxes keep their native events.
      card.addEventListener('pointerdown', function (ev) {
        if (activeTilt !== item || ev.pointerType === 'touch') return;
        item.pressed = true; item.dirty = true; queueTilt(item);
      }, {passive: true});
    });
    if (tilts.length) HTML.classList.add('tilt-driven');
  }
  window.addEventListener('pointerup', function () {
    if (!activeTilt || !activeTilt.pressed) return;
    activeTilt.pressed = false; activeTilt.dirty = true; queueTilt(activeTilt);
  }, {passive: true});
  window.addEventListener('pointermove', function (ev) {
    if (!spotAllowed() || ev.pointerType === 'touch') return;
    sx = ev.clientX; sy = ev.clientY; spotOn = true; wakeMotion();
  }, {passive: true});
  window.addEventListener('pointerout', function (ev) { if (!ev.relatedTarget) stopSpot(); }, {passive: true});
  window.addEventListener('blur', function () { stopSpot(); if (activeTilt) leaveTilt(activeTilt); });
  window.addEventListener('scroll', function () {
    targetsDirty = true;
    if (activeTilt) { activeTilt.dirty = true; queueTilt(activeTilt); }
    if (reveals.length || chapters.length) wakeMotion();
  }, {passive: true});
  // Keyboard navigation must never land on transparent homepage links.
  ['focusin', 'focusout'].forEach(function (name) {
    document.addEventListener(name, function (event) {
      if (!event.target || !event.target.closest || !event.target.closest('[data-home-flow]')) return;
      targetsDirty = true; wakeMotion();
    });
  });
  window.addEventListener('resize', invalidateLayout, {passive: true});
  window.addEventListener('load', invalidateLayout);
  window.addEventListener('pageshow', function () { layoutDirty = true; syncMotion(); });
  document.addEventListener('load', function (ev) { if (ev.target && ev.target.tagName === 'IMG') invalidateLayout(); }, true);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) layoutDirty = true; syncMotion(); });
  if (window.Theme && window.Theme.onChange) window.Theme.onChange(syncMotion);
  [reduce, finePointer].forEach(function (query) {
    if (query.addEventListener) query.addEventListener('change', syncMotion);
    else if (query.addListener) query.addListener(syncMotion);
  });
  if (window.MutationObserver) new MutationObserver(syncMotion).observe(HTML, {
    attributes: true, attributeFilter: ['data-motion', 'data-tilt', 'data-performance', 'data-focus', 'data-font', 'data-width', 'style']
  });
  var journal = document.querySelector('.home-journal');
  if (journal && window.MutationObserver) {
    new MutationObserver(invalidateLayout).observe(journal, {childList:true, subtree:true});
  }
  if (window.ResizeObserver && reveals.length) {
    var resize = new ResizeObserver(invalidateLayout), observed = [];
    [document.body].concat(revealables.map(function (el) { return el.parentElement; }), chapters.map(function (item) { return item.el; })).forEach(function (el) {
      if (el && observed.indexOf(el) === -1) { observed.push(el); resize.observe(el); }
    });
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(invalidateLayout);
  syncMotion();

  /* ---------- 目录跟随 ---------- */
  var toc = document.querySelector('[data-toc]');
  var article = document.querySelector('.page-post .post-main > .prose');
  if (toc && article) {
    var mobile = document.querySelector('.mobile-toc');
    var mobileHead = mobile && mobile.querySelector('summary');
    var section = mobile && mobile.querySelector('[data-toc-section]');
    var meters = document.querySelectorAll('[data-toc-progress]');
    var panel = toc.querySelector('#toc-list');
    var mobileLinks = mobile ? mobile.querySelectorAll('a[href^="#"]') : [];
    var outline = Array.from(toc.querySelectorAll('a[href^="#"]'), function (a, i) {
      return { target: document.getElementById(a.getAttribute('href').slice(1)),
        links: [a, mobileLinks[i]].filter(Boolean) };
    }).filter(function (item) { return item.target && article.contains(item.target); });
    var current = null, percent = -1;

    function markSection(item, selected) {
      item.links.forEach(function (link) {
        link.classList.toggle('is-active', selected);
        if (selected) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }

    // 复用滚动帧。二分定位可处理跳转和快速滚动，目录的滚动不影响页面位置。
    syncOutline = function () {
      var top = (nav ? nav.offsetHeight : 0) + (mobileHead ? mobileHead.offsetHeight : 0) + 36;
      var lo = 0, hi = outline.length;
      while (lo < hi) {
        var middle = (lo + hi) >> 1;
        if (outline[middle].target.getBoundingClientRect().top <= top) lo = middle + 1;
        else hi = middle;
      }
      var next = outline[Math.max(0, lo - 1)];
      var rect = article.getBoundingClientRect();
      var ratio = clamp((120 - rect.top) / Math.max(1, rect.height - window.innerHeight + 120), 0, 1);
      if (percent !== Math.floor(100 * ratio)) {
        percent = Math.floor(100 * ratio);
        meters.forEach(function (meter) { meter.textContent = percent + '%'; });
      }
      if (next && next !== current) {
        if (current) markSection(current, false);
        current = next;
        markSection(current, true);
        var link = current.links[0];
        if (section) section.textContent = link.textContent;
        if (panel && link.offsetHeight && !panel.contains(document.activeElement)) {
          var row = link.getBoundingClientRect(), box = panel.getBoundingClientRect();
          if (row.top < box.top || row.bottom > box.bottom) {
            panel.scrollTop += row.top - box.top - panel.clientHeight / 3;
          }
        }
      }
      return ratio;
    };
    window.addEventListener('resize', requestScroll, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(requestScroll).observe(article);
    requestScroll();
  } else if (toc) {
    var links = Array.prototype.slice.call(toc.querySelectorAll('a[href^="#"]'));
    var targets = links.map(function (a) {
      var id = decodeURIComponent(a.getAttribute('href').slice(1));
      return document.getElementById(id);
    });
    if (targets.some(Boolean)) {
      var spy = new IntersectionObserver(function () {
        var best = -1, bestTop = Infinity;
        targets.forEach(function (t, i) {
          if (!t) return;
          var top = t.getBoundingClientRect().top - 120;
          if (top <= 0 && Math.abs(top) < Math.abs(bestTop)) { bestTop = top; best = i; }
          else if (best === -1 && top > 0 && top < bestTop) { bestTop = top; best = i; }
        });
        links.forEach(function (a, i) { a.classList.toggle('is-active', i === best); });
      }, { rootMargin: '-100px 0px -70% 0px', threshold: [0, 1] });
      targets.forEach(function (t) { if (t) spy.observe(t); });
    }
  }

  /* ---------- 代码复制（普通代码块与可运行示例共用） ---------- */
  document.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-copy]');
    if (!btn) return;
    var block = btn.closest('.code-block, .demo, .deck-code-view');
    var code = block && block.querySelector('code');
    if (!code) return;
    var label = btn.querySelector('[data-copy-label]');
    copyText(code.textContent || '', function () {
      btn.classList.add('is-done');
      if (label) label.textContent = '已复制';
      window.setTimeout(function () {
        btn.classList.remove('is-done');
        if (label) label.textContent = '复制';
      }, 1600);
    });
  });

  function fallback(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    var host = document.activeElement?.closest('dialog[open]') || document.body;
    host.appendChild(ta);
    ta.select();
    try { if (document.execCommand('copy')) done(); } catch (e) {}
    ta.remove();
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(text, done); });
    } else {
      fallback(text, done);
    }
  }

  /* ---------- 公式复制 ----------
     复制的是**站点自己的 Markdown 写法**：行内 `$…$`、块级 `$$…$$`。
     这样粘回文章、粘进 LaTeX 文档都能直接用，不用自己去补分隔符。
     按钮不在 .math-inline 里（KaTeX 渲染时会替换掉元素内容），
     而是它的兄弟节点，所以从 DOM 上取 data-tex 而不是从按钮自己身上取。 */
  document.querySelectorAll('[data-math-copy]').forEach(function (btn) {
    var wrap = btn.closest('.math-wrap, .math-figure');
    var el = wrap && wrap.querySelector('.math-inline, .math-block');
    var label = btn.querySelector('[data-copy-label]');
    var restore = null;
    btn.addEventListener('click', function () {
      if (!el) return;
      var tex = el.getAttribute('data-tex') || '';
      if (!tex) return;
      var block = el.classList.contains('math-block');
      copyText(block ? '$$\n' + tex + '\n$$' : '$' + tex + '$', function () {
        btn.classList.add('is-done');
        btn.setAttribute('aria-label', '已复制到剪贴板');
        if (label) label.textContent = '已复制';
        if (restore) window.clearTimeout(restore);
        restore = window.setTimeout(function () {
          btn.classList.remove('is-done');
          btn.setAttribute('aria-label', '复制 LaTeX 公式');
          if (label) label.textContent = '复制 LaTeX';
        }, 1600);
      });
    });
  });

  /* ---------- 导航、搜索与外观设置共用焦点管理 ---------- */
  var currentPanel = null, returnTo = null, overflow = '', muted = [];
  function showPanel(panel, focus) {
    if (currentPanel && panel !== currentPanel) hidePanel(currentPanel);
    if (!currentPanel) {
      returnTo = document.activeElement;
      overflow = document.body.style.overflow;
      currentPanel = panel;
      document.body.style.overflow = 'hidden';
      panel.hidden = false;
      // Ignore existing inert elements. The page may have other reasons
      // to keep them disabled after this panel closes.
      muted = Array.from(document.body.children).filter(function (child) {
        return !child.inert && !child.contains(panel) && !child.matches('script,style,link,svg');
      });
      muted.forEach(function (child) { child.inert = true; });
    }
    if (focus) focus.focus({preventScroll: true});
  }
  function hidePanel(panel) {
    if (currentPanel !== panel) return;
    currentPanel = null;
    panel.hidden = true;
    muted.forEach(function (child) { child.inert = false; });
    muted = [];
    document.body.style.overflow = overflow;
    if (returnTo && returnTo.isConnected) returnTo.focus({preventScroll: true});
    returnTo = null;
  }
  window.BlogPanels = { show: showPanel, hide: hidePanel };
  function wire(openSel, panelId, closeAttr) {
    var panel = document.getElementById(panelId);
    if (!panel) return;
    document.querySelectorAll(openSel).forEach(function (b) {
      b.addEventListener('click', function () {
        showPanel(panel, panel.querySelector('button, a[href]'));
      });
    });
    panel.addEventListener('click', function (ev) {
      if (ev.target.closest('[' + closeAttr + ']')) {
        hidePanel(panel);
      }
    });
  }
  wire('[data-open-settings]', 'settings', 'data-close-settings');
  wire('[data-open-menu]', 'mobile-menu', 'data-close-menu');
  if (window.location && /[?&]panel=1\b/.test(window.location.search) && window.Theme) window.Theme.open();

  document.addEventListener('keydown', function (ev) {
    if (ev.defaultPrevented || ev.isComposing || !currentPanel) return;
    // Search resets its active result on Escape in search.js.
    if (ev.key === 'Escape' && currentPanel.id !== 'search') {
      ev.preventDefault(); hidePanel(currentPanel); return;
    }
    if (ev.key !== 'Tab') return;
    var focusable = Array.from(currentPanel.querySelectorAll('button,input,select,textarea,a[href],[tabindex]'))
      .filter(function (el) { return !el.disabled && el.tabIndex >= 0 && el.getClientRects().length; });
    var first = focusable[0], last = focusable[focusable.length - 1];
    if (first && (!currentPanel.contains(document.activeElement) || document.activeElement === (ev.shiftKey ? first : last))) {
      ev.preventDefault();
      (ev.shiftKey ? last : first).focus();
    }
  });
})();
