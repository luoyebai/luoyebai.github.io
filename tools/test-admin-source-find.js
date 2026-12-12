/* Run with node --test tools/test-admin-source-find.js. No live docs or browser profile. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const file = require.resolve('../theme/admin/source-find.js');
const ranges = require(file);

test('literal matches preserve textarea offsets and do not overlap', () => {
  assert.deepEqual(ranges('机器人🤖 C++ C++', 'C++', true, true), [[6, 9], [10, 13]]);
  assert.deepEqual(ranges('[x].* [X].*', '[x].*', false, true), [[0, 5], [6, 11]]);
  assert.deepEqual(ranges('[x].* [X].*', '[x].*', true, true), [[0, 5]]);
  assert.deepEqual(ranges('aaa', 'aa', false, true), [[0, 2]]);
  assert.deepEqual(ranges('abc', '', false, true), []);
});

test('fences can nest shorter examples in slides without exposing their source', () => {
  const md = [
    '帧', '  ````md', '```js run', '帧', '```', '~~~~', '帧', '`````',
    '--', '`帧`', '----', '~~~python', '帧', '~~~ not a closer', '帧', '~~~', '帧'
  ].join('\r\n');
  const first = md.indexOf('帧'), inline = md.indexOf('`帧`') + 1, last = md.lastIndexOf('帧');
  assert.deepEqual(ranges(md, '帧', true, true), [[first, first + 1], [inline, inline + 1], [last, last + 1]]);
  assert.equal(ranges(md, '帧', true, false).length, 7);
  assert.deepEqual(ranges('帧\n```js run\n帧', '帧', false, true), [[0, 1]]);
});

test('quoted code stays protected and a following paragraph remains editable', () => {
  const md = ['A', '', '> ```js', '> A', '> ```', '', '> ~~~', '> A', '', 'A'].join('\n');
  assert.deepEqual(ranges(md, 'A', true, true), [[0, 1], [md.length - 1, md.length]]);
  const nested = ['> > ~~~', '> > A', '> > ~~~', '> A', '', '```', '> ```', 'A', '```'].join('\r\n');
  const index = nested.indexOf('A', nested.indexOf('A') + 1);
  assert.deepEqual(ranges(nested, 'A', true, true), [[index, index + 1]]);
});

function editor(value) {
  const nodes = {};
  const events = [];
  const window = { BlogPreview: { syncSource(_, line) { window.line = line; } } };
  function node(id) {
    if (!nodes[id]) nodes[id] = {
      value: '', textContent: '', hidden: false, checked: false, selectionStart: 0, selectionEnd: 0,
      focus() { window.active = this; }, select() { this.setSelectionRange(0, this.value.length); },
      setAttribute(key, val) { this[key] = val; },
      setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; },
      addEventListener(type, callback) { this['on' + type] = callback; },
      dispatchEvent(event) { events.push(event.type); this['on' + event.type]?.(event); }
    };
    return nodes[id];
  }
  node('body').value = value;
  node('sourceFind').hidden = true;
  node('findSkipCode').checked = true;
  node('findHint').parentElement = {append(child) { nodes[child.id] = child; }};
  const document = {
    getElementById: node,
    createElement(tag) { return {tag, append(...children) { this.children = children; }}; }
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {window, document, Event});
  return {window, node, events};
}

test('next/previous wrap, replace-all treats $ literally and undo restores the full text', () => {
  const md = 'A\n~~~\nA\n~~~\na';
  const {node, window, events} = editor(md);
  const body = node('body');
  body.setSelectionRange(0, 1);
  node('findToggle').onclick();
  assert.equal(node('findText').value, 'A');
  node('findPrev').onclick();
  assert.equal(window.line, 5);
  node('findNext').onclick();
  assert.equal(window.line, 1);
  node('replaceText').value = '$&';
  node('replaceAll').onclick();
  assert.equal(body.value, '$&\n~~~\nA\n~~~\n$&');
  assert.deepEqual(events, ['beforeinput', 'input']);
  node('replaceUndo').onclick();
  assert.equal(body.value, md);
  assert.equal(node('replaceUndo').disabled, true);
});

test('context shows actual casing and untrusted Markdown as text, preserving adjacent emoji', () => {
  const {node} = editor('x'.repeat(30) + '🤖'.repeat(14) + '<IMG>' + '🏁'.repeat(14) + 'z'.repeat(30));
  node('findToggle').onclick();
  node('findText').value = '<img>';
  node('findText').oninput();
  const [before, mark, after] = node('findContext').children;
  assert.equal(before, '…' + '🤖'.repeat(14));
  assert.equal(mark.tag, 'mark');
  assert.equal(mark.textContent, '<IMG>');
  assert.equal(after, '🏁'.repeat(14) + '…');
  node('findText').value = 'unmatched';
  node('findText').oninput();
  assert(node('findContext').hidden);
});

test('programmatic edits refresh offsets and never replace or restore using stale ranges', () => {
  const {node, window} = editor('a a');
  node('findToggle').onclick();
  node('findText').value = 'a';
  node('findText').oninput();
  node('replaceText').value = 'b';
  const body = node('body');
  body.value = '前言 a';
  node('replaceAll').onclick();
  assert.equal(body.value, '前言 a');
  assert.equal(node('findStatus').textContent, '1 / 1');
  node('replaceOne').onclick();
  assert.equal(body.value, '前言 b');
  body.value = 'a\n----\na';
  window.BlogSourceFind.refresh();
  assert(node('replaceUndo').disabled);
  assert.equal(node('findStatus').textContent, '1 / 2');
  node('replaceUndo').onclick();
  assert.equal(body.value, 'a\n----\na');
  window.BlogSourceFind.reset();
  assert(node('findContext').hidden);
  assert.equal(node('findStatus').textContent, '');
});

test('manual input and switching documents invalidate stale undo', () => {
  const {node, window} = editor('red red');
  node('findToggle').onclick();
  node('findText').value = 'red';
  node('findText').oninput();
  node('replaceText').value = 'blue';
  node('replaceOne').onclick();
  assert.equal(node('body').value, 'blue red');
  assert.equal(node('body').selectionStart, 5);
  node('body').value += '!';
  node('body').dispatchEvent(new Event('input'));
  node('replaceUndo').onclick();
  assert.equal(node('body').value, 'blue red!');
  node('replaceAll').onclick();
  assert.equal(node('body').value, 'blue blue!');
  window.BlogSourceFind.reset();
  assert.equal(node('sourceFind').hidden, true);
  assert.equal(node('findText').value, '');
  assert.equal(node('replaceText').value, '');
  node('replaceUndo').onclick();
  assert.equal(node('body').value, 'blue blue!');
});
