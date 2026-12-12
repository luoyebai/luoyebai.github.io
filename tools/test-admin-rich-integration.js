/* Run the real admin data flow with an asynchronous rich-editor adapter. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { splitSlides } = require('../theme/admin/preview.js');
const code = fs.readFileSync(path.join(__dirname, '../theme/admin/admin.js'), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

function setup(kind = 'post', text = 'Original body') {
  const nodes = new Map(), requests = [], editors = [], messages = [], stored = new Map(), events = new Map();
  const previews = [], modes = [];
  let document;
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, { id, value: '', hidden: false, textContent: '', style: {}, attrs: {}, dataset: {}, scrollLeft: 0,
      selectionStart: 0, selectionEnd: 0, listeners: new Map(),
      classList: { toggle() {}, add() {}, remove() {} },
      setAttribute(key, value) { this.attrs[key] = value; }, getAttribute(key) { return this.attrs[key]; }, removeAttribute(key) { delete this.attrs[key]; },
      addEventListener(name, fn) { this.listeners.set(name, fn); },
      querySelector(selector) { return selector.includes('data-key=') ? node(selector) : null; }, querySelectorAll() { return []; },
      focus() { document.activeElement = this; }, blur() { if (document.activeElement === this) document.activeElement = null; },
      select() {}, scrollIntoView() {}, setPointerCapture() {}, hasPointerCapture() { return false; }, releasePointerCapture() {},
      getBoundingClientRect() { return { left: 0, right: 200, width: 200 }; }
    });
    return nodes.get(id);
  }
  for (const mode of ['edit', 'source', 'preview']) {
    const button = node(mode + 'Mode'); button.setAttribute('data-editor-mode', mode); modes.push(button);
  }
  document = { readyState: 'loading', activeElement: null, getElementById: node,
    querySelector: node, querySelectorAll(selector) { return selector === '[data-editor-mode]' ? modes : []; },
    addEventListener(name, fn) { events.set(name, fn); } };
  const richFactory = {
    create(container, options) {
      let generation = 0;
      const rich = { ready: false, destroyed: false, markdown: '', loads: [], insertions: [], options,
        load(markdown, context) {
          const request = ++generation; this.ready = false;
          return new Promise((resolve, reject) => this.loads.push({ markdown, context,
            resolve: () => { if (!this.destroyed && request === generation) { this.markdown = markdown; this.ready = true; } resolve(true); }, reject
          }));
        },
        getMarkdown() { return this.markdown; },
        bookmark() { return { id: this.insertions.length + 1 }; },
        insertMarkdown(text, mark) { this.insertions.push({ text, mark }); this.markdown += '\n' + text; options.onChange(this.markdown); return Promise.resolve(true); },
        command() {}, focus() {}, destroy() { this.destroyed = true; generation++; this.ready = false; },
        type(text, notify = true) { this.markdown = text; if (notify) options.onChange(text); }
      };
      editors.push(rich); return rich;
    }
  };
  const sandbox = {
    console, document, window: { BlogRichEditor: richFactory, BlogPreview: { splitSlides, render(...args) { previews.push(args); }, update() {} },
      addEventListener() {} },
    localStorage: { get length() { return stored.size; }, key(index) { return [...stored.keys()][index]; },
      getItem(key) { return stored.get(key) || null; }, setItem(key, value) { stored.set(key, value); }, removeItem(key) { stored.delete(key); } },
    setTimeout() { return 1; }, clearTimeout() {}, requestAnimationFrame() { return 1; }, cancelAnimationFrame() {},
    FileReader: class { readAsDataURL() { this.result = 'data:image/png;base64,AA=='; this.onload(); } },
    fetch(url, options) {
      return new Promise(resolve => requests.push({ url, options, reply(data, status = 200) {
        resolve({ ok: status < 400, status, text: async () => JSON.stringify(data) });
      } }));
    }, _messages: messages
  };
  const marker = "  if (document.readyState === 'loading')";
  const instrument = `
    globalThis.admin = { S, syncRichEditor, setEditorMode, flushRichEditor, persistDraft, save, doPreview,
      slideOperation, captureInsertion, insertForTarget, insertSnippet, uploadImage, applyDraft, openDoc, bind, bindSlideDrag };
    collectFront = function () { return JSON.parse(JSON.stringify(S.cur.front)); };
    renderList = function () {};
    refresh = function () { return Promise.resolve(); };
    toast = function (message) { _messages.push(message); };
  `;
  vm.runInNewContext(code.replace(marker, instrument + marker), sandbox);
  const api = sandbox.admin;
  api.S.state = { root: 'rich-integration-fixture', labels: { post: '文章', project: '项目', page: '页面', doc: '文档' }, docCollections: [] };
  api.S.cur = { kind, slug: 'fixture', originalSlug: 'fixture', front: { title: 'Fixture', slug: 'fixture' }, revision: 'v1', body: text };
  api.S.slideIndex = 0; api.S.slideUndo = []; api.S.slideSource = false;
  node('body').value = text; node('slideTemplate').value = 'content';
  const start = () => { const pending = api.syncRichEditor(); return { pending, rich: editors.at(-1), load: editors.at(-1).loads.at(-1) }; };
  const ready = async () => { const initial = start(); initial.load.resolve(); await initial.pending; return initial.rich; };
  return { api, node, document, requests, editors, messages, stored, previews, start, ready, events };
}

let failures = 0, passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('ok - ' + name); }
  catch (error) { failures++; console.error('FAIL - ' + name); console.error(error); }
}

(async function () {
  await test('source markers split before selected text and only apply to slide decks', async () => {
    const t = setup('doc'), field = t.node('body');
    t.api.S.editorMode = 'source';
    for (const [key, marker] of [['step', '--'], ['slide', '----'], ['section', '---']]) {
      field.value = 'beforeafter';
      field.selectionStart = 6;
      field.selectionEnd = field.value.length;
      t.api.insertSnippet(key);
      assert.equal(field.value, 'before\n' + marker + '\nafter');
      assert.equal(field.selectionStart, field.value.indexOf('after'));
      assert.equal(field.selectionEnd, field.selectionStart);
      assert.equal(splitSlides(field.value).length, key === 'step' ? 1 : 2);
    }
    t.api.S.cur.kind = 'post';
    const before = field.value;
    t.api.insertSnippet('step');
    assert.equal(field.value, before);
  });

  await test('rich/source/preview switching flushes the final input and only renders the requested view', async () => {
    const t = setup(), rich = await t.ready();
    rich.type('Last input before mode change', false);
    t.api.setEditorMode('source');
    assert.equal(t.node('body').value, 'Last input before mode change');
    assert.equal(t.node('sourcePane').hidden, false);
    assert.equal(t.node('richPane').hidden, true);
    assert.equal(t.requests.length, 0, 'Writing does not send a full-page preview request');
    t.node('body').value = 'Edited in source';
    t.api.setEditorMode('edit');
    assert.equal(rich.loads.at(-1).markdown, 'Edited in source');
    rich.loads.at(-1).resolve(); await settle();
    rich.type('Newest visual text', false);
    t.api.setEditorMode('preview');
    assert.equal(t.node('previewPane').hidden, false);
    assert.equal(JSON.parse(t.requests[0].options.body).body, 'Newest visual text');
    t.api.setEditorMode('edit');
    t.requests[0].reply({ ok: true, html: '<p>stale preview</p>' }); await settle();
    assert.equal(t.previews.length, 0, 'A late page preview cannot repaint after leaving preview mode');
    assert.equal(t.node('richPane').hidden, false);
  });

  await test('save and drafts read the rich adapter, retaining edits during a pending save', async () => {
    const t = setup(), rich = await t.ready();
    rich.type('Final characters before saving', false);
    const saving = t.api.save(true);
    assert.equal(JSON.parse(t.requests[0].options.body).body, 'Final characters before saving');
    rich.type('Continue typing during save');
    t.requests[0].reply({ ok: true, slug: 'fixture', revision: 'v2', path: 'content/posts/fixture.md' });
    await saving;
    assert.equal(t.api.S.dirty, true);
    assert.equal(t.api.S.cur.revision, 'v2');
    assert.equal([...t.stored.values()].map(JSON.parse)[0].body, 'Continue typing during save');
    rich.type('Final characters before pagehide', false);
    t.api.persistDraft();
    assert.equal([...t.stored.values()].map(JSON.parse)[0].body, 'Final characters before pagehide');
    assert.equal(t.requests.length, 1, 'Save/build does not publish while further input is unsaved');
  });

  await test('slide selection and copy include final rich input and preserve separators', async () => {
    const t = setup('doc', '# First\r\n----\r\n# Second\r\n'), rich = await t.ready();
    t.api.bind();
    rich.type('# First with last input\r\n', false);
    const target = { closest(selector) { return selector === '[data-slide-select]' ? { getAttribute: () => '1' } : null; } };
    t.events.get('click')({ target });
    assert.equal(t.node('body').value, '# First with last input\r\n----\r\n# Second\r\n');
    assert.equal(rich.loads.at(-1).markdown, '# Second\r\n');
    rich.loads.at(-1).resolve(); await settle();
    rich.type('# Second amended\r\n', false);
    t.api.slideOperation('copy');
    assert.equal(splitSlides(t.node('body').value).length, 3);
    assert.equal(splitSlides(t.node('body').value)[1].text, '# Second amended\r\n');
    assert.equal(splitSlides(t.node('body').value)[2].text, '# Second amended\r\n');
    assert.ok(t.node('body').value.includes('----\r\n'), 'Original separator remains exact');
  });

  await test('switching documents disposes the old adapter and rejects its late parse result', async () => {
    const t = setup(), first = t.start();
    const opening = t.api.openDoc('post', 'second', true, true);
    t.requests[0].reply({ ok: true, slug: 'second', revision: 'v3', body: 'Second doc', front: {} });
    await opening;
    assert.equal(first.rich.destroyed, true);
    assert.notEqual(t.api.S.rich, first.rich);
    first.load.resolve(); await first.pending;
    assert.equal(t.api.S.richLoading, true, 'Old resolution must not finish the new load');
    const current = t.editors.at(-1); current.loads.at(-1).resolve(); await settle();
    assert.equal(t.api.S.richLoading, false);
    assert.equal(t.node('body').value, 'Second doc');
  });

  await test('source edits during parsing invalidate earlier rich loads without dropping text', async () => {
    const t = setup(), first = t.start();
    t.api.setEditorMode('source');
    t.node('body').value = 'New source while old load pending';
    t.api.setEditorMode('edit');
    assert.equal(first.rich.loads.length, 2);
    first.load.resolve(); await first.pending;
    assert.equal(t.api.S.richLoading, true);
    first.rich.loads[1].resolve(); await settle();
    assert.equal(t.api.S.richLoading, false);
    assert.equal(first.rich.getMarkdown(), 'New source while old load pending');
    assert.equal(t.node('body').value, 'New source while old load pending');
  });

  await test('a parse failure after leaving edit mode does not change the selected mode', async () => {
    const t = setup(), first = t.start();
    t.api.setEditorMode('preview');
    first.load.reject(new Error('Temporary parser failure'));
    await first.pending;
    assert.equal(t.api.S.editorMode, 'preview', 'A stale edit failure must not force source mode');
    assert.equal(t.node('previewPane').hidden, false);
    assert.equal(t.node('body').value, 'Original body');
  });

  await test('an active parse failure exposes the complete original source for editing and retry', async () => {
    const t = setup('doc', '# One\n----\n# Two\n'), first = t.start();
    first.load.reject(new Error('Parser unavailable')); await first.pending;
    assert.equal(t.api.S.editorMode, 'source');
    assert.equal(t.node('sourcePane').hidden, false);
    assert.equal(t.node('body').hidden, false);
    assert.equal(t.node('body').value, '# One\n----\n# Two\n');
    t.api.setEditorMode('edit');
    assert.equal(first.rich.loads.length, 2);
    first.rich.loads.at(-1).resolve(); await settle();
    assert.equal(t.api.S.richLoading, false);
    assert.equal(t.node('editorError').hidden, true);
  });

  await test('image upload completion cannot insert into a different page or mode', async () => {
    const t = setup('doc', '# One\n----\n# Two\n'), rich = await t.ready();
    const mark = rich.bookmark(), target = t.api.captureInsertion(mark);
    const upload = t.api.uploadImage({ name: 'picture.png', type: 'image/png', size: 20 }, { insert: true, target });
    await settle();
    t.api.S.slideIndex = 1; t.api.doPreview();
    rich.loads.at(-1).resolve(); await settle();
    t.requests[0].reply({ ok: true, path: 'assets/uploads/picture.png' }); await upload;
    assert.equal(rich.insertions.length, 0);
    assert.equal(t.node('body').value, '# One\n----\n# Two\n');
    assert.ok(t.messages.some(message => message.includes('编辑位置已切换')));
    const target2 = t.api.captureInsertion();
    t.api.setEditorMode('source');
    assert.equal(await t.api.insertForTarget('![x](/a.png)', target2), false);
  });

  await test('multiple rich image uploads preserve order using a fresh bookmark after every insertion', async () => {
    const t = setup(), rich = await t.ready();
    const files = ['one.png', 'two.png'].map(name => ({ name, type: 'image/png', size: 20 }));
    rich.options.onUpload(files, rich.bookmark());
    await settle();
    assert.equal(t.requests.length, 1);
    t.requests[0].reply({ ok: true, path: 'assets/uploads/one.png' }); await settle();
    assert.equal(t.requests.length, 2);
    t.requests[1].reply({ ok: true, path: 'assets/uploads/two.png' }); await settle();
    assert.equal(rich.insertions.length, 2);
    assert.ok(rich.insertions[0].text.includes('one.png'));
    assert.ok(rich.insertions[1].text.includes('two.png'));
    assert.notEqual(rich.insertions[0].mark, rich.insertions[1].mark);
    assert.equal(rich.insertions[1].mark.id, 2);
  });

  await test('slide drag reorder also flushes the last rich input', async () => {
    const t = setup('doc', '# One\n----\n# Two\n'), rich = await t.ready();
    t.api.bindSlideDrag();
    rich.type('# One with final input\n', false);
    const rail = t.node('slideRail'), first = t.node('slide0'), second = t.node('slide1');
    first.dataset.slideSelect = '0';
    first.getBoundingClientRect = () => ({ left: 0, width: 100 });
    second.getBoundingClientRect = () => ({ left: 100, width: 100 });
    rail.querySelectorAll = () => [first, second];
    rail.listeners.get('pointerdown')({ button: 0, target: { closest(selector) { return selector === '.slide-grip' ? {} : first; } }, clientX: 10, pointerId: 1, preventDefault() {} });
    rail.listeners.get('pointermove')({ clientX: 190, pointerId: 1 });
    rail.listeners.get('pointerup')();
    assert.equal(splitSlides(t.node('body').value)[1].text, '# One with final input\n');
  });

  console.log(`${passed} rich integration checks passed; ${failures} failed.`);
  if (failures) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
