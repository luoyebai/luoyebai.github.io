import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { BlogCodeBlock, tokenizeCode, normalizeLanguage } from '../src/code-block.js';
import { SourceDocument } from '../src/markdown.js';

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

function makeEditor(code, language = null) {
  const host = document.createElement('div'); document.body.append(host);
  const editor = new Editor({
    element: host,
    extensions: [StarterKit.configure({ codeBlock: false, trailingNode: false }), BlogCodeBlock,
      Extension.create({ name: 'provenance', addGlobalAttributes: () => [{ types: ['codeBlock'], attributes: { sourceId: { default: null, rendered: false } } }] })],
    content: { type: 'doc', content: [{ type: 'codeBlock', attrs: { language, sourceId: 'code-origin' }, content: code ? [{ type: 'text', text: code }] : [] }] },
  });
  return editor;
}

function spansFromPublishedHTML(html) {
  const host = document.createElement('code'); host.innerHTML = html;
  const tokens = []; let offset = 0;
  for (const node of host.childNodes) {
    const length = node.textContent.length;
    if (node.nodeType === 1) tokens.push({ from: offset, to: offset + length, type: node.className.slice(4) });
    offset += length;
  }
  return tokens;
}

test('editor syntax matches Python publication renderer for every fenced block and language fixture', t => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const script = String.raw`
import json, re, sys
from pathlib import Path
sys.path.insert(0, 'tools')
import highlight
cases = []
for path in Path('content').rglob('*.md'):
    lines = path.read_text(encoding='utf-8').splitlines()
    i = 0
    while i < len(lines):
        match = re.match(r'^\s*(' + chr(96) + r'{3,}|~{3,})([^\s]*).*$', lines[i])
        i += 1
        if not match:
            continue
        fence, language = match.groups()
        body = []
        while i < len(lines) and not re.match(r'^\s*' + re.escape(fence[0]) + '{' + str(len(fence)) + ',}\\s*$', lines[i]):
            body.append(lines[i]); i += 1
        i += 1
        code = '\n'.join(body)
        cases.append(dict(name=str(path) + ':' + str(i), language=language, code=code, html=highlight.highlight(code, language)))
fixture = '''# comment 中文\n// comment\n/* block */\n<!-- comment -->\n@decorator\nclass Sample:\n    print("中文 😀")\n    print中文(42)\nconst value = true; // js\n$var = 'string';\nreturn 3.14 + 0xff;\n<div class="ok">value</div>\nkey: yes\nSELECT COUNT(*) FROM table;\n😀 print(42)\n'''
for language in set(highlight.RULES) | set(highlight.ALIASES) | {'unknown', 'plain'}:
    cases.append(dict(name='fixture/' + language, language=language, code=fixture, html=highlight.highlight(fixture, language)))
print(json.dumps(cases, ensure_ascii=True))
`;
  const cases = JSON.parse(execFileSync('python', ['-c', script], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
  assert.ok(cases.length > 100, 'real content and language fixtures are included');
  for (const sample of cases) assert.deepEqual(tokenizeCode(sample.code, sample.language), spansFromPublishedHTML(sample.html), sample.name);
  t.diagnostic(`${cases.filter(sample => !sample.name.startsWith('fixture/')).length} published code blocks and ${cases.filter(sample => sample.name.startsWith('fixture/')).length} language fixtures matched exactly`);
});

test('editable code uses local decorations and preserves source, caret, and undo', () => {
  const text = 'print("中文")\nvalue = 42';
  const editor = makeEditor(text, 'py');
  const sourceText = '~~~py\r\n' + text.replaceAll('\n', '\r\n') + '\r\n~~~\r\n';
  const json = editor.getJSON().content[0];
  const source = new SourceDocument(sourceText, { blocks: [{ id: 'code-origin', before: '', raw: sourceText, node: json }], tail: '' }, [json]);
  assert.equal(source.get(editor.getJSON().content), sourceText);
  const code = editor.view.dom.querySelector('code');
  assert.equal(code.textContent, text);
  assert.equal(code.querySelector('.tok-builtin').textContent, 'print');
  assert.equal(code.querySelector('.tok-number').textContent, '42');
  editor.commands.setTextSelection(text.length + 1);
  editor.commands.insertContent(' + 1');
  assert.equal(editor.view.dom.querySelector('code'), code, 'code DOM retained during typing');
  assert.equal(editor.state.selection.from, text.length + 5);
  assert.equal(editor.getJSON().content[0].attrs.sourceId, 'code-origin');
  assert.equal(editor.getJSON().content[0].attrs.language, 'py');
  assert.match(source.get(editor.getJSON().content), /42 \+ 1/);
  editor.commands.undo();
  assert.equal(source.get(editor.getJSON().content), sourceText);
  editor.destroy();
});

test('language selector changes only language, supports plain/unknown, and never executes code', () => {
  const text = '<script>window.testExecuted = true;</script>';
  const editor = makeEditor(text, 'unknown-language');
  const select = editor.view.dom.querySelector('select');
  assert.equal(select.value, 'unknown-language');
  assert.equal(editor.view.dom.querySelector('script'), null);
  assert.equal(window.testExecuted, undefined);
  assert.equal(editor.view.dom.querySelector('code span'), null);
  select.value = 'html'; select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(editor.getJSON().content[0].attrs.language, 'html');
  assert.equal(editor.getJSON().content[0].attrs.sourceId, 'code-origin');
  assert.equal(editor.getText(), text);
  assert.ok(editor.view.dom.querySelector('.tok-keyword'));
  select.value = ''; select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(editor.getJSON().content[0].attrs.language, null);
  assert.equal(editor.view.dom.querySelector('code span'), null);
  assert.equal(normalizeLanguage(' C++ '), 'cpp');
  assert.equal(normalizeLanguage('unknown-language'), 'plain');
  editor.destroy();
});

test('code keyboard keeps tabs and Enter within native editable code', () => {
  const editor = makeEditor('value = 1', 'python');
  editor.commands.setTextSelection(1);
  editor.commands.keyboardShortcut('Tab');
  assert.equal(editor.getText(), '    value = 1');
  editor.commands.keyboardShortcut('Shift-Tab');
  assert.equal(editor.getText(), 'value = 1');
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  editor.commands.keyboardShortcut('Enter');
  editor.commands.insertContent('print(value)');
  assert.equal(editor.getText(), 'value = 1\nprint(value)');
  assert.equal(editor.getJSON().content.length, 1);
  editor.destroy();
});
