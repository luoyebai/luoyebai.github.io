/* One action sheet serves all article and project cards, including later pages. */
(() => {
  if (!document.querySelector('.card-link, [data-reading-recent]') || !window.HTMLDialogElement) return;
  const sheet = document.createElement('dialog');
  sheet.className = 'ui-dialog card-actions';
  sheet.setAttribute('aria-label','卡片操作');
  const icon = path => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  sheet.innerHTML = '<div class="card-preview-meta"></div><section hidden><h2 id="card-preview-title"></h2><p></p><div class="card-excerpt"></div></section>' +
    '<nav aria-label="快捷操作">' +
    '<button type="button" data-reading-action="complete" hidden>'+icon('M20 6 9 17l-5-5')+'标为已读</button>' +
    '<button type="button" data-reading-action="dismiss" hidden>'+icon('M5 12h14M3 6h18M3 18h18')+'从续读移除</button>' +
    '<button type="button" data-preview>'+icon('M2 12Q12 -5 22 12Q12 29 2 12ZM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0')+'快速预览</button>' +
    '<a data-open>'+icon('M4 12h16m-7-7 7 7-7 7')+'<span>打开全文</span></a>' +
    '<a data-tab target="_blank" rel="noopener" aria-label="在新标签页打开" title="在新标签页打开">'+icon('M14 4h6v6m0-6L10 14m9 0v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4')+'<span>在新标签页打开</span></a>' +
    '<button type="button" data-copy>'+icon('M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2')+'复制链接</button>' +
    '<button type="button" data-close aria-label="关闭">'+icon('M6 6l12 12M6 18 18 6')+'<span>关闭</span></button></nav>' +
    '<span role="status"></span>';
  const get = s => sheet.querySelector(s);
  const status = get('[role=status]');
  let owner, point, request, copyAttempt = 0;
  document.body.append(sheet);
  document.documentElement.classList.add('has-card-actions');

  function resetCopy() {
    copyAttempt++;
    get('input')?.remove();
    status.textContent = '';
  }
  function keepVisible() {
    if (!sheet.open) return;
    // 缩放时可见窗口可能小于布局视口，且左上角不再是 (0,0)。
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft || 0) + 12;
    const top = (viewport?.offsetTop || 0) + 12;
    const width = (viewport?.width || innerWidth) - 24;
    const height = (viewport?.height || innerHeight) - 24;
    const style = sheet.style;
    style.maxWidth = width + 'px';
    style.maxHeight = height + 'px';
    if (sheet.classList.contains('is-preview')) {
      style.left = left + width / 2 + 'px';
      style.top = top + height / 2 + 'px';
      return;
    }
    const box = point || owner.getBoundingClientRect();
    const above = box.top - top - 8;
    const below = top + height - box.bottom - 8;
    const up = below < sheet.offsetHeight && above > below;
    const space = up ? above : below;
    // 横屏时两侧都不够高，保留滚动空间；极矮视口优先保证菜单可操作。
    if (space >= 112 && space < sheet.offsetHeight) style.maxHeight = space + 'px';
    const x = point ? box.right : box.right - sheet.offsetWidth;
    const y = up ? box.top - 8 - sheet.offsetHeight : box.bottom + 8;
    style.left = Math.max(left, Math.min(left + width - sheet.offsetWidth, x)) + 'px';
    style.top = Math.max(top, Math.min(top + height - sheet.offsetHeight, y)) + 'px';
  }
  window.addEventListener('resize', keepVisible);
  window.addEventListener('scroll', keepVisible, {passive:true});
  window.visualViewport?.addEventListener('resize', keepVisible);
  window.visualViewport?.addEventListener('scroll', keepVisible);
  function open(card, position) {
    const recent = card.matches('.recent-item');
    const link = card.querySelector(recent ? '.reading-recent-link' : '.card-link');
    if (!link || link.origin !== location.origin || sheet.open) return;
    owner = card.querySelector('.card-options');
    owner.setAttribute('aria-expanded','true');
    point = position && {top:position.clientY, bottom:position.clientY, right:position.clientX};
    // 分享、另开标签、从头打开都不能带上本机的续读指令。
    get('[data-open]').href = get('[data-tab]').href = recent ? link.pathname : link.href;
    get('[data-open] span').textContent = recent ? '从头打开' : '打开全文';
    get('h2').textContent = card.querySelector(recent ? 'strong' : '.card-title').textContent;
    const summary = card.querySelector('.card-summary');
    get('p').textContent = summary?.dataset.previewSummary || summary?.textContent || '';
    get('.card-preview-meta').textContent = [
      card.querySelector('time')?.textContent,
      card.dataset.minutes && card.dataset.minutes + ' 分钟阅读'
    ].filter(Boolean).join('  ·  ');
    resetCopy();
    get('section').hidden = true;
    get('[data-preview]').hidden = recent;
    sheet.querySelectorAll('[data-reading-action]').forEach(button => { button.hidden = !recent; });
    get('.card-excerpt').textContent = '';
    sheet.classList.remove('is-preview');
    sheet.removeAttribute('aria-labelledby');
    sheet.showModal();
    keepVisible();
    sheet.scrollTop = 0;
    get('nav > :not([hidden])').focus({preventScroll:true});
  }
  document.addEventListener('click',e => {
    const button = e.target.closest('.card-options');
    if (button) open(button.closest('.card, .recent-item'));
  });
  document.addEventListener('contextmenu',e => {
    const link = e.target.closest('.card > .card-link');
    if (!link || e.shiftKey || e.defaultPrevented || e.pointerType === 'touch') return;
    e.preventDefault();
    open(link.closest('.card'),e);
  });
  sheet.onclose = () => {
    request?.abort();
    resetCopy();
    owner.setAttribute('aria-expanded','false');
    owner.focus({preventScroll:true});
  };
  sheet.onkeydown = e => {
    if (!['ArrowUp','ArrowDown','Home','End'].includes(e.key) || !e.target.closest('nav')) return;
    const items = [...sheet.querySelectorAll('nav > :not([hidden])')];
    const index = items.indexOf(document.activeElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
      (index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next].focus();
    e.preventDefault();
  };
  sheet.onclick = e => {
    const rect = sheet.getBoundingClientRect();
    if (e.target === sheet && (e.clientX<rect.left || e.clientX>rect.right ||
        e.clientY<rect.top || e.clientY>rect.bottom)) sheet.close();
  };
  get('[data-close]').onclick = () => sheet.close();
  sheet.querySelectorAll('[data-reading-action]').forEach(button => {
    button.onclick = () => {
      sheet.close();
      owner.dispatchEvent(new CustomEvent('reading:action', {bubbles:true, detail:button.dataset.readingAction}));
    };
  });
  get('[data-open]').onclick = () => sheet.close();
  get('[data-tab]').onclick = () => sheet.close();
  get('[data-copy]').onclick = async () => {
    const url = get('[data-open]').href;
    resetCopy();
    const attempt = copyAttempt;
    try {
      await navigator.clipboard.writeText(url);
      if (!sheet.open || attempt !== copyAttempt) return;
      status.textContent = '已复制链接';
      keepVisible();
      sheet.scrollTop = sheet.scrollHeight;
    } catch {
      if (!sheet.open || attempt !== copyAttempt) return;
      status.textContent = '请手动复制下方链接';
      const field = document.createElement('input');
      field.readOnly = true;
      field.setAttribute('aria-label','手动复制链接');
      field.value = url;
      sheet.append(field);
      keepVisible();
      field.focus({preventScroll:true});
      field.select();
      sheet.scrollTop = sheet.scrollHeight;
    }
  };
  get('[data-preview]').onclick = async () => {
    resetCopy();
    sheet.classList.add('is-preview');
    get('[data-preview]').hidden = true;
    get('section').hidden = false;
    get('section').scrollTop = 0;
    sheet.setAttribute('aria-labelledby','card-preview-title');
    keepVisible();
    sheet.scrollTop = 0;
    get('[data-open]').focus({preventScroll:true});
    const {signal} = request = new AbortController();
    try {
      const response = await fetch(get('[data-open]').href, {signal});
      if (!response.ok) return;
      const html = await response.text();
      if (signal.aborted) return;
      // A template stays inert. Only plain excerpts are copied to the page.
      const parsed = document.createElement('template');
      parsed.innerHTML = html;
      const lines = [...parsed.content.querySelectorAll('.prose > p')].filter(p =>
        !p.hidden && !p.querySelector('img,video,iframe,script,style,[data-tex]') && p.textContent.trim().length > 18);
      for (const p of lines.slice(0,2)) {
        const excerpt = document.createElement('p');
        excerpt.textContent = p.textContent.trim();
        get('.card-excerpt').append(excerpt);
      }
    } catch { /* Retain the pre-rendered summary when offline. */ }
  };
})();
