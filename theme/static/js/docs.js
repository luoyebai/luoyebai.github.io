/* =========================================================================
   docs.js — 「文档」区的幻灯片阅读器
   只在 /docs/<slug>/ 加载。

   做四件事：
     1. 逐页 / 分步 / 通读（默认显示完整一页，无 JS 时退化成通读）
     2. 键盘翻页：←/→、↑/↓、Shift+空格/空格、PgUp/PgDn、Home/End
     3. 目录抽屉 + 进度条 + 章节名 + 页码
     4. 全屏演示（F），Esc 退出

   按当前画框和排版后的实际高度适配字号，分步演示时预留完整内容的位置。
   ========================================================================= */
(function () {
  'use strict';

  var deck = document.getElementById('deck');
  if (!deck) return;

  var stage = deck.querySelector('[data-deck-stage]');
  var slides = [].slice.call(deck.querySelectorAll('.slide'));
  if (!stage || !slides.length) return;

  var elNo = deck.querySelector('[data-deck-no]');
  var elSection = deck.querySelector('[data-deck-section]');
  var elProgress = deck.querySelector('[data-deck-progress]');
  var outline = deck.querySelector('[data-deck-outline-panel]');
  var outlineBtn = deck.querySelector('[data-deck-outline]');
  var largeBtn = deck.querySelector('[data-deck-large]');
  var large = false;
  var cur = 0;
  var mode = 'paged';
  var stepped = false;
  var fragments = slides.map(function (slide) { return Array.from(slide.querySelectorAll('.deck-fragment')); });
  var steps = slides.map(function () { return 0; });
  var stepInfo = document.createElement('span');
  stepInfo.className = 'deck-step-info';
  stepInfo.setAttribute('aria-live', 'polite');
  if (elSection) elSection.after(stepInfo);
  // Keep the existing slide DOM, running snippets, page number and reveal count.
  // On short screens an entire listing can otherwise shrink to a few pixels.
  function revealFragment() {
    if (!large || !stepped) return;
    var slide = slides[cur];
    var item = fragments[cur][steps[cur] - 1];
    if (!item) { slide.scrollTop = 0; return; }
    var target = item.getBoundingClientRect(), box = slide.getBoundingClientRect();
    if (target.bottom > box.bottom - 8 || target.top < box.top) {
      slide.scrollTop += target.top - box.top - 12;
    }
  }
  if (largeBtn) largeBtn.addEventListener('click', function (event) {
    large = !large;
    largeBtn.setAttribute('aria-pressed', String(large));
    deck.classList.toggle('is-large', large);
    slides[cur].scrollTop = 0;
    fitSlide(true);
    updateHint();
    revealFragment();
    if (event.detail) stage.focus({preventScroll:true});
  });
  function advance(direction) {
    if (stepped) {
      if (direction > 0 && steps[cur] < fragments[cur].length) { steps[cur]++; paint(false); revealFragment(); return; }
      if (direction < 0 && steps[cur] > 0) { steps[cur]--; paint(false); revealFragment(); return; }
      var target = clampNo(cur + direction);
      if (target !== cur) steps[target] = direction < 0 ? fragments[target].length : 0;
    }
    go(cur + direction, true);
  }
  var STORE = 'blog.deck.mode';
  function calm() { return matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.getAttribute('data-motion') === 'off'; }
  slides.forEach(function (slide, i) {
    slide.setAttribute('data-page-label', String(i + 1).padStart(2, '0') + ' / ' + slides.length);
    // A sequence of short listings has the same vertical cost as one long
    // example. Count the rendered listings only, not hidden demo sources.
    var listings = slide.querySelectorAll('.code-block[data-lines]');
    var lines = 0;
    listings.forEach(function (block) { lines += Number(block.getAttribute('data-lines')) || 0; });
    slide.classList.toggle('has-long-code', lines >= 8 || listings.length > 1);
  });
  var jump = document.createElement('input');
  jump.type = 'number'; jump.min = '1'; jump.max = String(slides.length);
  jump.className = 'deck-jump'; jump.setAttribute('aria-label', '跳转到页码');
  if (elNo) { elNo.hidden = true; elNo.after(jump); }
  function commitJump() {
    var raw = jump.value.trim(), n = Number(raw);
    if (raw && Number.isFinite(n)) go(Math.round(n) - 1, true);
    jump.value = String(cur + 1);
  }
  jump.addEventListener('change', commitJump);
  jump.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault(); e.stopPropagation();
      commitJump(); jump.blur(); stage.focus({preventScroll:true});
    }
  });
  if (outline) outline.querySelectorAll('[data-deck-goto]').forEach(function (button) {
    var index = Number(button.getAttribute('data-deck-goto'));
    var number = button.querySelector('.ol-no');
    if (number) number.textContent = String(index + 1).padStart(2, '0');
    var preview = document.createElement('small');
    preview.className = 'deck-outline-preview';
    var source = slides[index].querySelector('p, li');
    preview.textContent = source ? source.textContent.trim().slice(0, 85) : '章节标题';
    button.append(preview);
  });
  // Only measure the visible page. Pending fragments retain their layout so a
  // reveal does not move the title, resize code, or disturb interactive demos.
  var lastFit = null, fitFrame = 0;
  // Only read/write layout in a new frame, never while the browser is
  // delivering resize notifications for the stage and its descendants.
  var resize = window.ResizeObserver && new ResizeObserver(scheduleFit);
  if (resize) resize.observe(stage);
  function scheduleFit() {
    if (fitFrame || mode !== 'paged') return;
    fitFrame = requestAnimationFrame(function () { fitFrame = 0; fitSlide(true); });
  }
  function fitSlide(force) {
    var slide = slides[cur], inner = slide.querySelector('.slide-inner');
    if (mode !== 'paged' || large || !inner) {
      if (lastFit && resize) resize.unobserve(lastFit.inner);
      lastFit = null;
      return;
    }
    if (!slide.clientWidth || !slide.clientHeight) return;
    var css = getComputedStyle(slide);
    var width = slide.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    var height = slide.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) - 2;
    if (width < 1 || height < 1) return;
    if (!force && lastFit && lastFit.inner === inner && lastFit.width === width &&
        lastFit.height === height && lastFit.content === inner.offsetHeight) return;
    if (lastFit && resize && lastFit.inner !== inner) resize.unobserve(lastFit.inner);

    var style = inner.style;
    style.removeProperty('--fit-zoom');
    var boxes = inner.querySelectorAll('.table-wrap, .math-block, .katex-display, .code-pre');
    function fits(size, zoom) {
      style.setProperty('--fit-size', size + 'px');
      return inner.offsetHeight * zoom <= height && inner.scrollWidth <= inner.clientWidth + 1 &&
        !Array.prototype.some.call(boxes, function (box) {
          return box.clientWidth && box.scrollWidth > box.clientWidth + 1;
        });
    }
    // Keep the same vertical reading order at every size. Search the actual
    // single-column layout, including line wrapping and page-number padding.
    var low = 10, high = Math.min(64, Math.max(36, width / 22 + 10), height / 5);
    function findSize() {
      while (high - low > .25) {
        var mid = (low + high) / 2;
        if (fits(mid, 1)) low = mid;
        else high = mid;
      }
    }
    if (fits(low, 1)) {
      findSize();
      // Recheck the chosen size after wrapping. Text can acquire an extra
      // line in Firefox when a code listing switches from small to large.
      if (!fits(low, 1)) {
        high = low;
        low = 10;
        findSize();
        style.setProperty('--fit-size', low + 'px');
      }
    } else {
      // offsetHeight is unzoomed. Reflow at each candidate width to avoid
      // shrinking twice when a wrapped line disappears at a smaller scale.
      var lo = 0, hi = 1;
      for (var i = 0; i < 8; i++) {
        var zoom = (lo + hi) / 2;
        style.setProperty('--fit-zoom', String(zoom));
        if (fits(10, zoom)) lo = zoom;
        else hi = zoom;
      }
      style.setProperty('--fit-zoom', String(lo || 1));
    }
    if (resize && lastFit?.inner !== inner) resize.observe(inner);
    lastFit = { inner:inner, width:width, height:height, content:inner.offsetHeight };
  }
  window.addEventListener('resize', scheduleFit);
  stage.addEventListener('load', scheduleFit, true);
  if (document.fonts) {
    document.fonts.ready.then(scheduleFit);
    document.fonts.addEventListener('loadingdone', scheduleFit);
  }
  if (window.Theme) window.Theme.onChange(scheduleFit);

  // Keep the running example and the slide at their original size while a
  // reader inspects long source code. The dialog is inside the fullscreen root.
  if (window.HTMLDialogElement) {
    deck.querySelectorAll('.code-tools, .demo-actions').forEach(function (tools) {
      var block = tools.closest('.code-block, .demo');
      var pre = block && block.querySelector('.code-pre');
      if (!pre) return;
      var open = document.createElement('button');
      open.type = 'button';
      open.className = 'deck-inspect-code code-copy';
      open.textContent = block.matches('.demo') ? '查看代码' : '放大';
      open.setAttribute('aria-haspopup', 'dialog');
      tools.prepend(open);
      open.addEventListener('click', function () {
        var viewer = document.createElement('dialog');
        viewer.className = 'ui-dialog deck-code-view';
        viewer.setAttribute('aria-labelledby', 'deck-code-title');
        viewer.innerHTML = '<div class="code-head"><strong id="deck-code-title"></strong>' +
          '<div class="code-tools"><button type="button" class="code-copy" data-copy><span data-copy-label>复制</span></button>' +
          '<button type="button" class="deck-btn deck-btn--text">关闭</button></div></div>';
        viewer.querySelector('strong').textContent = block.querySelector('.code-lang,.demo-lang')?.textContent || '代码';
        var source = pre.cloneNode(true);
        source.hidden = false;
        source.removeAttribute('data-demo-code');
        source.tabIndex = 0;
        viewer.append(source);
        viewer.querySelector('.deck-btn').onclick = function () { viewer.close(); };
        viewer.addEventListener('close', function () { viewer.remove(); });
        deck.append(viewer);
        viewer.showModal();
        source.focus({preventScroll:true});
      });
    });
  }

  function closest(el, sel) {
    return (el && el.closest) ? el.closest(sel) : null;
  }

  /* ---------- 工具 ---------- */

  /* 一张幻灯片属于哪一节：往前找最近的一个「节」开头的幻灯片 */
  function sectionOf(i) {
    for (var k = i; k >= 0; k--) {
      if (slides[k].hasAttribute('data-section') && slides[k].getAttribute('data-title')) {
        return slides[k].getAttribute('data-title');
      }
    }
    return '';
  }

  function clampNo(n) {
    return Math.max(0, Math.min(slides.length - 1, n));
  }

  function paint(animate) {
    stepInfo.textContent = stepped && fragments[cur].length ? '展开 ' + steps[cur] + ' / ' + fragments[cur].length : '';
    for (var i = 0; i < slides.length; i++) {
      fragments[i].forEach(function (fragment, index) {
        var hidden = stepped && index >= steps[i];
        fragment.classList.toggle('is-pending', hidden);
        fragment.toggleAttribute('inert', hidden);
        if (hidden) fragment.setAttribute('aria-hidden', 'true');
        else fragment.removeAttribute('aria-hidden');
      });
      slides[i].classList.toggle('is-current', i === cur);
      /* 逐页模式下不在当前页的整块移出可访问性树，否则读屏会把 137 页一次念完 */
      if (mode === 'paged') {
        if (i === cur) slides[i].removeAttribute('aria-hidden');
        else slides[i].setAttribute('aria-hidden', 'true');
      } else {
        slides[i].removeAttribute('aria-hidden');
      }
    }
    if (elNo) elNo.textContent = String(cur + 1);
    jump.value = String(cur + 1);
    if (elProgress) elProgress.style.width = ((cur + 1) / slides.length * 100).toFixed(2) + '%';
    if (elSection) elSection.textContent = sectionOf(cur);
    var prevBtns = deck.querySelectorAll('[data-deck-prev]');
    var nextBtns = deck.querySelectorAll('[data-deck-next]');
    for (var p = 0; p < prevBtns.length; p++) prevBtns[p].disabled = (cur === 0 && (!stepped || steps[cur] === 0) && mode === 'paged');
    for (var q = 0; q < nextBtns.length; q++) {
      nextBtns[q].disabled = (cur === slides.length - 1 && (!stepped || steps[cur] === fragments[cur].length) && mode === 'paged');
    }
    /* 目录里标出当前页 */
    var items = outline ? outline.querySelectorAll('[data-deck-goto]') : [];
    for (var j = 0; j < items.length; j++) {
      var on = Number(items[j].getAttribute('data-deck-goto')) === cur;
      items[j].classList.toggle('is-current', on);
      items[j].setAttribute('aria-current', on ? 'true' : 'false');
    }
    if (animate && location.hash !== '#' + (cur + 1)) {
      try { history.replaceState(null, '', '#' + (cur + 1)); } catch (e) { /* file:// 下会抛 */ }
    }
    fitSlide();
    deck.dispatchEvent(new CustomEvent('deck:change'));
  }

  // scrollIntoView 会叠加页面的 scroll-padding 和幻灯片的 scroll-margin，
  // 让目标页停在续读判定线（150px）下方。按排版位置计算，避开入场动画的 transform。
  function revealPage(smooth) {
    var slide = slides[cur];
    if (deck.classList.contains('is-full')) {
      if (mode === 'scroll') slide.scrollIntoView({ block: 'start', behavior: 'instant' });
      return;
    }
    var paged = mode === 'paged';
    var box = (paged ? deck : slide).getBoundingClientRect();
    var header = document.querySelector('.nav')?.offsetHeight || 72;
    var inset = paged ? Math.max(header + 5, (window.innerHeight + header - box.height) / 2) : 100;
    window.scrollTo({ top: Math.max(0, window.scrollY + box.top - inset), behavior: smooth ? 'smooth' : 'instant' });
  }

  function go(n, animate, fromLink) {
    n = clampNo(n);
    var moved = n !== cur;
    deck.setAttribute('data-direction', n < cur ? 'prev' : 'next');
    cur = n;
    paint(animate);
    // A hidden slide has no scroll box until paint() marks it current.
    if ((moved || fromLink) && mode === 'paged') slides[cur].scrollTop = 0;
    if (large && moved && mode === 'paged') {
      slides[cur].querySelectorAll('.code-pre,.table-wrap').forEach(function (el) { el.scrollLeft = 0; });
    }
    if (mode === 'scroll' || fromLink) { revealPage(); return; }
    if (!moved || deck.classList.contains('is-full')) return;
    /* 键盘翻页时焦点可能早就滚出舞台了，这里只在「新的一页看不见」时才把
       舞台拉回视野 —— 每次翻页都强行滚动会让人没法边翻边看别处。 */
    var r = deck.getBoundingClientRect();
    if (r.top < 62 || r.bottom > window.innerHeight + 1) revealPage(animate && !calm());
  }

  function updateHint() {
    var hint = deck.querySelector('.deck-hint');
    if (hint) {
      var touch = matchMedia('(hover: none)').matches;
      if (large && mode === 'paged') {
        hint.textContent = touch ? '上下滑动读本页，代码可以横滑' :
          '↑ ↓ 滚动本页 · ← → ' + (stepped ? '切换步骤' : '翻页') + ' · 再点「大字」恢复';
        return;
      }
      hint.textContent = touch
        ? '左右滑动' + (stepped ? '逐步展开或收起，展开完翻页' : '翻页') + ' · 目录可跳转'
        : '← 或 Shift+空格 ' + (stepped ? '上一步' : '上一页') +
          ' · → 或空格 ' + (stepped ? '下一步' : '下一页') + ' · F 全屏 · Esc 退出';
    }
  }

  function setMode(next, silent) {
    mode = next === 'scroll' ? 'scroll' : 'paged';
    stepped = next === 'steps';
    deck.classList.toggle('is-paged', mode === 'paged');
    deck.classList.toggle('is-scroll', mode === 'scroll');
    updateHint();
    var btns = deck.querySelectorAll('[data-deck-mode]');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-deck-mode') === (stepped ? 'steps' : mode);
      btns[i].classList.toggle('is-on', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    paint(false);
    if (!silent) {
      try { localStorage.setItem(STORE, stepped ? 'steps' : mode); } catch (e) { /* 隐私模式下会抛 */ }
      revealPage();
    }
  }

  /* ---------- 交互 ---------- */

  deck.addEventListener('click', function (e) {
    var t = e.target;
    var prev = closest(t, '[data-deck-prev]');
    var next = closest(t, '[data-deck-next]');
    var modeBtn = closest(t, '[data-deck-mode]');
    var goto = closest(t, '[data-deck-goto]');
    if (prev || next || modeBtn) {
      if (modeBtn) setMode(modeBtn.getAttribute('data-deck-mode'));
      else advance(prev ? -1 : 1);
      // 鼠标点过工具栏后，空格应继续控制幻灯片。键盘激活按钮时保留原有焦点。
      if (e.detail > 0 && mode === 'paged') stage.focus({preventScroll:true});
      return;
    }
    if (goto) {
      go(Number(goto.getAttribute('data-deck-goto')), true);
      toggleOutline(false);
      stage.focus({preventScroll:true});
      return;
    }
    if (closest(t, '[data-deck-outline]')) { toggleOutline(outline && outline.hidden); return; }
    if (closest(t, '[data-deck-full]')) { toggleFull(); }
  });

  function toggleOutline(open) {
    if (!outline || !outlineBtn) return;
    outline.hidden = !open;
    outlineBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      var current = outline.querySelector('.is-current');
      if (current) { current.scrollIntoView({block:'nearest'}); current.focus({preventScroll:true}); }
    } else { outlineBtn.focus({preventScroll:true}); }
  }

  /* 全屏演示 */
  function toggleFull() {
    var on = deck.classList.toggle('is-full');
    document.body.classList.toggle('deck-locked', on);
    if (on) {
      if (deck.requestFullscreen) { try { var request = deck.requestFullscreen(); if (request && request.catch) request.catch(function () {}); } catch (e) {} }
      stage.focus();
    } else if (document.fullscreenElement && document.exitFullscreen) {
      try { document.exitFullscreen(); } catch (e) {}
    }
    paint(false);
  }
  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement && deck.classList.contains('is-full')) {
      deck.classList.remove('is-full');
      document.body.classList.remove('deck-locked');
    }
    scheduleFit();
  });

  /* 键盘。只在「焦点不在输入框」时接管，翻页键才不会被抢走 */
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    var tag = (e.target && e.target.tagName) || '';
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable)) return;
    if (closest(e.target, 'dialog, [role="dialog"]')) return;
    if (closest(e.target, 'button, a') && (e.key === ' ' || e.key === 'Enter')) return;
    var bounds = deck.getBoundingClientRect();
    if (!deck.classList.contains('is-full') && (bounds.bottom < 0 || bounds.top > innerHeight)) return;

    var k = e.key;
    if (k === 'f' || k === 'F') { e.preventDefault(); toggleFull(); return; }
    if (k === 'Escape') {
      if (deck.classList.contains('is-full')) { e.preventDefault(); toggleFull(); }
      else if (outline && !outline.hidden) { e.preventDefault(); toggleOutline(false); }
      return;
    }
    if (k === 'o' || k === 'O') { e.preventDefault(); toggleOutline(outline && outline.hidden); return; }
    if (mode === 'scroll') return;                 /* 通读模式把滚动留给浏览器 */
    if (large && ['ArrowDown','ArrowUp','PageDown','PageUp'].includes(k)) {
      e.preventDefault();
      var distance = k.startsWith('Page') ? slides[cur].clientHeight * .86 : 48;
      slides[cur].scrollTop += (k.endsWith('Down') ? distance : -distance);
      return;
    }

    if (k === ' ') {
      e.preventDefault(); advance(e.shiftKey ? -1 : 1);
    } else if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown') {
      e.preventDefault(); advance(1);
    } else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') {
      e.preventDefault(); advance(-1);
    } else if (k === 'Home') { e.preventDefault(); go(0, true); }
    else if (k === 'End') { e.preventDefault(); go(slides.length - 1, true); }
  });

  /* 触摸：在舞台上左右滑 = 翻页（不拦横向滚动以外的操作） */
  var tx = 0, ty = 0, tt = 0;
  stage.addEventListener('touchstart', function (e) {
    tt = 0;
    if (e.touches.length !== 1) return;
    var scrollable = closest(e.target, '.code-pre,.table-wrap,.math-block,.katex-display');
    if (scrollable && scrollable.scrollWidth > scrollable.clientWidth + 1) return;
    tx = e.touches[0].clientX; ty = e.touches[0].clientY; tt = Date.now();
  }, { passive: true });
  stage.addEventListener('touchend', function (e) {
    if (mode !== 'paged' || !e.changedTouches.length) return;
    if (!tt || e.touches.length) return;
    var dx = e.changedTouches[0].clientX - tx;
    var dy = e.changedTouches[0].clientY - ty;
    if (Date.now() - tt > 700 || Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    advance(dx < 0 ? 1 : -1);
  }, { passive: true });

  /* ---------- 启动 ---------- */

  // 外部链接在新标签打开（幻灯片里满屏都是参考链接）
  var links = deck.querySelectorAll('.slide a[href^="http"]');
  for (var i = 0; i < links.length; i++) {
    links[i].setAttribute('target', '_blank');
    links[i].setAttribute('rel', 'noopener');
  }

  var saved = null;
  try { saved = localStorage.getItem(STORE); } catch (e) {}
  function linkedPage() {
    return /^#\d+$/.test(location.hash) ? clampNo(Number(location.hash.slice(1)) - 1) : null;
  }
  var firstLink = linkedPage();
  if (firstLink !== null) {
    cur = firstLink;
    // A shared page should show the example even after a stepped presentation.
    if (saved === 'steps') steps[cur] = fragments[cur].length;
  }
  /* 默认逐页（这是「幻灯片文档」的意义）；记住用户上一次的选择 */
  setMode(saved, true);

  // 续读工具条在 DOMContentLoaded 时插入舞台上方。布局稳定后再定位，
  // 字体迟到时只校正原位置，不把已经滚走或翻页的读者拉回去。
  function positionInitialLink() {
    requestAnimationFrame(function () {
      if (cur !== firstLink || linkedPage() !== firstLink) return;
      revealPage();
      var y = window.scrollY;
      if (document.fonts) document.fonts.ready.then(function () {
        if (cur === firstLink && linkedPage() === firstLink && window.scrollY === y) revealPage();
      });
    });
  }
  if (firstLink !== null) {
    if (document.readyState === 'complete') positionInitialLink();
    else document.addEventListener('DOMContentLoaded', positionInitialLink, { once: true });
  }
  window.addEventListener('hashchange', function () {
    var page = linkedPage();
    if (page !== null) {
      if (stepped) steps[page] = fragments[page].length;
      go(page, false, true);
    }
  });

  /* 调试/自测用：探针靠这几个口子量「翻页到底有没有真的换页」 */
  window.__deck = {
    count: slides.length,
    state: function () {
      return {
        mode: mode, stepped: stepped, large: large && mode === 'paged', current: cur, total: slides.length,
        step: steps[cur], stepCount: fragments[cur].length,
        section: sectionOf(cur),
        title: slides[cur].getAttribute('data-title') || '',
        visible: slides.filter(function (s) { return s.getClientRects().length > 0; }).length,
        full: deck.classList.contains('is-full'),
        outlineOpen: !!(outline && !outline.hidden),
        progress: elProgress ? elProgress.style.width : ''
      };
    },
    // 续读保存当前页与分步展开位置。通读时按视口查找实际读到的页。
    bookmark: function () {
      var page = cur;
      if (mode === 'scroll') {
        page = 0;
        for (var i = 0; i < slides.length; i++) {
          if (slides[i].getBoundingClientRect().top <= 150) page = i;
          else break;
        }
      }
      return { page: page, step: stepped ? steps[page] : 0, mode: mode, stepped: stepped, total: slides.length,
        stepCount: fragments[page].length, label: slides[page].getAttribute('data-title') || sectionOf(page),
        complete: page === slides.length - 1 && (mode === 'scroll'
          ? slides[page].getBoundingClientRect().bottom <= innerHeight + 20
          : !stepped || steps[page] >= fragments[page].length) };
    },
    restore: function (saved) {
      var page = clampNo(Math.round(Number(saved.page) || 0));
      steps[page] = Math.max(0, Math.min(fragments[page].length, Math.round(Number(saved.step) || 0)));
      cur = page;
      var resumeSteps = saved.stepped ?? (saved.step > 0);
      setMode(saved.mode === 'scroll' ? 'scroll' : resumeSteps ? 'steps' : 'paged', true);
      go(page, false);
      if (mode === 'paged') deck.scrollIntoView({ block: 'start', behavior: 'auto' });
    },
    go: function (n) { go(n, false); },
    mode: function (m) { setMode(m, true); },
    full: function () { toggleFull(); },
    outline: function (open) { toggleOutline(open); }
  };
})();
