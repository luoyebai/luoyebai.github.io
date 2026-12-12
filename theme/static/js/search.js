/* 站内搜索：按需索引、内容类型筛选、命中上下文和键盘导航。 */
(function () {
  'use strict';
  var panel = document.getElementById('search');
  if (!panel) return;
  var input = panel.querySelector('[data-search-input]');
  var box = panel.querySelector('[data-search-results]');
  var clear = panel.querySelector('[data-search-clear]');
  var status = panel.querySelector('[data-search-status]');
  var indexUrl = document.documentElement.getAttribute('data-search-url') || '/search-index.json';
  var docs = null, loading = null, loadError = false, offline = false;
  var results = [], active = -1, selectedType = 'all', opener = null, previousOverflow = '';
  var labels = { all: '全部', post: '文章', project: '项目', doc: '文档', lab: '实验' };
  var filters = document.createElement('div');
  filters.className = 'search-filters tag-cloud';
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', '搜索内容类型');
  Object.keys(labels).forEach(function (type) {
    var button = document.createElement('button');
    button.className = 'tag-pill'; button.type = 'button'; button.textContent = labels[type];
    button.setAttribute('data-search-type', type);
    button.setAttribute('aria-pressed', type === selectedType ? 'true' : 'false');
    filters.appendChild(button);
  });
  box.before(filters);
  input.setAttribute('aria-label', '搜索文章、项目、文档和实验');
  function resetResults() {
    results = []; active = -1; box.scrollTop = 0;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', 'false');
    box.removeAttribute('role');
    box.removeAttribute('aria-label');
    if (clear) clear.hidden = !input.value;
  }
  function announce(message) { if (status) status.textContent = message; }
  function activate(index) {
    active = index;
    var items = box.querySelectorAll('.search-item');
    items.forEach(function (el, i) {
      el.classList.toggle('is-active', i === active);
      el.setAttribute('aria-selected', String(i === active));
    });
    if (items[active]) input.setAttribute('aria-activedescendant', 'search-result-' + active);
    return items[active];
  }
  function text(s) { return String(s == null ? '' : s); }
  function escapeHtml(s) {
    return text(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      var url = new URL(value, location.href);
      return url.origin === location.origin && /^https?:$/.test(url.protocol) ? url.pathname + url.search + url.hash : '';
    } catch (e) { return ''; }
  }
  function load() {
    if (docs) return Promise.resolve(docs);
    if (loading) return loading;
    loadError = false;
    loading = fetch(indexUrl, { credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('index');
        offline = r.headers?.get('X-Offline-Index') === '1';
        return r.json();
      })
      .then(function (data) {
        if (!Array.isArray(data)) throw new Error('index');
        docs = data.filter(function (d) { return d && safeUrl(d.url); }); return docs;
      }).catch(function () { loadError = true; return null; })
      .finally(function () { loading = null; });
    return loading;
  }
  // A complete phrase outranks scattered words. All words must occur, but they
  // can live in different fields (e.g. a course name and a slide heading).
  function classify(doc, terms, phrase) {
    var title = text(doc.title).toLowerCase(), summary = text(doc.summary).toLowerCase();
    var tags = (Array.isArray(doc.tags) ? doc.tags : []).join(' ').toLowerCase();
    var source = text(doc.text), body = source.toLowerCase(), score = 0, needsBody = false;
    for (var term of terms) {
      var inTitle = title.includes(term), inTags = tags.includes(term), inBody = body.includes(term);
      var weight = 12 * inTitle + 6 * inTags + 4 * summary.includes(term) + 1 * inBody;
      if (!weight) return null;
      if (inBody && !inTitle && !inTags) needsBody = true;
      score += weight;
    }
    if (title.includes(phrase)) score += 18;
    if (body.includes(phrase)) score += 4;
    var best = 0, jump = '', label = '', section = source;
    if (needsBody && Array.isArray(doc.jumps)) {
      doc.jumps.forEach(function (row, i) {
        var next = doc.jumps[i + 1], segment = source.slice(row[0], next ? next[0] : undefined);
        var lower = segment.toLowerCase(), heading = text(row[2]).toLowerCase();
        var relevance = lower.includes(phrase) ? 5 : 0;
        var specific = false;
        for (var term of terms) {
          if (!lower.includes(term)) continue;
          if (!title.includes(term) && !tags.includes(term)) specific = true;
          relevance += heading.includes(term) ? 5 : 2;
        }
        if (specific && relevance > best) {
          best = relevance; jump = row[1]; label = text(row[2]); section = segment;
        }
      });
    }
    var url = safeUrl(doc.url);
    if (jump) url += '#' + encodeURIComponent(jump);
    return {doc:doc, url:url, score:score + Math.min(best, 5), label:label, section:section};
  }

  // Highlight plain text before HTML escaping, with no user-provided regex.
  function mark(value, terms) {
    var raw = text(value), lower = raw.toLowerCase(), out = '', i = 0;
    while (i < raw.length && terms.length) {
      var at = -1, length = 0;
      for (var term of terms) {
        var pos = lower.indexOf(term, i);
        if (pos !== -1 && (at === -1 || pos < at || (pos === at && term.length > length))) {
          at = pos; length = term.length;
        }
      }
      if (at < 0) break;
      out += escapeHtml(raw.slice(i, at)) + '<mark>' + escapeHtml(raw.slice(at, at + length)) + '</mark>';
      i = at + length;
    }
    return out + escapeHtml(raw.slice(i));
  }
  function snippet(result, terms, phrase) {
    var body = result.section, summary = text(result.doc.summary), lower = body.toLowerCase();
    var raw = terms.some(function (term) { return lower.includes(term); }) ? body : summary || body;
    raw = raw.replace(/\s+/g, ' ').trim();
    var haystack = raw.toLowerCase(), at = phrase ? haystack.indexOf(phrase) : 0;
    if (at < 0) {
      var first = terms.filter(function (term) { return haystack.includes(term); })
        .sort(function (a, b) { return b.length - a.length; })[0];
      at = first ? haystack.indexOf(first) : 0;
    }
    var start = Math.max(0, at - 32), end = Math.min(raw.length, start + Math.max(150, phrase.length + 64));
    return (start ? '…' : '') + raw.slice(start, end) + (end < raw.length ? '…' : '');
  }
  function renderLoading() {
    resetResults();
    announce('正在载入搜索索引');
    box.innerHTML = '<p class="search-hint search-loading">正在载入搜索索引<span class="boot-dots" aria-hidden="true"><i></i><i></i><i></i></span></p>';
  }
  function byType(doc) { return selectedType === 'all' || doc.t === selectedType; }
  function suggestions() {
    var counts = new Map();
    docs.filter(byType).forEach(function (doc) {
      if (!Array.isArray(doc.tags)) return;
      doc.tags.forEach(function (tag) {
        if (typeof tag === 'string' && tag.trim() && tag.length <= 16) counts.set(tag, (counts.get(tag) || 0) + 1);
      });
    });
    var tags = Array.from(counts.keys()).sort(function (a,b) { return counts.get(b) - counts.get(a); }).slice(0,6);
    if (!tags.length) { box.innerHTML = '<p class="search-hint">输入关键词开始搜索</p>'; return; }
    box.innerHTML = '<p class="search-count">常用标签</p><div class="search-topics">' + tags.map(function (tag) {
      return '<button type="button" class="pill" data-search-topic>' + escapeHtml(tag) + '</button>';
    }).join('') + '</div>';
  }
  function search(query) {
    var q = query.trim().toLowerCase().replace(/\s+/g,' '); resetResults();
    if (loadError && !docs) {
      announce('暂时无法载入搜索索引，请重新加载。');
      box.innerHTML = '<p class="search-hint">暂时无法载入搜索索引。<button type="button" class="btn ghost" data-search-retry>重新加载</button></p>'; return;
    }
    if (!docs) { renderLoading(); return; }
    if (!q && !offline) { announce('输入关键词开始搜索'); suggestions(); return; }
    var terms = q ? Array.from(new Set(q.split(' '))) : [];
    var prefix = offline ? '离线可读 · ' : '';
    var matched = docs.filter(byType)
      .map(function (d) { return classify(d, terms, q); })
      .filter(Boolean).sort(function (a, b) { return b.score - a.score; });
    results = matched.slice(0, 40);
    announce(prefix + (matched.length ? matched.length + ' 条结果' : '没有匹配的结果'));
    if (!results.length) {
      var hint = offline ? '本机没有符合条件的离线内容，联网后可搜索全站。'
        : '没有匹配的' + (selectedType === 'all' ? '结果' : labels[selectedType]) + '，试试其他关键词或内容类型。';
      box.innerHTML = '<p class="search-hint">' + hint + '</p>'; return;
    }
    var html = '<div class="search-count" aria-hidden="true">' + prefix + matched.length + ' 条结果' + (matched.length > 40 ? ' · 显示前 40 条' : '') + '</div>';
    results.forEach(function (result) {
      var d = result.doc;
      html += '<a class="search-item" href="' + escapeHtml(result.url) + '">'
        + '<span class="st">' + (labels[d.t] || '内容') + (d.date ? ' · ' + escapeHtml(d.date) : '') + '</span>'
        + '<span class="sname">' + mark(d.title, terms) + '</span>'
        + (result.label ? '<span class="search-section">' + mark(result.label, terms) + '</span>' : '')
        + '<span class="ssum">' + mark(snippet(result, terms, q), terms) + '</span></a>';
    });
    box.innerHTML = html;
    box.setAttribute('role', 'listbox');
    box.setAttribute('aria-label', '搜索结果');
    input.setAttribute('aria-expanded', 'true');
    box.querySelectorAll('.search-item').forEach(function (item, i) {
      item.setAttribute('id', 'search-result-' + i); item.setAttribute('role', 'option');
      item.setAttribute('aria-label', [results[i].doc.title,results[i].label].filter(Boolean).join(' · ')); item.tabIndex = -1;
    });
    activate(0);
  }
  function ensureIndex() { renderLoading(); load().then(function () { if (!panel.hidden) search(input.value); }); }
  function refreshIndex() {
    docs = null;
    if (!panel.hidden) ensureIndex();
  }
  window.addEventListener('online', refreshIndex);
  window.addEventListener('offline', refreshIndex);
  window.addEventListener('pageshow', function (e) { if (e.persisted) refreshIndex(); });
  function open() {
    if (document.querySelector('dialog[open],.lightbox.is-open')) return;
    if (window.BlogPanels) window.BlogPanels.show(panel, input);
    else {
      if (panel.hidden) { opener = document.activeElement; previousOverflow = document.body.style.overflow; }
      panel.hidden = false; document.body.style.overflow = 'hidden';
      input.focus({ preventScroll: true });
    }
    input.select();
    if (offline) docs = null;
    if (docs) search(input.value); else ensureIndex();
  }
  function close() {
    window.clearTimeout(timer); timer = null;
    resetResults();
    if (window.BlogPanels) { window.BlogPanels.hide(panel); return; }
    panel.hidden = true; document.body.style.overflow = previousOverflow;
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  }
  document.querySelectorAll('[data-open-search]').forEach(function (b) { b.addEventListener('click', open); });
  panel.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-close-search]')) { close(); return; }
    if (ev.target.closest('.search-item') && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) { close(); return; }
    if (ev.target.closest('[data-search-retry]')) { input.focus(); ensureIndex(); return; }
    var topic = ev.target.closest('[data-search-topic]');
    if (topic || ev.target.closest('[data-search-clear]')) {
      input.value = topic ? topic.textContent : ''; input.focus();
      search(input.value); return;
    }
    var button = ev.target.closest('[data-search-type]'); if (!button) return;
    selectedType = button.getAttribute('data-search-type');
    filters.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b === button ? 'true' : 'false'); });
    search(input.value);
  });
  box.addEventListener('pointermove', function (ev) {
    if (ev.pointerType !== 'mouse') return;
    var item = ev.target.closest('.search-item');
    if (item && !item.classList.contains('is-active')) activate(+item.id.slice('search-result-'.length));
  });
  var timer = null;
  input.addEventListener('input', function (ev) {
    if (clear) clear.hidden = !input.value;
    window.clearTimeout(timer); timer = null;
    if (!ev.isComposing) timer = window.setTimeout(function () { timer = null; search(input.value); }, 90);
  });
  input.addEventListener('compositionend', function () { search(input.value); });
  input.addEventListener('keydown', function (ev) {
    if (ev.isComposing || ev.keyCode === 229) return;
    if (timer !== null && ['ArrowDown','ArrowUp','Enter'].includes(ev.key)) {
      window.clearTimeout(timer); timer = null; search(input.value);
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault(); if (!results.length) return;
      var item = activate((active + (ev.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
      if (item) item.scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter' && results[active]) {
      ev.preventDefault();
      var target = safeUrl(results[active].url);
      close();
      window.location.href = target;
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return;
    var k = ev.key.toLowerCase();
    if (k === 'escape' && !panel.hidden) { ev.preventDefault(); close(); }
    if ((ev.ctrlKey || ev.metaKey) && k === 'k') { ev.preventDefault(); panel.hidden ? open() : close(); }
    if (k === '/' && panel.hidden && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { ev.preventDefault(); open(); }
  });
  window.__openSearch = open;
})();
