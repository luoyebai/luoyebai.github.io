/* Block preview lifecycle/boundary tests. Never reads or writes real content. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../theme/admin/block-preview.js'), 'utf8');

function harness() {
  const listeners = new Set(), opened = [], requests = [], sent = [];
  const browser = {
    location: { origin: 'http://127.0.0.1:4200' }, AbortController,
    document: {
      createElement(tag) {
        assert.equal(tag, 'iframe');
        return { style: {}, attributes: {}, contentWindow: { postMessage: data => sent.push(data) },
          setAttribute(name, value) { this.attributes[name] = value; },
          remove() { if (this.parentNode) this.parentNode.frame = null; this.parentNode = null; }
        };
      }
    },
    fetch(url, options) {
      return new Promise((resolve, reject) => requests.push({ url, options, resolve, reject }));
    },
    addEventListener(name, listener) { assert.equal(name, 'message'); listeners.add(listener); },
    removeEventListener(name, listener) { assert.equal(name, 'message'); listeners.delete(listener); },
    open(...args) { opened.push(args); }
  };
  vm.runInNewContext(source, { window: browser, URL, Uint32Array, console });
  return { api: browser.BlogBlockPreview, listeners, opened, requests, sent,
    message(frame, data) { for (const listener of listeners) listener({ source: frame.contentWindow, data }); }
  };
}
function container() {
  return { textContent: '', attributes: {}, appendChild(frame) { this.frame = frame; frame.parentNode = this; },
    setAttribute(name, value) { this.attributes[name] = value; } };
}
function reply(request, value) { request.resolve({ ok: true, json: () => Promise.resolve(value) }); }
function frameConfig(frame) {
  return JSON.parse(frame.srcdoc.match(/\}\)\((\{"token":.*\})\);<\/script>/s)[1]);
}
const response = {
  ok: true, html: '<p>Example</p>', front: { title: 'SHOULD NOT SHOW', cover: '/assets/cover.png' },
  previewAssets: { styles: ['/preview-assets/site.css', '/preview-assets/themes.css'],
    mathStyle: 'https://cdn.invalid/katex.css', mathScripts: ['https://cdn.invalid/katex.js'],
    scripts: ['/preview-assets/runtime/site.js', '/preview-assets/runtime/math.js', '/preview-assets/runtime/demo.js', '/preview-assets/runtime/mujoco-embed.js'],
    siteBase: 'http://127.0.0.1:4201/' },
  previewTheme: { theme: 'bocchi', mode: 'light', font: 'sans' }
};
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('ok - ' + name); }

(async function () {
  await test('content-only frame uses an opaque sandbox and fixed local assets', async () => {
    const h = harness(), c = container();
    const pending = h.api.render(c, '$$x^2$$', 'project');
    assert.equal(h.requests[0].url, '/api/preview');
    assert.deepEqual(JSON.parse(h.requests[0].options.body), { body: '$$x^2$$', kind: 'project', front: {} });
    reply(h.requests[0], { ...response, previewAssets: { ...response.previewAssets,
      styles: [...response.previewAssets.styles, 'https://evil.invalid/a.css'],
      scripts: [...response.previewAssets.scripts, 'https://evil.invalid/a.js', '/assets/uploads/evil.js', '/preview-assets/runtime/../../admin/admin.js']
    } });
    await pending;
    const frame = c.frame, cfg = frameConfig(frame);
    assert.equal(frame.attributes.sandbox, 'allow-scripts');
    assert.equal(frame.attributes.referrerpolicy, 'no-referrer');
    assert.ok(frame.srcdoc.includes('data-theme="bocchi"'));
    assert.equal(frame.style.colorScheme, 'light');
    assert.ok(frame.srcdoc.includes('<meta name="color-scheme" content="light">'));
    assert.ok(frame.srcdoc.includes('background:var(--bg,#f6f4f0)!important;color:var(--text,#252525)'));
    assert.ok(frame.srcdoc.includes('/preview-assets/vendor/katex/katex.min.css'));
    assert.equal(cfg.scripts[0], 'http://127.0.0.1:4200/preview-assets/vendor/katex/katex.min.js');
    assert.ok(!frame.srcdoc.includes('https://cdn.invalid'));
    assert.ok(!frame.srcdoc.includes('evil.invalid'));
    assert.ok(!frame.srcdoc.includes('uploads/evil.js'));
    assert.ok(!frame.srcdoc.includes('admin/admin.js'));
    assert.ok(!frame.srcdoc.includes('SHOULD NOT SHOW'));
    assert.ok(!frame.srcdoc.includes('/assets/cover.png'));
    assert.equal(cfg.html, '<div class="prose"><p>Example</p></div>');
  });

  await test('dark content paints a solid theme canvas instead of a transparent white iframe', async () => {
    const h = harness(), c = container(), pending = h.api.render(c, '$$x$$', 'post');
    reply(h.requests[0], { ...response, previewTheme: { theme: 'dusk', mode: 'dark' } });
    await pending;
    assert.equal(c.frame.style.colorScheme, 'dark');
    assert.ok(c.frame.srcdoc.includes('<meta name="color-scheme" content="dark">'));
    assert.ok(c.frame.srcdoc.includes('html{color-scheme:dark}'));
    assert.ok(c.frame.srcdoc.includes('background:var(--bg,#14161d)!important;color:var(--text,#e8e8ef)'));
  });

  await test('all document slide contents and figure sprites appear without a hero', async () => {
    const h = harness(), c = container(), pending = h.api.render(c, 'a', 'doc');
    reply(h.requests[0], { ...response, deck: true, sprite: '<svg id="figure-sprite"></svg>',
      slides: [{ html: '<figure>A</figure>' }, { html: '<p>B</p><div class="deck-fragment">C</div>' }] });
    await pending;
    const html = frameConfig(c.frame).html;
    assert.ok(html.includes('figure-sprite'));
    assert.ok(html.includes('<figure>A</figure>'));
    assert.ok(html.includes('<p>B</p>'));
    assert.ok(html.includes('deck-fragment'));
    assert.equal((html.match(/class="slide is-current"/g) || []).length, 2);
    assert.ok(!html.includes('phero'));
  });

  await test('multiple instances require both their own token and their own window', async () => {
    const h = harness(), a = container(), b = container();
    const pa = h.api.render(a, 'a', 'post'), pb = h.api.render(b, 'b', 'post');
    reply(h.requests[0], response); reply(h.requests[1], response);
    await Promise.all([pa, pb]);
    const ta = frameConfig(a.frame).token, tb = frameConfig(b.frame).token;
    assert.notEqual(ta, tb);
    assert.equal(h.listeners.size, 2);
    h.message(a.frame, { type: 'blog-block-size', token: tb, height: 900 });
    assert.equal(a.frame.style.height, undefined);
    assert.equal(b.frame.style.height, undefined);
    h.message(a.frame, { type: 'blog-block-size', token: ta, height: 201.2 });
    h.message(b.frame, { type: 'blog-block-size', token: tb, height: 502 });
    assert.equal(a.frame.style.height, '202px');
    assert.equal(b.frame.style.height, '502px');
    h.message(a.frame, { type: 'blog-block-size', token: ta, height: Infinity });
    assert.equal(a.frame.style.height, '202px');
    h.message(a.frame, { type: 'blog-block-size', token: ta, height: 1e9 });
    assert.equal(a.frame.style.height, '20000px');
    h.message(b.frame, { type: 'blog-block-link', token: tb, href: '/about/' });
    h.message(b.frame, { type: 'blog-block-link', token: tb, href: 'javascript:alert(1)' });
    h.message(b.frame, { type: 'blog-block-link', token: tb, href: 'file:///secret' });
    h.message(b.frame, { type: 'blog-block-link', token: tb, href: 'https://user:pass@host/' });
    assert.deepEqual(h.opened, [['http://127.0.0.1:4201/about/', '_blank', 'noopener,noreferrer']]);
  });

  await test('late replaced replies and old cleanup functions cannot replace or destroy the current frame', async () => {
    const h = harness(), c = container();
    const old = h.api.render(c, 'old', 'post');
    const current = h.api.render(c, 'new', 'post');
    assert.equal(h.requests[0].options.signal.aborted, true);
    reply(h.requests[1], { ...response, html: '<p>new</p>' });
    const cleanup = await current, frame = c.frame;
    reply(h.requests[0], { ...response, html: '<p>old</p>' });
    const oldCleanup = await old;
    assert.equal(c.frame, frame);
    oldCleanup();
    assert.equal(c.frame, frame);
    assert.equal(h.listeners.size, 1);
    cleanup(); cleanup();
    assert.equal(h.listeners.size, 0);
    assert.equal(c.frame, null);
    assert.equal(h.requests[1].options.signal.aborted, true);
    assert.equal(h.sent.at(-1).type, 'blog-block-dispose');
  });

  await test('clear cancels an unresolved render, and failed requests keep an editable fallback', async () => {
    const h = harness(), c = container();
    const pending = h.api.render(c, 'raw', 'post');
    h.api.clear(c);
    reply(h.requests[0], response);
    await pending;
    assert.equal(c.frame, undefined);
    assert.equal(h.listeners.size, 0);
    const failed = h.api.render(c, 'raw', 'post');
    h.requests[1].reject(new Error('Network failed'));
    const cleanup = await failed;
    assert.ok(c.textContent.includes('可继续编辑源码'));
    assert.equal(c.attributes.title, 'Network failed');
    cleanup();
  });

  await test('frame runtime strips active markup and keeps runnable source inert until the trusted runtime is loaded', async () => {
    const h = harness(), c = container(), pending = h.api.render(c, '', 'post');
    reply(h.requests[0], response); await pending;
    const srcdoc = c.frame.srcdoc;
    const runtimeSource = srcdoc.slice(srcdoc.indexOf('<script>(') + '<script>('.length, srcdoc.lastIndexOf(')({"token":'));
    function element(tag, attrs) {
      return { localName: tag, attrs: { ...attrs }, removed: false,
        get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); },
        getAttribute(name) { return this.attrs[name] ?? null; }, hasAttribute(name) { return Object.hasOwn(this.attrs, name); },
        removeAttribute(name) { delete this.attrs[name]; }, remove() { this.removed = true; } };
    }
    const script = element('script', { src: 'https://evil.invalid/a.js' });
    const jsonScript = element('script', { type: 'application/json', 'data-demo-src': '', src: 'https://evil.invalid/b.js' });
    const image = element('img', { src: '/assets/a.png', onerror: 'steal()', autofocus: '' });
    const link = element('a', { href: 'java\nscript:steal()' });
    const frame = element('iframe', { srcdoc: '<script>evil()</script>' });
    const animation = element('animate', { attributeName: 'href', values: 'javascript:evil()' });
    const fragment = { querySelectorAll: () => [script, jsonScript, image, link, frame, animation] };
    const frameListeners = new Map(), messages = [], observers = [];
    const content = { appendChild(node) { this.child = node; }, querySelectorAll: () => [], getBoundingClientRect: () => ({ height: 134.2 }) };
    const frameWindow = { addEventListener(name, fn) { frameListeners.set(name, fn); }, removeEventListener(name) { frameListeners.delete(name); } };
    const doc = { getElementById: () => content, createElement(tag) { assert.equal(tag, 'template'); return { content: fragment }; },
      addEventListener() {}, removeEventListener() {} };
    const parent = { postMessage: data => messages.push(data) };
    let measure;
    function Observer() { observers.push(this); this.observe = () => {}; this.disconnect = () => { this.disconnected = true; }; }
    frameWindow.ResizeObserver = frameWindow.MutationObserver = Observer;
    const context = vm.createContext({ window: frameWindow, document: doc, parent, ResizeObserver: Observer, MutationObserver: Observer,
      requestAnimationFrame(fn) { measure = fn; return 1; }, cancelAnimationFrame() {}, clearInterval() {}, console });
    const runtime = vm.runInContext('(' + runtimeSource + ')', context);
    runtime({ token: 'runtime-test', html: '', scripts: [], siteBase: 'http://127.0.0.1:4201/', assetBase: '/' });
    assert.equal(script.removed, true);
    assert.equal(jsonScript.removed, false);
    assert.equal(jsonScript.attrs.src, undefined);
    assert.equal(image.attrs.src, '/assets/a.png');
    assert.equal(image.attrs.onerror, undefined);
    assert.equal(image.attrs.autofocus, undefined);
    assert.equal(link.attrs.href, undefined);
    assert.equal(frame.removed, true);
    assert.equal(animation.removed, true);
    assert.equal(content.child, fragment);
    measure();
    assert.equal(messages[0].height, 135);
    frameListeners.get('message')({ source: {}, data: { type: 'blog-block-dispose', token: 'runtime-test' } });
    assert.ok(observers.every(observer => !observer.disconnected));
    frameListeners.get('message')({ source: parent, data: { type: 'blog-block-dispose', token: 'runtime-test' } });
    assert.ok(observers.every(observer => observer.disconnected));
    assert.equal(frameListeners.size, 0);
  });

  console.log(`${passed} block preview regressions passed.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
