/* Unified diff from the history API. Content always enters the DOM as text. */
(function (global) {
  'use strict';

  function parse(diff) {
    const rows = [];
    let before = 0, after = 0, removed = 0, added = 0, minus = [], plus = [], active = false;
    function flush() {
      for (let i = 0; i < Math.max(minus.length, plus.length); i++) {
        rows.push({ before: minus[i], after: plus[i], changed: true });
      }
      minus = []; plus = [];
    }
    for (const line of diff.split('\n')) {
      const header = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (header) {
        flush();
        before = Number(header[1]); after = Number(header[2]); active = true;
        rows.push({ hunk: true, before, after });
      } else if (active) {
        const text = line.slice(1);
        if (line[0] === '-') { minus.push({ n: before++, text }); removed++; }
        if (line[0] === '+') { plus.push({ n: after++, text }); added++; }
        if (line[0] === ' ') {
          flush();
          rows.push({ before: { n: before++, text }, after: { n: after++, text } });
        }
      }
    }
    flush();
    return { rows, added, removed };
  }

  function render(container, source, diff) {
    container.replaceChildren();
    source.hidden = true;
    source.textContent = diff || '';
    if (!diff) return;
    const { rows, added, removed } = parse(diff);
    function el(parent, tag, cls, text) {
      const item = document.createElement(tag);
      item.className = cls;
      item.textContent = text || '';
      parent.append(item);
      return item;
    }
    if (!rows.length) {
      el(container, 'p', 'hint', diff);
      return;
    }
    const controls = el(container, 'div', 'revision-top');
    el(controls, 'span', 'revision-minus', '− ' + removed + ' 行');
    el(controls, 'span', 'revision-plus', '＋ ' + added + ' 行');
    const toggle = el(controls, 'button', 'btn ghost tiny', '查看原始差异');
    toggle.type = 'button';
    const split = el(container, 'div', 'revision-split');
    split.tabIndex = 0;
    split.setAttribute('role', 'region');
    split.setAttribute('aria-label', '已保存版本和所选版本逐行对比');
    const head = el(split, 'div', 'revision-line revision-head');
    el(head, 'strong', '', '当前已保存');
    el(head, 'strong', '', '选中的版本');
    toggle.onclick = () => {
      source.hidden = !source.hidden;
      split.hidden = !source.hidden;
      toggle.textContent = source.hidden ? '查看原始差异' : '并排对比';
    };
    // Avoid blocking input when a very large file is wholly replaced.
    const batch = 250;
    let end = 0;
    const more = el(container, 'button', 'btn ghost tiny', '继续显示');
    more.type = 'button';
    function append() {
      const fragment = document.createDocumentFragment();
      for (const row of rows.slice(end, end + batch)) {
        if (row.hunk) {
          el(fragment, 'div', 'revision-hunk', '第 ' + row.before + ' 行 → 第 ' + row.after + ' 行');
          continue;
        }
        const line = el(fragment, 'div', 'revision-line');
        for (const [cell, sign, cls] of [[row.before, '− ', 'revision-minus'], [row.after, '+ ', 'revision-plus']]) {
          const box = el(line, 'div', row.changed && cell ? cls : '');
          if (!cell) continue;
          el(box, 'span', '', (row.changed ? sign : '') + cell.n);
          el(box, 'code', '', cell.text || ' ');
        }
      }
      split.append(fragment);
      end += batch;
      more.hidden = end >= rows.length;
    }
    more.onclick = append;
    append();
  }

  const api = { parse, render };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.BlogRevisionView = api;
})(typeof window === 'undefined' ? globalThis : window);
