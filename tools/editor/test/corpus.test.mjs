import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { JSDOM } from 'jsdom';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(import.meta.url);
const { splitSlides } = require(join(repository, 'theme/admin/preview.js'));
const kinds = { posts: 'post', projects: 'project', pages: 'page', docs: 'doc' };
function markdownFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? markdownFiles(path) : entry.name.endsWith('.md') ? [path] : [];
  }).sort();
}
// Mirror only the front-matter boundary, so the real JS slide splitter can run
// before one batched Python invocation. Python verifies every resulting body
// against the same parse_front_matter(...).lstrip used by /api/doc below.
function editorBody(raw) {
  if (!raw.startsWith('---')) return raw.replace(/^\n+/, '');
  const lines = raw.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/);
  if (/[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]$/.test(raw)) lines.pop();
  const end = lines.findIndex((line, index) => index > 0 && ['---', '...'].includes(line.trim()));
  return (end < 0 ? raw : lines.slice(end + 1).join('\n')).replace(/^\n+/, '');
}
const documents = markdownFiles(join(repository, 'content')).map(path => {
  const name = relative(join(repository, 'content'), path).replaceAll('\\', '/');
  const raw = readFileSync(path, 'utf8');
  const kind = kinds[name.split('/')[0]];
  assert.ok(kind, `Unknown content directory: ${name}`);
  return { name, kind, raw, body: editorBody(raw) };
});
assert.ok(documents.length >= 39, `Expected the full content corpus, got ${documents.length} documents`);
const samples = documents.flatMap(document => {
  const items = [{ name: document.name, kind: document.kind, body: document.body, page: false }];
  if (document.kind === 'doc') {
    const pages = splitSlides(document.body);
    assert.equal(pages.map(page => page.sep + page.text).join(''), document.body, `Slide boundaries changed ${document.name}`);
    pages.forEach((page, index) => items.push({ name: `${document.name} · page ${index + 1}`, kind: 'doc', body: page.text, page: true }));
  }
  return items;
});
const python = spawnSync(process.env.PYTHON || 'python', ['-c', `
import json, sys
sys.stdin.reconfigure(encoding='utf-8')
sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, 'tools')
import mdparse, editor_model
payload = json.load(sys.stdin)
for document in payload['documents']:
    actual = mdparse.parse_front_matter(document['raw'])[1].lstrip('\\n')
    if actual != document['body']:
        raise AssertionError('Frontend corpus body disagrees with /api/doc: ' + document['name'])
json.dump([editor_model.parse(sample['body'], sample['kind']) for sample in payload['samples']], sys.stdout, ensure_ascii=False)
`], { cwd: repository, input: JSON.stringify({ documents, samples }), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
assert.equal(python.status, 0, python.error?.message || python.stderr || 'Python corpus parser failed');
const parsed = JSON.parse(python.stdout);
assert.equal(parsed.length, samples.length);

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
after(() => dom.window.close());
const { create } = await import('../src/editor.js');

function sameSource(actual, expected, name) {
  if (actual === expected) return;
  let index = 0;
  while (index < Math.min(actual.length, expected.length) && actual[index] === expected[index]) index++;
  assert.fail(`${name}: Markdown differs at character ${index}; expected ${JSON.stringify(expected.slice(index, index + 100))}, got ${JSON.stringify(actual.slice(index, index + 100))}`);
}
function marks(node) {
  return (node.marks || []).map(mark => ({ type: mark.type, attrs: mark.attrs || {} })).sort((a, b) => a.type.localeCompare(b.type));
}
function children(node) {
  // ProseMirror may combine adjacent text with identical marks; this preserves
  // semantics and must not be mistaken for losing a source node.
  const output = [];
  for (const child of node.content || []) {
    const previous = output.at(-1);
    if (child.type === 'text' && previous?.type === 'text' && JSON.stringify(marks(child)) === JSON.stringify(marks(previous))) previous.text += child.text;
    else output.push(structuredClone(child));
  }
  return output;
}
function assertSchemaContent(actual, expected, label) {
  assert.equal(actual.type, expected.type, `${label}: schema changed the node type`);
  if (expected.text !== undefined) assert.equal(actual.text, expected.text, `${label}: schema dropped or changed text`);
  for (const [key, value] of Object.entries(expected.attrs || {})) {
    assert.deepEqual(actual.attrs?.[key], value, `${label}: schema changed attribute ${key}`);
  }
  const expectedMarks = marks(expected), actualMarks = marks(actual);
  assert.deepEqual(actualMarks.map(mark => mark.type), expectedMarks.map(mark => mark.type), `${label}: schema changed text marks`);
  expectedMarks.forEach((mark, index) => {
    for (const [key, value] of Object.entries(mark.attrs)) assert.deepEqual(actualMarks[index].attrs[key], value, `${label}: schema changed mark ${mark.type}.${key}`);
  });
  const expectedChildren = children(expected), actualChildren = children(actual);
  assert.equal(actualChildren.length, expectedChildren.length, `${label}: schema discarded nested content`);
  expectedChildren.forEach((child, index) => assertSchemaContent(actualChildren[index], child, `${label}/${index}`));
}

test('entire corpus survives actual Tiptap normalization and one-block edits', async context => {
  let edited = 0, sourceBlocks = 0, opaqueBlocks = 0;
  for (let sampleIndex = 0; sampleIndex < samples.length; sampleIndex++) {
    const sample = samples[sampleIndex], model = parsed[sampleIndex], errors = [];
    globalThis.fetch = async (url, options) => {
      assert.equal(url, '/api/editor/parse');
      assert.deepEqual(JSON.parse(options.body), { kind: sample.kind, body: sample.body });
      return { ok: true, json: async () => structuredClone(model) };
    };
    const host = document.createElement('div'); document.body.append(host);
    const instance = create(host, { kind: sample.kind, onError: error => errors.push(error.message) });
    try {
      await instance.load(sample.body, { kind: sample.kind });
      assert.equal(instance.ready, true, `${sample.name}: editor did not load`);
      sameSource(instance.getMarkdown(), sample.body, sample.name);
      const engine = host.querySelector('.rich-prose').editor;
      const loaded = engine.getJSON().content || [];
      // The untouched-source fast path can mask dropped schema nodes, so check
      // the live Tiptap document, not just its Markdown export.
      assert.equal(loaded.length, Math.max(1, model.blocks.length), `${sample.name}: schema lost top-level blocks`);
      model.blocks.forEach((block, index) => {
        assert.equal(loaded[index].attrs?.sourceId, block.id, `${sample.name}: missing or reordered source block ${index}`);
        assertSchemaContent(loaded[index], block.node, `${sample.name} block ${index}`);
        sourceBlocks++;
        if (block.node.type === 'rawBlock') { opaqueBlocks++; assert.equal(loaded[index].attrs.raw, block.raw); }
      });

      const changeIndex = model.blocks.findIndex(block => ['paragraph', 'heading'].includes(block.node.type));
      if (changeIndex >= 0) {
        let position = 0;
        for (let index = 0; index < changeIndex; index++) position += engine.state.doc.child(index).nodeSize;
        engine.commands.setTextSelection(position + 1);
        const action = model.blocks[changeIndex].node.type === 'heading' ? 'paragraph' : 'heading2';
        assert.equal(instance.command(action), true, `${sample.name}: selected block was not editable`);
        const changed = engine.getJSON().content || [], output = instance.getMarkdown();
        assert.notEqual(output, sample.body, `${sample.name}: format edit did not reach Markdown`);
        assert.equal(changed.length, loaded.length, `${sample.name}: changing a block removed its neighbours`);
        let searchFrom = 0;
        model.blocks.forEach((block, index) => {
          if (index === changeIndex) return;
          assert.deepEqual(changed[index], loaded[index], `${sample.name}: changing block ${changeIndex} changed unrelated block ${index}`);
          const found = output.indexOf(block.raw, searchFrom);
          assert.ok(found >= 0, `${sample.name}: untouched block ${index} was lost or rewritten after editing block ${changeIndex}`);
          searchFrom = found + block.raw.length;
          if (block.node.type === 'rawBlock') assert.equal(changed[index].attrs.raw, block.raw, `${sample.name}: opaque source changed`);
        });
        if (model.tail) assert.ok(output.endsWith(model.tail), `${sample.name}: trailing whitespace changed`);
        edited++;
        instance.command('undo');
        sameSource(instance.getMarkdown(), sample.body, `${sample.name} after undo`);
      }
      assert.deepEqual(errors, [], `${sample.name}: editor reported an error`);
    } finally {
      instance.destroy(); host.remove();
    }
  }
  assert.ok(edited > 0, 'Corpus should exercise real document mutations');
  assert.ok(opaqueBlocks > 0, 'Corpus should include custom/raw blocks');
  context.diagnostic(`${documents.length} full documents + ${samples.filter(sample => sample.page).length} lesson pages; ${sourceBlocks} schema blocks (${opaqueBlocks} raw); ${edited} targeted edits and exact undo roundtrips.`);
});
