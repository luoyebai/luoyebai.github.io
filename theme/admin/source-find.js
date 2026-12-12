/* 全文匹配保留 UTF-16 偏移，和 textarea 的选区、课件源码共用坐标。 */
(function () {
  'use strict';
  function ranges(text, term, sensitive, skipCode) {
    if (!term) return [];
    const needle = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(needle, sensitive ? 'gu' : 'giu');
    const hits = [];
    function search(start, end) {
      for (const match of text.slice(start, end).matchAll(pattern)) {
        const offset = start + match.index;
        hits.push([offset, offset + match[0].length]);
      }
    }
    if (!skipCode) search(0, text.length);
    else {
      let fence = '', depth = 0, start = 0, offset = 0;
      for (const line of text.split('\n')) {
        const at = offset;
        offset += line.length + 1;
        // 渲染器会递归解析引用。移除围栏所在层的 >，保留代码内部的 >。
        let body = line, level = 0, quote;
        while ((!fence || level < depth) && (quote = /^[ \t]{0,3}>[ \t]?/.exec(body))) {
          level++;
          body = body.slice(quote[0].length);
        }
        if (fence && level < depth && !body.trim()) {
          // 缺少结束标记的引用到空行结束，后面的普通段落仍可编辑。
          start = at;
          fence = '';
        }
        const match = /^[ \t]*(`{3,}|~{3,})(.*)/.exec(body);
        if (!match) continue;
        const marker = match[1];
        if (!fence) {
          search(start, at);
          fence = marker;
          depth = level;
        } else if (marker[0] === fence[0] && marker.length >= fence.length && !match[2].trim()) {
          start = offset;
          fence = '';
        }
      }
      if (!fence) search(start, text.length);
    }
    return hits;
  }

  if (typeof module === 'object' && module.exports) { module.exports = ranges; return; }
  const byId = id => document.getElementById(id);
  const bar = byId('sourceFind'), source = byId('body'), toggle = byId('findToggle');
  const query = byId('findText'), replacement = byId('replaceText'), hint = byId('findHint');
  const sensitive = byId('findCase'), skip = byId('findSkipCode');
  const context = document.createElement('span');
  context.id = 'findContext';
  hint.parentElement.append(context);
  let hits = [], index = 0, undo = null, internal = false, snapshot = '';

  function showContext(match) {
    context.hidden = !match;
    context.textContent = '';
    if (!match) return;
    const [a, b] = match;
    // 先取有限长度的 UTF-16 片段，再按码点截断，避免拆开相邻表情。
    const before = Array.from(snapshot.slice(Math.max(0, a - 28), a)).slice(-14).join('');
    const after = Array.from(snapshot.slice(b, b + 28)).slice(0, 14).join('');
    const mark = document.createElement('mark');
    const content = snapshot.slice(a, b);
    mark.textContent = content.length > 48 ? Array.from(content.slice(0, 48)).slice(0, 24).join('') + '…' : content;
    context.append((a > before.length ? '…' : '') + before.replace(/\s+/g, ' '), mark,
      after.replace(/\s+/g, ' ') + (b + after.length < snapshot.length ? '…' : ''));
  }

  function paint(reveal) {
    const match = hits[index];
    byId('findStatus').textContent = !query.value ? '' : match ? (index + 1) + ' / ' + hits.length : '无匹配';
    for (const id of ['findPrev','findNext','replaceOne','replaceAll']) byId(id).disabled = !match;
    byId('replaceUndo').disabled = !undo;
    showContext(match);
    if (!match || !reveal) return;
    source.setSelectionRange(match[0], match[1]);
    const line = source.value.slice(0, match[0]).split('\n').length;
    window.BlogPreview.syncSource(source, line);
  }
  function scan(offset = 0, reveal = true) {
    snapshot = source.value;
    if (undo && snapshot !== undo.after) undo = null;
    hits = ranges(snapshot, query.value, sensitive.checked, skip.checked);
    index = Math.max(0, hits.findIndex(hit => hit[0] >= offset));
    hint.textContent = '';
    paint(reveal);
  }
  // 课件换页、拖动排序和工具栏插入会直接修改 value，不一定触发 input。
  function refresh() {
    if (internal || (bar.hidden && !undo) || source.value === snapshot) return false;
    undo = null;
    if (!bar.hidden) scan(source.selectionStart, false);
    return true;
  }
  function move(n) {
    refresh();
    if (!hits.length) return;
    index = (index + n + hits.length) % hits.length;
    paint(true);
  }
  function write(value, offset) {
    internal = true;
    try {
      source.dispatchEvent(new Event('beforeinput', {bubbles:true}));
      source.value = value;
      source.dispatchEvent(new Event('input', {bubbles:true}));
    } finally { internal = false; }
    scan(offset);
  }
  function replace(all) {
    if (refresh() || !hits.length) return;
    const before = source.value, sub = replacement.value;
    const targets = all ? hits : [hits[index]];
    let start = 0;
    const parts = [];
    for (const [a,b] of targets) {
      parts.push(before.slice(start, a), sub);
      start = b;
    }
    const after = parts.join('') + before.slice(start);
    if (before === after) { hint.textContent = '内容相同，未修改'; return; }
    undo = {before, after, offset: targets[0][0]};
    write(after, all ? 0 : undo.offset + sub.length);
    hint.textContent = '已替换 ' + targets.length + ' 处';
  }
  function restore() {
    if (refresh() || !undo || source.value !== undo.after) return;
    const previous = undo;
    undo = null;
    write(previous.before, previous.offset);
    hint.textContent = '已撤销上次替换';
  }
  function open() {
    if (bar.hidden) {
      const selection = source.value.slice(source.selectionStart, source.selectionEnd);
      if (selection && !selection.includes('\n')) query.value = selection;
      bar.hidden = false;
      toggle.setAttribute('aria-expanded','true');
      scan(source.selectionStart);
    }
    query.focus();
    query.select();
  }
  function close() {
    bar.hidden = true;
    toggle.setAttribute('aria-expanded','false');
  }
  toggle.onclick = () => bar.hidden ? open() : close();
  byId('findClose').onclick = () => { close(); source.focus(); };
  byId('findPrev').onclick = () => move(-1);
  byId('findNext').onclick = () => move(1);
  byId('replaceOne').onclick = () => replace(false);
  byId('replaceAll').onclick = () => replace(true);
  byId('replaceUndo').onclick = restore;
  query.oninput = sensitive.onchange = skip.onchange = () => scan();
  source.addEventListener('input', refresh);
  byId('sourcePane').addEventListener('keydown', event => {
    if (event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') open();
    else if (!bar.hidden && event.key === 'Escape') { close(); source.focus(); }
    else if (event.key === 'Enter' && event.target === query) move(event.shiftKey ? -1 : 1);
    else if (event.key === 'Enter' && event.target === replacement) replace(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  window.BlogSourceFind = {
    refresh,
    reset() {
      close();
      undo = null; hits = []; index = 0; snapshot = '';
      query.value = replacement.value = hint.textContent = '';
      sensitive.checked = false; skip.checked = true;
      paint(false);
    }
  };
})();
