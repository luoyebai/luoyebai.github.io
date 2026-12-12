import { Selection } from '@tiptap/pm/state';
import { serializeNode } from './markdown.js';
import {
  copyBlocks, deleteBlocks, duplicateBlocks, moveBlocks, pasteBlocks, pasteInternal, rememberNativeCopy, writeBlocks,
} from './block-ops.js';

const paths = {
  add: 'M12 5v14M5 12h14',
  template: 'M5 3h14v18l-7-5-7 5z',
  copy: 'M9 9h11v12H9zM15 6V3H4v12h2',
  cut: 'M5 4a3 3 0 1 1 0 6a3 3 0 1 1 0-6M5 14a3 3 0 1 1 0 6a3 3 0 1 1 0-6M7.5 8.5 20 20M7.5 15.5 20 4',
  paste: 'M8 5H5v16h14V5h-3M8 3h8v4H8zM9 12h6m-6 4h4',
  duplicate: 'M9 9h12v12H9zM15 6V3H3v12h3m9-3v6m-3-3h6',
  up: 'M12 20V4M5 11l7-7 7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
  remove: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  cancel: 'm6 6 12 12m0-12L6 18',
  grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
};
const actions = [
  ['copy', '复制', 'Ctrl+C'], ['cut', '剪切', 'Ctrl+X'], ['paste', '粘贴', 'Ctrl+V'],
  ['duplicate', '创建副本', 'Ctrl+D'], ['up', '上移', 'Alt+↑'], ['down', '下移', 'Alt+↓'],
  ['add', '在下方插入'], ['template', '存为模板'], ['remove', '删除', 'Delete'], ['cancel', '取消选择', 'Esc'],
];
const hint = '输入 / 插入内容 · 点击左侧六点选择块，Shift 连选，Ctrl 或 ⌘ 多选';
const range = (a, b) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => Math.min(a, b) + i);

function control(id, text, title = text) {
  const el = document.createElement('button');
  el.type = 'button'; el.dataset.blockAction = id;
  el.title = title; el.setAttribute('aria-label', text);
  // All paths are local constants. No user content is interpolated.
  el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[id] + '"/></svg>';
  return el;
}

// The gutter is a sibling of the editable DOM. It never enters a saved document,
// a ProseMirror selection, the clipboard or a special block's sandbox.
export function mountBlockControls({ editor, root, surface, toolbar, status, bubble, closeSlash, openBlockInsert,
  bookmark, onUpload, onTemplate }) {
  const prose = editor.view.dom;
  const doc = prose.ownerDocument;
  const pane = root.closest('#richPane');
  const layer = document.createElement('div');
  layer.className = 'block-layer';
  const marker = document.createElement('div');
  marker.className = 'block-drop'; marker.hidden = true;
  const dock = document.createElement('div');
  dock.className = 'block-dock'; dock.hidden = true;
  dock.setAttribute('role', 'toolbar'); dock.setAttribute('aria-label', '所选块操作');
  const count = document.createElement('span');
  count.setAttribute('role', 'status'); dock.append(count);
  const tools = {};
  for (const [name, label, key] of actions) {
    if (name === 'template' && !onTemplate) continue;
    const button = control(name, label, key ? label + ' (' + key + ')' : label);
    const caption = document.createElement('span'); caption.textContent = label;
    button.append(caption); tools[name] = button; dock.append(button);
  }
  const notice = document.createElement('div');
  notice.className = 'block-notice'; notice.hidden = true; notice.setAttribute('role', 'status');
  surface.append(layer, marker); toolbar.append(dock, notice); status.textContent = hint;
  let rows = [], indices = [], anchor = -1, lead = -1, hot = -1, drag = null;
  let scope = 0;
  const groups = new Map([[0, { rows }]]);
  const currentRows = () => groups.get(scope)?.rows || rows;
  let dead = false, frame = 0, scrolling = 0, timer = 0, version = 0;
  const cleanups = [];
  function on(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  }
  function say(text) {
    clearTimeout(timer); notice.textContent = text; notice.hidden = false;
    timer = setTimeout(() => { notice.hidden = true; }, 2000);
  }
  function newRow(index, column = 0) {
    const row = document.createElement('div');
    row.className = 'block-row'; row.dataset.blockIndex = String(index);
    const insert = control('add', '在第 ' + (index + 1) + ' 块下方插入', '在下方插入 · 按住 Shift 在上方插入');
    const grip = control('grip', '选择第 ' + (index + 1) + ' 块', '拖动排序 · Shift 连选 · Ctrl / ⌘ 多选');
    insert.tabIndex = grip.tabIndex = -1;
    if (column) {
      row.dataset.columnScope = column;
      grip.setAttribute('aria-label', '选择栏内第 ' + (index + 1) + ' 块');
      insert.hidden = true;
    }
    row.append(insert, grip); layer.append(row);
    return { row, grip, insert, top: 0, height: 0 };
  }
  function activeRow(index) {
    if (index === hot && rows[index]?.row.classList.contains('is-hot')) return;
    rows[hot]?.row.classList.remove('is-hot');
    hot = index;
    rows[hot]?.row.classList.add('is-hot');
  }
  function schedule() {
    if (!frame && !dead) frame = requestAnimationFrame(measure);
  }
  function measure() {
    frame = 0;
    const box = surface.getBoundingClientRect(), body = prose.getBoundingClientRect();
    const rects = [];
    // Fast path for long articles. A gap cursor/widget adds an extra child,
    // in which case ProseMirror provides the unambiguous top-level positions.
    if (prose.children.length === editor.state.doc.childCount) {
      for (const el of prose.children) rects.push(el.getBoundingClientRect());
    } else {
      editor.state.doc.forEach((_, pos) => rects.push(editor.view.nodeDOM(pos)?.getBoundingClientRect?.() || body));
    }
    layer.style.left = marker.style.left = (body.left - box.left) + 'px';
    layer.style.width = marker.style.width = body.width + 'px';
    // Scope is the document position just inside a column. Keep controls
    // outside contenteditable, measuring the actual block boxes in both lanes.
    const used = new Set([0]);
    editor.state.doc.forEach((node, pos) => {
      if (node.type.name !== 'columns') return;
      node.forEach((side, offset) => {
        const start = pos + offset + 2;
        const lane = editor.view.nodeDOM(start - 1)?.getBoundingClientRect?.();
        if (!lane) return;
        used.add(start);
        const group = groups.get(start) || { rows: [] };
        groups.set(start, group);
        group.left = lane.left - box.left; group.width = lane.width;
        group.top = lane.top - box.top; group.bottom = lane.bottom - box.top;
        while (group.rows.length > side.childCount) group.rows.pop().row.remove();
        side.forEach((_, relative, i) => {
          const rect = editor.view.nodeDOM(start + relative)?.getBoundingClientRect?.() || lane;
          const item = group.rows[i] || (group.rows[i] = newRow(i, start));
          item.top = rect.top - box.top; item.height = Math.max(18, rect.height);
          Object.assign(item.row.style, { top: item.top + 'px', height: item.height + 'px',
            width: rect.width + 'px', left: (rect.left - body.left) + 'px' });
        });
      });
    });
    for (const [key, group] of groups) if (!used.has(key)) {
      group.rows.forEach(item => item.row.remove()); groups.delete(key);
    }
    // A preceding edit can make a new left column reuse the old right
    // column's position. Preserve reading order for keyboard/AT controls.
    if (used.size > 1) {
      let previous = null;
      for (const key of used) if (key) for (const { row } of groups.get(key).rows) {
        if (previous && previous.nextElementSibling !== row) previous.after(row);
        previous = row;
      }
    }
    while (rows.length > rects.length) rows.pop().row.remove();
    for (const [i, rect] of rects.entries()) {
      const item = rows[i] || (rows[i] = newRow(i));
      const type = editor.state.doc.child(i).type.name;
      if (item.row.dataset.kind !== type) item.row.dataset.kind = type;
      const top = rect.top - box.top, height = Math.max(18, rect.height);
      if (item.top === top && item.height === height) continue;
      item.top = top; item.height = height;
      item.row.style.top = item.top + 'px';
      item.row.style.height = item.height + 'px';
    }
    if (!drag) activeRow(Math.min(editor.state.selection.$from.index(0), rows.length - 1));
    paint();
  }
  function paint() {
    const selected = new Set(indices);
    for (const [key, group] of groups) group.rows.forEach(({ row, grip }, i) => {
      const picked = key === scope && selected.has(i);
      if (grip.getAttribute('aria-pressed') !== String(picked)) {
        row.classList.toggle('is-picked', picked);
        grip.setAttribute('aria-pressed', String(picked));
      }
    });
    root.classList.toggle('has-blocks', !!indices.length);
    dock.hidden = !indices.length;
    if (!indices.length) return;
    count.textContent = '已选 ' + indices.length + ' 块';
    tools.up.disabled = indices[0] === 0;
    tools.down.disabled = indices.at(-1) === editor.state.doc.resolve(scope).parent.childCount - 1;
  }
  function clear() {
    if (!indices.length) { scope = 0; return; }
    version++; indices = []; anchor = lead = -1; scope = 0;
    paint();
  }
  function pick(next, start, end) {
    if (!next.length) { clear(); return; }
    closeSlash(); bubble.hidden = true; notice.hidden = true;
    version++; indices = next; anchor = start; lead = end;
    // Collapse an earlier text selection, so a block action cannot also edit it.
    if (!editor.state.selection.empty && !editor.state.selection.node) {
      const { tr, selection } = editor.state;
      editor.view.dispatch(tr.setSelection(Selection.near(selection.$from)));
    }
    editor.view.focus(); paint();
  }
  function toggle(i, e) {
    if (e.shiftKey && anchor >= 0) pick(range(anchor, i), anchor, i);
    else if (e.ctrlKey || e.metaKey || e.pointerType === 'touch' || e.pointerType === 'pen') {
      const next = indices.includes(i) ? indices.filter(x => x !== i) : [...indices, i].sort((a, b) => a - b);
      const last = next.includes(i) ? i : next.at(-1);
      pick(next, last, last);
    } else if (indices.length === 1 && indices[0] === i) clear();
    else pick([i], i, i);
  }
  function insert(gap, button) {
    const start = scope; clear(); openBlockInsert(gap, button, false, start);
  }
  function move(gap, destination = scope) {
    const origin = scope;
    const start = gap - indices.filter(i => i < gap).length, size = indices.length;
    if (moveBlocks(editor, indices, gap, origin, destination)) {
      if (origin === destination) {
        scope = origin;
        pick(range(start, start + size - 1), start, start + size - 1);
      } else say('已移动 ' + size + ' 块 · Ctrl+Z 撤销');
    } else if (origin !== destination) say('双栏和分步需放在栏外');
  }
  function clipboard(kind, event) {
    if (event.target?.closest?.('input, textarea, select, iframe')) return false;
    if (!indices.length) {
      if (kind === 'paste') return pasteInternal(editor, event);
      rememberNativeCopy(editor);
      return false;
    }
    if (kind === 'paste') {
      if (pasteBlocks(editor, indices, indices[0], event, scope)) { clear(); return true; }
      const files = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith('image/'));
      if (files.length) {
        // Insert after, never inside a table or over an image. A cancelled or
        // failed upload must leave all selected originals intact.
        event.preventDefault();
        if (!onUpload) { say('暂时无法上传图片'); return true; }
        const base = editor.state.doc.resolve(scope);
        const end = base.posAtIndex(indices.at(-1) + 1, base.depth);
        const mark = Object.assign(bookmark(), { blockGap: true, from: end, to: end });
        clear(); onUpload(files, mark); return true;
      }
      event.preventDefault(); say('没有可粘贴的内容'); return true;
    }
    if (copyBlocks(editor, indices, event, scope)) {
      const size = indices.length;
      if (kind === 'cut') deleteBlocks(editor, indices, scope);
      say((kind === 'cut' ? '已剪切 ' : '已复制 ') + size + ' 块');
    } else { event.preventDefault(); say('无法写入剪贴板，原文已保留'); }
    return true;
  }
  async function pasteFromButton() {
    const before = version;
    try {
      const values = {};
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) for (const type of item.types) {
          if (type === 'text/html' || type === 'text/plain') values[type] = await (await item.getType(type)).text();
        }
      } else values['text/plain'] = await navigator.clipboard.readText();
      if (dead || before !== version) return;
      if (!values['text/html'] && !values['text/plain']) return say('请使用 Ctrl+V 粘贴图片或文本');
      clipboard('paste', { clipboardData: { getData: type => values[type] || '' }, preventDefault() {} });
    } catch { if (!dead && before === version) say('请按 Ctrl+V 或 ⌘V 粘贴'); }
  }
  async function action(name) {
    if (dead || !indices.length) return;
    editor.view.focus();
    const before = version;
    switch (name) {
      case 'copy': case 'cut': {
        const size = indices.length;
        const ok = await writeBlocks(editor, indices, scope);
        if (dead || before !== version) return;
        if (!ok) return say(name === 'copy' ? '请按 Ctrl+C 或 ⌘C 复制' : '请按 Ctrl+X 或 ⌘X 剪切');
        if (name === 'cut') deleteBlocks(editor, indices, scope);
        say((name === 'cut' ? '已剪切 ' : '已复制 ') + size + ' 块'); break;
      }
      case 'paste': return pasteFromButton();
      case 'up': if (!tools.up.disabled) move(indices[0] - 1); break;
      case 'down': if (!tools.down.disabled) move(indices.at(-1) + 2); break;
      case 'duplicate': duplicateBlocks(editor, indices, scope); break;
      case 'add': insert(indices.at(-1) + 1, currentRows()[indices.at(-1)].grip); break;
      case 'remove': deleteBlocks(editor, indices, scope); break;
      case 'template': {
        const parent = editor.state.doc.resolve(scope).parent;
        onTemplate(indices.map(index => serializeNode(parent.child(index).toJSON())).join('\n\n'));
        break;
      }
      case 'cancel': clear(); break;
    }
  }
  function keydown(event) {
    const key = event.key.toLowerCase(), mod = event.ctrlKey || event.metaKey;
    const last = editor.state.doc.resolve(scope).parent.childCount - 1;
    if (event.altKey && event.shiftKey && key === 'b') {
      const pos = editor.state.selection.$from;
      scope = pos.depth >= 2 && pos.node(2).type.name === 'column' ? pos.start(2) : 0;
      const i = Math.min(editor.state.doc.resolve(scope).parent.childCount - 1, pos.index(scope ? 2 : 0));
      pick([i], i, i);
    } else if (!indices.length) return false;
    else if (key === 'escape') { stopDrag(); clear(); }
    else if (mod && key === 'a') pick(range(0, last), 0, last);
    else if (mod && key === 'd') action('duplicate');
    else if (key === 'delete' || key === 'backspace') action('remove');
    else if (key === 'arrowup' || key === 'arrowdown') {
      const delta = key === 'arrowup' ? -1 : 1;
      if (event.altKey) action(delta < 0 ? 'up' : 'down');
      else {
        const i = Math.max(0, Math.min(last, lead + delta));
        if (event.shiftKey) pick(range(anchor, i), anchor, i);
        else pick([i], i, i);
      }
      currentRows()[lead]?.row.scrollIntoView?.({ block: 'nearest' });
    } else if (key === 'enter' && event.shiftKey) insert(indices[0], currentRows()[indices[0]].grip);
    else if (key === 'enter' || key === '/') action('add');
    else {
      if (!['control','meta','shift','alt','capslock'].includes(key) && !(mod && ['c','x','v','s'].includes(key))) clear();
      return false;
    }
    event.preventDefault(); return true;
  }

  // One geometry snapshot per layout change. Scrolling only changes the surface
  // origin, so dragging a large selection never remeasures all blocks per frame.
  function nearest(y, gap = false, rows = groups.get(0).rows) {
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const { top, height } = rows[mid];
      const boundary = gap ? top + height / 2 : (top + height + (rows[mid + 1]?.top ?? Infinity)) / 2;
      if (y < boundary) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
  function stopDrag() {
    cancelAnimationFrame(scrolling); scrolling = 0;
    drag = null; marker.hidden = true; root.classList.remove('moving-blocks');
  }
  function positionDrag() {
    if (!drag?.moving) return;
    const box = surface.getBoundingClientRect();
    const y = drag.y - box.top, x = drag.clientX - box.left;
    if (drag.marquee) {
      const i = nearest(y, false, currentRows());
      if (i !== lead) pick(range(drag.start, i), drag.start, i);
      return;
    }
    const target = [...groups].find(([key, g]) => key && x >= g.left && x <= g.left + g.width && y >= g.top && y <= g.bottom);
    drag.destination = target?.[0] || 0;
    const dest = target?.[1];
    const lane = dest?.rows || rows;
    const i = drag.gap = nearest(y, true, lane);
    const left = lane[i - 1], right = lane[i];
    marker.style.left = dest ? (dest.left + 8) + 'px' : layer.style.left;
    marker.style.width = dest ? (dest.width - 16) + 'px' : layer.style.width;
    const before = left && left.top + left.height;
    const after = right && right.top;
    marker.style.top = (left && right ? (before + after) / 2 : (right ? after - 3 : before + 3)) + 'px';
    marker.hidden = false;
  }
  function autoScroll() {
    scrolling = 0;
    if (!drag?.moving || !pane) return;
    const box = pane.getBoundingClientRect(), top = box.top + toolbar.offsetHeight + 34;
    const speed = drag.y < top ? drag.y - top : Math.max(0, drag.y - box.bottom + 34);
    if (speed) {
      const old = pane.scrollTop;
      pane.scrollTop += Math.max(-18, Math.min(18, speed * .4));
      if (pane.scrollTop !== old) { positionDrag(); scrolling = requestAnimationFrame(autoScroll); }
    }
  }
  function startDrag(e) {
    if (e.button !== 0 || !rows.length || !editor.isEditable) return;
    const grip = e.target.closest('[data-block-action="grip"]');
    const gutter = e.target.classList.contains('rich-column') && e.clientX < e.target.getBoundingClientRect().left + 32;
    if (!grip && !gutter && (e.target !== surface || e.clientX >= prose.getBoundingClientRect().left)) return;
    const start = gutter ? editor.view.posAtDOM(e.target, 0) : Number(grip?.parentElement.dataset.columnScope || 0);
    if (scope !== start) { clear(); scope = start; }
    const i = grip ? Number(grip.parentElement.dataset.blockIndex) : nearest(e.clientY - surface.getBoundingClientRect().top, false, currentRows());
    e.preventDefault();
    drag = { pointer: e.pointerId, x: e.clientX, startY: e.clientY, start: i, marquee: !grip, moving: false };
    surface.setPointerCapture?.(e.pointerId);
  }
  function dragMove(e) {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.startY) < 5) return;
      drag.moving = true;
      if (drag.marquee || !indices.includes(drag.start)) pick([drag.start], drag.start, drag.start);
      root.classList.add('moving-blocks');
    }
    drag.y = e.clientY; drag.clientX = e.clientX; positionDrag();
    if (!scrolling) scrolling = requestAnimationFrame(autoScroll);
  }
  function endDrag(e) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const { start, moving, marquee, gap, destination } = drag;
    stopDrag();
    if (!moving) toggle(start, e);
    else if (!marquee) move(gap, destination);
  }
  on(surface, 'pointerdown', startDrag);
  on(surface, 'pointermove', e => {
    if (!drag && rows.length && e.pointerType !== 'touch') activeRow(nearest(e.clientY - surface.getBoundingClientRect().top));
  });
  on(doc, 'pointermove', dragMove);
  on(doc, 'pointerup', endDrag);
  on(doc, 'pointercancel', stopDrag);
  on(doc, 'pointerdown', e => {
    if (!layer.contains(e.target) && !dock.contains(e.target)) clear();
  }, true);
  on(layer, 'mousedown', e => e.preventDefault());
  on(layer, 'click', e => {
    const button = e.target.closest('button'); if (!button) return;
    const i = Number(button.parentElement.dataset.blockIndex);
    if (button.dataset.blockAction === 'add') insert(e.shiftKey ? i : i + 1, button);
    else if (e.detail === 0) {
      const start = Number(button.parentElement.dataset.columnScope || 0);
      if (start !== scope) { clear(); scope = start; }
      toggle(i, e);
    }
  });
  on(dock, 'mousedown', e => e.preventDefault());
  on(dock, 'click', e => { const button = e.target.closest('button'); if (button) action(button.dataset.blockAction); });
  on(dock, 'keydown', e => { if (e.key === 'Escape') { e.preventDefault(); action('cancel'); } });
  on(prose, 'focus', () => activeRow(Math.min(rows.length - 1, editor.state.selection.$from.index(0))));
  on(surface, 'load', schedule, true);
  const change = () => { version++; stopDrag(); clear(); schedule(); };
  const caret = () => { if (!drag) activeRow(Math.min(rows.length - 1, editor.state.selection.$from.index(0))); };
  editor.on('update', change); editor.on('selectionUpdate', caret);
  const observer = typeof ResizeObserver !== 'undefined' && new ResizeObserver(schedule);
  if (observer) { observer.observe(prose); observer.observe(surface); }
  on(window, 'resize', schedule);
  schedule();
  return {
    get active() { return !!indices.length; },
    keydown, clipboard,
    destroy() {
      dead = true; stopDrag(); clear(); clearTimeout(timer); cancelAnimationFrame(frame);
      observer?.disconnect?.(); editor.off('update', change); editor.off('selectionUpdate', caret);
      for (const cleanup of cleanups) cleanup();
      layer.remove(); marker.remove(); dock.remove(); notice.remove();
    },
  };
}
