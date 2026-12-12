import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMParser', 'getComputedStyle', 'KeyboardEvent']) globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
globalThis.cancelAnimationFrame = clearTimeout;
globalThis.innerHeight = 900;
globalThis.innerWidth = 1200;
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, bottom: 20, right: 50 });
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
dom.window.scrollBy = () => {};
const { create, formula } = await import('../src/editor.js');
const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });
let parsed = { ok: true, blocks: [{ id: 'a', before: '', raw: 'hello\n', node: paragraph('hello') }], tail: '' };
globalThis.fetch = async () => ({ ok: true, json: async () => structuredClone(parsed) });

test('create/load keeps exact original; command changes synchronously and undo restores', async () => {
  const changed = [];
  const host = document.createElement('div'); document.body.append(host);
  const instance = create(host, { onChange: value => changed.push(value) });
  await instance.load('hello\n');
  assert.equal(instance.ready, true);
  assert.equal(instance.getMarkdown(), 'hello\n');
  instance.command('heading2');
  assert.equal(instance.getMarkdown(), '## hello');
  assert.equal(changed.at(-1), '## hello');
  instance.command('undo');
  assert.equal(instance.getMarkdown(), 'hello\n');
  instance.destroy(); assert.equal(instance.ready, false);
});
test('slide points keep formatted text, quoted punctuation, code, links and undo in one step', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const raw = '先读 **“空文件？”**。再算 `i++;`；看[链接？](/docs/)！';
  const span = (text, type, attrs) => ({ type:'text', text, marks:type ? [{ type, attrs }] : [] });
  const node = { type:'paragraph', content:[
    span('先读 '), span('“空文件？”', 'bold'), span('。再算 '), span('i++;', 'code'), span('；看'),
    span('链接？', 'link', {href:'/docs/'}), span('！')
  ] };
  parsed = { ok:true, blocks:[{ id:'one', before:'', raw, node }], tail:'' };
  const instance = create(host);
  try {
    await instance.load(raw, { kind:'doc' });
    const control = host.querySelector('[data-command=splitPoints]');
    assert.ok(!control.hidden && !control.disabled);
    control.click();
    assert.equal(instance.getMarkdown(), '- 先读 **“空文件？”**。\n- 再算 `i++;`；\n- 看[链接？](/docs/)！');
    assert.equal(control.disabled, true);
    assert.equal(instance.command('splitPoints'), false);
    instance.command('undo');
    assert.equal(instance.getMarkdown(), raw);
    instance.command('redo');
    assert.equal(host.querySelectorAll('.rich-prose li').length, 3);
    await instance.load(raw, { kind:'post' });
    assert.equal(control.hidden, true);
    assert.equal(instance.command('splitPoints'), false);
  } finally { instance.destroy(); }
});
test('raw block textarea edits are immediately included in saving and cancel restores', async () => {
  const raw = '::: note\nbody\n:::';
  parsed = { ok: true, blocks: [{ id: 'a', before: '', raw, node: { type: 'rawBlock', attrs: { raw, label: '提示框' } } }], tail: '' };
  const host = document.createElement('div'); document.body.append(host);
  let cleared = 0;
  const instance = create(host, { clearBlock: () => cleared++, renderBlock: async container => { container.textContent = 'preview'; } });
  await instance.load(raw);
  host.querySelector('.rich-raw-head button').click();
  const input = host.querySelector('textarea'); input.value = '::: note\nchanged\n:::'; input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(instance.getMarkdown(), input.value);
  const cancel = [...host.querySelectorAll('.rich-raw-actions button')].find(button => button.textContent.includes('还原')); cancel.click();
  assert.equal(instance.getMarkdown(), raw);
  instance.destroy(); assert.ok(cleared >= 1);
});
test('stale load result cannot replace a newer document; old bookmark cannot insert', async () => {
  const host = document.createElement('div'); document.body.append(host); const instance = create(host);
  const pending = [];
  globalThis.fetch = () => new Promise(resolve => pending.push(resolve));
  const first = instance.load('first'); const second = instance.load('second');
  const result = text => ({ ok: true, json: async () => ({ ok: true, blocks: [{ id: 'a', before: '', raw: text, node: paragraph(text) }], tail: '' }) });
  pending[1](result('second')); await second; pending[0](result('first')); assert.equal(await first, false);
  assert.equal(instance.getMarkdown(), 'second');
  const mark = instance.bookmark(); const third = instance.load('third'); pending[2](result('third')); await third;
  const insert = instance.insertMarkdown('oops', mark); pending[3](result('oops')); assert.equal(await insert, false);
  assert.equal(instance.getMarkdown(), 'third'); instance.destroy();
});
test('slash menu opens for formatted slash and refreshes after composition ends', async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, blocks: [], tail: '' }) });
  const host = document.createElement('div'); document.body.append(host); const instance = create(host); await instance.load('');
  const prose = host.querySelector('.rich-prose'); const engine = prose.editor;
  engine.chain().focus().toggleBold().insertContent('/').run();
  assert.equal(host.querySelector('.rich-slash-menu').hidden, false);
  assert.ok(host.querySelectorAll('[role=option]').length > 5);
  prose.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  prose.dispatchEvent(new dom.window.KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(host.querySelector('.rich-slash-menu').hidden, true);
  engine.view.input.composing = true;
  engine.commands.insertContent('h');
  assert.equal(host.querySelector('.rich-slash-menu').hidden, true);
  prose.dispatchEvent(new dom.window.CompositionEvent('compositionend', { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(host.querySelector('.rich-slash-menu').hidden, false);
  // WebKit intentionally ignores the Enter that merely confirms an IME word.
  engine.view.input.compositionEndedAt = -2e8;
  prose.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.ok(!instance.getMarkdown().includes('/h'));
  instance.destroy();
});
test('special block HTML clipboard roundtrip retains raw source without activating it', async () => {
  const raw = '<script>alert("never")</script>\n';
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, blocks: [{ id: 'a', before: '', raw, node: { type: 'rawBlock', attrs: { raw, label: 'HTML' } } }], tail: '' }) });
  const host = document.createElement('div'); document.body.append(host); const instance = create(host); await instance.load(raw);
  const engine = host.querySelector('.rich-prose').editor;
  const html = engine.getHTML(); assert.ok(html.includes('&lt;script&gt;'));
  assert.equal(engine.getText(), raw);
  engine.commands.setContent(html);
  assert.equal(engine.getJSON().content[0].attrs.raw, raw);
  assert.equal(engine.getJSON().content[0].attrs.label, 'HTML');
  assert.equal(host.querySelector('script'), null); instance.destroy();
});
test('inline formulas normalize outer delimiters and reject unsupported content', () => {
  assert.equal(formula('  x^2  '), 'x^2');
  assert.equal(formula(' $ x^2 $ '), 'x^2');
  assert.equal(formula(' $$ x^2 $$ '), 'x^2');
  assert.equal(formula('  '), '');
  assert.throws(() => formula('x$y'), /单行公式/);
  assert.throws(() => formula('x\ny'), /单行公式/);
  assert.throws(() => formula('x\ry'), /单行公式/);
});
test('sequential image inserts leave a text caret and typing preserves both images', async () => {
  globalThis.fetch = async (_url, request) => {
    const body = JSON.parse(request.body).body;
    const image = body.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    const node = image ? { type: 'image', attrs: { src: image[2], alt: image[1] } } : paragraph(body);
    return { ok: true, json: async () => ({ ok: true, blocks: [{ id: 'a', before: '', raw: body, node }], tail: '' }) };
  };
  const host = document.createElement('div'); document.body.append(host); const instance = create(host); await instance.load('before');
  const engine = host.querySelector('.rich-prose').editor;
  engine.commands.focus('end'); engine.commands.enter();
  assert.equal(await instance.insertMarkdown('![first](/first.png)', instance.bookmark()), true);
  assert.equal(engine.state.selection.constructor.name, 'TextSelection');
  assert.equal(engine.state.selection.$from.parent.type.name, 'paragraph');
  assert.equal(await instance.insertMarkdown('![second](/second.png)', instance.bookmark()), true);
  assert.equal(engine.state.selection.constructor.name, 'TextSelection');
  const finalBookmark = instance.bookmark();
  engine.commands.insertContent('图片之后继续写');
  const content = engine.getJSON().content;
  assert.deepEqual(content.map(node => node.type), ['paragraph', 'image', 'image', 'paragraph']);
  assert.deepEqual(content.filter(node => node.type === 'image').map(node => node.attrs.src), ['/first.png', '/second.png']);
  assert.equal(content.at(-1).content[0].text, '图片之后继续写');
  assert.equal(finalBookmark.to, finalBookmark.from);
  assert.equal(finalBookmark.to, engine.state.selection.to);
  assert.ok(instance.getMarkdown().includes('![first](/first.png)\n\n![second](/second.png)\n\n图片之后继续写'));
  const pendingUpload = instance.bookmark();
  engine.commands.insertContent('上传期间继续输入');
  assert.equal(await instance.insertMarkdown('![third](/third.png)', pendingUpload), true);
  assert.ok(instance.getMarkdown().includes('图片之后继续写上传期间继续输入'));
  assert.equal(engine.getJSON().content.filter(node => node.type === 'image').length, 3);
  engine.commands.setTextSelection({ from: 1, to: 7 });
  const selectedUpload = instance.bookmark();
  engine.commands.insertContent('新的开头');
  assert.equal(await instance.insertMarkdown('![fourth](/fourth.png)', selectedUpload), true);
  assert.ok(instance.getMarkdown().startsWith('新的开头'));
  assert.equal(engine.getJSON().content.filter(node => node.type === 'image').length, 4);
  instance.destroy();
});

async function pickerFixture(t, options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const instance = create(host, options);
  t.after(() => { instance.destroy(); host.remove(); });
  globalThis.fetch = async (_url, request) => {
    const blocks = JSON.parse(request.body).body.split('\n\n').filter(Boolean).map((raw, i) => ({
      raw, id: String(i), before: i ? '\n\n' : '',
      node: raw.startsWith('![') ? { type: 'image', attrs: { src: '/image.webp', alt: '插画' } } : paragraph(raw),
    }));
    return { ok: true, json: async () => ({ ok: true, blocks, tail: '' }) };
  };
  await instance.load('开头\n\n结尾');
  const find = selector => host.querySelector(selector);
  const engine = find('.rich-prose').editor;
  const open = () => find('button[data-command="insert"]').click();
  return { engine, instance, host, find, open };
}

test('anchored menu filters locally, respects IME, and leaves nothing on cancellation', async t => {
  const changes = [];
  const { instance, host, find, open } = await pickerFixture(t, { onChange: text => changes.push(text) });
  open();
  const input = find('.rich-insert-search input');
  assert.equal(document.activeElement, input);
  assert.equal(find('[data-insert=stepBreak]'), null);
  input.value = '待办';
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(host.querySelectorAll('[role=option]').length, 1);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
  assert.equal(find('.rich-slash-menu').hidden, false);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(find('.rich-slash-menu').hidden, true);
  assert.deepEqual(changes, []);
  assert.equal(instance.getMarkdown(), '开头\n\n结尾');
});

test('inserted blocks keep the original paragraphs and undo in a single operation', async t => {
  const { engine, instance, find, open } = await pickerFixture(t);
  for (const action of ['paragraph', 'heading2', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock', 'table', 'horizontalRule', 'raw']) {
    engine.commands.setTextSelection(1);
    open();
    find('[data-insert=' + action + ']').click();
    const doc = engine.state.doc;
    doc.check();
    assert.equal(doc.childCount, 3, action);
    assert.equal(doc.firstChild.textContent, '开头');
    assert.equal(doc.lastChild.textContent, '结尾');
    assert.equal(doc.child(1).type.name, ({ heading2: 'heading', raw: 'rawBlock' })[action] || action);
    if (action === 'table') {
      assert.equal(doc.child(1).childCount, 3);
      assert.equal(doc.child(1).firstChild.childCount, 3);
      assert.equal(engine.isActive('table'), true);
    }
    instance.command('undo');
    assert.equal(instance.getMarkdown(), '开头\n\n结尾');
  }
});

test('full-width slash, heading shorthand and keyboard selection replace only the trigger', async t => {
  const { instance, find } = await pickerFixture(t);
  await instance.load('');
  const engine = find('.rich-prose').editor;
  engine.commands.insertContent('／h2');
  assert.equal(find('[role=option][aria-selected=true]').dataset.insert, 'heading2');
  find('.rich-prose').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  engine.commands.insertContent('章节');
  assert.equal(instance.getMarkdown(), '## 章节');
});

test('image picker keeps its document gap after edits while waiting for a file', async t => {
  let image;
  const { engine, instance, find, open } = await pickerFixture(t, { onImage: mark => { image = mark; } });
  open();
  find('[data-insert=image]').click();
  assert.equal(instance.getMarkdown(), '开头\n\n结尾');
  engine.commands.insertContent('补充');
  await instance.insertMarkdown('![插画](/image.webp)', image);
  assert.equal(instance.getMarkdown(), '补充开头\n\n![插画](/image.webp)\n\n结尾');
});

test('link dialog validates the URL and inserts labelled links at gaps and carets', async t => {
  const { engine, instance, find, open } = await pickerFixture(t);
  const setFields = (url, label) => {
    const [href, text] = find('.rich-dialog').querySelectorAll('input');
    href.value = url;
    text.value = label;
    find('.rich-dialog form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  };
  open();
  find('[data-insert=link]').click();
  setFields('javascript:alert(1)', '不安全链接');
  assert.match(find('.rich-dialog-error').textContent, /有效/);
  assert.equal(instance.getMarkdown(), '开头\n\n结尾');
  setFields('/posts/', '文章');
  assert.equal(instance.getMarkdown(), '开头\n\n[文章](/posts/)\n\n结尾');
  engine.commands.setTextSelection(1);
  instance.command('link');
  setFields('/projects/', '项目');
  assert.match(instance.getMarkdown(), /^\[项目\]\(\/projects\/\)开头/);
});

async function structuredEditor(t, nodes) {
  const { serializeNode } = await import('../src/markdown.js');
  const old = globalThis.fetch;
  const blocks = nodes.map((node, index) => ({
    id: 'item' + index, before: index ? '\n\n' : '', raw: serializeNode(node),
    ...(node.type === 'columns' ? { editable:node, node:{type:'rawBlock'} } : {node}),
  }));
  const original = blocks.map(b => b.before + b.raw).join('');
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ok:true, blocks}) });
  const host = document.createElement('div'); document.body.append(host);
  const instance = create(host);
  await instance.load(original);
  t.after(() => { instance.destroy(); host.remove(); globalThis.fetch = old; });
  return { host, instance, original, engine:host.querySelector('.rich-prose').editor };
}

test('column selections move together across lanes, keep an empty caret, undo and move back outside', async t => {
  const { moveBlocks, deleteBlocks } = await import('../src/block-ops.js');
  const pair = { type:'columns', attrs:{ratio:'1:1'}, content:[
    { type:'column', content:[paragraph('A'),paragraph('B')] },
    { type:'column', content:[paragraph('C')] },
  ] };
  const { instance, engine, original } = await structuredEditor(t, [pair,paragraph('end')]);
  const left = 2, right = 2 + engine.state.doc.child(0).firstChild.nodeSize;
  assert.equal(moveBlocks(engine,[0,1],1,left,right), true);
  assert.equal(engine.state.doc.child(0).firstChild.firstChild.type.name,'paragraph');
  assert.equal(engine.state.doc.child(0).lastChild.textContent,'CAB');
  instance.command('undo'); assert.equal(instance.getMarkdown(),original);
  assert.equal(moveBlocks(engine,[0],1,0,right),false,'nested columns are refused');
  assert.equal(moveBlocks(engine,[0],2,left,0), true);
  assert.match(instance.getMarkdown(),/end\n\nA$/);
  instance.command('undo'); assert.equal(instance.getMarkdown(),original);
  assert.equal(deleteBlocks(engine,[0],right), true);
  assert.equal(moveBlocks(engine,[1],0,0,right), true);
  assert.equal(engine.state.doc.child(0).lastChild.childCount,1);
  assert.equal(engine.state.doc.child(0).lastChild.textContent,'end');
});

test('merge, reload representation, split and move table axes retain all paragraphs', async t => {
  const { TableMap, CellSelection } = await import('@tiptap/pm/tables');
  const { moveAxis } = await import('../src/table-tools.js');
  const table = {type:'table', content:[['A','B'],['A1','B1'],['A2','B2']].map((row, y) => ({
    type:'tableRow',content:row.map(text => ({ type:y ? 'tableCell' : 'tableHeader',content:[paragraph(text)] })),
  }))};
  const { instance, engine, original } = await structuredEditor(t,[table]);
  const map = TableMap.get(engine.state.doc.firstChild);
  const select = (a,b) => engine.view.dispatch(engine.state.tr.setSelection(CellSelection.create(engine.state.doc, 1 + map.map[a], 1 + map.map[b])));
  select(2,3);
  assert.equal(instance.command('mergeCells'),true);
  assert.match(instance.getMarkdown(),/^\:\:\: gridtable/);
  assert.match(instance.getMarkdown(),/\[2,1,false,null,\["A1","B1"\]\]/);
  assert.equal(instance.command('splitCell'),true);
  assert.equal(moveAxis(engine,'row',2),true);
  assert.equal(engine.state.doc.firstChild.lastChild.firstChild.textContent, 'A1B1');
  assert.equal(moveAxis(engine,'column',1),true);
  assert.equal(engine.state.doc.firstChild.lastChild.lastChild.textContent, 'A1B1');
  instance.command('undo');instance.command('undo');
  assert.equal(engine.state.doc.firstChild.child(1).firstChild.textContent,'A1B1');
  assert.equal(engine.state.doc.textContent, 'ABA1B1A2B2');
  assert.match(original,/^\| A \| B \|/);
});

test('image keyboard scaling writes relative Markdown with isolated undo', async t => {
  const { host, instance, original } = await structuredEditor(t,[{type:'image',attrs:{src:'/assets/a.png',alt:'图'}}]);
  const edge = host.querySelector('.rich-image-edge');
  edge.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Home'}));
  assert.equal(instance.getMarkdown(),original+'{width=20%}');
  edge.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'End'}));
  assert.equal(instance.getMarkdown(),original+'{width=100%}');
  instance.command('undo'); assert.equal(instance.getMarkdown(),original+'{width=20%}');
  instance.command('undo'); assert.equal(instance.getMarkdown(),original);
});
