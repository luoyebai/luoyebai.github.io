/* Loaded on article pages only. No page HTML from notes or pasted code is executed. */
(function () {
  'use strict';

  // A common prefix and suffix keep small edits cheap even in long programs.
  // Bound the middle LCS table. For a very large replacement keep every line,
  // but show it as contiguous removals and additions, instead of blocking the UI.
  function diffLines(before, after) {
    const a = before.split('\n'), b = after.split('\n'), rows = [];
    let first = 0, endA = a.length, endB = b.length;
    const add = (kind, i, j) => rows.push({ kind, a: i + 1, b: j + 1, text: i < 0 ? b[j] : a[i] });
    while (first < endA && first < endB && a[first] === b[first]) {
      add('same', first, first); first++;
    }
    while (first < endA && first < endB && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
    const height = endA - first, width = endB - first, stride = width + 1;
    if (height && width && height * width <= 1000000) {
      const dp = new Uint32Array((height + 1) * stride);
      for (let i = height - 1; i >= 0; i--) {
        for (let j = width - 1; j >= 0; j--) {
          const k = i * stride + j;
          dp[k] = a[first + i] === b[first + j]
            ? 1 + dp[k + stride + 1] : Math.max(dp[k + stride], dp[k + 1]);
        }
      }
      for (let i = 0, j = 0; i < height || j < width;) {
        const k = i * stride + j;
        if (i < height && j < width && a[first + i] === b[first + j]) add('same', first + i++, first + j++);
        else if (j === width || (i < height && dp[k + stride] >= dp[k + 1])) add('remove', first + i++, -1);
        else add('add', -1, first + j++);
      }
    } else {
      for (let i = first; i < endA; i++) add('remove', i, -1);
      for (let j = first; j < endB; j++) add('add', -1, j);
    }
    while (endA < a.length) add('same', endA++, endB++);
    return rows;
  }

  // An exact quote with neighbouring context survives a paragraph moved during
  // editing. Never silently attach a highlight to one of two equally good hits.
  function locate(part, paragraphs) {
    if (!part || !part.quote) return null;
    let result = null, best = -1;
    for (const block of paragraphs) {
      const text = block.text;
      for (let at = text.indexOf(part.quote); at >= 0; at = text.indexOf(part.quote, at + 1)) {
        const end = at + part.quote.length;
        let score = block.anchor === part.anchor ? 2 : 0;
        if (part.before && text.slice(0, at).endsWith(part.before)) score += 4;
        if (part.after && text.slice(end).startsWith(part.after)) score += 4;
        if (block.index === part.index) score++;
        if (at === part.start) score++;
        if (score > best) {
          result = { block, start: at, end }; best = score;
        } else if (score === best) result = null;
      }
    }
    return result;
  }

  const palette = ['gold', 'mint', 'rose'];
  const colors = { gold: '金黄', mint: '薄荷', rose: '玫瑰' };
  const labels = { bookmark: '收藏', highlight: '高亮', note: '笔记' };
  const styles = { fill: '高亮', underline: '下划线', strike: '删除线' };

  // Import and optional device sync use the same record format. Only link to
  // articles on this installation, even if a backup comes from another origin.
  function articlePath(path, base) {
    if (typeof path !== 'string' || !path.startsWith(base + '/posts/')) return false;
    try {
      const relative = decodeURIComponent(path.slice(base.length + 7));
      return !/[\\?#\u0000-\u001f]/.test(relative) && !/^\.+\//.test(relative) &&
        /^[^/]+\/(?:index\.html)?$/.test(relative);
    } catch (_) { return false; }
  }
  function validEntry(entry, base) {
    const bounded = value => Number.isSafeInteger(value) && value >= 0;
    return entry && articlePath(entry.path, base) && typeof entry.id === 'string' &&
      /^[\w.-]{1,128}$/.test(entry.id) && !Object.hasOwn(entry, 'deleted') && palette.includes(entry.color) &&
      typeof entry.kind === 'string' && Object.hasOwn(labels, entry.kind) &&
      (entry.style === undefined || (typeof entry.style === 'string' && Object.hasOwn(styles, entry.style))) &&
      typeof entry.title === 'string' && typeof entry.note === 'string' && bounded(entry.updated) &&
      Array.isArray(entry.parts) && entry.parts.length && entry.parts.every(p => p &&
        typeof p.quote === 'string' && p.quote.length && typeof p.anchor === 'string' &&
        typeof p.before === 'string' && typeof p.after === 'string' && bounded(p.index) && bounded(p.start)) &&
      entry.text === entry.parts.map(p => p.quote).join('\n');
  }
  function validated(entries, base) {
    if (!Array.isArray(entries) || !entries.every(e => validEntry(e, base)) ||
        new Set(entries.map(e => e.id)).size !== entries.length) throw Error('无效的批注数据');
    return entries;
  }
  function importNotes(snapshot, base, current) {
    if (!snapshot || snapshot.version !== 1 || typeof snapshot.base !== 'string') throw Error('请选择阅读笔记 JSON 备份');
    const known = new Set(current.map(e => e.id));
    return validated(snapshot.notes, snapshot.base).filter(e => !known.has(e.id))
      .map(e => ({ ...e, path: base + e.path.slice(snapshot.base.length) }));
  }

  // One undo step may include several notes (a merge, a backup, or a sync).
  // Never overwrite an independent edit made in another tab.
  function annotationHistory(limit = 50) {
    const past = [], future = [];
    function apply(notes, item, redo) {
      const { ids, before, after, indices } = item;
      const wanted = new Map((redo ? before : after).map(n => [n.id, n]));
      const current = new Map(notes.map(n => [n.id, n]));
      const conflict = [...ids].find(id => JSON.stringify(current.get(id)) !== JSON.stringify(wanted.get(id)));
      if (conflict) {
        for (const stack of [past, future]) {
          for (let i = stack.length - 1; i >= 0; i--) if (stack[i].ids.has(conflict)) stack.splice(i, 1);
        }
        return { conflict: true };
      }
      const next = notes.filter(n => !ids.has(n.id));
      if (redo) return { notes: after.concat(next) };
      for (const note of before) next.splice(indices.get(note.id), 0, note);
      return { notes: next };
    }
    function batch(notes, old, after) {
      const indices = new Map(notes.map((n, i) => [n.id, i]));
      const before = old.slice().sort((a, b) => indices.get(a.id) - indices.get(b.id));
      const ids = new Set(before.concat(after).map(n => n.id));
      const item = { ids, before, after, indices: new Map(before.map(n => [n.id, indices.get(n.id)])) };
      const result = apply(notes, item, true);
      if (!result.conflict) {
        past.push(item);
        if (past.length > limit) past.shift();
        future.length = 0;
      }
      return result;
    }
    return {
      batch,
      change(notes, before, after) { return batch(notes, before ? [before] : [], after ? [after] : []); },
      move(notes, redo) {
        const item = (redo ? future : past).pop();
        if (!item) return null;
        const result = apply(notes, item, redo);
        if (!result.conflict) (redo ? past : future).push(item);
        return result;
      }
    };
  }

  function touching(a, b) {
    if (a.block === b.block) {
      const start = Math.max(a.start, b.start), end = Math.min(a.end, b.end);
      return end >= start || !a.block.text.slice(end, start).trim();
    }
    if (a.block.order > b.block.order) return touching(b, a);
    return a.block.order + 1 === b.block.order && a.block.anchor === b.block.anchor &&
      !a.block.text.slice(a.end).trim() && !b.block.text.slice(0, b.start).trim();
  }

  function intersectingNotes(current, active) {
    if (!current || current.entry.kind === 'bookmark' || current.matches.length !== current.entry.parts.length) return [];
    return active.filter(record => record !== current && record.entry.kind !== 'bookmark' &&
      record.matches.length === record.entry.parts.length &&
      record.matches.some(match => current.matches.some(m => touching(match, m))));
  }
  function containsPoint(range, x, y) {
    // A multiline range's bounding box also covers unmarked text at both ends.
    return !!range && Array.from(range.getClientRects()).some(r =>
      x >= r.left && x < r.right && y >= r.top && y < r.bottom);
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { diffLines, locate, annotationHistory, containsPoint, importNotes, intersectingNotes, validated };
    return;
  }
  if (window.parent !== window) return;
  const prose = document.querySelector('.page-post .post-main > .prose');
  const meta = document.getElementById('study-data');
  if (!prose || !meta) return;
  const data = JSON.parse(meta.textContent || '{}');

  function tag(type, cls, text) {
    const el = document.createElement(type);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function button(text, action, cls) {
    const b = tag('button', cls || 'study-btn', text);
    b.type = 'button'; b.addEventListener('click', action);
    return b;
  }
  let dialogId = 0;
  function dialog(title, large) {
    const shell = tag('dialog', 'study-dialog' + (large ? ' study-large' : ''));
    const head = tag('header', 'study-header');
    const label = tag('h2', '', title), close = button('×', () => shell.close(), 'study-dismiss');
    label.id = 'study-dialog-title-' + ++dialogId;
    close.setAttribute('aria-label', '关闭');
    shell.setAttribute('aria-labelledby', label.id);
    head.append(label, close);
    const body = tag('div', 'study-body');
    shell.append(head, body);
    document.body.append(shell);
    shell.addEventListener('close', () => shell.remove(), { once: true });
    shell.addEventListener('keydown', e => e.stopPropagation());
    return { shell, body, label };
  }
  function floatAt(box, rect) {
    box.hidden = false;
    const top = rect.top - 9 - box.offsetHeight;
    const bottom = Math.min(innerHeight - box.offsetHeight - 8, rect.bottom + 9);
    box.style.top = Math.max(8, top >= 8 ? top : bottom) + 'px';
    box.style.left = Math.max(8, Math.min(innerWidth - box.offsetWidth - 8,
      rect.left + (rect.width - box.offsetWidth) / 2)) + 'px';
  }

  function formulaHelp() {
    if (!data.symbols || !Object.keys(data.symbols).length) return;
    const tip = tag('div', 'study-symbol-tip'); tip.hidden = true;
    tip.setAttribute('role', 'tooltip'); tip.id = 'study-formula-help';
    document.body.append(tip);
    let anchor = '', shown = null, pending;
    // Scope symbols to the current chapter. For example M denotes a prediction
    // matrix in the MPC section and a mass matrix in the whole-body section.
    const formulas = new Map();
    for (const item of prose.querySelectorAll('h2[id],h3[id],h4[id],[data-tex]')) {
      if (item.id && data.anchors.includes(item.id)) { anchor = item.id; continue; }
      if (!item.hasAttribute('data-tex')) continue;
      formulas.set(item, anchor);
    }
    function setup(item) {
      if (item.hasAttribute('data-study-symbols')) return;
      if (!item.querySelector('.katex-html')) return;
      const table = { ...data.symbols[''], ...data.symbols[formulas.get(item)] };
      const keys = new Set();
      for (const symbol of item.querySelectorAll('.katex-html .mord')) {
        // Labels such as the subscript “ext” in F_ext are not e, x or t.
        if (symbol.closest('.msupsub, .mtext') || symbol.querySelector('.mord')) continue;
        const key = symbol.textContent.trim();
        if (!Object.hasOwn(table, key)) continue;
        symbol.dataset.definition = table[key]; keys.add(key);
      }
      item.dataset.studySymbols = [...keys].join(' ');
      if (keys.size) {
        item.tabIndex = 0; item.setAttribute('role', 'button');
        item.setAttribute('aria-label', item.dataset.tex + '，查看符号说明');
      }
    }
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(entries => entries.forEach(e => {
        if (e.isIntersecting) { setup(e.target); io.unobserve(e.target); }
      }), { rootMargin: '400px 0px' });
      formulas.forEach((_, item) => io.observe(item));
    } else formulas.forEach((_, item) => setup(item));

    function hide() {
      clearTimeout(pending);
      if (shown) shown.removeAttribute('aria-describedby');
      shown = null; tip.hidden = true;
    }
    function show(element, single) {
      const math = element.closest('[data-tex]');
      if (!math) return;
      setup(math);
      const nodes = single ? [element] : math.querySelectorAll('[data-definition]');
      if (!nodes.length) return;
      hide(); tip.replaceChildren();
      const seen = new Set();
      for (const node of nodes) {
        const key = node.textContent.trim();
        if (seen.has(key)) continue;
        seen.add(key);
        const row = tag('div'); row.append(tag('b', '', key), tag('span', '', node.dataset.definition));
        tip.append(row);
      }
      shown = element; element.setAttribute('aria-describedby', tip.id); floatAt(tip, element.getBoundingClientRect());
    }
    prose.addEventListener('pointerover', e => {
      const item = e.target.closest('[data-definition]');
      if (item && e.pointerType !== 'touch') show(item, true);
    });
    prose.addEventListener('pointerout', e => {
      if (e.pointerType !== 'touch' && shown && e.target.closest('[data-definition]')) pending = setTimeout(hide, 120);
    });
    tip.addEventListener('pointerenter', () => clearTimeout(pending));
    tip.addEventListener('pointerleave', hide);
    prose.addEventListener('keydown', e => {
      if (e.target.matches('[data-study-symbols]') && ['Enter', ' '].includes(e.key)) {
        e.preventDefault(); show(e.target, false);
      }
    });
    document.addEventListener('click', e => {
      if (tip.contains(e.target)) return;
      const target = e.target.closest('[data-tex]');
      if (!target || !formulas.has(target)) { hide(); return; }
      if (!window.getSelection().isCollapsed) return;
      const variable = e.target.closest('[data-definition]');
      show(variable || target, !!variable);
    });
    document.addEventListener('focusout', e => { if (shown === e.target) hide(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
    window.addEventListener('scroll', hide, { passive: true });
    window.addEventListener('resize', hide);
  }

  // Keep article code and copy buttons intact. Build the larger code views
  // lazily, from text only. Reader variations are never sent to the sandbox.
  function codeTools() {
    const codes = Array.from(prose.querySelectorAll('pre.code-pre > code'));
    for (const [index, code] of codes.entries()) {
      const example = data.examples[index] || {};
      const demo = code.closest('.demo');
      const tools = demo || code.closest('.code-block')?.querySelector('.code-tools');
      if (!tools) continue;
      const hasSteps = example.steps?.length;
      const open = button(hasSteps ? '逐行讲解' : '代码对比',
        () => inspectCode(code, example, codes), 'study-code-open');
      open.setAttribute('aria-haspopup', 'dialog');
      if (demo) {
        const action = tag('div', 'study-demo-open');
        action.append(open);
        code.parentElement.before(action);
      } else tools.prepend(open);
    }
  }

  // Preserve the article's token colours, even when one token spans lines.
  // Only copy token names and plaintext, never nodes from a pasted variant.
  function annotatedSource(code) {
    const lines = [tag('code')];
    for (const part of code.childNodes) {
      const cls = /^tok-[a-z]+$/.test(part.className) && part.className;
      part.textContent.split('\n').forEach((text, index) => {
        if (index) lines.push(tag('code'));
        if (text) lines.at(-1).append(cls ? tag('span', cls, text) : text);
      });
    }
    return lines;
  }

  function inspectCode(code, example, codes) {
    const { shell, body } = dialog('代码精读', true);
    const original = code.textContent;
    const steps = example.steps || [];
    const language = code.className.replace('language-', '');
    const tabs = tag('div', 'study-flex');
    const container = tag('div', 'study-inspector');
    const tour = button('逐行讲解', () => mode('tour'));
    const compare = button('代码对比', () => mode('diff'));
    if (steps.length) tabs.append(tour);
    tabs.append(compare, tag('span', 'study-dim', language + ' · ' + original.split('\n').length + ' 行'));
    body.append(tabs, container);
    let draft = original;
    if (example.variant) draft = original.replace(example.variant[0], () => example.variant[1]);

    function mode(name) {
      const walkthrough = name === 'tour';
      tour.setAttribute('aria-pressed', String(walkthrough));
      compare.setAttribute('aria-pressed', String(!walkthrough));
      container.replaceChildren();
      if (walkthrough) walkthroughView();
      else compareView();
    }
    function walkthroughView() {
      const listing = tag('div', 'study-lines');
      listing.tabIndex = 0; listing.setAttribute('role','region'); listing.setAttribute('aria-label','有讲解的行已标记，方向键切换讲解');
      const lines = annotatedSource(code).map((line, index) => {
        const row = tag('div', 'study-line'), number = index + 1;
        row.append(tag('span', 'study-lno', number), line);
        const step = steps.findIndex(s => s.start <= number && s.end >= number);
        if (step >= 0) {
          row.dataset.step = step;
          row.addEventListener('click', () => move(step));
        }
        listing.append(row); return row;
      });
      const footer = tag('div', 'study-step'), controls = tag('div', 'study-flex');
      const desc = tag('p'); desc.setAttribute('aria-live', 'polite');
      const back = button('上一步', () => move(current - 1)), next = button('下一步', () => move(current + 1));
      const counter = tag('strong'), head = tag('div', 'study-flex');
      controls.append(back, next); head.append(counter, controls); footer.append(head, desc);
      container.append(listing, footer);
      let current = 0;
      function move(to) {
        if (!steps[to]) return;
        const step = steps[to]; current = to;
        for (const [i, node] of lines.entries()) node.classList.toggle('is-current', i + 1 >= step.start && i + 1 <= step.end);
        const first = lines[step.start - 1], last = lines[step.end - 1];
        if (first && last) listing.scrollTop = Math.max(0, first.offsetTop - Math.max(8,
          (listing.clientHeight - last.offsetTop - last.offsetHeight + first.offsetTop) / 2));
        counter.textContent = (to + 1) + ' / ' + steps.length + '  ·  第 ' + step.start +
          (step.end !== step.start ? '–' + step.end : '') + ' 行';
        desc.textContent = step.text;
        back.disabled = to === 0; next.disabled = to === steps.length - 1;
      }
      container.onkeydown = e => {
        if (!['ArrowUp','ArrowDown'].includes(e.key)) return;
        e.preventDefault(); move(current + (e.key === 'ArrowDown' ? 1 : -1));
      };
      requestAnimationFrame(() => move(0)); move(0);
    }
    function compareView() {
      container.onkeydown = null;
      const input = tag('textarea', 'study-source');
      input.spellcheck = false; input.value = draft; input.wrap = 'off';
      input.setAttribute('aria-label', '对照代码，修改后在下方查看差异');
      const hint = tag('p', 'study-dim', '编辑或粘贴对照版本。内容仅用于本页比较，不会执行或上传。');
      const actions = tag('div','study-flex');
      const result = tag('div', 'study-lines study-diff');
      result.tabIndex = 0; result.setAttribute('role','region'); result.setAttribute('aria-label','代码差异，减号为原文，正号为对照版本');
      const status = tag('strong'); status.setAttribute('role', 'status');
      const changes = tag('div', 'study-flex');
      const previous = button('上处', () => jump(-1)), next = button('下处', () => jump(1));
      changes.append(status, previous, next);
      const number = codes.indexOf(code);
      const siblings = codes.filter(c => c !== code && c.className === code.className);
      const neighbour = siblings.find(c => codes.indexOf(c) > number) || siblings.at(-1);
      const fill = text => { input.value = text; render(); };
      actions.append(button('还原原文', () => fill(original)));
      if (example.variant) actions.append(button('示例改动', () => fill(original.replace(example.variant[0], () => example.variant[1]))));
      if (neighbour) actions.append(button('相邻代码', () => fill(neighbour.textContent)));
      container.append(hint, actions, input, changes, result);
      let targets = [], selected = 0, timer;
      function jump(delta) {
        if (!targets.length) return;
        selected = (selected + delta + targets.length) % targets.length;
        result.scrollTop = Math.max(0, targets[selected].offsetTop - 40);
        status.textContent = '差异 ' + (selected + 1) + ' / ' + targets.length;
      }
      function render() {
        clearTimeout(timer); draft = input.value;
        targets = []; selected = 0;
        result.replaceChildren();
        if (draft.length > 200000 || original.length > 200000 || draft.split('\n').length > 3000 || original.split('\n').length > 3000) {
          status.textContent = '请截取 3000 行、20 万字以内的片段'; previous.disabled = next.disabled = true; return;
        }
        const rows = diffLines(original, draft);
        let inChange = false;
        const tree = document.createDocumentFragment();
        for (const row of rows) {
          const line = tag('div', 'study-line is-' + row.kind);
          line.append(tag('span', 'study-lno', row.a || ''), tag('span', 'study-lno', row.b || ''),
            tag('span', 'study-sign', row.kind === 'add' ? '+' : row.kind === 'remove' ? '−' : ' '),
            tag('code', '', row.text || ' '));
          if (row.kind !== 'same' && !inChange) targets.push(line);
          inChange = row.kind !== 'same'; tree.append(line);
        }
        result.append(tree);
        status.textContent = '两个版本相同';
        previous.disabled = next.disabled = targets.length < 2;
        jump(0);
      }
      input.addEventListener('input', () => {
        draft = input.value; clearTimeout(timer); timer = setTimeout(render, 160);
      });
      render();
    }
    shell.showModal(); mode(steps.length ? 'tour' : 'diff');
  }

  // Local annotations store text quotes plus context and a section anchor, not
  // DOM nodes or markup. The unmodified article remains the source of truth.
  function annotationTools() {
    const toolbar = document.querySelector('.reading-tools .reading-actions');
    if (!toolbar) return;
    const path = location.pathname, title = document.querySelector('.phero-title')?.textContent.trim() || document.title;
    const base = path.slice(0, path.lastIndexOf('/posts/'));
    const storageKey = 'blog.annotations.v1:' + base;
    const changes = annotationHistory();
    let paragraphs, active = [], temporary = false, openLibrary = null, adjusting = null;
    const notice = tag('div', 'study-notice'); notice.hidden = true;
    notice.setAttribute('role', 'status'); document.body.append(notice);
    let timer;
    function say(text, action) {
      clearTimeout(timer); notice.textContent = text; notice.hidden = false;
      if (action) {
        const redo = action === 'redo';
        const undo = button(redo ? '重做' : '撤销', () => move(redo), 'study-reverse');
        undo.title = redo ? 'Ctrl / Cmd + Shift + Z' : 'Ctrl / Cmd + Z';
        undo.setAttribute('aria-keyshortcuts', redo ? 'Control+Shift+Z Meta+Shift+Z Control+Y' : 'Control+Z Meta+Z');
        notice.append(undo);
      }
      timer = setTimeout(() => { notice.hidden = true; }, action ? 5000 : 2300);
    }
    function read() {
      try {
        const values = JSON.parse(localStorage.getItem(storageKey) || '[]');
        if (!Array.isArray(values)) throw Error('invalid notes');
        return values.filter(e => validEntry(e, base));
      } catch (_) { temporary = true; return []; }
    }
    let notes = read();
    function commit(result, message, action, fromSync = false) {
      hide();
      adjusting?.close();
      if (result.conflict) {
        refresh();
        say('批注已在其他页面更改，已同步最新内容');
        return false;
      }
      const before = notes;
      notes = result.notes;
      try { if (!temporary) localStorage.setItem(storageKey, JSON.stringify(notes)); }
      catch (_) { temporary = true; }
      if (!temporary && !fromSync) window.BlogAnnotationSync?.changed?.(base, before, notes);
      refresh();
      say(temporary ? '改动仅在本页保留' : message, action);
      return !temporary;
    }
    function latest() {
      if (!temporary) notes = read();
      return notes;
    }
    function sync(before, after) {
      try {
        validated(before, base);
        validated(after, base);
      } catch (error) { say(error.message); return false; }
      const identical = new Set();
      const found = new Map(after.map(n => [n.id, n]));
      for (const n of before) if (JSON.stringify(found.get(n.id)) === JSON.stringify(n)) identical.add(n.id);
      const delta = list => list.filter(item => !identical.has(item.id));
      if (before.length === identical.size && before.length === after.length) return true;
      return commit(changes.batch(latest(), delta(before), delta(after)), '已同步批注', 'undo', true);
    }
    function persist(before, after) {
      if (!temporary) notes = read();
      const message = !after ? '已删除' + markLabel(before) :
        !before && after.kind === 'highlight' ? '已高亮' : '已保存到我的笔记';
      commit(changes.change(notes, before, after), message, 'undo');
    }
    function move(redo) {
      if (!temporary) notes = read();
      const result = changes.move(notes, redo);
      if (!result) return false;
      commit(result, redo ? '已重做' : '已撤销', redo ? 'undo' : 'redo');
      return true;
    }
    // Build a stable plain-text view. Each inline formula is one unit using
    // the source TeX, independent of KaTeX internals or copy button labels.
    function units(element) {
      const parts = [];
      let offset = 0;
      function visit(node) {
        let text;
        if (node.nodeType === Node.TEXT_NODE) text = node.data;
        else if (node.nodeType !== Node.ELEMENT_NODE || node.matches('button,[hidden],script,style')) return;
        else if (node.hasAttribute('data-tex')) text = '$' + node.dataset.tex + '$';
        else { node.childNodes.forEach(visit); return; }
        if (!text) return;
        parts.push({ node, text, start: offset, end: offset + text.length });
        offset += text.length;
      }
      visit(element); return parts;
    }
    function blocks() {
      if (paragraphs) return paragraphs;
      paragraphs = [];
      let anchor = '', index = 0;
      for (const el of prose.querySelectorAll('h2[id],h3[id],h4[id],p,li,td')) {
        if (el.matches('h2,h3,h4')) { anchor = el.id; index = 0; continue; }
        if (el.closest('pre,.demo,[data-dynamics],.code-block,figure,[hidden]') || el.querySelector('p,li,td')) continue;
        const text = units(el).map(part => part.text).join('');
        if (text.trim()) paragraphs.push({ element: el, anchor, index: index++, text, order: paragraphs.length });
      }
      return paragraphs;
    }
    function quote(block, start = 0, end = block.text.length) {
      return { anchor: block.anchor, index: block.index, quote: block.text.slice(start, end), start,
        before: block.text.slice(Math.max(0, start - 24), start), after: block.text.slice(end, end + 24) };
    }
    function selectionParts(range) {
      if (!prose.contains(range.startContainer) || !prose.contains(range.endContainer)) return [];
      const members = [];
      for (const block of blocks()) {
        const el = block.element;
        if (!range.intersectsNode(el)) continue;
        let left = block.text.length, right = 0;
        for (const { node, start, end } of units(el)) {
          if (!range.intersectsNode(node)) continue;
          const text = node.nodeType === Node.TEXT_NODE;
          left = Math.min(left, start + (text && node === range.startContainer ? range.startOffset : 0));
          right = text && node === range.endContainer ? start + range.endOffset : end;
        }
        if (left < right && block.text.slice(left, right).trim()) members.push(quote(block, left, right));
      }
      return members;
    }
    function textRange(match) {
      const range = document.createRange();
      for (const { node, start, end } of units(match.block.element)) {
        const text = node.nodeType === Node.TEXT_NODE;
        if (start <= match.start && match.start < end) {
          if (text) range.setStart(node, match.start - start);
          else range.setStartBefore(node);
        }
        if (match.end <= end) {
          if (text) range.setEnd(node, match.end - start);
          else range.setEndAfter(node);
          return range;
        }
      }
      return null;
    }
    function refresh() {
      libraryButton.textContent = '我的笔记' + (notes.length ? ' ' + notes.length : '');
      const native = window.CSS?.highlights && window.Highlight;
      if (!native) {
        for (const el of prose.querySelectorAll('mark[data-study-mark]')) {
          const parent = el.parentElement;
          el.replaceWith(...el.childNodes);
          parent.normalize();
        }
      }
      for (const item of active) for (const match of item.matches) delete match.block.element.dataset.annotation;
      active = [];
      const highlights = new Map();
      for (const style of Object.keys(styles)) for (const color of palette) {
        highlights.set(style === 'fill' ? color : style + '-' + color, []);
      }
      for (const entry of notes) {
        if (entry.path !== path) continue;
        const matches = [];
        for (const part of entry.parts) {
          const found = locate(part, blocks());
          if (!found) continue;
          matches.push(found);
          found.block.element.dataset.annotation = entry.kind;
          if (entry.kind !== 'bookmark') {
            const prefix = !entry.style || entry.style === 'fill' ? '' : entry.style + '-';
            highlights.get(prefix + entry.color).push(found);
          }
        }
        active.push({ entry, matches });
      }
      for (const [key, matches] of highlights) {
        if (native) {
          if (!matches.length) CSS.highlights.delete('study-' + key);
          else CSS.highlights.set('study-' + key, new Highlight(...matches.map(textRange).filter(Boolean)));
        } else {
          // A range crossing inline formatting may not be surrounded as a
          // whole. Mark only individual text slices, preserving nested links.
          // Wrapping text can split nodes and collapse previously built Ranges.
          // Resolve from the stable offsets after each mutation.
          for (const match of matches) {
            const range = textRange(match);
            if (!range) continue;
            const common = range.commonAncestorContainer;
            const walker = document.createTreeWalker(common, NodeFilter.SHOW_TEXT);
            const slices = [];
            let node = common.nodeType === Node.TEXT_NODE ? common : walker.nextNode();
            while (node) {
              if (range.intersectsNode(node) && !node.parentElement.closest('button,[hidden]')) {
                const slice = document.createRange();
                slice.setStart(node, node === range.startContainer ? range.startOffset : 0);
                slice.setEnd(node, node === range.endContainer ? range.endOffset : node.length);
                if (!slice.collapsed) slices.push(slice);
              }
              node = walker.nextNode();
            }
            for (const slice of slices) {
              const mark = tag('mark'); mark.dataset.studyMark = key.split('-').at(-1);
              if (key.includes('-')) mark.dataset.style = key.split('-')[0];
              slice.surroundContents(mark);
            }
          }
        }
      }
      openLibrary?.draw();
      renderRail();
    }
    const libraryButton = button('我的笔记', () => library(), 'btn ghost study-notes-button');
    libraryButton.setAttribute('aria-haspopup', 'dialog');
    libraryButton.setAttribute('aria-keyshortcuts', 'Alt+N');
    libraryButton.title = 'Alt + N 打开笔记或批注选中的文字';
    toolbar.insertBefore(libraryButton, toolbar.querySelector('.reading-note'));
    // Keep the article in place while reading its margin notes. On a phone
    // the same list docks below the currently visible lines.
    const layout = prose.closest('.post-layout');
    const rail = tag('aside', 'study-rail');
    const head = tag('div', 'study-header');
    const railTitle = tag('h2', '', '本篇批注');
    const list = tag('div', 'study-margin-list');
    rail.id = 'study-margin';
    rail.hidden = true;
    rail.setAttribute('aria-label','本篇批注');
    const railButton = button('批注栏', () => toggleRail(rail.hidden), 'btn ghost study-rail-button');
    railButton.setAttribute('aria-controls',rail.id);
    railButton.setAttribute('aria-expanded','false');
    const close = button('×', () => toggleRail(false), 'study-dismiss');
    close.setAttribute('aria-label','关闭批注栏');
    head.append(railTitle, close);
    rail.append(head, list);
    layout.append(rail);
    const immersion = button('沉浸滚动', () => toggleImmersion(!immersive), 'btn ghost study-immersion');
    immersion.setAttribute('aria-pressed','false');
    const helper = toolbar.querySelector('.reading-note');
    toolbar.insertBefore(railButton, helper);
    toolbar.insertBefore(immersion, helper);
    const railLinks = new Map();
    let currentId, pinnedId, immersive = false, previousY = scrollY, frame = 0;
    function toggleRail(show, entry) {
      const hadFocus = rail.contains(document.activeElement);
      rail.hidden = !show;
      layout.classList.toggle('has-study-margin', show);
      railButton.setAttribute('aria-expanded', String(show));
      if (show) {
        renderRail();
        if (entry) visit(entry);
        else trackMargin();
      } else if (hadFocus) railButton.focus({ preventScroll: true });
    }
    function renderRail() {
      if (rail.hidden) return;
      const selected = currentId;
      const focused = document.activeElement.closest('.study-margin-card');
      const index = focused ? [...list.children].indexOf(focused) : -1;
      const scroll = list.scrollTop;
      currentId = null; railLinks.clear(); list.replaceChildren();
      railTitle.textContent = '本篇批注 · ' + active.length;
      if (!active.length) list.append(tag('p','study-dim','选中一段正文，添加标记或笔记。'));
      const pos = item => item.matches[0]?.block.order ?? Infinity;
      const sorted = active.slice().sort((a,b) => pos(a) - pos(b) ||
        (a.matches[0]?.start || 0) - (b.matches[0]?.start || 0));
      for (const item of sorted) {
        const entry = item.entry;
        const card = tag('div', 'study-margin-card');
        card.dataset.noteId = entry.id;
        card.dataset.color = entry.color;
        const link = button('', () => visit(entry), 'study-margin-link');
        link.append(tag('span','study-dim',markLabel(entry) + (item.matches.length ? '' : ' · 原文已变动')),
          tag('span','study-margin-quote',entry.text));
        if (entry.note) link.append(tag('span','study-margin-note',entry.note));
        const controls = tag('div','study-flex');
        controls.append(button('编辑', () => edit(entry)));
        if (entry.kind !== 'bookmark' && item.matches.length === entry.parts.length) {
          controls.append(button('调整范围', () => { visit(entry); resizeMark(item); }));
        }
        controls.append(removeMark(entry, true));
        card.append(link,controls); list.append(card);
        railLinks.set(entry.id, card);
      }
      list.scrollTop = scroll;
      if (index >= 0) {
        // Keep keyboard navigation in the rail, away from the next delete button.
        const next = railLinks.get(focused.dataset.noteId) || list.children[Math.min(index, sorted.length - 1)];
        (next?.querySelector('.study-margin-link') || close).focus({ preventScroll:true });
        if (next) focusRail(next.dataset.noteId);
      } else if (selected && railLinks.has(selected)) focusRail(selected);
      else pinnedId = null;
    }
    function focusRail(id) {
      pinnedId = id;
      if (rail.hidden || id === currentId || !railLinks.has(id)) return;
      railLinks.get(currentId)?.removeAttribute('aria-current');
      const card = railLinks.get(id);
      card.setAttribute('aria-current','true'); currentId = id;
      const box = list.getBoundingClientRect(), rect = card.getBoundingClientRect();
      if (rect.top < box.top || rect.bottom > box.bottom) {
        list.scrollTop += rect.top - box.top - Math.max(0,(box.height - rect.height) / 2);
      }
    }
    function trackMargin() {
      if (rail.hidden || !active.length || adjusting || rail.matches(':hover')) return;
      const bottom = innerWidth <= 1080 ? rail.getBoundingClientRect().top : innerHeight;
      let best = Infinity, id;
      for (const item of active) {
        const first = item.matches[0];
        if (!first) continue;
        const bounds = first.block.element.getBoundingClientRect();
        if (bounds.top > bottom || bounds.bottom < 40) continue;
        const rect = textRange(first)?.getBoundingClientRect() || bounds;
        const d = Math.abs(rect.top - bottom * .46);
        if (item.entry.id === pinnedId && d < 65) return;
        if (d < best) { best = d; id = item.entry.id; }
      }
      if (id) focusRail(id);
    }
    function toggleImmersion(on) {
      immersive = on; previousY = scrollY;
      document.body.classList.toggle('study-immersive', on);
      document.body.classList.remove('study-scrolling');
      immersion.setAttribute('aria-pressed', String(on));
      immersion.textContent = on ? '退出沉浸' : '沉浸滚动';
      if (on) say('向下阅读自动隐藏导航，上滑显示，Esc 退出');
    }
    function onScroll() {
      if (frame || (!immersive && rail.hidden)) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (immersive && Math.abs(scrollY - previousY) >= 8) {
          const rect = prose.getBoundingClientRect();
          const reading = scrollY > previousY && rect.top <= 100 && rect.bottom > innerHeight * .55;
          document.body.classList.toggle('study-scrolling', reading);
          previousY = scrollY;
        }
        trackMargin();
      });
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('focusin', e => {
      if (immersive && e.target.closest('.nav,.mobile-toc,.toc,.study-rail')) document.body.classList.remove('study-scrolling');
    });
    if (helper) helper.textContent = '拖选或长按文字即可批注，笔记默认保存在本机。';
    function visit(entry) {
      if (entry.path !== path) {
        if (!articlePath(entry.path, base)) return;
        const url = new URL(entry.path, location.href);
        url.searchParams.set('note', entry.id); location.assign(url.href); return;
      }
      const result = active.find(item => item.entry.id === entry.id);
      const match = result?.matches[0];
      let target = match?.block.element;
      if (!target) {
        target = document.getElementById(entry.parts[0].anchor);
        say('未找到完整原文，摘录仍在我的笔记中');
      }
      if (target && prose.contains(target)) {
        // Continue keyboard navigation at the passage, without permanently
        // adding every annotated paragraph to the page's tab order.
        if (!target.hasAttribute('tabindex')) {
          target.tabIndex = -1;
          target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once:true });
        }
        target.focus({preventScroll:true});
        const rect = match && textRange(match)?.getBoundingClientRect();
        if (rect) {
          const height = !rail.hidden && innerWidth <= 1080 ? rail.getBoundingClientRect().top : innerHeight;
          window.scrollBy({ top: rect.top - height * .46 + Math.min(rect.height, 80) / 2, behavior: 'instant' });
        } else target.scrollIntoView({ block: 'center', behavior: 'instant' });
        target.classList.add('study-located');
        setTimeout(() => target.classList.remove('study-located'), 2000);
        focusRail(entry.id);
      }
    }
    function options(group, values, selected, pick) {
      for (const [value, label] of Object.entries(values)) {
        const option = button(label, () => {
          for (const b of group.children) b.setAttribute('aria-pressed', String(b === option));
          pick(value);
        });
        option.setAttribute('aria-pressed', String(value === selected));
        if (values === colors) option.dataset.color = value;
        else option.dataset.style = value;
        group.append(option);
      }
      return group;
    }
    function edit(entry) {
      const { body, shell } = dialog('编辑笔记');
      const form = tag('form', 'study-stack');
      const field = tag('textarea','study-comment');
      field.rows = 5; field.maxLength = 8000;
      field.placeholder = '写下问题、想法或待验证的结论…';
      field.setAttribute('aria-label','笔记内容'); field.value = entry.note;
      const paletteBox = tag('div','study-flex');
      paletteBox.setAttribute('role','group'); paletteBox.setAttribute('aria-label','标记颜色');
      let color = entry.color, style = entry.style || 'fill';
      options(paletteBox, colors, color, value => { color = value; });
      const styleBox = tag('div','study-flex');
      styleBox.setAttribute('role','group'); styleBox.setAttribute('aria-label','标记样式');
      options(styleBox, styles, style, value => { style = value; });
      const submit = tag('button', 'btn primary', '保存');
      submit.type = 'submit';
      const footer = tag('div','study-flex');
      const existing = notes.some(n => n.id === entry.id);
      if (existing) {
        const remove = button('删除', () => {
          if (remove.dataset.confirm !== 'yes') { remove.textContent = '确认删除'; remove.dataset.confirm = 'yes'; return; }
          persist(entry, null); shell.close();
        });
        footer.append(remove);
      }
      footer.append(button('取消', () => shell.close()), submit);
      const caption = tag('p', 'study-dim', temporary ? '浏览器存储不可用，改动仅在本页保留。'
        : '默认保存在当前浏览器。可在「我的笔记」中备份。');
      form.append(tag('blockquote', 'study-quote', entry.text), field);
      if (entry.kind !== 'bookmark') form.append(paletteBox, styleBox);
      form.append(caption, footer);
      body.append(form);
      form.addEventListener('submit', e => {
        e.preventDefault();
        const note = field.value.trim();
        const kind = entry.kind === 'bookmark' ? 'bookmark' : note ? 'note' : 'highlight';
        persist(existing ? entry : null, { ...entry, kind, note, color, style, updated: Date.now() });
        shell.close();
      });
      shell.showModal(); field.focus();
      return shell;
    }
    function download(list) {
      const content = list.map(entry => {
        const url = new URL(entry.path, location.href); url.hash = entry.parts[0].anchor;
        return '## ' + entry.title + '\n\n' + url.href + '\n\n> ' + entry.text.replace(/\n/g, '\n> ') +
          (entry.note ? '\n\n' + entry.note : '');
      }).join('\n\n---\n\n');
      saveFile(content, 'text/markdown', '阅读笔记.md');
    }
    function saveFile(content, type, name) {
      const href = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }));
      const save = tag('a'); save.href = href; save.download = name;
      document.body.append(save); save.click(); save.remove(); setTimeout(() => URL.revokeObjectURL(href), 1000);
    }
    function backupTools(shell) {
      const panel = tag('details', 'study-backup');
      const row = tag('div', 'study-flex');
      const file = tag('input');
      file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
      file.addEventListener('change', async () => {
        const selected = file.files[0]; file.value = '';
        if (!selected) return;
        try {
          if (selected.size > 10 * 1024 * 1024) throw Error('备份超过 10 MB');
          const snapshot = JSON.parse(await selected.text());
          if (!shell.open) return;
          const incoming = importNotes(snapshot, base, latest());
          if (!incoming.length) { say('没有需要添加的新批注'); return; }
          const skipped = snapshot.notes.length - incoming.length;
          commit(changes.batch(notes, [], incoming), '已导入 ' + incoming.length + ' 条批注' +
            (skipped ? '，跳过 ' + skipped + ' 条已有记录' : ''), 'undo');
        } catch (error) {
          say(error instanceof SyntaxError ? '无法读取 JSON，请核对备份文件' : error.message);
        }
      });
      row.append(button('导出 JSON', () => {
        const backup = { version: 1, base, exportedAt: new Date().toISOString(), notes: latest() };
        saveFile(JSON.stringify(backup), 'application/json', '阅读笔记-' + backup.exportedAt.slice(0,10) + '.json');
      }), button('导入 JSON', () => file.click()), file);
      panel.append(tag('summary', '', '备份与导入'), row,
        tag('p','study-dim','JSON 备份包含全部文章的批注。导入仅添加新记录，保留本机已有内容。'));
      return panel;
    }
    function library(filter = '', entryList = null) {
      const { shell, body } = dialog('我的笔记');
      const ids = entryList && new Set(entryList.map(row => row.id));
      const search = tag('input', 'study-search'); search.type = 'search'; search.placeholder = '搜索文章、摘录或笔记';
      search.setAttribute('aria-label',search.placeholder);
      const filters = tag('div', 'study-flex');
      const list = tag('div', 'study-notes');
      const footer = tag('div','study-flex study-library-tools');
      // Saved edits move to the front in storage. Keep their current place
      // while the reader works through this filtered list.
      const rank = new Map(), edits = new Map();
      let records = [];
      const save = button('导出 Markdown', () => download(records));
      const info = tag('span', 'study-dim');
      footer.append(info, save);
      function editInPlace(row) {
        const index = records.indexOf(row);
        const top = edits.get(row.id).getBoundingClientRect().top;
        const scroll = body.scrollTop;
        const editor = edit(row);
        editor.addEventListener('close', () => {
          if (!shell.open) return;
          // Saving or deleting rebuilds the cards. If the row left the
          // filter, fall back to its nearest neighbour or the search field.
          const neighbour = records[Math.min(index, records.length - 1)];
          const target = edits.get(row.id) || edits.get(neighbour?.id) || search;
          body.scrollTop = scroll;
          if (target !== search) list.scrollTop += target.getBoundingClientRect().top - top;
          target.focus({preventScroll:true});
          target.scrollIntoView({block:'nearest', behavior:'instant'});
        }, {once:true});
      }
      function draw() {
        const query = search.value.trim().toLowerCase();
        for (let i = notes.length - 1; i >= 0; i--) {
          if (!rank.has(notes[i].id)) rank.set(notes[i].id, rank.size);
        }
        records = notes.filter(row => (!ids || ids.has(row.id)) &&
          (!filter || (filter === 'current' ? row.path === path : row.kind === filter)) &&
          (row.title + '\n' + row.note + '\n' + row.text).toLowerCase().includes(query));
        records.sort((a,b) => rank.get(b.id) - rank.get(a.id));
        save.disabled = !records.length;
        info.textContent = records.length + ' 条 · ' + (temporary ? '本页临时保存' : '保存在当前浏览器');
        for (const b of filters.children) b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
        edits.clear(); list.replaceChildren();
        if (!records.length) list.append(tag('p', 'study-dim', notes.length ? '没有匹配的笔记。' :
          '拖选正文或长按选中文字，可高亮、记笔记或收藏整段。'));
        for (const row of records) {
          const card = tag('article', 'study-entry');
          card.dataset.color = row.color;
          const label = tag('p', 'study-dim', markLabel(row) + ' · ' + row.title);
          const actions = tag('div', 'study-flex');
          const change = button('编辑', () => editInPlace(row));
          edits.set(row.id, change);
          actions.append(button('查看原文', () => { shell.close(); visit(row); }), change);
          actions.append(removeMark(row));
          card.append(label, tag('blockquote', 'study-quote', row.text));
          if (row.note) card.append(tag('p', 'study-text', row.note));
          card.append(actions); list.append(card);
        }
      }
      for (const [key, name] of Object.entries({ '': '全部', current: '本篇', ...labels })) {
        const b = button(name, () => { filter = key; draw(); });
        b.dataset.filter = key; filters.append(b);
      }
      search.addEventListener('input', draw);
      body.append(search, filters, list, footer, backupTools(shell));
      openLibrary = { shell, draw };
      shell.append(notice);
      let cleanup;
      if (!ids && window.BlogAnnotationSync?.mount) {
        const container = tag('div', 'study-sync-mount');
        footer.append(container);
        cleanup = window.BlogAnnotationSync.mount(container, {
          base, read: () => structuredClone(latest()), apply: sync, notify: message => say(message),
          validate: entries => validated(entries, base)
        });
      }
      shell.addEventListener('keydown', shortcut);
      shell.addEventListener('close', () => {
        if (typeof cleanup === 'function') cleanup();
        if (openLibrary?.shell === shell) {
          openLibrary = null;
          document.body.append(notice);
        }
      }, { once: true });
      draw(); shell.showModal();
    }
    function removeMark(entry, compact = false) {
      const label = '删除' + markLabel(entry);
      const remove = button(compact ? '删除' : label, () => persist(entry, null), 'study-btn study-remove');
      if (compact) remove.title = label;
      return remove;
    }
    function markLabel(entry) {
      return entry.kind === 'highlight' ? styles[entry.style || 'fill'] : labels[entry.kind];
    }
    function between(first, last) {
      const selected = [];
      for (let index = first.block.order; index <= last.block.order; index++) {
        const block = blocks()[index];
        const start = block === first.block ? first.offset : 0;
        const end = block === last.block ? last.offset : block.text.length;
        if (end > start && block.text.slice(start, end).trim()) selected.push(quote(block, start, end));
      }
      return selected;
    }
    function updateRange(entry, parts) {
      return { ...entry, parts, text: parts.map(p => p.quote).join('\n'), updated: Date.now() };
    }
    function mergeMarks(item, near) {
      const group = [item, ...near].sort((a, b) => a.matches[0].block.order - b.matches[0].block.order ||
        a.matches[0].start - b.matches[0].start);
      const matches = group.flatMap(node => node.matches);
      const first = matches[0];
      const last = matches.reduce((a,b) => a.block.order > b.block.order ||
        (a.block === b.block && a.end > b.end) ? a : b);
      const parts = between({block:first.block, offset:first.start}, {block:last.block, offset:last.end});
      if (!parts.length) return;
      const combined = updateRange(item.entry, parts);
      combined.note = group.map(node => node.entry.note).filter(Boolean).join('\n\n');
      if (combined.note) combined.kind = 'note';
      commit(changes.batch(latest(), group.map(node => node.entry), [combined]),
        '已合并 ' + group.length + ' 条批注', 'undo');
    }

    // Drag endpoints or nudge with the keyboard. Resolve each endpoint against
    // canonical text offsets, including atomic inline formulas and graphemes.
    function resizeMark(item) {
      hide(); adjusting?.close();
      if (!item?.matches.length || item.matches.length !== item.entry.parts.length) {
        say('原文已变动，无法调整范围'); return;
      }
      const first = item.matches[0], last = item.matches.at(-1);
      const limits = [{ block:first.block, offset:first.start }, { block:last.block, offset:last.end }];
      const controller = new AbortController(), signal = controller.signal;
      const bar = tag('div','study-adjust');
      const status = tag('span','study-dim','拖动两端或按 ← → 微调');
      status.setAttribute('role','status');
      let parts, drag;
      const handles = ['调整起点','调整终点'].map((label,i) => {
        const node = tag('button','study-handle');
        node.type = 'button'; node.dataset.end = String(i); node.setAttribute('aria-label',label);
        node.title = label + '，方向键微调';
        node.addEventListener('pointerdown', e => {
          if (e.button !== 0) return;
          e.preventDefault(); drag = e.pointerId;
          node.setPointerCapture(e.pointerId);
        });
        node.addEventListener('pointermove', e => {
          if (e.pointerId !== drag) return;
          for (const h of handles) h.style.pointerEvents = 'none';
          const pos = document.caretPositionFromPoint?.(e.clientX, e.clientY) ||
            document.caretRangeFromPoint?.(e.clientX, e.clientY);
          for (const h of handles) h.style.pointerEvents = '';
          if (!pos) return;
          const target = pos.offsetNode || pos.startContainer;
          const block = blocks().find(b => b.element.contains(target));
          if (!block) return;
          const unit = units(block.element).find(u => u.node.contains(target));
          if (!unit) return;
          const raw = unit.node.nodeType === Node.TEXT_NODE
            ? unit.start + (pos.offset ?? pos.startOffset) : i ? unit.end : unit.start;
          change(i,block,raw);
        });
        node.addEventListener('lostpointercapture', () => { drag = null; });
        node.addEventListener('keydown', e => {
          if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
          e.preventDefault(); e.stopPropagation();
          const point = limits[i];
          const right = e.key === 'ArrowRight';
          const points = boundaries(point.block);
          const destination = right ? points.find(o => o > point.offset) :
            points.slice().reverse().find(o => o < point.offset);
          if (destination != null) change(i,point.block,destination);
          else {
            const block = blocks()[point.block.order + (right ? 1 : -1)];
            if (block) change(i, block, right ? boundaries(block)[1] : boundaries(block).at(-2));
          }
        });
        return node;
      });
      const points = new Map();
      function boundaries(block) {
        if (points.has(block)) return points.get(block);
        const edges = [0];
        const segmenter = typeof Intl.Segmenter === 'function' && new Intl.Segmenter();
        for (const unit of units(block.element)) {
          if (unit.node.nodeType !== Node.TEXT_NODE) { edges.push(unit.end); continue; }
          const pieces = segmenter ? segmenter.segment(unit.text) : unit.text;
          for (const piece of pieces) edges.push(edges.at(-1) + (piece.segment || piece).length);
        }
        points.set(block, edges); return edges;
      }
      function change(index,block,raw) {
        let offset = boundaries(block).find(p => p >= raw);
        if (offset == null) return;
        // At a paragraph break the zero-length side has no DOM text range.
        if (index === 0 && offset === block.text.length) {
          block = blocks()[block.order + 1];
          if (!block) return;
          offset = 0;
        } else if (index === 1 && !offset) {
          block = blocks()[block.order - 1];
          if (!block) return;
          offset = block.text.length;
        }
        const old = limits[index];
        limits[index] = { block, offset };
        const selected = between(...limits);
        if (!selected.length) { limits[index] = old; return; }
        status.textContent = '已选 ' + selected.map(part => part.quote).join('').length + ' 字';
        paint();
      }
      function paint() {
        parts = between(...limits);
        const start = limits[0], end = limits[1];
        const left = textRange({block:start.block,start:start.offset,end:start.block.text.length});
        const right = textRange({block:end.block,start:0,end:end.offset});
        if (!left || !right) return;
        const range = document.createRange();
        range.setStart(left.startContainer,left.startOffset);
        range.setEnd(right.endContainer,right.endOffset);
        const selection = window.getSelection();
        selection.removeAllRanges(); selection.addRange(range);
        position();
      }
      function position() {
        const selection = window.getSelection();
        if (!selection.rangeCount) return;
        const rects = [...selection.getRangeAt(0).getClientRects()].filter(r => r.width > 0 && r.height > 0);
        if (!rects.length) return;
        handles.forEach((node,i) => {
          const r = i ? rects.at(-1) : rects[0];
          const x = i ? r.right : r.left;
          node.style.left = Math.max(16,Math.min(innerWidth-16,x)) + 'px';
          node.style.top = (r.top + r.bottom)/2 + 'px';
          node.style.setProperty('--stem', Math.min(42, r.height) + 'px');
          node.hidden = r.bottom < 0 || r.top > innerHeight;
        });
      }
      function done() {
        controller.abort();
        bar.remove(); handles.forEach(node => node.remove());
        window.getSelection()?.removeAllRanges(); adjusting = null;
      }
      bar.append(status, button('取消', done), button('保存范围', () => {
        done(); persist(item.entry, updateRange(item.entry, parts));
      }, 'btn primary'));
      adjusting = { close: done };
      document.body.append(...handles,bar);
      window.addEventListener('scroll', position, { passive:true, signal });
      window.addEventListener('resize', position, { signal });
      handles[0].focus({preventScroll:true}); paint();
    }

    async function copyText(value) {
      hide();
      try { await navigator.clipboard.writeText(value); say('已复制'); }
      catch (_) {
        const {shell,body} = dialog('复制文字');
        const text = tag('textarea','study-comment');
        text.value = value; text.readOnly = true; text.setAttribute('aria-label','选中的文字');
        body.append(tag('p','study-dim','浏览器未允许自动复制，请复制下方文字。'),text);
        shell.showModal(); text.select();
      }
    }
    const menu = tag('div', 'study-selection'); menu.hidden = true;
    menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', '批注操作');
    document.body.append(menu);
    let delay, selectedAt;
    function hide() { clearTimeout(delay); menu.hidden = true; }
    function choices(parts, block, entries, rect, selectedText) {
      selectionMenu = !!selectedText;
      const selected = () => window.getSelection()?.removeAllRanges();
      const create = (kind, color, style = 'fill') => {
        const use = kind === 'bookmark' ? [quote(block)] : parts;
        const text = use.map(p => p.quote).join('\n');
        const existing = notes.find(n => n.path === path && n.kind === kind && n.text === text &&
          JSON.stringify(n.parts) === JSON.stringify(use));
        hide(); selected();
        if (existing) {
          if (kind === 'highlight') persist(existing, { ...existing, color, style, updated: Date.now() });
          else edit(existing);
          return;
        }
        const record = { id: crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2),
          path, title, parts: use, text, kind, note: '', color, style, updated: Date.now() };
        if (kind === 'note') edit(record);
        else persist(null, record);
      };
      menu.replaceChildren();
      const hits = entries.filter(entry => entry.kind !== 'bookmark');
      const hit = hits.length === 1 ? hits[0] : null;
      const actions = tag('div','study-menu-row');
      if (selectedText || hit) {
        const color = hit?.color || 'gold', style = hit?.style || 'fill';
        const paint = tag('div','study-menu-row');
        const adjust = (next, kind) => {
          if (hit) persist(hit, { ...hit, color:next, style:kind, updated: Date.now() });
          else create('highlight', next, kind);
        };
        const swatches = options(tag('div','study-swatches'), colors, hit && color,
          value => adjust(value,style));
        for (const b of swatches.children) {
          b.setAttribute('aria-label', b.textContent + styles[style]);
          b.title = b.getAttribute('aria-label');
        }
        paint.append(swatches, options(tag('div','study-menu-row'), styles, hit && style, value => adjust(color,value)));
        menu.append(paint);
        actions.append(button('复制', () => copyText(hit ? hit.text : selectedText)));
      }
      if (hits.length) {
        if (hit) {
          focusRail(hit.id);
          const current = active.find(item => item.entry.id === hit.id);
          const nearby = intersectingNotes(current, active);
          actions.append(button('编辑笔记', () => { hide(); edit(hit); }),
            button('调整范围', () => resizeMark(current)));
          if (hit.kind === 'highlight') actions.append(removeMark(hit));
          if (nearby.length) actions.append(button('合并相邻', () => mergeMarks(current, nearby)));
          if (rail.hidden) actions.append(button('批注栏', () => { hide(); toggleRail(true, hit); }));
        }
        if (entries.length > 1) actions.append(button('查看批注', () => { hide(); library('', entries); }));
      } else {
        if (parts.length) actions.append(button('记笔记', () => create('note', 'mint')));
        if (block) actions.append(button('收藏整段', () => create('bookmark', 'rose')));
        if (entries.length) actions.append(button('查看批注', () => { hide(); library('', entries); }));
      }
      menu.append(actions);
      floatAt(menu, rect);
      selectedAt = scrollY;
    }
    function selection() {
      hide();
      const selected = window.getSelection();
      if (adjusting || !selected || selected.isCollapsed || !selected.rangeCount || document.querySelector('dialog[open]')) return;
      const range = selected.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= innerHeight) return;
      const parts = selectionParts(range);
      if (!parts.length) return;
      const block = blocks().find(b => b.index === parts[0].index && b.anchor === parts[0].anchor);
      choices(parts, block, [], rect, parts.map(p => p.quote).join('\n'));
    }
    // A browser selection can outlive the action that created it. Authorize
    // creation only on a real drag release, a touch long press, or Alt+N.
    let gesture = null, touch = null, selectionMenu = false, ignoreClick = false;
    const interactive = 'button,a,[data-tex],input,textarea,pre,.demo,select,[contenteditable]';
    function fingerprint(sel) {
      return [sel?.anchorNode, sel?.anchorOffset, sel?.focusNode, sel?.focusOffset];
    }
    function newSelection(intent) {
      const sel = window.getSelection();
      return sel?.rangeCount && !sel.isCollapsed && sel.toString().trim() &&
        sel.getRangeAt(0).intersectsNode(intent.start) &&
        fingerprint(sel).some((value,i) => value !== intent.before[i]);
    }
    function touchSelection() {
      if (!touch?.armed || adjusting) return;
      const source = touch;
      clearTimeout(delay);
      delay = setTimeout(() => {
        if (touch === source && newSelection(source)) selection();
      }, 160);
    }
    function armTouch(source) {
      if (!source || source.armed || source.moved || performance.now() - source.time < 320) return;
      source.armed = true; touchSelection();
      // Some pen/touch browsers do not make a native selection on a long
      // press. Respect native selection first, otherwise select the word
      // directly under the touch point, never whitespace or a whole block.
      if (performance.now() - source.time >= 480) setTimeout(() => {
        if (touch !== source || adjusting || !window.getSelection()?.isCollapsed ||
            typeof Intl.Segmenter !== 'function') return;
        const { x,y,start } = source;
        const pos = document.caretPositionFromPoint?.(x,y) || document.caretRangeFromPoint?.(x,y);
        const node = pos?.offsetNode || pos?.startContainer;
        if (!node || node.nodeType !== Node.TEXT_NODE || !start.contains(node)) return;
        const words = new Intl.Segmenter('zh', { granularity:'word' }).segment(node.data);
        const at = pos.offset ?? pos.startOffset;
        for (const offset of [at,at-1]) {
          const part = words.containing(offset);
          if (!part?.isWordLike) continue;
          const range = document.createRange();
          range.setStart(node,part.index); range.setEnd(node,part.index+part.segment.length);
          if (!containsPoint(range,x,y)) continue;
          window.getSelection().removeAllRanges(); window.getSelection().addRange(range);
          break;
        }
      }, 80);
      setTimeout(() => { if (touch === source) touch = null; }, 1800);
    }
    document.addEventListener('pointerdown', e => {
      gesture = touch = null; ignoreClick = false;
      if (adjusting || menu.contains(e.target) || notice.contains(e.target)) return;
      hide();
      if (!e.isTrusted || !e.isPrimary || e.button !== 0 || e.shiftKey ||
          !prose.contains(e.target) || e.target.closest(interactive)) return;
      const start = e.target.closest('p,li,td');
      if (!start) return;
      const info = { id:e.pointerId, start, x:e.clientX, y:e.clientY, time:performance.now(),
        before:fingerprint(window.getSelection()), moved:false };
      if (e.pointerType === 'touch') touch = info;
      else gesture = info;
    }, true);
    document.addEventListener('mousedown', e => {
      if (gesture && e.detail > 1) { gesture = null; ignoreClick = true; }
    }, true);
    document.addEventListener('pointermove', e => {
      const info = gesture || touch;
      if (!info || info.id !== e.pointerId || !(e.buttons & 1)) return;
      if (Math.hypot(e.clientX - info.x, e.clientY - info.y) >= (touch ? 12 : 5)) info.moved = true;
    }, true);
    document.addEventListener('pointerup', e => {
      if (touch?.id === e.pointerId) {
        armTouch(touch);
        if (!touch.armed) touch = null;
        else ignoreClick = true;
        return;
      }
      if (gesture?.id !== e.pointerId) return;
      const source = gesture; gesture = null;
      if (!source.moved || e.button !== 0) return;
      ignoreClick = true;
      if (newSelection(source)) selection();
    }, true);
    document.addEventListener('pointercancel', e => {
      if (gesture?.id === e.pointerId) gesture = null;
      if (touch?.id === e.pointerId) {
        armTouch(touch);
        if (!touch.armed) touch = null;
      }
    }, true);
    document.addEventListener('contextmenu', e => {
      if (touch && prose.contains(e.target)) armTouch(touch);
    });
    menu.addEventListener('mousedown', e => e.preventDefault());
    document.addEventListener('selectionchange', () => {
      if (adjusting) return;
      if (window.getSelection()?.isCollapsed) {
        if (selectionMenu && !menu.hidden) hide();
        return;
      }
      if (touch?.armed) touchSelection();
    });
    document.addEventListener('click', e => {
      if (adjusting || ignoreClick || menu.contains(e.target) || notice.contains(e.target)) return;
      hide();
      if (e.detail > 1 || !prose.contains(e.target) || e.target.closest(interactive) ||
          !window.getSelection().isCollapsed) return;
      // A plain click only manages annotations whose painted glyphs were hit.
      const entries = active.filter(item => item.matches.some(match =>
        match.block.element.contains(e.target) &&
          containsPoint(textRange(match), e.clientX, e.clientY))).map(item => item.entry);
      if (!entries.length) return;
      if (entries.length === 1) focusRail(entries[0].id);
      choices([], null, entries, { left:e.clientX, top:e.clientY, bottom:e.clientY, width:0 });
    });
    function shortcut(e) {
      if (e.defaultPrevented || e.isComposing || e.altKey || !(e.ctrlKey || e.metaKey) ||
          e.target.isContentEditable || e.target.closest?.('input,textarea,select,[role="textbox"]')) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && !(key === 'y' && !e.shiftKey)) return;
      if (move(e.shiftKey || key === 'y')) e.preventDefault();
    }
    document.addEventListener('keydown', e => {
      if (adjusting) {
        if (e.key === 'Escape') { adjusting.close(); e.preventDefault(); }
        return;
      }
      if (e.key === 'Escape') {
        if (!menu.hidden) hide();
        else if (![...document.querySelectorAll('dialog[open],[role="dialog"]')].some(el => el.getClientRects().length)) {
          if (immersive) toggleImmersion(false);
          else if (!rail.hidden) toggleRail(false);
        }
      }
      if ((openLibrary?.shell.open || !document.querySelector('dialog[open]')) &&
          !e.target.closest?.('[role="dialog"]')) shortcut(e);
      if (e.altKey && e.key.toLowerCase() === 'n' && !document.querySelector('dialog[open]')) {
        e.preventDefault(); selection();
        if (menu.hidden) library();
        else menu.querySelector('button').focus();
      }
    });
    // A late font/layout scroll can arrive after selectionchange. Do not
    // discard a pending touch selection before the menu has even opened.
    function viewportChanged() {
      if (menu.hidden) return;
      const selected = window.getSelection();
      if (selectionMenu && selected?.rangeCount && !selected.isCollapsed && Math.abs(scrollY-selectedAt) < 12) {
        floatAt(menu, selected.getRangeAt(0).getBoundingClientRect());
        return;
      }
      hide();
      if (!adjusting && selectionMenu && touch?.armed) touchSelection();
    }
    window.addEventListener('scroll', viewportChanged, { passive: true });
    window.addEventListener('resize', viewportChanged);
    window.addEventListener('storage', e => {
      if ((e.key === storageKey || !e.key) && !temporary) { hide(); adjusting?.close(); notes = read(); refresh(); }
    });
    refresh();
    const current = new URL(location.href);
    const id = current.searchParams.get('note');
    const entry = notes.find(row => row.id === id && row.path === path);
    if (entry) {
      current.searchParams.delete('note'); history.replaceState(history.state, '', current);
      requestAnimationFrame(() => visit(entry));
    }
  }

  function init() {
    formulaHelp();
    codeTools();
    annotationTools();
  }
  if (document.readyState === 'complete') init();
  else window.addEventListener('DOMContentLoaded', init, { once: true });
})();
