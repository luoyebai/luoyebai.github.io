import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const name of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMParser', 'getComputedStyle', 'KeyboardEvent']) globalThis[name] = dom.window[name];
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0); globalThis.cancelAnimationFrame = clearTimeout;
globalThis.innerHeight = 900; globalThis.innerWidth = 1200;
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, bottom: 20, right: 50 });
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
dom.window.scrollBy = () => {};
const { Editor, Extension } = await import('@tiptap/core');
const { default: StarterKit } = await import('@tiptap/starter-kit');
const { BlogImage, externalImages, createImageDropHandlers, safeImageUrl } = await import('../src/image-node.js');
const { SourceDocument } = await import('../src/markdown.js');

const paragraph = text => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
const image = { type: 'image', attrs: { src: '/first.png', alt: 'first', sourceId: 'original' } };
const provenance = Extension.create({ name: 'testSource', addGlobalAttributes: () => [{ types: ['paragraph', 'image'], attributes: { sourceId: { default: null, rendered: false, parseHTML: () => null } } }] });
function makeEditor(content = [paragraph('before'), image, paragraph('after')]) {
  const element = document.createElement('div'); document.body.append(element);
  return new Editor({ element, extensions: [StarterKit.configure({ trailingNode: false }), provenance, BlogImage], content: { type: 'doc', content } });
}
function transfer(data = {}, files = []) { return { files, types: [...Object.keys(data), ...(files.length ? ['Files'] : [])], getData: type => data[type] || '' }; }
function event(dataTransfer) { return { dataTransfer, clientX: 10, clientY: 10, preventDefault() { this.prevented = true; } }; }

test('image controls move the existing source node and preserve exact Markdown; undo restores position', () => {
  const editor = makeEditor();
  const original = 'before\n\n![first](/first.png "original title")\n\nafter\n';
  const loaded = editor.getJSON().content;
  const parsed = { blocks: [{ id: 'p1', before: '', raw: 'before\n', node: loaded[0] }, { id: 'original', before: '\n', raw: '![first](/first.png "original title")\n', node: loaded[1] }, { id: 'p2', before: '\n', raw: 'after\n', node: loaded[2] }], tail: '' };
  loaded[0].attrs.sourceId = 'p1'; loaded[2].attrs.sourceId = 'p2'; editor.commands.setContent({ type: 'doc', content: loaded });
  const source = new SourceDocument(original, parsed, editor.getJSON().content);
  assert.equal(editor.view.dom.querySelector('figure').draggable, true);
  assert.equal(editor.view.dom.querySelector('img').draggable, true);
  editor.view.dom.querySelector('[data-image-action=up]').click();
  assert.deepEqual(editor.getJSON().content.map(node => node.type), ['image', 'paragraph', 'paragraph']);
  assert.equal(editor.getJSON().content[0].attrs.sourceId, 'original');
  assert.ok(source.get(editor.getJSON().content).startsWith('![first](/first.png "original title")'));
  assert.equal(editor.view.dom.querySelector('[data-image-action=up]').disabled, true);
  editor.commands.undo();
  assert.deepEqual(editor.getJSON().content.map(node => node.type), ['paragraph', 'image', 'paragraph']);
  assert.equal(source.get(editor.getJSON().content), original);
  editor.view.dom.querySelector('[data-image-action=down]').click();
  assert.deepEqual(editor.getJSON().content.map(node => node.type), ['paragraph', 'paragraph', 'image']);
  assert.equal(editor.view.dom.querySelector('[data-image-action=down]').disabled, true);
  editor.destroy();
});

test('editing an image description updates Markdown immediately and keeps all other image attributes', () => {
  const editor = makeEditor();
  editor.view.dom.querySelector('[data-image-action=description]').click();
  const input = editor.view.dom.querySelector('input'); input.value = '测试图片说明'; input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(editor.getJSON().content[1].attrs.alt, '测试图片说明');
  assert.equal(editor.getJSON().content[1].attrs.sourceId, 'original');
  assert.equal(editor.getJSON().content[1].attrs.src, '/first.png');
  input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(editor.view.dom.querySelector('.rich-image-description').hidden, true);
  editor.commands.undo(); assert.equal(editor.getJSON().content[1].attrs.alt, 'first'); editor.destroy();
});

test('external HTML images copy only safe Markdown attributes, never source IDs or executable URLs', () => {
  const result = externalImages(transfer({ 'text/html': '<script>throw 1</script><img src="https://example.test/image?id=1" alt="hello" title="title" onerror="alert(1)" sourceId="original" width="99"><img src="javascript:alert(1)"><img src="data:image/png;base64,abc">' }));
  assert.equal(result.attempted, true); assert.equal(result.images.length, 1);
  assert.deepEqual(result.images[0], { type: 'image', attrs: { src: 'https://example.test/image?id=1', alt: 'hello', title: 'title', sourceId: null } });
  assert.equal(safeImageUrl('javascript:alert(1)'), null); assert.equal(safeImageUrl('file:///private.png'), null);
  assert.equal(safeImageUrl('https:\\example.test\\foo.png'), null); assert.equal(safeImageUrl('data:image/png;base64,abc'), null);
  assert.equal(safeImageUrl('/assets/photo.png'), '/assets/photo.png');
  assert.equal(externalImages(transfer({ 'text/uri-list': '# Comment\nhttps://example.test/photo.png?large=1' })).images.length, 1);
  assert.equal(externalImages(transfer({ 'text/uri-list': 'https://example.test/article' })).attempted, false);
  const editor = makeEditor(); editor.commands.setContent('<p>before</p><img src="javascript:alert(1)"><img src="/safe.png" sourceId="original">');
  assert.equal(editor.getJSON().content.filter(node => node.type === 'image').length, 1);
  assert.equal(editor.getJSON().content.find(node => node.type === 'image').attrs.sourceId, null); editor.destroy();
});

test('external image drops insert at their coordinates with a following text caret and undo support', () => {
  const editor = makeEditor([paragraph('before'), paragraph('after')]);
  editor.view.posAtCoords = () => ({ pos: 7 });
  const statuses = []; const handlers = createImageDropHandlers({ onStatus: value => statuses.push(value) });
  const e = event(transfer({ 'text/html': '<img src="https://example.test/drop.png" alt="drop">' }));
  handlers.handleDOMEvents.dragover(editor.view, e);
  assert.equal(e.prevented, true); assert.equal(editor.view.dom.classList.contains('is-image-drop-target'), true);
  assert.equal(handlers.handleDrop(editor.view, e, null, false), true);
  assert.equal(editor.view.dom.classList.contains('is-image-drop-target'), false);
  assert.equal(editor.getJSON().content.filter(node => node.type === 'image')[0].attrs.src, 'https://example.test/drop.png');
  assert.equal(editor.state.selection.constructor.name, 'TextSelection');
  editor.commands.insertContent('continue');
  assert.ok(editor.getText().includes('continue')); assert.equal(editor.getJSON().content.filter(node => node.type === 'image').length, 1);
  editor.commands.undo(); assert.equal(editor.getJSON().content.filter(node => node.type === 'image').length, 0);
  assert.ok(statuses.at(-1).includes('图片已插入')); editor.destroy();
});

test('external local files use the exact drop bookmark, while internal move and modifier-copy remain native', () => {
  const editor = makeEditor(); editor.view.posAtCoords = () => ({ pos: 4 });
  const calls = []; const handlers = createImageDropHandlers({ bookmark: () => ({ from: editor.state.selection.from, to: editor.state.selection.to }), onUpload: (...args) => calls.push(args) });
  const file = new dom.window.File(['test'], 'photo.png', { type: 'image/png' });
  assert.equal(handlers.handleDrop(editor.view, event(transfer({}, [file])), null, false), true);
  assert.equal(calls.length, 1); assert.equal(calls[0][0][0], file); assert.deepEqual(calls[0][1], { from: 4, to: 4 });
  editor.view.dragging = { move: false };
  assert.equal(handlers.handleDrop(editor.view, event(transfer({ 'text/html': '<img src="/first.png">' })), null, false), false);
  editor.view.dragging = null;
  assert.equal(handlers.handleDrop(editor.view, event(transfer({ 'text/html': '<img src="/first.png">' })), null, true), false);
  assert.equal(calls.length, 1); editor.destroy();
});

test('invalid external image drops report a message without modifying the document', () => {
  const editor = makeEditor(); const before = editor.getJSON(); const status = [];
  const handlers = createImageDropHandlers({ onStatus: value => status.push(value) });
  const e = event(transfer({ 'text/html': '<img src="javascript:alert(1)">' }));
  assert.equal(handlers.handleDrop(editor.view, e, null, false), true);
  assert.deepEqual(editor.getJSON(), before); assert.equal(status.length, 1); editor.destroy();
});

test('dropping an external image into text preserves the words on both sides', () => {
  const editor = makeEditor([paragraph('前半后半')]); editor.view.posAtCoords = () => ({ pos: 3 });
  const handlers = createImageDropHandlers();
  assert.equal(handlers.handleDrop(editor.view, event(transfer({ 'text/html': '<img src="/drop.png">' })), null, false), true);
  const nodes = editor.getJSON().content;
  assert.equal(nodes[0].content[0].text, '前半');
  assert.equal(nodes[1].type, 'image');
  assert.equal(nodes.at(-1).content[0].text, '后半');
  assert.equal(nodes.filter(node => node.type === 'image').length, 1);
  editor.commands.insertContent('新增');
  assert.ok(editor.getText().includes('新增')); assert.ok(editor.getText().includes('后半')); editor.destroy();
});

test('dropping into code inserts after the complete code block and is one undo operation', () => {
  const editor = makeEditor([{ type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'const value = 1;' }] }]);
  editor.view.posAtCoords = () => ({ pos: 6 }); const before = editor.getJSON();
  const handlers = createImageDropHandlers();
  assert.equal(handlers.handleDrop(editor.view, event(transfer({ 'text/html': '<img src="/drop.png">' })), null, false), true);
  const nodes = editor.getJSON().content;
  assert.equal(nodes[0].content[0].text, 'const value = 1;'); assert.equal(nodes[1].type, 'image');
  assert.equal(editor.state.selection.constructor.name, 'TextSelection');
  editor.commands.undo(); assert.deepEqual(editor.getJSON(), before); editor.destroy();
});
