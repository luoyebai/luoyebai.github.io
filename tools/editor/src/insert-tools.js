import { createTable } from '@tiptap/extension-table';
import { Selection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';

const paths = {
  insert: 'M12 5v14M5 12h14',
  more: 'M5 12h.8M11.6 12h.8M18.2 12h.8',
  search: 'M17 10.5A6.5 6.5 0 1 1 4 10.5a6.5 6.5 0 1 1 13 0M15.5 15.5 21 21',
  bold: 'M6 4h8a4 4 0 0 1 0 8H6V4Zm0 8h9a4 4 0 0 1 0 8H6v-8Z',
  italic: 'M11 4h9M4 20h9M15.5 4l-7 16',
  strike: 'M18.5 7c-1-4-12-5-12 0 0 1.5 1 2.4 3 3M3 12h18M15 14c5 1.5 2.5 6-3 6-3 0-5.5-.9-6.5-3.5',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  link: 'M9.5 14.5l5-5M10.5 6l2-2a5.3 5.3 0 0 1 7.5 7.5l-2 2m-4.5 4.5-2 2A5.3 5.3 0 0 1 4 12.5l2-2',
  undo: 'M9 4 3 10l6 6M4 10h10a6 6 0 0 1 6 6v3',
  redo: 'm15 4 6 6-6 6m5-6H10a6 6 0 0 0-6 6v3',
  paragraph: 'M4 8V5h16v3M12 5v14m-4 0h8',
  heading1: 'M3 5v14M12 5v14M3 12h9m4 1 3-2v8m-2 0h4',
  heading2: 'M3 5v14M12 5v14M3 12h9m4 1c.5-3 5-3 5 0 0 2-5 4-5 6h5',
  heading3: 'M3 5v14M12 5v14M3 12h9m4 0c2-3 7 0 3 3 4 2-1 6-3 3m2-3h1',
  heading4: 'M3 5v14M12 5v14M3 12h9m8 7v-8l-4 5h6',
  bulletList: 'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
  splitPoints: 'M3 5h6M3 9h4M5 13v4q0 2 2 2h2m-2-2 2 2-2 2M13 5h8m-8 7h8m-8 7h8',
  orderedList: 'M10 6h11M10 12h11M10 18h11M2.5 5 4 4v5m-1.5 6c0-2 3.5-2 3.5 0 0 1.7-3.5 3-3.5 5H6',
  taskList: 'M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9M9 11l3 3 9-10',
  blockquote: 'M10 5H4v7h5c0 3-1 5-4 7m15-14h-6v7h5c0 3-1 5-4 7',
  codeBlock: 'M3 4h18v16H3zM7 9l3 3-3 3m6 0h4',
  table: 'M3 5h18v14H3zM3 10h18M3 14.5h18M9 10v9m6-9v9',
  image: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 17l5-5 3 3 5-6 5 6M8 8h.1',
  math: 'M17 5c-3-3-5 0-6 5l-2 7c-.5 3-2 4-5 2M5 10h10m0 4 6 6m0-6-6 6',
  plot: 'M4 3v17h17M5 15l5-6 4 3 7-8',
  lab: 'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10',
  template: 'M3 4h18v16H3zM3 9h18M9 9v11M13 13h4m-4 3h3',
  columns: 'M3 4h18v16H3zM12 4v16M6 8h3M6 12h3M15 8h3M15 12h3',
  album: 'M3 7v13h14M7 3h14v13H7zM8 14l4-5 3 3 2-2 4 4',
  horizontalRule: 'M3 12h18',
  raw: 'M12 11v5m0-9v.4M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0',
  stepBreak: 'M4 5v14l11-7L4 5Zm15 0v14',
};
export function icon(name) {
  if (!paths[name]) return null;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}

const groups = [
  ['文本', [
    ['paragraph', '正文', '普通段落', 'text p'],
    ['heading1', '一级标题', 'H1', '大标题 #'],
    ['heading2', '二级标题', 'H2', '章节标题 ##'],
    ['heading3', '三级标题', 'H3', '小标题 ###'],
    ['heading4', '四级标题', 'H4', '####'],
  ]],
  ['列表与引用', [
    ['bulletList', '无序列表', '项目符号', 'ul -'],
    ['orderedList', '有序列表', '编号', 'ol 1.'],
    ['taskList', '待办列表', '可勾选', 'todo checklist 任务 清单 []'],
    ['blockquote', '引用', '引文', 'quote >'],
  ]],
  ['内容块', [
    ['table', '表格', '3 行 × 3 列'],
    ['image', '图片', '图库或上传', 'img 照片'],
    ['link', '链接', '网址和显示文字', 'url 超链接'],
    ['codeBlock', '代码块', '语法高亮', '多行代码'],
    ['math', '公式', 'LaTeX 实时预览', '数学'],
    ['plot', '交互实验', '变量、曲线和滑块', '实验室 chart 函数'],
    ['lab', '实验室', '嵌入交互场景', '三维 3d 机械臂 步态 坐标系 轨迹 pid 倒立摆 滤波 路径'],
    ['template', '模板库', '保存与复用内容块', '片段 snippet 模版 收藏'],
    ['columns', '双栏排版', '图文或左右对照', '并排 多栏 布局'],
    ['album', '图片与图组', '裁剪、尺寸、批量排版', '照片 批量 图注 gallery'],
    ['horizontalRule', '分隔线', '分隔正文', 'hr divider ---'],
    ['raw', '提示框', '特殊块', 'note callout'],
    ['stepBreak', '分步显示', '课件逐步展开', 'slide'],
  ]],
];

const note = { type: 'rawBlock', attrs: { label: '提示框', raw: '::: note 提示\n在这里填写内容\n:::' } };
export function newBlock(action, schema) {
  if (action === 'table') return createTable(schema, 3, 3, true).toJSON();
  if (action === 'raw') return note;
  if (action.startsWith('heading')) return { type: 'heading', attrs: { level: Number(action.slice(-1)) } };
  return schema.nodes[action].createAndFill().toJSON();
}

// Insert at a top-level boundary without creating a temporary paragraph while
// the picker or an asynchronous upload is pending. An updated target is safe
// to replace only when it still describes a single, untouched editor block.
export function putBlocks(editor, target, nodes) {
  if (!nodes.length) return false;
  const { state, schema, view } = editor;
  const from = state.doc.resolve(target.from);
  const to = state.doc.resolve(target.to);
  const inColumn = from.parent.type.name === 'column' && from.sameParent(to);
  const canReplace = target.replace && (!from.depth || inColumn) && from.nodeAfter === target.replace && from.pos + target.replace.nodeSize === to.pos;
  const end = to.depth && !inColumn ? to.after(1) : to.pos;
  const start = canReplace ? from.pos : end;
  const items = nodes.map(node => schema.nodeFromJSON(node));
  const last = items.at(-1);
  // Keep a text caret after atomic content, including a run of images.
  if (last.isAtom && !state.doc.resolve(end).nodeAfter?.isTextblock) items.push(schema.nodes.paragraph.create());
  const tr = closeHistory(state.tr).replaceWith(start, end, items);
  let cursor = start;
  if (last.isAtom) cursor = start + items.slice(0, nodes.length).reduce((size, node) => size + node.nodeSize, 0);
  else if (items.length === 1 && last.isTextblock) cursor = start + last.nodeSize - 1;
  const selection = Selection.findFrom(tr.doc.resolve(cursor), 1, true);
  if (selection) tr.setSelection(selection);
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

function limits(root, toolbar) {
  const box = root.getBoundingClientRect();
  const pane = root.closest('.rich-pane')?.getBoundingClientRect() || box;
  const viewport = window.visualViewport;
  return {
    left: box.left, top: box.top, width: box.width,
    minY: Math.max(pane.top, toolbar.getBoundingClientRect().bottom, viewport?.offsetTop || 0) + 6,
    maxY: Math.min(pane.bottom, viewport ? viewport.height + viewport.offsetTop : window.innerHeight) - 6,
  };
}

export function positionBubble(root, toolbar, bubble, start, end) {
  const { left, top, width, minY, maxY } = limits(root, toolbar);
  const x = (start.left + end.left) / 2 - left - bubble.offsetWidth / 2;
  const above = start.top - bubble.offsetHeight - 7;
  const y = above >= minY ? above : end.bottom + 7;
  bubble.hidden = y + bubble.offsetHeight > maxY || y < minY;
  bubble.style.left = Math.max(4, Math.min(width - bubble.offsetWidth - 4, x)) + 'px';
  bubble.style.top = (y - top) + 'px';
}

let serial = 0;
export function createPicker({ root, toolbar, menu, editor, kind, anchor, choose, dismiss, composer }) {
  const id = 'rich-menu-' + (++serial);
  const pane = root.closest('.rich-pane');
  const list = document.createElement('div');
  list.className = 'rich-insert-options';
  list.id = id;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', '插入内容');
  let owner = editor.view.dom;
  let buttons = [], active = -1, lastQuery = null, caret = 0;
  if (anchor) {
    const label = document.createElement('label');
    label.className = 'rich-insert-search';
    owner = document.createElement('input');
    owner.type = 'text';
    owner.autocomplete = 'off';
    owner.placeholder = '搜索内容块';
    owner.setAttribute('aria-label', '搜索内容块');
    owner.setAttribute('role', 'combobox');
    owner.setAttribute('aria-expanded', 'true');
    owner.addEventListener('input', () => update(owner.value));
    owner.addEventListener('keydown', keydown);
    label.append(icon('search'), owner);
    menu.append(label);
    anchor.setAttribute('aria-expanded', 'true');
  }
  owner.setAttribute('aria-controls', id);
  menu.append(list);
  menu.hidden = false;

  function select(index, scroll = false) {
    buttons[active]?.classList.remove('is-active');
    buttons[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const button = buttons[index];
    if (!button) { owner.removeAttribute('aria-activedescendant'); return; }
    button.classList.add('is-active');
    button.setAttribute('aria-selected', 'true');
    owner.setAttribute('aria-activedescendant', button.id);
    if (scroll) {
      const box = list.getBoundingClientRect();
      const item = button.getBoundingClientRect();
      if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom;
      else if (item.top < box.top) list.scrollTop -= box.top - item.top;
    }
  }
  function keydown(event) {
    if (event.isComposing || event.keyCode === 229) return false;
    const count = buttons.length;
    if (event.key === 'Escape') dismiss(true);
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (count) select((active + (event.key === 'ArrowDown' ? 1 : -1) + count) % count, true);
    } else if (event.key === 'Enter' && count) buttons[active].click();
    else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }
  function position(event) {
    const { left, top, width, minY, maxY } = limits(root, toolbar);
    const coords = anchor ? anchor.getBoundingClientRect() : editor.view.coordsAtPos(caret);
    if (event?.type === 'scroll' && !toolbar.contains(anchor) && (coords.bottom < minY || coords.top > maxY)) {
      dismiss(false);
      return;
    }
    const above = coords.top - minY - 6;
    const below = maxY - coords.bottom - 6;
    const upward = below < 280 && above > below;
    const space = Math.max(100, upward ? above : below);
    menu.style.maxHeight = Math.min(380, space) + 'px';
    const y = upward ? coords.top - 6 - menu.offsetHeight : coords.bottom + 6;
    menu.style.left = Math.max(4, Math.min(width - menu.offsetWidth - 4, coords.left - left)) + 'px';
    menu.style.top = Math.max(minY - top, Math.min(maxY - menu.offsetHeight, y) - top) + 'px';
  }
  function update(filter, to) {
    const query = filter.trim().toLowerCase();
    caret = to;
    if (lastQuery === query) { position(); return; }
    lastQuery = query;
    buttons = [];
    list.replaceChildren();
    list.scrollTop = 0;
    for (const [name, entries] of groups) {
      const matches = entries.filter(([action, ...details]) =>
        (kind === 'doc' || action !== 'stepBreak') &&
        (composer || !['plot', 'columns', 'album', 'lab', 'template'].includes(action)) &&
        (!query || [action, ...details].join(' ').toLowerCase().includes(query)));
      if (!matches.length) continue;
      const heading = document.createElement('div');
      heading.className = 'rich-insert-heading';
      heading.textContent = name;
      heading.setAttribute('aria-hidden', 'true');
      list.append(heading);
      for (const [action, label, hint] of matches) {
        const index = buttons.length;
        const item = document.createElement('button');
        item.type = 'button';
        item.id = id + '-' + index;
        item.className = 'rich-slash-item';
        item.dataset.insert = action;
        item.tabIndex = -1;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', 'false');
        const title = document.createElement('strong');
        title.textContent = label;
        const detail = document.createElement('span');
        detail.textContent = hint;
        item.append(icon(action), title, detail);
        item.onmousedown = event => event.preventDefault();
        item.onmousemove = () => { if (index !== active) select(index); };
        item.onclick = () => choose(action);
        buttons.push(item);
        list.append(item);
      }
    }
    if (!buttons.length) {
      const message = document.createElement('p');
      message.className = 'rich-menu-empty';
      message.textContent = '没有匹配的内容块';
      list.append(message);
    }
    select(0);
    position();
  }
  // Capture outside presses so an editor selection change cannot leave an
  // anchored picker open. Keep keyboard, IME and touch focus inside its input.
  function outside(event) {
    if (event.type === 'focusin' && owner.contains(event.target)) return;
    if (!menu.contains(event.target) && !anchor?.contains(event.target)) dismiss(false);
  }
  function close() {
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('focusin', outside, true);
    window.removeEventListener('resize', position);
    pane?.removeEventListener('scroll', position);
    window.visualViewport?.removeEventListener('resize', position);
    owner.removeAttribute('aria-controls');
    owner.removeAttribute('aria-activedescendant');
    anchor?.setAttribute('aria-expanded', 'false');
    menu.hidden = true;
    menu.replaceChildren();
  }
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('focusin', outside, true);
  window.addEventListener('resize', position);
  pane?.addEventListener('scroll', position, { passive: true });
  window.visualViewport?.addEventListener('resize', position);
  return { keydown, update, close, focus: () => { if (anchor) owner.focus({ preventScroll: true }); } };
}
