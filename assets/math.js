(function () {
  'use strict';
  function renderAll() {
    var katex = window.katex;
    if (!katex) return;
    document.querySelectorAll('.math-inline, .math-block').forEach(function (el) {
      if (el.getAttribute('data-rendered')) return;
      var tex = el.getAttribute('data-tex');
      if (tex === null || tex === '') return;
      var display = el.classList.contains('math-block');
      try {
        katex.render(tex, el, {
          displayMode: display,
          throwOnError: false,
          strict: false,
          trust: false,
          output: 'html'
        });
        el.setAttribute('data-rendered', '1');
        el.classList.add('is-rendered');
      } catch (err) {
      }
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderAll);
  } else {
    renderAll();
  }
  window.__renderMath = renderAll;
})();