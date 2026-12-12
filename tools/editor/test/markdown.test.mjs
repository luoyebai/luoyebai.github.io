import test from 'node:test';
import assert from 'node:assert/strict';
import { SourceDocument, serializeNode, escapeText } from '../src/markdown.js';
const paragraph = (text, sourceId = null) => ({ type: 'paragraph', attrs: { sourceId }, content: [{ type: 'text', text }] });

test('untouched content preserves source including CRLF, gaps and unsupported syntax', () => {
  const a = paragraph('hello', 'a');
  const b = { type: 'rawBlock', attrs: { sourceId: 'b', raw: '::: gallery\r\n![a](/a.png)\r\n:::\r\n', label: '图库' } };
  const parsed = { blocks: [{ id: 'a', before: '\r\n', raw: 'hello\r\n', node: a }, { id: 'b', before: '\r\n\r\n', raw: b.attrs.raw, node: b }], tail: '\r\n' };
  const original = parsed.blocks.map(block => block.before + block.raw).join('') + parsed.tail;
  const source = new SourceDocument(original, parsed, [a, b]);
  assert.equal(source.get([a, b]), original);
  const changed = source.get([paragraph('new', 'a'), b]);
  assert.ok(changed.includes(b.attrs.raw));
  assert.ok(changed.startsWith('\r\nnew\r\n\r\n'));
});
test('split/merge preserves boundaries and never reuses changed raw', () => {
  const original = paragraph('Hello world', 'a');
  const source = new SourceDocument('Hello world', { blocks: [{ id: 'a', before: '', raw: 'Hello world' }], tail: '' }, [original]);
  assert.equal(source.get([paragraph('Hello', 'a'), paragraph('world', null)]), 'Hello\n\nworld');
  assert.equal(source.get([paragraph('Hello world again', 'a')]), 'Hello world again');
});
test('reordered blocks preserve their raw and get a block boundary', () => {
  const a = paragraph('a', 'a'), b = paragraph('b', 'b');
  const source = new SourceDocument('a\n\nb\n', { blocks: [{ id: 'a', before: '', raw: 'a\n' }, { id: 'b', before: '\n', raw: 'b\n' }], tail: '' }, [a, b]);
  assert.equal(source.get([b, a]), 'b\n\na\n');
});
test('editing text escapes syntax in the Python Markdown dialect', () => {
  assert.equal(escapeText('*literal* $cash$ ~~strike~~'), '\\*literal\\* \\$cash\\$ \\~\\~strike\\~\\~');
  assert.equal(escapeText('1. item\n# title\n- item'), '1\\. item\n\\# title\n\\- item');
  assert.equal(escapeText('---\n--\n++++\n::: note'), '\\---\n\\--\n\\++++\n\\::: note');
});
test('formatted text, code fences, task lists, step and horizontal boundaries', () => {
  assert.equal(serializeNode({ type: 'paragraph', content: [{ type: 'text', text: ' 强调 ', marks: [{ type: 'bold' }, { type: 'italic' }] }] }), ' ***强调*** ');
  assert.equal(serializeNode({ type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'const a = "```";' }] }), '````js\nconst a = "```";\n````');
  assert.equal(serializeNode({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [paragraph('done')] }] }), '- [x] done');
  assert.equal(serializeNode({ type: 'horizontalRule' }, { kind: 'doc' }), '***');
  assert.equal(serializeNode({ type: 'stepBreak', attrs: { raw: '--' } }), '--');
  assert.equal(serializeNode({ type: 'paragraph', content: [{ type: 'text', text: '`<&', marks: [{ type: 'code' }] }] }), '`` `<& ``');
});
test('tables retain alignment and escape pipe characters', () => {
  const cell = (type, text, align) => ({ type, attrs: { textAlign: align }, content: [paragraph(text)] });
  const node = { type: 'table', content: [
    { type: 'tableRow', content: [cell('tableHeader', 'A', 'center'), cell('tableHeader', 'B', null)] },
    { type: 'tableRow', content: [cell('tableCell', 'a|b', null), cell('tableCell', 'text', null)] },
  ] };
  assert.equal(serializeNode(node), '| A | B |\n| :---: | --- |\n| a\\|b | text |');
});
test('empty loaded paragraph retains truly empty body until edited', () => {
  const empty = { type: 'paragraph', attrs: { sourceId: null } };
  const source = new SourceDocument('', { blocks: [], tail: '' }, [empty]);
  assert.equal(source.get([empty]), '');
  assert.equal(source.get([paragraph('x')]), 'x');
});
test('touching emphasis and italic inside a word use unambiguous inline tags', () => {
  const text = (value, types = []) => ({ type: 'text', text: value, marks: types.map(type => ({ type })) });
  assert.equal(serializeNode({ type: 'paragraph', content: [text('pre'), text('mid', ['italic']), text('post')] }), 'pre<em>mid</em>post');
  assert.equal(serializeNode({ type: 'paragraph', content: [text('ab', ['bold']), text('cd', ['bold', 'italic']), text('ef', ['bold'])] }), '<strong>ab</strong><strong><em>cd</em></strong><strong>ef</strong>');
});
test('changing one heading preserves empty gaps between untouched adjacent headings', () => {
  const heading = (text, sourceId) => ({ type: 'heading', attrs: { sourceId, level: 1 }, content: [{ type: 'text', text }] });
  const nodes = [heading('one', '1'), heading('two', '2'), heading('three', '3')];
  const source = new SourceDocument('# one\n# two\n# three\n', { blocks: nodes.map((node, index) => ({ id: String(index + 1), before: '', raw: '# ' + node.content[0].text + '\n' })), tail: '' }, nodes);
  assert.equal(source.get([heading('changed', '1'), nodes[1], nodes[2]]), '# changed\n\n# two\n# three\n');
  assert.equal(source.get([nodes[0], nodes[1], heading('changed', '3')]), '# one\n# two\n\n# changed');
});
