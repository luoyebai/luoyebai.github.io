/* Workspace UI only. The existing editor owns all Markdown, draft and save state. */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }

  function element(tag, text) {
    var node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function recent(docs, labels, openDoc) {
    var items = Object.keys(docs).flatMap(function (kind) {
      return docs[kind].map(function (doc) { return { kind: kind, doc: doc }; });
    }).sort(function (a, b) { return b.doc.mtime - a.doc.mtime; });
    $('recent').hidden = !items.length;
    $('recentList').replaceChildren();
    items.slice(0, 5).forEach(function (item) {
      var doc = item.doc;
      var date = new Date(doc.mtime * 1000);
      var row = document.createElement('button');
      row.type = 'button';
      row.title = doc.title;
      var time = element('time', date.toLocaleDateString('zh-CN', {
        year: 'numeric', month: '2-digit', day: '2-digit'
      }));
      time.dateTime = date.toISOString();
      row.append(element('small', labels[item.kind]), element('span', doc.title), time);
      if (doc.draft || doc.archived) {
        var badge = element('span', doc.draft ? '草稿' : '归档');
        badge.className = doc.draft ? 'badge draft' : 'badge arch';
        row.insertBefore(badge, time);
      }
      row.addEventListener('click', function () { openDoc(item.kind, doc.slug); });
      $('recentList').append(row);
    });
  }

  // Index only top-level blocks. A line starting with # inside an example
  // should never appear as an article heading.
  function outlineIndex() {
    var groups = { heading: [], code: [], demo: [] }, section = '';
    return {
      groups: groups,
      heading: function (level, title, target) {
        section = title;
        groups.heading.push({ level: level, label: 'H' + level, title: title, target: target });
      },
      code: function (language, source, target) {
        var first = source.trim().split('\n', 1)[0].slice(0, 72);
        groups.code.push({ level: 1, label: language || 'text', target: target,
          title: [section, first].filter(Boolean).join(' · ') || '空代码块' });
      },
      demo: function (target) {
        groups.demo.push({ level: 1, label: '实验 ' + (groups.demo.length + 1),
          title: section || '可运行示例', target: target });
      }
    };
  }

  function sourceOutline(blocks) {
    var offset = 0, index = outlineIndex();
    blocks.forEach(function (block) {
      // Count UTF-16 offsets including gaps, matching textarea.selectionStart.
      offset += block.before.length;
      var node = block.node, attrs = node.attrs || {};
      if (node.type === 'heading') {
        index.heading(attrs.level, block.raw.replace(/^\s*#+\s*/, '').trim(), offset);
      } else if (node.type === 'codeBlock') {
        index.code(attrs.language, node.content?.[0]?.text || '', offset);
      } else if (node.type === 'rawBlock' && attrs.label === '可运行示例') {
        index.demo(offset);
      }
      offset += block.raw.length;
    });
    return index.groups;
  }

  function richOutline() {
    var index = outlineIndex();
    $('richEditor').querySelectorAll('.rich-prose > :is(h1,h2,h3,h4,h5,h6,.rich-code-block,.rich-raw-block)').forEach(function (block) {
      if (block.matches('.rich-code-block')) {
        var code = block.querySelector('code');
        index.code(block.dataset.lang, code.textContent, code);
      } else if (block.matches('.rich-raw-block')) {
        if (block.querySelector('.rich-raw-head span').textContent === '可运行示例') index.demo(block);
      } else {
        index.heading(Number(block.tagName[1]), block.textContent.trim(), block);
      }
    });
    return index.groups;
  }

  function jump(item) {
    $('outline').close();
    var target = item.target;
    if (typeof target === 'number') {
      var source = $('body');
      source.focus({ preventScroll: true });
      source.setSelectionRange(target, target);
      window.BlogPreview.syncSource(source, source.value.slice(0, target).split('\n').length);
    } else if (target.matches('.rich-raw-block')) {
      // Reopening an already active block would overwrite its undo baseline.
      if (target.querySelector('.rich-raw-panel').hidden) target.querySelector('.rich-raw-head button').click();
      var input = target.querySelector('.rich-raw-input');
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: 'center' });
    } else {
      target.closest('.rich-prose').focus({ preventScroll: true });
      window.getSelection().collapse(target, 0);
      target.scrollIntoView({ block: 'center' });
    }
  }

  function bindOutline(parse) {
    var dialog = $('outline'), query = $('outlineQuery'), list = $('outlineList');
    var request = 0, groups, current;
    var filters = dialog.querySelectorAll('[data-outline]');
    var names = { heading: '标题', code: '代码', demo: '实验' };
    function render() {
      if (!groups) return;
      var items = groups[current];
      filters.forEach(function (button) {
        var type = button.dataset.outline;
        button.textContent = names[type] + ' ' + groups[type].length;
        button.setAttribute('aria-pressed', String(current === type));
        button.disabled = !groups[type].length;
      });
      query.placeholder = current === 'code' ? '搜索章节、语言或首行代码' : '搜索章节标题，按 Enter 跳转';
      var filter = query.value.toLowerCase().trim();
      list.replaceChildren();
      items.forEach(function (item) {
        if (!(item.label + ' ' + item.title).toLowerCase().includes(filter)) return;
        var button = document.createElement('button');
        button.type = 'button';
        button.style.setProperty('--level', item.level);
        button.append(element('small', item.label), element('span', item.title || '无标题'));
        button.addEventListener('click', function () { jump(item); });
        list.append(button);
      });
      $('outlineStatus').textContent = !items.length ? '暂无标题、代码或实验。'
        : list.childElementCount ? '共 ' + list.childElementCount + ' 项' : '没有匹配的' + names[current];
    }
    filters.forEach(function (button) {
      button.addEventListener('click', function () {
        current = button.dataset.outline;
        query.value = '';
        render();
        query.focus();
      });
    });
    $('outlineToggle').addEventListener('click', async function () {
      var token = ++request;
      list.replaceChildren();
      groups = null;
      filters.forEach(function (button) { button.disabled = true; });
      query.value = '';
      dialog.showModal();
      if ($('sourcePane').hidden) {
        groups = richOutline();
      } else {
        // Reuse the editor parser so examples, embedded demos and formulas
        // containing hash-prefixed lines never become false headings.
        query.disabled = true;
        $('outlineStatus').textContent = '正在读取大纲…';
        try {
          var parsed = await parse($('body').value);
          if (!dialog.open || token !== request) return;
          groups = sourceOutline(parsed.blocks);
        } catch (error) {
          if (token === request) $('outlineStatus').textContent = '读取失败，请重新打开大纲。' + error.message;
          return;
        } finally {
          if (token === request) query.disabled = false;
        }
      }
      current = groups.heading.length ? 'heading' : groups.code.length ? 'code' : groups.demo.length ? 'demo' : 'heading';
      render();
      query.focus();
    });
    dialog.addEventListener('close', function () {
      // close is dispatched asynchronously. A rapid reopen owns the new list.
      if (dialog.open) return;
      request++;
      groups = null;
      list.replaceChildren();
      query.disabled = false;
    });
    query.addEventListener('input', render);
    query.addEventListener('keydown', function (event) {
      if (!event.isComposing && event.key === 'Enter' && list.firstElementChild) {
        event.preventDefault();
        list.firstElementChild.click();
      }
    });
  }

  // Keep the title on the page, outside ProseMirror's Markdown document.
  // The existing front-matter form stays the single source for saving/drafts.
  function bindHeading(options) {
    var title = $('editingTitle'), header = $('documentHeading');
    var cover = $('titleCover').querySelector('span');
    // As the title scrolls under the sticky toolbar, keep the document name in view.
    new IntersectionObserver(function (entries) {
      $('editorBody').classList.toggle('past-title', !entries[0].isIntersecting);
    }, { root: $('richPane'), rootMargin: '-50px 0px 0px' }).observe(title);
    function resize() {
      if (CSS.supports('field-sizing', 'content') || !title.clientWidth) return;
      title.style.height = 'auto';
      title.style.height = title.scrollHeight + 'px';
    }
    if (!CSS.supports('field-sizing', 'content')) new ResizeObserver(resize).observe(header);
    title.addEventListener('input', function () {
      var field = $('meta').querySelector('[data-key="title"]');
      if (!field) return;
      // A title is a single front-matter value, even when pasted from several lines.
      if (/[\r\n]/.test(title.value)) title.value = title.value.replace(/[\r\n]+/g, ' ');
      field.value = title.value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    title.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        options.startBody();
      }
    });
    return {
      attach: function () {
        $('richEditor').querySelector('.rich-surface').before(header);
        resize();
      },
      detach: function () { $('richEditor').before(header); },
      update: function (path) {
        cover.textContent = path ? '更换封面' : '添加封面';
        resize();
      }
    };
  }

  function mount(options) {
    var library = $('libraryToggle'), focus = $('focusToggle');
    var heading = bindHeading(options);
    function showLibrary(open) {
      document.body.classList.toggle('library-open', open);
      library.setAttribute('aria-expanded', String(open));
    }
    function focusMode(on) {
      if (on) {
        showLibrary(false);
        options.showMeta(false);
      }
      document.body.classList.toggle('focus-mode', on);
      focus.setAttribute('aria-pressed', String(on));
      focus.querySelector('span').textContent = on ? '退出专注' : '专注';
    }
    library.addEventListener('click', function () {
      showLibrary(library.getAttribute('aria-expanded') !== 'true');
    });
    focus.addEventListener('click', function () {
      focusMode(focus.getAttribute('aria-pressed') !== 'true');
    });
    document.querySelector('.meta-overlay').addEventListener('click', function () { options.showMeta(false, true); });
    document.addEventListener('click', function (event) {
      document.querySelectorAll('.studio-menu[open]').forEach(function (menu) {
        if (!menu.contains(event.target) || event.target.closest('button')) menu.open = false;
      });
    });
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented ||
          document.querySelector('dialog[open], .modal:not([hidden]), #themeMenu:not([hidden])')) return;
      var menu = document.querySelector('.studio-menu[open]');
      if (menu) {
        menu.open = false;
        menu.querySelector('summary').focus();
      } else if (document.body.classList.contains('library-open')) {
        showLibrary(false);
        library.focus();
      } else if (!$('meta').hidden) {
        options.showMeta(false, true);
      } else if (document.body.classList.contains('focus-mode')) {
        focusMode(false);
      }
    });
    bindOutline(options.parse);
    return {
      attachHeading: heading.attach,
      detachHeading: heading.detach,
      updateHeading: heading.update,
      recent: function (docs, labels) { recent(docs, labels, options.openDoc); },
      reset: function () {
        showLibrary(false);
        focusMode(false);
        if ($('outline').open) $('outline').close();
        // Discard the previous page's sandbox and media on a document switch.
        // BlogPreview reattaches the frame only when a new preview is requested.
        $('preview').replaceChildren();
        $('previewError').hidden = $('deckTools').hidden = true;
        $('previewInfo').textContent = '—';
        $('editorBody').scrollTop = $('richPane').scrollTop = $('meta').scrollTop = 0;
      }
    };
  }

  window.BlogStudio = { mount: mount };
})();
