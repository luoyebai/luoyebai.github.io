(function () {
  'use strict';
  var STORE_KEY = 'blog.appearance';
  var HTML = document.documentElement;
  var themeColor = document.querySelector('meta[name="theme-color"]');
  var appliedPalette;
  var metaEl = document.getElementById('theme-meta');
  if (metaEl) {
    try { window.__THEMES__ = JSON.parse(metaEl.textContent || '{}'); } catch (e) { window.__THEMES__ = {}; }
  }
  window.__THEMES__ = window.__THEMES__ || {};
  var DEFAULTS = {
    theme: HTML.getAttribute('data-theme') || 'dusk',
    mode: HTML.getAttribute('data-mode') || 'dark',
    bg: HTML.getAttribute('data-bg') || 'on',
    bgmode: HTML.getAttribute('data-bgmode') || 'image',
    tilt: HTML.getAttribute('data-tilt') || '12',
    glass: HTML.getAttribute('data-glass') || 'med',
    font: HTML.getAttribute('data-font') || 'sans',
    motion: HTML.getAttribute('data-motion') || 'on',
    width: HTML.getAttribute('data-width') || 'normal',
    cursor: HTML.getAttribute('data-default-cursor') || 'glow',
    focus: 'off',
    bgOpacity: 72,
    bgBlur: 0,
    bgTone: 'natural',
    glassAlpha: 72,
    scale: 1,
    accent: ''
  };
  if (HTML.blogDefaults) Object.assign(DEFAULTS, HTML.blogDefaults);
  var ATTRS = ['theme', 'mode', 'bg', 'bgmode', 'tilt', 'glass', 'font', 'motion', 'width', 'cursor'];
  var _video = null;
  var _reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  var _vidState = '';
  var _wantedSrc = '';
  function videoState(v) {
    if (v === _vidState) return;
    _vidState = v;
    var layer = document.querySelector('.bg-layer');
    if (layer) {
      layer.classList.toggle('is-video-loading', v === 'loading');
      layer.classList.toggle('is-video-ready', v === 'ready');
    }
    if (_video) _video.classList.toggle('is-ready', v === 'ready');
  }
  function syncVideo() {
    if (!_video) _video = document.querySelector('.bg-video');
    if (!_video) return;
    var s = Theme.state;
    var meta = (window.__THEMES__ || {})[s.theme] || {};
    var root = HTML.getAttribute('data-root') || '';
    var want = s.focus !== 'on' && s.bgmode === 'video' && s.bg === 'on' && s.motion !== 'off'
      && !_reduced.matches && !document.hidden && !!meta.video &&
      !(navigator.connection && navigator.connection.saveData);
    if (!want) {
      _wantedSrc = '';
      if (!_video.paused) _video.pause();
      videoState('');
      return;
    }
    var src = root + '/' + meta.video;
    _wantedSrc = src;
    if (_video.getAttribute('data-src') !== src || _video.error) {
      _video.setAttribute('data-src', src);
      if (meta.bg) _video.setAttribute('poster', root + '/' + meta.bg);
      videoState('loading');
      _video.src = src;
      _video.load();
    } else if (_video.paused || _video.readyState < 3) {
      videoState('loading');
    } else {
      videoState('ready');
    }
    var p = _video.play();
    if (p && p.catch) p.catch(function () {
      if (_wantedSrc === src && _video.paused) videoState('');
    });
  }
  if (!_video && document.querySelector) {
    _video = document.querySelector('.bg-video');
  }
  if (_video) {
    _video.addEventListener('playing', function () {
      if (_wantedSrc && !_video.paused && _video.readyState >= 2) videoState('ready');
    });
    _video.addEventListener('waiting', function () {
      if (_wantedSrc && !_video.paused) videoState('loading');
    });
    _video.addEventListener('error', function () { videoState(''); });
  }
  document.addEventListener('visibilitychange', function () {
    HTML.classList.toggle('is-page-hidden', document.hidden); syncVideo();
  });
  if (_reduced.addEventListener) _reduced.addEventListener('change', function () { syncVideo(); });
  function urlOverrides() {
    var q = {};
    try {
      new URLSearchParams(window.location.search).forEach(function (v, k) { q[k] = v; });
    } catch (e) { return {}; }
    var out = {};
    ['theme', 'mode', 'bg', 'bgmode', 'tilt', 'glass', 'font', 'motion', 'width', 'cursor'].forEach(function (k) {
      if (q[k]) out[k] = q[k];
    });
    if (q.bgTone) out.bgTone = q.bgTone;
    if (q.bgOpacity) out.bgOpacity = Number(q.bgOpacity);
    if (q.bgBlur) out.bgBlur = Number(q.bgBlur);
    if (q.glassAlpha) out.glassAlpha = Number(q.glassAlpha);
    if (q.scale) out.scale = Number(q.scale);
    if (q.accent) out.accent = q.accent;
    return out;
  }
  var wallpapers = Object.create(null);
  function wallpaper(source) {
    source = source || DEFAULTS;
    function number(key, max) {
      var value = Number(source[key]);
      return source[key] == null || source[key] === '' || !Number.isFinite(value) ? DEFAULTS[key] : Math.max(0, Math.min(max, value));
    }
    return {
      bgTone: ['natural','warm','cool','soft'].indexOf(source.bgTone) >= 0 ? source.bgTone : 'natural',
      bgOpacity: number('bgOpacity', 100),
      bgBlur: number('bgBlur', 40)
    };
  }
  function read() {
    var raw = {};
    try { raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { raw = {}; }
    var state = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      state[k] = (raw[k] === undefined || raw[k] === null || raw[k] === '') ? DEFAULTS[k] : raw[k];
    });
    var over = urlOverrides();
    var stored = raw.wallpapers || {};
    Object.keys(window.__THEMES__).forEach(function (name) {
      if (stored[name]) wallpapers[name] = wallpaper(stored[name]);
    });
    if (!wallpapers[state.theme]) wallpapers[state.theme] = wallpaper(state);
    Object.assign(state, wallpapers[over.theme || state.theme] || wallpaper(), over);
    Object.assign(state, wallpaper(state));
    if (['glow', 'on', 'off'].indexOf(state.cursor) === -1) state.cursor = DEFAULTS.cursor;
    state.focus = state.focus === 'on' ? 'on' : 'off';
    return state;
  }
  function save(state) {
    wallpapers[state.theme] = wallpaper(state);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(Object.assign({}, state, {wallpapers:wallpapers}))); } catch (e) {}
  }
  var Theme = {
    state: read(),
    listeners: [],
    onChange: function (fn) { this.listeners.push(fn); },
    apply: function () {
      var s = this.state.focus === 'on'
        ? Object.assign({}, this.state, { bg: 'off', motion: 'off', tilt: '0', cursor: 'off' })
        : this.state;
      HTML.setAttribute('data-focus', this.state.focus);
      ATTRS.forEach(function (k) { HTML.setAttribute('data-' + k, s[k]); });
      var palette = s.theme + '/' + s.mode;
      if (themeColor && appliedPalette !== palette) {
        var background = getComputedStyle(HTML).getPropertyValue('--bg').trim();
        if (background) themeColor.setAttribute('content', background);
        appliedPalette = palette;
      }
      HTML.style.setProperty('--bg-opacity', (Number(s.bgOpacity) / 100).toFixed(3));
      HTML.style.setProperty('--bg-blur', Number(s.bgBlur) + 'px');
      HTML.setAttribute('data-bg-tone', s.bgTone);
      HTML.style.setProperty('--font-scale', String(s.scale));
      if (s.glass === 'off') {
        HTML.style.removeProperty('--glass-alpha');
      } else {
        HTML.style.setProperty('--glass-alpha', (Number(s.glassAlpha) / 100).toFixed(3));
      }
      if (s.accent) {
        HTML.style.setProperty('--accent', s.accent);
      } else {
        HTML.style.removeProperty('--accent');
      }
      this.syncPanel();
      syncVideo();
      this.listeners.forEach(function (fn) { try { fn(s); } catch (e) {} });
      document.querySelectorAll('[data-toggle-focus]').forEach(function (button) {
        button.setAttribute('aria-pressed', s.focus === 'on' ? 'true' : 'false');
        button.textContent = s.focus === 'on' ? '退出专注' : '专注阅读';
      });
    },
    set: function (patch, persist) {
      if (patch.theme && patch.theme !== this.state.theme) {
        Object.assign(this.state, wallpapers[patch.theme] || wallpaper());
      }
      Object.assign(this.state, patch);
      Object.assign(this.state, wallpaper(this.state));
      if (persist !== false) save(this.state);
      this.apply();
    },
    reset: function () {
      wallpapers = Object.create(null);
      this.state = Object.assign({}, DEFAULTS);
      try { localStorage.removeItem(STORE_KEY); } catch (e) {}
      HTML.style.removeProperty('--accent');
      this.apply();
    },
    toggleMode: function () {
      this.set({ mode: this.state.mode === 'dark' ? 'light' : 'dark' });
    },
    syncPanel: function () {
      var s = this.state;
      var preview = document.querySelector('[data-wallpaper-name]');
      if (preview) {
        var current = window.__THEMES__[s.theme] || {};
        preview.textContent = current.name || s.theme;
        var link = preview.parentElement;
        link.hidden = !current.bg;
        if (current.bg) {
          var video = s.bgmode === 'video' && current.video;
          link.href = (HTML.getAttribute('data-root') || '') + '/' + (video || current.bg);
          link.querySelector('[data-wallpaper-preview]').textContent = video ? '预览动态 ↗' : '查看原图 ↗';
        } else {
          link.removeAttribute('href');
        }
      }
      document.querySelectorAll('[data-wallpaper-credit]').forEach(function (el) {
        el.hidden = el.getAttribute('data-wallpaper-credit') !== s.theme;
      });
      document.querySelectorAll('[data-theme-pick]').forEach(function (el) {
        var active = el.getAttribute('data-theme-pick') === s.theme;
        el.classList.toggle('is-active', active);
        el.setAttribute('aria-pressed', String(active));
      });
      document.querySelectorAll('.seg[data-seg]').forEach(function (seg) {
        var key = seg.getAttribute('data-seg');
        seg.querySelectorAll('button[data-val]').forEach(function (b) {
          var value = key === 'tilt' && String(s[key]) === '5' ? '6' : String(s[key]);
          var on = value === b.getAttribute('data-val');
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
      document.querySelectorAll('[data-range]').forEach(function (input) {
        var key = input.getAttribute('data-range');
        if (s[key] === undefined) return;
        input.value = s[key];
        var min = Number(input.min) || 0, max = Number(input.max) || 100;
        input.style.setProperty('--range-value', ((Number(input.value) - min) * 100 / (max - min)).toFixed(2) + '%');
        var out = document.querySelector('[data-out="' + key + '"]');
        if (!out) return;
        if (key === 'scale') out.textContent = Number(s[key]).toFixed(2) + '×';
        else if (key === 'bgBlur') out.textContent = Math.round(Number(s[key])) + 'px';
        else if (key === 'bgOpacity') out.textContent = Math.round(Number(s[key])) + '%';
        else if (key === 'glassAlpha') out.textContent = Math.round(Number(s[key])) + '%';
      });
      var color = document.querySelector('[data-color="accent"]');
      if (color) {
        var live = getComputedStyle(HTML).getPropertyValue('--accent').trim();
        var meta2 = window.__THEMES__[s.theme];
        color.value = s.accent || (meta2 && meta2.swatch && meta2.swatch[0]) || live || '#888888';
      }
    },
    bind: function () {
      var self = this;
      var panel = document.getElementById('settings');
      if (!panel) return;
      panel.addEventListener('click', function (ev) {
        var themeBtn = ev.target.closest('[data-theme-pick]');
        if (themeBtn) { self.set({ theme: themeBtn.getAttribute('data-theme-pick') }); return; }
        var segBtn = ev.target.closest('.seg[data-seg] button[data-val]');
        if (segBtn) {
          var key = segBtn.parentElement.getAttribute('data-seg');
          var patch = {};
          patch[key] = segBtn.getAttribute('data-val');
          self.set(patch);
          return;
        }
        if (ev.target.closest('[data-reset-appearance]')) { self.reset(); return; }
        if (ev.target.closest('[data-reset-wallpaper]')) { self.set(wallpaper()); return; }
      });
      panel.addEventListener('input', function (ev) {
        var range = ev.target.closest('[data-range]');
        if (range) {
          var key = range.getAttribute('data-range');
          var patch = {};
          patch[key] = Number(range.value);
          self.set(patch);
          return;
        }
        var color = ev.target.closest('[data-color="accent"]');
        if (color) {
          var c = color.value;
          var meta = (window.__THEMES__ || {})[self.state.theme];
          var base = meta && meta.swatch && meta.swatch[0];
          self.set({ accent: (base && c.toLowerCase() === String(base).toLowerCase()) ? '' : c });
        }
      });
      document.querySelectorAll('[data-toggle-mode]').forEach(function (b) {
        b.addEventListener('click', function () { self.toggleMode(); });
      });
    },
    open: function () {
      var p = document.getElementById('settings');
      if (p && window.BlogPanels) window.BlogPanels.show(p, p.querySelector('[data-close-settings].icon-btn'));
    },
    close: function () {
      var p = document.getElementById('settings');
      if (p && window.BlogPanels) window.BlogPanels.hide(p);
    }
  };
  Theme.bind();
  Theme.apply();
  window.Theme = Theme;
  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-toggle-focus]')) Theme.set({ focus: Theme.state.focus === 'on' ? 'off' : 'on' });
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncVideo);
  }
})();
(function () {
  'use strict';
  var HTML = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var finePointer = window.matchMedia('(pointer: fine)');
  function motionOn() { return HTML.getAttribute('data-motion') !== 'off' && !reduce.matches; }
  var bar = document.querySelector('.scroll-progress i');
  var nav = document.getElementById('nav');
  var toTop = document.querySelector('[data-to-top]');
  var syncOutline = null;
  var ticking = false;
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
    if (window.IntersectionObserver && (document.body.classList.contains('page-home') || document.querySelector('[data-yield-corner]'))) {
      var controls = includingAlternates(
        '[data-yield-corner], main .card-options, main .more, main .card-tags a, [data-recent-toggle], [data-reading-recent-list], .reading-feedback, .lab-invitation :is(input,button,a)',
        '.card-options, .card-tags a');
      var corner;
      function watchCorner() {
        if (corner) corner.disconnect();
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
  var revealables = includingAlternates('.reveal');
  var entries = includingAlternates('.home-journal .latest-entry, .featured-notes .post-card, ' +
    '.home-flow .direction-card, .home-flow .project-card, .home-flow .lab-invitation',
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
        var distance = y + vh - item.top;
        if (atBottom || distance >= 0 || item.el.contains(document.activeElement)) item.target = 1;
        else if (distance < -32) item.target = 0;
        return;
      }
      if (!item.home) { item.target = clamp((y + vh * .88 - item.top) / (vh * .44) - item.lag, 0, 1); return; }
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
  var currentPanel = null, returnTo = null, overflow = '', muted = [];
  function showPanel(panel, focus) {
    if (currentPanel && panel !== currentPanel) hidePanel(currentPanel);
    if (!currentPanel) {
      returnTo = document.activeElement;
      overflow = document.body.style.overflow;
      currentPanel = panel;
      document.body.style.overflow = 'hidden';
      panel.hidden = false;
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
(function () {
  'use strict';
  var root = document.documentElement;
  var fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  var el = document.createElement('div');
  el.className = 'cursor';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML =
    '<span class="cursor-ring"></span>' +
    '<span class="cursor-dot"></span>' +
    '<span class="cursor-trail"></span>' +
    '<span class="cursor-icon">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"' +
    ' stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/>' +
    '<path d="M15.4 15.4 21 21"/><path d="M10.5 7.6v5.8M7.6 10.5h5.8"/></svg>' +
    '</span>' +
    '<span class="cursor-label"></span>';
  var ring = el.querySelector('.cursor-ring');
  var dot = el.querySelector('.cursor-dot');
  var icon = el.querySelector('.cursor-icon');
  var trail = el.querySelector('.cursor-trail');
  var label = el.querySelector('.cursor-label');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var x = -100, y = -100, rx = -100, ry = -100, dx = -100, dy = -100;
  var shown = false, raf = 0, down = false, state = '';
  var lastFrame = null;
  var ringRate = -Math.log(.78) * 60, dotRate = -Math.log(.45) * 60;
  var interactive = 'a,button,summary,label,[role="button"],[data-cursor]:not(html)';
  var barDrag = false, guessTimer = 0, lastMove = 0;
  function overflowScroll(node) {
    if (!node || node.nodeType !== 1) return null;
    var cs = window.getComputedStyle(node);
    var ox = cs.overflowX, oy = cs.overflowY;
    var scrollX = (ox === 'auto' || ox === 'scroll') && node.scrollWidth > node.clientWidth + 1;
    var scrollY = (oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 1;
    return (scrollX || scrollY) ? { x: scrollX, y: scrollY } : null;
  }
  function onBar(node, e) {
    var s = overflowScroll(node);
    if (!s) return false;
    var r = node.getBoundingClientRect();
    var barW = node.offsetWidth - node.clientWidth;
    var barH = node.offsetHeight - node.clientHeight;
    var lx = e.clientX - r.left, ly = e.clientY - r.top;
    if (s.y && barW > 0 && lx >= node.clientWidth) return true;
    if (s.x && barH > 0 && ly >= node.clientHeight) return true;
    return false;
  }
  function nearestScroller(node) {
    for (var n = node; n && n.nodeType === 1 && n !== document.body; n = n.parentElement) {
      if (overflowScroll(n)) return n;
    }
    return null;
  }
  function releaseToNative(on) {
    if (on === barDrag) return;
    barDrag = on;
    root.classList.toggle('is-bar-drag', on);
    el.classList.toggle('is-yield', on);
  }
  function enabled() {
    return fine.matches && !reduce.matches && !document.hidden &&
      root.getAttribute('data-motion') !== 'off' && root.getAttribute('data-cursor') !== 'off';
  }
  function attach() {
    var host = document.fullscreenElement || document.body;
    if (el.parentNode !== host) host.appendChild(el);
  }
  function describe(target) {
    if (!target || !target.closest) return null;
    var text = target.closest('input,textarea,select,[contenteditable],iframe,video,audio');
    if (text) return { s: 'native', t: '' };
    var dis = target.closest('[disabled],[aria-disabled="true"]');
    if (dis) return { s: 'native', t: '' };
    var host = target.closest('[data-cursor-label]');
    if (host) {
      return { s: host.getAttribute('data-cursor') || 'link',
               t: host.getAttribute('data-cursor-label') || '' };
    }
    var drag = target.closest('[data-cursor="drag"]');
    if (drag) return { s: 'drag', t: '' };
    var zoom = target.closest('img.is-zoomable');
    if (zoom && !zoom.closest('a')) return { s: 'zoom', t: '看原图' };
    var inter = target.closest(interactive);
    if (inter) return { s: 'link', t: inter.getAttribute('data-cursor-hint') || '' };
    if (target.closest('.prose,.slide-inner,.phero-title,.phero-lede,.doc-title,.doc-lede')) {
      return { s: 'text', t: '' };
    }
    return { s: '', t: '' };
  }
  function set(target) {
    var d = describe(target);
    var s = d ? d.s : '';
    var t = d ? d.t : '';
    if (s !== state) {
      state = s;
      el.setAttribute('data-state', s);
    }
    root.classList.toggle('is-cursor-text', s === 'text');
    root.classList.toggle('is-cursor-native', s === 'native');
    if (s === 'native' || s === 'text') {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      lastFrame = null;
      rx = dx = x; ry = dy = y;
      el.classList.remove('is-moving');
    }
    if (label.textContent !== t) {
      label.textContent = t;
      el.classList.toggle('has-label', !!t);
    }
  }
  function tick(timestamp) {
    raf = 0;
    if (!enabled() || !shown || state === 'native' || state === 'text') { lastFrame = null; return; }
    var dt = lastFrame === null ? 1 / 60 : Math.max(0, Math.min(.05, (timestamp - lastFrame) / 1000));
    lastFrame = timestamp;
    var k = 1 - Math.exp(-ringRate * dt), kd = 1 - Math.exp(-dotRate * dt);
    rx += (x - rx) * k;
    ry += (y - ry) * k;
    dx += (x - dx) * kd;
    dy += (y - dy) * kd;
    var glow = root.getAttribute('data-cursor') === 'glow';
    var ox = glow ? 14 : 0, oy = glow ? 18 : 0;
    ring.style.transform = 'translate3d(' + (rx + ox).toFixed(2) + 'px,' + (ry + oy).toFixed(2) + 'px,0) translate(-50%,-50%)';
    dot.style.transform = 'translate3d(' + (dx + ox).toFixed(2) + 'px,' + (dy + oy).toFixed(2) + 'px,0) translate(-50%,-50%)';
    icon.style.transform = 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0) translate(-50%,-50%)';
    if (glow) {
      var tx = rx - dx, ty = ry - dy;
      trail.style.width = Math.min(22, Math.hypot(tx, ty)).toFixed(2) + 'px';
      trail.style.transform = 'translate3d(' + (dx + ox).toFixed(2) + 'px,' + (dy + oy).toFixed(2) + 'px,0) rotate(' + Math.atan2(ty, tx).toFixed(3) + 'rad)';
    }
    label.style.transform = 'translate3d(' + (rx + 22).toFixed(2) + 'px,' + (ry + 20).toFixed(2) + 'px,0)';
    if (Math.abs(x - rx) + Math.abs(y - ry) + Math.abs(x - dx) + Math.abs(y - dy) > 0.15) {
      raf = requestAnimationFrame(tick);
    } else {
      lastFrame = null;
      el.classList.remove('is-moving');
    }
  }
  function start() {
    if (raf || state === 'native' || state === 'text' || !shown || !enabled()) return;
    attach();
    root.classList.add('has-custom-cursor');
    lastFrame = window.performance ? window.performance.now() : null;
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    lastFrame = null;
    shown = false;
    el.classList.remove('is-on');
    el.classList.remove('is-moving');
    root.classList.remove('has-custom-cursor', 'is-cursor-native', 'is-cursor-text');
  }
  function sync() {
    if (!enabled()) stop();
    else if (shown) { set(document.elementFromPoint(x, y)); start(); }
  }
  document.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') { stop(); return; }
    if (!enabled()) return;
    lastMove = Date.now();
    if (barDrag) { releaseToNative(false); clearTimeout(guessTimer); }
    x = e.clientX; y = e.clientY;
    if (!shown) { shown = true; rx = x; ry = y; dx = x; dy = y; el.classList.add('is-on'); }
    set(e.target);
    if (state !== 'native' && state !== 'text') el.classList.add('is-moving');
    start();
  }, { passive: true, capture: true });
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'mouse' || !enabled()) return;
    if (!down) {
      down = true;
      el.classList.add('is-down');
    }
    if (onBar(e.target, e)) {
      releaseToNative(true);
      clearTimeout(guessTimer);
    } else if (nearestScroller(e.target)) {
      clearTimeout(guessTimer);
      lastMove = Date.now();
      guessTimer = setTimeout(function () {
        if (down && Date.now() - lastMove > 110) releaseToNative(true);
      }, 120);
    }
  }, { passive: true, capture: true });
  document.addEventListener('pointerup', function () {
    clearTimeout(guessTimer);
    releaseToNative(false);
    if (!down) return;
    down = false;
    el.classList.remove('is-down');
  }, { passive: true, capture: true });
  document.addEventListener('pointercancel', function () {
    clearTimeout(guessTimer);
    releaseToNative(false);
    down = false;
    el.classList.remove('is-down');
  }, { passive: true, capture: true });
  window.addEventListener('blur', function () {
    clearTimeout(guessTimer);
    releaseToNative(false);
    down = false;
    el.classList.remove('is-down');
    shown = false;
    el.classList.remove('is-on');
    stop();
  });
  document.addEventListener('mouseleave', function () {
    clearTimeout(guessTimer);
    releaseToNative(false);
    shown = false;
    el.classList.remove('is-on');
    stop();
  });
  document.addEventListener('pointerout', function (e) {
    if (!e.relatedTarget || (e.relatedTarget.closest && e.relatedTarget.closest('iframe'))) stop();
  }, { passive: true });
  window.addEventListener('scroll', function () {
    if (shown && enabled()) { set(document.elementFromPoint(x, y)); start(); }
  }, { passive: true, capture: true });
  if (window.MutationObserver) {
    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-cursor', 'data-motion'] });
  }
  if (fine.addEventListener) fine.addEventListener('change', function () { if (!fine.matches) stop(); });
  document.addEventListener('visibilitychange', sync);
  document.addEventListener('fullscreenchange', function () {
    attach();
    sync();
  });
  if (reduce.addEventListener) reduce.addEventListener('change', sync);
})();
(function () {
  'use strict';
  var panel = document.getElementById('search');
  if (!panel) return;
  var input = panel.querySelector('[data-search-input]');
  var box = panel.querySelector('[data-search-results]');
  var clear = panel.querySelector('[data-search-clear]');
  var status = panel.querySelector('[data-search-status]');
  var indexUrl = document.documentElement.getAttribute('data-search-url') || '/search-index.json';
  var docs = null, loading = null, loadError = false, offline = false;
  var results = [], active = -1, selectedType = 'all', opener = null, previousOverflow = '';
  var labels = { all: '全部', post: '文章', project: '项目', doc: '文档', lab: '实验' };
  var filters = document.createElement('div');
  filters.className = 'search-filters tag-cloud';
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', '搜索内容类型');
  Object.keys(labels).forEach(function (type) {
    var button = document.createElement('button');
    button.className = 'tag-pill'; button.type = 'button'; button.textContent = labels[type];
    button.setAttribute('data-search-type', type);
    button.setAttribute('aria-pressed', type === selectedType ? 'true' : 'false');
    filters.appendChild(button);
  });
  box.before(filters);
  input.setAttribute('aria-label', '搜索文章、项目、文档和实验');
  function resetResults() {
    results = []; active = -1; box.scrollTop = 0;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', 'false');
    box.removeAttribute('role');
    box.removeAttribute('aria-label');
    if (clear) clear.hidden = !input.value;
  }
  function announce(message) { if (status) status.textContent = message; }
  function activate(index) {
    active = index;
    var items = box.querySelectorAll('.search-item');
    items.forEach(function (el, i) {
      el.classList.toggle('is-active', i === active);
      el.setAttribute('aria-selected', String(i === active));
    });
    if (items[active]) input.setAttribute('aria-activedescendant', 'search-result-' + active);
    return items[active];
  }
  function text(s) { return String(s == null ? '' : s); }
  function escapeHtml(s) {
    return text(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      var url = new URL(value, location.href);
      return url.origin === location.origin && /^https?:$/.test(url.protocol) ? url.pathname + url.search + url.hash : '';
    } catch (e) { return ''; }
  }
  function load() {
    if (docs) return Promise.resolve(docs);
    if (loading) return loading;
    loadError = false;
    loading = fetch(indexUrl, { credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('index');
        offline = r.headers?.get('X-Offline-Index') === '1';
        return r.json();
      })
      .then(function (data) {
        if (!Array.isArray(data)) throw new Error('index');
        docs = data.filter(function (d) { return d && safeUrl(d.url); }); return docs;
      }).catch(function () { loadError = true; return null; })
      .finally(function () { loading = null; });
    return loading;
  }
  function fold(value) {
    return text(value).replace(/[！-～]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    }).toLowerCase();
  }
  function normalize(value) {
    return fold(value).replace(/\bros\s+(?=[12]\b)/g, 'ros').replace(/\bc\+\+\s+(?=\d{2}\b)/g, 'c++');
  }
  function keywords(phrase) {
    var split = phrase.replace(/([a-z0-9+#])(\p{Script=Han})/gu, '$1 $2')
      .replace(/(\p{Script=Han})([a-z0-9])/gu, '$1 $2');
    return Array.from(new Set(split.split(/\s+/).filter(Boolean)));
  }
  function splitTopic(phrase, sources) {
    if (!/^\p{Script=Han}{4,}$/u.test(phrase)) return null;
    var best = '';
    sources.forEach(function (doc) {
      if (!Array.isArray(doc.tags)) return;
      doc.tags.forEach(function (tag) {
        if (typeof tag !== 'string' || tag.length < 2 || tag.length <= best.length || tag.length > phrase.length - 2) return;
        if (phrase.startsWith(tag) || phrase.endsWith(tag)) best = tag;
      });
    });
    if (!best) return null;
    var at = phrase.startsWith(best) ? best.length : phrase.length - best.length;
    return [phrase.slice(0, at), phrase.slice(at)];
  }
  function classify(doc, terms, phrase) {
    var title = normalize(doc.title), summary = normalize(doc.summary);
    var tags = (Array.isArray(doc.tags) ? doc.tags : []).map(normalize);
    var source = text(doc.text), body = normalize(source), score = 0, focus = [], tag = '';
    for (var term of terms) {
      var inTitle = title.includes(term), inBody = body.includes(term);
      var tagIndex = tags.findIndex(function (value) { return value.includes(term); });
      var tagScore = tags.includes(term) ? 6 : tagIndex !== -1 ? 2 : 0;
      if (terms.length === 1 && tagScore && !inTitle && /\D\d+$/.test(term) && title.includes(term.replace(/\d+$/, ''))) score += 5;
      if (tagScore && !inTitle && !summary.includes(term)) tag = doc.tags[tagIndex];
      var weight = 12 * inTitle + tagScore + 4 * summary.includes(term) + 1 * inBody;
      if (!weight) return null;
      if (inBody && !inTitle && !tagScore) focus.push(term);
      score += weight;
    }
    if (phrase && title.replace(/\s/g,'').includes(phrase.replace(/\s/g,''))) score += 18;
    if (phrase && body.includes(phrase)) score += 4;
    var best = 0, jump = '', label = '', section = source;
    if (focus.length && Array.isArray(doc.jumps)) {
      doc.jumps.forEach(function (row, i) {
        var next = doc.jumps[i + 1], segment = source.slice(row[0], next ? next[0] : undefined);
        var lower = normalize(segment), heading = normalize(row[2]);
        var relevance = lower.includes(phrase) ? 5 : 0;
        var specific = false;
        for (var term of terms) {
          if (!lower.includes(term)) continue;
          if (focus.includes(term)) specific = true;
          relevance += heading.includes(term) ? 5 : 2;
        }
        if (specific && relevance > best) {
          best = relevance; jump = row[1]; label = text(row[2]); section = segment;
        }
      });
    }
    var url = safeUrl(doc.url);
    if (jump) url += '#' + encodeURIComponent(jump);
    return {doc:doc, url:url, score:score + Math.min(best, 5), label:label, section:section, focus:focus, tag:tag};
  }
  function spellings(terms) {
    var variants = new Set(terms);
    terms.forEach(function (term) { variants.add(term.replace(/^(ros|c\+\+)(?=\d)/, '$1 ')); });
    return Array.from(variants);
  }
  function mark(value, terms) {
    var raw = text(value), lower = fold(raw), out = '', i = 0;
    while (i < raw.length && terms.length) {
      var at = -1, length = 0;
      for (var term of terms) {
        var pos = lower.indexOf(term, i);
        if (pos !== -1 && (at === -1 || pos < at || (pos === at && term.length > length))) {
          at = pos; length = term.length;
        }
      }
      if (at < 0) break;
      out += escapeHtml(raw.slice(i, at)) + '<mark>' + escapeHtml(raw.slice(at, at + length)) + '</mark>';
      i = at + length;
    }
    return out + escapeHtml(raw.slice(i));
  }
  function snippet(result, terms, phrase) {
    var body = result.section, summary = text(result.doc.summary);
    if (!result.focus.length && summary) return summary;
    var raw = body.replace(/\s+/g, ' ').trim();
    var haystack = fold(raw), at = phrase ? haystack.indexOf(phrase) : 0;
    if (at < 0) {
      var targets = result.focus.length ? spellings(result.focus) : terms;
      var first = targets.filter(function (term) { return haystack.includes(term); })
        .sort(function (a, b) { return b.length - a.length; })[0];
      at = first ? haystack.indexOf(first) : 0;
    }
    var start = Math.max(0, at - 16);
    if (start) {
      var boundary = raw.slice(start, at).search(/[。！？；，]/);
      if (boundary >= 0) start += boundary + 1;
      else {
        while (start > 0 && start > at - 32 && /[a-z0-9_]/i.test(raw[start - 1])) start--;
      }
    }
    var end = Math.min(raw.length, start + Math.max(150, phrase.length + 64));
    return (start ? '…' : '') + raw.slice(start, end).trim() + (end < raw.length ? '…' : '');
  }
  function renderLoading() {
    resetResults();
    announce('正在载入搜索索引');
    box.innerHTML = '<p class="search-hint search-loading">正在载入搜索索引<span class="boot-dots" aria-hidden="true"><i></i><i></i><i></i></span></p>';
  }
  function byType(doc) { return selectedType === 'all' || doc.t === selectedType; }
  function suggestions() {
    var counts = new Map();
    docs.filter(byType).forEach(function (doc) {
      if (!Array.isArray(doc.tags)) return;
      doc.tags.forEach(function (tag) {
        if (typeof tag !== 'string' || !tag.trim() || tag.length > 16) return;
        var key = normalize(tag);
        if (!counts.has(key)) counts.set(key, { label: tag, types: new Set(), count: 0 });
        var topic = counts.get(key);
        topic.types.add(doc.t); topic.count++;
      });
    });
    var topics = Array.from(counts.values()).sort(function (a,b) {
      return b.types.size - a.types.size || b.count - a.count;
    }).slice(0,6);
    if (!topics.length) return '';
    return '<p class="search-count">常用标签</p><div class="search-topics">' + topics.map(function (topic) {
      return '<button type="button" class="pill" data-search-topic>' + escapeHtml(topic.label) + '</button>';
    }).join('') + '</div>';
  }
  function matches(terms, phrase) {
    return docs.map(function (doc) { return classify(doc, terms, phrase); }).filter(Boolean);
  }
  function search(query) {
    window.clearTimeout(timer); timer = null;
    var q = normalize(query.trim()).replace(/\s+/g,' '); resetResults();
    if (loadError && !docs) {
      announce('暂时无法载入搜索索引，请重新加载。');
      box.innerHTML = '<p class="search-hint">暂时无法载入搜索索引。<button type="button" class="btn ghost" data-search-retry>重新加载</button></p>'; return;
    }
    if (!docs) { renderLoading(); return; }
    if (!q && !offline) {
      announce('输入关键词开始搜索');
      box.innerHTML = suggestions() || '<p class="search-hint">输入关键词开始搜索</p>'; return;
    }
    var terms = q ? keywords(q) : [];
    var prefix = offline ? '离线可读 · ' : '';
    var phrase = terms.join(' '), matched = matches(terms, phrase), parts;
    if (!matched.length) {
      parts = splitTopic(q, docs);
      if (parts) { terms = parts; phrase = terms.join(' '); matched = matches(terms, phrase); }
    }
    results = matched.filter(function (item) { return byType(item.doc); })
      .sort(function (a, b) { return b.score - a.score; });
    if (!results.length) {
      var hint = '没有匹配的' + (selectedType === 'all' ? '结果' : labels[selectedType]);
      if (matched.length) {
        var action = '查看全部 ' + matched.length + ' 条结果';
        announce(prefix + hint + '，' + action);
        box.innerHTML = '<div class="search-hint">' + prefix + hint +
          '<button class="btn ghost" type="button" data-search-show-all>' + action + '</button></div>';
      } else {
        hint = offline ? '本机没有符合条件的离线内容，联网后可搜索全站。' : hint + '，试试更短的关键词。';
        announce(hint);
        box.innerHTML = '<p class="search-hint">' + hint + '</p>' + (offline ? '' : suggestions());
      }
      return;
    }
    var count = prefix + results.length + ' 条结果' + (parts ? ' · ' + parts.join(' + ') : '');
    announce(count);
    var html = '<div class="search-count" aria-hidden="true">' + escapeHtml(count) + '</div>';
    var variants = spellings(terms);
    results.forEach(function (result) {
      var d = result.doc;
      html += '<a class="search-item" href="' + escapeHtml(result.url) + '">'
        + '<span class="st">' + (labels[d.t] || '内容') + (d.date ? ' · ' + escapeHtml(d.date) : '')
        + (result.tag ? ' · ' + escapeHtml(result.tag) : '') + '</span>'
        + '<span class="sname">' + mark(d.title, variants) + '</span>'
        + (result.label ? '<span class="search-section">' + mark(result.label, variants) + '</span>' : '')
        + '<span class="ssum">' + mark(snippet(result, variants, phrase), variants) + '</span></a>';
    });
    box.innerHTML = html;
    box.setAttribute('role', 'listbox');
    box.setAttribute('aria-label', '搜索结果');
    input.setAttribute('aria-expanded', 'true');
    box.querySelectorAll('.search-item').forEach(function (item, i) {
      item.setAttribute('id', 'search-result-' + i); item.setAttribute('role', 'option');
      item.setAttribute('aria-label', [results[i].doc.title,results[i].label].filter(Boolean).join(' · ')); item.tabIndex = -1;
    });
    activate(0);
  }
  function ensureIndex() { renderLoading(); load().then(function () { if (!panel.hidden) search(input.value); }); }
  function refreshIndex() {
    docs = null;
    if (!panel.hidden) ensureIndex();
  }
  window.addEventListener('online', refreshIndex);
  window.addEventListener('offline', refreshIndex);
  window.addEventListener('pageshow', function (e) { if (e.persisted) refreshIndex(); });
  function selectType(type) {
    selectedType = type;
    filters.querySelectorAll('button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-search-type') === type));
    });
  }
  function open() {
    if (document.querySelector('dialog[open],.lightbox.is-open')) return;
    if (window.BlogPanels) window.BlogPanels.show(panel, input);
    else {
      if (panel.hidden) { opener = document.activeElement; previousOverflow = document.body.style.overflow; }
      panel.hidden = false; document.body.style.overflow = 'hidden';
      input.focus({ preventScroll: true });
    }
    input.select();
    if (offline) docs = null;
    if (docs) search(input.value); else ensureIndex();
  }
  function close() {
    window.clearTimeout(timer); timer = null;
    resetResults();
    if (window.BlogPanels) { window.BlogPanels.hide(panel); return; }
    panel.hidden = true; document.body.style.overflow = previousOverflow;
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  }
  document.querySelectorAll('[data-open-search]').forEach(function (b) { b.addEventListener('click', open); });
  panel.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-close-search]')) { close(); return; }
    if (ev.target.closest('.search-item') && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) { close(); return; }
    if (ev.target.closest('[data-search-retry]')) { input.focus(); ensureIndex(); return; }
    var topic = ev.target.closest('[data-search-topic]');
    if (topic || ev.target.closest('[data-search-clear]')) {
      input.value = topic ? topic.textContent : ''; input.focus();
      search(input.value); return;
    }
    var button = ev.target.closest('[data-search-type],[data-search-show-all]'); if (!button) return;
    selectType(button.getAttribute('data-search-type') || 'all');
    if (ev.pointerType !== 'touch') input.focus({ preventScroll: true });
    search(input.value);
  });
  box.addEventListener('pointermove', function (ev) {
    if (ev.pointerType !== 'mouse') return;
    var item = ev.target.closest('.search-item');
    if (item && !item.classList.contains('is-active')) activate(+item.id.slice('search-result-'.length));
  });
  var timer = null;
  input.addEventListener('input', function (ev) {
    if (clear) clear.hidden = !input.value;
    window.clearTimeout(timer); timer = null;
    if (!ev.isComposing) timer = window.setTimeout(function () { timer = null; search(input.value); }, 90);
  });
  input.addEventListener('compositionend', function () { search(input.value); });
  input.addEventListener('keydown', function (ev) {
    if (ev.isComposing || ev.keyCode === 229) return;
    if (timer !== null && ['ArrowDown','ArrowUp','Enter'].includes(ev.key)) {
      window.clearTimeout(timer); timer = null; search(input.value);
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault(); if (!results.length) return;
      var item = activate((active + (ev.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
      if (item) item.scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter' && results[active]) {
      ev.preventDefault();
      var target = safeUrl(results[active].url);
      close();
      window.location.href = target;
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return;
    var k = ev.key.toLowerCase();
    if (k === 'escape' && !panel.hidden) { ev.preventDefault(); close(); }
    if ((ev.ctrlKey || ev.metaKey) && k === 'k') { ev.preventDefault(); panel.hidden ? open() : close(); }
    if (k === '/' && panel.hidden && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { ev.preventDefault(); open(); }
  });
  window.__openSearch = open;
  window.BlogSearch = {
    normalize: normalize, keywords: keywords, splitTopic: splitTopic,
    searchAll: function (query) {
      input.value = query;
      selectType('all');
      open();
    }
  };
})();
(function () {
  'use strict';
  var byId = {};
  var measured = {};          
  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }
  function watchRoutes() {
    if (window !== window.top || !document.querySelector('.route-wait')) return;
    var root = document.documentElement;
    var prefix = (root.dataset.root || '').replace(/\/$/, '') + '/';
    var pending;
    function end() {
      if (!pending) return;
      clearTimeout(pending.delay);
      clearTimeout(pending.timeout);
      root.classList.remove('route-leaving');
      pending = null;
    }
    function begin(url, event) {
      if (url.origin !== location.origin || !/^https?:$/.test(url.protocol) ||
          !url.pathname.startsWith(prefix) || url.pathname === location.pathname ||
          !/\/$|\.html?$/i.test(url.pathname)) return;
      end();
      var next = pending = {};
      var signal = event.signal;
      var cancel = function () { if (pending === next) end(); };
      if (signal) signal.addEventListener('abort', cancel, { once: true });
      next.delay = setTimeout(function () {
        if (event.defaultPrevented || (signal && signal.aborted)) return cancel();
        root.classList.add('route-leaving');
      }, 220);
      next.timeout = setTimeout(cancel, 30000);
    }
    if (window.navigation && window.navigation.addEventListener) {
      window.navigation.addEventListener('navigate', function (event) {
        if (event.hashChange || event.downloadRequest != null || event.destination.sameDocument ||
            event.navigationType === 'reload') return;
        begin(new URL(event.destination.url), event);
      });
    } else {
      window.addEventListener('click', function (event) {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
            event.shiftKey || event.altKey) return;
        var a = event.target.closest && event.target.closest('a[href]');
        if (!a || a.hasAttribute('download') || (a.target && a.target !== '_self')) return;
        try { begin(new URL(a.getAttribute('href'), document.baseURI), event); } catch (err) {}
      });
    }
    window.addEventListener('keydown', function (e) { if (e.key === 'Escape') end(); });
    window.addEventListener('pagehide', end);
    window.addEventListener('pageshow', function (e) { if (e.persisted) end(); });
  }
  watchRoutes();
  function wireShim(box) {
    var vid = box.querySelector('video');
    if (vid) { wireVideo(box, vid); return; }
    var img = box.querySelector('img');
    if (!img) { box.classList.add('is-ready'); return; }
    function done(failed) {
      box.classList.remove('is-armed');
      box.classList.add(failed ? 'is-failed' : 'is-ready');
      box.removeAttribute('aria-busy');
    }
    if (img.complete) {
      done(img.naturalWidth === 0);
      return;
    }
    box.classList.add('is-armed');
    box.setAttribute('aria-busy', 'true');
    img.addEventListener('load', function () { done(false); }, { once: true });
    img.addEventListener('error', function () { done(true); }, { once: true });
  }
  function wireVideo(box, vid) {
    function done(failed) {
      box.classList.remove('is-armed', 'is-ready', 'is-failed');
      box.classList.add(failed ? 'is-failed' : 'is-ready');
      box.removeAttribute('aria-busy');
    }
    vid.addEventListener('error', function () { done(true); }, { once: true });
    if (vid.error || vid.preload === 'none' || vid.readyState >= 1) {
      done(!!vid.error);
    } else {
      box.classList.add('is-armed');
      box.setAttribute('aria-busy', 'true');
      vid.addEventListener('loadedmetadata', function () { done(false); }, { once: true });
    }
    var btn = box.querySelector('.docvideo-play');
    if (btn) {
      btn.addEventListener('click', function () {
        vid.play().catch(function () {  });
      });
    }
    vid.addEventListener('play', function () { box.classList.add('is-playing'); });
    vid.addEventListener('pause', function () { box.classList.remove('is-playing'); });
    vid.addEventListener('ended', function () { box.classList.remove('is-playing'); });
  }
  function findBoot(id) {
    if (byId[id]) return byId[id];
    var el = document.querySelector('.boot[data-boot="' + id + '"]');
    if (el) byId[id] = el;
    return el;
  }
  function api(id) {
    return {
      label: function (text) {
        var el = findBoot(id);
        if (!el) return;
        var lab = el.querySelector('.boot-text');
        if (lab && lab.textContent !== text) lab.textContent = text;
      },
      progress: function (p) {
        var el = findBoot(id);
        if (!el) return;
        el.classList.add('is-measured');
        measured[id] = 1;
        var bar = el.querySelector('.boot-bar i');
        if (bar) bar.style.width = Math.max(0, Math.min(100, p)) + '%';
      },
      done: function () {
        var el = findBoot(id);
        if (!el || el.classList.contains('is-done')) return;
        el.classList.add('is-measured');
        var bar = el.querySelector('.boot-bar i');
        if (bar) bar.style.width = '100%';
        var cur = getComputedStyle(el).opacity;
        el.style.animation = 'none';
        el.style.opacity = cur;
        void el.offsetWidth;              
        el.style.opacity = '0';
        el.classList.add('is-done');
        window.setTimeout(function () { el.setAttribute('aria-hidden', 'true'); }, 520);
      },
      el: function () { return findBoot(id); }
    };
  }
  window.__boot = {
    label: function (id, text) { api(id).label(text); },
    progress: function (id, p) { api(id).progress(p); },
    done: function (id) { api(id).done(); },
    state: function (id) {
      var el = findBoot(id);
      if (!el) return null;
      var hint = el.querySelector('.boot-hint');
      return {
        id: id,
        done: el.classList.contains('is-done'),
        measured: !!measured[id],
        hintShown: !!hint && parseFloat(getComputedStyle(hint).opacity) > 0.5,
        label: (el.querySelector('.boot-text') || {}).textContent || '',
        hidden: el.getAttribute('aria-hidden') === 'true'
      };
    }
  };
  ready(function () {
    var shims = document.querySelectorAll('.media-shim');
    for (var i = 0; i < shims.length; i++) wireShim(shims[i]);
  });
  window.__loading = {
    mark: function (el, state) {
      if (!el) return;
      el.classList.remove('is-ready', 'is-failed');
      if (state) el.classList.add('is-' + state);
    },
    wire: function (root) {
      var list = (root || document).querySelectorAll('.media-shim:not(.is-ready):not(.is-failed)');
      for (var i = 0; i < list.length; i++) wireShim(list[i]);
    }
  };
})();
(function () {
  'use strict';
  var metaEl = document.getElementById('theme-meta');
  if (metaEl) {
    try {
      window.__THEMES__ = JSON.parse(metaEl.textContent || '{}');
    } catch (e) { window.__THEMES__ = {}; }
  } else {
    window.__THEMES__ = window.__THEMES__ || {};
  }
  var root = document.documentElement.getAttribute('data-root') || '';
  if (!document.documentElement.getAttribute('data-search-url')) {
    document.documentElement.setAttribute('data-search-url', root + '/search-index.json');
  }
  document.querySelectorAll('.prose a[href^="http"]').forEach(function (a) {
    if (a.hostname && a.hostname !== window.location.hostname) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    }
  });
  document.querySelectorAll('.mobile-toc a').forEach(function (a) {
    a.addEventListener('click', function () {
      a.closest('details').open = false;
    });
  });
  var hints = document.querySelectorAll('[data-hint], .hero-stats .stat');
  function dismissHint(item) {
    item.classList.remove('hint-open');
    item.classList.add('hint-dismissed');
  }
  hints.forEach(function (item) {
    function restore() { item.classList.remove('hint-dismissed'); }
    item.addEventListener('pointerenter', restore);
    item.addEventListener('focusin', restore);
    var trigger = item.querySelector('.stat-trigger');
    if (trigger) {
      trigger.addEventListener('blur', function () { item.classList.remove('hint-open'); });
      trigger.addEventListener('click', function () {
        if (item.classList.contains('hint-open')) return dismissHint(item);
        restore();
        trigger.focus({preventScroll:true});
        item.classList.add('hint-open');
      });
    } else item.addEventListener('click', function () { dismissHint(item); });
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    hints.forEach(function (item) {
      if (item.matches(':hover,:focus-within')) dismissHint(item);
    });
  });
  document.querySelectorAll('.code-pre').forEach(function (pre) {
    if (pre.scrollWidth > pre.clientWidth + 4) pre.classList.add('is-scrollable');
  });
  var AUTO_FOLD = 24;
  document.querySelectorAll('.code-block[data-lines]').forEach(function (box) {
    var lines = parseInt(box.getAttribute('data-lines'), 10) || 0;
    var more = box.querySelector('.code-more');
    var foldBtn = box.querySelector('.code-fold');
    var pre = box.querySelector('.code-pre');
    function measure() {
      if (!pre || !pre.style || box.closest('.deck.is-paged') || !pre.getClientRects().length) return;
      var was = box.classList.contains('is-folded');
      if (was) box.classList.remove('is-folded');
      var h = pre.scrollHeight;              
      if (was) box.classList.add('is-folded');
      if (h > 0 && pre.style.getPropertyValue('--code-h') !== h + 'px') {
        pre.style.setProperty('--code-h', h + 'px');
      }
    }
    var pendingMeasure = 0;
    function requestMeasure() {
      if (pendingMeasure || box.closest('.deck.is-paged')) return;
      pendingMeasure = requestAnimationFrame(function () { pendingMeasure = 0; measure(); });
    }
    measure();
    if (window.ResizeObserver) new ResizeObserver(requestMeasure).observe(pre);
    else window.addEventListener('resize', requestMeasure, { passive: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(requestMeasure);
    function apply(folded) {
      box.classList.toggle('is-folded', folded);
      if (more) {
        more.hidden = !folded;
        var lab = more.querySelector('[data-fold-more]');
        if (lab) lab.textContent = '展开全部 ' + lines + ' 行';
      }
      if (foldBtn) {
        foldBtn.setAttribute('aria-expanded', String(!folded));
        var t = foldBtn.querySelector('[data-fold-label]');
        if (t) t.textContent = folded ? '展开' : '收起';
      }
    }
    apply(lines > AUTO_FOLD);
    function toggle() {
      var folded = box.classList.contains('is-folded');
      if (!folded) measure();      // 收起前重量一次：这一量决定了收起动画从哪开始
      apply(!folded);
      if (folded) setTimeout(measure, 320);   // 展开之后补量一次（折叠期间内容可能被改过）
    }
    if (foldBtn) foldBtn.addEventListener('click', toggle);
    if (more) more.addEventListener('click', toggle);
  });
  var toc = document.querySelector('[data-toc]');
  if (toc) {
    var tocBtn = toc.querySelector('[data-toc-toggle]');
    var cur = toc.querySelector('[data-toc-current]');
    var TOC_KEY = 'luoyebai.toc.folded';
    var stored = null;
    try { stored = window.localStorage.getItem(TOC_KEY); } catch (e) {  }
    function setToc(folded, remember) {
      toc.classList.toggle('is-folded', folded);
      if (tocBtn) tocBtn.setAttribute('aria-expanded', String(!folded));
      if (remember) {
        try { window.localStorage.setItem(TOC_KEY, folded ? '1' : '0'); } catch (e) {  }
      }
    }
    setToc(stored === '1', false);
    if (tocBtn) {
      tocBtn.addEventListener('click', function () {
        setToc(!toc.classList.contains('is-folded'), true);
      });
    }
    document.querySelectorAll('.toc, .mobile-toc').forEach(function (box) {
      box.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-toc-node]');
        if (!btn) return;
        ev.preventDefault();
        var li = btn.closest('.toc-item');
        if (!li) return;
        var collapsed = li.classList.toggle('is-collapsed');
        btn.setAttribute('aria-expanded', String(!collapsed));
        btn.setAttribute('aria-label', collapsed ? '展开这一节' : '折叠这一节');
        markCurrent(toc.querySelector('a.is-active'));
      });
    });
    var litNode = null;          // 当前点亮的那个箭头
    var markCurrent = function (a) {
      if (!a) return;
      var t = a.textContent.trim();
      if (cur && cur.textContent !== t) cur.textContent = t;
      var hit = null, li = a.closest('.toc-item');
      while (li && !hit) {
        if (li.classList.contains('has-kids') && li.classList.contains('is-collapsed')) {
          hit = li.querySelector(':scope > .toc-row > .toc-node');
        }
        li = li.parentElement ? li.parentElement.closest('.toc-item') : null;
      }
      if (litNode === hit) return;
      if (litNode) litNode.classList.remove('is-active-branch');
      litNode = hit;
      if (litNode) litNode.classList.add('is-active-branch');
    };
    markCurrent(toc.querySelector('a.is-active'));
    if (window.MutationObserver) {
      new MutationObserver(function () {
        markCurrent(toc.querySelector('a.is-active'));
      }).observe(toc, { subtree: true, attributes: true, attributeFilter: ['class'] });
    }
  }
  (function () {
    var list = [].slice.call(document.querySelectorAll('.prose img'));
    if (!list.length) return;
    list.forEach(function (img) {
      img.classList.add('is-zoomable');
      if (!img.hasAttribute('loading')) img.setAttribute('loading', 'lazy');
    });
    var box = null, pic = null, cap = null, prevBtn = null, nextBtn = null;
    var count = null, opener = null, index = 0;
    var layers = null, top = 0, seq = 0;
    function build() {
      box = document.createElement('div');
      box.className = 'lightbox';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', '查看大图');
      box.innerHTML =
        '<button class="lightbox-close" type="button" aria-label="关闭（Esc）">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" ' +
        'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>' +
        '<button class="lightbox-nav is-prev" type="button" data-lb-prev aria-label="上一张（←）">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" ' +
        'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '</button>' +
        '<figure class="lightbox-figure"><span class="lightbox-stage">' +
        '<img alt=""><img alt="" aria-hidden="true"></span>' +
        '<figcaption></figcaption></figure>' +
        '<button class="lightbox-nav is-next" type="button" data-lb-next aria-label="下一张（→）">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" ' +
        'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '</button>' +
        '<span class="lightbox-count" aria-live="polite"></span>';
      layers = [].slice.call(box.querySelectorAll('.lightbox-stage img'));
      pic = layers[0];
      cap = box.querySelector('figcaption');
      prevBtn = box.querySelector('[data-lb-prev]');
      nextBtn = box.querySelector('[data-lb-next]');
      count = box.querySelector('.lightbox-count');
      if (list.length < 2) {                       // 只有一张图就不摆上一张/下一张
        prevBtn.hidden = true;
        nextBtn.hidden = true;
        count.hidden = true;
      }
      box.addEventListener('click', function (e) {
        if (e.target === cap) return;
        if (e.target.tagName === 'IMG' && e.target.closest('.lightbox-stage')) return;
        if (e.target.closest && e.target.closest('.lightbox-close, .lightbox-nav, .lightbox-count')) return;
        close();
      });
      box.querySelector('.lightbox-close').addEventListener('click', close);
      prevBtn.addEventListener('click', function () { step(-1); });
      nextBtn.addEventListener('click', function () { step(1); });
      document.body.appendChild(box);
    }
    function show(i, instant) {
      index = i;
      var img = list[i];
      opener = img;                                 // 关掉时焦点回到**当前**这张
      var text = (img.alt || '').trim();
      var useful = text && !/\.(png|jpe?g|webp|gif|svg)$/i.test(text);
      cap.textContent = useful ? text : '';
      cap.hidden = !useful;
      if (count) count.textContent = (i + 1) + ' / ' + list.length;
      prevBtn.disabled = (i === 0);
      nextBtn.disabled = (i === list.length - 1);
      var under = layers[top], over = layers[1 - top];
      var mine = ++seq;
      var reveal = function () {
        if (mine !== seq) return;                   // 连点的时候，旧的这一轮作废
        over.classList.add('is-in');
        under.classList.remove('is-in');
        over.setAttribute('aria-hidden', 'false');
        under.setAttribute('aria-hidden', 'true');
        top = 1 - top;
      };
      over.classList.remove('is-in');
      over.alt = useful ? text : '';
      if (instant) over.style.transition = 'none';
      over.src = img.currentSrc || img.src;
      if (over.decode) over.decode().then(reveal, reveal);
      else over.onload = reveal;
      if (instant) {
        window.requestAnimationFrame(function () { over.style.transition = ''; });
      }
      [i - 1, i + 1].forEach(function (n) {
        if (n < 0 || n >= list.length) return;
        var pre = new Image();
        pre.src = list[n].currentSrc || list[n].src;
      });
    }
    function step(delta) {
      var next = index + delta;
      if (next < 0 || next >= list.length) return;
      show(next);
    }
    function open(img) {
      if (!box) build();
      var i = list.indexOf(img);
      show(i < 0 ? 0 : i, true);   // 打开时直接到位，别从空白淡进来
      box.classList.add('is-open');
      document.documentElement.classList.add('has-lightbox');
      var btn = box.querySelector('.lightbox-close');
      if (btn) btn.focus();
    }
    function close() {
      if (!box || !box.classList.contains('is-open')) return;
      box.classList.remove('is-open');
      document.documentElement.classList.remove('has-lightbox');
      seq++;
      layers.forEach(function (l) {
        l.removeAttribute('src');
        l.classList.remove('is-in');
      });
      top = 0;
      if (opener && opener.focus) opener.focus();
      opener = null;
    }
    document.addEventListener('click', function (e) {
      var img = e.target.closest && e.target.closest('.prose img.is-zoomable');
      if (!img) return;
      if (img.closest('a')) return;
      e.preventDefault();
      open(img);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { close(); return; }
      if (!box || !box.classList.contains('is-open')) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    });
    window.__lightbox = {
      open: open, close: close, next: function () { step(1); },
      prev: function () { step(-1); },
      index: function () { return index; }, total: list.length,
      isOpen: function () { return !!box && box.classList.contains('is-open'); }
    };
  })();
  document.querySelectorAll('.heading-anchor').forEach(function (a) {
    a.addEventListener('click', function (ev) {
      var id = decodeURIComponent(a.getAttribute('href').slice(1));
      var t = document.getElementById(id);
      if (!t) return;
      ev.preventDefault();
      var smooth = document.documentElement.getAttribute('data-motion') !== 'off' &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      t.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
      history.replaceState(null, '', '#' + id);
    });
  });
})();
(() => {
  if (!document.querySelector('.card-link, [data-reading-recent]') || !window.HTMLDialogElement) return;
  const sheet = document.createElement('dialog');
  sheet.className = 'ui-dialog card-actions';
  sheet.setAttribute('aria-label','卡片操作');
  const icon = path => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  sheet.innerHTML = '<div class="card-preview-meta"></div><section hidden><h2 id="card-preview-title"></h2><p></p><div class="card-excerpt"></div></section>' +
    '<nav aria-label="快捷操作">' +
    '<button type="button" data-reading-action="complete" hidden>'+icon('M20 6 9 17l-5-5')+'标为已读</button>' +
    '<button type="button" data-reading-action="dismiss" hidden>'+icon('M5 12h14M3 6h18M3 18h18')+'从续读移除</button>' +
    '<button type="button" data-preview>'+icon('M2 12Q12 -5 22 12Q12 29 2 12ZM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0')+'快速预览</button>' +
    '<a data-open>'+icon('M4 12h16m-7-7 7 7-7 7')+'<span>打开全文</span></a>' +
    '<a data-tab target="_blank" rel="noopener" aria-label="在新标签页打开" title="在新标签页打开">'+icon('M14 4h6v6m0-6L10 14m9 0v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4')+'<span>在新标签页打开</span></a>' +
    '<button type="button" data-copy>'+icon('M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2')+'复制链接</button>' +
    '<button type="button" data-close aria-label="关闭">'+icon('M6 6l12 12M6 18 18 6')+'<span>关闭</span></button></nav>' +
    '<span role="status"></span>';
  const get = s => sheet.querySelector(s);
  const status = get('[role=status]');
  let owner, point, request, copyAttempt = 0;
  document.body.append(sheet);
  document.documentElement.classList.add('has-card-actions');
  function resetCopy() {
    copyAttempt++;
    get('input')?.remove();
    status.textContent = '';
  }
  function keepVisible() {
    if (!sheet.open) return;
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft || 0) + 12;
    const top = (viewport?.offsetTop || 0) + 12;
    const width = (viewport?.width || innerWidth) - 24;
    const height = (viewport?.height || innerHeight) - 24;
    const style = sheet.style;
    style.maxWidth = width + 'px';
    style.maxHeight = height + 'px';
    if (sheet.classList.contains('is-preview')) {
      style.left = left + width / 2 + 'px';
      style.top = top + height / 2 + 'px';
      return;
    }
    const box = point || owner.getBoundingClientRect();
    const above = box.top - top - 8;
    const below = top + height - box.bottom - 8;
    const up = below < sheet.offsetHeight && above > below;
    const space = up ? above : below;
    if (space >= 112 && space < sheet.offsetHeight) style.maxHeight = space + 'px';
    const x = point ? box.right : box.right - sheet.offsetWidth;
    const y = up ? box.top - 8 - sheet.offsetHeight : box.bottom + 8;
    style.left = Math.max(left, Math.min(left + width - sheet.offsetWidth, x)) + 'px';
    style.top = Math.max(top, Math.min(top + height - sheet.offsetHeight, y)) + 'px';
  }
  window.addEventListener('resize', keepVisible);
  window.addEventListener('scroll', keepVisible, {passive:true});
  window.visualViewport?.addEventListener('resize', keepVisible);
  window.visualViewport?.addEventListener('scroll', keepVisible);
  function open(card, position) {
    const recent = card.matches('.recent-item');
    const link = card.querySelector(recent ? '.reading-recent-link' : '.card-link');
    if (!link || link.origin !== location.origin || sheet.open) return;
    owner = card.querySelector('.card-options');
    owner.setAttribute('aria-expanded','true');
    point = position && {top:position.clientY, bottom:position.clientY, right:position.clientX};
    get('[data-open]').href = get('[data-tab]').href = recent ? link.pathname : link.href;
    get('[data-open] span').textContent = recent ? '从头打开' : '打开全文';
    get('h2').textContent = card.querySelector(recent ? 'strong' : '.card-title').textContent;
    const summary = card.querySelector('.card-summary');
    get('p').textContent = summary?.dataset.previewSummary || summary?.textContent || '';
    get('.card-preview-meta').textContent = [
      card.querySelector('time')?.textContent,
      card.dataset.minutes && card.dataset.minutes + ' 分钟阅读'
    ].filter(Boolean).join('  ·  ');
    resetCopy();
    get('section').hidden = true;
    get('[data-preview]').hidden = recent;
    sheet.querySelectorAll('[data-reading-action]').forEach(button => { button.hidden = !recent; });
    get('.card-excerpt').textContent = '';
    sheet.classList.remove('is-preview');
    sheet.removeAttribute('aria-labelledby');
    sheet.showModal();
    keepVisible();
    sheet.scrollTop = 0;
    get('nav > :not([hidden])').focus({preventScroll:true});
  }
  document.addEventListener('click',e => {
    const button = e.target.closest('.card-options');
    if (button) open(button.closest('.card, .recent-item'));
  });
  document.addEventListener('contextmenu',e => {
    const link = e.target.closest('.card > .card-link');
    if (!link || e.shiftKey || e.defaultPrevented || e.pointerType === 'touch') return;
    e.preventDefault();
    open(link.closest('.card'),e);
  });
  sheet.onclose = () => {
    request?.abort();
    resetCopy();
    owner.setAttribute('aria-expanded','false');
    owner.focus({preventScroll:true});
  };
  sheet.onkeydown = e => {
    if (!['ArrowUp','ArrowDown','Home','End'].includes(e.key) || !e.target.closest('nav')) return;
    const items = [...sheet.querySelectorAll('nav > :not([hidden])')];
    const index = items.indexOf(document.activeElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
      (index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next].focus();
    e.preventDefault();
  };
  sheet.onclick = e => {
    const rect = sheet.getBoundingClientRect();
    if (e.target === sheet && (e.clientX<rect.left || e.clientX>rect.right ||
        e.clientY<rect.top || e.clientY>rect.bottom)) sheet.close();
  };
  get('[data-close]').onclick = () => sheet.close();
  sheet.querySelectorAll('[data-reading-action]').forEach(button => {
    button.onclick = () => {
      sheet.close();
      owner.dispatchEvent(new CustomEvent('reading:action', {bubbles:true, detail:button.dataset.readingAction}));
    };
  });
  get('[data-open]').onclick = () => sheet.close();
  get('[data-tab]').onclick = () => sheet.close();
  get('[data-copy]').onclick = async () => {
    const url = get('[data-open]').href;
    resetCopy();
    const attempt = copyAttempt;
    try {
      await navigator.clipboard.writeText(url);
      if (!sheet.open || attempt !== copyAttempt) return;
      status.textContent = '已复制链接';
      keepVisible();
      sheet.scrollTop = sheet.scrollHeight;
    } catch {
      if (!sheet.open || attempt !== copyAttempt) return;
      status.textContent = '请手动复制下方链接';
      const field = document.createElement('input');
      field.readOnly = true;
      field.setAttribute('aria-label','手动复制链接');
      field.value = url;
      sheet.append(field);
      keepVisible();
      field.focus({preventScroll:true});
      field.select();
      sheet.scrollTop = sheet.scrollHeight;
    }
  };
  get('[data-preview]').onclick = async () => {
    resetCopy();
    sheet.classList.add('is-preview');
    get('[data-preview]').hidden = true;
    get('section').hidden = false;
    get('section').scrollTop = 0;
    sheet.setAttribute('aria-labelledby','card-preview-title');
    keepVisible();
    sheet.scrollTop = 0;
    get('[data-open]').focus({preventScroll:true});
    const {signal} = request = new AbortController();
    try {
      const response = await fetch(get('[data-open]').href, {signal});
      if (!response.ok) return;
      const html = await response.text();
      if (signal.aborted) return;
      const parsed = document.createElement('template');
      parsed.innerHTML = html;
      const lines = [...parsed.content.querySelectorAll('.prose > p')].filter(p =>
        !p.hidden && !p.querySelector('img,video,iframe,script,style,[data-tex]') && p.textContent.trim().length > 18);
      for (const p of lines.slice(0,2)) {
        const excerpt = document.createElement('p');
        excerpt.textContent = p.textContent.trim();
        get('.card-excerpt').append(excerpt);
      }
    } catch {  }
  };
})();
(() => {
  if (window.top !== window || !window.isSecureContext || !('serviceWorker' in navigator) ||
      !document.querySelector('link[rel="manifest"]')) return;
  const root = (document.documentElement.dataset.root || '') + '/';
  const initial = !navigator.serviceWorker.controller;
  const boot = async () => {
    try {
      await navigator.serviceWorker.register(root+'sw.js', {scope:root,updateViaCache:'none'});
      if (initial) {
        const reg = await navigator.serviceWorker.ready;
        const files = performance.getEntriesByType('resource').map(r => r.name)
          .filter(url => url.startsWith(location.origin+root+'assets/'));
        reg.active?.postMessage({type:'prime-reader',files});
      }
    } catch {  }
  };
  if (document.readyState === 'complete') boot();
  else window.addEventListener('load',boot,{once:true});
})();