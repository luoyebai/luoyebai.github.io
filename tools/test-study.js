'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { diffLines, locate, annotationHistory, containsPoint, importNotes, intersectingNotes, validated } =
  require('../theme/static/js/study.js');

function compare(a, b) {
  const rows = diffLines(a, b);
  let left = 0, right = 0;
  for (const row of rows) {
    assert.equal(row.a, row.kind === 'add' ? 0 : ++left);
    assert.equal(row.b, row.kind === 'remove' ? 0 : ++right);
  }
  assert.equal(rows.filter(row => row.a).map(row => row.text).join('\n'), a);
  assert.equal(rows.filter(row => row.b).map(row => row.text).join('\n'), b);
  return rows.map(row => row.kind);
}

test('code comparison preserves blank lines, numbering and unchanged context', () => {
  assert.deepEqual(compare('A\nB\nC\nD', 'A\nb\nC\nd'), ['same', 'remove', 'add', 'same', 'remove', 'add']);
  assert.deepEqual(compare('A\nB', 'A\n\nB'), ['same', 'add', 'same']);
  assert.deepEqual(compare('A\nB\n', 'A\nB'), ['same', 'same', 'remove']);
  assert.deepEqual(compare('A\nA\n', 'A\nA\n'), ['same', 'same', 'same']);
  compare('<b>Hi</b>\n  \n汉字', '\n\n');
});

test('large edits preserve both versions when the LCS table is capped', () => {
  const kinds = compare('top\n' + 'A\n'.repeat(1200) + 'end', 'top\n' + 'B\n'.repeat(1800) + 'end');
  assert.equal(kinds.length, 3002);
  assert.equal(kinds.filter(x => x === 'same').length, 2);
});

test('notes follow exact text and context through a changed heading and reordered paragraphs', () => {
  const old = { quote: '力矩', before: '校对', after: '方向', start: 2, index: 1, anchor: '旧' };
  const wrong = { text: '设置力矩大小', index: 1, anchor: '旧' };
  const moved = { text: '仔细校对力矩方向。', index: 4, anchor: '新' };
  assert.deepEqual(locate(old, [wrong, moved]), { block: moved, start: 4, end: 6 });
  assert.equal(locate(old, [{ text: '仔细校对方向。' }]), null);
});

test('notes avoid ambiguous text and prefer the original occurrence when known', () => {
  const block = { text: '目标值与目标值', index: 2, anchor: '模型' };
  const part = { quote: '目标值', index: 2, anchor: '模型' };
  assert.equal(locate(part, [block]), null);
  assert.equal(locate({ ...part, start: 4 }, [block]).start, 4);
  assert.equal(locate({ ...part, quote: '' }, [block]), null);
});

test('annotation history can undo and redo creation, edits and a specific deletion', () => {
  const history = annotationHistory();
  const a = { id: 'a', kind: 'highlight', text: '测试' };
  const b = { ...a, id: 'b' };
  const edited = { ...a, kind: 'note', note: '备注', color: 'mint' };
  let notes = history.change([], null, a).notes;
  notes = history.change(notes, null, b).notes;
  notes = history.change(structuredClone(notes), a, null).notes;
  assert.deepEqual(notes, [b]);
  notes = history.move(notes, false).notes;
  assert.deepEqual(notes, [b, a]);
  notes = history.move(notes, true).notes;
  assert.deepEqual(notes, [b]);
  notes = history.move(notes, false).notes;
  notes = history.change(notes, a, edited).notes;
  assert.deepEqual(notes, [edited, b]);
  assert.equal(history.move(notes, true), null);
  for (const expected of [[b,a], [a], []]) {
    notes = history.move(structuredClone(notes), false).notes;
    assert.deepEqual(notes, expected);
  }
  assert.equal(history.move(notes, false), null);
  for (const expected of [[a], [b,a], [edited,b]]) {
    notes = history.move(structuredClone(notes), true).notes;
    assert.deepEqual(notes, expected);
  }
});

test('undo keeps other tab changes and never overwrites a concurrent edit', () => {
  const history = annotationHistory();
  const entry = { id: '1', text: '段落' }, other = { id: '2', text: '其他文章' };
  history.change([], null, entry);
  assert.deepEqual(history.move([other,entry],false).notes, [other]);
  const updated = { ...entry, note: '另一窗口的改动' };
  assert.equal(history.move([other,updated],true).conflict, true);
  assert.equal(history.change([other,updated], entry, null).conflict, true);
  assert.equal(history.move([other,updated],false), null);
});

test('history is limited to recent changes', () => {
  const history = annotationHistory(2);
  let notes = [];
  for (const id of ['a','b','c']) notes = history.change(notes, null, {id}).notes;
  notes = history.move(notes, false).notes;
  notes = history.move(notes, false).notes;
  assert.deepEqual(notes, [{id:'a'}]);
  assert.equal(history.move(notes, false), null);
});

test('only individual painted lines offer deletion, including when the text wraps', () => {
  const r = { getClientRects: () => [
    { left: 50, right: 110, top: 2, bottom: 22 },
    { left: 10, right: 60, top: 27, bottom: 47 }
  ] };
  for (const [x,y] of [[50,2],[109,21],[12,37]]) assert(containsPoint(r,x,y));
  for (const [x,y] of [[20,10],[52,24],[98,36],[110,7],[45,47]]) assert(!containsPoint(r,x,y));
});

function annotation(id) {
  return { id, path: '/posts/a/', title: '标题', kind: 'highlight', text: '位移', note: '',
    parts: [{ quote: '位移', anchor: '起点', before: '实际', after: '方向', index: 1, start: 2 }],
    color: 'mint', updated: 100 };
}

test('JSON restores marks on a different deployment prefix without replacing the local copy', () => {
  const a = annotation('a'), b = { ...annotation('b'), style: 'strike' };
  const snapshot = { version: 1, base: '', notes: [a, b] };
  assert.deepEqual(importNotes(snapshot, '/blog', [{ ...a, note: '修改' }]), [{ ...b, path: '/blog/posts/a/' }]);
  assert.equal(b.path, '/posts/a/');
  assert.equal(validated([a], '').length, 1);
  assert.equal(validated([{ ...b, style: 'underline' }], '').length, 1);
});

test('invalid backups fail as a unit and can never create offsite or malformed links', () => {
  const a = annotation('a'), b = annotation('b');
  const bad = [{path:'//example.test/posts/a/'}, {path:'/posts/%2e%2e/'}, {path:'/posts/%2Fother/'},
    {path:'/posts/a/?params'}, {path:'/posts/a/#fragment'}, {parts:[]}, {text:'另一个摘录'}, {color:'purple'},
    {style:'dashed'}, {id:'a'}, {parts:[{...b.parts[0],start:-1}]}];
  for (const fields of bad) {
    assert.throws(() => importNotes({version:1,base:'',notes:[a,{...b,...fields}]}, '', []));
  }
  assert.throws(() => importNotes({version:2,base:'',notes:[a]},'',[]));
});

test('merge and import undo atomically, preserving unrelated records and detecting conflicts', () => {
  const history = annotationHistory();
  const a = annotation('a'), b = annotation('b'), c = annotation('c');
  const combined = { ...a, note:'合并' };
  const saved = history.batch([a,c,b], [b,a], [combined]).notes;
  assert.deepEqual(saved, [combined,c]);
  assert.deepEqual(history.move(saved,false).notes,[a,c,b]);
  assert.deepEqual(history.move([a,c,b],true).notes,saved);
  assert.equal(history.move([combined,c,{...b,updated:200}],false).conflict,true);
  const imported = history.batch([c], [], [a,b]).notes;
  assert.deepEqual(history.move(imported,false).notes,[c]);
});

test('only neighbouring text, overlaps and touching ends of consecutive blocks can merge', () => {
  const block = { anchor:'一', order:0, text:'甲 乙丙丁' };
  const next = { anchor:'一', order:1, text:'下一段' };
  const mark = (start,end,p=block) => ({entry:annotation('a'),matches:[{start,end,block:p}]});
  const a = mark(2,4), b = mark(3,5), c = mark(0,1), d = mark(0,1,next);
  const bookmark = {...a,entry:{...a.entry,kind:'bookmark'}};
  const list = [a,b,c,d,bookmark];
  assert.deepEqual(intersectingNotes(a,list),[b,c]);
  assert.deepEqual(intersectingNotes(b,list),[a,d]);
  assert.deepEqual(intersectingNotes(bookmark,list),[]);
});
