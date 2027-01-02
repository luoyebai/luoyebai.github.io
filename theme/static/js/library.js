/* 文章目录按需增强。默认页面与分页链接在离线、无脚本时仍然可读。 */
(function () {
  'use strict';

  const outline = document.querySelector('.mobile-toc');
  if (outline) {
    const summary = outline.querySelector('summary');
    outline.addEventListener('keydown', event => {
      if (event.key === 'Escape' && outline.open) {
        outline.open = false;
        summary.focus({ preventScroll: true });
      }
    });
    function closeOutside(event) {
      if (outline.open && !outline.contains(event.target)) outline.open = false;
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    outline.addEventListener('toggle', () => {
      const current = outline.querySelector('a[aria-current="location"]');
      if (!outline.open || !current || !current.offsetHeight) return;
      const panel = outline.querySelector('nav');
      panel.scrollTop += current.getBoundingClientRect().top - panel.getBoundingClientRect().top - panel.clientHeight / 3;
    });
  }

  const tools = document.querySelector('[data-library-tools]');
  if (!tools) return;
  const grid = document.querySelector('[data-library-grid]');
  const pager = document.querySelector('.library .pager');
  const query = tools.querySelector('[data-query]');
  const sort = tools.querySelector('[data-sort]');
  const results = tools.querySelector('[data-results]');
  const clear = tools.querySelector('[data-clear]');
  const searchAll = tools.querySelector('[data-search-all]');
  const search = window.BlogSearch;
  const normalize = search?.normalize || (text => text.toLowerCase());
  const filters = tools.querySelectorAll('[data-filter]');
  const views = tools.querySelectorAll('[data-view]');
  const isLab = tools.dataset.catalog === 'lab';
  const stateKey = isLab ? 'lab' : 'library';

  function readCards(root) {
    if (isLab) return Array.from(root.querySelectorAll('[data-group]'), card => ({
      card, group: card.dataset.group, kind: card.dataset.entry,
      text: normalize([card.dataset.group, card.dataset.words, card.dataset.entry === 'direct'
        ? '独立实验' : card.dataset.entry === 'examples' ? '文内示例' : '本页挑战', card.textContent].join(' '))
    }));
    return Array.from(root.querySelectorAll('article.post-card'), card => ({
      card,
      featured: card.dataset.featured === 'true',
      minutes: Number(card.dataset.minutes),
      date: card.querySelector('time').dateTime,
      tags: Array.from(card.querySelectorAll('.pill'), el => el.textContent.trim()),
      text: normalize(Array.from(card.querySelectorAll('.card-title, .card-summary, .pill'), el => el.textContent).join(' '))
    }));
  }
  const page = readCards(grid);
  const sections = grid.querySelectorAll('[data-lab-section]');
  const matches = {
    all: () => true,
    featured: item => item.featured,
    short: item => item.minutes <= 5,
    long: item => item.minutes >= 15
  };
  const compare = {
    recent: (a, b) => b.date.localeCompare(a.date),
    short: (a, b) => a.minutes - b.minutes,
    long: (a, b) => b.minutes - a.minutes
  };
  let all = tools.dataset.index ? null : page;
  let pending = false;
  let filter = 'all';
  let view = 'grid';

  // 卡片片段只在多页且确实需要跨页筛选时请求，复用静态模板中的封面与标签链接。
  async function loadIndex() {
    pending = true;
    try {
      const response = await fetch(tools.dataset.index, { mode: 'same-origin' });
      if (!response.ok) throw new Error('index');
      const template = document.createElement('template');
      template.innerHTML = await response.text();
      const cards = readCards(template.content);
      if (cards.length > page.length) all = cards;
    } catch (_) { /* 保留当前分页，下一次修改筛选条件时重试。 */ }
    pending = false;
    render();
  }

  function render(requestIndex = false) {
    const phrase = normalize(query.value.trim());
    const keywords = search ? search.keywords(phrase) : phrase.split(/\s+/).filter(Boolean);
    const active = Boolean(keywords.length || filter !== 'all' || (sort && sort.value !== 'default'));
    if (active && !all && !pending && requestIndex) loadIndex();
    filters.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.filter === filter)));
    views.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.view === view)));
    grid.classList.toggle('is-list', view === 'list');
    clear.hidden = !active;
    if (pager) pager.hidden = active && !!all;

    const source = all || page;
    const find = words => source.filter(item =>
      (isLab ? (filter === 'all' || filter === item.group || filter === item.kind) : matches[filter](item)) &&
      words.every(word => item.text.includes(word)));
    let items = active ? find(keywords) : page;
    if (!items.length && !isLab && search) {
      const parts = search.splitTopic(phrase, source);
      if (parts) items = find(parts);
    }
    if (searchAll) searchAll.hidden = !search || pending || !keywords.length || !!items.length;
    if (sort && compare[sort.value]) items.sort(compare[sort.value]);
    if (isLab) {
      // 留在原分区，清除筛选后原锚点、缩略图和卡片次序都不变。
      const visible = new Set(items);
      page.forEach(item => { item.card.hidden = !visible.has(item); });
      sections.forEach(section => {
        section.hidden = !section.querySelector('[data-group]:not([hidden])');
      });
    } else if (items.length !== grid.children.length || items.some((item, i) => grid.children[i] !== item.card)) {
      grid.replaceChildren(...items.map(item => item.card));
    }
    const status = items.length ? '匹配 ' + items.length + (isLab ? ' 个实验' : ' 篇文章')
      : (isLab ? '没有匹配的实验' : '没有匹配的文章');
    results.textContent = !active ? '' : all ? status : pending ? '正在查找全部文章…' : '索引暂不可用，仅在本页筛选 · ' + status;
  }

  // 从本条历史记录恢复筛选，输入的关键词不会拼到 URL 上。
  function update() {
    const state = { filter, view, order: sort?.value, query: query.value };
    try { history.replaceState({ ...history.state, [stateKey]: state }, ''); } catch (_) {}
    render(true);
  }
  filters.forEach(btn => btn.addEventListener('click', () => { filter = btn.dataset.filter; update(); }));
  views.forEach(btn => btn.addEventListener('click', () => { view = btn.dataset.view; update(); }));
  query.addEventListener('input', update);
  searchAll?.addEventListener('click', () => search.searchAll(query.value));
  if (sort) sort.addEventListener('change', update);
  clear.addEventListener('click', () => {
    query.value = '';
    if (sort) sort.value = 'default';
    filter = 'all';
    update();
    query.focus({ preventScroll: true });
  });
  if (isLab) {
    function reveal(id) {
      const target = document.getElementById(id);
      if (id !== 'lab-directory' && !target?.closest('[data-library-grid] [hidden]')) return;
      filter = 'all';
      query.value = '';
      update();
    }
    document.querySelectorAll('.lab-shortcuts a[href^="#"]').forEach(link =>
      link.addEventListener('click', () => reveal(link.hash.slice(1))));
    // A fragment may be revisited after changing filters on the same page.
    addEventListener('hashchange', () => {
      let id;
      try { id = decodeURIComponent(location.hash.slice(1)); } catch (_) { return; }
      if (!document.getElementById(id)?.closest('[data-library-grid] [hidden]')) return;
      reveal(id);
      document.getElementById(id)?.scrollIntoView({ block: 'start' });
    });
  }
  const saved = history.state && history.state[stateKey];
  if (saved) {
    if (Array.from(filters).some(button => button.dataset.filter === saved.filter)) filter = saved.filter;
    if (saved.view === 'list') view = 'list';
    if (sort && Object.prototype.hasOwnProperty.call(compare, saved.order)) sort.value = saved.order;
    query.value = saved.query || '';
  }
  render(true);
  tools.hidden = false;
})();
