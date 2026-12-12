import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { closeHistory } from '@tiptap/pm/history';
import { GapCursor } from '@tiptap/pm/gapcursor';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMParser', 'getComputedStyle', 'KeyboardEvent']) globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
globalThis.cancelAnimationFrame = clearTimeout;
globalThis.innerHeight = 900;
globalThis.innerWidth = 1200;
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, bottom: 20, right: 50 });
dom.window.HTMLElement.prototype.scrollIntoView = () => {};

const { create } = await import('../src/editor.js');
const { handleListBoundaryBackspace } = await import('../src/list-boundary.js');
const p = (text = '') => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) });
const list = (type = 'bulletList') => ({
  type,
  content: ['第一项', '第二项'].map(text => ({ type: type === 'taskList' ? 'taskItem' : 'listItem', content: [p(text)] })),
});

async function fixture(content) {
  const blocks = content.map((node, index) => ({ id: 'b' + index, raw: 'original block ' + index, before: index ? '\n\n' : '', node }));
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, blocks: structuredClone(blocks), tail: '' }) });
  const host = document.createElement('div'); document.body.append(host);
  const api = create(host); await api.load(blocks.map(block => block.before + block.raw).join(''));
  const engine = host.querySelector('.rich-prose').editor;
  return { api, engine, destroy() { api.destroy(); host.remove(); } };
}
function key(options = {}) {
  return new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true, ...options });
}
function selectFollowingBlock(engine, offset = 0) {
  engine.commands.setTextSelection(engine.state.doc.firstChild.nodeSize + 1 + offset);
}

for (const type of ['bulletList', 'orderedList', 'taskList']) {
  for (const text of ['', '后续中文']) {
    test(`${type}: Backspace ${text ? 'joins following text' : 'removes following empty paragraph'} without changing prior items`, async () => {
      const instance = await fixture([list(type), p(text), p('保留后文')]);
      try {
        const { engine } = instance;
        selectFollowingBlock(engine);
        const before = engine.state.doc.firstChild.firstChild.toJSON();
        const event = key();
        assert.equal(handleListBoundaryBackspace(engine.view, event), true);
        assert.equal(event.defaultPrevented, true);
        assert.equal(engine.state.doc.childCount, 2);
        assert.deepEqual(engine.state.doc.firstChild.firstChild.toJSON(), before);
        assert.equal(engine.state.doc.firstChild.lastChild.textContent, '第二项' + text);
        assert.equal(engine.state.doc.lastChild.textContent, '保留后文');
        assert.equal(engine.state.selection.$from.parent.type.name, 'paragraph');
        assert.equal(engine.state.selection.$from.parentOffset, 3);
        assert.equal(engine.state.selection.$from.parent.textContent, '第二项' + text);
        engine.state.doc.check();
      } finally { instance.destroy(); }
    });
  }
}

test('nested list boundary uses the deepest final paragraph and supports Shift+Backspace', async () => {
  const nested = list(); nested.content.at(-1).content.push(list('orderedList'));
  const instance = await fixture([nested, p()]);
  try {
    const { engine } = instance; selectFollowingBlock(engine);
    const before = engine.state.doc.firstChild.toJSON();
    assert.equal(handleListBoundaryBackspace(engine.view, key({ shiftKey: true })), true);
    assert.equal(engine.state.doc.childCount, 1);
    assert.deepEqual(engine.state.doc.firstChild.toJSON(), before);
    assert.equal(engine.state.selection.$from.depth, 5);
    assert.equal(engine.state.selection.$from.parent.textContent, '第二项');
    assert.equal(engine.state.selection.$from.parentOffset, 3);
    engine.state.doc.check();
  } finally { instance.destroy(); }
});

test('boundary deletion can undo and redo the empty line and its caret', async () => {
  const instance = await fixture([list(), p()]);
  try {
    const { engine, api } = instance; selectFollowingBlock(engine);
    engine.view.dispatch(closeHistory(engine.state.tr));
    const initialDoc = engine.getJSON(), initialMarkdown = api.getMarkdown(), initialPosition = engine.state.selection.from;
    assert.equal(handleListBoundaryBackspace(engine.view, key()), true);
    const joinedDoc = engine.getJSON();
    assert.equal(engine.commands.undo(), true);
    assert.deepEqual(engine.getJSON(), initialDoc);
    assert.equal(engine.state.selection.from, initialPosition);
    assert.equal(api.getMarkdown(), initialMarkdown);
    assert.equal(engine.commands.redo(), true);
    assert.deepEqual(engine.getJSON(), joinedDoc);
    assert.equal(engine.state.selection.$from.parent.textContent, '第二项');
  } finally { instance.destroy(); }
});

test('Chinese composition and modifier shortcuts are left to their existing handlers', async () => {
  const instance = await fixture([list(), p('中文输入')]);
  try {
    const { engine } = instance; selectFollowingBlock(engine);
    const before = engine.getJSON(), position = engine.state.selection.from;
    for (const options of [{ isComposing: true }, { keyCode: 229 }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { key: 'Delete', keyCode: 46 }]) {
      const event = key(options);
      assert.equal(handleListBoundaryBackspace(engine.view, event), false);
      assert.equal(event.defaultPrevented, false);
      assert.deepEqual(engine.getJSON(), before);
      assert.equal(engine.state.selection.from, position);
    }
    engine.view.input.composing = true;
    assert.equal(handleListBoundaryBackspace(engine.view, key()), false);
    assert.deepEqual(engine.getJSON(), before);
    engine.view.input.composing = false;
    assert.equal(handleListBoundaryBackspace(engine.view, key()), true);
    assert.equal(engine.state.doc.firstChild.lastChild.textContent, '第二项中文输入');
  } finally { instance.destroy(); }
});

test('ordinary paragraphs, selected text, and text after the first character are not intercepted', async () => {
  for (const content of [[p('普通段落'), p()], [list(), p('文字')]]) {
    const instance = await fixture(content);
    try {
      const { engine } = instance;
      const before = engine.getJSON();
      selectFollowingBlock(engine, content[0].type === 'paragraph' ? 0 : 1);
      assert.equal(handleListBoundaryBackspace(engine.view, key()), false);
      assert.deepEqual(engine.getJSON(), before);
      if (content[0].type !== 'paragraph') {
        const start = engine.state.doc.firstChild.nodeSize + 1;
        engine.commands.setTextSelection({ from: start, to: start + 1 });
        assert.equal(handleListBoundaryBackspace(engine.view, key()), false);
        assert.deepEqual(engine.getJSON(), before);
      }
    } finally { instance.destroy(); }
  }
});

test('code and table cells retain their own Backspace behavior', async () => {
  const table = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('单元格')] }] }] };
  for (const following of [{ type: 'codeBlock', content: [{ type: 'text', text: 'const value = 1;' }] }, table]) {
    const instance = await fixture([list(), following]);
    try {
      const { engine } = instance;
      const position = engine.state.doc.firstChild.nodeSize + (following.type === 'table' ? 4 : 1);
      engine.commands.setTextSelection(position);
      const before = engine.getJSON();
      assert.equal(handleListBoundaryBackspace(engine.view, key()), false);
      assert.deepEqual(engine.getJSON(), before);
      assert.equal(engine.state.selection.from, position);
    } finally { instance.destroy(); }
  }
});

for (const [name, keyCode] of [['Backspace', 8], ['Delete', 46]]) {
  test(`actual editor DOM ${name} removes an empty paragraph after the list`, async () => {
    const instance = await fixture([list(), p()]);
    try {
      const { engine } = instance; selectFollowingBlock(engine);
      const prose = engine.view.dom;
      assert.equal(prose.lastElementChild.tagName, 'P');
      assert.ok(prose.lastElementChild.querySelector('br.ProseMirror-trailingBreak'));
      const before = engine.state.doc.firstChild.toJSON();
      const event = key({ key: name, code: name, keyCode });
      prose.dispatchEvent(event);
      assert.equal(event.defaultPrevented, true);
      assert.equal(engine.state.doc.childCount, 1);
      assert.deepEqual(engine.state.doc.firstChild.toJSON(), before);
      assert.equal(prose.lastElementChild.tagName, 'UL');
      assert.equal(prose.querySelector(':scope > p'), null);
      assert.equal(engine.state.selection.$from.parent.type.name, 'paragraph');
      assert.equal(engine.state.selection.$from.parent.textContent, '第二项');
      assert.equal(engine.state.selection.$from.parentOffset, 3);
      engine.state.doc.check();
    } finally { instance.destroy(); }
  });
}

test('an empty DOM paragraph after an isolated special block still uses normal Backspace', async () => {
  const raw = { type: 'rawBlock', attrs: { raw: '::: note\n原文\n:::', label: '提示框' } };
  const instance = await fixture([raw, p()]);
  try {
    const { engine } = instance; selectFollowingBlock(engine);
    const before = engine.state.doc.firstChild.toJSON();
    assert.equal(handleListBoundaryBackspace(engine.view, key()), false);
    const event = key(); engine.view.dom.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(engine.state.doc.childCount, 1);
    assert.deepEqual(engine.state.doc.firstChild.toJSON(), before);
    assert.equal(engine.state.selection.node.type.name, 'rawBlock');
  } finally { instance.destroy(); }
});

test('a native gap cursor between special blocks is not mistaken for an empty paragraph', async () => {
  const raw = text => ({ type: 'rawBlock', attrs: { raw: text, label: '特殊块' } });
  const instance = await fixture([raw('前块'), raw('后块')]);
  try {
    const { engine } = instance;
    const position = engine.state.doc.resolve(engine.state.doc.firstChild.nodeSize);
    assert.equal(GapCursor.valid(position), true);
    engine.view.dispatch(engine.state.tr.setSelection(new GapCursor(position)));
    const before = engine.getJSON(), event = key();
    assert.equal(handleListBoundaryBackspace(engine.view, event), false);
    assert.equal(event.defaultPrevented, false);
    assert.deepEqual(engine.getJSON(), before);
    assert.equal(engine.state.selection.constructor.name, 'GapCursor');
  } finally { instance.destroy(); }
});
