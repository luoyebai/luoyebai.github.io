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
  // 输入法打出的全角符号和半角符号等价。保留原文长度，标亮时仍按原文切片。
  function fold(value) {
    return text(value).replace(/[！-～]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    }).toLowerCase();
  }
  function normalize(value) {
    return fold(value).replace(/\bros\s+(?=[12]\b)/g, 'ros').replace(/\bc\+\+\s+(?=\d{2}\b)/g, 'c++');
  }
  function keywords(phrase) {
    var split = phrase.replace(/([a-z0-9+#])(\p{Script=Han})/gu, '$1 $2')
      .replace(/(\p{Script=Han})([a-z0-9])/gu, '$1 $2');
    return Array.from(new Set(split.split(/\s+/).filter(Boolean)));
  }
  // Only try a second reading of an unbroken Chinese query if no document
  // contains it. Use actual tags, keeping at least two characters per term.
  function splitTopic(phrase, sources) {
    if (!/^\p{Script=Han}{4,}$/u.test(phrase)) return null;
    var best = '';
    sources.forEach(function (doc) {
      if (!Array.isArray(doc.tags)) return;
      doc.tags.forEach(function (tag) {
        if (typeof tag !== 'string' || tag.length < 2 || tag.length <= best.length || tag.length > phrase.length - 2) return;
        if (phrase.startsWith(tag) || phrase.endsWith(tag)) best = tag;
      });
    });
    if (!best) return null;
    var at = phrase.startsWith(best) ? best.length : phrase.length - best.length;
    return [phrase.slice(0, at), phrase.slice(at)];
  }
  // All terms must occur, possibly in different fields. Compact title
  // matches rank first regardless of spaces between Chinese and Latin text.
  function classify(doc, terms, phrase) {
    var title = normalize(doc.title), summary = normalize(doc.summary);
    var tags = (Array.isArray(doc.tags) ? doc.tags : []).map(normalize);
    var source = text(doc.text), body = normalize(source), score = 0, focus = [], tag = '';
    for (var term of terms) {
      var inTitle = title.includes(term), inBody = body.includes(term);
      var tagIndex = tags.findIndex(function (value) { return value.includes(term); });
      var tagScore = tags.includes(term) ? 6 : tagIndex !== -1 ? 2 : 0;
      // A version tag on the corresponding title (e.g. ROS2 on 初识 ROS).
      if (terms.length === 1 && tagScore && !inTitle && /\D\d+$/.test(term) && title.includes(term.replace(/\d+$/, ''))) score += 5;
      if (tagScore && !inTitle && !summary.includes(term)) tag = doc.tags[tagIndex];
      var weight = 12 * inTitle + tagScore + 4 * summary.includes(term) + 1 * inBody;
      if (!weight) return null;
      if (inBody && !inTitle && !tagScore) focus.push(term);
      score += weight;
    }
    if (phrase && title.replace(/\s/g,'').includes(phrase.replace(/\s/g,''))) score += 18;
    if (phrase && body.includes(phrase)) score += 4;
    var best = 0, jump = '', label = '', section = source;
    if (focus.length && Array.isArray(doc.jumps)) {
      doc.jumps.forEach(function (row, i) {
        var next = doc.jumps[i + 1], segment = source.slice(row[0], next ? next[0] : undefined);
        var lower = normalize(segment), heading = normalize(row[2]);
        var relevance = lower.includes(phrase) ? 5 : 0;
        var specific = false;
        for (var term of terms) {
          if (!lower.includes(term)) continue;
          if (focus.includes(term)) specific = true;
          relevance += heading.includes(term) ? 5 : 2;
        }
        if (specific && relevance > best) {
          best = relevance; jump = row[1]; label = text(row[2]); section = segment;
        }
      });
    }
    var url = safeUrl(doc.url);
    if (jump) url += '#' + encodeURIComponent(jump);
    return {doc:doc, url:url, score:score + Math.min(best, 5), label:label, section:section, focus:focus, tag:tag};
  }

  // Highlight plain text before HTML escaping, with no user-provided regex.
  function spellings(terms) {
    var variants = new Set(terms);
    terms.forEach(function (term) { variants.add(term.replace(/^(ros|c\+\+)(?=\d)/, '$1 ')); });
    return Array.from(variants);
  }
  function mark(value, terms) {
    var raw = text(value), lower = fold(raw), out = '', i = 0;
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
    var body = result.section, summary = text(result.doc.summary);
    if (!result.focus.length && summary) return summary;
    var raw = body.replace(/\s+/g, ' ').trim();
    var haystack = fold(raw), at = phrase ? haystack.indexOf(phrase) : 0;
    if (at < 0) {
      var targets = result.focus.length ? spellings(result.focus) : terms;
      var first = targets.filter(function (term) { return haystack.includes(term); })
        .sort(function (a, b) { return b.length - a.length; })[0];
      at = first ? haystack.indexOf(first) : 0;
    }
    var start = Math.max(0, at - 16);
    if (start) {
      var boundary = raw.slice(start, at).search(/[。！？；，]/);
      if (boundary >= 0) start += boundary + 1;
      else {
        while (start > 0 && start > at - 32 && /[a-z0-9_]/i.test(raw[start - 1])) start--;
      }
    }
    var end = Math.min(raw.length, start + Math.max(150, phrase.length + 64));
    return (start ? '…' : '') + raw.slice(start, end).trim() + (end < raw.length ? '…' : '');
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
        if (typeof tag !== 'string' || !tag.trim() || tag.length > 16) return;
        var key = normalize(tag);
        if (!counts.has(key)) counts.set(key, { label: tag, types: new Set(), count: 0 });
        var topic = counts.get(key);
        topic.types.add(doc.t); topic.count++;
      });
    });
    // Prefer topics connecting articles, lessons and labs over category names.
    var topics = Array.from(counts.values()).sort(function (a,b) {
      return b.types.size - a.types.size || b.count - a.count;
    }).slice(0,6);
    if (!topics.length) return '';
    return '<p class="search-count">常用标签</p><div class="search-topics">' + topics.map(function (topic) {
      return '<button type="button" class="pill" data-search-topic>' + escapeHtml(topic.label) + '</button>';
    }).join('') + '</div>';
  }
  function matches(terms, phrase) {
    return docs.map(function (doc) { return classify(doc, terms, phrase); }).filter(Boolean);
  }
  function search(query) {
    window.clearTimeout(timer); timer = null;
    var q = normalize(query.trim()).replace(/\s+/g,' '); resetResults();
    if (loadError && !docs) {
      announce('暂时无法载入搜索索引，请重新加载。');
      box.innerHTML = '<p class="search-hint">暂时无法载入搜索索引。<button type="button" class="btn ghost" data-search-retry>重新加载</button></p>'; return;
    }
    if (!docs) { renderLoading(); return; }
    if (!q && !offline) {
      announce('输入关键词开始搜索');
      box.innerHTML = suggestions() || '<p class="search-hint">输入关键词开始搜索</p>'; return;
    }
    var terms = q ? keywords(q) : [];
    var prefix = offline ? '离线可读 · ' : '';
    var phrase = terms.join(' '), matched = matches(terms, phrase), parts;
    if (!matched.length) {
      parts = splitTopic(q, docs);
      if (parts) { terms = parts; phrase = terms.join(' '); matched = matches(terms, phrase); }
    }
    results = matched.filter(function (item) { return byType(item.doc); })
      .sort(function (a, b) { return b.score - a.score; });
    if (!results.length) {
      var hint = '没有匹配的' + (selectedType === 'all' ? '结果' : labels[selectedType]);
      if (matched.length) {
        var action = '查看全部 ' + matched.length + ' 条结果';
        announce(prefix + hint + '，' + action);
        box.innerHTML = '<div class="search-hint">' + prefix + hint +
          '<button class="btn ghost" type="button" data-search-show-all>' + action + '</button></div>';
      } else {
        hint = offline ? '本机没有符合条件的离线内容，联网后可搜索全站。' : hint + '，试试更短的关键词。';
        announce(hint);
        box.innerHTML = '<p class="search-hint">' + hint + '</p>' + (offline ? '' : suggestions());
      }
      return;
    }
    var count = prefix + results.length + ' 条结果' + (parts ? ' · ' + parts.join(' + ') : '');
    announce(count);
    var html = '<div class="search-count" aria-hidden="true">' + escapeHtml(count) + '</div>';
    var variants = spellings(terms);
    results.forEach(function (result) {
      var d = result.doc;
      html += '<a class="search-item" href="' + escapeHtml(result.url) + '">'
        + '<span class="st">' + (labels[d.t] || '内容') + (d.date ? ' · ' + escapeHtml(d.date) : '')
        + (result.tag ? ' · ' + escapeHtml(result.tag) : '') + '</span>'
        + '<span class="sname">' + mark(d.title, variants) + '</span>'
        + (result.label ? '<span class="search-section">' + mark(result.label, variants) + '</span>' : '')
        + '<span class="ssum">' + mark(snippet(result, variants, phrase), variants) + '</span></a>';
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
  function selectType(type) {
    selectedType = type;
    filters.querySelectorAll('button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-search-type') === type));
    });
  }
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
    var button = ev.target.closest('[data-search-type],[data-search-show-all]'); if (!button) return;
    selectType(button.getAttribute('data-search-type') || 'all');
    if (ev.pointerType !== 'touch') input.focus({ preventScroll: true });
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
  // 目录共用分词，但仍只查卡片。用户选择搜全站时才加载正文与课件索引。
  window.BlogSearch = {
    normalize: normalize, keywords: keywords, splitTopic: splitTopic,
    searchAll: function (query) {
      input.value = query;
      selectType('all');
      open();
    }
  };
})();
