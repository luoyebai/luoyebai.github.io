import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMParser', 'getComputedStyle']) globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
globalThis.cancelAnimationFrame = clearTimeout;
globalThis.innerHeight = 900;
globalThis.innerWidth = 1200;
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, bottom: 20, right: 50 });
dom.window.scrollBy = () => {};

const { Editor, Extension, Node: EditorNode } = await import('@tiptap/core');
const { default: StarterKit } = await import('@tiptap/starter-kit');
const { BlogImage } = await import('../src/image-node.js');
const { copyBlocks, deleteBlocks, duplicateBlocks, moveBlocks, pasteBlocks, pasteInternal, writeBlocks,
  rememberNativeCopy, sanitizePastedHTML } = await import('../src/block-ops.js');

const source = Extension.create({ name: 'source', addGlobalAttributes: () => [{
  types: ['paragraph', 'heading', 'image', 'rawBlock', 'blockquote'],
  attributes: { sourceId: { default: null, rendered: false, parseHTML: () => null } },
}] });
const rawBlock = EditorNode.create({
  name: 'rawBlock', group: 'block', atom: true,
  addAttributes: () => ({ raw: { default: '' }, label: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-blog-raw]', getAttrs: dom => ({ raw: dom.textContent }) }],
  renderHTML: ({ node }) => ['div', { 'data-blog-raw': '' }, node.attrs.raw],
});
const p = (text, sourceId = null) => ({ type: 'paragraph', attrs: { sourceId }, content: text ? [{ type: 'text', text }] : [] });
const image = { type: 'image', attrs: { sourceId: 'pic', src: '/x.webp', alt: '示例' } };
function make(t, blocks = ['A', 'B', 'C', 'D', 'E']) {
  const element = document.createElement('div'); document.body.append(element);
  const editor = new Editor({
    element, extensions: [StarterKit.configure({ trailingNode: false }), source, rawBlock, BlogImage],
    editorProps: { transformPastedHTML: sanitizePastedHTML },
    content: { type: 'doc', content: blocks.map(node => typeof node === 'string' ? p(node, node) : node) },
  });
  t.after(() => { if (!editor.isDestroyed) editor.destroy(); element.remove(); });
  return editor;
}
function clipboard(data = {}, files = []) {
  return {
    data, prevented: false, preventDefault() { this.prevented = true; },
    clipboardData: { files, getData: type => data[type] || '', setData: (type, value) => { data[type] = value; } },
  };
}
const texts = editor => editor.state.doc.content.content.map(node => node.textContent);
const ids = editor => editor.getJSON().content.map(node => node.attrs.sourceId);

test('moving disjoint blocks maps the original gap, keeps source IDs and undoes as one operation', t => {
  const editor = make(t);
  assert.equal(moveBlocks(editor, [0, 2], 4), true);
  assert.deepEqual(ids(editor), ['B', 'D', 'A', 'C', 'E']);
  assert.equal(moveBlocks(editor, [2, 3], 3), false);
  assert.equal(moveBlocks(editor, [2, 3], 0), true);
  assert.deepEqual(ids(editor), ['A', 'C', 'B', 'D', 'E']);
  editor.commands.undo();
  assert.deepEqual(ids(editor), ['B', 'D', 'A', 'C', 'E']);
  editor.commands.undo();
  assert.deepEqual(ids(editor), ['A', 'B', 'C', 'D', 'E']);
  editor.commands.redo();
  assert.deepEqual(ids(editor), ['B', 'D', 'A', 'C', 'E']);
});

test('duplicating clears all nested IDs, without merging undo history into subsequent typing', t => {
  const quote = { type: 'blockquote', attrs: { sourceId: 'quote' }, content: [p('引用', 'nested')] };
  const editor = make(t, [quote, 'A', 'B', 'C']);
  assert.equal(duplicateBlocks(editor, [0, 2]), true);
  assert.deepEqual(texts(editor), ['引用', 'A', 'B', '引用', 'B', 'C']);
  assert.deepEqual(ids(editor), ['quote', 'A', 'B', null, null, 'C']);
  assert.equal(editor.getJSON().content[3].content[0].attrs.sourceId, null);
  editor.commands.insertContent('!');
  editor.commands.undo();
  assert.deepEqual(texts(editor), ['引用', 'A', 'B', '引用', 'B', 'C']);
  editor.commands.undo();
  assert.deepEqual(texts(editor), ['引用', 'A', 'B', 'C']);
});

test('delete validates the entire selection and leaves a writable paragraph when empty', t => {
  const editor = make(t);
  for (const indices of [[], [0, 0], [1, 0], [-1], [0, 99]]) assert.equal(deleteBlocks(editor, indices), false);
  deleteBlocks(editor, [1, 3, 4]);
  assert.deepEqual(ids(editor), ['A', 'C']);
  deleteBlocks(editor, [0, 1]);
  assert.equal(editor.isEmpty, true);
  editor.commands.insertContent('新内容');
  assert.deepEqual(texts(editor), ['新内容']);
  editor.commands.undo(); editor.commands.undo();
  assert.deepEqual(ids(editor), ['A', 'C']);
});

test('copy and paste across documents retains marked text, images and raw blocks without executing raw HTML', t => {
  const heading = { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '标题', marks: [{ type: 'bold' }] }] };
  const raw = { type: 'rawBlock', attrs: { label: 'HTML', raw: '<script>notExecuted()</script>' } };
  const from = make(t, [heading, 'skip', image, raw]);
  const copy = clipboard();
  assert.equal(copyBlocks(from, [0, 2, 3], copy), true);
  assert.equal(copy.prevented, true);
  assert.match(copy.data['text/plain'], /^## \*\*标题\*\*\n\n!\[示例\]\(\/x.webp\)/);
  assert.doesNotMatch(copy.data['text/html'], /<script>|sourceId/);
  from.destroy();
  const to = make(t, [p('')]);
  const event = clipboard(copy.data);
  assert.equal(pasteInternal(to, event), true);
  assert.equal(event.prevented, true);
  assert.deepEqual(to.getJSON().content.map(node => node.type), ['heading', 'image', 'rawBlock', 'paragraph']);
  assert.equal(to.getJSON().content[2].attrs.raw, raw.attrs.raw);
  assert.equal(to.getJSON().content[0].content[0].marks[0].type, 'bold');
  assert.deepEqual(ids(to), [null, null, null, null]);
  to.commands.insertContent('继续');
  assert.deepEqual(texts(to), ['标题', '', '', '继续']);
  to.commands.undo(); to.commands.undo();
  assert.equal(to.isEmpty, true);
});

test('paste at a text cursor splits the containing paragraph and replaces only a selected text range', t => {
  const editor = make(t, ['abcd', 'E']);
  const event = clipboard();
  copyBlocks(editor, [1], event);
  editor.commands.setTextSelection(3);
  assert.equal(pasteInternal(editor, event), true);
  assert.deepEqual(texts(editor), ['ab', 'E', 'cd', 'E']);
  editor.commands.undo();
  editor.commands.setTextSelection({ from: 2, to: 4 });
  assert.equal(pasteInternal(editor, event), true);
  assert.deepEqual(texts(editor), ['a', 'E', 'd', 'E']);
});

test('external HTML keeps rich content while dropping unsafe URLs, raw metadata and executable elements', t => {
  const editor = make(t, ['A', 'B', 'C']);
  const raw = '<div data-blog-raw>&lt;html&gt;</div><script>test()</script><h2>标题</h2>' +
    '<p><strong>加粗</strong> <a href="javascript:test()">链接</a> <a href="https://example.test">网站</a></p>' +
    '<img src="data:image/png;base64,abc"><img src="/demo.png" onload="test()" sourceId="A">';
  const event = clipboard({ 'text/html': raw });
  assert.equal(pasteInternal(editor, event), false);
  assert.equal(pasteBlocks(editor, [0, 2], 0, event), true);
  const html = editor.getHTML();
  assert.match(html, /<h2>标题<\/h2>/);
  assert.match(html, /<strong>加粗<\/strong>/);
  assert.match(html, /href="https:\/\/example.test"/);
  assert.match(html, /src="\/demo.png"/);
  assert.doesNotMatch(html, /javascript:|data:image|<script>|onload=|data-blog-raw/);
  assert.deepEqual(ids(editor), [null, null, null, null, 'B']);
  editor.commands.undo();
  assert.deepEqual(ids(editor), ['A', 'B', 'C']);
});

test('native cut across a special block can paste it back but cannot introduce new raw HTML', t => {
  const raw = { type: 'rawBlock', attrs: { raw: '::: note\n保留\n:::' } };
  const editor = make(t, ['abcdef', raw, 'ghij']);
  editor.commands.setTextSelection({ from: 3, to: 12 });
  rememberNativeCopy(editor);
  const { dom } = editor.view.serializeForClipboard(editor.state.selection.content());
  editor.commands.deleteSelection();
  assert.deepEqual(texts(editor), ['abij']);
  assert.equal(editor.view.pasteHTML(dom.innerHTML, clipboard()), true);
  assert.deepEqual(texts(editor), ['abcdef', '', 'ghij']);
  assert.equal(editor.getJSON().content[1].attrs.raw, raw.attrs.raw);
  const forged = '<div data-blog-raw raw="other">forged</div><img src="file:///local.png">' +
    '<img src="/ok.webp" srcset="https://example.com/x" onerror="test()">' +
    '<video src="data:text/plain,test"></video><a href="javascript:test()">title</a>';
  const html = sanitizePastedHTML(forged, editor.view);
  assert.doesNotMatch(html, /data-blog-raw|raw=|file:|onerror|srcset|data:text|javascript:/);
  assert.match(html, /src="\/ok.webp"/);
});

test('plain text inserts at a gap, selected blocks are replaceable, image uploads and missing data fall through', t => {
  const editor = make(t, ['A', 'B']);
  assert.equal(pasteBlocks(editor, [], 1, clipboard({ 'text/plain': '甲\r\n乙' })), true);
  assert.deepEqual(texts(editor), ['A', '甲', '乙', 'B']);
  const plain = clipboard({ 'text/plain': '<b>普通文本</b>' });
  assert.equal(pasteBlocks(editor, [0, 1, 2, 3], 0, plain), true);
  assert.deepEqual(texts(editor), ['<b>普通文本</b>']);
  for (const event of [clipboard(), clipboard({ 'text/html': '<img src="file:///x">' }), clipboard(plain.data, [{ type: 'image/png' }])]) {
    assert.equal(pasteBlocks(editor, [0], 0, event), false);
    assert.equal(event.prevented, false);
  }
  assert.deepEqual(texts(editor), ['<b>普通文本</b>']);
});

test('menu copy writes both clipboard flavors and reports clipboard refusal without mutations', async t => {
  const editor = make(t, ['A', 'B']);
  const result = {};
  globalThis.ClipboardItem = class { constructor(data) { Object.assign(result, data); } };
  navigator.clipboard = { write: async () => {} };
  t.after(() => { delete navigator.clipboard; delete globalThis.ClipboardItem; });
  assert.equal(await writeBlocks(editor, [1]), true);
  assert.equal(await result['text/plain'].text(), 'B');
  assert.equal(pasteBlocks(editor, [0], 0, clipboard({ 'text/html': await result['text/html'].text() })), true);
  navigator.clipboard.write = async () => { throw new Error('denied'); };
  assert.equal(await writeBlocks(editor, [0]), false);
  assert.deepEqual(texts(editor), ['B', 'B']);
});

test('real editor keyboard multiselect, cut, paste and undo preserve code, table and special Markdown', async t => {
  const { create } = await import('../src/editor.js');
  const { serializeNode } = await import('../src/markdown.js');
  const nodes = [
    p('前'), { type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: '1 + 1' }] },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [p('标题')] }] }] },
    { type: 'rawBlock', attrs: { label: '提示', raw: '::: note\n特殊内容\n:::' } }, p('后'),
  ];
  const blocks = nodes.map((node, i) => ({ id: 'id' + i, node, raw: serializeNode(node), before: i ? '\n\n' : '' }));
  const markdown = blocks.map(block => block.before + block.raw).join('');
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, blocks }) });
  const host = document.createElement('div'); document.body.append(host);
  const changed = [];
  const instance = create(host, { onChange: value => changed.push(value) });
  t.after(() => { instance.destroy(); host.remove(); globalThis.fetch = fetch; });
  await instance.load(markdown);
  const prose = host.querySelector('.rich-prose');
  const engine = prose.editor;
  const key = (key, altKey = false) => prose.dispatchEvent(new window.KeyboardEvent('keydown', {
    bubbles: true, cancelable: true, key, shiftKey: true, altKey,
  }));
  const { clipboardData } = clipboard();
  const send = type => {
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    prose.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
  };
  engine.commands.setTextSelection(4);
  key('B', true); key('ArrowDown'); key('ArrowDown');
  send('cut');
  assert.equal(changed.at(-1), '前\n\n后');
  send('paste');
  assert.equal(changed.at(-1), markdown);
  assert.deepEqual(ids(engine), ['id0', null, null, null, 'id4']);
  instance.command('undo');
  assert.equal(instance.getMarkdown(), '前\n\n后');
  instance.command('undo');
  assert.equal(instance.getMarkdown(), markdown);
  assert.deepEqual(ids(engine), ['id0', 'id1', 'id2', 'id3', 'id4']);
});

async function workspace(t, options = {}) {
  const { create } = await import('../src/editor.js');
  const oldFetch = globalThis.fetch;
  const host = document.createElement('div');
  document.body.append(host);
  globalThis.fetch = async (_, request) => {
    const blocks = JSON.parse(request.body).body.split('\n\n').map((raw, i) => ({
      raw, id: 'block' + i, node: raw === '![示例](/x.webp)' ? image : p(raw), before: i ? '\n\n' : '',
    }));
    return { ok: true, json: async () => ({ ok: true, blocks }) };
  };
  const instance = create(host, options);
  t.after(() => { instance.destroy(); host.remove(); globalThis.fetch = oldFetch; });
  await instance.load('A\n\nB\n\nC\n\nD');
  await new Promise(resolve => requestAnimationFrame(resolve));
  const pick = (i, modifiers) => host.querySelectorAll('.block-row [data-block-action=grip]')[i]
    .dispatchEvent(new window.MouseEvent('click', { bubbles: true, ...modifiers }));
  const action = name => host.querySelector('.block-dock [data-block-action=' + name + ']').click();
  const selected = () => [...host.querySelectorAll('.block-row.is-picked')].map(row => Number(row.dataset.blockIndex));
  return { instance, pick, action, selected, host };
}

test('gutter supports disjoint selections, range selection, move and a single undo', async t => {
  const { instance, pick, action, selected } = await workspace(t);
  pick(0); pick(2, { ctrlKey: true }); pick(3, { metaKey: true }); pick(3, { ctrlKey: true });
  assert.deepEqual(selected(), [0, 2]);
  action('down');
  assert.equal(instance.getMarkdown(), 'B\n\nD\n\nA\n\nC');
  assert.deepEqual(selected(), [2, 3]);
  instance.command('undo');
  assert.equal(instance.getMarkdown(), 'A\n\nB\n\nC\n\nD');
  assert.deepEqual(selected(), []);
  pick(3); pick(1, { shiftKey: true });
  assert.deepEqual(selected(), [1, 2, 3]);
  action('duplicate');
  assert.equal(instance.getMarkdown(), 'A\n\nB\n\nC\n\nD\n\nB\n\nC\n\nD');
});

test('pending clipboard cut cannot delete a new selection or a different document', async t => {
  let finish;
  navigator.clipboard = { writeText: () => new Promise(resolve => { finish = resolve; }) };
  t.after(() => { delete navigator.clipboard; });
  const { instance, pick, action } = await workspace(t);
  pick(1); action('cut'); pick(2); finish();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(instance.getMarkdown(), 'A\n\nB\n\nC\n\nD');
  action('cut'); await instance.load('下一个文档'); finish();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(instance.getMarkdown(), '下一个文档');
});

test('pasting an image after a block selection reserves a gap and keeps the originals', async t => {
  let target;
  const { instance, host, pick, selected } = await workspace(t, { onUpload: (_, mark) => { target = mark; } });
  pick(0); pick(2, { ctrlKey: true });
  const event = new window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { files: [{ type: 'image/png' }], getData: () => '' } });
  host.querySelector('.rich-prose').dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(selected(), []);
  assert.equal(target.blockGap, true);
  assert.equal(instance.getMarkdown(), 'A\n\nB\n\nC\n\nD');
  await instance.insertMarkdown('![示例](/x.webp)', target);
  assert.equal(instance.getMarkdown(), 'A\n\nB\n\nC\n\n![示例](/x.webp)\n\nD');
});
