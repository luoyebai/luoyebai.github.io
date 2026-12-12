import { DOMParser, Fragment, Slice } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { semantic, serializeNode } from './markdown.js';
import { safeImageUrl } from './image-node.js';

// Block indexes and the insertion gap always refer to the pre-edit document.
// Reject a stale selection in full, particularly when handling Cut.
function group(editor, scope) {
  if (!scope) return editor.state.doc;
  if (!Number.isInteger(scope) || scope < 1 || scope >= editor.state.doc.content.size) return null;
  const pos = editor.state.doc.resolve(scope);
  return pos.parent.type.name === 'column' && !pos.parentOffset ? pos.parent : null;
}

function valid(editor, indices, gap = 0, scope = 0) {
  if (!editor || editor.isDestroyed || !editor.isEditable) return false;
  const count = group(editor, scope)?.childCount;
  return Number.isInteger(gap) && gap >= 0 && gap <= count && Array.isArray(indices) &&
    indices.every((i, n) => Number.isInteger(i) && i >= 0 && i < count && (!n || i > indices[n - 1]));
}

function commit(editor, tr) {
  if (!tr.docChanged) return false;
  editor.view.dispatch(closeHistory(tr).scrollIntoView());
  // Typing immediately after a drop/paste should have its own undo step.
  editor.view.dispatch(closeHistory(editor.state.tr));
  return true;
}

function replace(editor, indices, gap, nodes, paste = false, scope = 0, destination = scope) {
  const { tr, schema } = editor.state;
  const doc = group(editor, scope);
  const target = group(editor, destination);
  if (destination && nodes.some(node => node.type.name === 'columns' || node.type.name === 'stepBreak')) return false;
  const offsets = [];
  doc.forEach((_, pos) => offsets.push(pos + scope));
  offsets.push(scope + doc.content.size);
  let pos = scope;
  if (scope === destination && indices.length === doc.childCount) {
    // Avoid the empty paragraph that the schema inserts on deleting everything.
    tr.replaceWith(scope, scope + doc.content.size, nodes.length ? nodes : schema.nodes.paragraph.create());
  } else {
    // Delete adjacent runs back to front. Positions in unaffected blocks still
    // map correctly, e.g. a bookmark waiting for an asynchronous image upload.
    for (let n = indices.length - 1; n >= 0; n--) {
      const end = offsets[indices[n] + 1];
      while (n && indices[n - 1] === indices[n] - 1) n--;
      tr.delete(offsets[indices[n]], end);
    }
    // Dropping into an empty column replaces its placeholder, so no blank
    // paragraphs accumulate when moving the last block back and forth.
    if (destination && target.childCount === 1 && target.firstChild.type.name === 'paragraph' && !target.firstChild.content.size) {
      pos = tr.mapping.map(destination);
      if (nodes.length) tr.replaceWith(pos, pos + target.content.size, nodes);
    } else {
      const start = editor.state.doc.resolve(destination);
      pos = tr.mapping.map(start.posAtIndex(gap, start.depth), -1);
      if (nodes.length) tr.insert(pos, nodes);
    }
  }
  pos += nodes.reduce((sum, node) => sum + node.nodeSize, 0);
  if (paste) {
    tr.setMeta('paste', true).setMeta('uiEvent', 'paste');
    if (pos === tr.doc.content.size && nodes.at(-1)?.isAtom) tr.insert(pos, schema.nodes.paragraph.create());
  }
  const $end = tr.doc.resolve(pos);
  const direction = nodes.at(-1)?.isTextblock ? -1 : 1;
  tr.setSelection(Selection.findFrom($end, direction, true) ||
    Selection.findFrom($end, -direction, true) || Selection.near($end));
  return commit(editor, tr);
}

export function deleteBlocks(editor, indices, scope = 0) {
  return valid(editor, indices, 0, scope) && !!indices.length && replace(editor, indices, indices[0], [], false, scope);
}

function snapshots(editor, indices, scope) {
  // IDs belong to the source document only. A copied list/table must not
  // inherit them even on nested paragraphs.
  const parent = group(editor, scope);
  return indices.map(i => semantic(parent.child(i).toJSON()));
}

export function duplicateBlocks(editor, indices, scope = 0) {
  if (!valid(editor, indices, 0, scope) || !indices.length) return false;
  const nodes = snapshots(editor, indices, scope).map(json => editor.schema.nodeFromJSON(json));
  return replace(editor, [], indices.at(-1) + 1, nodes, false, scope);
}

export function moveBlocks(editor, indices, gap, scope = 0, destination = scope) {
  if (!valid(editor, indices, 0, scope) || !valid(editor, [], gap, destination) || !indices.length) return false;
  if (scope === destination && indices.at(-1) - indices[0] + 1 === indices.length && gap >= indices[0] && gap <= indices.at(-1) + 1) return false;
  const parent = group(editor, scope);
  return replace(editor, indices, gap, indices.map(i => parent.child(i)), false, scope, destination);
}

// Share the last copy across editor instances in this tab. Only a random key
// goes into HTML, never a trusted JSON document supplied by the clipboard.
// Other applications get normal HTML plus a Markdown text alternative.
let lastCopy, nativeCopy;
function clipboardContent(editor, indices, scope) {
  const content = snapshots(editor, indices, scope);
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16)).join('-');
  const parent = group(editor, scope);
  const fragment = Fragment.fromArray(indices.map(i => parent.child(i)));
  const { dom } = editor.view.serializeForClipboard(new Slice(fragment, 0, 0));
  dom.setAttribute('data-blog-blocks', id);
  return { id, content, html: dom.outerHTML, text: content.map(node => serializeNode(node)).join('\n\n') };
}

export function copyBlocks(editor, indices, event, scope = 0) {
  if (!valid(editor, indices, 0, scope) || !indices.length || !event?.clipboardData) return false;
  const data = clipboardContent(editor, indices, scope);
  try {
    event.clipboardData.setData('text/plain', data.text);
    event.clipboardData.setData('text/html', data.html);
  } catch { return false; }
  lastCopy = { id: data.id, content: data.content };
  nativeCopy = null;
  event.preventDefault();
  return true;
}

export async function writeBlocks(editor, indices, scope = 0) {
  if (!valid(editor, indices, 0, scope) || !indices.length) return false;
  try {
    const data = clipboardContent(editor, indices, scope);
    if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([data.html], { type: 'text/html' }),
        'text/plain': new Blob([data.text], { type: 'text/plain' }),
      })]);
    } else {
      await navigator.clipboard.writeText(data.text);
    }
    lastCopy = { id: data.id, content: data.content };
    nativeCopy = null;
    return true;
  } catch { return false; }
}

function read(transfer, type) {
  try { return transfer?.getData(type) || ''; } catch { return ''; }
}

function internal(editor, html) {
  if (!lastCopy || !html.includes('data-blog-blocks="' + lastCopy.id + '"')) return null;
  return lastCopy.content.map(json => editor.schema.nodeFromJSON(json));
}

// Native text selections spanning a special block still go through the
// ProseMirror copy handler. Remember only the special content in that slice,
// before a Cut removes it from the document. Clipboard HTML normalizes CRLF.
export function rememberNativeCopy(editor) {
  if (!editor || editor.isDestroyed || editor.state.selection.empty) return;
  const slice = editor.state.selection.content();
  const raw = new Set(), math = new Set();
  let step = false;
  slice.content.descendants(node => {
    if (node.type.name === 'rawBlock') raw.add(node.attrs.raw.replace(/\r\n?/g, '\n'));
    if (node.type.name === 'inlineMath') math.add(node.attrs.tex);
    if (node.type.name === 'stepBreak') step = true;
  });
  // ProseMirror can encode ancestor attributes for partial nested selections.
  // Keep that information only for a matching copy from this editor session.
  const context = slice.openStart > 1 && slice.openEnd > 1
    ? editor.view.serializeForClipboard(slice).dom.querySelector('[data-pm-slice]')?.getAttribute('data-pm-slice')
    : null;
  nativeCopy = { raw, math, step, context };
  lastCopy = null;
}

const allowedAttrs = new Set(['class', 'style', 'start', 'href', 'alt', 'src', 'title',
  'data-type', 'data-checked', 'data-pm-slice', 'data-blog-raw', 'data-label',
  'data-blog-step', 'data-blog-math', 'data-tex', 'rowspan', 'colspan', 'data-width-percent']);

function clipboardTemplate(html, document) {
  // A template is inert. Never mount clipboard HTML or import arbitrary node
  // attributes. Only the editor schema interprets the cleaned elements.
  const template = document.createElement('template');
  template.innerHTML = html;
  const root = template.content;
  root.querySelectorAll('script,style,iframe,object,embed,svg,math,template,title,noscript,base,link,meta').forEach(el => el.remove());
  for (const el of root.querySelectorAll('*')) {
    for (const name of el.getAttributeNames()) if (!allowedAttrs.has(name)) el.removeAttribute(name);
    if (el.hasAttribute('data-blog-raw') && !nativeCopy?.raw.has(el.textContent)) el.removeAttribute('data-blog-raw');
    if (el.hasAttribute('data-blog-step') && !nativeCopy?.step) el.removeAttribute('data-blog-step');
    if (el.hasAttribute('data-blog-math') && !nativeCopy?.math.has(el.getAttribute('data-tex'))) el.removeAttribute('data-blog-math');
    const slice = el.getAttribute('data-pm-slice');
    if (slice && slice !== nativeCopy?.context && !/^\d{1,3} \d{1,3}( -\d{1,2})? \[\]$/.test(slice)) el.removeAttribute('data-pm-slice');
    if (el.hasAttribute('style') && /url\s*\(|expression\s*\(/i.test(el.getAttribute('style'))) el.removeAttribute('style');
    if (el.hasAttribute('href')) {
      const href = el.getAttribute('href').trim();
      if (/[\u0000-\u001f\u007f\\]/.test(href) ||
          (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^(?:https?:\/\/|mailto:|tel:)/i.test(href))) el.removeAttribute('href');
    }
    if (el.tagName === 'IMG') {
      if (!safeImageUrl(el.getAttribute('src'))) el.remove();
    } else el.removeAttribute('src');
  }
  return template;
}

export function sanitizePastedHTML(html, view) {
  return clipboardTemplate(html, view.dom.ownerDocument).innerHTML;
}

function external(editor, html, text) {
  const { schema } = editor;
  if (html) {
    const root = clipboardTemplate(html, editor.view.dom.ownerDocument).content;
    if (root.textContent.trim() || root.querySelector('hr,img,table')) {
      const doc = DOMParser.fromSchema(schema).parse(root);
      return Array.from(doc.content.content);
    }
  }
  if (!text) return [];
  return text.split(/(?:\r\n?|\n)+/).map(line => schema.nodes.paragraph.create(null, line ? schema.text(line) : null));
}

export function pasteBlocks(editor, indices, gap, event, scope = 0) {
  const transfer = event?.clipboardData;
  if (!valid(editor, indices, gap, scope) || !transfer || transfer.files?.length) return false;
  const html = read(transfer, 'text/html');
  const nodes = internal(editor, html) || external(editor, html, read(transfer, 'text/plain'));
  if (!nodes.length || !replace(editor, indices, gap, nodes, true, scope)) return false;
  event.preventDefault();
  return true;
}

export function pasteInternal(editor, event) {
  const transfer = event?.clipboardData;
  if (!valid(editor, []) || !transfer || transfer.files?.length || editor.isActive('table') || editor.isActive('codeBlock')) return false;
  const nodes = internal(editor, read(transfer, 'text/html'));
  if (!nodes) return false;
  const { selection, tr } = editor.state;
  const { $from, empty } = selection;
  if (editor.isActive('columns') && nodes.some(node => node.type.name === 'columns' || node.type.name === 'stepBreak')) {
    event.preventDefault();
    return true;
  }
  let handled;
  if (empty && $from.depth === 1 && $from.parent.isTextblock &&
      (!$from.parentOffset || $from.parentOffset === $from.parent.content.size)) {
    const index = $from.index(0);
    handled = replace(editor, $from.parent.content.size ? [] : [index], index + ($from.parentOffset ? 1 : 0), nodes, true);
  } else {
    tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0));
    handled = commit(editor, tr.setMeta('paste', true).setMeta('uiEvent', 'paste'));
  }
  if (handled) event.preventDefault();
  return handled;
}
