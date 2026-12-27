(function () {
  'use strict';
  var controls = document.querySelector('[data-route-controls]');
  if (!controls) return;
  var paths = Array.from(document.querySelectorAll('[data-learning-path]'));
  var keys = paths.map(path => path.dataset.learningPath);
  function show(key) {
    if (!keys.includes(key)) key = 'all';
    paths.forEach(function (path) {
      path.hidden = key !== 'all' && path.dataset.learningPath !== key;
    });
    controls.querySelectorAll('[data-route-filter]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.routeFilter === key));
    });
  }
  controls.hidden = false;
  show(location.hash.slice(1));
  controls.addEventListener('click', function (event) {
    var button = event.target.closest('[data-route-filter]');
    if (!button) return;
    var key = button.dataset.routeFilter;
    show(key);
    try {
      history.replaceState(history.state, '', location.pathname + location.search + (key === 'all' ? '' : '#' + key));
    } catch (_) {  }
  });
  window.addEventListener('hashchange', function () {
    var key = location.hash.slice(1);
    show(key);
    if (keys.includes(key)) controls.scrollIntoView({ block: 'start' });
  });
})();