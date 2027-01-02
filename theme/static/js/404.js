/* Only compare paths locally. A miss must never redirect on its own. */
(function () {
  'use strict';
  var root = document.querySelector('.lost');
  if (!root) return;
  var form = root.querySelector('#lost-search'), input = root.querySelector('#lost-query');
  var back = root.querySelector('#lost-back'), results = root.querySelector('#lost-results');
  var list = results.querySelector('ul'), heading = results.querySelector('p');
  var previous;
  try { if (document.referrer) previous = new URL(document.referrer); } catch (e) {}
  if (previous && previous.origin === location.origin && previous.pathname !== location.pathname && history.length > 1) {
    back.hidden = false;
    back.addEventListener('click', function () { history.back(); });
  }
  function normalize(s) {
    return s.normalize('NFKC').toLowerCase().replace(/[^\p{Letter}\p{Number}+#]+/gu, ' ').trim();
  }
  function leaf(path) {
    var part = path.replace(/(?:\/index\.html)?\/*$/i, '').split('/').pop();
    try { part = decodeURIComponent(part); } catch (e) { return ''; }
    return normalize(part.replace(/\.(?:html?|md)$/i, '').slice(0,120));
  }
  var guess = leaf(location.pathname);
  if (/^(?:404|index|page|post|posts|docs|html)$/.test(guess)) guess = '';
  var entries = Array.from(root.querySelector('#lost-routes').content.querySelectorAll('a'), function (a) {
    var url = new URL(a.getAttribute('href'), location.href);
    var key = leaf(url.pathname);
    return { path:url.pathname, key:key, title:normalize(a.textContent), node:a,
      tags:normalize(a.dataset.tags), safe:url.origin === location.origin && url.pathname !== location.pathname };
  }).filter(function (d) { return d.safe; });
  // Trigram overlap also recovers a missing character in a long, single-word slug.
  function similarity(a,b) {
    if (Math.min(a.length,b.length) < 5) return 0;
    var ref = new Set(), hits = new Set();
    for (var i=2; i<b.length; ++i) ref.add(b.slice(i-2,i+1));
    for (i=2; i<a.length; ++i) if (ref.has(a.slice(i-2,i+1))) hits.add(a.slice(i-2,i+1));
    return 2*hits.size/(a.length-2+ref.size);
  }
  function refresh() {
    var typed = input.value.trim(), q = typed ? normalize(typed) : guess;
    var words = q.split(' ').filter(function(w){return typed || w.length>1;});
    var found = q ? entries.map(function (d) {
      var score = d.key===q || d.title===q ? 200 : 0;
      if (words.length && words.every(function (w) { return (d.title+' '+d.key+' '+d.tags).includes(w); })) {
        score += d.title.includes(q) ? 120 : d.key.includes(q) ? 100 : 85;
      }
      var overlap = similarity(d.key,q);
      if (!typed && overlap>=.5) score+=overlap*75;
      if (score && d.path.split('/').slice(0,-2).join('/')===location.pathname.replace(/\/[^/]+\/?$/,''))
        score+=3;
      return {entry:d,score:score};
    }).filter(function(r){return r.score>0;}).sort(function(a,b){return b.score-a.score;}) : [];
    list.replaceChildren();
    found.slice(0,typed ? 5 : 3).forEach(function(row){
      var li = document.createElement('li');
      li.appendChild(row.entry.node.cloneNode(true)); list.appendChild(li);
    });
    results.hidden = !typed && !found.length;
    heading.textContent = !typed ? '你可能在找' : found.length ? '相关页面' : '标题里没找到，可以搜一下正文。';
  }
  if (window.BlogSearch && window.BlogSearch.searchAll) {
    form.hidden = false;
    form.addEventListener('submit', function(e){e.preventDefault();window.BlogSearch.searchAll(input.value.trim());});
    input.addEventListener('input',function(e){if(!e.isComposing) refresh();});
    input.addEventListener('compositionend',refresh);
  }
  refresh();
})();
