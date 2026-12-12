/* Independent, content-only previews for visual editor blocks. */
(function (root) {
  'use strict';
  var instances = new WeakMap(), serial = 0;

  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function json(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  }
  function baseURL() { return root.location.origin + '/'; }
  function safeURL(value, base) {
    if (typeof value !== 'string' || !value) return '';
    try {
      var url = new URL(value, base);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch (_) { return ''; }
  }
  function localAsset(value, type) {
    var href = safeURL(value, baseURL());
    if (!href) return '';
    var url = new URL(href);
    if (url.origin !== root.location.origin) return '';
    var allowed = type === 'script'
      ? /^\/preview-assets\/(?:runtime\/(?:site|demo|math|mujoco-embed|lab-embed|learning)\.js|vendor\/katex\/katex\.min\.js)$/
      : /^\/preview-assets\/(?:(?:themes|site|docs|discovery|links)\.css|vendor\/katex\/katex\.min\.css)$/;
    return allowed.test(url.pathname) ? href : '';
  }
  function assetList(values, type) {
    return (Array.isArray(values) ? values : []).map(function (url) { return localAsset(url, type); })
      .filter(function (url, index, items) { return url && items.indexOf(url) === index; });
  }
  function newToken() {
    var random = '';
    if (root.crypto && root.crypto.getRandomValues) {
      var numbers = new Uint32Array(4);
      root.crypto.getRandomValues(numbers);
      random = Array.from(numbers, function (n) { return n.toString(16); }).join('-');
    }
    return 'block-' + (++serial) + '-' + (random || Date.now().toString(36));
  }

  // Serialized into each opaque frame. The template stays inert until active
  // markup is removed; author HTML cannot install code in this control frame.
  function frameRuntime(config) {
    var disposed = false, resizeObserver = null, mutationObserver = null;
    var timer = 0, animation = 0, lastHeight = -1;
    var content = document.getElementById('block-content');
    window.PREVIEW_CONFIG = { token: config.token, siteBase: config.siteBase, assetBase: config.assetBase };
    function send(type, extra) {
      if (!disposed) parent.postMessage(Object.assign({ type: type, token: config.token }, extra || {}), '*');
    }
    function sanitize(html) {
      var template = document.createElement('template');
      template.innerHTML = html;
      Array.from(template.content.querySelectorAll('*')).forEach(function (el) {
        var tag = el.localName.toLowerCase();
        if (/^(?:iframe|object|embed|base|meta|link|template|foreignobject|animate|animatemotion|animatetransform|set)$/.test(tag)) {
          el.remove(); return;
        }
        if (tag === 'script') {
          if (el.getAttribute('type') !== 'application/json' || !el.hasAttribute('data-demo-src')) {
            el.remove(); return;
          }
          // This is inert data used only after clicking the trusted Run button.
          Array.from(el.attributes).forEach(function (attr) {
            if (attr.name !== 'type' && attr.name !== 'data-demo-src') el.removeAttribute(attr.name);
          });
          return;
        }
        Array.from(el.attributes).forEach(function (attr) {
          var name = attr.name.toLowerCase(), value = attr.value.trim();
          if (/^on/.test(name) || /^(?:srcdoc|action|formaction|autofocus|autoplay|is)$/.test(name)) {
            el.removeAttribute(attr.name); return;
          }
          if (/^(?:href|xlink:href|src|poster|background)$/.test(name)) {
            var compact = value.replace(/[\u0000-\u0020\u007f]/g, '');
            if (compact && !/^(?:https?:|#|\/|\.\.?\/)/i.test(compact) && /^[^/]*:/.test(compact) &&
                !(tag === 'img' && name === 'src' && /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i.test(compact))) {
              el.removeAttribute(attr.name);
            }
          }
        });
      });
      return template.content;
    }
    content.appendChild(sanitize(config.html));
    // All fragments are visible while editing, independent of lecture steps.
    content.querySelectorAll('.deck-fragment').forEach(function (fragment) {
      fragment.hidden = false;
      fragment.classList.remove('is-pending');
      fragment.removeAttribute('aria-hidden');
      fragment.removeAttribute('inert');
    });
    function measure() {
      animation = 0;
      if (disposed) return;
      // Measure the content, never the viewport-sized html.scrollHeight: the
      // latter produces a feedback loop when setting the enclosing frame height.
      var height = Math.max(24, Math.ceil(content.getBoundingClientRect().height));
      if (height !== lastHeight) { lastHeight = height; send('blog-block-size', { height: height }); }
    }
    function queueMeasure() {
      if (!disposed && !animation) animation = requestAnimationFrame(measure);
    }
    function click(event) {
      var target = event.target && event.target.closest ? event.target : null;
      var link = target && target.closest('a[href]');
      if (!link) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      var href = link.getAttribute('href') || '';
      if (href.charAt(0) === '#') return;
      send('blog-block-link', { href: href });
    }
    function auxclick(event) { if (event.button === 1) click(event); }
    function submit(event) { event.preventDefault(); }
    function dispose() {
      if (disposed) return;
      disposed = true;
      if (resizeObserver) resizeObserver.disconnect();
      if (mutationObserver) mutationObserver.disconnect();
      if (timer) clearInterval(timer);
      if (animation) cancelAnimationFrame(animation);
      document.removeEventListener('click', click, true);
      document.removeEventListener('auxclick', auxclick, true);
      document.removeEventListener('submit', submit, true);
      document.removeEventListener('load', queueMeasure, true);
      document.removeEventListener('error', queueMeasure, true);
      window.removeEventListener('resize', queueMeasure);
      window.removeEventListener('message', receive);
      window.removeEventListener('pagehide', dispose);
      content.querySelectorAll('.demo').forEach(function (panel) { if (panel.__demoReset) panel.__demoReset(); });
      content.querySelectorAll('[data-mujoco-unload], [data-lab-unload]').forEach(function (button) { if (!button.hidden) button.click(); });
    }
    function receive(event) {
      var message = event.data;
      if (event.source === parent && message && message.token === config.token && message.type === 'blog-block-dispose') dispose();
    }
    document.addEventListener('click', click, true);
    document.addEventListener('auxclick', auxclick, true);
    document.addEventListener('submit', submit, true);
    document.addEventListener('load', queueMeasure, true);
    document.addEventListener('error', queueMeasure, true);
    window.addEventListener('resize', queueMeasure, { passive: true });
    window.addEventListener('message', receive);
    window.addEventListener('pagehide', dispose, { once: true });
    if (window.ResizeObserver) { resizeObserver = new ResizeObserver(queueMeasure); resizeObserver.observe(content); }
    else timer = setInterval(queueMeasure, 500);
    if (window.MutationObserver) { mutationObserver = new MutationObserver(queueMeasure); mutationObserver.observe(content, { childList: true, subtree: true, attributes: true }); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueMeasure, function () {});
    queueMeasure();
    // Load only server-owned assets, in order. demo.js and mujoco-embed.js both
    // install click handlers without running code or loading physics engines.
    config.scripts.reduce(function (previous, url) {
      return previous.then(function () {
        if (disposed) return;
        return new Promise(function (resolve) {
          var script = document.createElement('script');
          script.src = url;
          script.onload = script.onerror = resolve;
          document.head.appendChild(script);
        });
      });
    }, Promise.resolve()).then(function () { queueMeasure(); send('blog-block-ready'); });
  }

  function documentMarkup(response, token) {
    var assets = response.previewAssets || {}, base = baseURL();
    var styles = assetList(assets.styles, 'style');
    var scripts = [];
    if (assets.mathStyle || (assets.mathScripts || []).length) {
      // Always use the checked-in KaTeX assets, even if site metadata names a CDN.
      styles.push(base + 'preview-assets/vendor/katex/katex.min.css');
      scripts.push(base + 'preview-assets/vendor/katex/katex.min.js');
    }
    scripts = scripts.concat(assetList(assets.scripts, 'script'));
    var body = response.deck ? (response.sprite || '') + '<div class="deck is-scroll">' +
      (Array.isArray(response.slides) ? response.slides : []).map(function (slide) {
        return '<section class="slide is-current"><div class="slide-inner">' + (slide.html || '') + '</div></section>';
      }).join('') + '</div>' : '<div class="prose">' + (response.html || '') + '</div>';
    var theme = response.previewTheme || {}, attributes = '';
    var colorMode = theme.mode === 'light' ? 'light' : 'dark';
    var defaults = { theme: 'dusk', mode: 'dark', font: 'serif', width: 'normal', bg: 'off', motion: 'off', cursor: 'off' };
    Object.keys(defaults).forEach(function (name) { attributes += ' data-' + name + '="' + escapeHTML(theme[name] || defaults[name]) + '"'; });
    var config = { token: token, html: body, scripts: scripts, assetBase: base,
      siteBase: safeURL(assets.siteBase, base) || base };
    return '<!doctype html><html lang="zh-CN"' + attributes + ' data-glass="med" data-root="' + escapeHTML(base.replace(/\/$/, '')) + '">' +
      '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="' + colorMode + '"><base href="' + escapeHTML(base) + '">' +
      '<title>内容块预览</title>' + styles.map(function (url) { return '<link rel="stylesheet" href="' + escapeHTML(url) + '">'; }).join('') +
      // An opaque iframe can paint a white canvas even with transparent html
      // and body. Give it the actual blog background, paired with its text color.
      '<style>html{color-scheme:' + colorMode + '}html,body{margin:0!important;padding:0!important;min-width:0!important;min-height:0!important;height:auto!important;' +
      'background:var(--bg,' + (colorMode === 'light' ? '#f6f4f0' : '#14161d') + ')!important;color:var(--text,' + (colorMode === 'light' ? '#252525' : '#e8e8ef') + ')}' +
      'body{overflow-x:hidden}#block-content{display:flow-root;min-height:0;padding:2px 0}' +
      '#block-content [hidden]{display:none!important}#block-content .prose{max-width:none}' +
      '#block-content .deck,#block-content .slide,#block-content .slide-inner{width:100%;max-width:none;min-height:0;height:auto;margin:0;padding:0;overflow:visible}' +
      '#block-content .slide{display:block;border:0;box-shadow:none;background:transparent;border-radius:0}' +
      '#block-content .slide+.slide{margin-top:16px}#block-content .deck-fragment{opacity:1;visibility:visible}</style></head>' +
      '<body><div id="block-content"></div><script>(' + frameRuntime.toString() + ')(' + json(config) + ');</script></body></html>';
  }

  function clear(container) {
    var state = instances.get(container);
    if (state) state.cleanup();
  }
  function render(container, raw, kind) {
    if (!container) return Promise.resolve(function () {});
    clear(container);
    var state = { token: newToken(), frame: null, disposed: false,
      controller: root.AbortController ? new root.AbortController() : null };
    function receive(event) {
      var message = event.data, frame = state.frame;
      if (state.disposed || !frame || event.source !== frame.contentWindow || !message || message.token !== state.token) return;
      if (message.type === 'blog-block-size' && typeof message.height === 'number' && Number.isFinite(message.height)) {
        frame.style.height = Math.max(24, Math.min(20000, Math.ceil(message.height))) + 'px';
      } else if (message.type === 'blog-block-link') {
        var href = safeURL(message.href, state.siteBase);
        if (href) root.open(href, '_blank', 'noopener,noreferrer');
      }
    }
    state.cleanup = function () {
      if (state.disposed) return;
      state.disposed = true;
      if (state.controller) state.controller.abort();
      root.removeEventListener('message', receive);
      if (state.frame) {
        if (state.frame.contentWindow) state.frame.contentWindow.postMessage({ type: 'blog-block-dispose', token: state.token }, '*');
        state.frame.remove();
      }
      if (instances.get(container) === state) instances.delete(container);
    };
    instances.set(container, state);
    container.textContent = '正在渲染…';
    var options = { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: String(raw == null ? '' : raw), kind: kind || 'post', front: {} }) };
    if (state.controller) options.signal = state.controller.signal;
    return root.fetch('/api/preview', options).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    }).then(function (response) {
      if (state.disposed || instances.get(container) !== state) return state.cleanup;
      if (!response || response.ok === false) throw new Error((response || {}).error || '预览失败');
      state.siteBase = safeURL((response.previewAssets || {}).siteBase, baseURL()) || baseURL();
      var frame = root.document.createElement('iframe');
      frame.className = 'blog-block-preview-frame';
      frame.title = '内容块实时预览';
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.style.cssText = 'display:block;width:100%;height:80px;min-height:24px;border:0;background:transparent;';
      frame.style.colorScheme = (response.previewTheme || {}).mode === 'light' ? 'light' : 'dark';
      state.frame = frame;
      root.addEventListener('message', receive);
      frame.srcdoc = documentMarkup(response, state.token);
      container.textContent = '';
      container.appendChild(frame);
      return state.cleanup;
    }).catch(function (error) {
      if (!state.disposed && instances.get(container) === state) {
        container.textContent = '此块暂时无法预览，可继续编辑源码。';
        container.setAttribute('title', String(error.message || error));
      }
      return state.cleanup;
    });
  }

  var api = { render: render, clear: clear };
  root.BlogBlockPreview = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
