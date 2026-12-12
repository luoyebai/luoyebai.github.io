import Image from '@tiptap/extension-image';
import { mergeAttributes } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';

// Image addresses may be local blog assets or ordinary web URLs. Never load a
// dropped data/file/javascript URL, nor attributes from an external node view.
export function safeImageUrl(value) {
  const url = String(value || '').trim();
  if (!url || /[\u0000-\u001f\u007f]/.test(url) || /[\\]/.test(url)) return null;
  if (/^[a-z][a-z\d+.-]*:/i.test(url) && !/^https?:\/\//i.test(url)) return null;
  if (url.startsWith('#')) return null;
  return url;
}

function element(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export const BlogImage = Image.extend({
  draggable: true,
  addAttributes() {
    return { ...this.parent?.(), src: { default: null, parseHTML: node => safeImageUrl(node.getAttribute('src')) },
      widthPercent: {
        default: null,
        parseHTML: node => /^(?:[2-9]\d|100)$/.test(node.dataset.widthPercent) ? +node.dataset.widthPercent : null,
        renderHTML: attrs => attrs.widthPercent ? { 'data-width-percent': attrs.widthPercent } : {},
      } };
  },
  parseHTML() {
    return [{ tag: 'img[src]', getAttrs: node => safeImageUrl(node.getAttribute('src')) ? null : false }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(this.options.HTMLAttributes, { ...HTMLAttributes, src: safeImageUrl(HTMLAttributes.src) || '', loading: 'lazy' })];
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let current = node;
      // Initial node views are created while EditorView is still mounting.
      const document = editor.options.element?.ownerDocument || globalThis.document;
      const dom = element(document, 'figure', 'rich-image-block');
      dom.contentEditable = 'false'; dom.draggable = true;
      dom.setAttribute('role', 'group'); dom.setAttribute('aria-label', '图片');
      const image = element(document, 'img', 'rich-image-content'); image.draggable = true;
      const tools = element(document, 'div', 'rich-image-tools'); tools.setAttribute('role', 'toolbar'); tools.setAttribute('aria-label', '图片位置与说明');
      const drag = element(document, 'span', 'rich-image-drag', '⠿');
      drag.draggable = true; drag.tabIndex = 0; drag.setAttribute('role', 'button'); drag.title = '拖动图片调整位置，也可使用上移、下移'; drag.setAttribute('aria-label', drag.title); drag.dataset.dragHandle = '';
      tools.append(drag);
      const makeButton = (name, label, run) => {
        const button = element(document, 'button', 'rich-button', label); button.type = 'button'; button.dataset.imageAction = name;
        button.draggable = false; button.setAttribute('aria-label', label + '图片'); button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', run); tools.append(button); return button;
      };
      function position() { const value = getPos(); return typeof value === 'number' ? value : null; }
      function select() { const pos = position(); if (pos !== null) editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos))); }
      function surroundings() {
        const pos = position(); if (pos === null) return null;
        const $pos = editor.state.doc.resolve(pos);
        return { pos, $pos, index: $pos.index(), parent: $pos.parent };
      }
      function move(direction) {
        const context = surroundings(); if (!context) return;
        const { pos, parent, index } = context;
        const otherIndex = index + direction;
        if (otherIndex < 0 || otherIndex >= parent.childCount) return;
        const other = parent.child(otherIndex);
        const from = direction < 0 ? pos - other.nodeSize : pos;
        const to = direction < 0 ? pos + current.nodeSize : pos + current.nodeSize + other.nodeSize;
        const nodes = direction < 0 ? [current, other] : [other, current];
        if (!parent.canReplace(Math.min(index, otherIndex), Math.max(index, otherIndex) + 1, Fragment.fromArray(nodes))) return;
        const transaction = editor.state.tr.replaceWith(from, to, nodes);
        transaction.setSelection(NodeSelection.create(transaction.doc, direction < 0 ? from : from + other.nodeSize));
        editor.view.dispatch(transaction.scrollIntoView()); editor.view.focus(); updateButtons();
      }
      const up = makeButton('up', '上移', () => move(-1));
      const down = makeButton('down', '下移', () => move(1));
      const describe = makeButton('description', '说明', () => { select(); caption.hidden = !caption.hidden; describe.setAttribute('aria-expanded', String(!caption.hidden)); if (!caption.hidden) input.focus(); });
      if (this.options.editPhoto) makeButton('crop', '裁剪', () => this.options.editPhoto(current, position()));
      describe.setAttribute('aria-expanded', 'false');
      makeButton('remove', '删除', () => { const pos = position(); if (pos !== null) editor.chain().focus().deleteRange({ from: pos, to: pos + current.nodeSize }).run(); });
      const caption = element(document, 'div', 'rich-image-description'); caption.hidden = true;
      const label = element(document, 'label', '', '图片说明');
      const input = element(document, 'input', 'rich-image-alt'); input.type = 'text'; input.setAttribute('aria-label', '图片说明'); input.placeholder = '描述图片内容'; label.append(input);
      const done = element(document, 'button', 'rich-button', '完成'); done.type = 'button'; done.draggable = false;
      function finish() { caption.hidden = true; describe.setAttribute('aria-expanded', 'false'); editor.view.focus(); }
      done.onclick = finish;
      input.addEventListener('input', () => { const pos = position(); if (pos !== null) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, alt: input.value })); });
      input.addEventListener('keydown', event => { if (!event.isComposing && (event.key === 'Enter' || event.key === 'Escape')) { event.preventDefault(); finish(); } });
      const frame = element(document, 'div', 'rich-image-frame');
      const value = element(document, 'output', 'rich-image-size');
      const handles = [];
      frame.append(image, value);
      caption.append(label, done); dom.append(frame, tools, caption);
      function displayWidth(width) {
        frame.style.width = width ? width + '%' : '';
        value.textContent = width ? width + '%' : '原始大小';
        for (const handle of handles) {
          handle.setAttribute('aria-valuenow', String(width || 100));
          handle.setAttribute('aria-valuetext', value.textContent);
        }
      }
      function resize(width) {
        const pos = position();
        if (pos === null || width === current.attrs.widthPercent) return;
        editor.view.dispatch(closeHistory(editor.state.tr).setNodeMarkup(pos, undefined, { ...current.attrs, widthPercent: width }));
        editor.view.dispatch(closeHistory(editor.state.tr));
      }
      const limit = n => Math.max(20, Math.min(100, Math.round(n)));
      for (const side of [-1, 1]) {
        const edge = element(document, 'button', 'rich-image-edge');
        edge.dataset.side = side < 0 ? 'left' : 'right';
        edge.type = 'button'; edge.draggable = false;
        edge.title = '拖动调整宽度 · 方向键微调 · 双击还原';
        edge.setAttribute('aria-label', side < 0 ? '图片左侧宽度' : '图片右侧宽度');
        edge.setAttribute('role', 'slider'); edge.setAttribute('aria-valuemin', '20'); edge.setAttribute('aria-valuemax', '100');
        let start, next;
        const width = () => frame.getBoundingClientRect().width / dom.getBoundingClientRect().width * 100;
        const stop = () => { start = null; frame.classList.remove('is-resizing'); displayWidth(current.attrs.widthPercent); };
        edge.onpointerdown = event => {
          if (event.button !== 0) return;
          event.preventDefault(); edge.setPointerCapture(event.pointerId);
          start = { x: event.clientX, width: width(), id: event.pointerId };
          next = current.attrs.widthPercent;
          frame.classList.add('is-resizing');
        };
        edge.onpointermove = event => {
          if (start?.id !== event.pointerId) return;
          next = limit(start.width + side * (event.clientX - start.x) * 200 / dom.getBoundingClientRect().width);
          displayWidth(next);
        };
        edge.onpointerup = event => {
          if (start?.id !== event.pointerId) return;
          resize(next); stop(); editor.view.focus();
        };
        edge.onlostpointercapture = edge.onpointercancel = stop;
        edge.ondblclick = event => { event.preventDefault(); resize(null); };
        edge.onkeydown = event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          resize(event.key === 'Home' ? 20 : event.key === 'End' ? 100 : limit(width() + (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 10 : 1)));
        };
        handles.push(edge); frame.append(edge);
      }
      drag.addEventListener('mousedown', select);
      drag.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(); up.focus(); }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); move(event.key === 'ArrowUp' ? -1 : 1); }
      });
      function updateButtons() {
        const context = surroundings();
        up.disabled = !context || context.index === 0;
        down.disabled = !context || context.index === context.parent.childCount - 1;
      }
      function paint() {
        displayWidth(current.attrs.widthPercent);
        const src = safeImageUrl(current.attrs.src);
        if (src) image.setAttribute('src', src); else image.removeAttribute('src');
        image.alt = current.attrs.alt || ''; image.title = current.attrs.title || '';
        if (input.value !== (current.attrs.alt || '')) input.value = current.attrs.alt || '';
        updateButtons();
      }
      editor.on('transaction', updateButtons); paint();
      return {
        dom,
        update(next) { if (next.type !== current.type) return false; current = next; paint(); return true; },
        selectNode() { dom.classList.add('is-selected'); }, deselectNode() { dom.classList.remove('is-selected'); },
        stopEvent(event) { return Boolean(event.target.closest('button, input, label')); },
        ignoreMutation() { return true; },
        destroy() { editor.off('transaction', updateButtons); },
      };
    };
  },
});

function transferText(transfer, type) { try { return transfer?.getData(type) || ''; } catch { return ''; } }

export function externalImages(transfer, document = globalThis.document) {
  const html = transferText(transfer, 'text/html');
  if (html) {
    // An inert template does not fetch images or execute scripts. Copy only the
    // Markdown-supported attributes; sourceId/style/handlers are never trusted.
    const template = document.createElement('template'); template.innerHTML = html;
    const found = [...template.content.querySelectorAll('img')];
    if (found.length) return { attempted: true, images: found.flatMap(image => {
      const src = safeImageUrl(image.getAttribute('src'));
      return src ? [{ type: 'image', attrs: { src, alt: image.getAttribute('alt') || '', title: image.getAttribute('title'), sourceId: null } }] : [];
    }) };
  }
  const uri = transferText(transfer, 'text/uri-list').split(/\r?\n/).find(line => line.trim() && !line.startsWith('#'))?.trim();
  const plain = transferText(transfer, 'text/plain').trim();
  const value = uri || plain;
  if (!value || !/\.(?:avif|gif|jpe?g|png|svg|webp|bmp|ico)(?:[?#].*)?$/i.test(value)) return { attempted: false, images: [] };
  const src = safeImageUrl(value);
  return { attempted: true, images: src ? [{ type: 'image', attrs: { src, alt: '', sourceId: null } }] : [] };
}

function imageFiles(transfer) {
  return [...(transfer?.files || [])].filter(file => file.type.startsWith('image/') || (!file.type && /\.(?:avif|gif|jpe?g|png|svg|webp|bmp|ico)$/i.test(file.name)));
}

export function createImageDropHandlers({ bookmark, onUpload, onStatus = () => {} } = {}) {
  const clear = view => view.dom.classList.remove('is-image-drop-target');
  const maybeImage = event => {
    const transfer = event.dataTransfer;
    return [...(transfer?.types || [])].some(type => ['Files', 'text/html', 'text/uri-list'].includes(type));
  };
  return {
    handleDOMEvents: {
      dragover(view, event) {
        if (view.dragging || !maybeImage(event)) return false;
        event.preventDefault(); view.dom.classList.add('is-image-drop-target');
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        return false;
      },
      dragleave(view, event) { if (!view.dom.contains(event.relatedTarget)) clear(view); return false; },
      dragend(view) { clear(view); return false; },
      drop(view) { clear(view); return false; },
    },
    handleDrop(view, event, _slice, moved) {
      clear(view);
      // view.dragging also covers Ctrl/Option-copy drags (moved is false).
      // ProseMirror must retain control of both operations and their provenance.
      if (view.dragging || moved) return false;
      const transfer = event.dataTransfer;
      const files = imageFiles(transfer);
      const result = files.length ? null : externalImages(transfer, view.dom.ownerDocument);
      if (!files.length && !result.attempted) return false;
      event.preventDefault();
      if (!files.length && !result.images.length) { onStatus('这个图片地址无法插入，请使用 HTTP(S) 地址或上传图片文件。'); return true; }
      if (files.length && !onUpload) { onStatus('图片上传暂不可用，请使用图片地址插入。'); return true; }
      const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
      let pos = coords?.pos ?? view.state.selection.to;
      let $pos = view.state.doc.resolve(pos);
      // List items and table cells intentionally only support plain paragraphs.
      // Keep a dragged image outside that containing block, never replace a cell.
      if ($pos.depth > 0 && ['table', 'bulletList', 'orderedList', 'taskList', 'codeBlock'].includes($pos.node(1).type.name)) pos = $pos.after(1);
      $pos = view.state.doc.resolve(pos);
      if ($pos.parent.isTextblock) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
      else {
        const paragraph = view.state.schema.nodes.paragraph.create();
        const transaction = view.state.tr.insert(pos, paragraph);
        transaction.setSelection(TextSelection.create(transaction.doc, pos + 1)); view.dispatch(transaction);
      }
      if (files.length) {
        onStatus('正在上传图片，完成后会插入拖放的位置。'); onUpload(files, bookmark?.());
        return true;
      }
      const editor = view.dom.editor;
      if (!editor) return false;
      editor.chain().focus().insertContent([...result.images, { type: 'paragraph' }]).run();
      onStatus('图片已插入，可拖动图片或使用上移、下移调整位置。');
      return true;
    },
  };
}
