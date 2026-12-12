import { Editor, Extension, Node, InputRule } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { ListItem } from '@tiptap/extension-list';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { CellSelection, isInTable } from '@tiptap/pm/tables';
import { axisHandle } from './table-tools.js';
import { SourceDocument, serializeNode } from './markdown.js';
import { handleListBoundaryBackspace } from './list-boundary.js';
import { pointRanges, splitPoints } from './slide-points.js';
import { createPicker, icon, newBlock, positionBubble, putBlocks } from './insert-tools.js';
import { BlogCodeBlock } from './code-block.js';
import { BlogImage, createImageDropHandlers } from './image-node.js';
import { mountBlockControls } from './block-controls.js';
import { sanitizePastedHTML } from './block-ops.js';

const TOP_TYPES = ['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock', 'horizontalRule', 'image', 'table', 'rawBlock', 'stepBreak', 'columns'];
function parsedBlock(block, sourceId) {
  const node = block.editable || block.node;
  return { ...node, attrs: { ...node.attrs, sourceId } };
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(label, action, run, className = '') {
  const node = element('button', 'rich-button ' + className);
  node.append(icon(action) || label);
  node.type = 'button'; node.title = label; node.setAttribute('aria-label', label); node.dataset.command = action;
  node.addEventListener('mousedown', event => event.preventDefault());
  node.addEventListener('click', () => run(action));
  return node;
}
function safeUrl(value, image = false) {
  const url = String(value || '').trim();
  if (!url || /[\u0000-\u001f]/.test(url)) return null;
  if (/^(?:javascript|vbscript|data|file):/i.test(url)) return null;
  if (/^[a-z][a-z\d+.-]*:/i.test(url) && !/^(?:https?:|mailto:|tel:)/i.test(url)) return null;
  if (image && /^(?:mailto:|tel:)/i.test(url)) return null;
  return url;
}
export function formula(value) {
  let tex = String(value || '').trim();
  if (tex.startsWith('$$') && tex.endsWith('$$')) tex = tex.slice(2, -2).trim();
  else if (tex.startsWith('$') && tex.endsWith('$')) tex = tex.slice(1, -1).trim();
  if (/[\r\n$]/.test(tex)) throw new Error('请输入单行公式，内容中不需要 $ 分隔符。');
  return tex;
}

export function create(container, options = {}) {
  let blocks = null;
  let currentKind = options.kind || 'post', editor = null, source = null;
  let session = 0, alive = true, loading = false, generation = 0;
  let slash = null, dismissedSlash = null, floatingFrame = 0, inputFrame = 0;
  const bookmarks = new Set();
  const root = element('div', 'rich-workspace');
  const toolbar = element('div', 'rich-toolbar'); toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', '正文格式');
  const surface = element('div', 'rich-surface');
  const bubble = element('div', 'rich-bubble'); bubble.hidden = true; bubble.setAttribute('role', 'toolbar'); bubble.setAttribute('aria-label', '选中文字格式');
  const menu = element('div', 'rich-slash-menu'); menu.hidden = true;
  const status = element('div', 'rich-status', '正在准备编辑器…'); status.setAttribute('role', 'status');
  root.append(toolbar, surface, status, bubble, menu); container.replaceChildren(root);

  const api = { ready: false, load, getMarkdown, insertMarkdown, command, bookmark, focus, destroy };
  const report = error => { status.textContent = error.message || String(error); options.onError?.(error); };
  const insert = button('插入内容块', 'insert', () => {
    if (!api.ready) return;
    const { $to } = editor.state.selection;
    const depth = $to.depth >= 2 && $to.node(2).type.name === 'column' ? 2 : 0;
    const replace = $to.depth === depth + 1 && $to.parent.type.name === 'paragraph' && !$to.parent.content.size;
    openBlockInsert($to.index(depth) + ($to.depth > depth ? 1 : 0), insert, replace, $to.start(depth));
  });
  insert.append(element('span', '', '插入'));
  insert.setAttribute('aria-haspopup', 'listbox');
  insert.setAttribute('aria-expanded', 'false');
  toolbar.append(insert);
  const toolbarSelect = element('select', 'rich-block-select'); toolbarSelect.setAttribute('aria-label', '段落样式');
  [['paragraph', '正文'], ['heading1', '标题 1'], ['heading2', '标题 2'], ['heading3', '标题 3'], ['heading4', '标题 4']].forEach(([value, label]) => {
    const option = element('option', '', label); option.value = value; toolbarSelect.append(option);
  });
  toolbarSelect.addEventListener('change', () => command(toolbarSelect.value)); toolbar.append(toolbarSelect);
  const points = button('拆成要点', 'splitPoints', command);
  points.append(element('span', '', '拆成要点'));
  points.hidden = true;
  toolbar.append(points);
  [['bold', '加粗 Ctrl+B'], ['italic', '斜体 Ctrl+I'], ['strike', '删除线'], ['code', '行内代码 Ctrl+E'], ['link', '链接 Ctrl+K'],
    ['bulletList', '无序列表'], ['orderedList', '有序列表'], ['taskList', '待办列表'], ['blockquote', '引用'], ['codeBlock', '代码块'],
    ['table', '表格'], ['image', '图片'], ['undo', '撤销 Ctrl+Z'], ['redo', '重做 Ctrl+Shift+Z']].forEach(([action, label]) => {
      if (['bold', 'bulletList', 'table', 'undo'].includes(action)) toolbar.append(element('span', 'rich-tool-divider'));
      const node = button(label, action, command);
      if (!['bold', 'italic', 'link', 'undo', 'redo'].includes(action)) node.classList.add('rich-secondary-action');
      toolbar.append(node);
    });
  const more = button('更多格式', 'more', () => { const expanded = toolbar.classList.toggle('is-expanded'); more.setAttribute('aria-expanded', String(expanded)); }, 'rich-more-button');
  more.setAttribute('aria-expanded', 'false'); toolbar.append(more);
  [['bold', '加粗'], ['italic', '斜体'], ['strike', '删除线'], ['code', '行内代码'], ['link', '链接']].forEach(([action, label]) => bubble.append(button(label, action, command)));
  const tableTools = element('div', 'rich-table-tools'); tableTools.hidden = true;
  const dragCleanups = ['row', 'column'].map((axis, i) => {
    const handle = button(i ? '拖动列' : '拖动行', i ? 'moveColumn' : 'moveRow', () => {});
    tableTools.append(handle);
    return axisHandle(handle, axis, () => editor, message => { status.textContent = message; });
  });
  for (const [action, label] of [['mergeCells', '合并单元格'], ['splitCell', '拆分单元格']]) {
    const control = button(label, action, command);
    if (action === 'mergeCells') control.title = '拖选多个相邻单元格后合并';
    tableTools.append(control);
  }
  [['addRow', '加一行'], ['deleteRow', '删行'], ['addColumn', '加一列'], ['deleteColumn', '删列'], ['deleteTable', '删除表格']].forEach(([action, label]) => tableTools.append(button(label, action, command)));
  toolbar.append(tableTools);

  function bookmark() {
    if (!editor || !api.ready) return null;
    const selection = editor.state.selection;
    const mark = { session, from: selection.from, to: selection.to };
    bookmarks.add(mark);
    return mark;
  }
  function restoreBookmark(mark) {
    if (!mark) return true;
    if (mark.session !== session || !alive || !api.ready) return false;
    const limit = editor.state.doc.content.size;
    editor.commands.setTextSelection({ from: Math.max(0, Math.min(limit, mark.from)), to: Math.max(0, Math.min(limit, mark.to)) });
    bookmarks.delete(mark);
    return true;
  }
  function focus(position) { if (editor && api.ready) editor.commands.focus(position); }
  function getMarkdown() {
    if (!source || !editor) return '';
    return source.get(editor.getJSON().content || [], { kind: currentKind });
  }
  async function parse(markdown, kind) {
    const response = await fetch('/api/editor/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, body: markdown }) });
    const result = await response.json();
    if (!response.ok || result.ok === false || !Array.isArray(result.blocks)) throw new Error(result.error || '内容转换失败，请切换源码模式继续编辑。');
    return result;
  }
  async function load(markdown, context = {}) {
    const request = ++generation; const expected = ++session;
    currentKind = context.kind || currentKind;
    api.ready = false; loading = true; closeSlash(); dismissedSlash = null; bubble.hidden = true;
    blocks?.destroy(); blocks = null;
    dragCleanups.forEach(clear => clear());
    editor?.setEditable(false); bookmarks.clear(); status.textContent = '正在载入正文…';
    try {
      const parsed = await parse(String(markdown || ''), currentKind);
      if (!alive || request !== generation || expected !== session) return false;
      editor?.destroy(); surface.replaceChildren();
      const nodes = parsed.blocks.map(block => parsedBlock(block, block.id));
      editor = makeEditor(nodes.length ? nodes : [{ type: 'paragraph' }]);
      source = new SourceDocument(String(markdown || ''), parsed, editor.getJSON().content || []);
      loading = false; api.ready = true;
      blocks = mountBlockControls({ editor, root, surface, toolbar, bubble, status, closeSlash, openBlockInsert,
        bookmark, onUpload: options.onUpload, onTemplate: options.composer && (text => {
          const expected = session;
          options.composer.open({ action: 'template', selection: text, saveOnly: true })
            .catch(report).finally(() => { if (expected === session && api.ready && alive) focus(); });
        }) });
      updateUI(); return true;
    } catch (error) {
      if (!alive || request !== generation) return false;
      loading = false; report(error); throw error;
    }
  }
  async function insertMarkdown(text, mark) {
    const target = mark || bookmark();
    const expected = session;
    try {
      const parsed = await parse(text, currentKind);
      if (!alive || expected !== session || !api.ready || target?.session !== session) return false;
      const nodes = parsed.blocks.map(block => parsedBlock(block, null));
      if (editor.state.doc.resolve(target.from).depth >= 2 && editor.state.doc.resolve(target.from).node(2).type.name === 'column' &&
          nodes.some(node => ['columns', 'stepBreak'].includes(node.type))) {
        status.textContent = '双栏和课件分步需要放在当前双栏外。'; return false;
      }
      if (target.blockGap) {
        bookmarks.delete(target);
        return putBlocks(editor, target, nodes);
      }
      if (!restoreBookmark(target)) return false;
      // insertContent replaces an empty paragraph with a block image and leaves
      // a NodeSelection on it. Typing would then delete the uploaded image.
      // A real trailing textblock keeps the caret ready for continued writing;
      // the next upload replaces that empty paragraph rather than adding gaps.
      if (['image', 'rawBlock', 'horizontalRule', 'stepBreak', 'table'].includes(nodes.at(-1)?.type)) nodes.push({ type: 'paragraph' });
      if (nodes.length) {
        editor.chain().focus().insertContent(nodes).run();
        status.textContent = '输入 / 插入内容 · 支持 Markdown 快捷输入';
      }
      return true;
    } catch (error) { if (alive && expected === session) report(error); return false; }
  }
  function emitChange() {
    if (loading || !api.ready || !source) return;
    try { options.onChange?.(getMarkdown()); } catch (error) { report(error); }
  }
  // The native dialog keeps the document inert, but the editor can still be
  // reloaded by the host. Never apply an old result to the new document.
  function compose(action, target, existing, position) {
    if (!api.ready || !editor || !options.composer) return false;
    if (existing && typeof position !== 'number') return false;
    const expected = session;
    const inline = existing?.type.name === 'inlineMath';
    const raw = existing ? serializeNode(existing.toJSON()).trim() : '';
    const mark = Object.assign(bookmark(), target);
    if (existing && !inline) Object.assign(mark, {
      blockGap: true, from: position, to: position + existing.nodeSize, replace: existing,
    });
    const valid = () => expected === session && api.ready && alive &&
      (!existing || editor.state.doc.nodeAt(position) === existing);
    options.composer.open({
      action, raw, inline: existing ? inline : action === 'math',
      selection: action === 'template' && !target ? editor.state.doc.textBetween(mark.from, mark.to, '\n\n') : '',
      inlineOnly: !target && editor.isActive('table'),
      async apply(markdown, isInline) {
        if (!valid()) return false;
        if (isInline) {
          const tex = formula(markdown);
          if (inline) {
            editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...existing.attrs, tex }));
            return true;
          }
          const math = { type: 'inlineMath', attrs: { tex } };
          if (target) return putBlocks(editor, mark, [{ type: 'paragraph', content: [math] }]);
          return restoreBookmark(mark) && editor.chain().focus().insertContent(math).run();
        }
        return insertMarkdown(markdown, mark);
      },
    }).catch(report).finally(() => {
      bookmarks.delete(mark);
      if (expected === session && alive && api.ready) focus();
    });
    return true;
  }
  function makeEditor(content) {
    const provenance = Extension.create({
      name: 'blogSource',
      addGlobalAttributes() { return [{ types: TOP_TYPES, attributes: { sourceId: { default: null, rendered: false, parseHTML: () => null } } },
        { types: ['tableCell', 'tableHeader'], attributes: { textAlign: { default: null, parseHTML: el => /^(left|right|center)$/.test(el.style.textAlign) ? el.style.textAlign : null, renderHTML: attrs => attrs.textAlign ? { style: 'text-align:' + attrs.textAlign } : {} } } }]; },
      addProseMirrorPlugins() { return [new Plugin({ key: new PluginKey('blogSource'), appendTransaction(transactions, oldState, state) {
        if (!transactions.some(transaction => transaction.docChanged)) return null;
        const seen = new Set(); let transaction = null;
        state.doc.forEach((node, position) => {
          const id = node.attrs.sourceId;
          if (!id) return;
          if (seen.has(id)) { transaction ||= state.tr; transaction.setNodeMarkup(position, undefined, { ...node.attrs, sourceId: null }); }
          seen.add(id);
        });
        return transaction;
      } })]; },
    });
    const column = Node.create({
      name: 'column', content: 'block+', isolating: true,
      renderHTML() { return ['div', { class: 'rich-column' }, 0]; },
    });
    const columns = Node.create({
      name: 'columns', group: 'block', content: 'column column', isolating: true, defining: true,
      addAttributes() { return { ratio: { default: '1:1' } }; },
      renderHTML({ node }) { return ['div', { class: 'rich-columns', 'data-ratio': node.attrs.ratio }, 0]; },
      addNodeView() { return ({ node, getPos }) => {
        let current = node;
        const dom = element('section', 'rich-column-block');
        const head = element('div', 'rich-raw-head');
        head.contentEditable = 'false';
        const label = element('span', '', '双栏排版 · 拖动六点跨栏移动');
        const visual = element('button', 'rich-button rich-compose-block', '调整双栏');
        visual.type = 'button'; visual.dataset.composeBlock = 'columns';
        visual.onclick = () => compose('columns', null, current, getPos());
        visual.hidden = !options.composer;
        head.append(label, visual);
        const contentDOM = element('div', 'rich-columns');
        contentDOM.dataset.ratio = node.attrs.ratio;
        dom.append(head, contentDOM);
        return { dom, contentDOM, stopEvent: event => head.contains(event.target),
          ignoreMutation: record => record.type !== 'selection' && !contentDOM.contains(record.target),
          update(next) {
            if (next.type !== current.type) return false;
            if (next.attrs.ratio !== current.attrs.ratio) contentDOM.dataset.ratio = next.attrs.ratio;
            current = next; return true;
          } };
      }; },
    });
    const rawBlock = Node.create({
      name: 'rawBlock', group: 'block', atom: true, isolating: true, selectable: true,
      addAttributes() { return { raw: { default: '' }, label: { default: '特殊内容' } }; },
      parseHTML() { return [{ tag: 'div[data-blog-raw]', getAttrs: node => ({ raw: node.textContent || '', label: node.getAttribute('data-label') || '特殊内容' }) }]; },
      renderHTML({ node }) { return ['div', { 'data-blog-raw': '', 'data-label': node.attrs.label }, node.attrs.raw]; },
      renderText({ node }) { return node.attrs.raw; },
      addNodeView() { return ({ node, getPos, editor: instance }) => {
        let current = node, openRaw = '', cleanup = null, timer = null, dead = false, previewRequest = 0;
        const dom = element('section', 'rich-raw-block'); dom.contentEditable = 'false';
        const head = element('div', 'rich-raw-head'); const label = element('span', '', node.attrs.label);
        const edit = element('button', 'rich-button', '编辑此块'); edit.type = 'button';
        const visual = element('button', 'rich-button rich-compose-block', '可视编辑');
        visual.type = 'button';
        function syncVisual() {
          const action = options.composer?.identify(current.attrs.raw || '');
          visual.hidden = !action;
          visual.dataset.composeBlock = action || '';
          edit.textContent = action ? '源码' : '编辑此块';
        }
        visual.onclick = () => compose(visual.dataset.composeBlock, null, current, getPos());
        syncVisual();
        const preview = element('div', 'rich-raw-preview');
        const panel = element('div', 'rich-raw-panel'); panel.hidden = true;
        const hint = element('p', 'rich-raw-hint', '修改即时保留；关闭即可继续写作。');
        const input = element('textarea', 'rich-raw-input'); input.setAttribute('aria-label', '特殊块源码'); input.spellcheck = false;
        const actions = element('div', 'rich-raw-actions');
        const done = element('button', 'rich-button', '完成'); done.type = 'button';
        const cancel = element('button', 'rich-button', '还原本次修改'); cancel.type = 'button';
        const remove = element('button', 'rich-button', '删除块'); remove.type = 'button';
        actions.append(done, cancel, remove); panel.append(hint, input, actions); head.append(label, edit, visual); dom.append(head, preview, panel);
        function save(value) {
          const position = getPos(); if (typeof position !== 'number') return;
          instance.view.dispatch(instance.state.tr.setNodeMarkup(position, undefined, { ...current.attrs, raw: value }));
        }
        function paint() {
          clearTimeout(timer); const version = ++previewRequest;
          cleanup?.(); cleanup = null; options.clearBlock?.(preview);
          if (!options.renderBlock) { preview.textContent = current.attrs.raw; return; }
          Promise.resolve(options.renderBlock(preview, current.attrs.raw, currentKind)).then(release => {
            if (dead || version !== previewRequest) release?.(); else cleanup = release;
          }).catch(error => { if (!dead && version === previewRequest) preview.textContent = '预览暂不可用：' + error.message; });
        }
        edit.onclick = () => { if (panel.hidden) openRaw = current.attrs.raw; input.value = current.attrs.raw; panel.hidden = false; preview.hidden = true; visual.disabled = true; input.focus(); };
        input.addEventListener('input', () => save(input.value));
        input.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); done.click(); } });
        done.onclick = () => { panel.hidden = true; preview.hidden = false; visual.disabled = false; syncVisual(); paint(); instance.commands.focus(); };
        cancel.onclick = () => { save(openRaw); done.click(); };
        remove.onclick = () => { const position = getPos(); if (typeof position === 'number') instance.chain().focus().deleteRange({ from: position, to: position + current.nodeSize }).run(); };
        paint();
        return {
          dom,
          update(next) { if (next.type !== current.type) return false; const changed = next.attrs.raw !== current.attrs.raw; current = next; label.textContent = next.attrs.label;
            if (input.value !== next.attrs.raw) input.value = next.attrs.raw;
            if (changed && panel.hidden) { syncVisual(); clearTimeout(timer); timer = setTimeout(paint, 180); } return true; },
          selectNode() { dom.classList.add('is-selected'); }, deselectNode() { dom.classList.remove('is-selected'); },
          stopEvent(event) { return !!event.target.closest('button, textarea, iframe'); }, ignoreMutation() { return true; },
          destroy() { dead = true; previewRequest++; clearTimeout(timer); options.clearBlock?.(preview); cleanup?.(); },
        };
      }; },
    });
    const math = Node.create({
      name: 'inlineMath', group: 'inline', inline: true, atom: true,
      addAttributes() { return { tex: { default: '' } }; },
      parseHTML() { return [{ tag: 'span[data-blog-math]', getAttrs: node => ({ tex: node.getAttribute('data-tex') || '' }) }]; },
      renderHTML({ node }) { return ['span', { 'data-blog-math': '', 'data-tex': node.attrs.tex }, '$' + node.attrs.tex + '$']; },
      renderText({ node }) { return '$' + node.attrs.tex + '$'; },
      addInputRules() { return [new InputRule({ find: /\$([^$\n]+)\$$/, handler: ({ state, range, match }) => {
        const tex = match[1].trim(); if (!tex) return null;
        state.tr.replaceWith(range.from, range.to, this.type.create({ tex }));
      } })]; },
      addNodeView() { return ({ node, getPos, editor: instance }) => {
        let current = node; const dom = element('span', 'rich-inline-math'); dom.contentEditable = 'false'; dom.title = '双击编辑公式';
        function paint() { if (window.katex) window.katex.render(current.attrs.tex, dom, { throwOnError: false }); else dom.textContent = '$' + current.attrs.tex + '$'; }
        dom.ondblclick = () => options.composer ? compose('math', null, current, getPos()) : fieldDialog('编辑公式', [{ name: 'tex', label: 'LaTeX', value: current.attrs.tex }], values => {
          const tex = formula(values.tex); const position = getPos(); if (typeof position === 'number') instance.view.dispatch(instance.state.tr.setNodeMarkup(position, undefined, { ...current.attrs, tex }));
        });
        paint(); return { dom, update(next) { if (next.type !== current.type) return false; current = next; paint(); return true; }, ignoreMutation() { return true; } };
      }; },
    });
    const step = Node.create({ name: 'stepBreak', group: 'block', atom: true,
      addAttributes() { return { raw: { default: '--' } }; },
      parseHTML() { return [{ tag: 'div[data-blog-step]' }]; },
      renderHTML() { return ['div', { 'data-blog-step': '', class: 'rich-step-break', contenteditable: 'false' }, '下一步显示']; },
      renderText({ node }) { return node.attrs.raw || '--'; },
    });
    const imageDrop = createImageDropHandlers({ bookmark, onUpload: options.onUpload,
      onStatus: message => { status.textContent = message; } });
    const span = name => ({ default: 1, parseHTML: element => {
      const value = Number(element.getAttribute(name));
      return Number.isInteger(value) && value > 0 && value <= 100 ? value : 1;
    } });
    const simpleCell = extension => extension.extend({
      content: 'paragraph+',
      addAttributes() { return { ...this.parent?.(), colspan: span('colspan'), rowspan: span('rowspan'), colwidth: { default: null, parseHTML: () => null } }; },
    });
    return new Editor({
      element: surface, content: { type: 'doc', content },
      extensions: [StarterKit.configure({ underline: false, trailingNode: false, listItem: false, codeBlock: false, link: { openOnClick: false, autolink: false } }), provenance, rawBlock, math, step, BlogCodeBlock,
        columns, column, BlogImage.configure({ allowBase64: false, editPhoto: options.composer && ((node, pos) => compose('album', null, node, pos)) }),
        Table.configure({ resizable: false, allowTableNodeSelection: true }), TableRow, simpleCell(TableHeader), simpleCell(TableCell),
        ListItem.extend({ content: 'paragraph (bulletList | orderedList | taskList)?' }),
        TaskList, TaskItem.extend({ content: 'paragraph (bulletList | orderedList | taskList)?' }).configure({ nested: true })],
      editorProps: {
        transformPastedHTML: sanitizePastedHTML,
        attributes: { class: 'rich-prose', role: 'textbox', 'aria-label': '正文编辑器', 'aria-multiline': 'true', 'data-placeholder': '开始写作，或输入 / 插入内容…', spellcheck: 'false' },
        handleDOMEvents: {
          ...imageDrop.handleDOMEvents,
          copy: (_, event) => blocks?.clipboard('copy', event) || false,
          cut: (_, event) => blocks?.clipboard('cut', event) || false,
          paste: (_, event) => blocks?.clipboard('paste', event) || false,
          compositionend: () => { refreshAfterInput(); return false; },
          input: () => { refreshAfterInput(); return false; },
          keyup: () => { refreshAfterInput(); return false; },
        },
        handleKeyDown: (view, event) => {
          if (event.isComposing || view.composing) return false;
          if (blocks?.keydown(event)) return true;
          if (handleListBoundaryBackspace(view, event)) return true;
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); command('link'); return true; }
          if (editor?.isActive('table') && event.key === 'Enter') {
            event.preventDefault(); editor.commands.goToNextCell(); return true;
          }
          if (slash?.picker.keydown(event)) return true;
          return false;
        },
        handlePaste: (view, event) => {
          const files = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith('image/'));
          if (editor?.isActive('table')) {
            const text = event.clipboardData?.getData('text/plain') || '';
            if (text) { event.preventDefault(); view.dispatch(view.state.tr.insertText(text.replace(/\r?\n/g, ' '))); return true; }
            if (files.length) { event.preventDefault(); status.textContent = '请在表格外插入图片。'; return true; }
          }
          if (!files.length) return false;
          event.preventDefault(); const mark = bookmark(); options.onUpload?.(files, mark); return true;
        },
        handleDrop: imageDrop.handleDrop,
        handleDoubleClickOn: (view, position, node, nodePos) => {
          if (node.type.name !== 'image') return false;
          fieldDialog('编辑图片', [{ name: 'src', label: '图片地址', value: node.attrs.src }, { name: 'alt', label: '图片说明', value: node.attrs.alt || '' }], values => {
            const url = safeUrl(values.src, true); if (!url) throw new Error('请输入有效的图片地址。');
            view.dispatch(view.state.tr.setNodeMarkup(nodePos, undefined, { ...node.attrs, src: url, alt: values.alt }));
          }); return true;
        },
      },
      onTransaction: ({ transaction }) => {
        if (transaction.docChanged) for (const mark of bookmarks) if (mark.session === session) {
          // A pending upload at a caret must remain a caret. Mapping the two
          // equal endpoints with opposite biases turns subsequent typing into
          // a selection that the eventual image insertion would overwrite.
          for (const map of transaction.mapping.maps) {
            if (mark.from === mark.to) mark.from = mark.to = map.map(mark.from, 1);
            else {
              let replaced = false;
              map.forEach((from, to) => {
                if ((from < mark.to && to > mark.from) || (from === to && from > mark.from && from < mark.to)) replaced = true;
              });
              mark.from = map.map(mark.from, -1); mark.to = map.map(mark.to, 1);
              // If the user already edited the selected upload target, preserve
              // their new words and insert after them instead of replacing them.
              if (replaced) mark.from = mark.to;
            }
          }
        }
      },
      onUpdate: () => { emitChange(); updateSlash(); updateUI(); },
      onSelectionUpdate: () => { updateSlash(); updateUI(); },
      onFocus: updateUI,
      onBlur: () => { cancelAnimationFrame(floatingFrame); floatingFrame = requestAnimationFrame(() => { if (!root.contains(document.activeElement)) bubble.hidden = true; }); },
    });
  }

  function updateUI() {
    if (!editor || !api.ready) return;
    let heading = 'paragraph'; for (let level = 1; level <= 4; level++) if (editor.isActive('heading', { level })) heading = 'heading' + level;
    toolbarSelect.value = heading;
    points.hidden = currentKind !== 'doc';
    if (!points.hidden) {
      const count = pointRanges(editor.state.selection).length;
      points.disabled = count < 2;
      points.title = points.disabled ? '将光标放在有多句话的正文段落中' : '将整段拆成 ' + count + ' 个要点，可用 Ctrl+Z 撤销';
    }
    root.querySelectorAll('[data-command]').forEach(node => {
      const action = node.dataset.command;
      node.classList.toggle('is-active', editor.isActive(action));
      if (['bold', 'italic', 'strike', 'code', 'bulletList', 'orderedList', 'taskList', 'blockquote'].includes(action)) node.setAttribute('aria-pressed', String(editor.isActive(action)));
      if (action === 'undo') node.disabled = !editor.can().undo();
      if (action === 'redo') node.disabled = !editor.can().redo();
    });
    tableTools.hidden = !isInTable(editor.state);
    for (const action of ['mergeCells', 'splitCell']) {
      tableTools.querySelector('[data-command="' + action + '"]').disabled = tableTools.hidden || !editor.can()[action]();
    }
    const selected = editor.state.selection;
    bubble.hidden = selected.empty || selected instanceof CellSelection || !editor.isFocused || !!slash || !!blocks?.active || !!selected.node || editor.isActive('codeBlock');
    if (!bubble.hidden) {
      positionBubble(root, toolbar, bubble, editor.view.coordsAtPos(selected.from), editor.view.coordsAtPos(selected.to));
    }
  }
  function refreshAfterInput() {
    cancelAnimationFrame(inputFrame);
    inputFrame = requestAnimationFrame(() => { if (alive && api.ready) { updateSlash(); updateUI(); } });
  }
  function closeSlash() {
    const picker = slash?.picker;
    slash = null;
    picker?.close();
  }
  function dismissSlash(escape) {
    if (!slash) return;
    const { from, query, anchor } = slash;
    if (!anchor) dismissedSlash = { from, query };
    closeSlash();
    if (escape && anchor) editor.view.focus();
  }
  function pickerFor(anchor) {
    bubble.hidden = true;
    return createPicker({ root, toolbar, menu, editor, kind: currentKind, anchor, choose: chooseSlash, dismiss: dismissSlash, composer: options.composer });
  }
  function openBlockInsert(index, anchor, replaceEmpty = false, scope = 0) {
    if (!api.ready || !editor || index < 0) return;
    const base = editor.state.doc.resolve(scope);
    if (index > base.parent.childCount) return;
    const same = slash?.anchor === anchor;
    closeSlash();
    if (same) { editor.view.focus(); return; }
    const to = base.posAtIndex(index, base.depth);
    const replace = replaceEmpty ? base.parent.child(index - 1) : null;
    const target = { blockGap: true, from: to - (replace?.nodeSize || 0), to, replace };
    slash = { anchor, target, picker: pickerFor(anchor) };
    slash.picker.update('');
    slash.picker.focus();
  }
  function updateSlash() {
    if (!editor || !api.ready || blocks?.active || editor.view.composing || slash?.anchor) return;
    const { $from, empty } = editor.state.selection;
    if (!empty || ![1, 3].includes($from.depth) || ($from.depth === 3 && $from.node(2).type.name !== 'column') ||
        !$from.parent.isTextblock || editor.isActive('codeBlock')) {
      closeSlash(); dismissedSlash = null; return;
    }
    const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc');
    const match = before.match(/^[\/／]([^/／\n]{0,24})$/);
    if (!match) { closeSlash(); dismissedSlash = null; return; }
    const query = match[1].trim().toLowerCase();
    if (dismissedSlash?.from === $from.start() && dismissedSlash.query === query) { closeSlash(); return; }
    dismissedSlash = null;
    slash ||= { picker: pickerFor() };
    Object.assign(slash, { from: $from.start(), to: $from.pos, query });
    slash.picker.update(query, $from.pos);
  }
  function chooseSlash(action) {
    if (!slash || !editor) return;
    const { from, to, target } = slash;
    closeSlash();
    if (target) return command(action, target);
    const { $from } = editor.state.selection;
    // Replace just the triggering line in a single history event. If other
    // text follows the query, keep it and format the existing block in place.
    if (to === $from.end()) {
      return command(action, { blockGap: true, from: $from.before(), to: $from.after(), replace: $from.parent });
    }
    editor.chain().focus().deleteRange({ from, to }).run();
    command(action);
  }
  function command(action, target) {
    if (!api.ready || !editor) return false;
    closeSlash();
    if (action === 'splitPoints') return currentKind === 'doc' && !target && splitPoints(editor);
    const point = editor.state.doc.resolve(target?.from ?? editor.state.selection.from);
    if (point.depth >= 2 && point.node(2).type.name === 'column' && ['columns', 'stepBreak'].includes(action)) {
      status.textContent = '双栏和课件分步需要放在当前双栏外。'; return false;
    }
    if (options.composer && ['math', 'plot', 'columns', 'album', 'lab', 'template'].includes(action)) {
      if (!target && (editor.isActive('codeBlock') || (action !== 'math' && editor.isActive('table')))) {
        status.textContent = '请先把光标移到普通段落，再插入内容。'; return false;
      }
      const { node, from } = editor.state.selection;
      if (!target && node && ['rawBlock', 'image', 'inlineMath'].includes(node.type.name) &&
          options.composer.identify(serializeNode(node.toJSON())) === action) {
        return compose(action, null, node, from);
      }
      return compose(action, target);
    }
    if (target && !['image', 'math', 'link'].includes(action)) return putBlocks(editor, target, [newBlock(action, editor.schema)]);
    if (!target && editor.isActive('table') && ['table', 'image', 'raw', 'stepBreak', 'horizontalRule', 'codeBlock', 'blockquote', 'bulletList', 'orderedList', 'taskList'].includes(action)) {
      status.textContent = '表格单元格支持文字、格式和链接；请在表格外插入其他内容。'; return false;
    }
    const chain = editor.chain().focus();
    const simple = { bold: 'toggleBold', italic: 'toggleItalic', strike: 'toggleStrike', code: 'toggleCode', paragraph: 'setParagraph',
      bulletList: 'toggleBulletList', orderedList: 'toggleOrderedList', taskList: 'toggleTaskList', blockquote: 'toggleBlockquote', codeBlock: 'toggleCodeBlock',
      horizontalRule: 'setHorizontalRule', undo: 'undo', redo: 'redo', addRow: 'addRowAfter', deleteRow: 'deleteRow', addColumn: 'addColumnAfter', deleteColumn: 'deleteColumn', deleteTable: 'deleteTable' };
    if (action === 'mergeCells' || action === 'splitCell') return chain[action]().run();
    if (simple[action]) return chain[simple[action]]().run();
    if (/^heading[1-6]$/.test(action)) return chain.toggleHeading({ level: Number(action.slice(-1)) }).run();
    if (action === 'table') return chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    if (action === 'stepBreak') return currentKind === 'doc' && chain.insertContent([{ type: 'stepBreak' }, { type: 'paragraph' }]).run();
    if (action === 'raw') return chain.insertContent([newBlock('raw', editor.schema), { type: 'paragraph' }]).run();
    if (action === 'image') {
      const mark = Object.assign(bookmark(), target);
      if (options.onImage) options.onImage(mark);
      else fieldDialog('插入图片', [{ name: 'src', label: '图片地址', value: '' }, { name: 'alt', label: '图片说明', value: '' }], values => {
        const url = safeUrl(values.src, true);
        if (!url) throw new Error('请输入有效的图片地址。');
        const image = { type: 'image', attrs: { src: url, alt: values.alt } };
        if (target) putBlocks(editor, mark, [image]);
        else if (restoreBookmark(mark)) editor.chain().focus().insertContent([image, { type: 'paragraph' }]).run();
      }, mark);
      return true;
    }
    if (action === 'link') {
      const mark = Object.assign(bookmark(), target);
      const href = target ? '' : editor.getAttributes('link').href || '';
      const addText = target || (editor.state.selection.empty && !href);
      const fields = [{ name: 'href', label: href ? '链接地址（留空移除）' : '链接地址', value: href }];
      if (addText) fields.push({ name: 'text', label: '显示文字（可选）' });
      fieldDialog(addText ? '插入链接' : '设置链接', fields, values => {
        const url = values.href.trim() ? safeUrl(values.href) : '';
        if (url === null || (!url && !href)) throw new Error('请输入有效的链接地址。');
        if (addText) {
          const link = { type: 'text', text: values.text.trim() || url, marks: [{ type: 'link', attrs: { href: url } }] };
          if (target) putBlocks(editor, mark, [{ type: 'paragraph', content: [link] }]);
          else if (restoreBookmark(mark)) editor.chain().focus().insertContent(link).run();
        } else if (restoreBookmark(mark)) {
          const next = editor.chain().focus().extendMarkRange('link');
          if (url) next.setLink({ href: url }).run();
          else next.unsetLink().run();
        }
      }, mark);
      return true;
    }
    if (action === 'math') { const mark = Object.assign(bookmark(), target); fieldDialog('插入公式', [{ name: 'tex', label: 'LaTeX', value: '' }], values => {
      const tex = formula(values.tex); if (!tex) throw new Error('请输入公式。');
      const math = { type: 'inlineMath', attrs: { tex } };
      if (target) putBlocks(editor, mark, [{ type: 'paragraph', content: [math] }]);
      else if (restoreBookmark(mark)) editor.chain().focus().insertContent(math).run();
    }, mark); return true; }
    return false;
  }
  function fieldDialog(title, fields, apply, mark) {
    const expected = session;
    const dialog = element('dialog', 'rich-dialog'); const form = element('form'); const heading = element('h3', '', title);
    const message = element('p', 'rich-dialog-error'); message.setAttribute('role', 'alert');
    form.append(heading); const inputs = {};
    fields.forEach(field => { const label = element('label', '', field.label); const input = element('input'); input.type = 'text'; input.value = field.value || ''; label.append(input); form.append(label); inputs[field.name] = input; });
    const actions = element('div', 'rich-dialog-actions'); const cancel = element('button', 'rich-button', '取消'); cancel.type = 'button'; const save = element('button', 'rich-button is-primary', '确定'); save.type = 'submit';
    actions.append(cancel, save); form.append(message, actions); dialog.append(form); root.append(dialog);
    const close = () => { bookmarks.delete(mark); dialog.close?.(); dialog.remove(); if (expected === session) focus(); };
    cancel.onclick = close; dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    form.onsubmit = event => { event.preventDefault(); if (expected !== session || !alive) { close(); return; } try { apply(Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]))); close(); } catch (error) { message.textContent = error.message; } };
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    Object.values(inputs)[0]?.focus();
  }
  function destroy() {
    dragCleanups.forEach(clear => clear());
    closeSlash();
    blocks?.destroy(); blocks = null;
    if (!alive) return; alive = false; session++; generation++; api.ready = false;
    bookmarks.clear(); cancelAnimationFrame(floatingFrame); cancelAnimationFrame(inputFrame); editor?.destroy(); root.remove();
  }
  return api;
}

window.BlogRichEditor = { create };
