/* 本机续读：只在真实阅读后保存；深链接保持原意，恢复位置需读者主动选择。 */
(function () {
  'use strict';
  if (window.parent !== window) return; // 后台预览及嵌入演示不读写阅读记录。
  var KEY = 'blog.reading.v1';
  var RESUME = '#@resume';
  function pathFor(value) {
    try {
      var url = new URL(value, location.href);
      return url.origin === location.origin && /^https?:$/.test(url.protocol) ? url.pathname : '';
    } catch (e) { return ''; }
  }
  function read() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '{}');
      if (raw.version !== 1 || !raw.entries || typeof raw.entries !== 'object') return {};
      var clean = Object.create(null);
      Object.keys(raw.entries).forEach(function (key) {
        var e = raw.entries[key];
        if (pathFor(key) !== key || !e || ['post', 'doc'].indexOf(e.kind) < 0 || !Number.isFinite(e.updated)) return;
        clean[key] = e;
      });
      return clean;
    } catch (e) { return {}; }
  }
  function status(entry) {
    if (!entry) return '未开始';
    if (entry.complete) return '已读完';
    return entry.kind === 'doc' ? '读至第 ' + ((Number(entry.page) || 0) + 1) + ' 页' : '读至 ' + (entry.label || '正文');
  }
  function progress(entry) {
    if (entry.complete) return 100;
    var ratio = entry.kind === 'doc' ? (Number(entry.page) + 1) / Number(entry.total) : entry.ratio;
    // 只有正文末尾进入视口或演示完最后一步才算读完。
    return Number.isFinite(ratio) ? Math.max(0, Math.min(99, Math.round(ratio * 100))) : null;
  }
  function updateMarkers(root, entries) {
    root.querySelectorAll('[data-reading-url]').forEach(function (el) {
      var entry = entries[pathFor(el.getAttribute('data-reading-url'))];
      var state = entry ? entry.complete ? 'complete' : 'reading' : 'unread';
      if (el.getAttribute('data-reading-state') !== state) el.setAttribute('data-reading-state', state);
      var label = el.querySelector('[data-reading-status]');
      if (label) label.textContent = status(entry);
      var marker = el.querySelector('[data-card-progress]');
      if (!marker) return;
      var link = el.tagName === 'A' ? el : el.querySelector('.card-link');
      var show = entry && entry.kind === 'post' && (entry.complete || Number.isFinite(entry.ratio));
      marker.hidden = !show;
      if (!show) {
        marker.textContent = '';
        if (link) link.removeAttribute('aria-description');
        return;
      }
      var percent = progress(entry);
      marker.textContent = entry.complete ? '已读完' : '读至 ' + percent + '%';
      marker.style.setProperty('--card-progress', percent + '%');
      if (link) link.setAttribute('aria-description', marker.textContent);
    });
  }
  // 跟随这一条浏览历史，返回时在恢复滚动位置之前展开。新开的首页仍保持精简。
  function rememberList(name, open) {
    try { history.replaceState({ ...history.state, [name]: open }, ''); } catch (e) {}
  }
  // 沿用原来的文章节点。续读占用的位置由后续文章补上，三个区域不会重复推荐。
  function prepareJournal() {
    var journal = document.querySelector('.home-journal');
    if (!journal) return;
    var notes = journal.querySelector('.recent-notes');
    var latest = journal.querySelector('.latest-list');
    var featured = journal.querySelector('.compact-stories');
    var alternates = document.getElementById('journal-alternates').content;
    var pool = function (selector) {
      var main = Array.from(journal.querySelectorAll(selector));
      return { limit: main.length, cards: main.concat(Array.from(alternates.querySelectorAll(selector))) };
    };
    var news = pool('.latest-entry'), picks = pool('.post-card');
    var compact = window.matchMedia('(max-width: 920px)');
    var extra = document.createElement('details');
    var summary = document.createElement('summary');
    summary.className = 'home-expand';
    extra.className = 'latest-more';
    var moreCount = 0;
    var expandedOnMobile = !!history.state?.latestExpanded;
    function labelLatest() {
      summary.textContent = extra.open ? '收起' : '展开其余 ' + moreCount + ' 篇';
    }
    function sizeLatest() {
      summary.hidden = !compact.matches;
      extra.open = !compact.matches || expandedOnMobile || extra.contains(document.activeElement);
      labelLatest();
    }
    extra.addEventListener('toggle', function () {
      if (compact.matches && expandedOnMobile !== extra.open) {
        expandedOnMobile = extra.open;
        rememberList('latestExpanded', extra.open);
      }
      labelLatest();
    });
    compact.addEventListener('change', sizeLatest);
    // 仅记录是否来过。后退时仍按原来那次访问排列，读过内容则优先续读。
    var returning = history.state?.homeReturning;
    if (returning === undefined) {
      try {
        returning = localStorage.getItem('blog.home.visited') === '1';
        if (!returning) localStorage.setItem('blog.home.visited', '1');
      } catch (_) { returning = false; }
      rememberList('homeReturning', returning);
    }
    // 桌面固定左右栏。只有首次打开单栏首页时才把精选提到最近更新前面。
    function orderJournal() {
      if (!notes || !featured) return;
      var first = compact.matches && !returning ? featured.closest('.featured-notes') : notes;
      if (journal.firstElementChild !== first) journal.prepend(first);
    }
    compact.addEventListener('change', orderJournal);
    function replace(container, children) {
      if (container.children.length !== children.length || children.some((el,i) => container.children[i] !== el)) {
        container.replaceChildren(...children);
      }
    }
    return function (recent, hasHistory) {
      if (hasHistory) returning = true;
      orderJournal();
      var used = new Set(recent);
      function choose(group) {
        var result = [];
        for (var card of group.cards) {
          if (result.length >= group.limit) break;
          var key = pathFor(card.dataset.readingUrl);
          if (!used.has(key)) { result.push(card); used.add(key); }
        }
        return result;
      }
      if (latest) {
        var rows = choose(news);
        notes.hidden = !rows.length;
        moreCount = Math.max(0, rows.length - 3);
        replace(extra, [summary, ...rows.slice(3)]);
        replace(latest, moreCount ? [...rows.slice(0,3), extra] : rows);
        sizeLatest();
      }
      if (featured) {
        var selected = choose(picks);
        featured.closest('.featured-notes').hidden = !selected.length;
        replace(featured, selected);
      }
    };
  }

  // 各方向分别显示上次在读的一步。读完后再推荐顺序中的下一步。
  function updatePath(path, entries) {
    var header = path.querySelector('.path-heading');
    if (!header) return;
    var steps = Array.from(path.querySelectorAll('.path-steps [data-reading-url]'));
    var done = 0, latest = null, firstUnread = null;
    steps.forEach(function (link) {
      var url = pathFor(link.dataset.readingUrl);
      var entry = entries[url];
      if (entry?.complete) { done++; return; }
      if (!entry) {
        if (!firstUnread && url) firstUnread = { link, url };
        return;
      }
      if (!latest || entry.updated > latest.updated) latest = { link, url, updated:entry.updated };
    });
    var summary = header.querySelector('.path-progress');
    if (!done && !latest) { summary?.remove(); return; }
    if (!summary) {
      summary = document.createElement('div');
      summary.className = 'path-progress';
      header.appendChild(summary);
    }
    summary.textContent = '已读完 ' + done + ' / ' + steps.length;
    var target = latest || firstUnread;
    if (target) {
      var next = document.createElement('a');
      next.href = target.url + (latest ? RESUME : '');
      var title = target.link.querySelector('h3') || target.link;
      next.textContent = (latest ? '继续阅读' : '下一步') + ' · ' + title.textContent.trim() + ' →';
      summary.appendChild(next);
    }
  }

  var syncJournal;
  function updateDiscovery() {
    var entries = read();
    var keys = Object.keys(entries);
    var recent = keys.filter(function (key) { return !entries[key].complete && !entries[key].dismissed; })
      .sort(function (a, b) { return entries[b].updated - entries[a].updated; }).slice(0, 3);
    if (syncJournal) syncJournal(recent, keys.length > 0);
    updateMarkers(document, entries);
    document.querySelectorAll('[data-learning-path]').forEach(path => updatePath(path, entries));
    document.querySelectorAll('[data-reading-recent]').forEach(function (section) {
      var list = section.querySelector('[data-reading-recent-list]');
      if (!list) return;
      var focused = list.contains(document.activeElement) ? document.activeElement : null;
      var previous = focused && focused.closest('.recent-item')?.dataset.entry;
      var items = [];
      recent.forEach(function (key) {
        var entry = entries[key], a = document.createElement('a');
        var item = document.createElement('div');
        item.className = 'recent-item';
        item.dataset.entry = key;
        a.className = 'reading-recent-link'; a.href = key + RESUME;
        var title = document.createElement('strong'), detail = document.createElement('small');
        title.textContent = entry.title || '继续阅读';
        var percent = progress(entry);
        if (percent !== null) {
          var meter = document.createElement('span');
          meter.className = 'card-progress';
          meter.style.setProperty('--card-progress', percent + '%');
          meter.textContent = entry.kind === 'doc' ? '第 ' + (Number(entry.page) + 1) + ' 页 / 共 ' + entry.total + ' 页' : percent + '%';
          detail.appendChild(meter);
        }
        var locationLabel = document.createElement('span');
        locationLabel.textContent = entry.kind === 'doc' && percent !== null ? entry.label || '' : status(entry);
        detail.appendChild(locationLabel);
        var options = document.getElementById('recent-options').content.firstElementChild.cloneNode(true);
        options.setAttribute('aria-label', '管理续读 · ' + title.textContent);
        options.dataset.hint = '管理续读';
        a.append(title, detail);
        item.append(a, options);
        items.push(item);
      });
      list.replaceChildren(...items);
      if (previous) {
        var same = items.find(item => item.dataset.entry === previous);
        if (same) same.querySelector(focused.tagName === 'A' ? 'a' : 'button').focus({preventScroll:true});
      }
      section.hidden = !list.children.length;
      var toggle = section.querySelector('[data-recent-toggle]');
      if (toggle) {
        toggle.hidden = list.children.length <= 1;
        function expand(open) {
          toggle.setAttribute('aria-expanded', String(open));
          toggle.textContent = open ? '收起' : '另有 ' + (list.children.length - 1) + ' 篇';
        }
        expand(!toggle.hidden && !!history.state?.recentExpanded);
        toggle.onclick = function () {
          var open = toggle.getAttribute('aria-expanded') !== 'true';
          expand(open);
          rememberList('recentExpanded', open);
        };
      }
    });
  }
  function bindRecentActions() {
    var shelf = document.querySelector('[data-reading-recent]');
    if (!shelf) return;
    var notice = document.querySelector('.reading-feedback');
    var undo = notice.querySelector('[data-undo]');
    var timer;
    function dismissNotice() {
      clearTimeout(timer);
      notice.hidden = true;
      undo.onclick = null;
    }
    function finishSoon() {
      clearTimeout(timer);
      timer = setTimeout(dismissNotice, 8000);
    }
    notice.querySelector('[data-dismiss]').onclick = dismissNotice;
    notice.addEventListener('focusin', () => clearTimeout(timer));
    notice.addEventListener('focusout', finishSoon);
    notice.addEventListener('pointerenter', () => clearTimeout(timer));
    notice.addEventListener('pointerleave', finishSoon);
    function announce(text, revert) {
      notice.hidden = false;
      notice.querySelector('[role=status]').textContent = text;
      undo.hidden = !revert;
      undo.onclick = revert || null;
      finishSoon();
    }
    function write(entries) {
      try { localStorage.setItem(KEY, JSON.stringify({ version: 1, entries: entries })); }
      catch (err) { announce('浏览器未能保存阅读记录'); return false; }
      updateDiscovery();
      return true;
    }
    shelf.addEventListener('reading:action', function (event) {
      var item = event.target.closest('.recent-item');
      if (!item || !['complete', 'dismiss'].includes(event.detail)) return;
      var keyboard = event.target.matches(':focus-visible');
      var key = item.dataset.entry;
      var entries = read(), before = entries[key];
      if (!before) return;
      var done = event.detail === 'complete';
      // 只从首页移除，不清除文章记录。重新阅读时会产生新的进度。
      var after = { ...before, [done ? 'complete' : 'dismissed']: true };
      entries[key] = after;
      if (!write(entries)) return;
      announce(done ? '已标为已读' : '已移除，进度已保留', function () {
        var current = read();
        if (JSON.stringify(current[key]) !== JSON.stringify(after)) {
          announce('阅读进度已更新，已保留最新记录');
          return;
        }
        current[key] = before;
        if (write(current)) {
          dismissNotice();
          var restored = Array.from(shelf.querySelectorAll('.recent-item')).find(row => row.dataset.entry === key);
          if (restored) restored.querySelector('a').focus({preventScroll:true});
        }
      });
      var next = shelf.querySelector('.card-options') || (keyboard ? undo : null);
      next?.focus({preventScroll:true});
    });
  }

  function init() {
    syncJournal = prepareJournal();
    bindRecentActions();
    updateDiscovery();
    window.addEventListener('storage', function (event) { if (event.key === KEY || event.key === null) updateDiscovery(); });
    window.addEventListener('pageshow', function (event) { if (event.persisted) updateDiscovery(); });
    var grid = document.querySelector('.library [data-library-grid]');
    if (grid && window.MutationObserver) {
      // 仅观察列表直接子节点。跨页筛选会替换卡片，写入进度文本不会再次触发。
      new MutationObserver(function () { updateMarkers(grid, read()); }).observe(grid, { childList: true });
    }
    var deck = document.getElementById('deck'), api = window.__deck;
    var prose = document.body.classList.contains('page-post') ? document.querySelector('.post-main > .prose') : null;
    var isDoc = !!(deck && api && api.bookmark);
    if (!isDoc && !prose) return;
    var kind = isDoc ? 'doc' : 'post', route = location.pathname;
    var titleNode = document.querySelector(isDoc ? '.doc-title' : '.phero-title');
    var title = titleNode ? titleNode.textContent.trim() : document.title;
    var headings = prose ? Array.from(prose.querySelectorAll('h2[id], h3[id], h4[id]')) : [];
    var saved = read()[route], pending = null, dirty = false, suppress = false;
    var lastWrite = 0, saveInterval = 1200;
    var eligible = !saved || !!location.hash;
    var tools = document.createElement('div'); tools.className = 'reading-tools';
    var resume = document.createElement('div'); resume.className = 'reading-resume'; resume.hidden = true;
    var focus = document.createElement('button'); focus.type = 'button'; focus.className = 'btn ghost';
    focus.setAttribute('data-toggle-focus', '');
    var focused = document.documentElement.getAttribute('data-focus') === 'on';
    focus.textContent = focused ? '退出专注' : '专注阅读'; focus.setAttribute('aria-pressed', String(focused));
    var note = document.createElement('span'); note.className = 'reading-note'; note.textContent = '阅读进度仅保存在本机';
    var actions = document.createElement('div'); actions.className = 'reading-actions'; actions.append(focus, note);
    tools.append(resume, actions);
    (isDoc ? deck : prose).before(tools);
    function dismiss() { eligible = true; resume.hidden = true; }
    function button(text, action) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost'; b.textContent = text;
      b.addEventListener('click', action); return b;
    }
    function articlePosition() {
      var rect = prose.getBoundingClientRect();
      if (rect.top > 160) return null;
      var heading = null;
      headings.forEach(function (h) { if (h.getBoundingClientRect().top <= 160) heading = h; });
      var anchorRect = (heading || prose).getBoundingClientRect();
      var range = Math.max(1, rect.height - innerHeight + 120);
      return { anchor: heading ? heading.id : '', label: heading ? heading.textContent.replace(/#\s*$/, '').trim() : '正文',
        offset: Math.max(0, 120 - anchorRect.top), ratio: Math.max(0, Math.min(1, (120 - rect.top) / range)),
        complete: rect.bottom <= innerHeight + 40 && rect.top < 120 };
    }
    function snapshot() {
      var pos = isDoc ? api.bookmark() : articlePosition();
      if (!pos) return null;
      return Object.assign({ kind: kind, title: title.slice(0, 180), updated: Date.now() }, pos);
    }
    function flush() {
      window.clearTimeout(pending); pending = null;
      if (!eligible || !dirty || suppress) return;
      dirty = false;
      var entry = snapshot(); if (!entry) return;
      var entries = read(); entries[route] = entry;
      var keys = Object.keys(entries).sort(function (a, b) { return entries[b].updated - entries[a].updated; });
      keys.slice(100).forEach(function (key) { delete entries[key]; });
      try {
        localStorage.setItem(KEY, JSON.stringify({ version: 1, entries: entries }));
        lastWrite = entry.updated;
      } catch (e) { /* 存储不可用时仍能正常阅读 */ }
    }
    function changed() {
      if (suppress) return;
      dirty = true;
      if (!eligible) return;
      if (pending === null) pending = window.setTimeout(flush, saveInterval);
    }
    function resumeReading() {
      dismiss(); suppress = true;
      if (isDoc) api.restore(saved);
      else {
        var target = saved.anchor ? document.getElementById(saved.anchor) : prose;
        if (target && prose.contains(target)) {
          window.scrollTo({ top: Math.max(0, scrollY + target.getBoundingClientRect().top - 120 + (Number(saved.offset) || 0)), behavior: 'auto' });
        } else {
          var rect = prose.getBoundingClientRect();
          window.scrollTo({ top: Math.max(0, scrollY + rect.top - 120 + Math.max(0, Math.min(1, Number(saved.ratio) || 0)) * Math.max(1, rect.height - innerHeight + 120)), behavior: 'auto' });
        }
      }
      suppress = false; changed();
    }
    function restart() {
      dismiss(); suppress = true;
      if (isDoc) api.restore({ page: 0, step: 0, mode: api.state().mode });
      else window.scrollTo({ top: Math.max(0, scrollY + prose.getBoundingClientRect().top - 120), behavior: 'auto' });
      suppress = false; changed();
    }
    // 首页的续读链接是一次明确的恢复请求。片段不会发给服务器，也不改变离线缓存键。
    // 普通链接仍让读者自己选，正文锚点与课件页码优先。
    var requested = location.hash === RESUME;
    if (requested) {
      try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) {}
    }
    if (requested && saved && saved.kind === kind && !saved.complete) {
      var startY = window.scrollY;
      var restore = function () {
        if (window.scrollY === startY && !dirty && (!location.hash || location.hash === RESUME)) resumeReading();
      };
      // 等字形参与排版后再计算段落偏移，期间如果读者已滚动或翻页，就保留当前位置。
      if (document.fonts) document.fonts.ready.then(restore);
      else restore();
    } else if (saved && saved.kind === kind && !location.hash) {
      var message = document.createElement('p');
      message.textContent = saved.complete ? '这篇内容上次已读完，可以从头再看。' : '上次' + status(saved) + (isDoc && saved.step ? ' · 已展开 ' + saved.step + ' 步' : '') + '。';
      resume.appendChild(message);
      if (!saved.complete) resume.appendChild(button('继续阅读', resumeReading));
      resume.appendChild(button('从头开始', restart)); resume.hidden = false;
    }
    if (isDoc) deck.addEventListener('deck:change', function () {
      if (suppress) return;
      // 用户直接翻页即选择了新的阅读起点；不让旧提示覆盖刚刚的操作。
      dismiss(); changed();
    });
    window.addEventListener('scroll', function () {
      // 阅读工具还在视口内时保留选择，避免小屏读者刚滑到按钮就失去入口。
      if (!eligible && prose && prose.getBoundingClientRect().top <= 120) dismiss();
      changed();
    }, { passive: true });
    // 首次停下来就记住正文位置，快速离开也能续读。连续滚动和旧浏览器保留定时保存。
    if (prose) document.addEventListener('scrollend', function () {
      if (dirty && Date.now() - lastWrite >= saveInterval) flush();
    }, { passive: true });
    window.addEventListener('hashchange', function () { dismiss(); changed(); });
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', function () { if (document.hidden) flush(); });
  }
  if (document.readyState === 'complete') init();
  else document.addEventListener('DOMContentLoaded', init, { once: true });
})();
