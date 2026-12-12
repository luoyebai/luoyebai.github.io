import { isInTable, selectedRect, moveTableColumn, moveTableRow, TableMap } from '@tiptap/pm/tables';
import { closeHistory } from '@tiptap/pm/history';
import { Selection } from '@tiptap/pm/state';

// Resolve logical positions from TableMap, not DOM cellIndex. A merged cell
// can cover several positions and may have started on a previous row.
export function moveAxis(editor, axis, to) {
  const { state, view } = editor;
  if (!isInTable(state)) return false;
  const row = axis === 'row';
  const rect = selectedRect(state);
  const from = row ? rect.top : rect.left;
  if (from === to || to < 0 || to >= (row ? rect.map.height : rect.map.width)) return false;
  const move = row ? moveTableRow : moveTableColumn;
  let moved = false;
  return move({ from, to, select: false })(state, tr => {
    const table = tr.doc.nodeAt(rect.tableStart - 1);
    const map = TableMap.get(table);
    if (map.problems?.length) return;
    const index = row ? to * map.width + rect.left : rect.top * map.width + to;
    const cell = tr.doc.resolve(rect.tableStart + map.map[index] + 1);
    tr.setSelection(Selection.near(cell));
    view.dispatch(closeHistory(tr).scrollIntoView());
    view.dispatch(closeHistory(editor.state.tr));
    moved = true;
  }) && moved;
}

export function axisHandle(button, axis, getEditor, report) {
  const row = axis === 'row';
  const edge = row ? 'top' : 'left';
  const axisName = row ? '行' : '列';
  button.dataset.tableAxis = axis;
  button.title = '先点选单元格，再拖动此处移动' + axisName + (row ? ' · ↑ ↓' : ' · ← →');
  let drag;
  function clear() {
    drag?.marker.remove();
    drag = null;
  }
  function commit(editor, to) {
    if (!moveAxis(editor, axis, to)) report('目标与当前' + axisName + '重叠，请选择其他位置。');
    editor.view.focus();
  }
  button.onpointerdown = event => {
    const editor = getEditor();
    if (event.button || !editor || !isInTable(editor.state)) return;
    event.preventDefault(); button.setPointerCapture(event.pointerId);
    const marker = document.createElement('div');
    marker.className = 'table-drag-marker';
    marker.hidden = true;
    document.body.append(marker);
    drag = { state: editor.state, rect: selectedRect(editor.state), editor, marker, pointer: event.pointerId };
  };
  button.onpointermove = event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { editor, rect, marker } = drag;
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest('td,th');
    marker.hidden = true; drag.to = null;
    if (!cell || !editor.view.dom.contains(cell) || editor.state.doc !== drag.state.doc) return;
    const pos = editor.view.posAtDOM(cell, 0) - 1 - rect.tableStart;
    if (!rect.map.map.includes(pos)) return;
    const target = rect.map.findCell(pos);
    drag.to = target[edge];
    const after = target[edge] > rect[edge];
    const box = cell.getBoundingClientRect();
    const table = cell.closest('table').getBoundingClientRect();
    Object.assign(marker.style, {
      top: (row ? (after ? box.bottom : box.top) : table.top) + 'px',
      left: (row ? table.left : (after ? box.right : box.left)) + 'px',
      width: (row ? table.width : 3) + 'px', height: (row ? 3 : table.height) + 'px',
    });
    marker.hidden = false;
  };
  button.onpointerup = event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { editor, state, to } = drag;
    clear();
    if (to != null && !editor.isDestroyed && editor.state.doc === state.doc) commit(editor, to);
    else report(button.title);
  };
  button.onlostpointercapture = button.onpointercancel = clear;
  button.onkeydown = event => {
    const editor = getEditor();
    if (event.key === 'Escape') return clear();
    const keys = row ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (!keys.includes(event.key) || !editor || !isInTable(editor.state)) return;
    event.preventDefault();
    commit(editor, selectedRect(editor.state)[edge] + (event.key === keys[0] ? -1 : 1));
    button.focus();
  };
  return clear;
}
